<script setup lang="ts">
import {ref, computed, onMounted, onUnmounted, watch, watchEffect, nextTick} from 'vue';
import VueTurnstile from 'vue-turnstile';
import {convertToCAD} from '~/utils/priceConverter';
import {getSafeErrorLogDetails, getSafePaymentErrorMessage} from '#shared/utils/publicErrorMessages.mjs';
import {isForeignCurrencyTotal} from '#shared/utils/cartCurrency.mjs';

const {t} = useI18n();
const {query} = useRoute();
const {cart, isUpdatingCart, isApplyingDeliveryDefault, applyDeliveryDefault, paymentGateways, refreshCart, emptyCart, allProductsAreVirtual} = useCart();
const {customer, viewer} = useAuth();
const {orderInput, isProcessingOrder, processCheckout, updateShippingLocation, isShippingAddressComplete, showShippingRates, shippingAddressConfirmed, markShippingAddressConfirmed} =
  useCheckout();

// One-tap reveal for returning logged-in customers whose saved address is already complete:
// confirm it for this session AND recalculate rates fresh for that address (never a stale value).
const confirmShippingAddress = (): void => {
  markShippingAddressConfirmed();
  updateShippingLocation();
};
const {exchangeRate} = useExchangeRate();
const {hasBackorderItems, hasClearanceItems, hasAnyNotices} = useCartNotices();
const {hasUpsellNotices} = useUpsellOffers();
const {getOrCreateAttemptId} = useCheckoutAttempt();
const config = useRuntimeConfig();

// Refs for managing checkout state
const buttonText = ref<string>(isProcessingOrder.value ? t('messages.general.processing') : t('messages.shop.checkoutButton'));
const isCheckoutDisabled = computed<boolean>(() => isProcessingOrder.value || isUpdatingCart.value || isApplyingDeliveryDefault.value);

const isInvalidEmail = ref<boolean>(false);
const isPaid = ref<boolean>(false);
const paymentError = ref<string | null>(null);
const isSubmitting = ref<boolean>(false);
const helcimCardRef = ref<any>(null);
const turnstileWidget = ref<any>(null);

// Turnstile state
const turnstileToken = ref<string>('');
const turnstileError = ref<string>('');
const isTurnstileEnabled = computed(() => {
  return config.public.turnstile?.siteKey && process.env.TURNSTILE_ENABLED !== 'false';
});

// Helcim payment state
const helcimPaymentComplete = ref<boolean>(false);
const helcimTransactionData = ref<any>(null);
const helcimCardToken = ref<string>(''); // Card token required for refunds via WP admin
const isCreatingOrder = ref<boolean>(false);
const orderCreationMessage = ref<string>('');
const helcimModalClosed = ref<boolean>(false); // Track if user closed modal

// Payment-captured-but-order-unfinished state (mitigation plan P0-2). When the charge succeeded
// but order creation failed, the generic "please try again" flow caused a real double charge —
// this state replaces it with a hard do-not-reorder notice + automatic recovery.
const customerServiceEmail = 'customerservice@proskatersplace.com';
const paymentCaptured = ref<boolean>(false);
const paymentCapturedTxnId = ref<string>('');
const isAutoRecovering = ref<boolean>(false);
const autoRecoveryFailed = ref<boolean>(false);

// Fallback Helcim payment gateway - used when paymentGateways doesn't load properly
const fallbackHelcimGateway = {
  id: 'cod',
  title: 'Helcim Payment',
  description: 'Secure payment processing via Helcim',
};

// Effective payment gateways - ensures Helcim is always available
const effectivePaymentGateways = computed(() => {
  // If paymentGateways has nodes with Helcim, use them
  if (paymentGateways.value?.nodes?.length) {
    const helcimGateway = paymentGateways.value.nodes.find((g: any) => g.id === 'cod' && g.title?.includes('Helcim'));
    if (helcimGateway) {
      return paymentGateways.value;
    }
  }
  // Otherwise, return fallback with Helcim only
  console.log('[Checkout] Using fallback payment gateways (Helcim only)');
  return {
    nodes: [fallbackHelcimGateway],
  };
});

// Ensure Helcim is always selected - this is the ONLY payment method we support
const ensureHelcimSelected = () => {
  if (!orderInput.value.paymentMethod?.id || !orderInput.value.paymentMethod?.title?.includes('Helcim')) {
    console.log('[Checkout] Ensuring Helcim payment method is selected');
    orderInput.value.paymentMethod = fallbackHelcimGateway;
  }
};

// Auto-select Helcim on component mount
onMounted(() => {
  // Ensure Helcim is selected immediately
  ensureHelcimSelected();

  // Also set up a watcher to ensure it stays selected
  watch(
    () => paymentGateways.value,
    (newGateways) => {
      console.log('[Checkout] paymentGateways changed:', newGateways?.nodes?.length || 0, 'gateways');
      // Even if gateways load, ensure Helcim stays selected
      nextTick(() => {
        ensureHelcimSelected();
      });
    },
    {immediate: true},
  );
});

// Auto-fill customer details from viewer if available
watchEffect(() => {
  if (viewer.value && customer.value && customer.value.billing) {
    if (!customer.value.billing.firstName && viewer.value.firstName) {
      customer.value.billing.firstName = viewer.value.firstName;
    }
    if (!customer.value.billing.lastName && viewer.value.lastName) {
      customer.value.billing.lastName = viewer.value.lastName;
    }
    if (!customer.value.billing.email && viewer.value.email) {
      customer.value.billing.email = viewer.value.email;
    }

    // Also prefill shipping name if empty
    if (customer.value.shipping) {
      if (!customer.value.shipping.firstName && viewer.value.firstName) {
        customer.value.shipping.firstName = viewer.value.firstName;
      }
      if (!customer.value.shipping.lastName && viewer.value.lastName) {
        customer.value.shipping.lastName = viewer.value.lastName;
      }
    }
  }
});

// Watch for cart updates and preserve Helcim payment state
watch(
  () => cart.value,
  (newCart, oldCart) => {
    if (newCart && oldCart && helcimPaymentComplete.value) {
      console.log('[Checkout] Cart updated, preserving Helcim payment state');
      // Ensure payment method stays selected after cart updates
      nextTick(() => {
        if (orderInput.value.paymentMethod?.title?.includes('Helcim')) {
          console.log('[Checkout] Helcim payment method preserved after cart update');
        }
      });
    }
  },
  {deep: true},
);

