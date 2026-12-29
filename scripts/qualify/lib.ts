/**
 * Node-side plumbing for the qualification runner: content from disk (frozen snapshot or live
 * files), a metering fetch, a text-to-image renderer, and OpenRouter account helpers.
 * Nothing here ever prints or stores a credential.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { createContentRepo } from '../../src/content';
import type { ContentRepo } from '../../src/contracts/content';
import { LANG_CODES, LANGUAGES } from '../../src/contracts/languages';
import type { LangCode } from '../../src/contracts/languages';
import type { ItemResult } from '../../src/qualify/types';

export const ROOT = resolve(import.meta.dirname, '../..');
export const SNAPSHOT_DIR = join(ROOT, '.cache/qualify/snapshot');
/**
 * The content the conversation test is played on, frozen on its own. The paper stays on the
 * content every model on the table sat; the learner scripts are labelled against newer tasks.
 */
export const CONVERSATION_SNAPSHOT_DIR = join(ROOT, '.cache/qualify/conversation-snapshot');
export const RESULTS_DIR = join(ROOT, 'docs/models/results');
/** Earlier ladders, one folder per exam version; never mixed into the table. */
export const ARCHIVE_DIR = join(RESULTS_DIR, 'archive');
export const PARTIAL_DIR = join(ROOT, '.cache/qualify/partial');
export const README_PATH = join(ROOT, 'docs/models/README.md');
export const JUDGED_PATH = join(ROOT, 'docs/models/judged.json');
/** What the frozen content was (date, commit, sizes): kept with the results, since the snapshot itself is a cache. */
export const SNAPSHOT_INFO_PATH = join(ROOT, 'docs/models/snapshot.json');
/** What the last change of scoring did to the stored results. */
export const RESCORE_PATH = join(ROOT, 'docs/models/rescore.json');

/* ───────────────────────────── content ───────────────────────────── */

/**
 * Copy the content the exam reads (grammar packs, lexicons, dictionary shards) into a private
 * snapshot, so that every model in a ladder sits the same paper even while the content teams
 * keep editing the live files.
 */
export function freezeContent(dir = SNAPSHOT_DIR): void {
  rmSync(dir, { recursive: true, force: true });
  for (const lang of LANG_CODES) {
    const out = join(dir, 'packs', lang);
    mkdirSync(join(out, 'authored'), { recursive: true });
    for (const name of ['lexicon.json', 'manifest.json']) {
      const from = join(ROOT, 'public/packs', lang, name);
      if (existsSync(from)) cpSync(from, join(out, name));
    }
    const dict = join(ROOT, 'public/packs', lang, 'dict');
    if (existsSync(dict)) cpSync(dict, join(out, 'dict'), { recursive: true });
    // The phrases too: a conversation whose first line the model cannot pitch opens on the pack's own greeting.
    for (const name of ['grammar.json', 'tasks.json', 'chunks.json']) {
      const authored = join(ROOT, 'content', lang, name);
      if (existsSync(authored)) cpSync(authored, join(out, 'authored', name));
    }
  }
  writeFileSync(join(dir, 'meta.json'), JSON.stringify({ frozenAt: new Date().toISOString(), commit: gitHead() }));
}

/** The repository commit the working tree is on (read-only), or null outside git. */
function gitHead(): string | null {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim() || null;
  } catch {
    return null;
  }
}

