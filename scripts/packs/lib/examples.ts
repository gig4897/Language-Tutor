/**
 * Example sentences from Tatoeba (CC BY 2.0 FR): sentence pairs with an English translation.
 *
 * For each lemma we want one or two SHORT sentences (≤ 12 tokens) that contain the lemma or one
 * of its forms and are otherwise made of words at least as frequent as the lemma itself, so a
 * learner who has reached that word can read the whole sentence.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { dictKey } from '../../../src/contracts/dict-key';
import type { LangCode } from '../../../src/contracts/languages';
import { TATOEBA_ENG } from './config';
import { cachePath } from './download';
import { readLines } from './io';

export interface SentencePair {
  /** Tatoeba sentence id of the target-language sentence. */
  id: number;
  text: string;
  en: string;
}

/** Load (and cache) the sentence pairs of one Tatoeba language with their English translations. */
export async function loadTatoebaPairs(code: string): Promise<SentencePair[]> {
  const derived = cachePath(`derived/tatoeba.${code}-eng.pairs.v2.tsv`);
  if (existsSync(derived)) {
    return readFileSync(derived, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [id, text, en] = line.split('\t');
        return { id: Number(id), text: text!, en: en! };
      });
  }
  const sentences = new Map<number, string>();
  for await (const line of readLines(cachePath(`tatoeba/${code}_sentences.tsv.bz2`))) {
    const [id, , text] = line.split('\t');
    if (id && text) sentences.set(Number(id), text);
  }
  const links = new Map<number, number[]>();
  const wantedEng = new Set<number>();
  for await (const line of readLines(cachePath(`tatoeba/${code}-eng_links.tsv.bz2`))) {
    const [a, b] = line.split('\t').map(Number);
    if (!a || !b || !sentences.has(a)) continue;
    const list = links.get(a) ?? [];
    if (list.length < 4) {
      list.push(b);
      links.set(a, list);
      wantedEng.add(b);
    }
  }
  const eng = new Map<number, string>();
  for await (const line of readLines(cachePath(TATOEBA_ENG))) {
    const tab = line.indexOf('\t');
    const id = Number(line.slice(0, tab));
    if (!wantedEng.has(id)) continue;
    const text = line.slice(line.indexOf('\t', tab + 1) + 1);
    if (text) eng.set(id, text);
  }
  const pairs: SentencePair[] = [];
  for (const [id, engIds] of links) {
    const text = sentences.get(id)!;
    // Several translations: take the shortest (the most literal one, usually).
    const en = engIds
      .map((e) => eng.get(e))
      .filter((t): t is string => !!t)
      .sort((x, y) => x.length - y.length)[0];
    if (!en || /[\t\n]/.test(text) || /[\t\n]/.test(en)) continue;
    pairs.push({ id, text: text.normalize('NFC').trim(), en: en.trim() });
  }
  mkdirSync(dirname(derived), { recursive: true });
  writeFileSync(derived, pairs.map((p) => `${p.id}\t${p.text}\t${p.en}`).join('\n'));
  return pairs;
}

