<script setup lang="ts">
defineProps<{ embedded?: boolean }>();
const { theList } = useWishlist();
</script>

<template>
  <div :class="!embedded && 'min-h-56 w-full rounded-lg bg-white p-4 shadow md:p-12'">
    <div :class="!embedded && 'container'">
      <div class="mb-5 flex items-center justify-between gap-3">
        <h1 class="text-xl font-semibold text-gray-900">{{ $t('shop.wishlist') }}</h1>
        <span class="text-sm text-gray-600">Items: {{ theList.length }}</span>
      </div>
      <div :class="embedded && 'rounded-lg border border-gray-100 bg-white px-4 shadow-xs sm:px-6'">
        <ClientOnly>
          <ul v-if="theList.length" class="divide-y divide-gray-100">
            <WishListItem v-for="product in theList" :key="product.databaseId" :product="product" />
          </ul>
          <p v-else class="grid min-h-40 place-items-center text-center text-sm text-gray-600">{{ $t('shop.wishlistNoItems') }}</p>
        </ClientOnly>
      </div>
    </div>
  </div>
</template>
