<script setup lang="ts">
import { Toaster } from 'vue-sonner';
import 'vue-sonner/style.css';

const route = useRoute();
const { isShowingCart, toggleCart } = useCart();
const { isShowingMobileMenu, toggleMobileMenu, addBodyClass, removeBodyClass } = useHelpers();
const { siteName, storeSettings } = useAppConfig();
const config = useRuntimeConfig();

const primaryColor = computed(() => config.public.PRIMARY_COLOR || '#7f54b2');
const safePrimaryColor = computed(() => {
  const color = String(primaryColor.value).trim();
  return /^#[0-9a-f]{6}$/i.test(color) || /^#[0-9a-f]{3}$/i.test(color) ? color : '#7f54b2';
});

const closeCartAndMenu = () => {
  toggleCart(false);
  toggleMobileMenu(false);
};

watch([isShowingCart, isShowingMobileMenu], () => {
  isShowingCart.value || isShowingMobileMenu.value ? addBodyClass('overflow-hidden') : removeBodyClass('overflow-hidden');
});

watch(
  () => route.path,
  () => closeCartAndMenu(),
);

useHead({
  titleTemplate: `%s - ${siteName}`,
  style: [
    {
      innerHTML: `:root { --color-primary: ${safePrimaryColor.value}; }`,
    },
  ],
});
</script>

<template>
  <NuxtPwaManifest />
  <NuxtLoadingIndicator />
  <Toaster
    :position="storeSettings.toastPosition"
    :offset="{ bottom: isShowingCart ? 96 : 24 }"
    close-button
    :mobile-offset="{ bottom: 96 }"
    :toast-options="{
      unstyled: true,
      closeButtonAriaLabel: $t('shop.close'),
      classes: {
        toast:
          'grid w-full grid-cols-[auto_1fr_auto] items-center gap-2 rounded-lg border border-gray-200 bg-white py-2.5 ps-4 pe-2.5 text-sm text-gray-900 shadow-lg data-[expanded=false]:data-[front=false]:*:opacity-0',
        icon: 'flex me-1',
        content: 'col-start-2 row-start-1 text-pretty font-medium',
        description: 'mt-1 font-normal text-gray-600',
        closeButton:
          'col-start-3 row-start-1 grid size-9 place-items-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900 cursor-pointer focus-visible:outline-primary',
        actionButton:
          'col-start-2 col-end-4 justify-self-start rounded-lg bg-primary px-3 py-1.5 font-semibold text-white shadow-sm hover:bg-primary-dark cursor-pointer focus-visible:outline-primary',
      },
    }">
    <template #success-icon><Icon name="ion:checkmark-circle" size="22" class="text-green-600" /></template>
    <template #error-icon><Icon name="ion:alert-circle" size="22" class="text-red-600" /></template>
    <template #warning-icon><Icon name="ion:warning-outline" size="22" class="text-amber-700" /></template>
    <template #info-icon><Icon name="ion:information-circle" size="22" class="text-primary" /></template>
    <template #close-icon><Icon name="ion:close-outline" size="22" /></template>
  </Toaster>
  <div class="flex flex-col min-h-screen">
    <AppHeader />

    <Transition name="slide-from-right">
      <LazyCart v-if="isShowingCart" />
    </Transition>

    <Transition name="slide-from-left">
      <LazyMobileMenu v-if="isShowingMobileMenu" />
    </Transition>

    <NuxtPage />

    <Transition name="fade">
      <div v-if="isShowingCart || isShowingMobileMenu" class="bg-black opacity-25 inset-0 z-40 fixed" @click="closeCartAndMenu"></div>
    </Transition>

    <AppFooter />
  </div>
</template>

<style>
@reference "#tailwind";

html,
body {
  @apply bg-gray-100  text-gray-900;
  scroll-behavior: smooth;
}

html {
  scrollbar-gutter: stable both-edges;
}

img {
  image-rendering: crisp-edges;
  image-rendering: -webkit-optimize-contrast;
}

pre {
  @apply rounded-sm bg-gray-800 my-8 text-xs text-white p-4 whitespace-pre-wrap overflow-auto;
}

/* Slide-from-right & Slide-from-left */
.slide-from-right-leave-active,
.slide-from-right-enter-active,
.slide-from-left-leave-active,
.slide-from-left-enter-active {
  transition: transform 300ms ease-in-out;
}

.slide-from-right-enter-from,
.slide-from-right-leave-to {
  transform: translateX(500px);
}

.slide-from-left-enter-from,
.slide-from-left-leave-to {
  transform: translateX(-500px);
}

/* Fade */
.fade-enter-active,
.fade-leave-active {
  transition: opacity 300ms ease-in-out;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

/* Scale Y */
.scale-y-enter-active,
.scale-y-leave-active {
  transition: all 500ms linear;
  will-change: max-height, opacity;
  max-height: 9999px;
  overflow: hidden;
  opacity: 1;
}

.scale-y-enter-from,
.scale-y-leave-to {
  max-height: 0;
  opacity: 0;
}

@keyframes spin {
  0% {
    transform: rotate(0deg);
  }

  100% {
    transform: rotate(360deg);
  }
}

.custom-scrollbar::-webkit-scrollbar-track,
.custom-scrollbar::-webkit-scrollbar {
  @apply rounded-sm bg-gray-100 w-1.5;
}

.custom-scrollbar::-webkit-scrollbar-thumb {
  @apply rounded-sm bg-gray-400;
}

@keyframes fadeIn {
  0% {
    opacity: 0.001;
  }

  100% {
    opacity: 1;
  }
}

@keyframes fadeDisabledIn {
  0% {
    opacity: 0.001;
  }

  100% {
    opacity: 0.7;
  }
}

@keyframes fadeOut {
  0% {
    opacity: 1;
  }

  100% {
    opacity: 0.001;
  }
}

.page-enter-active,
.page-leave-active {
  transition: opacity 20ms;
}

.page-enter,
.page-leave-to {
  opacity: 0;
}

.page-enter-active {
  animation-duration: 200ms;
  animation-name: fadeIn;
  animation-timing-function: linear;
  backface-visibility: hidden;
}

.page-leave-active {
  animation-name: fadeOut;
  animation-duration: 200ms;
}

@keyframes skeleton {
  0%,
  100% {
    background-image: linear-gradient(90deg, #f0f0f0 25%, #e0e0e0 50%, #f0f0f0 75%);
  }
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}

.skeleton {
  /* Limit the shimmer so it won't keep showing through transparent images. */
  animation: skeleton 2s 2 cubic-bezier(0.4, 0, 0.2, 1);
  background-size: 200% 100%;
}

@media (prefers-reduced-motion: reduce) {
  .skeleton {
    animation-timing-function: step-end;
  }
}

.dark input {
  color-scheme: dark;
}
</style>