// Listen for Helcim modal close events to reset button state
const helcimModalCloseHandler = (event: MessageEvent) => {
  // Log ALL postMessage events to debug
  if (event.data?.eventName) {
    console.log('[Checkout] Received postMessage event:', {
      eventName: event.data.eventName,
      eventStatus: event.data.eventStatus,
      fullData: event.data,
    });
  }

  // Check for Helcim modal close event - the eventName contains the checkout token
  // So we check if it starts with 'helcim-pay-js-' and has status 'HIDE'
  if (event.data?.eventName?.startsWith('helcim-pay-js-') && event.data.eventStatus === 'HIDE') {
    console.log('[Checkout] ✅ Helcim modal was closed by user');
    console.log('[Checkout] Current state:', {
      isSubmitting: isSubmitting.value,
      helcimPaymentComplete: helcimPaymentComplete.value,
      paymentMethodId: orderInput.value.paymentMethod?.id,
    });

    // Set flag to stop payment waiting loop
    helcimModalClosed.value = true;
    console.log('[Checkout] Set helcimModalClosed flag to TRUE');

    // ALWAYS reset button state when modal closes without payment completion
    // This ensures the button is clickable for retry
    if (!helcimPaymentComplete.value) {
      console.log('[Checkout] Resetting button state after modal close');
      isSubmitting.value = false;
      buttonText.value = t('messages.shop.placeOrder');
      paymentError.value = null; // Clear any errors to allow retry
    }

    console.log('[Checkout] After modal close - isSubmitting:', isSubmitting.value);
  }
};

// Register event listener at component level
if (typeof window !== 'undefined') {
  window.addEventListener('message', helcimModalCloseHandler);
}

// Cleanup on unmount
onUnmounted(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('message', helcimModalCloseHandler);
  }
});

