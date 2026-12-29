/**
 * Wikimedia Commons client: file metadata, full-text search, category walking, and the images a
 * Wikipedia article uses. Every answer is cached under .cache/images (see http.ts).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CACHE_DIR, COMMONS_API, DOWNLOAD_THUMB_WIDTH, WIKIDATA_API, wikipediaApi } from './config';
import { apiGet, sha1, type ApiOptions, type Params } from './http';
import { cleanAuthor, cleanDate, normaliseTitle, stripHtml } from './text';

export interface CommonsFile {
  /** "File:Name.jpg", as Commons spells it. */
  title: string;
  pageUrl: string;
  mime: string;
  width: number;
  height: number;
  bytes: number;
  originalUrl: string;
  /** A rendering DOWNLOAD_THUMB_WIDTH px wide (the original's URL when it is no wider than that). */
  thumbUrl: string;
  thumbWidth: number;
  licenseShort: string;
  licenseCode: string;
  licenseUrl: string;
  /** Author with HTML removed; falls back to the credit line, then to the uploader. */
  author: string;
  uploader: string;
  /** Descriptions in every language given, HTML removed. English first when there is one. */
  description: string;
  date: string;
  /** Visible (non-maintenance) categories, without the "Category:" prefix. */
  categories: string[];
  lat?: number;
  lon?: number;
  /** "featured", "quality", "valued"… when the Commons community has assessed the picture. */
  assessments: string;
  restrictions: string;
  fetchedAt: string;
}

const metaPath = (title: string) => join(CACHE_DIR, 'meta', `${sha1(title)}.json`);

function readMeta(title: string): CommonsFile | undefined {
  const file = metaPath(title);
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as CommonsFile;
  } catch {
    return undefined;
  }
}

function writeMeta(f: CommonsFile): void {
  const file = metaPath(f.title);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(f, null, 1));
}

/**
 * Files already in the metadata cache whose title, description or categories match `pattern`.
 * Costs no requests: every file any curator has looked up so far is searchable this way.
 */
export function cachedFiles(pattern: RegExp): CommonsFile[] {
  const dir = join(CACHE_DIR, 'meta');
  if (!existsSync(dir)) return [];
  const out: CommonsFile[] = [];
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.json')) continue;
    try {
      const f = JSON.parse(readFileSync(join(dir, name), 'utf8')) as CommonsFile;
      if (pattern.test(`${f.title} ¦ ${f.description} ¦ ${f.categories.join(' ¦ ')}`)) out.push(f);
    } catch {
      /* a file being written by another process: skip it */
    }
  }
  return out.sort((a, b) => a.title.localeCompare(b.title));
}

/** extmetadata values are strings, or {lang: text} objects when multilang is on. */
function metaText(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const langs = Object.keys(o).filter((k) => k !== '_type' && typeof o[k] === 'string');
    langs.sort((a, b) => Number(b === 'en') - Number(a === 'en'));
    return langs.map((k) => o[k] as string).join(' ¦ ');
  }
  return '';
}

