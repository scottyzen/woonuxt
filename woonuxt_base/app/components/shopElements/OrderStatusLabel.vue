<script setup lang="ts">
import type { Order } from '#types/gql';

const props = defineProps<{ order: Order }>();
const readableStatus = computed(() => props.order.status?.toLowerCase().replaceAll('_', ' ') || '');
</script>

<template>
  <span :class="`order-${order.status}`" class="wn-badge order-status">{{ readableStatus }}</span>
</template>

<style scoped>
@reference "#tailwind";

.order-status {
  @apply bg-gray-50 text-gray-700 first-letter:uppercase;
}

.order-COMPLETED {
  @apply bg-green-50 text-green-800;
}

.order-CANCELLED,
.order-FAILED {
  @apply bg-red-50 text-red-700;
}

.order-PENDING,
.order-ON_HOLD {
  @apply bg-amber-50 text-amber-800;
}

.order-PROCESSING {
  @apply bg-blue-50 text-blue-800;
}
</style>
