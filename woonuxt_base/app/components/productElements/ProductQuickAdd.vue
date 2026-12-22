<script lang="ts">
import { createSharedComposable } from '@vueuse/core';
import { ProductTypesEnum, StockStatusEnum } from '#gql/default';
import type { Product } from '#types/gql';

// Share one cart watcher across the grid.
const useQuickAddCart = createSharedComposable(useCart);
</script>

<script setup lang="ts">
const { product, productLink } = defineProps<{ product: Product; productLink: string }>();
const { t } = useI18n();
const { cart, addToCart, isOptimisticCartMode, isCartMutating } = useQuickAddCart();
const adding = ref(false);
const loading = computed(() => adding.value && !isOptimisticCartMode.value);

const action = computed(() => {
  const purchasable = 'purchasable' in product && product.purchasable;
  const inStock = product.stockStatus === StockStatusEnum.InStock || product.stockStatus === StockStatusEnum.OnBackorder;
  if (product.type === ProductTypesEnum.Simple && product.databaseId && purchasable && inStock) {
    return { label: t('shop.addToCart') };
  }
  if (product.type === ProductTypesEnum.External && 'externalUrl' in product && product.externalUrl && /^https?:\/\//i.test(product.externalUrl)) {
    return { label: product.buttonText || t('shop.buyProduct'), to: product.externalUrl, icon: 'ion:open-outline' };
  }
  if (!product.slug) return null;

  let label = t('shop.readMore');
  if (product.type === ProductTypesEnum.Variable && purchasable) label = t('shop.selectOptions');
  if (product.type === ProductTypesEnum.Grouped) label = t('shop.viewProducts');
  return { label, to: productLink, icon: 'ion:chevron-forward-outline' };
});

const disabled = computed(() => {
  if (!isOptimisticCartMode.value && isCartMutating.value) return true;
  if (!('soldIndividually' in product && product.soldIndividually)) return false;
  return cart.value?.contents?.nodes.some((item) => item.product?.node?.databaseId === product.databaseId);
});

async function quickAdd() {
  if (!action.value || action.value.to || adding.value || disabled.value) return;
  adding.value = true;
  try {
    await addToCart({ productId: product.databaseId, quantity: 1 }, { product });
  } finally {
    adding.value = false;
  }
}
</script>

<template>
  <div v-if="action" class="mt-auto px-2 pt-1 pb-2">
    <Button
      variant="secondary"
      size="sm"
      class="w-full min-h-10 sm:min-h-9 gap-1.5 px-1.5 bg-white border border-gray-200 text-gray-700 font-medium text-center hover:bg-white hover:border-primary/50 hover:text-primary focus-visible:ring-primary/50 active:bg-primary/5"
      :to="action.to"
      :icon="action.icon"
      icon-position="right"
      :aria-label="[action.label, product.name].join(' ')"
      :disabled="!action.to && disabled"
      :loading="loading"
      @click="quickAdd">
      <Icon v-if="!action.to && !loading" name="ion:cart-outline" mode="svg" size="16" class="shrink-0 [&_path]:stroke-[44]" />
      {{ action.label }}
    </Button>
  </div>
</template>