/** Turn one page of an imageinfo query into a CommonsFile (undefined if it is not a file). */
export function toCommonsFile(page: any, fetchedAt = new Date().toISOString()): CommonsFile | undefined {
  const ii = page?.imageinfo?.[0];
  if (!ii || page.missing) return undefined;
  const em = ii.extmetadata ?? {};
  const val = (k: string) => metaText(em[k]?.value);
  const coords: any[] = page.coordinates ?? [];
  const primary = coords.find((c) => c.primary) ?? coords[0];
  let lat: number | undefined = primary?.lat;
  let lon: number | undefined = primary?.lon;
  if (lat === undefined && val('GPSLatitude') && val('GPSLongitude')) {
    lat = Number(val('GPSLatitude'));
    lon = Number(val('GPSLongitude'));
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) {
    lat = undefined;
    lon = undefined;
  }
  const author = cleanAuthor(val('Artist')) || cleanAuthor(val('Credit')) || (ii.user ? `Commons user ${ii.user}` : '');
  return {
    title: page.title,
    pageUrl: ii.descriptionurl,
    mime: ii.mime ?? '',
    width: ii.width ?? 0,
    height: ii.height ?? 0,
    bytes: ii.size ?? 0,
    originalUrl: ii.url,
    thumbUrl: ii.thumburl ?? ii.url,
    thumbWidth: Math.min(ii.thumbwidth ?? ii.width ?? 0, ii.width ?? 0),
    licenseShort: stripHtml(val('LicenseShortName')),
    licenseCode: stripHtml(val('License')),
    licenseUrl: stripHtml(val('LicenseUrl')),
    author,
    uploader: ii.user ?? '',
    description: stripHtml(val('ImageDescription')),
    date: cleanDate(val('DateTimeOriginal')) || String(ii.timestamp ?? '').slice(0, 10),
    categories: (page.categories ?? []).map((c: any) => String(c.title).replace(/^Category:/, '')),
    ...(lat !== undefined && lon !== undefined ? { lat: Number(lat.toFixed(5)), lon: Number(lon.toFixed(5)) } : {}),
    assessments: stripHtml(val('Assessments')),
    restrictions: stripHtml(val('Restrictions')),
    fetchedAt,
  };
}

/** Follow `continue` and merge the pages of a query (categories arrive in several batches). */
async function queryPages(
  base: string,
  params: Params,
  opts: ApiOptions,
  /** Continuation keys of a generator: followed only while properties of the same batch are pending. */
  generatorKeys: string[] = [],
): Promise<{ pages: any[]; raw: any[]; more: boolean }> {
  const pages = new Map<string, any>();
  const raw: any[] = [];
  let cont: Params = {};
  let more = false;
  for (let i = 0; i < 12; i++) {
    const body = await apiGet<any>(base, { ...params, ...cont }, opts);
    raw.push(body);
    for (const p of body?.query?.pages ?? []) {
      const have = pages.get(p.title);
      if (!have) {
        pages.set(p.title, p);
        continue;
      }
      for (const k of Object.keys(p)) {
        if (Array.isArray(p[k]) && Array.isArray(have[k]) && k !== 'imageinfo') have[k] = [...have[k], ...p[k]];
        else if (have[k] === undefined) have[k] = p[k];
      }
    }
    if (!body?.continue) break;
    // "gcmcontinue" alone means the next batch of the generator: that is the caller's decision.
    const pending = Object.keys(body.continue).filter((k) => k !== 'continue' && !generatorKeys.includes(k));
    if (generatorKeys.length && !pending.length) {
      more = true;
      break;
    }
    cont = body.continue;
  }
  return { pages: [...pages.values()], raw, more };
}

/** Run a generator query and return its files with full metadata, in the generator's order. */
async function generatorFiles(params: Params, generatorKeys: string[], opts: ApiOptions): Promise<{ files: CommonsFile[]; more: boolean }> {
  const { pages, more } = await queryPages(COMMONS_API, { ...FILE_PROPS, ...params }, opts, generatorKeys);
  pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const files: CommonsFile[] = [];
  for (const p of pages) {
    const f = toCommonsFile(p);
    if (f) {
      files.push(f);
      writeMeta(f);
    }
  }
  return { files, more };
}

/** Full-text search returning files with metadata in ONE request (best match first). */
export async function searchFiles(query: string, limit = 20, opts: ApiOptions = {}): Promise<CommonsFile[]> {
  const { files } = await generatorFiles(
    { generator: 'search', gsrsearch: query, gsrnamespace: 6, gsrlimit: Math.min(limit, 50) },
    ['gsroffset'],
    opts,
  );
  return files;
}

/** The first `limit` files of a category with metadata in ONE request (no sub-categories). */
export async function categoryFiles(category: string, limit = 20, opts: ApiOptions = {}): Promise<{ files: CommonsFile[]; more: boolean }> {
  return generatorFiles(
    { generator: 'categorymembers', gcmtitle: `Category:${bare(category)}`, gcmtype: 'file', gcmlimit: Math.min(limit, 50) },
    ['gcmcontinue'],
    opts,
  );
}

