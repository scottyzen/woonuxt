<script lang="ts" setup>
import { AuthStatus } from '../../composables/useAuth';

const { logoutUser, viewer, avatar, isPending, authStatus, initializeAuth, loginClients } = useAuth();
const { refreshCart } = useCart();
const route = useRoute();

const activeTab = computed(() => route.query.tab || 'personal-info');
const showLoader = computed(() => authStatus.value === AuthStatus.Loading);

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
      <LazyLoginAndRegister v-if="authStatus === AuthStatus.Anonymous" />
      <div v-else-if="viewer" class="flex flex-col items-start justify-between w-full gap-8 mb-24 lg:flex-row">
        <!-- Enhanced Sidebar -->
        <aside class="w-full lg:max-w-sm lg:w-72 lg:sticky lg:top-20 shrink-0">
          <!-- User Profile Card -->
          <div class="p-5 mb-6 bg-white border border-gray-100 rounded-lg shadow-xs">
            <div class="flex items-center gap-6">
              <img v-if="avatar" :src="avatar" class="rounded-full aspect-square ring-4 ring-primary/10" alt="User avatar" width="64" height="64" />
              <div
                v-else
                class="flex items-center justify-center w-16 h-16 text-2xl font-bold text-white rounded-full bg-linear-to-br from-primary to-primary-dark">
                {{ viewer?.firstName?.charAt(0) }}{{ viewer?.lastName?.charAt(0) }}
              </div>
              <div class="flex-1 min-w-0">
                <div class="text-lg font-semibold text-gray-900 truncate">{{ viewer?.firstName }} {{ viewer?.lastName }}</div>
                <span v-if="viewer?.email" class="block text-sm text-gray-500 truncate" :title="viewer?.email">{{ viewer?.email }}</span>
              </div>
            </div>
          </div>

          <!-- Navigation Card -->
          <nav class="p-3 mb-6 bg-white border border-gray-100 rounded-lg shadow-xs">
            <NuxtLink to="/my-account?tab=personal-info" class="nav-link" :class="{ active: activeTab == 'personal-info' }">
              <Icon name="ion:person-outline" size="20" />
              <span>Personal Information</span>
            </NuxtLink>
            <NuxtLink to="/my-account?tab=addresses" class="nav-link" :class="{ active: activeTab == 'addresses' }">
              <Icon name="ion:card-outline" size="20" />
              <span>Billing & Shipping</span>
            </NuxtLink>
            <NuxtLink to="/my-account?tab=password" class="nav-link" :class="{ active: activeTab == 'password' }">
              <Icon name="ion:lock-closed-outline" size="20" />
              <span>Password</span>
            </NuxtLink>
            <div class="h-px my-2 bg-gray-200"></div>
            <NuxtLink to="/my-account?tab=orders" class="nav-link" :class="{ active: activeTab == 'orders' }">
              <Icon name="ion:bag-check-outline" size="20" />
              <span>{{ $t('shop.order', 2) }}</span>
            </NuxtLink>
            <NuxtLink to="/my-account?tab=downloads" class="nav-link" :class="{ active: activeTab == 'downloads' }">
              <Icon name="ion:cloud-download-outline" size="20" />
              <span>{{ $t('general.downloads') }}</span>
            </NuxtLink>
            <NuxtLink to="/my-account?tab=wishlist" class="nav-link" :class="{ active: activeTab == 'wishlist' }">
              <Icon name="ion:heart-outline" size="20" />
              <span>Wishlist</span>
            </NuxtLink>
            <div class="h-px my-2 bg-gray-200"></div>
            <NuxtLink to="/my-account?tab=settings" class="nav-link" :class="{ active: activeTab == 'settings' }">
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
  @apply flex items-center gap-3 px-4 py-3 rounded-lg text-sm font-medium text-gray-700  transition-all duration-200 mb-1;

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
    @apply transition-transform duration-200;
  }

  &:hover svg {
    @apply scale-110;
  }
}

@media (max-width: 1024px) {
  aside {
    position: relative !important;
    top: auto !important;
  }
}
</style>
