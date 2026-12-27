import type { VitePWAOptions } from 'vite-plugin-pwa';
import { BRAND } from './brand';

/**
 * PWA manifest + service worker options (consumed by vite.config.ts — this file runs in Node,
 * so it must not import browser code).
 *
 * What the service worker does:
 *   • precaches the app shell (HTML, JS, CSS, the Latin display font, icons) so the app opens offline;
 *   • serves any navigation from the cached shell — except /api/, /packs/ and /media/;
 *   • caches content packs (/packs/) stale-while-revalidate and images (/media/) cache-first,
 *     both size-bounded and purged first if the device runs short of space;
 *   • NEVER handles /api/ — no route matches it, so auth and sync always go straight to the network.
 *
 * Updates are prompted, never forced: see src/app/pwa/register.ts and UpdatePrompt.tsx.
 */

const DAY = 24 * 60 * 60;

type RouteMatch = (options: { url: URL; sameOrigin: boolean; request: Request }) => boolean;

/** Exported for tests: the runtime-caching matchers, by cache name. */
export const RUNTIME_MATCHERS: Record<'packs' | 'media' | 'fonts', RouteMatch> = {
  packs: ({ url, sameOrigin, request }) => sameOrigin && request.method === 'GET' && url.pathname.startsWith('/packs/'),
  media: ({ url, sameOrigin, request }) => sameOrigin && request.method === 'GET' && url.pathname.startsWith('/media/'),
  fonts: ({ url, sameOrigin, request }) => sameOrigin && request.method === 'GET' && /^\/assets\/.+\.woff2$/.test(url.pathname),
};

export const pwaOptions: Partial<VitePWAOptions> = {
  registerType: 'prompt',
  injectRegister: false, // registered by src/app/pwa/register.ts (plain browser API, no workbox-window)
  manifest: {
    id: '/',
    name: BRAND.name,
    short_name: BRAND.name,
    description: BRAND.tagline,
    lang: 'en',
    dir: 'ltr',
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    orientation: 'any',
    start_url: '/',
    scope: '/',
    background_color: '#FBF7F0',
    theme_color: '#FBF7F0',
    categories: ['education'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Learn', url: '/learn', icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }] },
      { name: 'Lens', url: '/lens', icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }] },
      { name: 'Dictionary', url: '/dictionary', icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }] },
    ],
  },
  workbox: {
    // The app shell. Content packs and media are fetched on demand, not precached.
    globPatterns: ['**/*.{js,css,html,svg,png,woff2,webmanifest}'],
    globIgnores: ['packs/**', 'media/**', '**/Gallery-*.js', '**/fraunces-latin-ext-*.woff2', '**/fraunces-vietnamese-*.woff2', '**/fraunces-extra-*.woff2'],
    navigateFallback: '/index.html',
    navigateFallbackDenylist: [/^\/api\//, /^\/packs\//, /^\/media\//],
    cleanupOutdatedCaches: true,
    clientsClaim: true,
    skipWaiting: false,
    runtimeCaching: [
      {
        // Lexicon, dictionary shards, authored content. Not hashed, so revalidate in the background.
        urlPattern: RUNTIME_MATCHERS.packs,
        handler: 'StaleWhileRevalidate',
        options: {
          cacheName: 'packs-v1',
          cacheableResponse: { statuses: [200] },
          expiration: { maxEntries: 600, maxAgeSeconds: 45 * DAY, purgeOnQuotaError: true },
        },
      },
      {
        // Photographs. Large and immutable in practice: cache first, keep the set small.
        urlPattern: RUNTIME_MATCHERS.media,
        handler: 'CacheFirst',
        options: {
          cacheName: 'media-v1',
          cacheableResponse: { statuses: [200] },
          expiration: { maxEntries: 240, maxAgeSeconds: 60 * DAY, purgeOnQuotaError: true },
        },
      },
      {
        // Display-font subsets beyond basic Latin (hashed file names).
        urlPattern: RUNTIME_MATCHERS.fonts,
        handler: 'CacheFirst',
        options: {
          cacheName: 'fonts-v1',
          cacheableResponse: { statuses: [200] },
          expiration: { maxEntries: 12, maxAgeSeconds: 365 * DAY },
        },
      },
    ],
  },
  devOptions: { enabled: false },
};
