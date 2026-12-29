/** Downloading a Commons file and turning it into the WebP the app ships; contact sheets. */
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import sharp, { type OutputInfo, type OverlayOptions } from 'sharp';
import {
  CACHE_DIR,
  DOWNLOAD_THUMB_WIDTH,
  OUT_MAX_HEIGHT,
  OUT_MAX_WIDTH,
  SHEET_THUMB_WIDTH,
  WEBP_QUALITY,
} from './config';
import type { CommonsFile } from './commons';
import { download, sha1 } from './http';

const ext = (url: string) => (extname(new URL(url).pathname).toLowerCase() || '.img').replace(/[^.a-z0-9]/g, '');

/**
 * Wikimedia serves renderings only at these widths, and asks automated clients to use them
 * instead of original files (requests for originals are answered "429, retry in 10 minutes").
 */
export const STANDARD_WIDTHS = [20, 40, 60, 120, 250, 330, 500, 960, 1280, 1920, 3840] as const;

/** The URL of a standard-width rendering of the file. `width` must be narrower than the file. */
export function thumbUrl(file: CommonsFile, width: number): string {
  if (!(STANDARD_WIDTHS as readonly number[]).includes(width)) throw new Error(`${width} px is not a standard rendering width`);
  if (width >= file.width) throw new Error(`${file.title} is only ${file.width} px wide: no ${width} px rendering exists`);
  if (file.thumbUrl.includes('/thumb/')) {
    // The API gave us a real rendering: swap its width (keeps "lossy-page1-" and ".jpg" for TIFFs).
    const u = new URL(file.thumbUrl);
    u.pathname = u.pathname.replace(/\/((?:lossy-|lossless-)?(?:page\d+-)?)\d+px-(?=[^/]*$)/, `/$1${width}px-`);
    return u.toString();
  }
  // The file is no wider than the rendering we asked the API for, so it answered with the
  // original. Build the rendering URL from the original's path.
  const m = /^\/wikipedia\/commons\/([0-9a-f])\/([0-9a-f]{2})\/([^/]+)$/.exec(new URL(file.originalUrl).pathname);
  if (!m || !/\.(jpe?g|png)$/i.test(m[3]!)) throw new Error(`cannot work out a rendering URL for ${file.title}; choose another file`);
  return `https://thumb.wikimedia.org/wikipedia/commons/thumb/${m[1]}/${m[2]}/${m[3]}/${width}px-${m[3]}`;
}

/** The rendering we download: 1280 px when the original is wider than that, else 960 px. */
export const downloadWidth = (file: CommonsFile): number => (file.width > DOWNLOAD_THUMB_WIDTH ? DOWNLOAD_THUMB_WIDTH : 960);

/** Fetch the source pixels (a standard rendering, never the original) into the cache. */
export async function fetchSource(file: CommonsFile): Promise<string> {
  const url = thumbUrl(file, downloadWidth(file));
  const dest = join(CACHE_DIR, 'src', `${sha1(url)}${ext(url)}`);
  await download(url, dest);
  return dest;
}

export interface Converted {
  width: number;
  height: number;
  bytes: number;
}

/**
 * Convert to WebP no wider than 1000 px (960 px when the original is under 1281 px wide, because
 * that is the largest rendering Wikimedia offers below it). Quality steps down for busy pictures.
 */
export async function convert(source: string, dest: string): Promise<Converted> {
  mkdirSync(dirname(dest), { recursive: true });
  let info: OutputInfo | undefined;
  for (const quality of [WEBP_QUALITY, 70, 64]) {
    info = await sharp(source)
      .rotate()
      .resize({ width: OUT_MAX_WIDTH, height: OUT_MAX_HEIGHT, fit: 'inside', withoutEnlargement: true })
      .webp({ quality, effort: 5, smartSubsample: true })
      .toFile(dest);
    if (info.size <= 190_000) break;
  }
  return { width: info!.width, height: info!.height, bytes: info!.size };
}

export async function dimensions(file: string): Promise<{ width: number; height: number; bytes: number }> {
  const meta = await sharp(file).metadata();
  return { width: meta.width ?? 0, height: meta.height ?? 0, bytes: statSync(file).size };
}

const escapeXml = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * A numbered contact sheet of candidates, for a first look before adding anything.
 * Small renderings (330 px) are fetched and cached; the sheet is a JPEG under .cache/images/sheets.
 */
export async function contactSheet(items: { label: string; file: CommonsFile }[], name: string, columns = 4): Promise<string> {
  const cellW = SHEET_THUMB_WIDTH;
  const cellH = 248;
  const labelH = 22;
  const rows = Math.ceil(items.length / columns);
  const cols = Math.min(columns, items.length);
  const composites: OverlayOptions[] = [];
  for (const [i, item] of items.entries()) {
    const url = thumbUrl(item.file, SHEET_THUMB_WIDTH);
    const cached = join(CACHE_DIR, 'thumb', `${sha1(url)}${ext(url)}`);
    await download(url, cached);
    const x = (i % columns) * cellW;
    const y = Math.floor(i / columns) * (cellH + labelH);
    const tile = await sharp(cached)
      .rotate()
      .resize({ width: cellW - 4, height: cellH, fit: 'contain', background: '#202020' })
      .jpeg()
      .toBuffer();
    composites.push({ input: tile, left: x + 2, top: y + labelH });
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${cellW}" height="${labelH}"><rect width="100%" height="100%" fill="#202020"/><text x="6" y="16" font-family="sans-serif" font-size="14" font-weight="bold" fill="#ffffff">${escapeXml(item.label)}</text></svg>`;
    composites.push({ input: Buffer.from(svg), left: x, top: y });
  }
  const out = join(CACHE_DIR, 'sheets', `${name.replace(/[^a-z0-9-]+/gi, '-').toLowerCase()}.jpg`);
  mkdirSync(dirname(out), { recursive: true });
  await sharp({ create: { width: cols * cellW, height: rows * (cellH + labelH), channels: 3, background: '#202020' } })
    .composite(composites)
    .jpeg({ quality: 80 })
    .toFile(out);
  return out;
}

export const exists = (file: string) => existsSync(file) && statSync(file).size > 0;
