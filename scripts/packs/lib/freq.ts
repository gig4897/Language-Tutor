/**
 * Surface-form frequency counts.
 *
 * Two kinds of source:
 *  - 'wordlist': "<word> <count>" lines (hermitdave/FrequencyWords, from OpenSubtitles2018);
 *  - 'corpus':   raw text (IndicCorp v2 slices), tokenised and counted here. The counts are
 *    cached under .cache/packs/derived so a rebuild does not re-read 256 MiB of text.
 *
 * Tokens are normalised with the shared `dictKey`, so the pipeline and the app agree on what a
 * "form" is. Anything that is not a single token of the target script is dropped — this is
 * where English words inside Chinese subtitles, digits and stray symbols disappear.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { dictKey } from '../../../src/contracts/dict-key';
import type { LangCode } from '../../../src/contracts/languages';
import type { FreqSource, LangConfig } from './config';
import { cachePath } from './download';
import { readLines } from './io';

export interface FreqTable {
  label: string;
  /** dictKey → count. */
  counts: Map<string, number>;
  /** All tokens in the source, including those that were dropped (for per-million scaling). */
  total: number;
}

/** Parse "<word> <count>" lines into normalised counts. Pure — used directly by the tests. */
export function parseWordList(lines: Iterable<string>, lang: LangCode, token: RegExp): FreqTable {
  const counts = new Map<string, number>();
  let total = 0;
  for (const line of lines) {
    const sp = line.lastIndexOf(' ');
    if (sp <= 0) continue;
    const count = Number(line.slice(sp + 1));
    if (!Number.isFinite(count) || count <= 0) continue;
    total += count;
    addToken(counts, line.slice(0, sp), count, lang, token);
  }
  return { label: 'wordlist', counts, total };
}

/**
 * Add one raw token. Hyphenated tokens that are not words themselves are split by the caller
 * later (see splitCompound); here we only normalise and validate.
 */
function addToken(counts: Map<string, number>, raw: string, count: number, lang: LangCode, token: RegExp): void {
  const key = dictKey(lang, raw);
  if (!key || !token.test(key)) return;
  counts.set(key, (counts.get(key) ?? 0) + count);
}

/** Characters that can be part of a word, per script (used to tokenise raw corpus text). */
const WORD_CHARS: Partial<Record<LangCode, RegExp>> = {
  hi: /[\u0900-\u0963\u0971-\u097f\u200c\u200d]+/g,
  bn: /[\u0980-\u09e3\u200c\u200d]+/g,
};

/** Count the tokens of raw text. Pure. */
export function countText(lines: Iterable<string>, lang: LangCode, token: RegExp, into?: FreqTable): FreqTable {
  const table = into ?? { label: 'corpus', counts: new Map<string, number>(), total: 0 };
  const re = WORD_CHARS[lang];
  if (!re) throw new Error(`no corpus tokeniser for ${lang}`);
  for (const line of lines) {
    for (const m of line.matchAll(re)) {
      table.total++;
      addToken(table.counts, m[0], 1, lang, token);
    }
  }
  return table;
}

async function loadCorpus(source: FreqSource, cfg: LangConfig): Promise<FreqTable> {
  const derived = cachePath(`derived/${cfg.lang}.${source.label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.counts.tsv`);
  if (existsSync(derived)) {
    const counts = new Map<string, number>();
    let total = 0;
    for (const line of readFileSync(derived, 'utf8').split('\n')) {
      const tab = line.indexOf('\t');
      if (tab < 0) continue;
      const word = line.slice(0, tab);
      const count = Number(line.slice(tab + 1));
      if (word === '#total') total = count;
      else counts.set(word, count);
    }
    return { label: source.label, counts, total };
  }
  const table: FreqTable = { label: source.label, counts: new Map(), total: 0 };
  for (const file of source.files) {
    let first = true;
    let previous: string | undefined;
    // Slices start and end mid-line: drop the first and the last line of each.
    const body = (async function* () {
      for await (const line of readLines(cachePath(file))) {
        if (first) {
          first = false;
          continue;
        }
        if (previous !== undefined) yield previous;
        previous = line;
      }
    })();
    for await (const line of body) countText([line], cfg.lang, cfg.token, table);
  }
  // Hapaxes are mostly typos and names; they cannot affect the top of the ranking.
  const rows = [...table.counts].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]);
  table.counts = new Map(rows);
  mkdirSync(dirname(derived), { recursive: true });
  writeFileSync(derived, `#total\t${table.total}\n${rows.map(([w, c]) => `${w}\t${c}`).join('\n')}\n`);
  return table;
}

export async function loadFreqSource(source: FreqSource, cfg: LangConfig): Promise<FreqTable> {
  if (source.kind === 'corpus') return loadCorpus(source, cfg);
  const lines: string[] = [];
  for (const file of source.files) for await (const line of readLines(cachePath(file))) lines.push(line);
  const table = parseWordList(lines, cfg.lang, cfg.token);
  table.label = source.label;
  return table;
}

/**
 * French and Portuguese subtitles contain tokens such as "avez-vous" or "chama-se". When the
 * whole token is not a known form, its parts are counted instead.
 */
export function splitCompound(key: string, known: (k: string) => boolean): string[] | undefined {
  if (!key.includes('-')) return undefined;
  const parts = key.split('-').filter((p) => p.length > 0 && p !== 't');
  const good = parts.filter(known);
  return good.length > 0 ? good : undefined;
}
