import type { AddToCartInput, ApiResponse, Cart, Customer, PaymentGateways, Product, SimpleProduct, Variation } from '#types/gql';
import { createEmptyCart, WOO_SESSION_KEY } from '#constants';
import type { GetCartQuery, GetCartSummaryQuery } from '#gql/default';

let cartMutationQueue: Promise<void> = Promise.resolve();
const cartRefreshes = new WeakMap<object, { revision: number; promise: Promise<boolean> }>();
// Add-to-cart mutations that are queued but have not been sent yet, keyed by product/variation/extra data.
// Rapid repeat clicks add to the queued quantity instead of queueing another network request.
const pendingAddToCart = new Map<string, { quantity: number }>();

/**
 * @name useCart
 * @description A composable that handles the cart in local storage
 */
export function useCart() {
  const nuxtApp = useNuxtApp();
  const { storeSettings } = useAppConfig();
  const isOptimisticCartMode = computed(() => (storeSettings.cartMode ?? 'optimistic') === 'optimistic');

  const sessionRevision = useState<number>('woonuxt:sessionRevision', () => 0);
  const cart = useState<Cart | null>('cart', () => null);
  const cartError = useState('cartError', () => '');
  const isShowingCart = useState<boolean>('isShowingCart', () => false);
  const isUpdatingCart = useState<boolean>('isUpdatingCart', () => false);
  const pendingShippingUpdates = useState<number>('checkout:pendingShippingUpdates', () => 0);
  const isAddingToCart = useState<boolean>('isAddingToCart', () => false);
  const isUpdatingCoupon = useState<boolean>('isUpdatingCoupon', () => false);
  const optimisticPendingMutations = useState<number>('optimisticPendingMutations', () => 0);
  const optimisticServerCart = useState<Cart | null>('optimisticServerCart', () => null);
  const optimisticHadError = useState<boolean>('optimisticHadError', () => false);
  const cartItemCount = useState<number>('cartItemCount', () => 0);
  const paymentGateways = useState<PaymentGateways | null>('paymentGateways', () => null);
  const { getDomain, getErrorContext, getErrorMessage, getSessionCookieOptions } = useHelpers();
  const gql = useWooGraphQL();

  type CartNode = NonNullable<NonNullable<Cart['contents']>['nodes']>[number];
  type CartItem = CartNode & { key: string };
  type OptimisticAddPayload = {
    product: Product;
    variation?: Variation | null;
  };

  const normalizeQuantity = (value?: number | string | null, fallback = 1): number => {
    const qty = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(qty) && qty > 0 ? qty : fallback;
  };

  const buildEmptyCart = (): Cart => createEmptyCart() as unknown as Cart;

  const getOptimisticBase = (): Cart => cart.value ?? buildEmptyCart();

  const createOptimisticKey = (): string => `optimistic:${Date.now()}:${crypto.randomUUID()}`;

  const buildOptimisticProductNode = (product: Product) => ({
    name: product.name,
    slug: product.slug,
    databaseId: product.databaseId,
    regularPrice: product.regularPrice,
    rawRegularPrice: product.rawRegularPrice ?? product.regularPrice ?? null,
    salePrice: product.salePrice,
    rawSalePrice: product.rawSalePrice ?? product.salePrice ?? null,
    stockQuantity: product.stockQuantity,
    lowStockAmount: product.lowStockAmount,
    image: product.image,
  });

  const buildOptimisticVariationNode = (variation?: Variation | null) => {
    if (!variation) return null;
    return {
      ...variation,
      rawRegularPrice: (variation as { rawRegularPrice?: string | null }).rawRegularPrice ?? variation.regularPrice ?? null,
      rawSalePrice: (variation as { rawSalePrice?: string | null }).rawSalePrice ?? variation.salePrice ?? null,
    };
  };

  const buildOptimisticItem = (payload: OptimisticAddPayload, quantity: number): CartItem => {
    const productNode = buildOptimisticProductNode(payload.product);
    const variationNode = buildOptimisticVariationNode(payload.variation);

    return {
      key: createOptimisticKey(),
      quantity,
      product: {
        node: productNode,
        image: productNode.image,
      },
      variation: variationNode ? { node: variationNode } : null,
    } as unknown as CartItem;
  };

  const matchesOptimisticTarget = (node: CartItem, payload: OptimisticAddPayload): boolean => {
    const nodeVariationId = (node.variation?.node as { databaseId?: number } | null)?.databaseId;
    if (payload.variation?.databaseId && nodeVariationId) {
      return nodeVariationId === payload.variation.databaseId;
    }
    if (payload.variation?.slug) {
      return node.variation?.node?.slug === payload.variation.slug;
    }
    return node.product?.node?.databaseId === payload.product.databaseId;
  };

  const applyOptimisticAdd = (payload: OptimisticAddPayload, quantity: number): void => {
    const base = getOptimisticBase();
    const nodes = (base.contents?.nodes ?? []).filter((node): node is CartItem => !!node?.key);
    const matchIndex = nodes.findIndex((node) => matchesOptimisticTarget(node, payload));

    if (matchIndex >= 0) {
      const existing = nodes[matchIndex];
      if (!existing) return;
      nodes[matchIndex] = {
        ...existing,
        quantity: normalizeQuantity(existing.quantity) + quantity,
      };
    } else {
      nodes.unshift(buildOptimisticItem(payload, quantity));
    }

    // After a summary-only reload, the existing items aren't in nodes yet.
    const itemCount = (cart.value?.contents?.itemCount ?? cartItemCount.value) + quantity;
    const productCount = nodes.length;

    const nextCart: Cart = {
      ...base,
      contents: {
        ...base.contents,
        nodes,
        itemCount,
        productCount,
      },
      isEmpty: nodes.length === 0,
    };
    cart.value = nextCart;
  };

  const applyOptimisticEmptyCart = (): void => {
    cart.value = buildEmptyCart();
  };

  const applyOptimisticQuantityChange = (key: string, quantity: number): void => {
    const base = getOptimisticBase();
    const nodes = (base.contents?.nodes ?? []).filter((node): node is CartItem => !!node?.key);
    const matchIndex = nodes.findIndex((node) => node.key === key);
    const existing = nodes[matchIndex];
    if (!existing) return;

    const safeQuantity = Number.isFinite(quantity) && quantity > 0 ? quantity : 0;
    if (safeQuantity === 0) {
      nodes.splice(matchIndex, 1);
    } else {
      nodes[matchIndex] = {
        ...existing,
        quantity: safeQuantity,
      };
    }

    const itemCount = Math.max(0, (base.contents?.itemCount ?? cartItemCount.value) - normalizeQuantity(existing.quantity, 0) + safeQuantity);
    const productCount = nodes.length;

    const nextCart: Cart = {
      ...base,
      contents: {
        ...base.contents,
        nodes,
        itemCount,
        productCount,
      },
      isEmpty: itemCount === 0,
    };
    cart.value = nextCart;
  };

  const finalizeOptimisticMutations = async (): Promise<void> => {
    if (optimisticPendingMutations.value !== 0) return;
    if (optimisticHadError.value) {
      optimisticHadError.value = false;
      await refreshCart();
      return;
    }
    if (optimisticServerCart.value) {
      cart.value = optimisticServerCart.value;
      optimisticServerCart.value = null;
    }
  };

  const enqueueCartMutation = (fn: () => Promise<Cart | null>, optimistic: boolean): Promise<void> => {
    cartError.value = '';
    const run = cartMutationQueue
      .catch(() => {})
      .then(async () => {
        try {
          const nextCart = await fn();
          if (optimistic) {
            if (nextCart) optimisticServerCart.value = nextCart;
          } else if (nextCart) {
            cart.value = nextCart;
          }
        } catch (error: unknown) {
          const message = getErrorMessage(error);
          if (import.meta.client) {
            // WooCommerce notices include HTML entities and a link to the WordPress cart.
            const notice = document.createElement('template');
            if (error && typeof error === 'object' && 'gqlErrors' in error) notice.innerHTML = message ?? '';
            notice.content.querySelector('a.wc-forward')?.remove();
            cartError.value = notice.content.textContent?.trim() || nuxtApp.$i18n.t('error.general');
          }
          if (optimistic) optimisticHadError.value = true;
          throw error;
        }
      });

    cartMutationQueue = run.catch(() => {});
    return run;
  };

  const runOptimisticMutation = (applyLocal: () => void, mutation: () => Promise<Cart | null>): void => {
    applyLocal();
    optimisticPendingMutations.value += 1;
    void enqueueCartMutation(mutation, true)
      .catch(() => {})
      .finally(async () => {
        optimisticPendingMutations.value = Math.max(0, optimisticPendingMutations.value - 1);
        await finalizeOptimisticMutations();
      });
  };

  type CartQueryPayload = Partial<Pick<GetCartQuery, 'cart' | 'customer' | 'viewer' | 'paymentGateways' | 'loginClients'>>;
  type CartSummaryQueryPayload = Partial<Pick<GetCartSummaryQuery, 'cart' | 'viewer'>>;

  const syncWooSession = (token?: string | null): void => {
    if (!token) return;
    useGqlHeaders({ [WOO_SESSION_KEY]: `Session ${token}` });

    if (!import.meta.client) return;
    const domain = getDomain(window.location.href);
    const sessionCookie = useCookie<string | null>(WOO_SESSION_KEY, getSessionCookieOptions(domain || undefined));
    sessionCookie.value = token;
  };

  const applyCartSnapshot = (payload: CartQueryPayload): void => {
    const { customer: liveCustomer, updateCustomer, updateLoginClients } = useAuth();
    const { cart, customer, viewer, paymentGateways, loginClients } = payload;
    const hasKey = (key: keyof CartQueryPayload) => Object.hasOwn(payload, key);

    if (hasKey('cart')) updateCart(cart ?? null);
    if (customer) {
      // Keep edits made while checkout recalculates shipping, not on ordinary cart refreshes.
      updateCustomer(
        pendingShippingUpdates.value > 0
          ? {
              ...customer,
              billing: liveCustomer.value?.billing ?? customer.billing,
              shipping: liveCustomer.value?.shipping ?? customer.shipping,
            }
          : customer,
      );
    }
    if (!customer?.sessionToken && viewer?.wooSessionToken) syncWooSession(viewer.wooSessionToken);

    if (paymentGateways) updatePaymentGateways(paymentGateways);
    if (loginClients) updateLoginClients(loginClients.filter((client) => client !== null));
  };

  const extractCartPayloadFromError = (error: unknown): CartQueryPayload | null => {
    type ErrorWithData = { response?: { data?: { data?: unknown } }; data?: { data?: unknown } };
    const errorData = error as ErrorWithData;
    const responseData = errorData?.response?.data;
    const candidate = responseData?.data ?? responseData ?? errorData?.data?.data ?? errorData?.data ?? null;

    if (!candidate || typeof candidate !== 'object') return null;

    const hasUsableCartFields =
      Object.hasOwn(candidate, 'cart') ||
      Object.hasOwn(candidate, 'customer') ||
      Object.hasOwn(candidate, 'viewer') ||
      Object.hasOwn(candidate, 'paymentGateways') ||
      Object.hasOwn(candidate, 'loginClients');

    return hasUsableCartFields ? (candidate as CartQueryPayload) : null;
  };

  const fetchCartSnapshot = async (): Promise<CartQueryPayload> => {
    const { getAuthTokenForRequest } = useAuthTokens();
    const authToken = await getAuthTokenForRequest();
    const requestHeaders = authToken ? { Authorization: `Bearer ${authToken}` } : undefined;

    return await gql.getCart(undefined, requestHeaders);
  };

  const hasAuthCookies = (): boolean => {
    const authToken = useCookie<string | null>('auth-token', getSessionCookieOptions());
    const refreshToken = useCookie<string | null>('auth-refresh-token', getSessionCookieOptions());
    return !!(authToken.value || refreshToken.value);
  };

  const fetchCartSummarySnapshot = async (): Promise<CartSummaryQueryPayload> => {
    let requestHeaders: Record<string, string> | undefined;
    if (hasAuthCookies()) {
      const { getAuthTokenForRequest } = useAuthTokens();
      const authToken = await getAuthTokenForRequest();
      requestHeaders = authToken ? { Authorization: `Bearer ${authToken}` } : undefined;
    }

    return await gql.getCartSummary(undefined, requestHeaders);
  };

  async function refreshCartSummary(): Promise<boolean> {
    const revision = sessionRevision.value;
    // Wrapped with runWithContext because this reads composables (useAuth) after an `await`, where the
    // ambient Nuxt instance can otherwise be lost on the client. See NUXT_E1001.
    return nuxtApp.runWithContext(async () => {
      try {
        const payload = await fetchCartSummarySnapshot();
        if (revision !== sessionRevision.value) return false;
        cartItemCount.value = payload.cart?.contents?.itemCount ?? 0;
        if (payload.viewer?.wooSessionToken) syncWooSession(payload.viewer.wooSessionToken);
        return true;
      } catch (error: unknown) {
        if (revision !== sessionRevision.value) return false;
        const recoveredPayload = extractCartPayloadFromError(error);
        if (recoveredPayload) {
          if (Object.hasOwn(recoveredPayload, 'cart')) cartItemCount.value = recoveredPayload.cart?.contents?.itemCount ?? 0;
          if (recoveredPayload.viewer?.wooSessionToken) syncWooSession(recoveredPayload.viewer.wooSessionToken);
          return true;
        }

        const { isAuthError } = getErrorContext(error);
        if (!isAuthError) getErrorMessage(error);
        return false;
      }
    });
  }

  /** Refesh the cart from the server
   * @returns {Promise<boolean>} - A promise that resolves
   * to true if the cart was successfully refreshed
   */
  async function refreshCart(): Promise<boolean> {
    const revision = sessionRevision.value;
    const existing = cartRefreshes.get(nuxtApp);
    if (existing?.revision === revision) return existing.promise;
    isUpdatingCart.value = true;

    // Wrapped with runWithContext because this calls composables (useAuthTokens, useGqlHeaders, useAuth,
    // useCookie) after several `await`s, where the ambient Nuxt instance can otherwise be lost. See NUXT_E1001.
    const promise = nuxtApp.runWithContext(async () => {
      try {
        const payload = await fetchCartSnapshot();
        if (revision !== sessionRevision.value) return false;
        applyCartSnapshot(payload as CartQueryPayload);
        return true;
      } catch (error: unknown) {
        if (revision !== sessionRevision.value) return false;
        const recoveredPayload = extractCartPayloadFromError(error);
        if (recoveredPayload) {
          applyCartSnapshot(recoveredPayload);
          return true;
        }

        const { isAuthError } = getErrorContext(error);

        if (isAuthError) {
          const { refreshAuthToken, clearActiveAuthToken } = useAuthTokens();
          const refreshed = await refreshAuthToken(true);
          if (revision !== sessionRevision.value) return false;
          if (refreshed) {
            try {
              const retryPayload = await fetchCartSnapshot();
              if (revision !== sessionRevision.value) return false;
              applyCartSnapshot(retryPayload as CartQueryPayload);
              return true;
            } catch (retryError: unknown) {
              if (revision !== sessionRevision.value) return false;
              getErrorMessage(retryError);
              resetInitialState();
              return false;
            }
          }

          clearActiveAuthToken();
          useGqlHeaders({ Authorization: '' });

          const { updateCustomer } = useAuth();

          const sessionCookie = import.meta.client
            ? useCookie<string | null>(WOO_SESSION_KEY, getSessionCookieOptions(getDomain(window.location.href))).value ||
              useCookie<string | null>(WOO_SESSION_KEY, getSessionCookieOptions()).value
            : null;

          if (!sessionCookie) {
            updateCustomer({ billing: {}, shipping: {} } as Customer);
          }
        }

        if (!isAuthError) {
          getErrorMessage(error);
        }
        resetInitialState();
        return false;
      } finally {
        if (cartRefreshes.get(nuxtApp)?.promise === promise) {
          isUpdatingCart.value = false;
          cartRefreshes.delete(nuxtApp);
        }
      }
    });

    cartRefreshes.set(nuxtApp, { revision, promise });
    return promise;
  }

  function resetInitialState() {
    cart.value = null;
    cartItemCount.value = 0;
    paymentGateways.value = null;
  }

  function updateCart(payload?: Cart | null): void {
    cart.value = payload || null;
    cartItemCount.value = payload?.contents?.itemCount ?? 0;
  }

  function updatePaymentGateways(payload: PaymentGateways): void {
    paymentGateways.value = payload;
  }

  /** Fetches the full cart from the server only when it is not already loaded. */
  function refreshCartIfNeeded(): void {
    if (cart.value || isUpdatingCart.value) return;
    isUpdatingCart.value = true;
    void refreshCart();
  }

  // toggle the cart visibility
  function toggleCart(state: boolean | undefined = undefined): void {
    const nextState = state ?? !isShowingCart.value;
    isShowingCart.value = nextState;
    if (nextState) refreshCartIfNeeded();
  }

  // add an item to the cart
  async function addToCart(input: AddToCartInput, optimistic?: OptimisticAddPayload): Promise<void> {
    isAddingToCart.value = true;
    const quantity = normalizeQuantity(input.quantity);
    // cartMode controls whether we update UI immediately or wait for server confirmation.
    const canOptimistic = !!optimistic?.product && isOptimisticCartMode.value;

    if (!canOptimistic) {
      isUpdatingCart.value = true;
    }

    try {
      if (canOptimistic) {
        const showOptimisticAdd = () => {
          applyOptimisticAdd(optimistic, quantity);
          if (storeSettings.autoOpenCart && !isShowingCart.value) toggleCart(true);
        };

        const batchKey = JSON.stringify({ ...input, quantity: undefined });
        const queued = pendingAddToCart.get(batchKey);

        if (queued) {
          queued.quantity += quantity;
          showOptimisticAdd();
          return;
        }

        const batch = { quantity };
        pendingAddToCart.set(batchKey, batch);
        runOptimisticMutation(showOptimisticAdd, async () => {
          // Stop accepting clicks into this batch once the request is about to be sent.
          pendingAddToCart.delete(batchKey);
          const { addToCart } = await gql.addToCart({ input: { ...input, quantity: batch.quantity } });
          return addToCart?.cart ?? null;
        });
        return;
      }

      await enqueueCartMutation(async () => {
        const { addToCart } = await gql.addToCart({ input: { ...input, quantity } });
        return addToCart?.cart ?? null;
      }, false);
      // Auto open the cart when an item is added to the cart if the setting is enabled
      if (!canOptimistic && storeSettings.autoOpenCart && !isShowingCart.value) toggleCart(true);
    } catch (error: unknown) {
      if (!cartError.value) console.error('Error adding to cart:', getErrorMessage(error));
    } finally {
      isAddingToCart.value = false;
      if (!canOptimistic) isUpdatingCart.value = false;
    }
  }

  // remove an item from the cart
  async function removeItem(key: string): Promise<void> {
    await updateItemQuantity(key, 0);
  }

  // update the quantity of an item in the cart
  async function updateItemQuantity(key: string, quantity: number): Promise<void> {
    const canOptimistic = isOptimisticCartMode.value;

    if (canOptimistic) {
      const safeQuantity = normalizeQuantity(quantity, 0);
      runOptimisticMutation(
        () => applyOptimisticQuantityChange(key, safeQuantity),
        async () => {
          const { updateItemQuantities } = await gql.UpDateCartQuantity({ key, quantity: safeQuantity });
          return updateItemQuantities?.cart ?? null;
        },
      );
      return;
    }

    isUpdatingCart.value = true;
    try {
      const { updateItemQuantities } = await gql.UpDateCartQuantity({ key, quantity });
      updateCart(updateItemQuantities?.cart);
    } catch (error: unknown) {
      const errorMsg = getErrorMessage(error);
      console.error('Error updating item quantity:', errorMsg);
    } finally {
      isUpdatingCart.value = false;
    }
  }

  // empty the cart
  async function emptyCart(): Promise<void> {
    const canOptimistic = isOptimisticCartMode.value;

    if (canOptimistic) {
      applyOptimisticEmptyCart();
      optimisticPendingMutations.value += 1;

      try {
        await enqueueCartMutation(async () => {
          const { emptyCart } = await gql.EmptyCart();
          return emptyCart?.cart ?? null;
        }, true);
      } catch {
        optimisticHadError.value = true;
      } finally {
        optimisticPendingMutations.value = Math.max(0, optimisticPendingMutations.value - 1);
        await finalizeOptimisticMutations();
      }
      return;
    }

    try {
      isUpdatingCart.value = true;
      const { emptyCart } = await gql.EmptyCart();
      updateCart(emptyCart?.cart);
    } catch (error: unknown) {
      const errorMsg = getErrorMessage(error);
      // Don't log error if cart is already empty
      if (errorMsg && !errorMsg.toLowerCase().includes('cart is empty')) {
        console.error('Error emptying cart:', errorMsg);
      }
    } finally {
      isUpdatingCart.value = false;
    }
  }

  // Update shipping method
  async function updateShippingMethod(shippingMethods: string): Promise<void> {
    isUpdatingCart.value = true;
    try {
      const { updateShippingMethod } = await gql.ChangeShippingMethod({ shippingMethods });
      updateCart(updateShippingMethod?.cart);
    } catch (error: unknown) {
      const errorMsg = getErrorMessage(error);
      console.error('Error updating shipping method:', errorMsg);
    } finally {
      isUpdatingCart.value = false;
    }
  }

  // Apply coupon
  async function applyCoupon(code: string): Promise<ApiResponse<Cart | null>> {
    try {
      isUpdatingCoupon.value = true;
      const { applyCoupon } = await gql.applyCoupon({ code });
      updateCart(applyCoupon?.cart);
      return { success: true, data: applyCoupon?.cart || null };
    } catch (error: unknown) {
      const errorMsg = getErrorMessage(error);
      return { success: false, error: errorMsg };
    } finally {
      isUpdatingCoupon.value = false;
    }
  }

  // Remove coupon
  async function removeCoupon(code: string): Promise<void> {
    try {
      isUpdatingCart.value = true;
      const { removeCoupons: removeCouponResponse } = await gql.removeCoupons({ codes: [code] });
      updateCart(removeCouponResponse?.cart);
    } catch (error: unknown) {
      const errorMsg = getErrorMessage(error);
      console.error('Error removing coupon:', errorMsg);
    } finally {
      isUpdatingCart.value = false;
    }
  }

  // Stop the loading spinner when the cart is updated
  watch(cart, () => {
    cartItemCount.value = cart.value?.contents?.itemCount ?? 0;
    if (!isUpdatingCart.value) return;
    isUpdatingCart.value = false;
  });

  // Check if all products in the cart are virtual
  const allProductsAreVirtual = computed(() => {
    const nodes = cart.value?.contents?.nodes || [];
    return nodes.length === 0 ? false : nodes.every((node) => (node.product?.node as SimpleProduct)?.virtual === true);
  });

  // Unified cart mutation state for optimistic and non-optimistic flows.
  const isCartMutating = computed(
    () => isUpdatingCart.value || isUpdatingCoupon.value || optimisticPendingMutations.value > 0 || pendingShippingUpdates.value > 0,
  );

  // Check if the billing address is enabled
  const isBillingAddressEnabled = computed(() => (storeSettings.hideBillingAddressForVirtualProducts ? !allProductsAreVirtual.value : true));

  return {
    cart,
    cartError,
    isShowingCart,
    isUpdatingCart,
    isCartMutating,
    pendingShippingUpdates,
    isAddingToCart,
    isUpdatingCoupon,
    optimisticPendingMutations,
    cartItemCount,
    paymentGateways,
    isBillingAddressEnabled,
    isOptimisticCartMode,
    updateCart,
    refreshCartSummary,
    refreshCart,
    refreshCartIfNeeded,
    toggleCart,
    addToCart,
    removeItem,
    updateItemQuantity,
    emptyCart,
    updateShippingMethod,
    applyCoupon,
    removeCoupon,
  };
}
