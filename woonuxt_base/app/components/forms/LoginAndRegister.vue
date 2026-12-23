<template>
  <div class="flex flex-col justify-center max-w-lg mx-auto my-16 text-center align-center">
    <div class="flex flex-col my-8">
      <h1 class="text-xl font-semibold text-gray-900 lg:text-3xl">{{ formTitle }}</h1>
      <p v-if="formView === FormView.LOGIN" class="mt-2 text-gray-500">
        {{ $t('account.noAccount') }}
        <a class="font-semibold cursor-pointer text-primary hover:underline" @click="navigate(FormView.REGISTER)"> {{ $t('account.accountRegister') }} </a>.
      </p>
      <p v-else-if="formView === FormView.REGISTER" class="mt-2 text-gray-500">
        {{ $t('account.hasAccount') }}
        <a class="cursor-pointer text-primary text-semibold hover:underline" @click="navigate(FormView.LOGIN)">Sign in</a>.
      </p>
    </div>

    <LoginProviders v-if="formView === FormView.LOGIN || formView === FormView.REGISTER" class="mb-8" />

    <form @submit.prevent="handleFormSubmit(userInfo)">
      <p v-if="formView === FormView.FORGOT_PASSWORD" class="mb-8 text-sm text-gray-500">{{ $t('account.enterEmailOrUsernameForReset') }}</p>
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
      <div v-if="formView !== FormView.FORGOT_PASSWORD">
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
      <Button :loading="isPending" type="submit" class="my-6 text-lg">
        {{ buttonText }}
      </Button>

      <div v-if="formView === FormView.LOGIN" class="flex items-center justify-between mt-4">
        <div class="text-sm font-semibold cursor-pointer text-primary hover:underline" @click="navigate(FormView.FORGOT_PASSWORD)">Forgot password?</div>
      </div>
    </form>

    <div v-if="formView === FormView.FORGOT_PASSWORD" class="my-8 text-center cursor-pointer text-primary hover:underline" @click="navigate(FormView.LOGIN)">
      {{ $t('account.backToLogin') }}
    </div>

    <Transition name="scale-y" mode="out-in">
      <div v-if="errorMessage" role="alert" class="my-4 text-sm text-red-600">{{ errorMessage }}</div>
    </Transition>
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
const errorMessage = ref('');
watch(formView, () => (errorMessage.value = ''));

const handleFormSubmit = async (userInfo: UserInfo) => {
  errorMessage.value = '';
  if (formView.value === FormView.FORGOT_PASSWORD) {
    const { success, error } = await sendResetPasswordEmail({ username: userInfo.email });
    if (success) toast.info(t('account.ifRegistered'), { duration: 8000 });
    else errorMessage.value = error || t('error.general');
    return;
  }

  const registering = formView.value === FormView.REGISTER;
  if (registering) {
    const { success, error } = await registerUser(userInfo);
    if (!success) {
      errorMessage.value = error || t('error.general');
      return;
    }
    toast.success(t('account.accountCreated'));
  }

  const { success, error } = await loginUser(userInfo);
  if (success) {
    if (!registering) toast.success(t('account.loginSuccess'));
    return;
  }

  if (registering) await router.replace({ query: {} });
  if (error === 'invalid_username') errorMessage.value = t('error.invalidUsername');
  else if (error === 'incorrect_password') errorMessage.value = t('error.incorrectPassword');
  else errorMessage.value = error || t('error.general');
};

const navigate = (view: FormView) => router.push({ query: view === FormView.LOGIN ? {} : { action: view } });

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

input[type='text'] {
  @apply border rounded-lg mb-4 w-full p-3 px-4 bg-white  border-gray-300  text-gray-900;
}

form button {
  @apply rounded-lg font-bold bg-gray-800  text-white  py-3 px-8 hover:bg-gray-900  mb-4 w-full;
}
</style>