const FILE_PROPS: Params = {
  action: 'query',
  prop: 'imageinfo|coordinates|categories',
  iiprop: 'url|size|mime|extmetadata|user|timestamp',
  iiurlwidth: DOWNLOAD_THUMB_WIDTH,
  iiextmetadatamultilang: 1,
  cllimit: 'max',
  clshow: '!hidden',
  coprimary: 'all',
  colimit: 'max',
  redirects: 1,
};

/**
 * Metadata for the given file titles. Asks the API only for titles that are not cached yet,
 * forty at a time. Titles Commons does not know are simply absent from the result.
 */
export async function fetchFiles(titles: string[], opts: ApiOptions = {}): Promise<Map<string, CommonsFile>> {
  const wanted = [...new Set(titles.map(normaliseTitle))];
  const out = new Map<string, CommonsFile>();
  const missing: string[] = [];
  for (const t of wanted) {
    const cached = opts.refresh ? undefined : readMeta(t);
    if (cached) out.set(t, cached);
    else missing.push(t);
  }
  for (let i = 0; i < missing.length; i += 40) {
    const batch = missing.slice(i, i + 40);
    const { pages, raw } = await queryPages(COMMONS_API, { ...FILE_PROPS, titles: batch.join('|') }, opts);
    // Map what we asked for onto what Commons calls it (normalisation and redirects).
    const alias = new Map<string, string>();
    for (const body of raw) {
      for (const n of body?.query?.normalized ?? []) alias.set(n.from, n.to);
      for (const r of body?.query?.redirects ?? []) alias.set(r.from, r.to);
    }
    const byTitle = new Map<string, CommonsFile>();
    for (const p of pages) {
      const f = toCommonsFile(p);
      if (f) {
        byTitle.set(f.title, f);
        writeMeta(f);
      }
    }
    for (const asked of batch) {
      let t = asked;
      for (let hop = 0; hop < 3 && alias.has(t); hop++) t = alias.get(t)!;
      const f = byTitle.get(t);
      if (f) out.set(asked, f);
    }
  }
  return out;
}

export interface CategoryListing {
  category: string;
  files: string[];
  subcats: string[];
  /** True when the category has more members than one request returns. */
  truncated: boolean;
}

const bare = (cat: string) => cat.replace(/^Category:/i, '').replace(/_/g, ' ').trim();

/** Files and sub-categories directly inside one category (one request, at most 500 members). */
export async function listCategory(category: string, opts: ApiOptions = {}): Promise<CategoryListing> {
  const name = bare(category);
  const body = await apiGet<any>(
    COMMONS_API,
    { action: 'query', list: 'categorymembers', cmtitle: `Category:${name}`, cmtype: 'file|subcat', cmlimit: 500, cmprop: 'title|type' },
    opts,
  );
  const members: any[] = body?.query?.categorymembers ?? [];
  return {
    category: name,
    files: members.filter((m) => m.type === 'file').map((m) => m.title),
    subcats: members.filter((m) => m.type === 'subcat').map((m) => bare(m.title)),
    truncated: Boolean(body?.continue),
  };
}

/** Breadth-first walk of a category tree. Each category visited costs one request. */
export async function walkCategory(
  root: string,
  depth: number,
  maxCategories: number,
  opts: ApiOptions = {},
): Promise<{ files: { title: string; via: string }[]; visited: CategoryListing[] }> {
  const seen = new Set<string>();
  const files = new Map<string, string>();
  const visited: CategoryListing[] = [];
  let level = [bare(root)];
  for (let d = 0; d <= depth && level.length && visited.length < maxCategories; d++) {
    const next: string[] = [];
    for (const cat of level) {
      if (seen.has(cat) || visited.length >= maxCategories) continue;
      seen.add(cat);
      const listing = await listCategory(cat, opts);
      visited.push(listing);
      for (const f of listing.files) if (!files.has(f)) files.set(f, cat);
      next.push(...listing.subcats);
    }
    level = next;
  }
  return { files: [...files].map(([title, via]) => ({ title, via })), visited };
}

