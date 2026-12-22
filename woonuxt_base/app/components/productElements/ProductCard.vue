<script setup lang="ts">
import type { ImageFragment, Product, ProductVariationFragment, VariationAttribute } from '#types/gql';

const route = useRoute();
const { storeSettings } = useAppConfig();

const props = defineProps({
  node: { type: Object as PropType<Product>, required: true },
  index: { type: Number, default: 1 },
});

type ProductImage = {
  src: string;
  alt: string;
  title: string;
  key: string;
};

const imgWidth = 280;
const imgHeight = Math.round(imgWidth * 1.125);
const isFirstProduct = computed(() => props.index === 0);

// example: ?filter=pa_color[green,blue],pa_size[large]
const paColor = computed(() => (route.query?.filter as string | undefined)?.split('pa_color[')[1]?.split(']')[0]?.split(',') || []);
const placeholderImage = '/images/placeholder.jpg';

const sliderRef = ref<HTMLElement | null>(null);
const currentSlide = ref(0);

const mainImage = computed<string>(() => props.node?.image?.productCardSourceUrl || props.node?.image?.sourceUrl || placeholderImage);

const matchesSelectedColor = (variation: ProductVariationFragment) => {
  if (!paColor.value.length) return false;
  const hasMatchingAttributes = variation.attributes?.nodes?.some((attribute: VariationAttribute) =>
    paColor.value.some((color) => attribute?.value?.includes(color)),
  );
  const hasMatchingSlug = paColor.value.some((color) => variation.slug?.includes(color));
  return hasMatchingAttributes || hasMatchingSlug;
};

const sliderImages = computed<ProductImage[]>(() => {
  const images: ProductImage[] = [];
  const seen = new Set<string>();
  const addImage = (image: ProductImage) => {
    if (!image?.src || seen.has(image.src)) return;
    seen.add(image.src);
    images.push(image);
  };
  const addVariationImage = (variation: ProductVariationFragment) => {
    const src = variation?.image?.productCardSourceUrl || variation?.image?.sourceUrl;
    if (!src) return;
    addImage({
      src,
      alt: variation?.image?.altText || props.node?.name || 'Product image',
      title: variation?.image?.title || props.node?.name || 'Product image',
      key: `variation-${variation?.databaseId || src}`,
    });
  };
  const addGalleryImage = (image: ImageFragment) => {
    if (!image?.sourceUrl) return;
    addImage({
      src: image.sourceUrl,
      alt: image?.altText || props.node?.name || 'Product image',
      title: image?.title || props.node?.name || 'Product image',
      key: `gallery-${image?.databaseId || image?.sourceUrl}`,
    });
  };

  const variations = props.node?.variations?.nodes || [];
  const gallery = props.node?.galleryImages?.nodes || [];
  const main = {
    src: mainImage.value,
    alt: props.node?.image?.altText || props.node?.name || 'Product image',
    title: props.node?.image?.title || props.node?.name || 'Product image',
    key: `main-${props.node?.image?.databaseId || mainImage.value}`,
  };

  if (paColor.value.length) {
    const matching = variations.filter((variation: ProductVariationFragment) => matchesSelectedColor(variation));
    if (matching.length) {
      if (matching.some((variation: ProductVariationFragment) => (variation?.image?.productCardSourceUrl || variation?.image?.sourceUrl) === main.src)) {
        addImage(main);
      }
      matching.forEach(addVariationImage);
      return images;
    }
  }

  if (main.src !== placeholderImage || (!variations.length && !gallery.length)) {
    addImage(main);
  }

  variations.forEach(addVariationImage);
  gallery.forEach(addGalleryImage);

  return images;
});

const activeVariationImageSrc = computed<string | null>(() => {
  if (!paColor.value.length) return null;
  const variations = props.node?.variations?.nodes || [];
  const activeColorImage = variations.filter((variation: ProductVariationFragment) => matchesSelectedColor(variation));
  if (activeColorImage?.length) return activeColorImage[0]?.image?.productCardSourceUrl || activeColorImage[0]?.image?.sourceUrl || null;
  return null;
});

const activeImageIndex = computed<number>(() => {
  if (!activeVariationImageSrc.value) return 0;
  const index = sliderImages.value.findIndex((image) => image.src === activeVariationImageSrc.value);
  return Math.max(index, 0);
});

const productLink = computed<string>(() => {
  const baseUrl = `/product/${decodeURIComponent(props.node.slug || '')}`;
  if (paColor.value.length) {
    return `${baseUrl}?pa_color=${paColor.value[0]}`;
  }
  return baseUrl;
});

const updateCurrentSlide = () => {
  const container = sliderRef.value;
  if (!container) return;
  const firstSlide = container.querySelector('.product-card-slide') as HTMLElement | null;
  const slideWidth = firstSlide?.offsetWidth || container.clientWidth;
  const styles = getComputedStyle(container);
  const gap = Number.parseFloat(styles.columnGap || styles.gap || '0');
  const stride = slideWidth + gap;
  const index = stride ? Math.round(container.scrollLeft / stride) : 0;
  currentSlide.value = Math.min(Math.max(index, 0), Math.max(sliderImages.value.length - 1, 0));
};