const WORD = /[\p{L}\p{M}\u200c\u200d]+(?:['’\-][\p{L}\p{M}]+)*['’]?/gu;

/** Split a sentence into dictionary keys. Chinese uses forward maximum matching over `known`. */
export function tokenize(lang: LangCode, text: string, known: (key: string) => boolean): string[] {
  if (lang === 'zh') return segmentChinese(text, known);
  const out: string[] = [];
  for (const m of text.matchAll(WORD)) {
    const key = dictKey(lang, m[0]);
    if (!key) continue;
    if (known(key) || !/['-]/.test(key)) {
      out.push(key);
      continue;
    }
    // j'ai → j' + ai · avez-vous → avez + vous
    const parts = key.split(/(?<=')|-/).filter(Boolean);
    out.push(...parts);
  }
  return out;
}

const HAN = /[\u3400-\u4dbf\u4e00-\u9fff]/;

export function segmentChinese(text: string, known: (key: string) => boolean, maxLen = 4): string[] {
  const out: string[] = [];
  const chars = [...dictKey('zh', text)];
  let i = 0;
  while (i < chars.length) {
    if (!HAN.test(chars[i]!)) {
      i++;
      continue;
    }
    let took = 1;
    for (let len = Math.min(maxLen, chars.length - i); len >= 2; len--) {
      const cand = chars.slice(i, i + len).join('');
      if (known(cand)) {
        took = len;
        break;
      }
    }
    out.push(chars.slice(i, i + took).join(''));
    i += took;
  }
  return out;
}

export interface ExampleChoice {
  id: number;
  text: string;
  en: string;
  cost: number;
  /**
   * Why the sentence may illustrate the lemma: the matched form has one reading ('unsupported' when
   * the translation does not show its gloss), or the translation confirms it.
   */
  via: 'unambiguous' | 'unsupported' | 'translation';
}

export interface SelectOptions {
  lang: LangCode;
  known: (key: string) => boolean;
  /** Surface key → index of the lemma it mainly belongs to. */
  lemmaOf: (key: string) => number | undefined;
  /** Lemma index → frequency rank (1 = most frequent); undefined for lemmas outside the lexicon. */
  rankOf: (lemma: number) => number | undefined;
  perLemma?: number;
  maxTokens?: number;
  /** Sentences containing any of these characters are skipped (Traditional Chinese filter). */
  reject?: (text: string) => boolean;
  /**
   * The lemmas a sentence may illustrate through the form `key`, given its English translation.
   * An ambiguous form ("suis": être or suivre) may only illustrate a reading the translation
   * supports; when in doubt, none. Default: the form's main lemma, taken as unambiguous.
   */
  attach?: (key: string, en: string, tokens: readonly string[], at: number) => Array<{ lemma: number; via: ExampleChoice['via'] }>;
}

const UNKNOWN_RANK = 30000;

/** Pick the best `perLemma` sentences for every lemma that has a rank. */
export function selectExamples(pairs: readonly SentencePair[], opts: SelectOptions): Map<number, ExampleChoice[]> {
  const perLemma = opts.perLemma ?? 2;
  const maxTokens = opts.maxTokens ?? 12;
  const best = new Map<number, ExampleChoice[]>();
  const seenText = new Set<string>();
  for (const pair of pairs) {
    if (pair.text.length > 110 || pair.en.length > 120 || seenText.has(pair.text)) continue;
    if (opts.reject?.(pair.text)) continue;
    const tokens = tokenize(opts.lang, pair.text, opts.known);
    if (tokens.length < 2 || tokens.length > maxTokens) continue;
    seenText.add(pair.text);
    const lemmas = tokens.map((t) => opts.lemmaOf(t));
    const logs = lemmas.map((l) => Math.log2((l === undefined ? UNKNOWN_RANK : (opts.rankOf(l) ?? UNKNOWN_RANK)) + 1));
    const lengthCost = 0.12 * Math.abs(tokens.length - 6);
    const done = new Set<number>();
    for (let i = 0; i < tokens.length; i++) {
      const targets = opts.attach ? opts.attach(tokens[i]!, pair.en, tokens, i) : lemmas[i] === undefined ? [] : [{ lemma: lemmas[i]!, via: 'unambiguous' as const }];
      for (const { lemma, via } of targets) {
        const rank = opts.rankOf(lemma);
        if (done.has(lemma) || rank === undefined) continue;
        done.add(lemma);
        // Only words rarer than the target make the sentence harder than the word it illustrates.
        const own = Math.log2(rank + 1);
        let harder = 0;
        for (let j = 0; j < tokens.length; j++) if (j !== i && tokens[j] !== tokens[i]) harder += Math.max(0, logs[j]! - own);
        // A sentence whose form has only one reading is preferred to one the translation had to settle.
        const cost = harder / tokens.length + lengthCost + (via === 'translation' ? 0.4 : via === 'unsupported' ? 1 : 0);
        const list = best.get(lemma) ?? [];
        if (list.length < perLemma || cost < list[list.length - 1]!.cost) {
          if (list.some((x) => x.en === pair.en)) continue;
          list.push({ id: pair.id, text: pair.text, en: pair.en, cost, via });
          list.sort((a, b) => a.cost - b.cost);
          if (list.length > perLemma) list.pop();
          best.set(lemma, list);
        }
      }
    }
  }
  return best;
}

/**
 * Romanise a sentence word by word from known romanisations (Wiktionary gives one for every
 * Hindi and Bengali form). Returns undefined unless every word is covered.
 */
export function romanizeByWords(lang: LangCode, text: string, romOf: (key: string) => string | undefined): string | undefined {
  let ok = true;
  const out = text.replace(WORD, (word) => {
    const rom = romOf(dictKey(lang, word));
    if (!rom) ok = false;
    return rom ?? word;
  });
  if (!ok) return undefined;
  return out.replace(/।/g, '.').replace(/\s+/g, ' ').trim();
}
