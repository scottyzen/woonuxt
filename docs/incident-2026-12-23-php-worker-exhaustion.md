# Incident: PHP worker exhaustion took down login, cart and GraphQL (2026-12-23)

All times UTC (Toronto = UTC-5). Server: `ProSkatersPlace-PROD-03`.

## Summary

A distributed scraper crawled product-filter URLs (`?filter_pa_*`) on proskatersplace.com. Many
of those requests were for translated pages (`/es/`, `/fr/`, ...), which GTranslate serves by
holding a PHP worker open while its own servers fetch the page back from us. Each translated page
therefore needs two workers. All 32 PHP workers ended up waiting, and everything that needs PHP
queued until it timed out. Cached pages kept loading, so the site looked half-alive.

## Customer impact

- .com: login, cart, my-account and checkout timed out (Cloudflare 522).
- .ca: add to cart failed, because the .ca cart calls GraphQL on the same server.
- .ca: some product pages loaded without styling or working buttons (separate cause, below).
- .ca: the cart's Checkout button could show a US dollar total (separate cause, below).

## Timeline

| Time | Event |
| --- | --- |
| 15:00 | Traffic roughly doubles (about 5,000 to 10,000+ requests/hour); filter URLs jump from 906 to 5,411/hour |
| 19:08 | Last "reached pm.max_children (32)" warning; the pool stays full from here |
| 19:56 | Staff report the outage by email |
| 20:02 | Diagnosed: 32/32 workers busy, 118 requests queued, 26 workers waiting on GTranslate (64.7.195.x), database idle |
| 20:03 | Scraper blocked in Apache |
| 20:04 | Queue at 0; login, cart, GraphQL and translated pages all return 200 |
| 20:17 | GTranslate moved to its own PHP pool; main pool raised to 56 |
| 20:25 | Cloudflare challenge rule live |

## Evidence

- Last hour before the fix: 12,365 requests, 8,253 of them filter URLs with one identical user agent
  (`Chrome/136.0.0.0` on Windows) from about 1,400 IPs.
- 23 Dec slow log: 3,030 of 3,113 traces are `gtranslate.php:199 curl_exec()`.
- This is recurring. The pool hit its 32-worker cap on 49 of the 50 days in the logs (1,515 times),
  including 151-186 times a day on 26-27 Nov, 227 on 22 Dec and 317 on 23 Dec.

## What was changed

### Server (PROD-03)

| Change | File | Undo |
| --- | --- | --- |
| Emergency block: scraper's exact user agent on `filter_pa_` URLs gets 403 | `/etc/apache2/conf-available/psp-block-filter-scraper.conf` | `sudo a2disconf psp-block-filter-scraper && sudo systemctl reload apache2` |
| GTranslate has its own PHP pool: 8 workers, 30 s limit | `/etc/php/8.4/fpm/pool.d/gtranslate.conf`, `/etc/apache2/conf-available/zz-psp-gtranslate-pool.conf` | `sudo a2disconf zz-psp-gtranslate-pool && sudo systemctl reload apache2`, then delete the pool file and reload `php8.4-fpm` |
| Main pool 32 to 56 workers, max spare 16 to 24 | `/etc/php/8.4/fpm/pool.d/www.conf` | Restore `/root/backup-20261223-fpm/www.conf`, reload `php8.4-fpm` |
| PHP code cache (OPcache) 128 to 768 MB, strings 8 to 96 MB, 65,407 files | `/etc/php/8.4/fpm/conf.d/98-psp-opcache.ini` | Delete the file, reload `php8.4-fpm` |

OPcache was full (56% hit rate), so about half of WordPress was recompiled on every request. Every PHP request took
1 s or more and held its worker that long. After the change: cart query 1.0 to 0.56 s, login page 1.1 to 0.4 s, cart page
2.0 to 0.87 s. One warm route needs about 235 MB, so 768 leaves roughly 3x headroom.