// Handle form submission
const payNow = async () => {
  // Prevent multiple simultaneous submissions
  if (isSubmitting.value) {
    console.log('[payNow] Already processing, ignoring duplicate call');
    return;
  }

  paymentError.value = null;
  isSubmitting.value = true;
  buttonText.value = t('messages.general.processing');

  try {
    // Step 1: Check Turnstile token if enabled (widget auto-generates token)
    if (isTurnstileEnabled.value && !shouldShowHelcimCard.value) {
      if (!turnstileToken.value) {
        console.error('❌ No Turnstile token - security check not completed');
        throw new Error('Please complete the security verification');
      }
      console.log('✅ Turnstile token present');
    }

    // Validate cart
    if (!cart.value || cart.value.isEmpty) {
      throw new Error(t('messages.shop.cartEmpty'));
    }

    // Validate required billing fields - REQUIRED FOR ALL PAYMENT METHODS
    const missingFields: string[] = [];
    if (!customer.value?.billing?.firstName?.trim()) missingFields.push('First Name');
    if (!customer.value?.billing?.lastName?.trim()) missingFields.push('Last Name');
    if (!customer.value?.billing?.email?.trim()) missingFields.push('Email Address');
    if (!customer.value?.billing?.phone?.trim()) missingFields.push('Phone Number');

    if (missingFields.length > 0) {
      paymentError.value = `Please fill in the following required fields: ${missingFields.join(', ')}`;
      console.error('[payNow] Missing required billing fields:', missingFields);
      throw new Error(paymentError.value);
    }

    // Shipping address must be complete BEFORE the card is charged (mitigation plan P0-5). This is
    // the real gate: the post-payment payNow() call is a direct JS invocation, so HTML5 `required`
    // never runs on it. Post-payment we deliberately do NOT hard-block here — the server validates
    // again (P0-4) and routes to paid-recovery instead of dead-ending a charged customer.
    // All-virtual carts have nothing to ship, so they are exempt (P2-2).
    if (!helcimPaymentComplete.value && !isShippingAddressComplete.value && !allProductsAreVirtual.value) {
      paymentError.value = 'Please complete your shipping address before payment.';
      console.error('[payNow] Shipping address incomplete — blocking payment');
      throw new Error(paymentError.value);
    }

    // A prefilled address (returning customer) that was never confirmed means the shipping options never showed,
    // so WooCommerce's preselected Store Pickup would be charged and ordered. Show the options first.
    if (!helcimPaymentComplete.value && !allProductsAreVirtual.value && !showShippingRates.value) {
      markShippingAddressConfirmed();
      await updateShippingLocation();
      paymentError.value = 'Please review your shipping option before paying.';
      throw new Error(paymentError.value);
    }

    // Validate email format
    if (!emailRegex.test(customer.value.billing.email.trim())) {
      paymentError.value = 'Please enter a valid email address.';
      console.error('[payNow] Invalid email format.');
      throw new Error(paymentError.value);
    }

    // CRITICAL: Validate stock BEFORE payment processing to prevent overselling
    console.log('[payNow] Validating stock availability before payment...');
    const lineItemsForValidation =
      cart.value.contents?.nodes?.map((item: any) => ({
        productId: item.product?.node?.databaseId,
        variationId: item.variation?.node?.databaseId || null,
        quantity: item.quantity,
        name: item.product?.node?.name || item.variation?.node?.name,
      })) || [];

    try {
      const stockValidation = (await $fetch('/api/validate-stock', {
        method: 'POST',
        body: {lineItems: lineItemsForValidation},
      })) as {success: boolean; error?: string; warning?: string; outOfStockItems: Array<{name: string; availableQuantity: number | null}>};

      if (!stockValidation.success) {
        const outOfStockNames = stockValidation.outOfStockItems
          .map((item) => {
            if (item.availableQuantity !== null && item.availableQuantity > 0) {
              return `${item.name} (only ${item.availableQuantity} available)`;
            }
            return `${item.name} (out of stock)`;
          })
          .join(', ');

        console.error('[payNow] ❌ Stock validation failed:', stockValidation.outOfStockItems);
        throw new Error(`Some items are no longer available: ${outOfStockNames}. Please update your cart and try again.`);
      }

      if (stockValidation.warning) {
        console.warn('[payNow] Stock validation warning received. Details were withheld.');
      }

      console.log('[payNow] ✅ Stock validation passed');
    } catch (stockError: any) {
      // If it's our own thrown error (stock issue), re-throw it
      if (stockError.message?.includes('no longer available')) {
        throw stockError;
      }
      // Otherwise log the API error but allow checkout to proceed (fail open)
      console.warn('[payNow] Stock validation API error; proceeding with checkout:', getSafeErrorLogDetails(stockError));
    }

    console.log('[payNow] Starting checkout process. Cart items:', cart.value.contents?.nodes?.length);

    // Process payment based on method
    let success = false;
    const paymentMethodId = orderInput.value.paymentMethod?.id || '';

    console.log('[payNow] Processing payment with method:', paymentMethodId);

    if (paymentMethodId === 'cod' && orderInput.value.paymentMethod?.title?.includes('Helcim')) {
      console.log('[payNow] Processing Custom Helcim payment via COD backend');

      if (helcimPaymentComplete.value) {
        success = true;
        console.log('[payNow] Helcim payment already completed');
      } else {
        // Reset modal closed flag at start of payment
        helcimModalClosed.value = false;

        // Refresh cart to get latest stock status from WooCommerce before payment
        // IMPORTANT: Save billing/shipping data before refresh because refreshCart()
        // calls updateCustomer() which can overwrite locally-entered form values
        // (like phone) with null from WordPress if they haven't been persisted yet.
        console.log('[payNow] Refreshing cart before payment to check for stock changes...');
        const savedBilling = customer.value?.billing ? {...customer.value.billing} : null;
        const savedShipping = customer.value?.shipping ? {...customer.value.shipping} : null;
        try {
          await refreshCart();
          // Re-check if cart is still valid after refresh
          if (!cart.value || cart.value.isEmpty) {
            throw new Error('Your cart is empty. Items may have been removed due to stock changes.');
          }
        } catch (refreshError) {
          console.warn('[payNow] Cart refresh failed; proceeding with cached cart:', getSafeErrorLogDetails(refreshError));
        }
        // FULLY restore the pre-refresh billing/shipping values (mitigation plan P2-1). At
        // pay-time the just-typed form is the source of truth — refreshCart()'s updateCustomer
        // can overwrite it with stale/null values from WordPress, and the old gap-fill restore
        // (only when the refreshed field was empty) let a stale non-empty value survive and an
        // order go out with an address the customer never confirmed.
        if (savedBilling && customer.value?.billing) {
          for (const [key, value] of Object.entries(savedBilling)) {
            if (value) {
              (customer.value.billing as any)[key] = value;
            }
          }
        }
        if (savedShipping && customer.value?.shipping) {
          for (const [key, value] of Object.entries(savedShipping)) {
            if (value) {
              (customer.value.shipping as any)[key] = value;
            }
          }
        }

        // The refresh can bring back WooCommerce's preselected Store Pickup. Finish the delivery default before
        // Helcim reads the amount, so the card is charged the same shipping the order records.
        if (!allProductsAreVirtual.value) {
          try {
            await applyDeliveryDefault();
            await nextTick();
          } catch (shippingError) {
            console.warn('[payNow] Delivery default failed before payment:', getSafeErrorLogDetails(shippingError));
            paymentError.value = "We couldn't confirm your shipping option. Please choose a shipping option and try again.";
            throw new Error(paymentError.value);
          }
        }

        // Helcim is always charged in CAD with the cart's plain number, so a cart priced in another currency
        // (non-Canadian shipping address) would be charged the wrong amount. Stop before the card is touched.
        if (isForeignCurrencyTotal(cart.value?.total)) {
          paymentError.value = t('messages.shop.canadaOnlyPayment');
          throw new Error(paymentError.value);
        }

        // Trigger Helcim payment process
        if (helcimCardRef.value?.processPayment) {
          console.log('[payNow] Triggering Helcim payment...');
          const paymentStarted = await helcimCardRef.value.processPayment();

          if (!paymentStarted) {
            console.log('[payNow] Helcim payment did not start');
            success = false;
          } else {
            // Wait for payment completion (with timeout)
            success = await new Promise((resolve) => {
              let resolved = false;

              const checkPayment = () => {
                if (resolved) return;

                // Check if user closed modal
                if (helcimModalClosed.value) {
                  resolved = true;
                  console.log('[payNow] User closed modal - stopping payment check');
                  resolve(false);
                  return;
                }

                if (helcimPaymentComplete.value) {
                  resolved = true;
                  resolve(true);
                } else if (paymentError.value) {
                  resolved = true;
                  resolve(false);
                } else {
                  setTimeout(checkPayment, 500);
                }
              };
              checkPayment();

              // Timeout after 2 minutes (user probably closed modal)
              setTimeout(() => {
                if (!resolved) {
                  resolved = true;
                  console.log('[payNow] Payment timeout - user may have closed modal');
                  paymentError.value = 'Payment was not completed. Please try again.';
                  resolve(false);
                }
              }, 120000); // 2 minutes
            });
          }

          // If modal was closed, don't treat it as an error
          if (helcimModalClosed.value && !success) {
            console.log('[payNow] Modal closed by user - not throwing error');
            isSubmitting.value = false;
            buttonText.value = t('messages.shop.placeOrder');
            return; // Exit payNow without throwing error
          }
        } else {
          throw new Error('Helcim payment component not ready');
        }
      }
    } else {
      // For other payment methods (like COD), assume success
      success = true;
      console.log('[payNow] Using non-card payment method:', paymentMethodId);
    }

    if (!success) {
      console.log('[payNow] Payment failed. Sensitive details were withheld.');
      throw new Error(paymentError.value || 'Payment failed');
    }

    console.log('[payNow] Payment successful, completing order...');

    // Complete checkout only if payment succeeded
    const checkoutResult = await processCheckout(success, turnstileToken.value);

    // Payment captured but order unfinished: hand off to the paid-recovery flow. Returning (not
    // throwing) keeps the generic error/retry UI out of the picture — the hard notice owns the UI.
    if (checkoutResult?.paymentCaptured) {
      await handlePaymentCapturedFailure(checkoutResult);
      return;
    }

    if (!checkoutResult?.success) {
      console.log('[payNow] Order completion failed. Sensitive details were withheld.');
      paymentError.value = checkoutResult?.errorMessage || 'Order completion failed after payment';
      throw new Error(paymentError.value || 'Order completion failed after payment');
    }

    console.log('[payNow] Checkout completed successfully');
  } catch (error: any) {
    console.error('Checkout failed:', getSafeErrorLogDetails(error));
    if (!paymentError.value) paymentError.value = getSafePaymentErrorMessage(error);
    isPaid.value = false;
    buttonText.value = t('messages.shop.placeOrder');

    // Reset Turnstile on error so user can try again
    if (turnstileWidget.value && typeof turnstileWidget.value.reset === 'function') {
      turnstileWidget.value.reset();
      turnstileToken.value = '';
    }
  } finally {
    isSubmitting.value = false;
    if (!paymentError.value) {
      buttonText.value = t('messages.shop.placeOrder');
    }
  }
};

