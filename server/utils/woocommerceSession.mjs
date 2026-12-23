export function normalizeWooCommerceSessionToken(headerValue) {
  if (typeof headerValue !== 'string') return null;

  const normalizedToken = headerValue
    .trim()
    .replace(/^Session\s+/i, '')
    .trim();
  return normalizedToken || null;
}

/**
 * Runs a WooGraphQL cart call on the shopper's session. If WooGraphQL rejected the stored token, it already opened a
 * new session and returned its token in the `woocommerce-session` response header; the call is repeated ONCE on that
 * session (or with none if the header is missing). Only for calls the rejection stops before they change anything
 * (Cart_Mutation::check_session_token runs first in every 1.0.x cart mutation), e.g. addToCart.
 *
 * @param {object} options
 * @param {string | null} options.sessionToken The stored token, if any.
 * @param {(token: string | null) => Promise<{body: any, issuedToken: string | null}>} options.send
 * @param {(errors: unknown) => boolean} options.isStaleSessionError
 */
export async function sendWithWooSessionRecovery({sessionToken, send, isStaleSessionError}) {
  const first = await send(sessionToken || null);
  if (!sessionToken || !isStaleSessionError(first.body?.errors)) {
    return {body: first.body, sessionToken: first.issuedToken, sessionWasReset: false};
  }

  const retry = await send(first.issuedToken || null);
  return {body: retry.body, sessionToken: retry.issuedToken || first.issuedToken || null, sessionWasReset: true};
}

/**
 * Makes sure a guest cart on the .ca store is priced in CAD.
 *
 * These calls reach WooCommerce from Cloudflare's servers, so for a guest with no saved country it geolocates
 * Cloudflare and can price the cart as US ("US$59.94", 2026-12-23). When that happens, Canada is saved on the session
 * and the cart is read again. A shopper who entered an address keeps their country; checkout handles that case.
 *
 * Never throws: the item is already in the cart, so a failed correction returns the original result.
 *
 * @param {object} options
 * @param {{body: any, sessionToken: string | null, sessionWasReset: boolean}} options.result
 * @param {string | null} options.sessionToken Token that owns the cart.
 * @param {boolean} [options.canadaAlreadySet] The add request itself saved Canada, so only a re-read is needed.
 * @param {(cartTotal: string | null | undefined) => boolean} options.isForeignCurrencyTotal
 * @param {(token: string | null) => Promise<{body: any, issuedToken: string | null}>} options.readCart
 * @param {(token: string | null) => Promise<{body: any, issuedToken: string | null}>} options.setCanada
 */
export async function ensureCanadianCart({result, sessionToken, canadaAlreadySet = false, isForeignCurrencyTotal, readCart, setCanada}) {
  if (!sessionToken || !isForeignCurrencyTotal(result.body?.data?.addToCart?.cart?.total)) return result;

  try {
    let token = sessionToken;
    if (!canadaAlreadySet) {
      const before = await readCart(token);
      token = before.issuedToken || token;
      if (before.body?.data?.customer?.shipping?.postcode) return result;

      const update = await setCanada(token);
      token = update.issuedToken || token;
      if (update.body?.errors?.length) return result;
    }

    const after = await readCart(token);
    token = after.issuedToken || token;
    const cart = after.body?.data?.cart;
    if (!cart || isForeignCurrencyTotal(cart.total)) return result;

    return {...result, sessionToken: token, body: {data: {addToCart: {cart}}}};
  } catch {
    return result;
  }
}
