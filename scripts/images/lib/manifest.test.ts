import { describe, expect, it } from 'vitest';
import type { ImageAsset } from '../../../src/contracts/content';
import { renderCredits } from './credits';
import { retryAfterMs, cacheKey, backoffMs } from './http';
import { serialiseManifest, serialisePlan, zPlan } from './manifest';
import { downloadWidth, thumbUrl } from './media';
import type { CommonsFile } from './commons';

const asset = (slug: string, over: Partial<ImageAsset> = {}): ImageAsset => ({
  id: `img:fr:${slug}`,
  file: `media/fr/${slug}.webp`,
  width: 1000,
  height: 667,
  alt: 'A market hall with fruit stalls',
  caption: 'Marché Jean-Talon, Montréal',
  country: 'CA',
  place: 'Marché Jean-Talon, Montréal',
  sourceUrl: `https://commons.wikimedia.org/wiki/File:${slug}.jpg`,
  author: 'A | B',
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
  verifiedAt: '2026-12-27',
  verifiedBy: ['category', 'visual'],
  depicts: ['market'],
  ...over,
});

describe('serialiseManifest', () => {
  it('sorts by id, orders keys as in the contract, and ends with a newline', () => {
    const text = serialiseManifest([asset('zebra', { lat: 1, lon: 2 }), asset('apple')]);
    const parsed = JSON.parse(text) as ImageAsset[];
    expect(parsed.map((i) => i.id)).toEqual(['img:fr:apple', 'img:fr:zebra']);
    expect(Object.keys(parsed[1]!).slice(0, 12)).toEqual(['id', 'file', 'width', 'height', 'alt', 'caption', 'country', 'place', 'lat', 'lon', 'sourceUrl', 'author']);
    expect(text.endsWith(']\n')).toBe(true);
    expect(serialiseManifest(parsed)).toBe(text);
  });
  it('refuses an entry that breaks the contract', () => {
    expect(() => serialiseManifest([asset('x', { license: 'GFDL' as never })])).toThrow();
  });
});

describe('serialisePlan', () => {
  it('round-trips through the schema', () => {
    const plan = zPlan.parse({
      lang: 'fr',
      images: [{ id: 'a-b', title: 'File:X.jpg', country: 'CA', place: 'Montréal', caption: 'Montréal', alt: 'A street in winter', depicts: ['street'], for: ['task:fr:coat-montreal'] }],
      rejected: [{ title: 'File:Y.jpg', reason: 'watermark' }],
    });
    const text = serialisePlan(plan);
    expect(zPlan.parse(JSON.parse(text))).toEqual(plan);
    expect(serialisePlan(zPlan.parse(JSON.parse(text)))).toBe(text);
  });
  it('rejects unknown keys and bad slugs, so typos do not pass silently', () => {
    const base = { id: 'ok', title: 'File:X.jpg', country: 'CA', place: 'Montréal', caption: 'Montréal', alt: 'A street in winter', depicts: ['street'] };
    expect(zPlan.safeParse({ lang: 'fr', images: [{ ...base, loooked: true }] }).success).toBe(false);
    expect(zPlan.safeParse({ lang: 'fr', images: [{ ...base, id: 'Not A Slug' }] }).success).toBe(false);
    expect(zPlan.safeParse({ lang: 'fr', images: [{ ...base, title: 'X.jpg' }] }).success).toBe(false);
  });
});

describe('renderCredits', () => {
  it('lists every image with author, licence and source, and is stable', () => {
    const md = renderCredits([{ lang: 'fr', name: 'French', images: [asset('b'), asset('a', { license: 'Public domain', licenseUrl: undefined })] }]);
    expect(md).toContain('## French (`fr`) — 2 images');
    expect(md.indexOf('a.webp')).toBeLessThan(md.indexOf('b.webp'));
    expect(md).toContain('| A \\| B |');
    expect(md).toContain('[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0)');
    expect(md).toContain('| Public domain |');
    expect(md).toContain('[Commons](https://commons.wikimedia.org/wiki/File:b.jpg)');
    expect(md).not.toMatch(/\d{4}-\d{2}-\d{2}/); // no dates: regenerating must not churn the file
  });
  it('skips languages without images', () => {
    expect(renderCredits([{ lang: 'pt', name: 'Portuguese', images: [] }])).not.toContain('Portuguese');
  });
});

describe('http helpers', () => {
  it('reads Retry-After as seconds or as a date', () => {
    expect(retryAfterMs('40')).toBe(40_000);
    expect(retryAfterMs(null)).toBeUndefined();
    expect(retryAfterMs('Wed, 01 Jan 2031 00:00:10 GMT', Date.parse('2031-01-01T00:00:00Z'))).toBe(10_000);
    expect(retryAfterMs('soon')).toBeUndefined();
  });
  it('backs off exponentially up to a minute', () => {
    expect([1, 2, 3, 6, 9].map(backoffMs)).toEqual([2000, 4000, 8000, 60_000, 60_000]);
  });
  it('gives the same cache key whatever the parameter order', () => {
    expect(cacheKey('https://x/api', { a: 1, b: 'two' })).toBe(cacheKey('https://x/api', { b: 'two', a: 1, c: undefined }));
    expect(cacheKey('https://x/api', { a: 1 })).not.toBe(cacheKey('https://y/api', { a: 1 }));
  });
});

describe('thumbUrl', () => {
  const original = 'https://upload.wikimedia.org/wikipedia/commons/a/ab/X_1280px-y.jpg?utm_source=commons.wikimedia.org&utm_content=original';
  const base = { title: 'File:X 1280px-y.jpg', width: 4000, thumbWidth: 1280, originalUrl: original } as CommonsFile;
  it('swaps the width of the rendering the API returned', () => {
    const f = { ...base, thumbUrl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/X_1280px-y.jpg/1280px-X_1280px-y.jpg?utm_content=thumbnail' };
    expect(thumbUrl(f, 330)).toBe('https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/X_1280px-y.jpg/330px-X_1280px-y.jpg?utm_content=thumbnail');
    expect(downloadWidth(f)).toBe(1280);
  });
  it('keeps the prefixes TIFF and multi-page renderings carry', () => {
    const f = { ...base, thumbUrl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/X.tif/lossy-page1-1280px-X.tif.jpg' };
    expect(thumbUrl(f, 960)).toBe('https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/X.tif/lossy-page1-960px-X.tif.jpg');
  });
  it('builds a rendering URL for a file the API returned unscaled, and never uses the original', () => {
    const small = { ...base, width: 1100, thumbWidth: 1100, thumbUrl: original };
    expect(downloadWidth(small)).toBe(960);
    expect(thumbUrl(small, 960)).toBe('https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/X_1280px-y.jpg/960px-X_1280px-y.jpg');
    expect(downloadWidth({ ...small, width: 1280 })).toBe(960);
  });
  it('refuses widths Wikimedia does not serve, or wider than the file', () => {
    expect(() => thumbUrl(base, 1000)).toThrow(/standard/);
    expect(() => thumbUrl({ ...base, width: 900, thumbUrl: original }, 960)).toThrow(/only 900 px/);
  });
});
