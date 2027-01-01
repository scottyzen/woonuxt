<script setup>
const { updateItemQuantity } = useCart();
const { addToWishlist } = useWishlist();
const { FALLBACK_IMG } = useHelpers();
const { storeSettings } = useAppConfig();

const { item } = defineProps({
  item: { type: Object, required: true },
});

const productType = computed(() => (item.variation ? item.variation?.node : item.product?.node));
const productSlug = computed(() => `/product/${decodeURIComponent(item.product.node.slug)}`);
const isLowStock = computed(() => (productType.value.stockQuantity ? productType.value.lowStockAmount >= productType.value.stockQuantity : false));
const imgScr = computed(() => productType.value.image?.cartSourceUrl || productType.value.image?.sourceUrl || item.product.image?.sourceUrl || FALLBACK_IMG);
const regularPrice = computed(() => Number.parseFloat(productType.value.rawRegularPrice));
const salePrice = computed(() => Number.parseFloat(productType.value.rawSalePrice));
const salePercentage = computed(() => Math.round(((regularPrice.value - salePrice.value) / regularPrice.value) * 100) + '%');
const isOptimisticItem = computed(() => String(item.key || '').startsWith('optimistic:'));

const removeItem = () => {
  if (isOptimisticItem.value) return;
  updateItemQuantity(item.key, 0);
};

const moveToWishList = () => {
  addToWishlist(item.product.node);
  removeItem();
};
</script>

<template>
  <SwipeCard class="@container" :disabled="isOptimisticItem" @remove="removeItem">
    <div v-if="productType" class="flex items-center gap-3 group @max-[18rem]:flex-wrap">
      <NuxtLink :to="productSlug" class="size-16 shrink-0 overflow-hidden rounded-md skeleton">
        <NuxtPicture
          width="64"
          height="64"
          :src="imgScr"
          :alt="productType.image?.altText || productType.name"
          :title="productType.image?.title || productType.name"
          loading="lazy"
          :img-attrs="{ class: 'size-full' }" />
      </NuxtLink>
      <div class="flex-1">
        <div class="flex gap-x-2 gap-y-1 flex-wrap items-center">
          <NuxtLink class="leading-tight line-clamp-2 text-gray-900 hover:text-primary" :to="productSlug">{{ productType.name }}</NuxtLink>
          <span v-if="productType.salePrice" class="text-[10px] border-green-200 leading-none bg-green-100 inline-block p-0.5 rounded-sm text-green-600 border">
            Save {{ salePercentage }}
          </span>
          <span v-if="isLowStock" class="text-[10px] border-yellow-200 leading-none bg-yellow-100 inline-block p-0.5 rounded-sm text-orange-500 border">
            Low Stock
          </span>
        </div>
        <ProductPrice class="mt-1 text-xs" :sale-price="productType.salePrice" :regular-price="productType.regularPrice" />
      </div>
      <div class="inline-flex gap-2 flex-col items-end @max-[18rem]:w-full @max-[18rem]:flex-row @max-[18rem]:items-center @max-[18rem]:justify-between">
        <QuantityInput :item />
        <div class="text-xs text-gray-400 group-hover:text-gray-700 flex leading-none items-center">
          <button
            v-if="storeSettings.showMoveToWishlist"
            class="mr-2 pr-2 border-r border-gray-300 disabled:cursor-not-allowed disabled:opacity-50"
            :disabled="isOptimisticItem"
            type="button"
            @click="moveToWishList">
            Move to Wishlist
          </button>
          <button
            title="Remove Item"
            aria-label="Remove Item"
            type="button"
            :disabled="isOptimisticItem"
            class="flex items-center gap-1 hover:text-red-500 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
            @click="removeItem">
            <Icon name="ion:trash" class="hidden md:inline-block" size="12" />
          </button>
        </div>
      </div>
    </div>
  </SwipeCard>
</template>
