// Self-repair for pages saved in browsers before 2026-12-23. They were cached for 3-7 days and still ask for this old
// entry script, so shoppers saw an unstyled page with dead buttons. Current pages never request this file; it can be
// removed after 2027-01-15. Reloads once per address, so it cannot loop. Only safe because builds now use lowercase
// hashes, so no build can ever emit this mixed-case name.
(() => {
  const key = 'psp-stale-page:' + location.pathname;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
  } catch {
    return;
  }
  location.reload();
})();
