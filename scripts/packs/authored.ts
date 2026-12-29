/**
 * Publishes the authored content: validates content/<lang>/<name>.json against the contract
 * schemas and copies it, minified, to public/packs/<lang>/authored/<name>.json, recording each
 * file in the language's manifest.
 *
 *   pnpm packs:authored [lang ...]
 *
 * - A file that is missing is skipped with a note (content is written by other teams).
 * - A file that fails validation is NOT published; the previous copy, if any, is removed so the
 *   app never serves content that does not match the schema. Exit code 1.
 * - The file is copied as written (not re-serialised from the parsed value), so extra keys the
 *   schemas do not know about survive; schema defaults are applied by the reader.
 * - Slang entries past their `reviewBy` date stay in the file; the content repo hides them at
 *   run time, and the count is reported here.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AUTHORED_FILES, zPackManifest, type AuthoredFileName, type PackManifest } from '../../src/contracts/content';
import { LANG_CODES, type LangCode } from '../../src/contracts/languages';
import { CONTENT_DIR, OUT_DIR } from './lib/config';
import { PACK_LICENSE } from './lib/pack';

export interface AuthoredResult {
  lang: LangCode;
  published: string[];
  missing: string[];
  invalid: Array<{ name: string; issues: string[] }>;
  expiredSlang: number;
}

export interface PublishOptions {
  contentDir?: string;
  outDir?: string;
  /** Today as YYYY-MM-DD (for the slang review report). */
  today?: string;
  generatedAt?: string;
}

/** Validate and publish one language's authored files. Pure apart from the file system. */
export function publishAuthored(lang: LangCode, opts: PublishOptions = {}): AuthoredResult {
  const contentDir = join(opts.contentDir ?? CONTENT_DIR, lang);
  const packDir = join(opts.outDir ?? OUT_DIR, lang);
  const outDir = join(packDir, 'authored');
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  const result: AuthoredResult = { lang, published: [], missing: [], invalid: [], expiredSlang: 0 };
  const authored: Record<string, string> = {};

  for (const name of Object.keys(AUTHORED_FILES) as AuthoredFileName[]) {
    const source = join(contentDir, `${name}.json`);
    const target = join(outDir, `${name}.json`);
    if (!existsSync(source)) {
      result.missing.push(name);
      if (existsSync(target)) rmSync(target);
      continue;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(source, 'utf8'));
    } catch (e) {
      result.invalid.push({ name, issues: [`invalid JSON: ${(e as Error).message}`] });
      if (existsSync(target)) rmSync(target);
      continue;
    }
    const parsed = AUTHORED_FILES[name].safeParse(raw);
    if (!parsed.success) {
      const issues = parsed.error.issues.slice(0, 10).map((i) => `${i.path.join('.')}: ${i.message}`);
      if (parsed.error.issues.length > 10) issues.push(`…and ${parsed.error.issues.length - 10} more`);
      result.invalid.push({ name, issues });
      if (existsSync(target)) rmSync(target);
      continue;
    }
    if (name === 'slang') {
      result.expiredSlang = (parsed.data as Array<{ reviewBy: string }>).filter((s) => s.reviewBy < today).length;
    }
    mkdirSync(outDir, { recursive: true });
    writeFileSync(target, JSON.stringify(raw));
    authored[name] = `authored/${name}.json`;
    result.published.push(name);
  }

  // Record what exists in the manifest. Without generated packs yet, write a manifest that
  // says so honestly (no lexicon entries) rather than none at all.
  const manifestPath = join(packDir, 'manifest.json');
  let manifest: PackManifest;
  if (existsSync(manifestPath)) {
    manifest = zPackManifest.parse(JSON.parse(readFileSync(manifestPath, 'utf8')));
  } else {
    manifest = {
      lang,
      version: 'authored-only',
      generatedAt: opts.generatedAt ?? new Date().toISOString(),
      lexicon: { file: 'lexicon.json', entries: 0 },
      dict: { shards: 1, dir: 'dict', entries: 0 },
      authored: {},
      sources: [],
    };
  }
  manifest.authored = authored;
  mkdirSync(packDir, { recursive: true });
  writeFileSync(manifestPath, JSON.stringify(zPackManifest.parse({ ...PACK_LICENSE, ...manifest })));
  return result;
}

function main(): void {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => !(LANG_CODES as readonly string[]).includes(a));
  if (unknown.length) {
    console.error(`unknown language(s): ${unknown.join(', ')} — expected any of ${LANG_CODES.join(' ')}`);
    process.exit(1);
  }
  const langs = (args.length ? args : [...LANG_CODES]) as LangCode[];
  let failed = false;
  for (const lang of langs) {
    const r = publishAuthored(lang);
    console.log(`${lang}: published ${r.published.length ? r.published.join(', ') : 'nothing'}`);
    if (r.missing.length) console.log(`    not written yet: ${r.missing.join(', ')}`);
    if (r.expiredSlang) console.log(`    ${r.expiredSlang} slang entr${r.expiredSlang === 1 ? 'y is' : 'ies are'} past review-by and will be hidden until re-verified`);
    for (const bad of r.invalid) {
      failed = true;
      console.error(`  ✗ ${lang}/${bad.name}.json was NOT published:`);
      for (const issue of bad.issues) console.error(`      ${issue}`);
    }
  }
  if (failed) process.exit(1);
}

// Run only as a script (the tests import publishAuthored).
if (process.argv[1] && /authored\.ts$/.test(process.argv[1])) main();
