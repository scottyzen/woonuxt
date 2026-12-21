import type { Address, CheckoutInput, CreateAccountInput, UpdateCustomerInput } from '#types/gql';

import type { CheckoutMutation } from '#gql/default';

type CheckoutOrder = NonNullable<CheckoutMutation['checkout']>;

export function useCheckout() {
  const nuxtApp = useNuxtApp();
  const { customer, loginUser } = useAuth();
  const { cart, refreshCart, isUpdatingCart } = useCart();
  const gql = useWooGraphQL();

  const resolvePaymentMethodId = (paymentMethod: unknown): string => {
    if (typeof paymentMethod === 'string') return paymentMethod;
    if (paymentMethod && typeof paymentMethod === 'object' && 'id' in paymentMethod) {
      return String((paymentMethod as { id?: string | null }).id ?? '');
    }

    return '';
  };

  const orderInput = useState<any>('orderInput', () => {
    return {
      customerNote: '',
      paymentMethod: '',
      createAccount: false,
      username: '',
      password: '',
      shipToDifferentAddress: false,
      metaData: [{ key: 'order_via', value: 'WooNuxt' }],
    };
  });

  const isProcessingOrder = useState<boolean>('isProcessingOrder', () => false);
  const checkoutError = ref<string | null>(null);

  // Helper function to build checkout payload
  const buildCheckoutPayload = (isPaid = false): CheckoutInput => {
    const { username, password, shipToDifferentAddress } = orderInput.value;
    // The billing form edits customer.billing, so the order's billing always comes from it.
    // customer.shipping is only the shopper's own entry when shipping to a different address.
    const billing = customer.value?.billing;
    const shipping = shipToDifferentAddress ? (customer.value?.shipping ?? billing) : billing;
    const paymentMethodId = resolvePaymentMethodId(orderInput.value.paymentMethod);

    const payload: CheckoutInput = {
      billing,
      shipping,
      shippingMethod: cart.value?.chosenShippingMethods,
      metaData: orderInput.value.metaData,
      paymentMethod: paymentMethodId,
      customerNote: orderInput.value.customerNote,
      shipToDifferentAddress,
      transactionId: orderInput.value.transactionId,
      isPaid,
    };

    // Handle account creation
    if (orderInput.value.createAccount) {
      payload.account = { username, password } as CreateAccountInput;
    } else {
      payload.account = null;
    }

    return payload;
  };

  // Helper function to check if payment method is PayPal
  const isPayPalPayment = (): boolean => {
    const paymentId = resolvePaymentMethodId(orderInput.value.paymentMethod);
    return paymentId === 'paypal' || paymentId === 'ppcp-gateway';
  };

  const createOrderFallbackKey = (checkoutOrder: CheckoutOrder['order'], orderId: string, orderKey: string): string => {
    if (!import.meta.client) return '';

    try {
      const fallbackOrder = {
        ...checkoutOrder,
        databaseId: Number.parseInt(orderId, 10),
        orderKey,
      };
      const fallbackKey = `woonuxt-order-${orderId}-${Date.now()}-${crypto.randomUUID()}`;

      window.sessionStorage.setItem(`woonuxt:order-fallback:${fallbackKey}`, JSON.stringify(fallbackOrder));
      return fallbackKey;
    } catch {
      return '';
    }
  };

  // Helper function to handle PayPal redirect
  const handlePayPalRedirect = async (checkout: CheckoutOrder, orderId: string, orderKey: string, fallbackOrderKey = ''): Promise<void> => {
    // Wrapped with runWithContext: this is invoked via `await handlePayPalRedirect(...)` from processCheckout
    // after the checkout mutation has already awaited, where the ambient Nuxt instance can otherwise be
    // lost on the client. See NUXT_E1001.
    return nuxtApp.runWithContext(async () => {
      const { replaceQueryParam } = useHelpers();
      const router = useRouter();

      const frontEndUrl = window.location.origin;
      let redirectUrl = checkout?.redirect ?? '';
      const fallbackOrderQuery = fallbackOrderKey ? `&order_fallback_key=${fallbackOrderKey}` : '';

      const payPalReturnUrl = `${frontEndUrl}/checkout/order-received/${orderId}/?key=${orderKey}&from_paypal=true${fallbackOrderQuery}`;
      const payPalCancelUrl = `${frontEndUrl}/checkout/?cancel_order=true&from_paypal=true`;

      redirectUrl = replaceQueryParam('return', payPalReturnUrl, redirectUrl);
      redirectUrl = replaceQueryParam('cancel_return', payPalCancelUrl, redirectUrl);
      redirectUrl = replaceQueryParam('bn', 'WooNuxt_Cart', redirectUrl);

      const isPayPalWindowClosed = await openPayPalWindow(redirectUrl);

      if (isPayPalWindowClosed) {
        void router.push(`/checkout/order-received/${orderId}/?key=${orderKey}&fetch_delay=true${fallbackOrderQuery}`);
      } else {
        // Popup was blocked: continue in this tab. PayPal returns to the order-received URL set above.
        window.location.href = redirectUrl;
      }
    });
  };

  // Helper function to handle post-checkout account creation
  const handleAccountCreation = async (): Promise<void> => {
    if (orderInput.value.createAccount) {
      const { username, password } = orderInput.value;
      await loginUser({ username, password });
    }
  };

  // Helper function to finalize checkout
  const finalizeCheckout = (checkout: CheckoutOrder | null | undefined): void => {
    if (checkout?.result !== 'success' && !checkout?.order?.databaseId) {
      checkoutError.value = 'There was an error processing your order. Please try again.';
    }
  };

  // if Country or State are changed, calculate the shipping rates again
  async function updateShippingLocation() {
    isUpdatingCart.value = true;

    try {
      const locationKeys = ['address1', 'address2', 'city', 'country', 'postcode', 'state'] as const;
      const isLocationKey = (key: string): boolean => (locationKeys as readonly string[]).includes(key);

      const pickLocation = (address: Address | null | undefined): Partial<Address> => {
        if (!address) return {};
        const { address1, address2, city, country, postcode, state } = address;
        return { address1, address2, city, country, postcode, state };
      };

      // Only the location goes to WooCommerce here (a half-typed e-mail would fail validation),
      // so refreshCart() comes back with the session's names, e-mail and phone, which are empty
      // for a guest. Keep what the shopper typed in those fields and put it back afterwards.
      const pickContact = (address: Address | null | undefined): Partial<Address> =>
        Object.fromEntries(Object.entries(address ?? {}).filter(([key]) => !isLocationKey(key))) as Partial<Address>;

      const billingAddress = customer.value?.billing;
      const shippingAddress = orderInput.value.shipToDifferentAddress ? (customer.value?.shipping ?? billingAddress) : billingAddress;
      const typedBilling = pickContact(customer.value?.billing);
      const typedShipping = pickContact(customer.value?.shipping);

      const { updateCustomer } = await gql.UpdateCustomer({
        input: {
          shipping: pickLocation(shippingAddress),
          billing: pickLocation(billingAddress),
        } as UpdateCustomerInput,
      });

      if (!updateCustomer) {
        console.warn('[updateShippingLocation] updateCustomer returned null/false');
      }

      await refreshCart();

      if (customer.value?.billing) Object.assign(customer.value.billing, typedBilling);
      if (customer.value?.shipping) Object.assign(customer.value.shipping, typedShipping);
    } catch (error) {
      console.error('Error updating shipping location:', error);
    } finally {
      isUpdatingCart.value = false;
    }
  }

  async function openPayPalWindow(redirectUrl: string): Promise<boolean> {
    return new Promise((resolve) => {
      const width = 750;
      const height = 750;
      const left = window.innerWidth / 2 - width / 2;
      const top = window.innerHeight / 2 - height / 2 + 80;
      const payPalWindow = window.open(redirectUrl, '', `width=${width},height=${height},top=${top},left=${left}`);
      if (!payPalWindow) {
        resolve(false);
        return;
      }
      const timer = setInterval(() => {
        if (payPalWindow?.closed) {
          clearInterval(timer);
          resolve(true);
        }
      }, 500);
    });
  }

  const processCheckout = async (isPaid = false): Promise<CheckoutOrder | null> => {
    // Captured before any `await` so it remains a plain reference; router.push() itself doesn't
    // require an active Nuxt instance once obtained (it's a Vue Router API), but calling useRouter()
    // itself must happen synchronously here.
    const router = useRouter();

    isProcessingOrder.value = true;
    checkoutError.value = null;

    try {
      // Build checkout payload
      const checkoutPayload = buildCheckoutPayload(isPaid);

      // Process the checkout
      const { checkout } = await gql.Checkout(checkoutPayload);

      if (checkout?.result !== 'success') {
        throw new Error('Your order could not be confirmed. If you already paid, contact the shop before attempting another payment.');
      }

      // Handle account creation if requested
      await handleAccountCreation();

      const orderId = checkout?.order?.databaseId?.toString();
      const orderKey = checkout?.order?.orderKey;

      // Ensure we have required order details
      if (!orderId || !orderKey) {
        if (checkout?.redirect && import.meta.client) {
          finalizeCheckout(checkout);
          window.location.href = checkout.redirect;
          return checkout;
        }
        throw new Error('Order ID or order key is missing from checkout response');
      }

      const fallbackOrderKey = createOrderFallbackKey(checkout?.order, orderId, orderKey);
      const fallbackOrderQuery = fallbackOrderKey ? `&order_fallback_key=${fallbackOrderKey}` : '';

      // Handle PayPal redirect if needed
      if (checkout?.redirect && isPayPalPayment()) {
        await handlePayPalRedirect(checkout, orderId, orderKey, fallbackOrderKey);
      } else {
        // Standard redirect to order received page
        void router.push(`/checkout/order-received/${orderId}/?key=${orderKey}${fallbackOrderQuery}`);
      }

      // Finalize the checkout
      finalizeCheckout(checkout);

      return checkout;
    } catch (error: unknown) {
      console.error('Checkout error:', error);
      checkoutError.value = error instanceof Error && error.message ? error.message : 'An error occurred during checkout. Please try again.';
      return null;
    } finally {
      isProcessingOrder.value = false;
    }
  };

  return {
    orderInput,
    isProcessingOrder,
    checkoutError,
    processCheckout,
    updateShippingLocation,
    resolvePaymentMethodId,
  };
}