// Check for email validity
const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,4}$/;
const checkEmailOnBlur = (email?: string | null): void => {
  if (email) isInvalidEmail.value = !emailRegex.test(email);
};
const checkEmailOnInput = (email?: string | null): void => {
  if (email && isInvalidEmail.value) isInvalidEmail.value = !emailRegex.test(email);
};

// Helcim payment event handlers
const handleHelcimReady = (tokens?: any) => {
  console.log('[Checkout] Helcim payment form is ready. Tokens were withheld.');
};

const handleHelcimError = (error: any) => {
  console.error('[Checkout] Helcim payment error:', getSafeErrorLogDetails(error));
  paymentError.value = getSafePaymentErrorMessage(error);
};

const handleHelcimSuccess = async (transactionData: any) => {
  console.log('[Checkout] Helcim payment success received. Sensitive payment details were withheld.');

  // Prevent double processing
  if (helcimPaymentComplete.value) {
    console.log('[Checkout] Helcim payment already processed, ignoring duplicate success event');
    return;
  }

  helcimPaymentComplete.value = true;
  helcimTransactionData.value = transactionData;

  // Add transaction metadata to order
  const actualTransactionId = transactionData?.data?.data?.transactionId || transactionData?.data?.transactionId;
  if (actualTransactionId) {
    orderInput.value.metaData.push({
      key: '_helcim_transaction_id',
      value: actualTransactionId,
    });
    orderInput.value.transactionId = actualTransactionId;
  console.log('[Checkout] Transaction reference was received and withheld from logs.');
  }

  // Check if this is a digital wallet payment (Google Pay, Apple Pay)
  // Digital wallet payments do NOT return a cardToken - refunds must be done in Helcim dashboard
  const digitalWalletType = transactionData?.data?.digitalWalletType || transactionData?.digitalWalletType;
  if (digitalWalletType) {
    console.log('[Checkout] 💳 Digital wallet payment detected:', digitalWalletType);
    orderInput.value.metaData.push({
      key: '_helcim_digital_wallet',
      value: digitalWalletType,
    });
    orderInput.value.metaData.push({
      key: '_refund_note',
      value: `Digital wallet payment (${digitalWalletType}) - Refund via Helcim dashboard`,
    });
  }

  // Extract and store cardToken for refund support
  // The Helcim WooCommerce plugin requires 'helcim-card-token' meta for native refunds
  // NOTE: Digital wallet payments (Google Pay, Apple Pay) do NOT return cardToken
  const cardToken =
    transactionData?.cardToken ||
    transactionData?.data?.cardToken ||
    transactionData?.data?.data?.cardToken ||
    transactionData?.card?.cardToken ||
    transactionData?.data?.card?.cardToken ||
    transactionData?.transaction?.cardToken;

  console.log('[Checkout] Refund token extraction result:', cardToken ? 'present' : 'missing');

  if (cardToken) {
    helcimCardToken.value = cardToken;
    orderInput.value.cardToken = cardToken; // Store in orderInput for admin order creation
    orderInput.value.metaData.push({
      key: 'helcim-card-token',
      value: cardToken,
    });
    console.log('[Checkout] ✅ Set cardToken for refund support');
  } else if (digitalWalletType) {
    // Digital wallet - no cardToken expected, this is normal
    console.log('[Checkout] ℹ️ No cardToken for digital wallet payment - this is expected');
    console.log('[Checkout] ℹ️ Refunds for', digitalWalletType, 'must be processed in Helcim dashboard');
  } else {
    // Regular card payment without token - this is unexpected
    console.error('[Checkout] ❌ NO cardToken in Helcim response - REFUNDS WILL FAIL!');
    console.error('[Checkout] Available keys in transactionData:', Object.keys(transactionData || {}));
    if (transactionData?.data) {
      console.error('[Checkout] Available keys in transactionData.data:', Object.keys(transactionData.data || {}));
    }
  }

  // Set payment as completed
  isPaid.value = true;
  paymentError.value = null;

  console.log('[Checkout] Helcim payment state updated successfully');

  // Show loading state for order creation
  isCreatingOrder.value = true;
  orderCreationMessage.value = '✅ Payment successful! Creating your order...';

  // Trigger order creation
  console.log('[Checkout] Triggering payNow() after successful Helcim payment to create order');

  try {
    await payNow();
    // Loading state will be cleared on redirect to success page
  } catch (error: any) {
    console.error('[Checkout] Order creation after payment failed:', getSafeErrorLogDetails(error));
    paymentError.value = 'Your payment was received, but we could not finish the order automatically. Do not pay again; contact customer service for help.';
    isCreatingOrder.value = false;
    orderCreationMessage.value = '';
  }
};

const handleHelcimFailed = (error: any) => {
  console.error('[Checkout] Helcim payment failed:', getSafeErrorLogDetails(error));
  helcimPaymentComplete.value = false;
  isPaid.value = false;
  paymentError.value = getSafePaymentErrorMessage(error);
};

// The charge succeeded but the order could not be finished. Show the hard do-not-reorder notice
// and immediately try to reconcile the paid charge into a real order (server-side find-or-create,
// de-duplicated — never charges again). This is the Demetrius-incident path: had the first
// attempt's lost success been auto-recovered, there would have been no retry and no second charge.
const handlePaymentCapturedFailure = async (result: any) => {
  console.warn('[Checkout] Payment captured but order unfinished — entering recovery flow. Identifiers were withheld.');

  isCreatingOrder.value = false;
  orderCreationMessage.value = '';
  paymentError.value = null; // the hard notice replaces the generic red box
  paymentCapturedTxnId.value = String(result?.transactionId || '');
  paymentCaptured.value = true;

  await attemptStrandedRecovery();
};

