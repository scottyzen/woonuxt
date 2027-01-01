<script setup lang="ts">
const { viewer, avatar } = useAuth();

const linkTitle = computed<string>(() => viewer.value?.username || 'Sign In');
const accountLink = useTemplateRef('accountLink');
const menuDismissed = ref(false);

function dismissMenu() {
  accountLink.value?.$el.focus();
  menuDismissed.value = true;
}
</script>

<template>
  <div class="hidden sm:inline-flex aspect-square items-center">
    <Transition name="pop-in" mode="out-in">
      <div
        v-if="viewer"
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
      <NuxtLink v-else to="/my-account" :title="linkTitle" class="inline-flex items-center">
        <Icon name="ion:person-outline" size="22" class="border border-transparent" />
      </NuxtLink>
    </Transition>
  </div>
</template>

<style scoped>
@reference "#tailwind";

.pop-in-enter-active,
.pop-in-leave-active {
  transition: transform 0.3s;
}

.pop-in-enter-from,
.pop-in-leave-to {
  transform: scale(0);
}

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
