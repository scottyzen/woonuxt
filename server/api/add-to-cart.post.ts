/**
 * Add to Cart API Endpoint
 *
 * Proxies add-to-cart requests through the server to avoid 403 errors
 * from WordPress/Cloudflare security blocking client-side GraphQL calls.
 */

import {ensureCanadianCart, normalizeWooCommerceSessionToken, sendWithWooSessionRecovery} from '../utils/woocommerceSession.mjs';
import {forgetWooSessionCookies} from '../utils/wooSessionCookies';
import {getSafeCartErrorMessage, getSafeErrorLogDetails} from '#shared/utils/publicErrorMessages.mjs';
import {isWooSessionTokenError} from '#shared/utils/wooSession.mjs';
import {isForeignCurrencyTotal} from '#shared/utils/cartCurrency.mjs';

// Cart.feeTax/feeTotal are not selected: WPGraphQL for eCommerce 1.0 deprecated them ("Always null") and nothing read them.
const CART_FIELDS = `
  contents {
    itemCount
    nodes {
      key
      product {
        node {
          id
          databaseId
          name
          slug
          type
          image {
            id
            sourceUrl(size: WOOCOMMERCE_THUMBNAIL)
            altText
          }
          ... on SimpleProduct {
            price
            regularPrice
            soldIndividually
          }
          ... on VariableProduct {
            price
            regularPrice
            soldIndividually
          }
        }
      }
      variation {
        node {
          id
          databaseId
          name
          slug
          image {
            id
            sourceUrl(size: WOOCOMMERCE_THUMBNAIL)
            altText
          }
          price
          regularPrice
        }
      }
      quantity
      total
      subtotal
      subtotalTax
    }
  }
  appliedCoupons {
    code
    discountAmount
    discountTax
  }
  needsShippingAddress
  availableShippingMethods {
    packageDetails
    supportsShippingCalculator
    rates {
      id
      instanceId
      methodId
      label
      cost
    }
  }
  subtotal
  subtotalTax
  contentsTax
  shippingTax
  shippingTotal
  total
  rawTotal: total(format: RAW)
  totalTax
  discountTax
  discountTotal
`;

const ADD_TO_CART_MUTATION = `
  mutation addToCart($input: AddToCartInput!) {
    addToCart(input: $input) {
      cart {${CART_FIELDS}}
    }
  }
`;

// For a guest who has not entered an address: saves Canada on the session in the same request as the add, so this and
// every later call is priced in CAD. WooCommerce picks the price zone before the mutations run, so the FIRST response
// can still be in USD; ensureCanadianCart() then re-reads the cart once.
const SET_CANADA_AND_ADD_MUTATION = `
  mutation setCanadaAndAddToCart($input: AddToCartInput!) {
    updateCustomer(input: {shipping: {country: CA}, billing: {country: CA}}) {
      clientMutationId
    }
    addToCart(input: $input) {
      cart {${CART_FIELDS}}
    }
  }
`;

// Fallback when the client did not say whether an address exists.
const SET_CANADA_MUTATION = `
  mutation setCanada {
    updateCustomer(input: {shipping: {country: CA}, billing: {country: CA}}) {
      customer {
        shipping {
          country
        }
      }
    }
  }
`;
const CART_QUERY = `
  query cartAfterCurrencyFix {
    cart {${CART_FIELDS}}
    customer {
      shipping {
        country
        postcode
      }
    }
  }
`;