const attemptStrandedRecovery = async () => {
  if (!paymentCapturedTxnId.value) {
    autoRecoveryFailed.value = true;
    return;
  }

  isAutoRecovering.value = true;
  autoRecoveryFailed.value = false;
  try {
    const res: any = await $fetch('/api/recover-helcim-order', {
      method: 'POST',
      // Attempt id + email allow adoption of an order that completed server-side even when no
      // stranded record was ever written (order created, response/redirect lost).
      body: {
        transactionId: paymentCapturedTxnId.value,
        checkoutAttemptId: getOrCreateAttemptId(),
        email: customer.value?.billing?.email || '',
      },
    });

    if (res?.recovered && res.order) {
      console.log('[Checkout] Stranded charge auto-recovered into an order.');
      await handleHelcimRecovered({
        orderId: res.order.databaseId ?? res.order.id,
        orderKey: res.order.orderKey || '',
        orderNumber: res.order.orderNumber ?? res.order.databaseId ?? res.order.id,
      });
      return;
    }

    console.warn('[Checkout] Auto-recovery did not produce an order. Response details were withheld.');
    autoRecoveryFailed.value = true;
  } catch (error: any) {
    console.error('[Checkout] Auto-recovery failed:', getSafeErrorLogDetails(error));
    autoRecoveryFailed.value = true;
  } finally {
    isAutoRecovering.value = false;
  }
};

// The duplicate-charge guard blocked a second charge and the customer chose to retrieve the order
// their already-successful payment should have created. The server reconciled it (find-or-create,
// de-duplicated), so finish exactly like a normal success: clear the cart and go to the receipt.
const handleHelcimRecovered = async (order: {orderId: any; orderKey?: string; orderNumber?: any}) => {
  console.log('[Checkout] Helcim order recovered. Identifiers were withheld.');
  helcimPaymentComplete.value = true;
  isPaid.value = true;
  paymentError.value = null;
  // NOTE: the attempt id is deliberately NOT cleared here. The receipt page clears it once it
  // actually renders — if this navigation fails, the duplicate-charge guard stays armed and a
  // retry is blocked + routed back to recovery instead of charging again.

  try {
    await emptyCart();
    await refreshCart();
  } catch (cartError) {
    console.error('[Checkout] Cart cleanup after recovery failed:', getSafeErrorLogDetails(cartError));
  }

  const {orderId, orderKey, orderNumber} = order;
  const receiptUrl = `/checkout/order-received/${orderId}/?key=${orderKey || ''}&number=${encodeURIComponent(String(orderNumber ?? orderId))}`;
  try {
    await navigateTo(receiptUrl);
  } catch (navError) {
    console.warn('[Checkout] SPA navigation to receipt failed; hard-navigating:', getSafeErrorLogDetails(navError));
    window.location.assign(receiptUrl);
    return;
  }
  // Watchdog: a silent SPA-navigation failure (stale chunk after a deploy) must not strand a
  // paid customer on the checkout page — hard-navigate to the receipt if it hasn't taken over.
  setTimeout(() => {
    if (!window.location.pathname.includes('order-received')) {
      console.warn('[Checkout] Receipt page did not take over after recovery — hard-navigating');
      window.location.assign(receiptUrl);
    }
  }, 4000);
};

const handleHelcimComplete = (result: any) => {
  console.log('[Checkout] Helcim payment completion received. Payment details were withheld.');

  if (result.success) {
    // Include cardToken in the transactionData if present in result
    const enrichedTransactionData = {
      ...result.transactionData,
      cardToken: result.cardToken || result.transactionData?.cardToken,
    };
    handleHelcimSuccess(enrichedTransactionData);
  } else {
    handleHelcimFailed(result.error);
  }
};

// Suppressed while the payment-captured notice is up: that state must never render as a generic
// "try again" error for a customer whose card was already charged.
const hasPaymentError = computed(() => paymentError.value && !isSubmitting.value && !paymentCaptured.value);

// Computed property for Helcim amount that includes tax and is reactive
// Converts USD cart total to CAD using the exchange rate
// Uses EXACT conversion (no .99 rounding) — payment amounts must be precise
const helcimAmount = computed(() => {
  if (!cart.value?.total) return 0;

  console.log(`[DEBUG Checkout] Raw cart values:`, {
    cartTotal: cart.value.total,
    cartRawTotal: cart.value.rawTotal,
    cartSubtotal: cart.value.subtotal,
    cartTotalTax: cart.value.totalTax,
    exchangeRate: exchangeRate.value,
  });

  // Prefer rawTotal if available — it's the exact numeric total from WooCommerce
  // (already in the cart's currency, no formatting/conversion artifacts)
  if (cart.value.rawTotal) {
    const raw = parseFloat(cart.value.rawTotal);
    if (!isNaN(raw) && raw > 0) {
      console.log(`[DEBUG Checkout] Helcim amount (from rawTotal):`, {rawTotal: cart.value.rawTotal, amount: raw});
      return raw;
    }
  }

  // Fallback: convert formatted total string to CAD (exact, NO .99 rounding)
  if (exchangeRate.value) {
    const cadNumericString = convertToCAD(cart.value.total, exchangeRate.value); // roundTo99=false (default)
    if (cadNumericString) {
      const cadAmount = parseFloat(cadNumericString) || 0;
      console.log(`[DEBUG Checkout] Helcim amount (CAD converted, exact):`, {
        originalString: cart.value.total,
        cadNumericString: cadNumericString,
        cadAmount: cadAmount,
      });
      return cadAmount;
    }
  }

  // Fallback: parse the total amount string directly (e.g., "$2.24 CAD" -> 2.24)
  const totalStr = cart.value.total.replace(/[^\d.-]/g, '');
  const totalInDollars = parseFloat(totalStr) || 0;

  console.log(`[DEBUG Checkout] Helcim amount (fallback - no conversion):`, {
    originalString: cart.value.total,
    cleanedString: totalStr,
    parsedDollars: totalInDollars,
  });

  return totalInDollars;
});

// Helper to parse price strings to numbers (USD values)
const parsePrice = (priceStr: string | null | undefined): number => {
  if (!priceStr) return 0;
  const cleaned = priceStr.replace(/[^0-9.-]/g, '');
  return parseFloat(cleaned) || 0;
};

// Helper to convert a price string to CAD numeric value for PAYMENT processing
// Uses EXACT conversion (no .99 rounding) — payment amounts must match precisely
const convertPriceToCAD = (priceStr: string | null | undefined): number => {
  if (!priceStr) return 0;
  if (exchangeRate.value) {
    // EXACT conversion — no .99 rounding for payment amounts
    const cadNumericString = convertToCAD(priceStr, exchangeRate.value); // roundTo99=false (default)
    if (cadNumericString) {
      return parseFloat(cadNumericString) || 0;
    }
  }
  // Fallback to parsing without conversion
  return parsePrice(priceStr);
};

