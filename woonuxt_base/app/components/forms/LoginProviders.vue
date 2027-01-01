<script setup lang="ts">
import { useSessionStorage } from '@vueuse/core';
import { toast } from 'vue-sonner';
import { LoginProviderEnum } from '#gql/default';
import type { LoginClient } from '#types/gql';
const { t } = useI18n();
const { loginClients, loginWithProvider } = useAuth();

const route = useRoute();
const router = useRouter();
const { storeSettings } = useAppConfig();
const showError = (message: string) => toast.error(message, { id: 'login-error', duration: Infinity });
// A provider sign-in leaves the site, so keep the checkout intent for this tab only.
const checkoutLogin = useSessionStorage('woonuxt:checkoutLogin', false);

const { provider, code, state } = route.query;
const selectedProvider = Object.values(LoginProviderEnum).find((value) => typeof provider === 'string' && value === provider.toUpperCase());
if (typeof code === 'string' && typeof state === 'string' && provider) {
  if (!selectedProvider) {
    onMounted(() => showError(t('error.general')));
  } else {
    onMounted(async () => {
      try {
        const redirect = checkoutLogin.value ? 'checkout' : undefined;
        checkoutLogin.value = false;
        await router.replace({ query: { redirect } });
        const { success, error } = await loginWithProvider(state, code, selectedProvider);
        if (success) toast.success(t('account.loginSuccess'));
        else showError(error || t('error.general'));
      } catch (error) {
        showError(error instanceof Error ? error.message : t('error.general'));
      }
    });
  }
}

const providerIcons = {
  FACEBOOK: 'ion:logo-facebook',
  GITHUB: 'ion:logo-github',
  GOOGLE: 'ion:logo-google',
  INSTAGRAM: 'ion:logo-instagram',
  LINKEDIN: 'ion:logo-linkedin',
};

const socialLoginsDisplay = storeSettings?.socialLoginsDisplay || 'buttons';
const socialLoginProviders = computed(
  () => loginClients.value?.filter((loginClient: LoginClient) => loginClient?.provider !== LoginProviderEnum.Password) || [],
);

const labelFallback = (provider?: LoginProviderEnum | null) => {
  if (!provider) return 'Login';
  return `Login with ${provider.charAt(0).toUpperCase() + provider.slice(1).toLowerCase()}`;
};
</script>

<template>
  <div v-if="socialLoginProviders?.length">
    <div
      class="gap-4"
      :class="
        socialLoginsDisplay === 'buttons' ? 'grid gap-4 grid-cols-[repeat(auto-fit,minmax(180px,1fr))] justify-center' : ' flex gap-4 flex-wrap justify-center'
      ">
      <div v-for="(loginClient, index) in socialLoginProviders" :key="index">
        <NuxtLink
          v-if="loginClient && loginClient?.authorizationUrl"
          :to="loginClient?.authorizationUrl"
          class="flex items-center justify-center gap-3 p-3 bg-white text-gray-700 rounded-lg shadow-xs hover:shadow transition duration-100 ease-in-out"
          @click="checkoutLogin = route.query.redirect === 'checkout'">
          <Icon v-if="loginClient.provider" :name="providerIcons[loginClient.provider as keyof typeof providerIcons]" size="20" />
          <icon v-else name="ion:log-in" size="20" />
          <span v-if="socialLoginsDisplay === 'buttons'">{{ loginClient.name || labelFallback(loginClient.provider) }}</span>
        </NuxtLink>
      </div>
    </div>

    <!-- or continue with email -->
    <div class="flex items-center justify-center gap-4 mt-8 leading-none">
      <div class="border-b border-gray-300 w-1/3 flex-1"></div>
      <div class="text-gray-400">{{ $t('account.orContinueWithEmail') }}</div>
      <div class="border-b border-gray-300 w-1/3 flex-1"></div>
    </div>
  </div>
</template>
