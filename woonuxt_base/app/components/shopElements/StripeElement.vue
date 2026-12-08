<script setup lang="ts">
import type { Appearance, Stripe, StripeElements, StripePaymentElement } from '@stripe/stripe-js';

const props = defineProps<{ stripe: Stripe; clientSecret: string }>();
const emit = defineEmits<{ updateElement: [element: StripeElements | null, clientSecret: string] }>();
let paymentElement: StripePaymentElement | undefined;
const clientSecret = props.clientSecret;

const resolveRootCssVariable = (name: string, fallback: string): string => {
  if (!import.meta.client) return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
};

const resolveBodyFontFamily = (): string => {
  if (!import.meta.client) return 'inherit';
  return getComputedStyle(document.body).fontFamily || 'inherit';
};

const stripeAppearance = computed<Appearance>(() => {
  const primaryColor = resolveRootCssVariable('--color-primary', '#7f54b2');
  const inputBorderColor = '#d1d5db';
  const inputBackgroundColor = '#f9fafb';
  const insetShadowColor = 'rgba(15, 23, 42, 0.06)';

  return {
    theme: 'flat',
    labels: 'above' as const,
    inputs: 'spaced' as const,
    variables: {
      colorPrimary: primaryColor,
      colorDanger: '#ef4444',
      fontFamily: resolveBodyFontFamily(),
      fontSizeBase: '16px',
      borderRadius: '6px',
    },
    rules: {
      '.Input': {
        backgroundColor: inputBackgroundColor,
        border: `1px solid ${inputBorderColor}`,
        padding: '10px 12px',
        boxShadow: `inset 0 1px 2px ${insetShadowColor}`,
      },
      '.Input:focus': {
        borderColor: 'var(--colorPrimary)',
        boxShadow: '0 0 0 1px var(--colorPrimary)',
      },
      '.Input--invalid': {
        borderColor: 'var(--colorDanger)',
        boxShadow: '0 0 0 1px var(--colorDanger)',
      },
    },
  };
});

onMounted(() => {
  const elements = props.stripe.elements({ clientSecret, appearance: stripeAppearance.value });
  paymentElement = elements.create('payment', {
    layout: 'tabs',
    paymentMethodOrder: ['card', 'apple_pay', 'google_pay', 'paypal'],
    fields: {
      billingDetails: {
        name: 'auto',
        email: 'auto',
        phone: 'auto',
        address: 'auto',
      },
    },
    wallets: {
      applePay: 'auto',
      googlePay: 'auto',
    },
  });
  paymentElement.mount('#payment-element');
  emit('updateElement', elements, clientSecret);
});

onUnmounted(() => {
  paymentElement?.destroy();
  emit('updateElement', null, clientSecret);
});
</script>

<template>
  <div class="stripe-elements-container">
    <div id="payment-element" class="stripe-element"></div>
  </div>
</template>

<style scoped>
@reference "#tailwind";

.stripe-elements-container,
.stripe-element {
  @apply w-full;
}
</style>
