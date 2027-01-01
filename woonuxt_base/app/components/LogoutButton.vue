<script setup lang="ts">
defineProps<{ size?: 'sm' | 'md' }>();
const { logoutUser, isPending } = useAuth();
</script>

<template>
  <Button variant="ghost" :size="size" :loading="isPending" @click.stop="logoutUser">
    <svg
      v-if="!isPending"
      :class="size === 'sm' ? 'size-4' : 'size-4.5'"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      aria-hidden="true">
      <path d="M14 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-2M9 12h12m-4-4 4 4-4 4" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
    {{ $t('account.logout') }}
  </Button>
</template>