/** Category names starting with `prefix` (case-sensitive, as Commons stores them), with sizes. */
export async function categoriesByPrefix(prefix: string, limit = 40, opts: ApiOptions = {}): Promise<{ name: string; files: number; subcats: number }[]> {
  const body = await apiGet<any>(
    COMMONS_API,
    { action: 'query', list: 'allcategories', acprefix: bare(prefix), aclimit: Math.min(limit, 500), acprop: 'size' },
    opts,
  );
  return (body?.query?.allcategories ?? []).map((c: any) => ({ name: c.category, files: c.files ?? 0, subcats: c.subcats ?? 0 }));
}

/** The visible parent categories of each given category (one request per 40 categories). */
export async function parentCategories(categories: string[], opts: ApiOptions = {}): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const names = [...new Set(categories.map(bare))];
  for (let i = 0; i < names.length; i += 40) {
    const batch = names.slice(i, i + 40);
    const { pages } = await queryPages(
      COMMONS_API,
      { action: 'query', prop: 'categories', titles: batch.map((c) => `Category:${c}`).join('|'), cllimit: 'max', clshow: '!hidden' },
      opts,
    );
    for (const p of pages) out.set(bare(p.title), (p.categories ?? []).map((c: any) => bare(c.title)));
  }
  return out;
}

/**
 * Wikipedias name the file namespace in their own language ("Fichier:", "Ficheiro:", "Datei:").
 * A title from a wiki's `images` list is always a file, so everything before the first colon is
 * the namespace: replace it with the "File:" Commons uses.
 */
export const fileTitle = (localTitle: string): string => normaliseTitle(localTitle.slice(localTitle.indexOf(':') + 1));

const NOT_PHOTOS = /\.(svg|pdf|djvu|ogg|oga|ogv|webm|mp3|wav|flac|mid|gif|stl)$/i;

export interface ArticleImages {
  article: string;
  /** Raster files the article uses (icons, logos and maps in SVG are dropped). */
  files: string[];
  /** The article's lead image, if it has a free one. */
  lead?: string;
  wikidataId?: string;
  /** The Commons category Wikidata links to the subject. */
  commonsCategory?: string;
}

/**
 * The images a Wikipedia article uses, plus the Commons category of its subject (via Wikidata).
 * `wiki` is the language edition ("en", "fr", "pt"…). Costs two or three requests.
 */
export async function articleImages(wiki: string, article: string, opts: ApiOptions = {}): Promise<ArticleImages> {
  const { pages } = await queryPages(
    wikipediaApi(wiki),
    { action: 'query', titles: article.replace(/_/g, ' '), prop: 'images|pageprops', imlimit: 'max', redirects: 1 },
    opts,
  );
  const page = pages[0];
  const result: ArticleImages = { article: page?.title ?? article, files: [] };
  if (!page || page.missing) return result;
  result.files = (page.images ?? []).map((i: any) => fileTitle(i.title)).filter((t: string) => !NOT_PHOTOS.test(t));
  const lead = page.pageprops?.page_image_free;
  if (lead) {
    result.lead = normaliseTitle(lead);
    if (!NOT_PHOTOS.test(result.lead)) result.files = [result.lead, ...result.files.filter((f: string) => f !== result.lead)];
  }
  const qid = page.pageprops?.wikibase_item;
  if (qid) {
    result.wikidataId = qid;
    const body = await apiGet<any>(WIKIDATA_API, { action: 'wbgetentities', ids: qid, props: 'claims|sitelinks', sitefilter: 'commonswiki' }, opts);
    const entity = body?.entities?.[qid];
    const p373 = entity?.claims?.P373?.[0]?.mainsnak?.datavalue?.value;
    const link: string | undefined = entity?.sitelinks?.commonswiki?.title;
    result.commonsCategory = p373 ?? (link?.startsWith('Category:') ? bare(link) : undefined);
    for (const claim of entity?.claims?.P18 ?? []) {
      const name = claim?.mainsnak?.datavalue?.value;
      if (typeof name === 'string') {
        const t = normaliseTitle(name);
        if (!NOT_PHOTOS.test(t) && !result.files.includes(t)) result.files.unshift(t);
      }
    }
  }
  return result;
}