The pool split is the real fix: translated pages can no longer use up the workers that login, cart and
checkout need. Workers average about 155 MB, so 56 fit in memory; CPU is the next limit.

### Cloudflare (proskatersplace.com)

Custom rule "Challenge product filter scrapers" (Managed Challenge). Verified search engines and GTranslate's
servers (64.7.195.0/24) are exempt. If a shopper's background filter request is challenged, the filter script falls
back to a full page load, where the check can be completed. Filter requests reaching the server fell from about
55 a minute to 4. All 20 custom rule slots are now used.

### .ca frontend

1. **Stale product pages.** After a deploy, the first visitor to a page got the old build's HTML, whose CSS and JS
   no longer existed, and their browser could keep it for 3 days (7 for categories).
   - `kvCache` sets `swr: false`, so an old-build page is rebuilt before it is sent.
   - `server/plugins/html-cache-control.ts` makes browsers check for a fresh page every time.
   - Pages already saved in shoppers' browsers ask for an old entry script. `public/_nuxt/lYlBl39F.js`
     answers at that address and reloads the page once. Remove it after 15 Jan 2027. Never do this for a lowercase hash:
     a rollback could emit the same name and the file would replace the real app entry.
   - The cache warmer had warmed nothing since 9 Dec because of its 120-minute age limit; it now accepts the nightly build.
2. **USD total on the Checkout button.** `/api/add-to-cart` calls WooCommerce from Cloudflare's servers. For a guest with
   no saved country, WooCommerce located Cloudflare and priced the cart as US.
   - The route now saves Canada on such a session and returns the cart in CAD.
   - Checkout refuses to charge a cart that is not in CAD. Helcim is always charged in CAD using the cart's plain
     number, so a USD cart would have been charged the wrong amount. No case found: all 72 .ca orders in the last
     400 orders were CAD and shipped to Canada.

3. **Slow add to cart.** Saving Canada now happens in the same request as the add, so a guest's first add makes 1 or 2
   backend calls instead of 4 (0.6-1.3 s instead of about 5 s).

### US visitors on .ca (Cloudflare Redirect Rules, proskatersplace.ca)

Two 302 rules send US visitors to .com: `/product/<slug>` to `/?product=<slug>`, and `/` and `/product-category/*` to the
same path. Only real browser page loads match (`Sec-Fetch-Mode: navigate`), so the merchant feed job, the cache warmer
and API calls are never redirected, and search and social crawlers are excluded by user agent. Blog, cart, checkout and
account pages are not redirected. Adding `?stay=ca` to a link keeps a US visitor on .ca. Undo: switch the rules off.

SEO / shared-infrastructure impact: none expected for .com or .ca. Search crawlers are exempt from the
Cloudflare rule, and page content, URLs and canonicals did not change.

### Still open

- The email alert below runs on the server itself, so it cannot report the whole server being down. That needs an
  outside uptime check.
- Signed-in shoppers with a saved US address still see USD on .ca until they enter a Canadian address; checkout will not charge them.

## Email alerts

`/etc/cron.d/psp-health-alert` checks every minute and emails the address in `/etc/psp-health-alert.to` when requests are stuck waiting for
PHP workers (or PHP is not running), when the worker limit is reached, when the PHP cache is over 90% full, and when a jam
is over. It only reads; it never restarts anything. Source: `wordpress/server/health-alert/`.

```bash
sudo psp-health-alert.py --show    # current readings, sends nothing
sudo psp-health-alert.py --test    # sends a test email
sudo rm /etc/cron.d/psp-health-alert   # turn off
```

## If it happens again

```bash
# Queue length (3rd column); anything above 0 for long means workers are exhausted
ss -xl | grep php8.4-fpm
# What the workers are stuck on
sudo tail -n 80 /var/log/php8.4-fpm-slow.log
# Who is sending the traffic
sudo tail -n 5000 /var/log/apache2/proskatersplace-access.log | awk -F'"' '{print $6}' | sort | uniq -c | sort -rn | head
```
