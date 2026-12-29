/**
 * Publishes the clips that passed verification: copies them to public/audio/<lang>/ and writes
 * manifest.json (validated against the contract). Files from an earlier build that no longer
 * pass are removed, so the folder never holds a clip the manifest does not list.
 *
 * A clip whose text is gone from the content (an orphan) is removed with its manifest entry —
 * unless it belongs to a category closed to new recordings (`NO_NEW_RECORDING`): such a clip
 * could not be recorded again, so it stays published exactly as it is. A published file that
 * is still wanted and has not changed is left alone, not written again.
 *
 *   pnpm exec tsx scripts/audio/build.ts [lang ...]
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LANG_CODES, type LangCode } from '../../src/contracts/languages';
import { AUDIO_CONFIG, CACHE_DIR, OUT_DIR } from './lib/config';
import { CONTENT_COMMIT } from './lib/content';
import { currentDelta } from './lib/current';
import { buildManifest, type ShippedFile } from './lib/manifest';
import { CATEGORIES, clipFile, sendText } from './lib/plan';
import { decideShipping, finalDir, loadState, report } from './verify';

const CLIP_FILE = /^[0-9a-z]+-\d+\.mp3$/;

export interface BuildResult {
  lang: LangCode;
  files: number;
  clips: number;
  bytes: number;
  pairsKept: number;
  pairsPlanned: number;
  /** Files written because they were new or had changed. */
  written: number;
  /** Files taken out of the folder: their text is gone from the content. */
  orphansRemoved: string[];
  /** Files taken out of the folder though their text is still in the content: they no longer pass. */
  failedRemoved: string[];
  /** Orphans of a closed category, kept as published. */
  orphansKept: string[];
}

/** The entries of a published manifest that belong to `keys`, as files to keep (those still on disk). */
export function keptFromManifest(outDir: string, keys: ReadonlyMap<string, string>): ShippedFile[] {
  const file = join(outDir, 'manifest.json');
  if (!existsSync(file)) return [];
  const { clips } = JSON.parse(readFileSync(file, 'utf8')) as { clips?: Record<string, Array<string | null>> };
  const kept: ShippedFile[] = [];
  for (const [key, text] of keys)
    (clips?.[key] ?? []).forEach((name, voice) => {
      if (name && existsSync(join(outDir, name))) kept.push({ key, voice, file: name, bytes: statSync(join(outDir, name)).size, characters: sendText(text).length });
    });
  return kept;
}

function sameBytes(a: string, b: string): boolean {
  return existsSync(b) && statSync(a).size === statSync(b).size && readFileSync(a).equals(readFileSync(b));
}

export function buildLanguage(lang: LangCode, options: { outDir?: string; cacheDir?: string; generatedAt?: string } = {}): BuildResult {
  const outDir = join(options.outDir ?? OUT_DIR, lang);
  const cacheDir = options.cacheDir ?? CACHE_DIR;
  const config = AUDIO_CONFIG[lang];
  const delta = currentDelta(lang, { cacheDir, ...(options.outDir ? { outDir: options.outDir } : {}) });
  const plan = delta.plan;
  const state = loadState(lang, cacheDir);
  const shipping = decideShipping(plan, state);
  mkdirSync(outDir, { recursive: true });

  const shipped: ShippedFile[] = [];
  let written = 0;
  for (const clip of plan.clips)
    for (const voice of clip.voices) {
      const file = clipFile(clip.key, voice);
      const source = join(finalDir(lang, cacheDir), file);
      if (!shipping.files.get(file) || !existsSync(source)) continue;
      if (!sameBytes(source, join(outDir, file))) {
        copyFileSync(source, join(outDir, file));
        written += 1;
      }
      shipped.push({ key: clip.key, voice, file, bytes: statSync(source).size, characters: clip.send.length });
    }
  // Orphans of a closed category stay as they were published; the others go.
  const orphansKept = keptFromManifest(outDir, new Map(delta.orphans.filter((orphan) => orphan.kept).map((orphan) => [orphan.key, orphan.text])));
  shipped.push(...orphansKept);
  const keep = new Set(shipped.map((file) => file.file));
  const planned = new Set(plan.clips.map((clip) => clip.key));
  const orphansRemoved: string[] = [];
  const failedRemoved: string[] = [];
  for (const name of readdirSync(outDir)) {
    if (!CLIP_FILE.test(name) || keep.has(name)) continue;
    unlinkSync(join(outDir, name));
    (planned.has(name.slice(0, name.lastIndexOf('-'))) ? failedRemoved : orphansRemoved).push(name);
  }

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
  console.log(
    `${lang}  ${shipped.length} files for ${Object.keys(manifest.clips).length} clips, ${(bytes / 1024 / 1024).toFixed(2)} MB; pairs kept ${shipping.pairs.kept.length}/${plan.pairs.length}; ` +
      `written ${written}, orphans removed ${orphansRemoved.length}, orphans kept ${orphansKept.length}, removed as no longer passing ${failedRemoved.length}`,
  );
  for (const name of failedRemoved) console.log(`${lang}  removed (no longer passes): ${name}`);
  return {
    lang,
    files: shipped.length,
    clips: Object.keys(manifest.clips).length,
    bytes,
    pairsKept: shipping.pairs.kept.length,
    pairsPlanned: plan.pairs.length,
    written,
    orphansRemoved,
    failedRemoved,
    orphansKept: orphansKept.map((file) => file.file),
  };
}

function main(): void {
  const langs = process.argv.slice(2).filter((a) => (LANG_CODES as readonly string[]).includes(a)) as LangCode[];
  const results = (langs.length ? langs : LANG_CODES).map((lang) => buildLanguage(lang));
  const bytes = results.reduce((n, r) => n + r.bytes, 0);
  console.log(
    `all  ${results.reduce((n, r) => n + r.files, 0)} files, ${(bytes / 1024 / 1024).toFixed(2)} MB; written ${results.reduce((n, r) => n + r.written, 0)}, ` +
      `orphans removed ${results.reduce((n, r) => n + r.orphansRemoved.length, 0)}, orphans kept ${results.reduce((n, r) => n + r.orphansKept.length, 0)}, ` +
      `removed as no longer passing ${results.reduce((n, r) => n + r.failedRemoved.length, 0)}`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) main();
