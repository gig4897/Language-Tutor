import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { pwaOptions, RUNTIME_MATCHERS } from './pwa';
import { isIos, shouldOffer } from './pwa/install';

const root = resolve(__dirname, '../..');
const req = (path: string, method = 'GET', origin = 'https://app.example') => ({
  url: new URL(path, origin),
  sameOrigin: origin === 'https://app.example',
  request: { method } as Request,
});
const matches = (path: string, method?: string, origin?: string) => Object.entries(RUNTIME_MATCHERS).filter(([, match]) => match(req(path, method, origin))).map(([name]) => name);

describe('service worker caching rules', () => {
  it('never touches /api/', () => {
    for (const path of ['/api/sync', '/api/auth/sign-in/email', '/api/health', '/api/account', '/api/packs/x.json', '/api/media/x.webp']) {
      expect(matches(path)).toEqual([]);
      expect(matches(path, 'POST')).toEqual([]);
    }
    const deny = pwaOptions.workbox?.navigateFallbackDenylist ?? [];
    expect(deny.some((pattern) => pattern.test('/api/auth/callback'))).toBe(true);
    // every runtime route is one of the audited matchers — nothing else can intercept a request
    const routes = pwaOptions.workbox?.runtimeCaching ?? [];
    expect(routes.map((route) => route.urlPattern)).toEqual(Object.values(RUNTIME_MATCHERS));
    expect(routes.every((route) => route.handler !== 'NetworkOnly' && route.handler !== 'NetworkFirst')).toBe(true);
  });

  it('caches packs and media, same-origin GETs only', () => {
    expect(matches('/packs/es/lexicon.json')).toEqual(['packs']);
    expect(matches('/packs/zh/dict/17.json')).toEqual(['packs']);
    expect(matches('/media/es/mercado-coyoacan.webp')).toEqual(['media']);
    expect(matches('/assets/fraunces-latin-ext-opsz-normal-abc123.woff2')).toEqual(['fonts']);
    expect(matches('/audio/bn/1a2b3c-0.mp3')).toEqual(['audioClips']);
    expect(matches('/audio/bn/manifest.json')).toEqual(['audioManifests']);
    expect(matches('/audio/bn/1a2b3c-0.mp3', 'GET', 'https://elsewhere.example')).toEqual([]);
    expect(matches('/packs/es/lexicon.json', 'POST')).toEqual([]);
    expect(matches('/packs/es/lexicon.json', 'GET', 'https://elsewhere.example')).toEqual([]);
    expect(matches('/learn')).toEqual([]);
  });

  it('keeps the published model results for offline use, and leaves the models page to the app shell', () => {
    expect(matches('/models/board.json')).toEqual(['modelBoard']);
    expect(matches('/models/board.json', 'POST')).toEqual([]);
    expect(matches('/models/board.json', 'GET', 'https://elsewhere.example')).toEqual([]);
    // The page itself is a screen: no runtime route touches it, and a navigation to it gets the shell.
    expect(matches('/models')).toEqual([]);
    expect(matches('/models?lang=fr')).toEqual([]);
    const deny = pwaOptions.workbox?.navigateFallbackDenylist ?? [];
    expect(deny.some((pattern) => pattern.test('/models'))).toBe(false);
    expect(deny.some((pattern) => pattern.test('/models/'))).toBe(false);
    // … while the data file is never answered with the app's HTML.
    expect(deny.some((pattern) => pattern.test('/models/board.json'))).toBe(true);
    const route = (pwaOptions.workbox?.runtimeCaching ?? []).find((entry) => entry.urlPattern === RUNTIME_MATCHERS.modelBoard)!;
    // Shown from the cache at once, refreshed behind: new results arrive without a new build.
    expect(route.handler).toBe('StaleWhileRevalidate');
    expect((route.options as { cacheName: string }).cacheName).toBe('model-board-v1');
    // Not precached with the shell, and not part of it.
    expect((pwaOptions.workbox?.globPatterns ?? []).some((pattern) => /json/.test(pattern))).toBe(false);
  });

  it('bounds every runtime cache and only stores good responses', () => {
    for (const route of pwaOptions.workbox?.runtimeCaching ?? []) {
      const options = route.options as { cacheName: string; expiration: { maxEntries: number; maxAgeSeconds: number }; cacheableResponse: { statuses: number[] } };
      expect(options.cacheName).toMatch(/-v\d+$/);
      expect(options.expiration.maxEntries).toBeGreaterThan(0);
      expect(options.expiration.maxEntries).toBeLessThanOrEqual(600);
      expect(options.expiration.maxAgeSeconds).toBeGreaterThan(0);
      expect(options.cacheableResponse.statuses).toEqual([200]);
    }
  });

  it('precaches the app shell but not packs or media, and falls back to it for navigations', () => {
    const workbox = pwaOptions.workbox!;
    expect(workbox.navigateFallback).toBe('/index.html');
    expect(workbox.globIgnores).toEqual(expect.arrayContaining(['packs/**', 'media/**', 'audio/**']));
    expect((workbox.navigateFallbackDenylist ?? []).some((pattern) => pattern.test('/audio/es/missing.mp3'))).toBe(true);
    expect(workbox.skipWaiting).toBe(false); // updates are prompted, never forced
    expect(pwaOptions.registerType).toBe('prompt');
  });
});

