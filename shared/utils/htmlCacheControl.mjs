export const HTML_CACHE_CONTROL = 'public, max-age=0, must-revalidate';

/** @param {unknown} contentType */
export function isHtmlContentType(contentType) {
  return String(Array.isArray(contentType) ? contentType[0] : contentType || '')
    .toLowerCase()
    .startsWith('text/html');
}

/**
 * Pages only: API routes and build assets keep their own cache headers.
 * @param {string | undefined} path
 */
export function isPageRequestPath(path) {
  return !/^\/(?:_nuxt|_ipx|api|__nuxt)(?:\/|$)/.test(String(path || '/').split('?')[0]);
}
