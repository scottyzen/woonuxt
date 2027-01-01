<script setup lang="ts">
const props = defineProps<{
  title: string;
  count?: number;
  emptyMessage: string;
  refresh: () => Promise<unknown>;
}>();

const loading = ref(props.count == null);

async function load() {
  loading.value = true;
  try {
    await props.refresh();
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  if (loading.value) void load();
});
</script>

<template>
  <div>
    <div class="mb-5 flex items-center justify-between gap-3">
      <h1>{{ title }}</h1>
      <Button size="sm" variant="outline" icon="ion:refresh-outline" class="bg-white font-medium" :loading="loading" @click="load"> Refresh </Button>
    </div>
    <div class="overflow-hidden rounded-lg border border-gray-100 bg-white shadow-xs" :aria-busy="loading">
      <slot v-if="count" />
      <div v-else class="grid min-h-40 place-items-center p-4 text-center text-sm text-gray-600">
        <LoadingIcon v-if="loading" />
        <p v-else>{{ count === 0 ? emptyMessage : $t('error.general') }}</p>
      </div>
    </div>
  </div>
</template>
