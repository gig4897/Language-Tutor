import type { VitePWAOptions } from 'vite-plugin-pwa';
import { BRAND } from './brand';

/**
 * PWA manifest + service worker options (consumed by vite.config.ts — this file runs in Node,
 * so it must not import browser code).
 *
 * What the service worker does:
 *   • precaches the app shell (HTML, JS, CSS, the Latin display font, icons) so the app opens offline;
 *   • serves any navigation from the cached shell — except /api/, /packs/, /media/ and /audio/;
 *   • caches content packs (/packs/) stale-while-revalidate, images (/media/) and pre-recorded
 *     speech (/audio/) cache-first, all size-bounded and purged first if the device runs short;
 *   • keeps the published model results (/models/board.json) stale-while-revalidate, so the
 *     models page and the connect screen's advice still read offline and catch up when online
 *     (the page itself, /models, is the app shell like any other screen);
 *   • NEVER handles /api/ — no route matches it, so auth and sync always go straight to the network.
 *
 * Updates are prompted, never forced: see src/app/pwa/register.ts and UpdatePrompt.tsx.
 */

const DAY = 24 * 60 * 60;

type RouteMatch = (options: { url: URL; sameOrigin: boolean; request: Request }) => boolean;

/** Exported for tests: the runtime-caching matchers, by cache name. */
export const RUNTIME_MATCHERS: Record<'packs' | 'media' | 'audioClips' | 'audioManifests' | 'fonts' | 'modelBoard', RouteMatch> = {
  packs: ({ url, sameOrigin, request }) => sameOrigin && request.method === 'GET' && url.pathname.startsWith('/packs/'),
  media: ({ url, sameOrigin, request }) => sameOrigin && request.method === 'GET' && url.pathname.startsWith('/media/'),
  // Pre-recorded clips (immutable: their URLs carry a version) and the per-language manifests.
  audioClips: ({ url, sameOrigin, request }) => sameOrigin && request.method === 'GET' && /^\/audio\/.+\.mp3$/.test(url.pathname),
  audioManifests: ({ url, sameOrigin, request }) => sameOrigin && request.method === 'GET' && /^\/audio\/.+\.json$/.test(url.pathname),
  fonts: ({ url, sameOrigin, request }) => sameOrigin && request.method === 'GET' && /^\/assets\/.+\.woff2$/.test(url.pathname),
  // The published model results: data files under /models/ (the page at /models is not one).
  modelBoard: ({ url, sameOrigin, request }) => sameOrigin && request.method === 'GET' && /^\/models\/.+\.json$/.test(url.pathname),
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
    globIgnores: ['packs/**', 'media/**', 'audio/**', '**/Gallery-*.js', '**/fraunces-latin-ext-*.woff2', '**/fraunces-vietnamese-*.woff2', '**/fraunces-extra-*.woff2'],
    navigateFallback: '/index.html',
    // (/models is a screen and gets the shell; a file under /models/ is data and must not.)
    navigateFallbackDenylist: [/^\/api\//, /^\/packs\//, /^\/media\//, /^\/audio\//, /^\/models\/.+\.[a-z0-9]+$/i],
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
        // Pre-recorded speech. Small files, fetched one at a time as drills need them; kept so
        // that a drill once heard works offline. Only real audio is cached (a host's HTML
        // fallback for a missing clip must never be stored as one).
        urlPattern: RUNTIME_MATCHERS.audioClips,
        handler: 'CacheFirst',
        options: {
          cacheName: 'audio-v1',
          cacheableResponse: { statuses: [200], headers: { 'content-type': 'audio/mpeg' } },
          expiration: { maxEntries: 600, maxAgeSeconds: 90 * DAY, purgeOnQuotaError: true },
        },
      },
      {
        urlPattern: RUNTIME_MATCHERS.audioManifests,
        handler: 'StaleWhileRevalidate',
        options: {
          cacheName: 'audio-manifests-v1',
          cacheableResponse: { statuses: [200] },
          expiration: { maxEntries: 16, maxAgeSeconds: 45 * DAY },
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
      {
        // Model results. Small, not hashed, republished as models are tested: show the copy we
        // have at once and fetch the new one behind it. (Whatever is cached is validated against
        // the contract when it is read — see features/models/board.ts — so a host's HTML
        // fallback for a missing file reads as "no results", and is replaced on the next visit.)
        urlPattern: RUNTIME_MATCHERS.modelBoard,
        handler: 'StaleWhileRevalidate',
        options: {
          cacheName: 'model-board-v1',
          cacheableResponse: { statuses: [200] },
          expiration: { maxEntries: 4, maxAgeSeconds: 60 * DAY },
        },
      },
    ],
  },
  devOptions: { enabled: false },
};