/** Commit the content was at when it was frozen (or is at now, when reading live files). */
export function contentCommit(useSnapshot = hasSnapshot(), dir = SNAPSHOT_DIR): string | null {
  if (!useSnapshot) return gitHead();
  try {
    return (JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')) as { commit?: string | null }).commit ?? null;
  } catch {
    return null;
  }
}

/**
 * Rebuild the snapshot from git when the cache directory is gone. The frozen grammar packs and
 * lexicons are exactly the files of the commit every result records, so `git show` (read-only)
 * brings back the paper the models sat. Returns false when the commit or a file is not there.
 */
export function restoreSnapshot(commit: string): boolean {
  if (!/^[0-9a-f]{7,40}$/.test(commit)) return false;
  const show = (path: string): Buffer | null => {
    try {
      return execFileSync('git', ['show', `${commit}:${path}`], { cwd: ROOT, maxBuffer: 256 * 1024 * 1024 });
    } catch {
      return null;
    }
  };
  const staged: Array<[string, Buffer]> = [];
  for (const lang of LANG_CODES) {
    const grammar = show(`content/${lang}/grammar.json`);
    const lexicon = show(`public/packs/${lang}/lexicon.json`);
    if (!grammar || !lexicon) return false;
    staged.push([join(SNAPSHOT_DIR, 'packs', lang, 'authored/grammar.json'), grammar], [join(SNAPSHOT_DIR, 'packs', lang, 'lexicon.json'), lexicon]);
    const tasks = show(`content/${lang}/tasks.json`);
    if (tasks) staged.push([join(SNAPSHOT_DIR, 'packs', lang, 'authored/tasks.json'), tasks]);
    const manifest = show(`public/packs/${lang}/manifest.json`);
    if (manifest) staged.push([join(SNAPSHOT_DIR, 'packs', lang, 'manifest.json'), manifest]);
  }
  rmSync(SNAPSHOT_DIR, { recursive: true, force: true });
  for (const [path, bytes] of staged) {
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, bytes);
  }
  writeFileSync(join(SNAPSHOT_DIR, 'meta.json'), JSON.stringify({ frozenAt: null, commit, restoredAt: new Date().toISOString() }));
  return true;
}

export interface ContentSizes {
  fingerprint: string;
  points: number;
  /** Grammar points per CEFR level. */
  levels: Record<string, number>;
  drills: number;
  errorPairs: number;
  examples: number;
  /** Communicative tasks, and how many of them are B1–B2. */
  tasks?: number;
  tasksIntermediate?: number;
}

export interface SnapshotInfo {
  /** When the content was frozen (ISO), if known. */
  frozenAt: string | null;
  commit: string | null;
  languages: Partial<Record<LangCode, ContentSizes>>;
}

/** Sizes of the answer key (grammar points, drills, error pairs, examples): the snapshot's, or the live files'. */
export function describeContent(useSnapshot: boolean): SnapshotInfo {
  const languages: Partial<Record<LangCode, ContentSizes>> = {};
  for (const lang of LANG_CODES) {
    const path = resolvePackPath(`/packs/${lang}/authored/grammar.json`, useSnapshot);
    if (!path) continue;
    try {
      const points = JSON.parse(readFileSync(path, 'utf8')) as Array<{ cefr?: string; drills?: unknown[]; commonErrors?: unknown[]; examples?: unknown[] }>;
      const levels: Record<string, number> = {};
      for (const point of points) levels[point.cefr ?? '?'] = (levels[point.cefr ?? '?'] ?? 0) + 1;
      const count = (key: 'drills' | 'commonErrors' | 'examples') => points.reduce((n, p) => n + (Array.isArray(p[key]) ? (p[key] as unknown[]).length : 0), 0);
      languages[lang] = { fingerprint: contentFingerprint(lang, useSnapshot), points: points.length, levels, drills: count('drills'), errorPairs: count('commonErrors'), examples: count('examples') };
      const tasksPath = resolvePackPath(`/packs/${lang}/authored/tasks.json`, useSnapshot);
      if (tasksPath) {
        const tasks = JSON.parse(readFileSync(tasksPath, 'utf8')) as Array<{ cefr?: string }>;
        Object.assign(languages[lang] as ContentSizes, { tasks: tasks.length, tasksIntermediate: tasks.filter((t) => t.cefr === 'B1' || t.cefr === 'B2').length });
      }
    } catch {
      /* a file mid-edit: leave the language out */
    }
  }
  let frozenAt: string | null = null;
  if (useSnapshot) {
    try {
      frozenAt = (JSON.parse(readFileSync(join(SNAPSHOT_DIR, 'meta.json'), 'utf8')) as { frozenAt?: string | null }).frozenAt ?? null;
    } catch {
      frozenAt = null;
    }
  }
  return { frozenAt, commit: contentCommit(useSnapshot), languages };
}

