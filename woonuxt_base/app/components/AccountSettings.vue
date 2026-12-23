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
    <!-- Page Header -->
    <div class="mb-8">
      <h1 class="text-3xl font-bold text-gray-900 mb-2">Settings</h1>
      <p class="text-gray-600">Manage your language preferences</p>
    </div>

    <div class="wn-form">
      <!-- Preferences Section -->
      <div class="bg-white rounded-lg shadow-xs border border-gray-100">
        <div class="p-6 md:px-8 pb-4 border-b border-gray-100">
          <h3 class="text-lg font-semibold text-gray-900">Preferences</h3>
        </div>

        <div class="p-6 md:p-8 space-y-6">
          <!-- Language -->
          <div class="space-y-2">
            <label for="language" class="block text-sm font-medium text-gray-700">Language</label>
            <select id="language" v-model="language">
              <option v-for="lang in locales" :key="lang.code" :value="lang.code">{{ lang.name }}</option>
            </select>
          </div>
        </div>
      </div>
    </div>

    <!-- Danger Zone -->
    <div class="mt-12 bg-white rounded-lg shadow-xs border border-red-200 overflow-hidden">
      <div class="p-6 md:px-8 pb-4 border-b border-red-100 bg-red-50">
        <h3 class="text-lg font-semibold text-red-900">Danger Zone</h3>
      </div>
      <div class="p-6 md:p-8">
        <div class="flex items-center justify-between gap-6">
          <div class="flex items-start gap-3 flex-1">
            <div class="w-10 h-10 rounded-lg bg-red-50 flex items-center justify-center shrink-0">
              <Icon name="ion:warning-outline" size="20" class="text-red-600" />
            </div>
            <div>
              <h4 class="font-semibold text-gray-900 mb-1">Delete Account</h4>
              <p class="text-sm text-gray-600">
                Once you delete your account, there is no going back. This will permanently delete your account, order history, and all associated data.
              </p>
            </div>
          </div>
          <Button variant="danger" type="button" icon="ion:trash-outline" @click="toast.info('Account deletion is currently unavailable.')"> Delete </Button>
        </div>
      </div>
    </div>
  </div>
</template>
