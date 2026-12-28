/**
 * Publishes the clips that passed verification: copies them to public/audio/<lang>/ and writes
 * manifest.json (validated against the contract). Files from an earlier build that no longer
 * pass are removed, so the folder never holds a clip the manifest does not list.
 *
 *   pnpm exec tsx scripts/audio/build.ts [lang ...]
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LANG_CODES, type LangCode } from '../../src/contracts/languages';
import { AUDIO_CONFIG, CACHE_DIR, OUT_DIR } from './lib/config';
import { CONTENT_COMMIT, loadAuthored } from './lib/content';
import { buildManifest, type ShippedFile } from './lib/manifest';
import { CATEGORIES, clipFile, planLanguage } from './lib/plan';
import { decideShipping, finalDir, loadState, report } from './verify';

const CLIP_FILE = /^[0-9a-z]+-\d+\.mp3$/;

export interface BuildResult {
  lang: LangCode;
  files: number;
  clips: number;
  bytes: number;
  pairsKept: number;
  pairsPlanned: number;
}

export function buildLanguage(lang: LangCode, options: { outDir?: string; cacheDir?: string; generatedAt?: string } = {}): BuildResult {
  const outDir = join(options.outDir ?? OUT_DIR, lang);
  const cacheDir = options.cacheDir ?? CACHE_DIR;
  const config = AUDIO_CONFIG[lang];
  const plan = planLanguage(lang, loadAuthored(lang), config.voices);
  const state = loadState(lang, cacheDir);
  const shipping = decideShipping(plan, state);
  mkdirSync(outDir, { recursive: true });

  const shipped: ShippedFile[] = [];
  for (const clip of plan.clips)
    for (const voice of clip.voices) {
      const file = clipFile(clip.key, voice);
      const source = join(finalDir(lang, cacheDir), file);
      if (!shipping.files.get(file) || !existsSync(source)) continue;
      copyFileSync(source, join(outDir, file));
      shipped.push({ key: clip.key, voice, file, bytes: statSync(source).size, characters: clip.send.length });
    }
  const keep = new Set(shipped.map((file) => file.file));
  for (const name of readdirSync(outDir)) if (CLIP_FILE.test(name) && !keep.has(name)) unlinkSync(join(outDir, name));

  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const manifest = buildManifest({
    lang,
    version: `${generatedAt.slice(0, 10)}-${CONTENT_COMMIT.slice(0, 7)}`,
    generatedAt,
    model: config.model,
    voices: config.voices,
    files: shipped,
  });
  writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(manifest)}\n`);

  const rows = report(plan, state, shipping);
  writeFileSync(
    join(cacheDir, 'verify', `${lang}.report.json`),
    JSON.stringify(
      {
        lang,
        categories: rows,
        pairs: {
          planned: plan.pairs.length,
          kept: shipping.pairs.kept.length,
          dropped: shipping.pairs.dropped.map((pair) => ({ contrast: pair.contrast, a: pair.aText, b: pair.bText })),
        },
      },
      null,
      1,
    ),
  );
  for (const category of CATEGORIES) {
    const r = rows[category];
    if (r) console.log(`${lang}  ${category.padEnd(10)} planned ${String(r.planned).padStart(4)}  recorded ${String(r.recorded).padStart(4)}  verified ${String(r.verified).padStart(4)}  shipped ${String(r.shipped).padStart(4)}`);
  }
  const bytes = manifest.stats?.bytes ?? 0;
  console.log(`${lang}  ${shipped.length} files for ${Object.keys(manifest.clips).length} clips, ${(bytes / 1024 / 1024).toFixed(2)} MB; pairs kept ${shipping.pairs.kept.length}/${plan.pairs.length}`);
  return { lang, files: shipped.length, clips: Object.keys(manifest.clips).length, bytes, pairsKept: shipping.pairs.kept.length, pairsPlanned: plan.pairs.length };
}

function main(): void {
  const langs = process.argv.slice(2).filter((a) => (LANG_CODES as readonly string[]).includes(a)) as LangCode[];
  const results = (langs.length ? langs : LANG_CODES).map((lang) => buildLanguage(lang));
  const bytes = results.reduce((n, r) => n + r.bytes, 0);
  console.log(`all  ${results.reduce((n, r) => n + r.files, 0)} files, ${(bytes / 1024 / 1024).toFixed(2)} MB`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
