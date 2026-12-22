import type {} from '../.nuxt/types/modules.d.ts';

import { createResolver } from '@nuxt/kit';
import { defineNuxtConfig } from 'nuxt/config';
import tailwindcss from '@tailwindcss/vite';

const { resolve } = createResolver(import.meta.url);

const gqlHost = process.env.GQL_HOST || 'http://localhost:4000/graphql';
const appHost = process.env.APP_HOST || new URL(gqlHost).origin;

// ISR configuration for large catalogs
const parsedCatalogIsrTtl = Number.parseInt(process.env.CATALOG_ISR_TTL || '3600', 10);
const catalogIsrTtl = Number.isFinite(parsedCatalogIsrTtl) && parsedCatalogIsrTtl > 0 ? parsedCatalogIsrTtl : 3600;

const getImageProvider = () => process.env.NUXT_IMAGE_PROVIDER?.trim().toLowerCase() || 'none';

export default defineNuxtConfig({
  compatibilityDate: '2026-11-15',

  devServer: { host: 'localhost' },

  experimental: {
    appManifest: false,
    // Prefetch linked pages on hover or focus instead of loading every visible link.
    defaults: { nuxtLink: { prefetchOn: { visibility: false, interaction: true } } },
    // Preserves the Nuxt SSR context across `await` boundaries in composables (native AsyncLocalStorage-based
    // tracking) so calls like useAuthTokens/useCart/useAuth after an await don't trigger NUXT_E1001 on the server.
    asyncContext: true,
  },

  vite: {
    plugins: [tailwindcss()],
    optimizeDeps: {
      // @nuxtjs/i18n imports the #components alias, which Vite's dependency scan cannot resolve
      noDiscovery: true,
      include: [
        '@stripe/stripe-js/pure',
        '@vueuse/core',
        'graphql-request',
        'reka-ui',
        'tailwind-merge',
      ],
    },
  },

  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      link: [
        { rel: 'icon', href: '/logo.svg', type: 'image/svg+xml' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png', sizes: '180x180' },
      ],
    },
    pageTransition: { name: 'page', mode: 'default' },
  },

  plugins: [
    resolve('./app/plugins/init.ts'),
    resolve('./app/plugins/payment-gateways/stripe.ts'),
    resolve('./app/plugins/payment-gateways/paypal.ts'),
    resolve('./app/plugins/payment-gateways/cod.ts'),
    resolve('./app/plugins/payment-gateways/cheque.ts'),
  ],

  components: [{ path: resolve('./app/components'), pathPrefix: false }],

  icon: {
    provider: 'none',
    fallbackToApi: false,
    clientBundle: {
      scan: true,
    },
  },

  pwa: {
    registerType: 'autoUpdate',
    manifest: {
      name: 'WooNuxt',
      short_name: 'WooNuxt',
      theme_color: '#7f54b2',
      background_color: '#ffffff',
      display: 'standalone',
      start_url: '/',
      scope: '/',
      icons: [
        { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    generateSW: {
      navigateFallback: null,
      // Nuxt's optional payload files may not exist for every deployment preset.
      globStrict: false,
      // Let the browser cache hashed scripts on demand instead of precaching every route.
      globPatterns: ['**/*.{css,html}', 'logo.svg', 'apple-touch-icon.png'],
    },
  },

  modules: [
    resolve('./modules/woonuxt-bridge.ts'),
    '@nuxt/icon',
    ['@nuxt/image', { provider: getImageProvider(), format: ['avif', 'webp'] }],
    '@nuxtjs/i18n',
    '@nuxt/eslint',
    '@vite-pwa/nuxt',
  ],

  css: [resolve('./app/assets/css/main.css')],

  runtimeConfig: {
    public: {
      'graphql-client': {
        clients: {
          default: {
            host: gqlHost,
            headers: { Origin: appHost },
            tokenStorage: false,
            fetchOptions: {
              mode: 'cors',
              credentials: 'include',
            },
          },
        },
      },
    },
  },

  alias: {
    '#constants': resolve('./app/constants'),
    '#types': resolve('./app/types'),
    '#gql': resolve('./app/gql'),
    '#gql/default': resolve('./app/gql/default.ts'),
  },

  hooks: {
    'build:manifest'(manifest) {
      // Keep page preloads, but let lazy scripts load when their features are used.
      for (const chunk of Object.values(manifest)) {
        if (chunk.resourceType === 'script') chunk.prefetch = false;
      }
    },
    'pages:extend'(pages) {
      const addPage = (name: string, path: string, file: string) => {
        pages.push({ name, path, file: resolve(`./app/pages/${file}`) });
      };

      addPage('product-page-pager', '/products/page/:pageNumber', 'products.vue');
      addPage('product-category-page', '/product-category/:categorySlug', 'product-category/[slug].vue');
      addPage('product-category-page-pager', '/product-category/:categorySlug/page/:pageNumber', 'product-category/[slug].vue');
      addPage('order-received', '/checkout/order-received/:orderId', 'order-summary.vue');
      addPage('order-summary-detail', '/order-summary/:orderId', 'order-summary.vue');
    },
  },

  prerender: {
    // Netlify Image CDN URLs are generated by @nuxt/image and resolved by
    // Netlify at runtime. During prerender, Nitro's crawler sees them as
    // internal links and reports false 404s.
    ignore: ['/.netlify/images'],
  },

  routeRules: {
    '/**': {
      headers: {
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'SAMEORIGIN',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(), geolocation=(), microphone=()',
      },
    },
    // Serve the LCP-critical homepage from the CDN instead of fetching catalog data per request.
    '/': { prerender: true },
    '/categories': { prerender: true },
    // Disable prerendering for dynamic checkout/order pages
    '/checkout/order-received/**': { prerender: false },
    '/order-summary/**': { prerender: false },
    // ISR for large catalogs:
    // - First request renders and caches the response
    // - Requests during TTL serve cached content
    // - After TTL, next request serves stale content and triggers background regeneration
    // Override with CATALOG_ISR_TTL environment variable (in seconds)
    '/product/**': { isr: catalogIsrTtl },
    '/product-category/**': { isr: catalogIsrTtl },
    '/products': { isr: catalogIsrTtl },
    '/products/**': { isr: catalogIsrTtl },
  },

  // Multilingual support
  i18n: {
    locales: [
      { code: 'en_US', file: 'en-US.json', name: 'English 🇺🇸' },
      { code: 'de_DE', file: 'de-DE.json', name: 'Deutsch 🇩🇪' },
      { code: 'es_ES', file: 'es-ES.json', name: 'Español 🇪🇸' },
      { code: 'fr_FR', file: 'fr-FR.json', name: 'Français 🇫🇷' },
      { code: 'it_IT', file: 'it-IT.json', name: 'Italiano 🇮🇹' },
      { code: 'nl_NL', file: 'nl-NL.json', name: 'Nederlands 🇳🇱' },
      { code: 'pt_BR', file: 'pt-BR.json', name: 'Português 🇧🇷' },
      { code: 'ko_KR', file: 'ko-KR.json', name: '한국어 🇰🇷' },
    ],
    langDir: 'locales',
    defaultLocale: 'en_US',
    strategy: 'no_prefix',
  },
});
