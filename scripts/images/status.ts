/**
 * Where a language's image curation stands, and whether everything is consistent.
 *
 *   pnpm exec tsx scripts/images/status.ts fr            coverage, licence mix, size, problems
 *   pnpm exec tsx scripts/images/status.ts fr --todo     the entries that still have no image
 *   pnpm exec tsx scripts/images/status.ts fr --check    exit 1 if anything is inconsistent
 *
 * Reads only local files; makes no network requests.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { LANG_CODES, LANGUAGES, type LangCode } from '../../src/contracts/languages';
import { MEDIA_DIR, PUBLIC_DIR } from './lib/config';
import { readEntries } from './lib/content-edit';
import { imageId, isLang, readManifest, readPlan, slugOf } from './lib/manifest';
import { dimensions } from './lib/media';

const { values: opt, positionals } = parseArgs({
  options: { todo: { type: 'boolean', default: false }, check: { type: 'boolean', default: false } },
  allowPositionals: true,
});
const langs = positionals.filter(isLang);
if (!langs.length) {
  console.log(`Usage: pnpm exec tsx scripts/images/status.ts <lang…> [--todo] [--check]   (languages: ${LANG_CODES.join(' ')})`);
  process.exit(1);
}

const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)} %` : '–');
let problems = 0;

async function report(lang: LangCode) {
  const entries = readEntries(lang);
  const manifest = readManifest(lang);
  const plan = readPlan(lang);
  const byId = new Map(manifest.map((i) => [i.id, i]));
  const problem = (msg: string) => {
    problems++;
    console.log(`  ✗ ${msg}`);
  };

  if (opt.todo) {
    const reasons = new Map(plan.unillustrated.map((u) => [u.id, u.reason]));
    for (const e of entries.filter((x) => !x.imageId)) {
      console.log(`${e.id} | ${e.country} ${e.place} | ${e.title}${reasons.has(e.id) ? `  — ${reasons.get(e.id)}` : ''}`);
    }
    return;
  }

  const culture = entries.filter((e) => e.kind === 'culture');
  const tasks = entries.filter((e) => e.kind === 'tasks');
  const withImage = (list: typeof entries) => list.filter((e) => e.imageId).length;
  console.log(`\n${LANGUAGES[lang].name} (${lang})`);
  console.log(`  images in manifest: ${manifest.length}`);
  console.log(`  culture notes illustrated: ${withImage(culture)}/${culture.length} (${pct(withImage(culture), culture.length)})`);
  console.log(`  tasks illustrated:         ${withImage(tasks)}/${tasks.length} (${pct(withImage(tasks), tasks.length)})`);

  const tally = (values: string[]) => {
    const m = new Map<string, number>();
    for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ×${n}`).join(', ');
  };
  console.log(`  licences: ${tally(manifest.map((i) => i.license)) || '–'}`);
  console.log(`  countries: ${tally(manifest.map((i) => i.country)) || '–'}`);
  console.log(`  evidence: ${tally(manifest.flatMap((i) => i.verifiedBy)) || '–'}`);

  const dir = join(MEDIA_DIR, lang);
  const onDisk = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.webp')) : [];
  const bytes = onDisk.reduce((n, f) => n + statSync(join(dir, f)).size, 0);
  const sizes = onDisk.map((f) => statSync(join(dir, f)).size).sort((a, b) => a - b);
  console.log(
    `  public/media/${lang}: ${onDisk.length} file(s), ${(bytes / 1024 / 1024).toFixed(2)} MB` +
      (sizes.length ? ` (smallest ${Math.round(sizes[0]! / 1024)} KB, median ${Math.round(sizes[sizes.length >> 1]! / 1024)} KB, largest ${Math.round(sizes[sizes.length - 1]! / 1024)} KB)` : ''),
  );
  console.log(`  plan: ${plan.images.length} image(s), ${plan.images.filter((i) => !i.looked).length} waiting to be looked at, ${plan.rejected.length} rejected, ${plan.unillustrated.length} noted as not illustrable`);

  // ── consistency ───────────────────────────────────────────────────────────────────────────
  const scope = new Set(LANGUAGES[lang].cultureCountries);
  const used = new Map<string, string[]>();
  for (const e of entries) {
    if (!e.imageId) continue;
    used.set(e.imageId, [...(used.get(e.imageId) ?? []), e.id]);
    const img = byId.get(e.imageId);
    if (!img) problem(`${e.id} points at ${e.imageId}, which is not in the manifest`);
    else if (img.country !== e.country) problem(`${e.id} is set in ${e.country} but ${e.imageId} is from ${img.country}`);
  }
  const sources = new Map<string, string>();
  for (const img of manifest) {
    const file = join(PUBLIC_DIR, img.file);
    if (!scope.has(img.country)) problem(`${img.id}: country ${img.country} is out of scope for ${lang}`);
    if (!img.verifiedBy.includes('visual')) problem(`${img.id} has not been looked at (no "visual" in verifiedBy)`);
    if (!img.verifiedBy.some((v) => v !== 'visual')) problem(`${img.id} has no location evidence`);
    if (!used.has(img.id)) problem(`${img.id} is not used by any task or culture note`);
    if (sources.has(img.sourceUrl)) problem(`${img.id} and ${sources.get(img.sourceUrl)} are the same Commons file`);
    sources.set(img.sourceUrl, img.id);
    if (!existsSync(file)) {
      problem(`${img.id}: ${img.file} does not exist`);
      continue;
    }
    const d = await dimensions(file);
    if (d.width !== img.width || d.height !== img.height) problem(`${img.id}: manifest says ${img.width}×${img.height}, the file is ${d.width}×${d.height}`);
    if (d.width > 1000) problem(`${img.id}: ${d.width} px wide (maximum 1000)`);
  }
  const known = new Set(manifest.map((i) => `${slugOf(i.id)}.webp`));
  const waiting = new Set(plan.images.filter((i) => !i.looked).map((i) => `${i.id}.webp`));
  for (const f of onDisk) {
    if (known.has(f)) continue;
    if (waiting.has(f)) console.log(`  ? public/media/${lang}/${f} is waiting to be looked at`);
    else problem(`public/media/${lang}/${f} is not in the manifest or the plan`);
  }
  for (const spec of plan.images) {
    if (spec.looked && !byId.has(imageId(lang, spec.id))) problem(`plan image "${spec.id}" is marked looked but is not in the manifest (run add.ts ${lang})`);
  }
}

for (const lang of langs) await report(lang);
if (!opt.todo) console.log(problems ? `\n${problems} problem(s)` : '\nNo problems found.');
process.exit(opt.check && problems ? 1 : 0);
