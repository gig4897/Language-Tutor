/**
 * Shared settings for the image curation tools (see ../README.md).
 *
 * Everything the app shows comes from Wikimedia Commons, because it is the only source where
 * licence, author, description, categories and coordinates can be checked by a script.
 */
import { join } from 'node:path';

export const REPO_ROOT = join(import.meta.dirname, '..', '..', '..');
export const CACHE_DIR = process.env.IMAGES_CACHE_DIR ?? join(REPO_ROOT, '.cache', 'images');
export const CONTENT_DIR = join(REPO_ROOT, 'content');
export const PUBLIC_DIR = join(REPO_ROOT, 'public');
export const MEDIA_DIR = join(PUBLIC_DIR, 'media');
export const PLANS_DIR = join(import.meta.dirname, '..', 'plans');
export const CREDITS_FILE = join(MEDIA_DIR, 'CREDITS.md');

/**
 * Generic on purpose: no personal contact details. Wikimedia gives such "unidentified" clients a
 * small allowance (about 10 requests a minute per address), which is why every response is cached
 * and requests are paced. The project owner can raise the allowance by setting IMAGES_USER_AGENT
 * to a User-Agent that carries a project URL or contact address of their choosing.
 */
export const USER_AGENT =
  process.env.IMAGES_USER_AGENT ?? 'LanguageTutorImageCurator/0.1 (open-source language-learning project)';

/** Minimum pause between two requests to the same host, shared by every running curator process. */
export const API_INTERVAL_MS = Number(process.env.IMAGES_API_INTERVAL_MS ?? 1500);
export const MEDIA_INTERVAL_MS = Number(process.env.IMAGES_MEDIA_INTERVAL_MS ?? 1200);
/** A Retry-After longer than this means "stay away": the request fails instead of waiting. */
export const MAX_RETRY_AFTER_MS = 120_000;
export const MAX_ATTEMPTS = 8;

/** Source images narrower than this are refused. */
export const MIN_SOURCE_WIDTH = 1000;
/** Output: WebP that fits inside this box (landscape images come out exactly 1000 px wide). */
export const OUT_MAX_WIDTH = 1000;
export const OUT_MAX_HEIGHT = 1250;
export const WEBP_QUALITY = 76;
/**
 * Wikimedia serves renderings at a few standard widths and refuses automated downloads of
 * originals. We download the 1280 px rendering, or the 960 px one for originals of 1000–1280 px.
 */
export const DOWNLOAD_THUMB_WIDTH = 1280;
export const SHEET_THUMB_WIDTH = 330;

export const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
export const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
export const wikipediaApi = (wiki: string) => `https://${wiki}.wikipedia.org/w/api.php`;

/** Natural Earth 1:50m country outlines (public domain), used to check coordinates. */
export const NATURAL_EARTH_URL =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_50m_admin_0_countries.geojson';

/** Today's date as YYYY-MM-DD (override with IMAGES_TODAY for reproducible runs). */
export const today = (): string => process.env.IMAGES_TODAY ?? new Date().toISOString().slice(0, 10);
