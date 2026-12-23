#!/usr/bin/env python3
"""Email an alert when PROD runs out of PHP workers or PHP code cache (2026-12-23 outage).

Runs every minute from /etc/cron.d/psp-health-alert. Read-only: it never restarts or changes anything.
Mail goes out through wp-cli (WP Mail SMTP), which does not use the PHP-FPM workers being watched, so it
still works while the website is jammed. It cannot report the whole server being down.

  psp-health-alert.py          normal run
  psp-health-alert.py --show   print the readings and what would be sent, send nothing
  psp-health-alert.py --test   send one test email
"""
import json, os, re, socket, struct, subprocess, sys, tempfile, time

TO_FILE = '/etc/psp-health-alert.to'  # recipient address; kept on the server because this repo is public
SOCK = '/run/php/php8.4-fpm.sock'
FPM_LOG = '/var/log/php8.4-fpm.log'
LIB = '/usr/local/lib/psp-health-alert'
STATE = '/var/lib/psp-health-alert/state.json'

QUEUE_LIMIT = 10          # requests waiting for a worker ...
QUEUE_CHECKS = 2          # ... on this many checks in a row
CLEAR_CHECKS = 5          # calm checks before "back to normal"
CACHE_EVERY = 600         # seconds between code-cache checks
CACHE_LIMIT = 90          # percent used
REPEAT = {'jam': 1800, 'limit': 3600, 'cache': 86400}  # minimum seconds between repeat emails

HELP = '\n\nWhat to check: docs/incident-2026-12-23-php-worker-exhaustion.md, section "If it happens again".'


def evaluate(state, r, now):
    """Pure decision step: updates state and returns [(kind, subject, body)]."""
    out = []
    last = state.setdefault('last', {})

    def due(kind):
        return now - last.get(kind, 0) >= REPEAT[kind]

    down = r['queue'] is None  # PHP-FPM is not listening at all
    busy = down or r['queue'] >= QUEUE_LIMIT
    state['busy'] = state.get('busy', 0) + 1 if busy else 0
    state['calm'] = 0 if busy else state.get('calm', 0) + 1

    if state['busy'] >= QUEUE_CHECKS and due('jam'):
        last['jam'] = now
        state['jammed'] = True
        problem = ('PHP is not running on the server.' if down
                   else f"{r['queue']} requests are waiting for a free PHP worker ({r['workers']} running).")
        out.append(('jam', f"ALERT: ProSkaters Place is {'down' if down else 'jammed'}", problem + '\n'
                    'Login, cart and checkout are probably slow or failing on .com and .ca.' + HELP))
    elif r['limit_hits'] and not state.get('jammed') and due('limit'):
        last['limit'] = now
        out.append(('limit', 'Warning: ProSkaters Place used all its PHP workers',
                    f"The worker limit was reached {r['limit_hits']} time(s) in the last check. "
                    f"{r['queue']} requests are waiting now.\nThe site may still be fine, but it has no spare room." + HELP))

    if state.get('jammed') and state['calm'] >= CLEAR_CHECKS:
        state['jammed'] = False
        last.pop('jam', None)  # a new jam alerts at once
        out.append(('clear', 'OK: ProSkaters Place is back to normal', 'No requests have been waiting for the last 5 minutes.'))

    c = r.get('cache')
    if c and (c['full'] or c['used_pct'] >= CACHE_LIMIT or c['keys_pct'] >= CACHE_LIMIT) and due('cache'):
        last['cache'] = now
        out.append(('cache', 'Warning: ProSkaters Place PHP cache is almost full',
                    f"PHP code cache: {c['used_pct']}% of memory and {c['keys_pct']}% of file slots used, hit rate {c['hit_rate']}%.\n"
                    'When it is full, every page gets slower.\n'
                    'Raise opcache.memory_consumption in /etc/php/8.4/fpm/conf.d/98-psp-opcache.ini, then reload php8.4-fpm.' + HELP))
    return out


def run(cmd, **kw):
    return subprocess.run(cmd, capture_output=True, text=True, timeout=kw.pop('timeout', 15), **kw)


def read_queue():
    for line in run(['ss', '-xlH']).stdout.splitlines():
        f = line.split()
        if SOCK in f:
            return int(f[2])
    return None


