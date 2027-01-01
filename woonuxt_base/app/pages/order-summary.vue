<script setup lang="ts">
import { OrderStatusEnum } from '#gql/default';
import type { Order } from '#types/gql';

const { query, params, name } = useRoute();
const { formatDate, getErrorMessage } = useHelpers();
const { t } = useI18n();
const { cart, emptyCart, refreshCart } = useCart();
const { viewer } = useAuth();
const gql = useWooGraphQL();

const order = ref<Order | null>(null);
const fetchDelay = ref<boolean>(query.fetch_delay === 'true');
const delayLength = 2500;
const isLoaded = ref<boolean>(false);
const errorMessage = ref('');

const isSummaryPage = computed<boolean>(() => name === 'order-summary' || name === 'order-summary-detail');
const isCheckoutPage = computed<boolean>(() => name === 'order-received');
const orderIsNotCompleted = computed<boolean>(() => order.value?.status !== OrderStatusEnum.Completed);
const hasDiscount = computed<boolean>(() => !!Number.parseFloat(order.value?.rawDiscountTotal || '0'));
const downloadableItems = computed(() => order.value?.downloadableItems?.nodes || []);
const hasClearedCart = ref<boolean>(false);

watch(viewer, (user) => {
  if (user) return;
  order.value = null;
  return navigateTo('/my-account', { replace: true });
});

const readStoredOrderFallback = (): Order | null => {
  if (!import.meta.client) return null;

  const fallbackKey = typeof query.order_fallback_key === 'string' ? query.order_fallback_key : null;
  if (!fallbackKey) return null;

  const storageKey = `woonuxt:order-fallback:${fallbackKey}`;

  try {
    const rawFallback = window.sessionStorage.getItem(storageKey);
    window.sessionStorage.removeItem(storageKey);
    if (!rawFallback) return null;

    const parsedFallback = JSON.parse(rawFallback) as Order;
    if (String(parsedFallback.databaseId ?? '') !== String(params.orderId ?? '')) return null;

    const requestOrderKey = typeof query.key === 'string' ? query.key : null;
    if (requestOrderKey && parsedFallback.orderKey && parsedFallback.orderKey !== requestOrderKey) return null;

    return parsedFallback;
  } catch {
    window.sessionStorage.removeItem(storageKey);
    return null;
  }
};

const clearCartIfNeeded = async () => {
  if (hasClearedCart.value || !isCheckoutPage.value || !order.value) return;
  hasClearedCart.value = true;
  await emptyCart();
  await refreshCart();
};

onBeforeMount(() => {
  const shouldCloseChildWindow = isCheckoutPage.value && !!(query.cancel_order || query.from_paypal || query.PayerID);

  if (!shouldCloseChildWindow) {
    order.value = readStoredOrderFallback();
  }

  /**
   * This is to close the child PayPal window we open on the checkout page.
   * It will fire off an event that redirects the parent window to the order summary page.
   */
  if (shouldCloseChildWindow) window.close();
});

onMounted(async () => {
  await getOrder();

  // Clear the cart once the order is confirmed to be loaded.
  await clearCartIfNeeded();

  /**
   * WooCommerce sometimes takes a while to update the order status.
   * This is a workaround to fetch the order again after a delay.
   * The length of the delay might need to be adjusted depending on your server.
   */

  if (isCheckoutPage.value && fetchDelay.value && orderIsNotCompleted.value) {
    setTimeout(() => {
      getOrder();
    }, delayLength);
  }
});

watch(
  () => cart.value,
  () => {
    void clearCartIfNeeded();
  },
  { immediate: true },
);

async function getOrder() {
  try {
    const { customer } = await gql.getOrder({ id: String(params.orderId) });
    const fetchedOrder = customer?.orders?.nodes?.[0];

    if (fetchedOrder) {
      order.value = fetchedOrder;
      errorMessage.value = '';
    } else if (!order.value) {
      errorMessage.value = 'Could not find order';
    }
  } catch (err: unknown) {
    if (!order.value) {
      errorMessage.value = getErrorMessage(err) || 'Could not find order';
    }
  }
  isLoaded.value = true;
}

const refreshOrder = async () => {
  isLoaded.value = false;
  await getOrder();
};

useSeoMeta({
  title() {
    return isSummaryPage.value ? t('shop.orderSummary') : t('shop.orderReceived');
  },
});
</script>

