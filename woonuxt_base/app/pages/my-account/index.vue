<script lang="ts" setup>
import { AuthStatus } from '../../composables/useAuth';

const { viewer, avatar, authStatus, initializeAuth, loginClients } = useAuth();
const { refreshCart } = useCart();
const route = useRoute();
const mounted = ref(false);

const activeTab = computed(() => route.query.tab || 'personal-info');
const returnToCheckout = computed(() => authStatus.value === AuthStatus.Authenticated && route.query.redirect === 'checkout');
const showLoader = computed(() => !mounted.value || authStatus.value === AuthStatus.Loading || returnToCheckout.value);
const displayName = computed(() => [viewer.value?.firstName, viewer.value?.lastName].filter(Boolean).join(' ').trim() || viewer.value?.username || '');
const initials = computed(() =>
  [viewer.value?.firstName, viewer.value?.lastName]
    .map((name) => name?.trim().charAt(0))
    .filter(Boolean)
    .join('')
    .toUpperCase(),
);

watchEffect(() => {
  if (returnToCheckout.value) void navigateTo('/checkout', { replace: true });
  else if (viewer.value && route.query.action) void navigateTo({ query: { ...route.query, action: undefined } }, { replace: true });
});

onMounted(() => {
  mounted.value = true;
  if (authStatus.value === AuthStatus.Loading) void initializeAuth();
  if (!loginClients.value) void refreshCart();
});

useSeoMeta({
  title: `My Account`,
});
</script>

<template>
  <div class="container min-h-150 py-5 sm:py-8">
    <div v-if="showLoader" class="flex flex-col min-h-125">
      <LoadingIcon class="m-auto" />
    </div>
    <div v-else-if="authStatus === AuthStatus.Error" class="flex flex-col items-center gap-4 py-16 text-center">
      <p class="text-gray-700">We couldn’t verify your session. Check your connection and try again.</p>
      <Button @click="initializeAuth(true)">Try again</Button>
    </div>
    <template v-else>
      <ClientOnly v-if="authStatus === AuthStatus.Anonymous">
        <LazyLoginAndRegister />
      </ClientOnly>
      <div v-else-if="viewer" class="flex flex-col items-start w-full gap-6 mb-12 lg:flex-row lg:gap-8">
        <aside class="w-full shrink-0 rounded-lg border border-gray-100 bg-white shadow-xs lg:sticky lg:top-24 lg:w-72">
          <div class="flex items-center gap-3 border-b border-gray-100 px-5 py-4">
            <img v-if="avatar" :src="avatar" class="size-12 shrink-0 rounded-full object-cover" alt="" width="48" height="48" />
            <div v-else class="grid size-12 shrink-0 place-items-center rounded-full bg-primary/10 font-semibold text-primary-dark" aria-hidden="true">
              <span v-if="initials">{{ initials }}</span>
              <Icon v-else name="ion:person-outline" size="24" />
            </div>
            <div class="flex-1 min-w-0">
              <div v-if="displayName" class="font-semibold text-gray-900 wrap-break-word">{{ displayName }}</div>
              <div v-if="viewer.email" class="text-sm text-gray-600 wrap-anywhere">{{ viewer.email }}</div>
              <div v-if="viewer.databaseId != null" class="mt-0.5 text-xs text-gray-500">{{ $t('account.accountId') }} #{{ viewer.databaseId }}</div>
            </div>
          </div>

          <nav :aria-label="$t('account.myAccount')" class="grid grid-cols-2 gap-1 p-2 sm:grid-cols-4 lg:flex lg:flex-col">
            <NuxtLink
              to="/my-account?tab=personal-info"
              class="nav-link"
              :class="{ active: activeTab === 'personal-info' }"
              :aria-current="activeTab === 'personal-info' ? 'page' : undefined">
              <Icon name="ion:person-outline" size="18" />
              <span>{{ $t('account.personalInfo') }}</span>
            </NuxtLink>
            <NuxtLink
              to="/my-account?tab=addresses"
              class="nav-link"
              :class="{ active: activeTab === 'addresses' }"
              :aria-current="activeTab === 'addresses' ? 'page' : undefined">
              <Icon name="ion:card-outline" size="18" />
              <span>Billing & Shipping</span>
            </NuxtLink>
            <NuxtLink
              to="/my-account?tab=password"
              class="nav-link"
              :class="{ active: activeTab === 'password' }"
              :aria-current="activeTab === 'password' ? 'page' : undefined">
              <Icon name="ion:lock-closed-outline" size="18" />
              <span>{{ $t('account.password') }}</span>
            </NuxtLink>
            <NuxtLink
              to="/my-account?tab=orders"
              class="nav-link"
              :class="{ active: activeTab === 'orders' }"
              :aria-current="activeTab === 'orders' ? 'page' : undefined">
              <Icon name="ion:bag-check-outline" size="18" />
              <span>{{ $t('shop.order', 2) }}</span>
            </NuxtLink>
            <NuxtLink
              to="/my-account?tab=downloads"
              class="nav-link"
              :class="{ active: activeTab === 'downloads' }"
              :aria-current="activeTab === 'downloads' ? 'page' : undefined">
              <Icon name="ion:cloud-download-outline" size="18" />
              <span>{{ $t('general.downloads') }}</span>
            </NuxtLink>
            <NuxtLink
              to="/my-account?tab=wishlist"
              class="nav-link"
              :class="{ active: activeTab === 'wishlist' }"
              :aria-current="activeTab === 'wishlist' ? 'page' : undefined">
              <Icon name="ion:heart-outline" size="18" />
              <span>{{ $t('shop.wishlist') }}</span>
            </NuxtLink>
            <NuxtLink
              to="/my-account?tab=settings"
              class="nav-link"
              :class="{ active: activeTab === 'settings' }"
              :aria-current="activeTab === 'settings' ? 'page' : undefined">
              <Icon name="ion:settings-outline" size="18" />
              <span>Settings</span>
            </NuxtLink>
            <div class="mx-3 my-1 hidden h-px bg-gray-100 lg:block"></div>
            <LogoutButton class="nav-link" />
          </nav>
        </aside>

        <!-- Main Content -->
        <main class="account-content min-w-0 w-full flex-1">
          <PersonalInformation v-if="activeTab === 'personal-info'" />
          <BillingAndShipping v-else-if="activeTab === 'addresses'" />
          <ChangePassword v-else-if="activeTab === 'password'" />
          <OrderList v-else-if="activeTab === 'orders'" />
          <DownloadList v-else-if="activeTab === 'downloads'" />
          <WishList v-else-if="activeTab === 'wishlist'" embedded />
          <AccountSettings v-else-if="activeTab === 'settings'" />
        </main>
      </div>
    </template>
  </div>
</template>

<style scoped>
@reference "#tailwind";

.account-content :deep(h1) {
  @apply text-2xl font-semibold text-gray-900;
}

.nav-link {
  @apply flex min-h-11 min-w-0 items-center justify-start gap-2 rounded-md p-2 text-left text-sm font-medium text-gray-700 lg:gap-3 lg:px-3;
  @apply transition-colors hover:bg-gray-50 hover:text-gray-900 focus:outline-none focus:ring-0 focus:ring-offset-0 focus-visible:inset-ring-2 focus-visible:inset-ring-primary;

  &.active {
    @apply bg-primary/10 text-primary-dark;
  }
}

.nav-link :deep(.iconify) {
  @apply shrink-0;
}

.nav-link:not(.active, :hover) :deep(:is(.iconify, svg)) {
  @apply text-gray-500;
}

button.nav-link:hover {
  @apply bg-red-50 text-red-700;
}
</style>
