import type { VitePWAOptions } from 'vite-plugin-pwa';
import { BRAND } from './brand';

/** PWA manifest + service worker options. Owned by the UI team. */
export const pwaOptions: Partial<VitePWAOptions> = {
  registerType: 'prompt',
  includeAssets: ['favicon.svg'],
  manifest: {
    name: BRAND.name,
    short_name: BRAND.name,
    description: BRAND.tagline,
    display: 'standalone',
    start_url: '/',
    background_color: '#FBF7F0',
    theme_color: '#FBF7F0',
    icons: [],
  },
  workbox: {
    navigateFallbackDenylist: [/^\/api\//],
  },
};
