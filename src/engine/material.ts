/**
 * "Is there enough here to read?" — fully known example sentences in the lexicon pack.
 *
 * Fluency work (rule 8) uses only language the learner knows. With a model connected such a
 * text can be written to order; without one it has to exist already, as example sentences whose
 * every word is known. The engine has no tokeniser (that is src/lang, which is asynchronous), so
 * words are matched here by spelling against the lexicon's headwords and forms. A word that is
 * not found counts as unknown, so this errs towards saying "not yet".
 */
import type { LexEntry } from '@/contracts/content';
import { dictKey } from '@/contracts/dict-key';
import type { LangCode } from '@/contracts/languages';

interface FormIndex {
  byForm: Map<string, LexEntry[]>;
  /** Longest form in characters, for longest-match segmentation of Mandarin. */
  longest: number;
}

/** How many readings of a spelling are considered: the same three the tutor looks at. */
const READINGS = 3;

/** Built once per lexicon array. A cache only: the result depends on nothing but the lexicon. */
const indexes = new WeakMap<LexEntry[], FormIndex>();

function formIndex(lang: LangCode, lexicon: LexEntry[]): FormIndex {
  let index = indexes.get(lexicon);
  if (index) return index;
  const byForm = new Map<string, LexEntry[]>();
  let longest = 1;
  const add = (form: string, entry: LexEntry): void => {
    const key = dictKey(lang, form);
    if (!key) return;
    longest = Math.max(longest, key.length);
    const list = byForm.get(key);
    if (!list) byForm.set(key, [entry]);
    else if (list.length < READINGS && !list.includes(entry)) list.push(entry);
  };
  const ranked = [...lexicon].sort((a, b) => a.rank - b.rank);
  // Headwords before inflected forms, as the tokeniser ranks them.
  for (const entry of ranked) add(entry.lemma, entry);
  for (const entry of ranked) for (const form of entry.forms ?? []) add(form, entry);
  index = { byForm, longest };
  indexes.set(lexicon, index);
  return index;
}

const RUN = /[\p{L}\p{M}\p{N}]+['’]?/gu;
const HAS_LETTER = /\p{L}/u;

/** Is every word of the text a known one? False for a text without words. */
function allKnown(
  lang: LangCode,
  text: string,
  { byForm, longest }: FormIndex,
  known: (entry: LexEntry) => boolean,
): boolean {
  const reads = (form: string): boolean => !!byForm.get(dictKey(lang, form))?.some(known);
  let words = 0;
  for (const [run] of text.matchAll(RUN)) {
    if (!HAS_LETTER.test(run)) continue; // digits
    words++;
    if (lang !== 'zh') {
      if (!reads(run) && !reads(run.replace(/['’]$/, ''))) return false;
      continue;
    }
    for (let i = 0; i < run.length;) {
      let size = Math.min(longest, run.length - i);
      while (size > 1 && !byForm.has(dictKey(lang, run.slice(i, i + size)))) size--;
      if (!reads(run.slice(i, i + size))) return false;
      i += size;
    }
  }
  return words > 0;
}

export interface KnownMaterial {
  /** Distinct fully known sentences found, counted up to the limit asked for. */
  sentences: number;
  /** The entries whose examples they are, in the order given. */
  itemIds: string[];
}

/**
 * Look through the examples of `carriers` (in order) for sentences made only of known words,
 * stopping once `enough` have been found.
 */
export function knownMaterial(
  lang: LangCode,
  lexicon: LexEntry[],
  carriers: Iterable<LexEntry>,
  known: (entry: LexEntry) => boolean,
  enough: number,
): KnownMaterial {
  const index = formIndex(lang, lexicon);
  const memo = new Map<LexEntry, boolean>();
  const isKnown = (entry: LexEntry): boolean => {
    let value = memo.get(entry);
    if (value === undefined) memo.set(entry, (value = known(entry)));
    return value;
  };
  const seen = new Set<string>();
  const itemIds: string[] = [];
  let sentences = 0;
  for (const entry of carriers) {
    if (sentences >= enough) break;
    if (!entry.examples?.length || !isKnown(entry)) continue;
    let carries = false;
    for (const example of entry.examples) {
      const text = example.text.trim();
      if (seen.has(text) || !example.en.trim()) continue;
      seen.add(text);
      if (!allKnown(lang, text, index, isKnown)) continue;
      sentences++;
      carries = true;
    }
    if (carries) itemIds.push(entry.id);
  }
  return { sentences, itemIds };
}