def read_limit_hits(state):
    """New 'reached pm.max_children' lines for the main pool since the last run."""
    size = os.path.getsize(FPM_LOG)
    pos = state.get('log_pos')
    state['log_pos'] = size
    if pos is None:
        return 0
    with open(FPM_LOG, 'rb') as f:
        f.seek(pos if pos <= size else 0)
        return len(re.findall(rb'\[pool www\] server reached pm\.max_children', f.read()))


def read_cache():
    def nv(k, v):
        k, v = k.encode(), v.encode()
        n = lambda x: bytes([x]) if x < 128 else struct.pack('>I', x | 0x80000000)
        return n(len(k)) + n(len(v)) + k + v

    def rec(t, b):
        return struct.pack('>BBHHBB', 1, t, 1, len(b), 0, 0) + b

    env = {'SCRIPT_FILENAME': f'{LIB}/opcache-status.php', 'SCRIPT_NAME': '/psp-opcache-status', 'REQUEST_METHOD': 'GET',
           'REQUEST_URI': '/psp-opcache-status', 'SERVER_PROTOCOL': 'HTTP/1.1', 'GATEWAY_INTERFACE': 'CGI/1.1'}
    with socket.socket(socket.AF_UNIX) as s:
        s.settimeout(10)
        s.connect(SOCK)
        s.sendall(rec(1, struct.pack('>HB5x', 1, 0)) + rec(4, b''.join(nv(k, v) for k, v in env.items())) + rec(4, b'') + rec(5, b''))
        raw = b''
        while chunk := s.recv(65536):
            raw += chunk
    body, i = b'', 0
    while i + 8 <= len(raw):
        _, kind, _, length, pad, _ = struct.unpack('>BBHHBB', raw[i:i + 8])
        i += 8
        if kind == 6:
            body += raw[i:i + length]
        i += length + pad
    return json.loads(body.split(b'\r\n\r\n', 1)[1])


def send(subject, body):
    with open(TO_FILE) as f:
        to = f.read().strip()
    with tempfile.NamedTemporaryFile('w', prefix='psp-alert-', delete=False) as f:
        json.dump({'to': to, 'subject': subject, 'body': body}, f)
    try:
        os.chmod(f.name, 0o644)
        p = run(['sudo', '-u', 'www-data', '/usr/local/bin/wp', '--path=/var/www/html', '--skip-themes', 'eval-file', f'{LIB}/send.php', f.name], timeout=40)
        ok = 'PSP_ALERT_SENT' in p.stdout
    except subprocess.TimeoutExpired:
        ok = False
    finally:
        os.unlink(f.name)
    run(['logger', '-t', 'psp-health-alert', f"{'sent' if ok else 'SEND FAILED'}: {subject}"])
    return ok


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else ''
    if mode == '--test':
        ok = send('Test: ProSkaters Place server alerts are on',
                  'This is a test. You will get an email like this when:\n\n'
                  '- requests are stuck waiting because the server ran out of PHP workers\n'
                  '- the server used all its PHP workers, even if the site still works\n'
                  '- the PHP cache is almost full\n- a jam is over\n\n'
                  'If the whole server goes down, it cannot send an email.')
        print('sent' if ok else 'FAILED')
        return 0 if ok else 1

    try:
        with open(STATE) as f:
            state = json.load(f)
    except (OSError, ValueError):
        state = {}
    now = int(time.time())
    reading = {'queue': read_queue(), 'workers': int(run(['pgrep', '-fc', 'php-fpm: pool www']).stdout or 0), 'limit_hits': read_limit_hits(state)}
    # Skipped during a jam: the check would only join the queue.
    if reading['queue'] == 0 and (mode or now - state.get('cache_at', 0) >= CACHE_EVERY):
        try:
            reading['cache'] = read_cache()
            state['cache_at'] = now
        except (OSError, ValueError, IndexError) as e:
            run(['logger', '-t', 'psp-health-alert', f'cache check failed: {e}'])

    before = json.loads(json.dumps(state))
    alerts = evaluate(state, reading, now)
    if mode == '--show':
        print(json.dumps(reading), '\nwould send:', [a[1] for a in alerts] or 'nothing')
        return 0
    for kind, subject, body in alerts:
        if not send(subject, body):  # keep it due, so the next run retries
            state.setdefault('last', {}).pop(kind, None)
            if kind == 'clear':
                state['jammed'] = before.get('jammed', False)
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    with open(STATE + '.tmp', 'w') as f:
        json.dump(state, f)
    os.replace(STATE + '.tmp', STATE)
    return 0


if __name__ == '__main__':
    sys.exit(main())