export default defineEventHandler(async (event) => {
  const body = await readBody(event);
  const {productId, quantity, variationId, extraData, hasAddress} = body;

  if (!productId) {
    throw createError({
      statusCode: 400,
      message: 'Missing productId parameter',
    });
  }

  const config = useRuntimeConfig();
  const gqlHost = config.public.GQL_HOST || process.env.GQL_HOST;

  if (!gqlHost) {
    throw createError({
      statusCode: 500,
      message: 'The cart service is temporarily unavailable. Please try again.',
    });
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    Accept: 'application/json',
    Origin: config.public.siteUrl || 'https://proskatersplace.ca',
    Referer: config.public.siteUrl || 'https://proskatersplace.ca',
  };

  const variables = {
    input: {
      productId: parseInt(productId, 10),
      quantity: quantity ? parseInt(quantity, 10) : 1,
      ...(variationId && {variationId: parseInt(variationId, 10)}),
      ...(extraData && {extraData}),
    },
  };

  try {
    const sendToWooCommerce = async (token: string | null, requestBody: {query: string; variables?: Record<string, unknown>}) => {
      const upstreamResponse = await $fetch.raw<{data?: Record<string, any>; errors?: Array<{message: string}>}>(gqlHost, {
        method: 'POST',
        headers: token ? {...headers, 'woocommerce-session': `Session ${token}`} : headers,
        body: requestBody,
      });
      return {body: upstreamResponse._data, issuedToken: normalizeWooCommerceSessionToken(upstreamResponse.headers.get('woocommerce-session'))};
    };

    const sendAddToCart = (token: string | null) => sendToWooCommerce(token, {query: ADD_TO_CART_MUTATION, variables});

    const storedSessionToken = parseCookies(event)['woocommerce-session'] || null;

    // Signed in (Headless Login's cookie): this route doesn't forward the Bearer token, so a replacement session
    // WooGraphQL issues here would be a GUEST session, and the client's next refresh (with the Bearer) would let it
    // overwrite the account's saved cart. Hand back to the client, which rebuilds the user-keyed session and retries.
    if (getCookie(event, 'gql:default')) {
      const first = await sendAddToCart(storedSessionToken);
      if (storedSessionToken && isWooSessionTokenError(first.body?.errors)) {
        console.warn('[add-to-cart] WooCommerce rejected a signed-in shopper\'s stored session; the client will rebuild it.');
        forgetWooSessionCookies(event);
        return {success: false, code: 'session_expired'};
      }
      return finishAddToCart({body: first.body, sessionToken: first.issuedToken, sessionWasReset: false});
    }

    // Guest: a token WooGraphQL no longer accepts (every 0.21.1 token after the 1.0 upgrade) fails before the item is
    // added; the add is repeated once on the session WooGraphQL issued in that same response.
    const setCanadaWithAdd = hasAddress === false;
    const added = await sendWithWooSessionRecovery({
      sessionToken: storedSessionToken,
      send: setCanadaWithAdd ? (token: string | null) => sendToWooCommerce(token, {query: SET_CANADA_AND_ADD_MUTATION, variables}) : sendAddToCart,
      isStaleSessionError: isWooSessionTokenError,
    });
    return finishAddToCart(
      await ensureCanadianCart({
        result: added,
        sessionToken: added.sessionToken || storedSessionToken,
        canadaAlreadySet: setCanadaWithAdd,
        isForeignCurrencyTotal,
        readCart: (token: string | null) => sendToWooCommerce(token, {query: CART_QUERY}),
        setCanada: (token: string | null) => sendToWooCommerce(token, {query: SET_CANADA_MUTATION}),
      }),
    );
  } catch (error: any) {
    console.error('[add-to-cart] Request failed:', getSafeErrorLogDetails(error));

    throw createError({
      statusCode: Number(error?.statusCode) >= 400 && Number(error?.statusCode) < 500 ? 400 : 500,
      message: getSafeCartErrorMessage(error, 'We could not add this item to your cart. Please try again.'),
    });
  }

  // Called inside the try above, so its createError reaches the same catch.
  function finishAddToCart(result: {body: any; sessionToken: string | null; sessionWasReset: boolean}) {
    const responseSessionToken = result.sessionToken;

    if (result.sessionWasReset) {
      console.warn('[add-to-cart] WooCommerce rejected the stored session; the item was added to a new session.');
      forgetWooSessionCookies(event); // before setCookie, so the new value is the last word
    }

    if (responseSessionToken) {
      setCookie(event, 'woocommerce-session', responseSessionToken, {
        path: '/',
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
      });
    }

    const response = result.body;

    // Only the add matters here: if saving Canada failed but the item went in, that is still a success.
    if (response?.errors?.length > 0 && !response?.data?.addToCart?.cart) {
      console.error('[add-to-cart] Upstream GraphQL request failed. Sensitive details were withheld.');
      throw createError({
        statusCode: 400,
        message: getSafeCartErrorMessage(response.errors[0], 'We could not add this item to your cart. Please try again.'),
      });
    }

    return {
      success: true,
      cart: response?.data?.addToCart?.cart || null,
      sessionToken: responseSessionToken,
      // A guest's earlier items stayed in the rejected session; the client tells the shopper.
      sessionReset: result.sessionWasReset,
    };
  }
});
