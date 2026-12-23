<?php
// Called by psp-health-alert.py straight through the PHP-FPM socket. Lives outside the web root, so no URL reaches it.
$s = opcache_get_status(false);
$m = $s['memory_usage'];
$t = $s['opcache_statistics'];
header('Content-Type: application/json');
echo json_encode([
    'full'     => (bool) $s['cache_full'],
    'used_pct' => (int) round(100 * ($m['used_memory'] + $m['wasted_memory']) / ($m['used_memory'] + $m['free_memory'] + $m['wasted_memory'])),
    'keys_pct' => (int) round(100 * $t['num_cached_keys'] / $t['max_cached_keys']),
    'hit_rate' => (int) round($t['opcache_hit_rate']),
]);
