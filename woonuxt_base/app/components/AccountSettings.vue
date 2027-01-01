<script setup lang="ts">
import { toast } from 'vue-sonner';

const { locale, locales, setLocale, t } = useI18n();
const language = ref(locale.value);

watch(language, async (value) => {
  if (value === locale.value) return;
  try {
    await setLocale(value);
    toast.success(t('account.updateSuccess'));
  } catch {
    language.value = locale.value;
    toast.error(t('account.failed'));
  }
});
</script>

<template>
  <div>
    <h1 class="mb-5">Settings</h1>
    <div class="wn-form divide-y divide-gray-100 rounded-lg border border-gray-100 bg-white shadow-xs">
      <div class="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <label for="language" class="font-medium">Language</label>
        <div class="sm:w-64">
          <select id="language" v-model="language">
            <option v-for="lang in locales" :key="lang.code" :value="lang.code">{{ lang.name }}</option>
          </select>
        </div>
      </div>
      <div class="p-4 sm:p-6">
        <h2 class="text-sm font-medium text-gray-700">Delete account</h2>
        <p class="mt-1 text-sm text-gray-600">Account deletion is currently unavailable.</p>
      </div>
    </div>
  </div>
</template>