<template>
  <div
    class="w-full min-h-150 flex items-center p-4 text-gray-800 md:bg-white md:rounded-xl md:mx-auto md:shadow-lg md:my-24 md:mt-8 md:max-w-3xl md:p-16 flex-col">
    <LoadingIcon v-if="!isLoaded" class="flex-1" />
    <template v-else>
      <div v-if="order" class="w-full">
        <template v-if="isSummaryPage">
          <div class="flex items-center gap-4">
            <NuxtLink
              to="/my-account?tab=orders"
              class="inline-flex items-center justify-center p-2 border border-gray-300 rounded-md hover:bg-gray-50 transition-colors"
              title="Back to orders"
              aria-label="Back to orders">
              <Icon name="ion:chevron-back-outline" />
            </NuxtLink>
            <h1 class="text-xl font-semibold text-gray-900">{{ $t('shop.orderSummary') }}</h1>
          </div>
        </template>
        <template v-else-if="isCheckoutPage">
          <div class="flex items-center justify-between w-full mb-2">
            <h1 class="text-xl font-semibold text-gray-900">{{ $t('shop.orderReceived') }}</h1>
            <button
              v-if="orderIsNotCompleted"
              type="button"
              class="inline-flex items-center justify-center p-2 bg-white border border-gray-300 rounded-md hover:bg-gray-50 transition-colors"
              title="Refresh order"
              aria-label="Refresh order"
              @click="refreshOrder">
              <Icon name="ion:refresh-outline" />
            </button>
          </div>
          <p class="text-gray-600">{{ $t('shop.orderThanks') }}</p>
        </template>
        <hr class="my-8 border-gray-200" />
      </div>
      <div v-if="order" class="flex-1 w-full">
        <div class="flex items-start justify-between">
          <div class="w-[21%]">
            <div class="mb-2 text-xs text-gray-400 uppercase">{{ $t('shop.order') }}</div>
            <div class="leading-none text-gray-900">#{{ order.databaseId! }}</div>
          </div>
          <div class="w-[21%]">
            <div class="mb-2 text-xs text-gray-400 uppercase">{{ $t('general.date') }}</div>
            <div class="leading-none text-gray-900">{{ formatDate(order.date) }}</div>
          </div>
          <div class="w-[21%]">
            <div class="mb-2 text-xs text-gray-400 uppercase">{{ $t('general.status') }}</div>
            <OrderStatusLabel v-if="order.status" :order="order" />
          </div>
          <div class="w-[21%]">
            <div class="mb-2 text-xs text-gray-400 uppercase">{{ $t('general.paymentMethod') }}</div>
            <div class="leading-none text-gray-900">{{ order.paymentMethodTitle }}</div>
          </div>
        </div>

        <template v-if="order.lineItems">
          <hr class="my-8 border-gray-200" />

          <div class="grid gap-2">
            <div v-for="item in order.lineItems.nodes" :key="item.id" class="flex items-center justify-between gap-8">
              <NuxtLink v-if="item.product?.node" :to="`/product/${item.product.node.slug}`">
                <NuxtPicture
                  :src="item.variation?.node?.image?.sourceUrl || item.product.node?.image?.sourceUrl || '/images/placeholder.png'"
                  :alt="item.variation?.node?.image?.altText || item.product.node?.image?.altText || 'Product image'"
                  :title="item.variation?.node?.image?.title || item.product.node?.image?.title || 'Product image'"
                  width="64"
                  height="64"
                  loading="lazy"
                  :img-attrs="{ class: 'w-16 h-16 rounded-xl' }" />
              </NuxtLink>
              <div class="flex-1 leading-tight text-gray-900">
                {{ item.variation ? item.variation?.node?.name : item.product?.node.name! }}
              </div>
              <div class="text-sm text-gray-600">Qty. {{ item.quantity }}</div>
              <span class="text-sm font-semibold text-gray-900" v-html="item.total || ''"></span>
            </div>
          </div>
        </template>

        <hr class="my-8 border-gray-200" />

        <div v-if="downloadableItems.length && !orderIsNotCompleted">
          <DownloadableItems :downloadable-items="downloadableItems" />
          <hr class="my-8 border-gray-200" />
        </div>

        <div class="text-gray-800">
          <div class="flex justify-between">
            <span>{{ $t('shop.subtotal') }}</span>
            <span v-html="order.subtotal"></span>
          </div>
          <div class="flex justify-between">
            <span>{{ $t('general.tax') }}</span>
            <span v-html="order.totalTax"></span>
          </div>
          <div class="flex justify-between">
            <span>{{ $t('general.shipping') }}</span>
            <span v-html="order.shippingTotal"></span>
          </div>
          <div v-if="hasDiscount" class="flex justify-between text-primary">
            <span>{{ $t('shop.discount') }}</span>
            <span>- <span v-html="order.discountTotal"></span></span>
          </div>
          <hr class="my-8 border-gray-200" />
          <div class="flex justify-between text-gray-900">
            <span>{{ $t('shop.total') }}</span>
            <span class="font-semibold" v-html="order.total"></span>
          </div>
        </div>
      </div>
      <div v-else-if="errorMessage" class="flex flex-col items-center justify-center flex-1 w-full gap-4 text-center">
        <Icon name="ion:sad-outline" size="96" class="text-gray-700" />
        <h1 class="text-xl font-semibold text-gray-900">Error</h1>
        <div v-if="errorMessage" class="text-sm text-red-500" v-html="errorMessage"></div>
      </div>
    </template>
  </div>
</template>
