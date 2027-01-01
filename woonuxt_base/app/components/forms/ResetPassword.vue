<script setup lang="ts">
import { toast } from 'vue-sonner';

const { t } = useI18n();
const router = useRouter();
const route = useRoute();
const { viewer, resetPasswordWithKey, reauthenticateAfterPasswordChange } = useAuth();

const password = ref('');
const confirmPassword = ref('');
const isPending = ref(false);
const isInvalidLink = ref(false);
onBeforeUnmount(() => toast.dismiss('reset-password-error'));

if (!route.query.key && !route.query.login) {
  router.push('/my-account?action=forgotPassword');
}

const handlePasswordReset = async () => {
  try {
    isInvalidLink.value = false;
    isPending.value = true;

    if (password.value !== confirmPassword.value) {
      throw new Error(t('error.passwordMismatch'));
    }

    const userInfo = {
      key: route.query.key as string,
      login: route.query.login as string,
      password: password.value,
    };

    if (!userInfo.key || !userInfo.login) {
      isInvalidLink.value = true;
      throw new Error(t('error.invalidPasswordResetLink'));
    }

    const resetResult = await resetPasswordWithKey(userInfo);
    if (!resetResult.success) {
      isInvalidLink.value = true;
      throw new Error(resetResult.error);
    }

    if (viewer.value) {
      const loginResult = await reauthenticateAfterPasswordChange({ username: userInfo.login, password: userInfo.password });
      if (!loginResult.success) {
        throw new Error(loginResult.error);
      }
    }

    toast.success(t('account.updateSuccess'));
    router.push('/my-account');
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : t('error.general');
    const requestNewLink = { label: t('account.requestNewLink'), onClick: () => void router.push('/my-account?action=forgotPassword') };
    // `action` is always passed because reusing a toast id keeps any option that is left out.
    toast.error(message, { id: 'reset-password-error', duration: Infinity, action: isInvalidLink.value ? requestNewLink : undefined });
  } finally {
    isPending.value = false;
  }
};

useHead({
  title: t('account.resetPassword'),
});
</script>

<template>
  <div class="mx-auto my-10 max-w-md sm:my-16">
    <div class="flex flex-col items-center">
      <Logo class="mb-6 scale-125" />
      <h1 class="text-2xl font-semibold">{{ $t('account.resetPassword') }}</h1>
    </div>

    <form class="mt-6 grid gap-4" @submit.prevent="handlePasswordReset">
      <div>
        <label for="password"> {{ $t('account.newPassword') }} <span class="text-red-500">*</span></label>
        <PasswordInput id="password" v-model="password" name="new-password" class="mt-1" :placeholder="$t('account.newPassword')" :required="true" />
      </div>

      <div>
        <label for="confirmPassword"> {{ $t('account.confirmNewPassword') }} <span class="text-red-500">*</span></label>
        <PasswordInput
          id="confirmPassword"
          v-model="confirmPassword"
          name="confirm-password"
          class="mt-1"
          :placeholder="$t('account.confirmNewPassword')"
          :required="true" />
      </div>

      <Button :loading="isPending" type="submit" class="py-3">
        {{ $t('account.resetPassword') }}
      </Button>
    </form>

    <div class="mt-4 text-center">
      <NuxtLink to="/my-account" class="inline-block py-2 text-sm font-medium text-primary-dark hover:underline">{{ $t('account.backToLogin') }}</NuxtLink>
    </div>
  </div>
</template>

<style scoped>
@reference "#tailwind";

label {
  @apply block text-sm font-medium text-gray-700;
}
</style>
