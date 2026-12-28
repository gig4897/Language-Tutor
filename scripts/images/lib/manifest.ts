/**
 * Reading and writing content/<lang>/images.json (the manifest the app ships) and
 * scripts/images/plans/<lang>.json (the curator's worksheet the manifest is built from).
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { zImageAsset, type ImageAsset } from '../../../src/contracts/content';
import { LANG_CODES, type LangCode } from '../../../src/contracts/languages';
import { CONTENT_DIR, MEDIA_DIR, PLANS_DIR } from './config';
import { SLUG } from './text';

export const isLang = (s: string | undefined): s is LangCode => (LANG_CODES as readonly string[]).includes(s ?? '');

export const manifestPath = (lang: string) => join(CONTENT_DIR, lang, 'images.json');
export const planPath = (lang: string) => join(PLANS_DIR, `${lang}.json`);
export const mediaPath = (lang: string, slug: string) => join(MEDIA_DIR, lang, `${slug}.webp`);
export const mediaRel = (lang: string, slug: string) => `media/${lang}/${slug}.webp`;
export const imageId = (lang: string, slug: string) => `img:${lang}:${slug}`;
export const slugOf = (id: string) => id.split(':').slice(2).join(':');

/** Write a file only if its content changed, via a temporary file. Returns true if written. */
export function writeIfChanged(file: string, content: string): boolean {
  if (existsSync(file) && readFileSync(file, 'utf8') === content) return false;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, content);
  renameSync(`${file}.tmp`, file);
  return true;
}

export function readManifest(lang: string): ImageAsset[] {
  const file = manifestPath(lang);
  if (!existsSync(file)) return [];
  return z.array(zImageAsset).parse(JSON.parse(readFileSync(file, 'utf8')));
}

/** Keys in the order the contract lists them, so diffs stay small and readable. */
const KEY_ORDER = [
  'id', 'file', 'width', 'height', 'alt', 'caption', 'country', 'place', 'lat', 'lon', 'sourceUrl',
  'author', 'license', 'licenseUrl', 'verifiedAt', 'verifiedBy', 'depicts',
] as const;

export function serialiseManifest(images: ImageAsset[]): string {
  const sorted = [...images].sort((a, b) => a.id.localeCompare(b.id, 'en'));
  const ordered = sorted.map((img) => {
    const parsed = zImageAsset.parse(img) as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of KEY_ORDER) if (parsed[k] !== undefined) out[k] = parsed[k];
    return out;
  });
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

export const writeManifest = (lang: string, images: ImageAsset[]): boolean =>
  writeIfChanged(manifestPath(lang), serialiseManifest(images));

// ── the plan (curator's worksheet) ────────────────────────────────────────────────────────────

export const zPlanImage = z
  .object({
    /** Slug only: the image id becomes img:<lang>:<slug> and the file <slug>.webp. Never rename. */
    id: z.string().regex(SLUG, 'lower-case words joined by hyphens'),
    /** The Commons file page title, "File:…". */
    title: z.string().regex(/^File:.+/, 'must start with "File:"'),
    country: z.string().regex(/^[A-Z]{2}$/),
    place: z.string().min(2),
    /** Short, names the place: "Marché Jean-Talon, Montréal". */
    caption: z.string().min(3),
    /** What is visible, for someone who cannot see it. */
    alt: z.string().min(10),
    depicts: z.array(z.string().min(2)).min(1),
    /**
     * Place names to look for in the file's categories and description. Defaults to the parts of
     * `place` plus the country's names. Give the spellings Commons uses ("Brussels", "Bruxelles").
     */
    evidence: z.array(z.string().min(3)).optional(),
    /** The tasks and culture notes this image illustrates (same country only). */
    for: z.array(z.string().regex(/^(task|cult):[a-z]{2}:.+/)).default([]),
    /** Set to true only after opening public/media/<lang>/<slug>.webp and checking it. */
    looked: z.boolean().default(false),
    note: z.string().optional(),
  })
  .strict();
export type PlanImage = z.infer<typeof zPlanImage>;

export const zPlan = z
  .object({
    lang: z.enum(LANG_CODES),
    images: z.array(zPlanImage),
    /** Candidates that were looked at and turned down, so nobody tries them again. */
    rejected: z.array(z.object({ title: z.string(), reason: z.string(), for: z.string().optional() }).strict()).default([]),
    /** Entries that could not be illustrated honestly, and why. */
    unillustrated: z.array(z.object({ id: z.string(), reason: z.string() }).strict()).default([]),
  })
  .strict();
export type Plan = z.infer<typeof zPlan>;

export function readPlan(lang: LangCode): Plan {
  const file = planPath(lang);
  if (!existsSync(file)) return { lang, images: [], rejected: [], unillustrated: [] };
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${file} is not valid JSON: ${(e as Error).message}`);
  }
  const parsed = zPlan.safeParse(raw);
  if (!parsed.success) {
    const lines = parsed.error.issues.slice(0, 12).map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`${file} has problems:\n${lines.join('\n')}`);
  }
  if (parsed.data.lang !== lang) throw new Error(`${file} says lang "${parsed.data.lang}", expected "${lang}"`);
  return parsed.data;
}

const PLAN_KEY_ORDER = ['id', 'title', 'country', 'place', 'caption', 'alt', 'depicts', 'evidence', 'for', 'looked', 'note'] as const;

export function serialisePlan(plan: Plan): string {
  const images = plan.images.map((img) => {
    const out: Record<string, unknown> = {};
    for (const k of PLAN_KEY_ORDER) if ((img as Record<string, unknown>)[k] !== undefined) out[k] = (img as Record<string, unknown>)[k];
    return out;
  });
  // One image per block, short arrays on one line: easy to read and to edit by hand.
  const block = (o: Record<string, unknown>) =>
    `    {\n${Object.entries(o)
      .map(([k, v]) => `      ${JSON.stringify(k)}: ${JSON.stringify(v)}`)
      .join(',\n')}\n    }`;
  const list = (items: Record<string, unknown>[]) => (items.length ? `[\n${items.map(block).join(',\n')}\n  ]` : '[]');
  return `{\n  "lang": ${JSON.stringify(plan.lang)},\n  "images": ${list(images)},\n  "rejected": ${list(plan.rejected)},\n  "unillustrated": ${list(plan.unillustrated)}\n}\n`;
}

export const writePlan = (plan: Plan): boolean => writeIfChanged(planPath(plan.lang), serialisePlan(plan));