export interface LeadImage {
  wiki: string;
  /** The title as asked for. */
  article: string;
  /** The article's lead image on Commons ("File:…"), when it has a free one. */
  lead?: string;
  missing?: boolean;
}

/**
 * The lead image of many Wikipedia articles at once: one request per 50 articles per language
 * edition. The lead image is usually the picture editors judged most representative.
 */
export async function leadImages(articles: [wiki: string, article: string][], opts: ApiOptions = {}): Promise<LeadImage[]> {
  const out: LeadImage[] = [];
  const wikis = [...new Set(articles.map(([w]) => w))];
  for (const wiki of wikis) {
    const titles = [...new Set(articles.filter(([w]) => w === wiki).map(([, t]) => t.replace(/_/g, ' ').trim()))];
    for (let i = 0; i < titles.length; i += 50) {
      const batch = titles.slice(i, i + 50);
      const { pages, raw } = await queryPages(
        wikipediaApi(wiki),
        { action: 'query', titles: batch.join('|'), prop: 'pageprops', ppprop: 'page_image_free', redirects: 1 },
        opts,
      );
      const alias = new Map<string, string>();
      for (const body of raw) {
        for (const n of body?.query?.normalized ?? []) alias.set(n.from, n.to);
        for (const r of body?.query?.redirects ?? []) alias.set(r.from, r.to);
      }
      const byTitle = new Map(pages.map((p) => [p.title as string, p]));
      for (const asked of batch) {
        let t = asked;
        for (let hop = 0; hop < 3 && alias.has(t); hop++) t = alias.get(t)!;
        const page = byTitle.get(t);
        const name = page?.pageprops?.page_image_free;
        const lead = name ? normaliseTitle(name) : undefined;
        out.push({ wiki, article: asked, ...(lead && !NOT_PHOTOS.test(lead) ? { lead } : {}), ...(!page || page.missing ? { missing: true } : {}) });
      }
    }
  }
  return out;
}

/**
 * Every photograph used in each of many Wikipedia articles: one request per 50 articles per
 * language edition (plus continuations when the articles are rich in pictures). A dish's or a
 * custom's article usually shows it photographed in several places; pair this with a location
 * check to keep only the pictures taken in the right country.
 */
export async function imagesOfArticles(articles: [wiki: string, article: string][], opts: ApiOptions = {}): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  for (const wiki of [...new Set(articles.map(([w]) => w))]) {
    const titles = [...new Set(articles.filter(([w]) => w === wiki).map(([, t]) => t.replace(/_/g, ' ').trim()))];
    for (let i = 0; i < titles.length; i += 50) {
      const batch = titles.slice(i, i + 50);
      const { pages, raw } = await queryPages(wikipediaApi(wiki), { action: 'query', titles: batch.join('|'), prop: 'images', imlimit: 'max', redirects: 1 }, opts);
      const alias = new Map<string, string>();
      for (const body of raw) {
        for (const n of body?.query?.normalized ?? []) alias.set(n.from, n.to);
        for (const r of body?.query?.redirects ?? []) alias.set(r.from, r.to);
      }
      const byTitle = new Map(pages.map((p) => [p.title as string, p]));
      for (const asked of batch) {
        let t = asked;
        for (let hop = 0; hop < 3 && alias.has(t); hop++) t = alias.get(t)!;
        const files = (byTitle.get(t)?.images ?? []).map((im: any) => fileTitle(im.title)).filter((f: string) => !NOT_PHOTOS.test(f));
        out.set(`${wiki}:${asked}`, files);
      }
    }
  }
  return out;
}

/** Wikipedia articles cited in a list of source URLs: [["fr", "Marché Jean-Talon"], …]. */
export function wikipediaArticles(urls: string[]): [wiki: string, article: string][] {
  const out: [string, string][] = [];
  for (const u of urls) {
    const m = /^https?:\/\/([a-z-]+)\.(?:m\.)?wikipedia\.org\/wiki\/([^#?]+)/.exec(u);
    if (!m) continue;
    try {
      out.push([m[1]!, decodeURIComponent(m[2]!).replace(/_/g, ' ')]);
    } catch {
      /* malformed URL: skip */
    }
  }
  return out;
}