/**
 * A conversation that never began. The tutor always has the pack's greeting to fall back on, so
 * this says the content was incomplete, not that the model did badly: it is sat again.
 */
export function neverOpened(item: ItemResult): boolean {
  const record = (item.detail as { record?: { error?: string } } | undefined)?.record;
  return item.section === 'conversation' && !!record?.error?.startsWith('opening: unverifiable');
}

export function hasSnapshot(dir = SNAPSHOT_DIR): boolean {
  return existsSync(join(dir, 'packs'));
}

/** Where a pack URL lives on disk: the snapshot if there is one, else the live files. */
function resolvePackPath(urlPath: string, useSnapshot: boolean, dir = SNAPSHOT_DIR): string | null {
  const match = /^\/packs\/([a-z]{2})\/(.+)$/.exec(urlPath);
  if (!match) return null;
  const [, lang, rest] = match as unknown as [string, string, string];
  if (useSnapshot) {
    const frozen = join(dir, 'packs', lang, rest);
    return existsSync(frozen) ? frozen : null;
  }
  const authored = /^authored\/([a-z]+)\.json$/.exec(rest);
  if (authored) {
    const source = join(ROOT, 'content', lang, `${authored[1]}.json`);
    if (existsSync(source)) return source;
  }
  const built = join(ROOT, 'public/packs', lang, rest);
  return existsSync(built) ? built : null;
}

