<script setup lang="ts">
import type { Product } from '#types/gql';

const { removeFromWishlist } = useWishlist();
const { product } = defineProps<{ product: Product }>();
</script>

<template>
  <li class="flex items-center gap-3 py-4 sm:gap-4">
    <NuxtLink v-if="product.slug" class="shrink-0" :to="`/product/${decodeURIComponent(product.slug)}`">
      <img
        class="rounded-lg object-cover h-16 w-16"
        :src="product.image?.cartSourceUrl || product.image?.sourceUrl || '/images/placeholder.jpg'"
        :alt="product.image?.altText || product.name || 'Product image'"
        :title="product.image?.altText || product.name || 'Product image'"
        width="64"
        height="64"
        loading="lazy" />
    </NuxtLink>
    <div class="min-w-0 wrap-anywhere">
      <NuxtLink v-if="product.slug" class="font-medium hover:underline" :to="`/product/${decodeURIComponent(product.slug)}`">{{ product.name }}</NuxtLink>
      <ProductPrice :sale-price="product.salePrice ?? undefined" :regular-price="product.regularPrice ?? undefined" class="mt-1 text-sm" />
    </div>
    <Button
      v-if="product.databaseId"
      variant="ghost"
      class="ml-auto size-10 shrink-0 p-0 text-gray-500 hover:text-gray-900"
      icon="ion:close-outline"
      :aria-label="$t('shop.wishlistRemove')"
      @click="removeFromWishlist(product.databaseId)" />
  </li>
</template>
