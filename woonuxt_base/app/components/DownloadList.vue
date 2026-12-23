<script setup lang="ts">
const { scrollToTop } = useHelpers();
const { getDownloads, downloads } = useAuth();

const loading = ref(downloads.value === null);
const refresh = async (scroll = false) => {
  if (scroll) scrollToTop();
  loading.value = true;
  await getDownloads();
  loading.value = false;
};

onMounted(() => {
  if (downloads.value === null) void refresh();
});
</script>

<template>
  <div class="bg-white rounded-lg flex flex-col gap-8 shadow-xs border border-gray-100 min-h-62.5 p-4 md:p-8 justify-center items-center">
    <LoadingIcon v-if="loading" size="24" stroke="2" />
    <div v-else-if="downloads?.length" class="w-full">
      <DownloadableItems :downloadable-items="downloads" />
    </div>
    <p v-else-if="downloads" class="text-gray-500 text-lg">No downloads found.</p>
    <Button v-if="!loading" type="button" size="sm" variant="secondary" icon="ion:refresh-outline" @click="refresh(true)"> Refresh list </Button>
  </div>
</template>