describe('web app manifest', () => {
  it('declares real icons that exist on disk, including maskable ones', () => {
    const manifest = pwaOptions.manifest;
    if (!manifest) throw new Error('no manifest');
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('/');
    const icons = manifest.icons ?? [];
    expect(icons.map((icon) => `${icon.sizes} ${icon.purpose}`).sort()).toEqual(['192x192 any', '192x192 maskable', '512x512 any', '512x512 maskable']);
    for (const icon of icons) {
      const file = resolve(root, 'public', icon.src.replace(/^\//, ''));
      expect(existsSync(file), icon.src).toBe(true);
      // PNG signature + IHDR width
      const bytes = readFileSync(file);
      expect(bytes.subarray(1, 4).toString()).toBe('PNG');
      expect(bytes.readUInt32BE(16)).toBe(Number(icon.sizes!.split('x')[0]));
    }
    const apple = readFileSync(resolve(root, 'public/apple-touch-icon.png'));
    expect(apple.readUInt32BE(16)).toBe(180);
    expect(existsSync(resolve(root, 'public/favicon.svg'))).toBe(true);
  });

  it('index.html carries the iOS install tags', () => {
    const html = readFileSync(resolve(root, 'index.html'), 'utf8');
    for (const needle of ['apple-mobile-web-app-capable', 'apple-mobile-web-app-title', 'apple-touch-icon', 'viewport-fit=cover', 'name="theme-color"']) {
      expect(html).toContain(needle);
    }
    expect(html).not.toMatch(/<script(?![^>]*src="\/src\/main\.tsx")[^>]*>/); // no inline or third-party scripts
  });
});

describe('content security policy', () => {
  const headers = readFileSync(resolve(root, 'public/_headers'), 'utf8');
  const csp = /Content-Security-Policy:\s*(.+)/.exec(headers)?.[1] ?? '';
  const directive = (name: string) => (csp.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name} `)) ?? '').split(/\s+/).slice(1);

  it('allows only first-party scripts', () => {
    expect(directive('script-src')).toEqual(["'self'"]);
    expect(directive('default-src')).toEqual(["'self'"]);
    expect(directive('object-src')).toEqual(["'none'"]);
    expect(directive('frame-ancestors')).toEqual(["'none'"]);
    expect(csp).not.toContain("'unsafe-eval'");
  });

  it('lets the learner reach their own model: any https endpoint and localhost', () => {
    expect(directive('connect-src')).toEqual(expect.arrayContaining(["'self'", 'https:', 'http://localhost:*', 'http://127.0.0.1:*']));
  });
});

describe('install coaching', () => {
  beforeEach(() => localStorage.clear());
  const base = { platform: 'prompt' as const, installed: false, visits: 3, dismissedAt: null, now: 1_000_000_000_000 };

  it('waits for a return visit, respects "Not now" for a month, and never nags once installed', () => {
    expect(shouldOffer(base)).toBe(true);
    expect(shouldOffer({ ...base, visits: 1 })).toBe(false);
    expect(shouldOffer({ ...base, installed: true })).toBe(false);
    expect(shouldOffer({ ...base, platform: 'none' })).toBe(false);
    expect(shouldOffer({ ...base, dismissedAt: base.now - 5 * 86_400_000 })).toBe(false);
    expect(shouldOffer({ ...base, dismissedAt: base.now - 31 * 86_400_000 })).toBe(true);
    expect(shouldOffer({ ...base, platform: 'ios' })).toBe(true);
  });

  it('recognises iPhones and iPads (which claim to be Macs)', () => {
    expect(isIos('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)', 5)).toBe(true);
    expect(isIos('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe(true);
    expect(isIos('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe(false);
    expect(isIos('Mozilla/5.0 (Linux; Android 16)', 5)).toBe(false);
  });
});