const scrollToSlide = (index: number) => {
  const container = sliderRef.value;
  if (!container) return;
  const target = container.querySelector(`[data-index="${index}"]`) as HTMLElement | null;
  if (!target) return;
  container.scrollTo({ left: target.offsetLeft, behavior: 'smooth' });
};

const syncActiveSlide = () => {
  return nextTick(() => {
    const activeIndex = activeImageIndex.value;
    if (activeIndex === 0) {
      currentSlide.value = 0;
      return;
    }

    const container = sliderRef.value;
    if (!container?.children?.length) return;
    const target = container.querySelector(`[data-index="${activeIndex}"]`) as HTMLElement | null;
    if (target) {
      container.scrollTo({ left: target.offsetLeft, behavior: 'smooth' });
    }
    currentSlide.value = activeIndex;
  });
};

onMounted(() => {
  const slideSync = syncActiveSlide();
  watch(() => [activeImageIndex.value, sliderImages.value.length], syncActiveSlide);
  return slideSync;
});
</script>

<template>
  <div class="relative group" :class="{ 'flex flex-col': storeSettings.showQuickAdd }">
    <div class="relative block">
      <SaleBadge :node class="absolute z-10 top-2 right-2" />
      <div
        ref="sliderRef"
        class="no-slider flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-smooth touch-pan-x overscroll-x-contain overscroll-y-auto [-webkit-overflow-scrolling:touch]"
        @scroll.passive="updateCurrentSlide">
        <template v-for="(image, slideIndex) in sliderImages" :key="image.key">
          <NuxtLink
            v-if="node.slug"
            class="product-card-slide block flex-[0_0_100%] snap-start snap-always aspect-8/9 overflow-hidden rounded-lg"
            :data-index="slideIndex"
            :to="productLink">
            <NuxtPicture
              :width="imgWidth"
              :height="imgHeight"
              :src="image.src"
              :alt="image.alt"
              :title="image.title"
              :loading="slideIndex === 0 && isFirstProduct ? 'eager' : 'lazy'"
              :preload="slideIndex === 0 && isFirstProduct ? { fetchPriority: 'high' } : false"
              :sizes="`sm:${imgWidth / 2}px md:${imgWidth}px`"
              :img-attrs="{
                class: 'object-cover object-top w-full h-full rounded-lg skeleton',
                fetchpriority: slideIndex === 0 && isFirstProduct ? 'high' : undefined,
              }" />
          </NuxtLink>
          <div v-else class="product-card-slide block flex-[0_0_100%] snap-start snap-always aspect-8/9 overflow-hidden rounded-lg" :data-index="slideIndex">
            <NuxtPicture
              :width="imgWidth"
              :height="imgHeight"
              :src="image.src"
              :alt="image.alt"
              :title="image.title"
              :loading="slideIndex === 0 && isFirstProduct ? 'eager' : 'lazy'"
              :preload="slideIndex === 0 && isFirstProduct ? { fetchPriority: 'high' } : false"
              :sizes="`sm:${imgWidth / 2}px md:${imgWidth}px`"
              :img-attrs="{
                class: 'object-cover object-top w-full h-full rounded-lg skeleton',
                fetchpriority: slideIndex === 0 && isFirstProduct ? 'high' : undefined,
              }" />
          </div>
        </template>
      </div>
      <div v-if="sliderImages.length > 1" class="absolute flex gap-1 bottom-2 justify-self-center">
        <button
          v-for="(image, dotIndex) in sliderImages"
          :key="`dot-${image.key}`"
          class="product-card-dot rounded-full h-1.5 w-1.5 transition-colors cursor-pointer"
          :class="dotIndex === currentSlide ? 'bg-white' : 'bg-gray-400/60'"
          type="button"
          tabindex="-1"
          :aria-label="`View image ${dotIndex + 1} of ${sliderImages.length}`"
          @click="scrollToSlide(dotIndex)"></button>
      </div>
    </div>
    <div class="p-2">
      <StarRating v-if="storeSettings.showReviews" :rating="node.averageRating ?? undefined" :count="node.reviewCount ?? undefined" />
      <NuxtLink v-if="node.slug" :to="productLink" :title="node.name || undefined">
        <h2 class="mb-2 font-light leading-tight text-gray-900 group-hover:text-primary">{{ node.name }}</h2>
      </NuxtLink>
      <ProductPrice class="text-sm" :sale-price="node.salePrice ?? undefined" :regular-price="node.regularPrice ?? undefined" />
    </div>
    <LazyProductQuickAdd v-if="storeSettings.showQuickAdd" :product="node" :product-link="productLink" />
  </div>
</template>
