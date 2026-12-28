// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SECRET_FILE, loadOrCreateSecret } from './secret';
import { createSite } from './site';
import { headersFor, parseHeadersFile } from './static-headers';

const HEADERS_FILE = `# Comment lines and blank lines are skipped.
/*
  Content-Security-Policy: default-src 'self'; connect-src 'self' https:
  X-Content-Type-Options: nosniff
  Cache-Control: no-cache

# Fingerprinted build output never changes.
/assets/*
  Cache-Control: public, max-age=31536000, immutable
/sw.js
  Cache-Control: no-cache
not-a-path
  X-Ignored: yes
/broken
  no colon here
`;

describe('_headers', () => {
  const rules = parseHeadersFile(HEADERS_FILE);

  it('parses path blocks and their headers', () => {
    expect(rules.map((r) => r.pattern)).toEqual(['/*', '/assets/*', '/sw.js']);
    expect(rules[0]!.headers).toContainEqual([
      'Content-Security-Policy',
      "default-src 'self'; connect-src 'self' https:",
    ]);
  });

  it('applies every matching rule, the more specific one last', () => {
    const asset = Object.fromEntries(headersFor(rules, '/assets/index-abc.js'));
    expect(asset['Cache-Control']).toBe('public, max-age=31536000, immutable');
    expect(asset['X-Content-Type-Options']).toBe('nosniff');
    expect(Object.fromEntries(headersFor(rules, '/index.html'))['Cache-Control']).toBe('no-cache');
    expect(headersFor(rules, '/assets')).toHaveLength(3); // only '/*'
  });

  it('reads the real file the UI team ships', () => {
    const shipped = parseHeadersFile(
      readFileSync(new URL('../public/_headers', import.meta.url), 'utf8'),
    );
    const page = Object.fromEntries(headersFor(shipped, '/index.html'));
    expect(page['Content-Security-Policy']).toContain("script-src 'self'");
    expect(page['Content-Security-Policy']).toContain("connect-src 'self'");
  });
});

describe('self-hosted site', () => {
  let parent: string;
  let dist: string;
  let site: ReturnType<typeof createSite>;
  const apiCalls: string[] = [];

  beforeAll(() => {
    parent = mkdtempSync(join(tmpdir(), 'site-'));
    dist = join(parent, 'dist');
    mkdirSync(dist);
    mkdirSync(join(dist, 'assets'));
    mkdirSync(join(dist, 'packs'));
    writeFileSync(
      join(dist, 'index.html'),
      '<!doctype html><title>App</title><div id="root"></div>',
    );
    writeFileSync(
      join(dist, 'assets', 'index-abc123.js'),
      `console.log(${JSON.stringify('x'.repeat(4000))})`,
    );
    writeFileSync(
      join(dist, 'packs', 'es.json'),
      JSON.stringify({ words: Array.from({ length: 500 }, (_, i) => `palabra${i}`) }),
    );
    writeFileSync(join(dist, 'sw.js'), '/* service worker */');
    writeFileSync(join(dist, '_headers'), HEADERS_FILE);
    writeFileSync(join(dist, '.env'), 'SECRET=1');
    writeFileSync(join(parent, 'outside.txt'), 'outside the site');
    site = createSite({
      dist,
      api: {
        fetch: (request) => {
          apiCalls.push(new URL(request.url).pathname);
          return new Response(JSON.stringify({ ok: true }), {
            headers: { 'content-type': 'application/json', 'x-from': 'api' },
          });
        },
      },
    });
  });
  afterAll(() => rmSync(parent, { recursive: true, force: true }));

  const get = (path: string, headers: Record<string, string> = {}) =>
    site.fetch(new Request(`http://box.test${path}`, { headers }));

  it('serves the app with the policy from _headers', async () => {
    const res = await get('/');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(await res.text()).toContain('<div id="root">');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('no-cache');
    expect(res.headers.get('x-served-path')).toBeNull();
  });

  it('answers client-side routes with the app shell, and missing files with 404', async () => {
    const route = await get('/progress/es');
    expect(route.status).toBe(200);
    expect(await route.text()).toContain('<div id="root">');
    expect(route.headers.get('content-security-policy')).toContain("default-src 'self'");

    expect((await get('/assets/missing.js')).status).toBe(404);
    expect((await get('/packs/zz.json')).status).toBe(404);
  });

  it('caches fingerprinted assets for good and revalidates the rest', async () => {
    expect((await get('/assets/index-abc123.js')).headers.get('cache-control')).toBe(
      'public, max-age=31536000, immutable',
    );
    expect((await get('/sw.js')).headers.get('cache-control')).toBe('no-cache');
    expect((await get('/packs/es.json')).headers.get('cache-control')).toBe('no-cache');
  });

  it('compresses text for browsers that ask, which matters on a phone', async () => {
    const plain = await get('/packs/es.json');
    expect(plain.headers.get('content-encoding')).toBeNull();
    const zipped = await get('/packs/es.json', { 'accept-encoding': 'gzip' });
    expect(zipped.headers.get('content-encoding')).toBe('gzip');
    expect((await zipped.arrayBuffer()).byteLength).toBeLessThan(
      (await plain.arrayBuffer()).byteLength / 2,
    );
  });

  it('hands /api to the API untouched', async () => {
    const res = await get('/api/health', { 'accept-encoding': 'gzip' });
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get('x-from')).toBe('api');
    // The API sets its own headers; the site adds neither its CSP nor compression.
    expect(res.headers.get('content-security-policy')).toBeNull();
    expect(res.headers.get('content-encoding')).toBeNull();
    expect(apiCalls).toContain('/api/health');
  });

  it('serves nothing but the build output', async () => {
    for (const path of [
      '/_headers',
      '/.env',
      '/../outside.txt',
      '/%2e%2e/outside.txt',
      '/..%2foutside.txt',
      '/assets/../../outside.txt',
      '/assets/..%5c..%5coutside.txt',
    ]) {
      const res = await site.fetch(new Request(`http://box.test${path}`));
      const text = await res.text();
      expect(text, path).not.toContain('outside the site');
      expect(text, path).not.toContain('SECRET=1');
      expect(text, path).not.toContain('Fingerprinted build output');
    }
    expect((await get('/_headers')).status).toBe(404);
    expect((await get('/.env')).status).toBe(404);
  });
});

describe('sign-in secret', () => {
  it('is generated once, kept private and reused', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'secret-')), 'data');
    try {
      const first = loadOrCreateSecret(dir);
      expect(first.created).toBe(true);
      expect(first.secret.length).toBeGreaterThanOrEqual(48);
      expect(statSync(join(dir, SECRET_FILE)).mode & 0o777).toBe(0o600);

      const second = loadOrCreateSecret(dir);
      expect(second).toEqual({ secret: first.secret, created: false });
      expect(loadOrCreateSecret(join(dir, '..', 'other')).secret).not.toBe(first.secret);
    } finally {
      rmSync(join(dir, '..'), { recursive: true, force: true });
    }
  });

  it('refuses a damaged secret file rather than quietly replacing it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'secret-'));
    try {
      writeFileSync(join(dir, SECRET_FILE), 'short');
      expect(() => loadOrCreateSecret(dir)).toThrow(/usable secret/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
