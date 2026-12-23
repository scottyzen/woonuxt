/**
 * proskatersplace.ca sells in CAD only, but WooCommerce prices a cart by the session's shipping country.
 *
 * True only when a cart total is clearly in another currency ("US$59.94", "€51.20"). An unmarked "$59.94" or an empty
 * total is not treated as foreign, so a formatting change in WooCommerce can never block every checkout.
 *
 * @param {string | null | undefined} cartTotal
 */
export function isForeignCurrencyTotal(cartTotal) {
  const text = String(cartTotal || '')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;|&#160;|\u00a0/gi, ' ')
    .replace(/&#0?36;/g, '$')
    .trim()
    .toUpperCase();
  if (!text || /CAD|CA\$/.test(text)) return false;
  if (/USD|MXN|AUD|EUR|GBP|€|£|&EURO;|&POUND;|&#8364;|&#163;/.test(text)) return true;
  return /\b(?:US|AU|A|MX|NZ)\$/.test(text);
}
