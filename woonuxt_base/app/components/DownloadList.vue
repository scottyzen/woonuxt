<script setup lang="ts">
const { getDownloads, downloads } = useAuth();
</script>

<template>
  <AccountList :title="$t('general.downloads')" :count="downloads?.length" empty-message="No downloads found." :refresh="getDownloads">
    <DownloadableItems :downloadable-items="downloads ?? []" />
  </AccountList>
</template>
