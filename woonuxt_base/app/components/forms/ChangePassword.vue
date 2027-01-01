<template>
  <div>
    <h1 class="mb-5">{{ $t('account.password') }}</h1>

    <form class="bg-white rounded-lg shadow-xs border border-gray-100 wn-form" @submit.prevent="updatePassword">
      <!-- Form Fields -->
      <div class="grid gap-4 p-4 sm:grid-cols-2 sm:gap-x-6 sm:p-6">
        <label for="change-password-username" class="sr-only">Username</label>
        <input
          id="change-password-username"
          type="text"
          :value="viewer?.username || ''"
          name="username"
          autocomplete="username"
          class="sr-only"
          tabindex="-1"
          readonly />

        <div class="min-w-0 space-y-1">
          <label for="new-password" class="block text-sm font-medium text-gray-700">{{ $t('account.newPassword') }}</label>
          <PasswordInput id="new-password" v-model="password.new" name="new-password" placeholder="••••••••••" class-name="py-2!" required />
        </div>

        <div class="min-w-0 space-y-1">
          <label for="new-password-confirm" class="block text-sm font-medium text-gray-700">{{ $t('account.confirmNewPassword') }}</label>
          <PasswordInput
            id="new-password-confirm"
            v-model="password.confirm"
            name="new-password-confirm"
            placeholder="••••••••••"
            class-name="py-2!"
            required />
        </div>

        <ul v-if="password.new" class="col-span-full flex flex-wrap gap-x-5 gap-y-2 text-sm text-gray-600">
          <li class="flex items-center gap-2">
            <Icon
              :name="password.new.length >= 8 ? 'ion:checkmark-circle' : 'ion:ellipse-outline'"
              size="16"
              :class="password.new.length >= 8 ? 'text-green-600' : 'text-gray-500'" />
            At least 8 characters
          </li>
          <li class="flex items-center gap-2">
            <Icon
              :name="password.new === password.confirm && password.new ? 'ion:checkmark-circle' : 'ion:ellipse-outline'"
              size="16"
              :class="password.new === password.confirm && password.new ? 'text-green-600' : 'text-gray-500'" />
            Passwords match
          </li>
        </ul>
      </div>

      <!-- Submit Button -->
      <div class="flex rounded-b-lg border-t border-gray-100 bg-gray-50 px-4 py-4 sm:px-6">
        <Button :loading="loading" type="submit" class="w-full sm:ml-auto sm:w-auto">
          {{ t('account.updatePassword') }}
        </Button>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import { toast } from 'vue-sonner';

const { viewer, reauthenticateAfterPasswordChange } = useAuth();
const { t } = useI18n();
const gql = useWooGraphQL();
const { getNoticeMessage } = useHelpers();

const password = ref<{ new: string; confirm: string }>({ new: '', confirm: '' });
const loading = ref<boolean>(false);
const showError = (message: string) => toast.error(message, { id: 'password-error', duration: Infinity });
const dismissError = () => toast.dismiss('password-error');
onBeforeUnmount(dismissError);

const updatePassword = async () => {
  if (password.value.new !== password.value.confirm) {
    showError(t('error.passwordMismatch'));
    return;
  }

  const { id, username } = viewer.value ?? {};
  if (!id || !username) {
    showError(t('error.general'));
    return;
  }

  try {
    loading.value = true;
    const newPassword = password.value.new;
    const { updateCustomer } = await gql.UpdateCustomer({ input: { id, password: newPassword } });
    if (viewer.value?.id !== id) return;
    if (!updateCustomer) {
      showError(t('account.failed'));
      return;
    }
    const { success, error } = await reauthenticateAfterPasswordChange({ username, password: newPassword });
    if (success) {
      password.value = { new: '', confirm: '' };
      dismissError();
      toast.success(t('account.updateSuccess'));
    } else {
      showError(error || t('error.general'));
    }
  } catch (error) {
    showError(getNoticeMessage(error, t('account.failed')));
  } finally {
    loading.value = false;
  }
};
</script>
