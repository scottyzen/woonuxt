<script setup lang="ts">
const { formatDate } = useHelpers();
const { getOrders, orders } = useAuth();
</script>

<template>
  <AccountList :title="$t('shop.order', 2)" :count="orders?.length" empty-message="No orders found." :refresh="getOrders">
    <table class="w-full text-left text-sm text-gray-600" :aria-label="$t('shop.order', 2)">
      <thead class="text-gray-900 max-sm:sr-only">
        <tr>
          <th scope="col">{{ $t('shop.order') }}</th>
          <th scope="col">{{ $t('general.date') }}</th>
          <th scope="col">{{ $t('general.status') }}</th>
          <th scope="col" class="text-right">{{ $t('shop.total') }}</th>
        </tr>
      </thead>
      <tbody class="divide-y divide-gray-100 sm:border-t sm:border-gray-200">
        <tr
          v-for="order in orders"
          :key="order.orderNumber || String(order.databaseId)"
          class="relative transition-colors hover:bg-gray-50 focus-within:inset-ring-2 focus-within:inset-ring-primary max-sm:grid max-sm:grid-cols-[1fr_auto] max-sm:items-center max-sm:gap-1 max-sm:px-4 max-sm:py-3">
          <td class="font-medium text-gray-900">
            <NuxtLink
              v-if="order.databaseId"
              :to="`/order-summary/${order.databaseId}`"
              :prefetch="false"
              class="text-primary-dark after:absolute after:inset-0 hover:underline focus:outline-none">
              #{{ order.orderNumber || order.databaseId }}
            </NuxtLink>
            <span v-else>{{ order.orderNumber }}</span>
          </td>
          <td class="max-sm:row-start-2 max-sm:text-xs">{{ formatDate(order.date) }}</td>
          <td class="max-sm:col-start-2 max-sm:row-start-2 max-sm:text-right"><OrderStatusLabel v-if="order.status" :order /></td>
          <td class="text-right font-medium text-gray-900 tabular-nums max-sm:col-start-2 max-sm:row-start-1" v-html="order.total"></td>
        </tr>
      </tbody>
    </table>
  </AccountList>
</template>

<style scoped>
@reference "#tailwind";

th {
  @apply font-semibold sm:py-4;
}

td {
  @apply sm:py-3;
}

th,
td {
  @apply wrap-anywhere sm:px-4 sm:first:pl-6 sm:last:pr-6;
}
</style>
