<script setup lang="ts">
import { AuthStatus } from '../composables/useAuth';

const { viewer, avatar, authStatus } = useAuth();
const { t } = useI18n();
const mounted = ref(false);
onMounted(() => {
  mounted.value = true;
});

// Prerendered pages cannot know the shopper's session until the client starts.
const restoring = computed(() => !mounted.value || authStatus.value === AuthStatus.Loading);
const linkTitle = computed(() =>
  restoring.value || authStatus.value === AuthStatus.Error ? t('account.myAccount') : viewer.value?.username || 'Sign In',
);
const accountLink = useTemplateRef('accountLink');
const menuDismissed = ref(false);

function dismissMenu() {
  accountLink.value?.$el.focus();
  menuDismissed.value = true;
}
</script>

<template>
  <div class="hidden sm:inline-flex aspect-square items-center">
    <div
      v-if="!restoring && viewer"
      class="group relative flex"
      @mouseenter="menuDismissed = false"
      @focusin="menuDismissed = false"
      @click="menuDismissed = true"
      @keydown.esc="dismissMenu">
      <NuxtLink
        ref="accountLink"
        to="/my-account"
        :title="linkTitle"
        :aria-label="$t('account.myAccount')"
        class="grid size-9 -m-2 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-primary">
        <img v-if="avatar" :src="avatar" class="size-7 rounded-full object-cover" alt="" />
        <Icon v-else name="ion:person-outline" size="22" />
      </NuxtLink>
      <div v-show="!menuDismissed" class="absolute -right-3 top-full z-50 hidden pt-4 group-hover:block group-focus-within:block">
        <div class="account-dropdown grid min-w-44 rounded-lg border border-gray-200 bg-white p-1 shadow-md">
          <Button to="/my-account" size="sm" variant="ghost" icon="ion:person-outline">{{ $t('account.myAccount') }}</Button>
          <Button to="/wishlist" size="sm" variant="ghost" icon="ion:heart-outline">{{ $t('shop.wishlist') }}</Button>
          <div class="mx-2 my-1 h-px bg-gray-100"></div>
          <LogoutButton size="sm" />
        </div>
      </div>
    </div>
    <NuxtLink
      v-else
      to="/my-account"
      :title="linkTitle"
      :aria-busy="restoring || undefined"
      class="grid size-9 -m-2 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-primary">
      <LoadingIcon v-if="restoring" size="22" />
      <Icon v-else name="ion:person-outline" size="22" />
    </NuxtLink>
  </div>
</template>

<style scoped>
@reference "#tailwind";

.account-dropdown {
  a,
  button {
    @apply min-h-10 justify-start gap-2.5 whitespace-nowrap rounded-md px-2.5 font-normal hover:bg-gray-50;
    @apply focus:ring-0 focus:ring-offset-0 focus-visible:inset-ring-2 focus-visible:inset-ring-primary;
  }

  button:hover {
    @apply bg-red-50 text-red-700;
  }
}
</style>