export function createDiskContentRepo(useSnapshot = hasSnapshot(), dir = SNAPSHOT_DIR): ContentRepo {
  const fetchFromDisk = (async (input: RequestInfo | URL) => {
    const path = resolvePackPath(String(input), useSnapshot, dir);
    if (!path) return new Response('not found', { status: 404 });
    return new Response(readFileSync(path), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return createContentRepo({ fetch: fetchFromDisk, maxShards: 200 });
}

/** Short fingerprint of the content a language's exam is built from. */
export function contentFingerprint(lang: LangCode, useSnapshot = hasSnapshot(), dir = SNAPSHOT_DIR): string {
  const hash = createHash('sha256');
  // The grammar pack and the lexicon; and, since the exam plays the pack's own tasks, the tasks.
  // (A snapshot frozen before that has no tasks file, and its fingerprint is what it always was.)
  for (const rest of ['authored/grammar.json', 'lexicon.json', 'authored/tasks.json']) {
    const path = resolvePackPath(`/packs/${lang}/${rest}`, useSnapshot, dir);
    if (path && (rest !== 'authored/tasks.json' || !useSnapshot || snapshotHasTasks(dir))) hash.update(readFileSync(path));
  }
  return hash.digest('hex').slice(0, 12);
}

/** Does the frozen snapshot include the tasks (snapshots from the first ladder did not)? */
function snapshotHasTasks(dir: string): boolean {
  return LANG_CODES.some((lang) => existsSync(join(dir, 'packs', lang, 'authored/tasks.json')));
}

export function snapshotDate(): string | null {
  return hasSnapshot() ? statSync(join(SNAPSHOT_DIR, 'packs')).mtime.toISOString() : null;
}

/* ───────────────────────────── metering fetch ───────────────────────────── */

export interface Meter {
  requests(): number;
  usage(): { requests: number; promptTokens: number; completionTokens: number; reasoningTokens: number; costUsd: number; costReported: boolean };
  fetch: typeof fetch;
}

/**
 * Wraps fetch to count model requests and add up the token usage providers report. The exam
 * uses the request count to tell a first-try structured reply from a repaired one.
 */
export interface MeterOptions {
  /** The network underneath (default: the real `fetch`); tests pass a fake endpoint. */
  fetch?: typeof fetch;
  rewriteBody?: (body: Record<string, unknown>) => Record<string, unknown>;
  /** Start at most this many model requests per minute (providers cap new accounts on some models). */
  requestsPerMinute?: number;
}

export function createMeter(options: MeterOptions = {}): Meter {
  const send = options.fetch ?? fetch;
  // Pacing: each request waits for its turn, so starts are at least 60/rpm seconds apart.
  const spacing = options.requestsPerMinute ? 60_000 / options.requestsPerMinute : 0;
  let nextStart = 0;
  const turn = async () => {
    if (!spacing) return;
    const now = Date.now();
    const at = Math.max(now, nextStart);
    nextStart = at + spacing;
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
  };
  const totals = { requests: 0, promptTokens: 0, completionTokens: 0, reasoningTokens: 0, costUsd: 0, costReported: false };
  const add = (usage: unknown) => {
    if (!usage || typeof usage !== 'object') return;
    const u = usage as Record<string, unknown>;
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
    totals.promptTokens += num(u.prompt_tokens ?? u.input_tokens);
    totals.completionTokens += num(u.completion_tokens ?? u.output_tokens);
    const details = u.completion_tokens_details as Record<string, unknown> | undefined;
    totals.reasoningTokens += num(details?.reasoning_tokens);
    // OpenRouter reports what each request cost; other endpoints do not.
    if (typeof u.cost === 'number' && Number.isFinite(u.cost)) {
      totals.costUsd += u.cost;
      totals.costReported = true;
    }
  };
  const metered = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const isModelCall = /\/chat\/completions|\/v1\/messages/.test(url) && (init?.method ?? 'GET').toUpperCase() === 'POST';
    let nextInit = init;
    if (isModelCall && options.rewriteBody && typeof init?.body === 'string') {
      try {
        nextInit = { ...init, body: JSON.stringify(options.rewriteBody(JSON.parse(init.body) as Record<string, unknown>)) };
      } catch {
        /* leave the body alone */
      }
    }
    if (!isModelCall) return send(input, nextInit);
    // A rate limit on OUR account says nothing about the model: wait and try again here, so
    // the exam never sees it (the harness's own retries are too short for a per-minute cap).
    let response: Response;
    for (let attempt = 0; ; attempt++) {
      await turn();
      response = await send(input, nextInit);
      if (response.status !== 429 || attempt >= 5 || nextInit?.signal?.aborted) break;
      await response.arrayBuffer().catch(() => undefined);
      await new Promise((r) => setTimeout(r, 12_000 * (attempt + 1)));
    }
    totals.requests++;
    if (!response.ok || !response.body) return response;
    const type = response.headers.get('content-type') ?? '';
    if (/event-stream/i.test(type)) {
      const [forCaller, forMeter] = response.body.tee();
      void (async () => {
        const decoder = new TextDecoder();
        let buffer = '';
        const reader = forMeter.getReader();
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let nl = buffer.indexOf('\n');
            while (nl >= 0) {
              const line = buffer.slice(0, nl).trim();
              buffer = buffer.slice(nl + 1);
              nl = buffer.indexOf('\n');
              if (line.startsWith('data:') && line.includes('"usage"')) {
                try {
                  add((JSON.parse(line.slice(5)) as { usage?: unknown }).usage);
                } catch {
                  /* partial or non-JSON line */
                }
              }
            }
          }
        } catch {
          /* the caller cancelled the stream */
        }
      })();
      return new Response(forCaller, { status: response.status, statusText: response.statusText, headers: response.headers });
    }
    response
      .clone()
      .json()
      .then((json) => add((json as { usage?: unknown })?.usage))
      .catch(() => undefined);
    return response;
  }) as typeof fetch;
  return { requests: () => totals.requests, usage: () => ({ ...totals }), fetch: metered };
}