const convertPriceToCADExact = convertPriceToCAD;

// Computed property for Helcim line items - provides order backup in Helcim if WP fails
// Converts USD prices to CAD with EXACT conversion (no .99 rounding for payment)
// IMPORTANT: Uses subtotal (price WITHOUT tax) - tax is passed separately via taxAmount prop
const helcimLineItems = computed(() => {
  if (!cart.value?.contents?.nodes) return [];

  const items = cart.value.contents.nodes.map((item: any) => {
    const productNode = item.variation?.node || item.product?.node;
    const name = productNode?.name || 'Product';
    const sku = productNode?.sku || '';

    // Use SUBTOTAL (without tax) - tax is passed separately to Helcim
    // Exact conversion (no .99 rounding) for payment accuracy
    const lineSubtotal = convertPriceToCAD(item.subtotal || item.total);
    const quantity = item.quantity || 1;
    const unitPrice = quantity > 0 ? lineSubtotal / quantity : lineSubtotal;

    return {
      description: name,
      quantity: quantity,
      price: parseFloat(unitPrice.toFixed(2)), // Round to 2 decimal places
      total: parseFloat(lineSubtotal.toFixed(2)), // Required by Helcim API
      ...(sku && {sku: sku}),
    };
  });

  return items;
});

// Computed property for shipping amount - converted to CAD (exact)
const helcimShippingAmount = computed(() => {
  if (!cart.value?.shippingTotal) return 0;
  return convertPriceToCAD(cart.value.shippingTotal);
});

// Computed property for selected shipping method name
// Returns the label of the selected shipping method, or empty string if none
const helcimShippingMethod = computed(() => {
  const chosenMethodId = cart.value?.chosenShippingMethods?.[0];
  if (!chosenMethodId) return '';

  // Find the label from available shipping methods
  const rates = cart.value?.availableShippingMethods?.[0]?.rates || [];
  const selectedRate = rates.find((rate: any) => rate.id === chosenMethodId);
  return selectedRate?.label || chosenMethodId; // Fallback to ID if label not found
});

// Computed property for tax amount - converted to CAD (exact)
const helcimTaxAmount = computed(() => {
  if (!cart.value?.totalTax) return 0;
  return convertPriceToCAD(cart.value.totalTax);
});

// Computed property for discount amount - converted to CAD (exact)
const helcimDiscountAmount = computed(() => {
  if (!cart.value?.discountTotal) return 0;
  return convertPriceToCAD(cart.value.discountTotal);
});

// Computed property for customer info to pass to Helcim
const helcimCustomerInfo = computed(() => {
  if (!customer.value?.billing) return null;

  const billing = customer.value.billing;
  return {
    name: `${billing.firstName || ''} ${billing.lastName || ''}`.trim(),
    email: billing.email || '',
    phone: billing.phone || '',
    billingAddress: {
      address1: billing.address1 || '',
      address2: billing.address2 || '',
      city: billing.city || '',
      state: billing.state || '',
      country: billing.country || 'CA',
      postcode: billing.postcode || '',
    },
  };
});

// Computed to show Helcim card - ALWAYS show since Helcim is our ONLY payment method
const shouldShowHelcimCard = computed(() => {
  // ALWAYS show Helcim card when we have a cart with items
  // This ensures Helcim loads regardless of paymentGateways state
  const hasCart = cart.value && !cart.value.isEmpty;

  // Also check if currently selected method is Helcim (backup check)
  const isCurrentlyHelcim = orderInput.value.paymentMethod?.id === 'cod' && orderInput.value.paymentMethod?.title?.includes('Helcim');

  // Also show if we have a completed Helcim payment (prevents disappearing during cart updates)
  const hasHelcimPayment = helcimPaymentComplete.value || helcimTransactionData.value;

  // Keep showing if user just closed modal (so they can try again)
  const userClosedModal = helcimModalClosed.value && !helcimPaymentComplete.value;

  // ALWAYS show when cart has items - Helcim is the only payment method
  const shouldShow = hasCart || isCurrentlyHelcim || hasHelcimPayment || userClosedModal;

  console.log('[shouldShowHelcimCard] Evaluation:', {
    hasCart,
    isCurrentlyHelcim,
    hasHelcimPayment,
    userClosedModal,
    paymentMethodId: orderInput.value.paymentMethod?.id,
    paymentMethodTitle: orderInput.value.paymentMethod?.title,
    helcimModalClosed: helcimModalClosed.value,
    helcimPaymentComplete: helcimPaymentComplete.value,
    result: shouldShow,
  });

  return shouldShow;
});
useSeoMeta({
  title: t('messages.shop.checkout'),
});
</script>

