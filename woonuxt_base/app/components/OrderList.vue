<script setup lang="ts">
const router = useRouter();
const { formatDate, scrollToTop } = useHelpers();
const { getOrders, orders } = useAuth();

const loading = ref(orders.value === null);
const refresh = async (scroll = false) => {
  if (scroll) scrollToTop();
  loading.value = true;
  await getOrders();
  loading.value = false;
};

onMounted(() => {
  if (orders.value === null) void refresh();
});

const goToOrder = (databaseId?: string | number | null): void => {
  if (!databaseId) return;
  router.push(`/order-summary/${databaseId}`);
};
</script>

<template>
  <div class="bg-white rounded-lg flex flex-col gap-8 shadow-xs border border-gray-100 min-h-62.5 p-4 md:p-8 justify-center items-center">
    <LoadingIcon v-if="loading" size="24" stroke="2" />
    <div v-else-if="orders?.length" class="w-full">
      <table class="w-full text-left table-auto" aria-label="Order List">
        <thead>
          <tr>
            <th>{{ $t('shop.order') }}</th>
            <th>{{ $t('general.date') }}</th>
            <th>{{ $t('general.status') }}</th>
            <th class="text-right">{{ $t('shop.total') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="order in orders"
            :key="order.orderNumber || String(order.databaseId)"
            class="cursor-pointer hover:bg-gray-50 transition-colors"
            @click="goToOrder(order.databaseId)">
            <td class="rounded-l-lg">{{ order.orderNumber }}</td>
            <td>{{ formatDate(order.date) }}</td>
            <td><OrderStatusLabel v-if="order.status" :order="order" /></td>
            <td class="text-right rounded-r-lg" v-html="order.total"></td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else-if="orders" class="text-gray-500 text-lg">No orders found.</p>
    <Button v-if="!loading" type="button" size="sm" variant="secondary" icon="ion:refresh-outline" @click="refresh(true)"> Refresh list </Button>
  </div>
</template>

<style scoped>
@reference "#tailwind";

tbody tr:nth-child(odd) {
  @apply bg-gray-50;
}

tbody tr {
  @apply text-sm text-gray-500  hover:text-gray-800;
}

td,
th {
  @apply py-2 px-3;
}
</style>
