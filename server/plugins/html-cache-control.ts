import {defineNitroPlugin} from 'nitropack/dist/runtime/plugin';
import {HTML_CACHE_CONTROL, isHtmlContentType, isPageRequestPath} from '#shared/utils/htmlCacheControl.mjs';

/**
 * Never let a browser reuse a page without checking with us first.
 *
 * Nitro's route cache sends its own KV lifetime to the browser (`max-age=259200` on product pages). HTML names the
 * current build's /_nuxt files, so after the next deploy a browser holding it shows an unstyled page with dead buttons
 * for up to three days (2026-12-23 incident). The KV cache still does the heavy lifting; only the browser copy changes.
 */
export default defineNitroPlugin((nitroApp) => {
  // Nitro answers a conditional request with a 304 that carries the long max-age again and skips `beforeResponse`,
  // so pages are always sent in full.
  nitroApp.hooks.hook('request', (event) => {
    if (!isPageRequestPath(event.path)) return;
    delete event.node.req.headers['if-none-match'];
    delete event.node.req.headers['if-modified-since'];
  });

  nitroApp.hooks.hook('beforeResponse', (event) => {
    if (!isPageRequestPath(event.path)) return;
    if (!isHtmlContentType(event.node.res.getHeader('content-type'))) return;
    event.node.res.setHeader('cache-control', HTML_CACHE_CONTROL);
  });
});