<template>
  <div class="flex flex-col min-h-[600px] relative">
    <!-- Order Creation Loading Overlay -->
    <Transition name="fade">
      <div v-if="isCreatingOrder" class="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50" style="backdrop-filter: blur(4px)">
        <div class="bg-white rounded-lg shadow-2xl p-8 max-w-md mx-4">
          <div class="flex flex-col items-center text-center">
            <LoadingIcon color="#059669" size="64" class="mb-4" />
            <h3 class="text-2xl font-bold text-gray-800 mb-2">Processing Your Order</h3>
            <p class="text-gray-600 mb-4">{{ orderCreationMessage }}</p>
            <div class="flex items-center gap-2 text-sm text-gray-500">
              <Icon name="ion:checkmark-circle" size="20" class="text-green-600" />
              <span>Payment successful</span>
            </div>
            <div class="flex items-center gap-2 text-sm text-gray-500 mt-2">
              <LoadingIcon color="#6B7280" size="16" />
              <span>Creating order...</span>
            </div>
            <p class="text-xs text-gray-400 mt-4">Please wait, do not close this page</p>
          </div>
        </div>
      </div>
    </Transition>

    <template v-if="cart && customer">
      <div v-if="cart.isEmpty" class="flex flex-col items-center justify-center flex-1 mb-12">
        <!-- Empty cart content - unchanged -->
        <Icon name="ion:cart-outline" size="156" class="opacity-25 mb-5" />
        <h2 class="text-2xl font-bold mb-2">
          {{ $t('messages.shop.cartEmpty') }}
        </h2>
        <span class="text-gray-400 mb-4">{{ $t('messages.shop.addProductsInYourCart') }}</span>
        <NuxtLink
          to="/products"
          class="flex items-center justify-center gap-3 p-2 px-3 mt-4 font-semibold text-center text-white rounded-lg shadow-md bg-primary hover:bg-primary-dark">
          {{ $t('messages.shop.browseOurProducts') }}
        </NuxtLink>
      </div>

      <form v-else class="container flex flex-wrap items-start gap-8 my-16 justify-evenly lg:gap-20" @submit.prevent="payNow">
        <!-- Backorder / Clearance / Upsell Notice Banners -->
        <div v-if="hasAnyNotices || hasUpsellNotices" class="w-full flex flex-col gap-2">
          <CartNotice v-if="hasBackorderItems" type="warning" dismissible :message="$t('messages.notices.backorderBanner')" />
          <CartNotice v-if="hasClearanceItems" type="warning" icon="ion:pricetag" dismissible :message="$t('messages.notices.clearanceBanner')" />
          <UpsellCartNotice compact />
        </div>

        <div class="grid w-full max-w-2xl gap-8 checkout-form md:flex-1">
          <!-- Customer details section -->
          <div v-if="!viewer && customer.billing">
            <h2 class="w-full mb-2 text-2xl font-semibold leading-none">Contact Information</h2>
            <p class="mt-1 text-sm text-gray-500">
              Already have an account?
              <a href="/my-account" class="text-primary text-semibold">Log in</a>.
            </p>
            <div class="w-full mt-4">
              <label for="email">{{ $t('messages.billing.email') }} <span class="text-red-500">*</span></label>
              <input
                v-model="customer.billing.email"
                placeholder="johndoe@email.com"
                autocomplete="email"
                type="email"
                name="email"
                :class="{'has-error': isInvalidEmail}"
                @blur="checkEmailOnBlur(customer.billing.email)"
                @input="checkEmailOnInput(customer.billing.email)"
                required />
              <Transition name="scale-y" mode="out-in">
                <div v-if="isInvalidEmail" class="mt-1 text-sm text-red-500">Invalid email address</div>
              </Transition>
            </div>
            <!-- Account creation section -->
            <div v-if="orderInput.createAccount">
              <div class="w-full mt-4">
                <label for="username">{{ $t('messages.account.username') }}</label>
                <input v-model="orderInput.username" placeholder="johndoe" autocomplete="username" type="text" name="username" required />
              </div>
              <div class="w-full my-2" v-if="orderInput.createAccount">
                <label for="password">{{ $t('messages.account.password') }}</label>
                <PasswordInput id="password" class="my-2" v-model="orderInput.password" placeholder="••••••••••" :required="true" />
              </div>
            </div>
            <!-- Disabled create account due to turnstyle issues on checkout -->
            <!-- <div v-if="!viewer" class="flex items-center gap-2 my-2">
              <label for="creat-account">Create an account?</label>
              <input
                id="creat-account"
                v-model="orderInput.createAccount"
                type="checkbox"
                name="creat-account"
              />
            </div> -->
          </div>

          <!-- Billing details section -->
          <div>
            <h2 class="w-full mb-3 text-2xl font-semibold">
              {{ $t('messages.billing.billingDetails') }}
            </h2>
            <BillingDetails v-model="customer.billing" />
          </div>

          <!-- Ship to different address section -->
          <label v-if="cart.availableShippingMethods.length > 0" for="shipToDifferentAddress" class="flex items-center gap-2">
            <span>{{ $t('messages.billing.differentAddress') }}</span>
            <input id="shipToDifferentAddress" v-model="orderInput.shipToDifferentAddress" type="checkbox" name="shipToDifferentAddress" />
          </label>

          <!-- Shipping details section -->
          <Transition name="scale-y" mode="out-in">
            <div v-if="orderInput.shipToDifferentAddress">
              <h2 class="mb-4 text-xl font-semibold">
                {{ $t('messages.general.shippingDetails') }}
              </h2>
              <ShippingDetails v-model="customer.shipping" />
            </div>
          </Transition>

          <!-- Shipping methods section -->
          <!-- Rates are shown ONLY after the customer confirms their shipping address this session.
               This prevents a WooCommerce rate computed for a pre-filled/stale (logged-in) address
               from displaying before the address is verified. -->
          <div v-if="cart.availableShippingMethods.length && showShippingRates">
            <h3 class="mb-4 text-xl font-semibold">
              {{ $t('messages.general.shippingSelect') }}
            </h3>
            <ShippingOptions
              :options="cart?.availableShippingMethods?.[0]?.rates || []"
              :active-option="cart?.chosenShippingMethods?.[0] || ''"
              @shipping-changed="refreshCart" />
          </div>
          <!-- Shipping loading spinner: shown when address is confirmed but rates haven't loaded yet -->
          <div v-else-if="showShippingRates && isUpdatingCart" class="flex items-center gap-2 py-4">
            <LoadingIcon size="20" />
          </div>
          <!-- Confirm CTA: address is complete (e.g. pre-filled for a logged-in customer) but not yet
               confirmed this session. One tap reveals + recalculates rates without re-typing. -->
          <div v-else-if="isShippingAddressComplete && !shippingAddressConfirmed">
            <h3 class="mb-2 text-xl font-semibold">
              {{ $t('messages.general.shippingSelect') }}
            </h3>
            <p class="mb-3 text-sm text-gray-500">Confirm your shipping address to see available shipping options.</p>
            <button
              type="button"
              class="rounded-lg bg-gray-800 px-5 py-2.5 font-semibold text-white transition-colors hover:bg-gray-900"
              @click="confirmShippingAddress">
              Confirm shipping address
            </button>
          </div>
          <!-- Address incomplete: prompt the customer to enter it. -->
          <div v-else-if="cart.availableShippingMethods.length" class="py-2 text-sm italic text-gray-400">
            Enter your shipping address above to see shipping options.
          </div>

          <!-- Payment methods section - ALWAYS show since Helcim is required -->
          <div class="mt-2 col-span-full">
            <h2 class="mb-4 text-xl font-semibold">
              {{ $t('messages.billing.paymentOptions') }}
            </h2>
            <PaymentOptions v-model="orderInput.paymentMethod" class="mb-4" :paymentGateways="effectivePaymentGateways" />

            <!-- Other payment methods info -->
            <div
              v-if="orderInput.paymentMethod?.id && !(orderInput.paymentMethod?.id === 'cod' && orderInput.paymentMethod?.title?.includes('Helcim'))"
              class="mt-4">
              <div class="p-4 bg-gray-50 rounded-lg border border-gray-200">
                <div class="flex items-center gap-3">
                  <Icon name="ion:information-circle" size="20" class="text-blue-600" />
                  <div>
                    <div class="font-medium text-gray-800">
                      {{ orderInput.paymentMethod.title }}
                    </div>
                    <div v-if="orderInput.paymentMethod.description" class="text-sm text-gray-600 mt-1" v-html="orderInput.paymentMethod.description"></div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Order note section -->
          <div>
            <h2 class="mb-4 text-xl font-semibold">{{ $t('messages.shop.orderNote') }} ({{ $t('messages.general.optional') }})</h2>
            <textarea
              id="order-note"
              v-model="orderInput.customerNote"
              name="order-note"
              class="w-full min-h-[100px]"
              rows="4"
              :placeholder="$t('messages.shop.orderNotePlaceholder')"></textarea>
          </div>
        </div>

        <!-- Order summary section -->
        <OrderSummary>
          <div v-if="hasPaymentError" class="mb-4 p-3 text-sm text-red-600 bg-red-50 rounded-md">
            {{ paymentError }}
          </div>

          <!-- HARD payment-captured notice: the charge went through but the order needs finishing.
               Replaces the generic "try again" error that caused a real double charge. -->
          <div v-if="paymentCaptured" class="mb-4 p-4 bg-yellow-50 rounded-lg border border-yellow-300">
            <div class="flex items-start gap-3">
              <Icon name="ion:checkmark-circle" size="24" class="text-yellow-600 mt-0.5 flex-shrink-0" />
              <div class="flex-1">
                <div class="font-medium text-yellow-800 mb-1">Your payment went through — do not pay again</div>
                <p class="text-sm text-yellow-700">
                  We received your payment, but hit a problem finishing your order automatically. Please do
                  <strong>not</strong> place the order again — your card would be charged twice.
                </p>

                <div v-if="isAutoRecovering" class="flex items-center gap-2 mt-3 text-sm text-yellow-800">
                  <LoadingIcon size="18" />
                  <span>Retrieving your order…</span>
                </div>

                <template v-else-if="autoRecoveryFailed">
                  <p class="text-sm text-yellow-700 mt-2">
                    Payment reference: <span class="font-mono font-medium">{{ paymentCapturedTxnId || 'unavailable' }}</span>
                  </p>
                  <p class="text-sm text-yellow-700 mt-1">
                    Please contact
                    <a :href="`mailto:${customerServiceEmail}`" class="underline font-medium">{{ customerServiceEmail }}</a>
                    with this reference and we will finish your order right away — you will not be charged again.
                  </p>
                  <button
                    type="button"
                    class="mt-3 rounded-lg bg-yellow-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-yellow-700"
                    @click="attemptStrandedRecovery">
                    Try retrieving my order again
                  </button>
                </template>
              </div>
            </div>
          </div>

          <!-- Helcim Card Component in Order Summary (hidden while the payment-captured notice is up
               so there is no pay affordance for an already-charged purchase) -->
          <div v-if="shouldShowHelcimCard && !paymentCaptured" class="mt-4">
            <HelcimCard
              ref="helcimCardRef"
              :amount="helcimAmount"
              :checkout-disabled="isCheckoutDisabled"
              currency="CAD"
              :line-items="helcimLineItems"
              :shipping-amount="helcimShippingAmount"
              :shipping-method="helcimShippingMethod"
              :tax-amount="helcimTaxAmount"
              :discount-amount="helcimDiscountAmount"
              :customer-info="helcimCustomerInfo"
              @ready="handleHelcimReady"
              @error="handleHelcimError"
              @payment-success="handleHelcimSuccess"
              @payment-failed="handleHelcimFailed"
              @payment-complete="handleHelcimComplete"
              @order-recovered="handleHelcimRecovered" />
          </div>

          <!-- Turnstile security verification - invisible widget -->
          <div v-if="isTurnstileEnabled && !shouldShowHelcimCard" class="mt-4 mb-4">
            <ClientOnly>
              <VueTurnstile
                ref="turnstileWidget"
                v-model="turnstileToken"
                :site-key="config.public.turnstile?.siteKey"
                theme="light"
                size="invisible"
                @verify="
                  () => {
                    turnstileError = '';
                  }
                "
                @error="
                  () => {
                    turnstileError = 'Security check failed. Please refresh the page.';
                  }
                " />
            </ClientOnly>
            <div v-if="turnstileError" class="text-red-500 text-sm mt-2">
              {{ turnstileError }}
            </div>
          </div>

          <!-- Standard checkout button - shown for all non-Helcim payments -->
          <button
            v-if="!shouldShowHelcimCard"
            type="submit"
            class="flex items-center justify-center w-full gap-3 p-3 mt-4 font-semibold text-center text-white rounded-lg shadow-md bg-primary hover:bg-primary-dark disabled:cursor-not-allowed disabled:bg-gray-400"
            :disabled="isCheckoutDisabled || isSubmitting">
            {{ buttonText }}
            <LoadingIcon v-if="isProcessingOrder || isSubmitting" color="#fff" size="18" />
          </button>
        </OrderSummary>
      </form>
    </template>
    <LoadingIcon v-else class="m-auto" />
  </div>
</template>

<style lang="postcss">
/* Turnstile widget in checkout - visible inline widget */
.turnstile-checkout-widget {
  display: flex;
  justify-content: center;
  align-items: center;
  min-height: 65px;
  margin: 0 auto;
}

/* Ensure Turnstile iframe is centered and properly sized */
.turnstile-checkout-widget iframe {
  margin: 0 auto;
  display: block;
}

.checkout-form input[type='text'],
.checkout-form input[type='email'],
.checkout-form input[type='tel'],
.checkout-form input[type='password'],
.checkout-form textarea,
.checkout-form select {
  @apply bg-white border rounded-md outline-none border-gray-300 shadow-sm w-full py-2 px-4;
}

.checkout-form input.has-error,
.checkout-form textarea.has-error {
  @apply border-red-500;
}

.checkout-form label {
  @apply my-1.5 text-xs text-gray-600 uppercase;
}

/* Fade transition for loading overlay */
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
