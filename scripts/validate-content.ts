/**
 * Validates every authored content file in content/<lang>/ against the schemas in
 * src/contracts/content.ts, plus cross-file rules that keep cultural content honest:
 *   • ids carry the right language and are unique;
 *   • every imageId resolves, and the image's country matches the content's country;
 *   • countries are in scope for the language;
 *   • slang has ≥ 2 sources and a review-by date after its as-of date;
 *   • grammar prerequisites / task targetGrammar resolve.
 *
 * Usage: pnpm validate:content [lang ...]      (exit code 1 on any error)
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AUTHORED_FILES, type AuthoredFileName } from '../src/contracts/content';
import { LANG_CODES, LANGUAGES, type LangCode } from '../src/contracts/languages';

const root = join(import.meta.dirname, '..', 'content');
const wanted = process.argv.slice(2).filter((a): a is LangCode => (LANG_CODES as readonly string[]).includes(a));
const langs = wanted.length ? wanted : [...LANG_CODES];

let errors = 0;
let warnings = 0;
const err = (where: string, msg: string) => {
  errors++;
  console.error(`✗ ${where}: ${msg}`);
};
const warn = (where: string, msg: string) => {
  warnings++;
  console.warn(`! ${where}: ${msg}`);
};

for (const lang of langs) {
  const dir = join(root, lang);
  const data: Partial<Record<AuthoredFileName, any>> = {};
  for (const name of Object.keys(AUTHORED_FILES) as AuthoredFileName[]) {
    const file = join(dir, `${name}.json`);
    if (!existsSync(file)) {
      warn(`${lang}/${name}.json`, 'missing');
      continue;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(file, 'utf8'));
    } catch (e) {
      err(`${lang}/${name}.json`, `invalid JSON: ${(e as Error).message}`);
      continue;
    }
    const parsed = AUTHORED_FILES[name].safeParse(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues.slice(0, 25)) {
        err(`${lang}/${name}.json`, `${issue.path.join('.')}: ${issue.message}`);
      }
      if (parsed.error.issues.length > 25) err(`${lang}/${name}.json`, `…and ${parsed.error.issues.length - 25} more`);
      continue;
    }
    data[name] = parsed.data;
  }

  const scope = new Set(LANGUAGES[lang].cultureCountries);
  const images = new Map<string, { country: string }>((data.images ?? []).map((i: any) => [i.id, i]));
  const grammarIds = new Set<string>((data.grammar ?? []).map((g: any) => g.id));

  // id language + uniqueness
  for (const name of ['grammar', 'script', 'sounds', 'chunks', 'tasks', 'culture', 'slang', 'images'] as const) {
    const seen = new Set<string>();
    for (const item of data[name] ?? []) {
      if (item.id.split(':')[1] !== lang) err(`${lang}/${name}.json`, `${item.id} has the wrong language prefix`);
      if (seen.has(item.id)) err(`${lang}/${name}.json`, `duplicate id ${item.id}`);
      seen.add(item.id);
    }
  }

  const checkImage = (where: string, id: string, imageId: string | undefined, country: string) => {
    if (!imageId) return;
    const img = images.get(imageId);
    if (!img) return err(where, `${id} → unknown image ${imageId}`);
    if (img.country !== country) err(where, `${id} is set in ${country} but image ${imageId} is from ${img.country}`);
  };

  for (const t of data.tasks ?? []) {
    if (!scope.has(t.setting.country)) err(`${lang}/tasks.json`, `${t.id}: country ${t.setting.country} is out of scope for ${lang}`);
    checkImage(`${lang}/tasks.json`, t.id, t.imageId, t.setting.country);
    for (const g of t.targetGrammar) if (!grammarIds.has(g)) err(`${lang}/tasks.json`, `${t.id} → unknown grammar ${g}`);
    const seenVariation = new Set<string>();
    for (const v of t.variations ?? []) {
      if (seenVariation.has(v.id)) err(`${lang}/tasks.json`, `${t.id}: duplicate variation id ${v.id}`);
      seenVariation.add(v.id);
    }
  }
  for (const c of data.culture ?? []) {
    if (!scope.has(c.region.country)) err(`${lang}/culture.json`, `${c.id}: country ${c.region.country} is out of scope for ${lang}`);
    checkImage(`${lang}/culture.json`, c.id, c.imageId, c.region.country);
  }
  for (const i of data.images ?? []) {
    if (!scope.has(i.country)) err(`${lang}/images.json`, `${i.id}: country ${i.country} is out of scope for ${lang}`);
    if (!existsSync(join(root, '..', 'public', i.file))) err(`${lang}/images.json`, `${i.id}: file public/${i.file} does not exist`);
  }
  for (const s of data.slang ?? []) {
    if (s.reviewBy <= s.asOf) err(`${lang}/slang.json`, `${s.id}: reviewBy must be after asOf`);
    if (new Set(s.sources.map((u: string) => new URL(u).hostname)).size < 2)
      warn(`${lang}/slang.json`, `${s.id}: sources should be from two different sites`);
  }
  for (const g of data.grammar ?? []) {
    for (const p of g.prerequisites) if (!grammarIds.has(p)) err(`${lang}/grammar.json`, `${g.id} → unknown prerequisite ${p}`);
    for (const d of g.drills) if ((d.text.match(/____/g) ?? []).length !== 1) err(`${lang}/grammar.json`, `${g.id}: drill must contain exactly one ____ gap`);
  }
  const needsRom = LANGUAGES[lang].romanization !== 'none';
  if (needsRom) {
    for (const c of data.chunks ?? []) if (!c.rom) err(`${lang}/chunks.json`, `${c.id}: rom is required for ${lang}`);
    for (const g of data.grammar ?? []) for (const e of g.examples) if (!e.rom) err(`${lang}/grammar.json`, `${g.id}: example "${e.text}" needs rom`);
  }

  const counts = (Object.keys(AUTHORED_FILES) as AuthoredFileName[])
    .map((n) => `${n}:${Array.isArray(data[n]) ? data[n].length : data[n] ? '✓' : '–'}`)
    .join('  ');
  console.log(`${lang}  ${counts}`);
}

console.log(`\n${errors} error(s), ${warnings} warning(s)`);
process.exit(errors ? 1 : 0);
