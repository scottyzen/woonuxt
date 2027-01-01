<template>
  <div class="mx-auto my-10 max-w-md text-center sm:my-16">
    <div class="mb-6">
      <h1 class="text-2xl font-semibold text-gray-900">{{ formTitle }}</h1>
      <p v-if="formView === FormView.LOGIN" class="mt-2 text-sm text-gray-600">
        {{ $t('account.noAccount') }}
        <button type="button" class="font-medium cursor-pointer text-primary-dark hover:underline" @click="navigate(FormView.REGISTER)">
          {{ $t('account.accountRegister') }}
        </button>
      </p>
      <p v-else-if="formView === FormView.REGISTER" class="mt-2 text-sm text-gray-600">
        {{ $t('account.hasAccount') }}
        <button type="button" class="font-medium cursor-pointer text-primary-dark hover:underline" @click="navigate(FormView.LOGIN)">
          {{ $t('account.login') }}
        </button>
      </p>
    </div>

    <LoginProviders v-if="formView === FormView.LOGIN || formView === FormView.REGISTER" class="mb-6" />

    <form class="grid gap-4" @submit.prevent="handleFormSubmit(userInfo)">
      <p v-if="formView === FormView.FORGOT_PASSWORD" class="text-sm text-gray-600">{{ $t('account.enterEmailOrUsernameForReset') }}</p>
      <template v-if="formView === FormView.REGISTER || formView === FormView.FORGOT_PASSWORD">
        <label class="sr-only" for="email">{{ $t('billing.email') }}</label>
        <input
          id="email"
          v-model="userInfo.email"
          :placeholder="inputPlaceholder.email"
          autocomplete="email"
          name="email"
          type="email"
          inputmode="email"
          autocapitalize="none"
          required />
      </template>
      <div v-if="formView !== FormView.FORGOT_PASSWORD" class="grid gap-4">
        <label class="sr-only" for="username">{{ $t('account.username') }}</label>
        <input
          id="username"
          v-model="userInfo.username"
          :placeholder="inputPlaceholder.username"
          autocomplete="username"
          name="username"
          type="text"
          autocapitalize="none"
          required />
        <label class="sr-only" for="password">{{ passwordLabel }}</label>
        <PasswordInput
          id="password"
          v-model="userInfo.password"
          :placeholder="passwordLabel"
          name="password"
          :autocomplete="formView === FormView.LOGIN ? 'current-password' : 'new-password'"
          :required="true" />
      </div>
      <!-- Login button -->
      <Button :loading="isPending" type="submit" class="py-3">
        {{ buttonText }}
      </Button>
    </form>

    <button
      v-if="formView !== FormView.REGISTER"
      type="button"
      class="mt-4 cursor-pointer py-2 text-sm font-medium text-primary-dark hover:underline"
      @click="navigate(formView === FormView.LOGIN ? FormView.FORGOT_PASSWORD : FormView.LOGIN)">
      {{ $t(formView === FormView.LOGIN ? 'account.forgotPassword' : 'account.backToLogin') }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { toast } from 'vue-sonner';
import type { UserInfo } from '#types/gql';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const { loginUser, isPending, registerUser, sendResetPasswordEmail } = useAuth();

enum FormView {
  LOGIN = 'login',
  REGISTER = 'register',
  FORGOT_PASSWORD = 'forgotPassword',
}

const userInfo = ref<UserInfo>({ email: '', password: '', username: '' });
const formView = computed(() => {
  const action = route.query.action;
  return action === FormView.REGISTER || action === FormView.FORGOT_PASSWORD ? action : FormView.LOGIN;
});
const showError = (message: string) => toast.error(message, { id: 'login-error', duration: Infinity });
const dismissError = () => toast.dismiss('login-error');
onBeforeUnmount(dismissError);

const handleFormSubmit = async (userInfo: UserInfo) => {
  if (formView.value === FormView.FORGOT_PASSWORD) {
    const { success, error } = await sendResetPasswordEmail({ username: userInfo.email });
    if (success) {
      dismissError();
      toast.info(t('account.ifRegistered'), { duration: 8000 });
    } else showError(error || t('error.general'));
    return;
  }

  const registering = formView.value === FormView.REGISTER;
  if (registering) {
    const { success, error } = await registerUser(userInfo);
    if (!success) {
      showError(error || t('error.general'));
      return;
    }
    toast.success(t('account.accountCreated'));
  }

  const { success, error } = await loginUser(userInfo);
  if (success) {
    if (!registering) toast.success(t('account.loginSuccess'));
    return;
  }

  if (registering) await router.replace({ query: { ...route.query, action: undefined } });
  if (error === 'invalid_username') showError(t('error.invalidUsername'));
  else if (error === 'incorrect_password') showError(t('error.incorrectPassword'));
  else showError(error || t('error.general'));
};

const navigate = (view: FormView) => {
  dismissError();
  return router.push({ query: { ...route.query, action: view === FormView.LOGIN ? undefined : view } });
};

const formTitle = computed(() => {
  if (formView.value === FormView.LOGIN) {
    return t('account.loginToAccount');
  } else if (formView.value === FormView.REGISTER) {
    return t('account.accountRegister');
  } else if (formView.value === FormView.FORGOT_PASSWORD) {
    return t('account.forgotPassword');
  }
  return undefined;
});

const buttonText = computed(() => {
  if (formView.value === FormView.LOGIN) {
    return t('account.login');
  } else if (formView.value === FormView.REGISTER) {
    return t('account.register');
  } else if (formView.value === FormView.FORGOT_PASSWORD) {
    return t('account.sendPasswordResetEmail');
  }
  return undefined;
});

const passwordLabel = computed(() => t('account.password'));

const inputPlaceholder = computed(() => {
  return {
    email: 'johndoe@email.com',
    username: formView.value === FormView.LOGIN ? 'johndoe@email.com' : 'johndoe',
    password: '********',
  };
});
</script>

<style scoped>
@reference "#tailwind";

input[type='text'],
input[type='email'] {
  @apply min-w-0 w-full rounded-lg border border-gray-300 bg-white px-4 py-3 text-gray-900 focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-primary/30;
}
</style>
