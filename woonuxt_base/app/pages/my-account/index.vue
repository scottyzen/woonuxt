<script lang="ts" setup>
import { AuthStatus } from '../../composables/useAuth';

const { logoutUser, viewer, avatar, isPending, authStatus, initializeAuth, loginClients } = useAuth();
const { refreshCart } = useCart();
const route = useRoute();

const activeTab = computed(() => route.query.tab || 'personal-info');
const showLoader = computed(() => authStatus.value === AuthStatus.Loading);
const displayName = computed(() => [viewer.value?.firstName, viewer.value?.lastName].filter(Boolean).join(' ').trim() || viewer.value?.username || '');
const initials = computed(() =>
  [viewer.value?.firstName, viewer.value?.lastName]
    .map((name) => name?.trim().charAt(0))
    .filter(Boolean)
    .join('')
    .toUpperCase(),
);

onMounted(() => {
  if (showLoader.value) void initializeAuth();
  if (!loginClients.value) void refreshCart();
});

useSeoMeta({
  title: `My Account`,
});
</script>

<template>
  <div class="container py-8 min-h-150">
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
      <div v-else-if="viewer" class="flex flex-col items-start w-full gap-8 mb-24 lg:flex-row lg:gap-10">
        <aside class="w-full lg:w-72 lg:sticky lg:top-20 shrink-0">
          <div class="p-5 mb-4 bg-white border border-gray-100 rounded-lg shadow-xs">
            <div class="flex items-center gap-4">
              <img v-if="avatar" :src="avatar" class="object-cover shrink-0 rounded-full aspect-square ring-4 ring-primary/10" alt="" width="56" height="56" />
              <div
                v-else
                class="flex items-center justify-center w-14 h-14 shrink-0 text-lg font-bold text-white rounded-full bg-linear-to-br from-primary to-primary-dark"
                aria-hidden="true">
                <span v-if="initials">{{ initials }}</span>
                <Icon v-else name="ion:person-outline" size="24" />
              </div>
              <div class="flex-1 min-w-0">
                <div v-if="displayName" class="font-semibold text-gray-900 wrap-break-word">{{ displayName }}</div>
                <div v-if="viewer.email" class="mt-0.5 text-sm text-gray-600 break-all">{{ viewer.email }}</div>
                <div v-if="viewer.databaseId != null" class="mt-1 text-xs text-gray-500">{{ $t('account.accountId') }} #{{ viewer.databaseId }}</div>
              </div>
            </div>
          </div>

          <nav
            :aria-label="$t('account.myAccount')"
            class="grid grid-cols-2 gap-1 p-3 mb-4 bg-white border border-gray-100 rounded-lg shadow-xs sm:grid-cols-3 lg:flex lg:flex-col">
            <NuxtLink
              to="/my-account?tab=personal-info"
              class="nav-link"
              :class="{ active: activeTab === 'personal-info' }"
              :aria-current="activeTab === 'personal-info' ? 'page' : undefined">
              <Icon name="ion:person-outline" size="20" />
              <span>{{ $t('account.personalInfo') }}</span>
            </NuxtLink>
            <NuxtLink
              to="/my-account?tab=addresses"
              class="nav-link"
              :class="{ active: activeTab === 'addresses' }"
              :aria-current="activeTab === 'addresses' ? 'page' : undefined">
              <Icon name="ion:card-outline" size="20" />
              <span>Billing & Shipping</span>
            </NuxtLink>
            <NuxtLink
              to="/my-account?tab=password"
              class="nav-link"
              :class="{ active: activeTab === 'password' }"
              :aria-current="activeTab === 'password' ? 'page' : undefined">
              <Icon name="ion:lock-closed-outline" size="20" />
              <span>{{ $t('account.password') }}</span>
            </NuxtLink>
            <div class="hidden h-px my-2 bg-gray-200 lg:block"></div>
            <NuxtLink
              to="/my-account?tab=orders"
              class="nav-link"
              :class="{ active: activeTab === 'orders' }"
              :aria-current="activeTab === 'orders' ? 'page' : undefined">
              <Icon name="ion:bag-check-outline" size="20" />
              <span>{{ $t('shop.order', 2) }}</span>
            </NuxtLink>
            <NuxtLink
              to="/my-account?tab=downloads"
              class="nav-link"
              :class="{ active: activeTab === 'downloads' }"
              :aria-current="activeTab === 'downloads' ? 'page' : undefined">
              <Icon name="ion:cloud-download-outline" size="20" />
              <span>{{ $t('general.downloads') }}</span>
            </NuxtLink>
            <NuxtLink
              to="/my-account?tab=wishlist"
              class="nav-link"
              :class="{ active: activeTab === 'wishlist' }"
              :aria-current="activeTab === 'wishlist' ? 'page' : undefined">
              <Icon name="ion:heart-outline" size="20" />
              <span>{{ $t('shop.wishlist') }}</span>
            </NuxtLink>
            <div class="hidden h-px my-2 bg-gray-200 lg:block"></div>
            <NuxtLink
              to="/my-account?tab=settings"
              class="nav-link"
              :class="{ active: activeTab === 'settings' }"
              :aria-current="activeTab === 'settings' ? 'page' : undefined">
              <Icon name="ion:settings-outline" size="20" />
              <span>Settings</span>
            </NuxtLink>
          </nav>

          <Button
            class="w-full mt-2 border border-red-700 bg-red-700 text-white hover:border-red-800 hover:bg-red-800 focus:ring-red-500"
            variant="ghost"
            icon="ion:log-out"
            :loading="isPending"
            @click="logoutUser">
            {{ $t('account.logout') }}
          </Button>
        </aside>

        <!-- Main Content -->
        <main class="flex-1 w-full min-w-0">
          <h1 v-if="activeTab === 'orders'" class="mb-8 text-3xl font-bold text-gray-900">{{ $t('shop.order', 2) }}</h1>
          <h1 v-else-if="activeTab === 'downloads'" class="mb-8 text-3xl font-bold text-gray-900">{{ $t('general.downloads') }}</h1>
          <PersonalInformation v-if="activeTab === 'personal-info'" />
          <BillingAndShipping v-else-if="activeTab === 'addresses'" />
          <ChangePassword v-else-if="activeTab === 'password'" />
          <OrderList v-else-if="activeTab === 'orders'" />
          <DownloadList v-else-if="activeTab === 'downloads'" />
          <WishList v-else-if="activeTab === 'wishlist'" />
          <AccountSettings v-else-if="activeTab === 'settings'" />
        </main>
      </div>
    </template>
  </div>
</template>

<style scoped>
@reference "#tailwind";

.nav-link {
  @apply flex min-w-0 items-center gap-3 px-3 py-3 rounded-lg text-sm font-medium text-gray-700 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary lg:px-4;

  &:hover {
    @apply bg-gray-50  text-gray-900;
  }

  &.active {
    @apply bg-linear-to-r from-primary/10 to-primary/5   text-primary font-semibold shadow-xs;

    svg {
      @apply text-primary;
    }
  }

  svg {
    @apply shrink-0;
  }
}
</style>