/* ───────────────────────────── text → image ───────────────────────────── */

const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Draw one line of text on a white card (system fonts cover all five scripts) as a PNG data URL. */
export async function renderTextPng(text: string, lang: LangCode): Promise<string> {
  const width = 720;
  const height = 180;
  const chars = Array.from(text).length;
  const size = Math.max(20, Math.min(44, Math.floor((width - 60) / Math.max(1, chars * (lang === 'zh' ? 1.05 : 0.58)))));
  const dir = LANGUAGES[lang].dir;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<rect width="100%" height="100%" fill="#ffffff"/>` +
    `<text x="${width / 2}" y="${height / 2}" font-family="FreeSerif, FreeSans, DejaVu Sans, WenQuanYi Zen Hei, sans-serif" font-size="${size}" fill="#111111" text-anchor="middle" dominant-baseline="middle" direction="${dir}" xml:lang="${lang}">${escapeXml(text)}</text>` +
    `</svg>`;
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  return `data:image/png;base64,${png.toString('base64')}`;
}

/* ───────────────────────────── OpenRouter account ───────────────────────────── */

export function isOpenRouter(baseUrl: string): boolean {
  return /(^|\.)openrouter\.ai\//.test(baseUrl.replace(/^https?:\/\//, ''));
}

/** Total spend recorded against the key, in US dollars. The key itself is injected by the proxy. */
export async function openRouterUsage(baseUrl: string, key: string | undefined): Promise<number | null> {
  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, '')}/key`, { headers: key ? { authorization: `Bearer ${key}` } : {} });
    if (!response.ok) return null;
    const json = (await response.json()) as { data?: { usage?: number } };
    return typeof json.data?.usage === 'number' ? json.data.usage : null;
  } catch {
    return null;
  }
}

/**
 * What the ACCOUNT has left, in US dollars. `/key` reports the key's own limit, which can be far
 * above what the account holds (a US$50 key limit on an account with US$10): budget against this.
 */
export async function openRouterCredit(baseUrl: string, key: string | undefined, send: typeof fetch = fetch): Promise<{ total: number; used: number; left: number } | null> {
  try {
    const response = await send(`${baseUrl.replace(/\/$/, '')}/credits`, { headers: key ? { authorization: `Bearer ${key}` } : {} });
    if (!response.ok) return null;
    const json = (await response.json()) as { data?: { total_credits?: number; total_usage?: number } };
    const total = json.data?.total_credits;
    const used = json.data?.total_usage;
    return typeof total === 'number' && typeof used === 'number' ? { total, used, left: total - used } : null;
  } catch {
    return null;
  }
}

export interface ListedPrice {
  /** US$ per million tokens. */
  prompt: number;
  completion: number;
  contextTokens?: number;
  name?: string;
}

export async function openRouterPrice(baseUrl: string, model: string): Promise<ListedPrice | null> {
  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, '')}/models`);
    if (!response.ok) return null;
    const json = (await response.json()) as { data?: Array<{ id: string; name?: string; context_length?: number; pricing?: { prompt?: string; completion?: string } }> };
    const entry = json.data?.find((m) => m.id === model);
    if (!entry?.pricing) return null;
    return { prompt: Number(entry.pricing.prompt) * 1e6, completion: Number(entry.pricing.completion) * 1e6, contextTokens: entry.context_length, name: entry.name };
  } catch {
    return null;
  }
}

/** File-name-safe identifier for a model on an endpoint. */
export function slugOf(baseUrl: string, model: string): string {
  const host = isOpenRouter(baseUrl) ? 'openrouter' : /localhost|127\.0\.0\.1/.test(baseUrl) ? 'local' : baseUrl.replace(/^https?:\/\//, '').split('/')[0] ?? 'endpoint';
  return `${host}--${model}`.toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-+|-+$/g, '');
}
