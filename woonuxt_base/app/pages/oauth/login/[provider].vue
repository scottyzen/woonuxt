<script setup lang="ts">
const route = useRoute();
const router = useRouter();

const provider = route.params.provider as string;

const code = route.query.code as string;
const state = route.query.state as string;
const error = route.query.error as string;

if (code && state && provider && !error) {
  void router.replace({ name: 'my-account', query: { ...route.query, provider } });
} else {
  void router.replace('/my-account');
}
</script>

<template>
  <div class="container flex min-h-[600px]">
    <LoadingIcon class="m-auto" />
  </div>
</template>
