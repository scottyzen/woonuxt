<script setup lang="ts">
import type { DownloadableItem } from '#types/gql';

const { formatDate } = useHelpers();

const props = defineProps({
  downloadableItems: { type: Array as PropType<DownloadableItem[]>, default: () => [] },
});

const getDownloadHref = (item: DownloadableItem & { downloadUrl?: string | null }): string | null => item.downloadUrl || item.url || null;
</script>

<template>
  <table class="w-full table-fixed text-left text-sm text-gray-600" :aria-label="$t('general.downloads')">
    <thead class="text-gray-900 max-sm:sr-only">
      <tr>
        <th scope="col">{{ $t('general.product') }}</th>
        <th scope="col">{{ $t('shop.downloadsRemaining') }}</th>
        <th scope="col">{{ $t('shop.expires') }}</th>
        <th scope="col" class="w-[30%]">{{ $t('general.download') }}</th>
      </tr>
    </thead>
    <tbody class="divide-y divide-gray-100 sm:border-t sm:border-gray-200">
      <tr v-for="item in props.downloadableItems" :key="item.id" class="max-sm:grid max-sm:gap-1 max-sm:p-4">
        <td class="font-medium text-gray-900">
          <NuxtLink v-if="item.product" :to="`/product/${item.product.slug}`" class="hover:underline">{{ item.product.name }}</NuxtLink>
        </td>
        <td class="max-sm:flex max-sm:justify-between max-sm:gap-3 max-sm:text-xs">
          <span class="sm:hidden" aria-hidden="true">{{ $t('shop.downloadsRemaining') }}</span>{{ item.downloadsRemaining ?? '∞' }}
        </td>
        <td class="max-sm:flex max-sm:justify-between max-sm:gap-3 max-sm:text-xs">
          <span class="sm:hidden" aria-hidden="true">{{ $t('shop.expires') }}</span>{{ item.accessExpires ? formatDate(item.accessExpires) : 'Never' }}
        </td>
        <td>
          <a
            v-if="getDownloadHref(item)"
            :href="getDownloadHref(item) || undefined"
            :download="item.name"
            class="inline-flex max-w-full items-center gap-2 font-medium text-primary-dark hover:underline max-sm:min-h-10">
            <Icon name="ion:cloud-download-outline" size="18" class="shrink-0" />
            <span class="min-w-0">{{ item.name || $t('general.download') }}</span>
          </a>
        </td>
      </tr>
    </tbody>
  </table>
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
  @apply wrap-anywhere sm:px-3 sm:first:pl-6 sm:last:pr-6;
}
</style>
