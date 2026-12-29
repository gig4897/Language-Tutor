/**
 * Builds the generated content packs — lexicon, dictionary shards, manifest — for each language
 * from openly licensed data, and writes public/packs/ATTRIBUTION.md.
 *
 *   pnpm packs:build [lang ...] [--no-download] [--sample]
 *
 *   --no-download   use only what is already in .cache/packs (fail if something is missing)
 *   --sample        print the top 40 entries and 15 random entries from ranks 1,000–3,000
 *
 * Raw downloads are cached in .cache/packs (git-ignored) and fetched one at a time with a
 * generic User-Agent. See lib/config.ts for every source and its licence, lib/lemmatize.ts for
 * the rule that maps surface forms to lemmas, and README.md in this directory for the rest.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { zLexiconPack, zPackManifest, type LexEntry } from '../../src/contracts/content';
import { LANG_CODES, LANGUAGES, type LangCode } from '../../src/contracts/languages';
import { buildLanguage } from './lib/build-lang';
import { CLDR_ANNOTATIONS, downloadsFor, EMOJI_TEST, LANG_CONFIG, OUT_DIR, REJECTED_SOURCES } from './lib/config';
import { cachePath, ensureAll } from './lib/download';
import { loadEmojiTable } from './lib/emoji';
import { seededRandom } from './lib/io';
import { formatStats, writePack, type PackStats } from './lib/pack';
import { buildChinese, CMN_TRANSCRIPTIONS } from './lib/zh';

const args = process.argv.slice(2);
const noDownload = args.includes('--no-download');
const sample = args.includes('--sample');
const unknown = args.filter((a) => !a.startsWith('--') && !(LANG_CODES as readonly string[]).includes(a));
if (unknown.length) {
  console.error(`unknown language(s): ${unknown.join(', ')} — expected any of ${LANG_CODES.join(' ')}`);
  process.exit(1);
}
const wanted = args.filter((a): a is LangCode => (LANG_CODES as readonly string[]).includes(a));
const langs: LangCode[] = wanted.length ? wanted : [...LANG_CODES];

function describe(e: LexEntry): string {
  const bits = [String(e.rank).padStart(5), e.lemma, e.rom ? `(${e.rom})` : '', `[${e.pos}${e.gender ? ` ${e.gender}` : ''}]`, e.glosses.join(' · ')];
  if (e.emoji) bits.push(e.emoji);
  if (e.classifier) bits.push(`CL:${e.classifier}`);
  if (e.forms?.length) bits.push(`{${e.forms.slice(0, 5).join(' ')}${e.forms.length > 5 ? ' …' : ''}}`);
  if (e.examples?.[0]) bits.push(`“${e.examples[0].text}” = ${e.examples[0].en}`);
  return bits.filter(Boolean).join(' ');
}

function printSample(lang: LangCode, entries: LexEntry[]): void {
  console.log(`\n── ${lang}: top 40 ──`);
  for (const e of entries.slice(0, 40)) console.log(describe(e));
  const pool = entries.filter((e) => e.rank >= 1000 && e.rank <= 3000);
  const rand = seededRandom(20261227);
  const picks = new Set<LexEntry>();
  while (picks.size < Math.min(15, pool.length)) picks.add(pool[Math.floor(rand() * pool.length)]!);
  console.log(`── ${lang}: 15 random entries from ranks 1,000–3,000 ──`);
  for (const e of [...picks].sort((a, b) => a.rank - b.rank)) console.log(describe(e));
}

function writeAttribution(): void {
  const lines: string[] = [
    '# Content packs: licence, sources and credits',
    '',
    '**Everything under `public/packs/` is licensed under',
    '[Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)](https://creativecommons.org/licenses/by-sa/4.0/).**',
    'That covers the generated packs (`<lang>/lexicon.json`, `<lang>/dict/*.json`, `<lang>/manifest.json`) and the',
    'authored packs (`<lang>/authored/*.json`). The application source code is licensed separately, under AGPL-3.0;',
    'the packs are a dataset that the application loads, not part of the program.',
    '',
    'If you redistribute or adapt these files you must give credit as set out below, link to the licence, say',
    'what you changed, and share your version under CC BY-SA 4.0 (or a compatible licence).',
    '',
    'The generated packs are built by `scripts/packs` from the openly licensed sources listed per language:',
    '',
    '- **Headwords, glosses, pronunciations, inflected forms** come from the English Wiktionary (CC BY-SA 4.0 and',
    '  GFDL) and, for Mandarin, from CC-CEDICT (CC BY-SA 4.0). This is why the packs are share-alike.',
    '- **Example sentences** come from Tatoeba (CC BY 2.0 FR) and from Wiktionary usage examples; each example',
    '  records its `source`.',
    '- **Frequency ranks** are computed from the word-count sources listed per language.',
    '- **Emoji** names and groups come from Unicode CLDR (Unicode License v3).',
    '- **Romanisations** follow the scheme of the authored content (see `content/<lang>/README.md`).',
    '',
    'Images referenced by the authored packs are not covered by this notice: each carries its own licence and',
    'author in `authored/images.json`.',
    '',
  ];
  for (const lang of LANG_CODES) {
    const path = join(OUT_DIR, lang, 'manifest.json');
    if (!existsSync(path)) continue;
    const manifest = zPackManifest.parse(JSON.parse(readFileSync(path, 'utf8')));
    lines.push(`## ${LANGUAGES[lang].name} (\`${lang}\`)`, '');
    lines.push(`${manifest.lexicon.entries.toLocaleString('en')} lexicon entries · ${manifest.dict.entries.toLocaleString('en')} dictionary entries in ${manifest.dict.shards} shards · built ${manifest.generatedAt.slice(0, 10)}`, '');
    lines.push('| Source | Licence | Retrieved |', '| --- | --- | --- |');
    for (const s of manifest.sources) lines.push(`| [${s.name}](${s.url}) | ${s.license} | ${s.retrieved} |`);
    lines.push('', `Frequency: ${LANG_CONFIG[lang].freqNote}`, '');
  }
  lines.push(
    '## Credits',
    '',
    '- Wiktionary contributors — https://en.wiktionary.org/ — text available under CC BY-SA 4.0 and the GFDL.',
    '  Machine-readable extraction by Tatu Ylonen\'s wiktextract (https://kaikki.org/): Tatu Ylonen, "Wiktextract:',
    '  Wiktionary as Machine-Readable Structured Data", LREC 2022.',
    '- CC-CEDICT — https://cc-cedict.org/ — published by MDBG, CC BY-SA 4.0.',
    '- Tatoeba — https://tatoeba.org/ — sentences by Tatoeba contributors, CC BY 2.0 FR.',
    '- FrequencyWords by Hermit Dave — https://github.com/hermitdave/FrequencyWords — CC BY-SA 4.0, computed from the',
    '  OpenSubtitles2018 corpus (P. Lison and J. Tiedemann, OPUS; subtitles from https://www.opensubtitles.org/).',
    '- IndicCorp v2 — AI4Bharat — https://huggingface.co/datasets/ai4bharat/IndicCorpV2 — CC0 1.0.',
    '- Unicode CLDR and emoji data — © Unicode, Inc. — https://www.unicode.org/license.txt',
    '',
    '## Considered and not used',
    '',
    ...REJECTED_SOURCES.map((s) => `- ${s}`),
    '',
  );
  writeFileSync(join(OUT_DIR, 'ATTRIBUTION.md'), lines.join('\n'));
}

async function main(): Promise<void> {
  const started = Date.now();
  const log = (msg: string) => console.log(msg);

  const needed = langs.flatMap((l) => (l === 'zh' ? [...downloadsFor(l), CMN_TRANSCRIPTIONS] : downloadsFor(l)));
  const fetched = await ensureAll(needed, { noDownload, log });
  if (fetched) log(`downloaded ${fetched} file(s) into .cache/packs`);

  const emoji = loadEmojiTable(cachePath(CLDR_ANNOTATIONS), cachePath(EMOJI_TEST));
  const generatedAt = new Date().toISOString();
  const stats: PackStats[] = [];
  const notes: Array<[LangCode, string[]]> = [];

  for (const lang of langs) {
    const t0 = Date.now();
    log(`\n▸ ${lang} — ${LANGUAGES[lang].name}`);
    const result = lang === 'zh' ? await buildChinese({ emoji, log }) : await buildLanguage(lang, { emoji, log });
    const s = writePack({
      lang, entries: result.entries, dict: result.dict, readings: result.readings, english: result.english,
      sources: LANG_CONFIG[lang].sources, generatedAt,
    });
    stats.push(s);
    notes.push([lang, result.notes]);
    log(`  wrote ${s.entries} lexicon entries, ${s.dictHeadwords} dictionary headwords in ${s.dictShards} shards (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    if (sample) {
      const written = zLexiconPack.parse(JSON.parse(readFileSync(join(OUT_DIR, lang, 'lexicon.json'), 'utf8')));
      printSample(lang, written.entries);
    }
  }

  writeAttribution();
  console.log(`\n${formatStats(stats)}`);
  for (const [lang, list] of notes) for (const n of list) if (n) console.log(`  ${lang}: ${n}`);
  console.log(`\ndone in ${((Date.now() - started) / 1000).toFixed(1)} s · peak memory ${Math.round(process.resourceUsage().maxRSS / 1024)} MB`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
