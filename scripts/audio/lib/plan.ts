/**
 * What gets recorded. Pure: authored content in, a list of clips and requests out — no network,
 * no file system — so the plan can be printed, tested and costed before a character is spent.
 *
 * The core set, per language:
 *   pair       both words of every sound pair, in every voice of the pair's variety
 *   symbol     a script unit's own symbol, where saying it alone means something
 *   example    every script unit's example words
 *   chunk      every set phrase
 *   imitation  every checkpoint imitation sentence
 * Everything but the pairs is recorded once, the voice rotating from unit to unit (phrase to
 * phrase), and a text is recorded at most once per voice however many places use it.
 *
 * When content is added after a recording, the planner is told what is already recorded: such a
 * text keeps the voices it has (it is never asked for again because the rotation moved), and a
 * category can be closed to new recordings (`noNew`) without losing the clips it already has.
 */
import type { CheckpointPack, Chunk, ScriptUnit, SoundContrast } from '../../../src/contracts/content';
import { audioKey } from '../../../src/contracts/dict-key';
import type { LangCode } from '../../../src/contracts/languages';
import type { VoiceConfig } from './config';
import { countCharacters } from './ledger';

export const CATEGORIES = ['pair', 'symbol', 'example', 'chunk', 'imitation'] as const;
export type Category = (typeof CATEGORIES)[number];

/** Script-unit kinds whose symbol a voice can meaningfully say on its own. */
export const SPOKEN_SYMBOL_KINDS: ReadonlySet<ScriptUnit['kind']> = new Set(['letter', 'vowel', 'consonant', 'character', 'numeral']);

export interface AuthoredAudioInput {
  sounds: SoundContrast[];
  script: ScriptUnit[];
  chunks: Chunk[];
  checkpoint: Pick<CheckpointPack, 'imitation'>;
}

export interface PlannedClip {
  lang: LangCode;
  /** `audioKey(text)` — what the player looks the clip up by. */
  key: string;
  /** The text exactly as the app passes it to `speak`. */
  text: string;
  /** The text sent to the speech service. */
  send: string;
  /** Every use of this text, most demanding first; the first decides how it is verified. */
  categories: Category[];
  /** ar only. */
  variety?: 'msa' | 'egy';
  /** Indexes into the language's voice list. */
  voices: number[];
  /** Other things a recogniser may rightly write for this clip (a numeral's word, a letter's name). */
  accept: string[];
  /** Romanisation, where the content gives one (zh readings are checked against it). */
  rom?: string;
}

export interface PlannedPair {
  contrast: string;
  a: string;
  b: string;
  aText: string;
  bText: string;
  voices: number[];
}

export interface PlannedRequest {
  lang: LangCode;
  key: string;
  voice: number;
  send: string;
  characters: number;
  category: Category;
}

export interface LanguagePlan {
  lang: LangCode;
  clips: PlannedClip[];
  pairs: PlannedPair[];
  requests: PlannedRequest[];
  characters: number;
  byCategory: Record<Category, { clips: number; requests: number; characters: number }>;
  /** Symbols deliberately not recorded on their own, by unit kind. */
  symbolsSkipped: Record<string, number>;
  /** Texts left out because their category takes no new recordings and they have none yet. */
  withheld: Array<{ key: string; text: string; category: Category }>;
}

export interface PlanOptions {
  /**
   * The voices a text is already recorded in, by clip key. A text that has recordings keeps
   * those voices instead of the rotation's (in its own variety's pool); a pair word still gets
   * every voice.
   */
  recorded?: (key: string) => readonly number[] | undefined;
  /** Categories closed to new recordings: a text used only by these is planned only if `recorded`. */
  noNew?: readonly Category[];
}

const DOTTED_CIRCLE = /\u25CC/g;
const ARABIC_VOWEL_MARKS = /[\u064B-\u0652\u0670]/;

/** The text as sent to the service: NFC, no dotted-circle carrier, " / " read as a pause. */
export function sendText(text: string): string {
  return text
    .normalize('NFC')
    .replace(DOTTED_CIRCLE, '')
    .replace(/\s+\/\s+/g, ', ')
    .replace(/\s+/gu, ' ')
    .trim();
}

/** File name of a clip in a voice. */
export function clipFile(key: string, voice: number): string {
  return `${key}-${voice}.mp3`;
}

/** ar: which variety a string is in — its label, else vowelled text is MSA and bare text Egyptian. */
export function arabicVariety(text: string, label?: string): 'msa' | 'egy' {
  if (label === 'msa' || label === 'egy') return label;
  return ARABIC_VOWEL_MARKS.test(text) ? 'msa' : 'egy';
}

/** Names of the Arabic letters as written in Arabic, so a recogniser's "باء" for ب counts. */
export const ARABIC_LETTER_NAMES: Record<string, string[]> = {
  'ا': ['ألف'], 'ب': ['باء', 'با'], 'ت': ['تاء', 'تا'], 'ث': ['ثاء', 'ثا'], 'ج': ['جيم'], 'ح': ['حاء', 'حا'],
  'خ': ['خاء', 'خا'], 'د': ['دال'], 'ذ': ['ذال'], 'ر': ['راء', 'را'], 'ز': ['زاي', 'زين'], 'س': ['سين'],
  'ش': ['شين'], 'ص': ['صاد'], 'ض': ['ضاد'], 'ط': ['طاء', 'طا'], 'ظ': ['ظاء', 'ظا'], 'ع': ['عين'], 'غ': ['غين'],
  'ف': ['فاء', 'فا'], 'ق': ['قاف'], 'ك': ['كاف'], 'ل': ['لام'], 'م': ['ميم'], 'ن': ['نون'], 'ه': ['هاء', 'ها'],
  'و': ['واو'], 'ي': ['ياء', 'يا'], 'ء': ['همزة'], 'ة': ['تاء مربوطة'], 'ى': ['ألف مقصورة'], 'أ': ['ألف', 'همزة'],
  'آ': ['ألف مد', 'مد'], 'ؤ': ['واو', 'همزة'], 'ئ': ['ياء', 'همزة'], 'لا': ['لام ألف', 'لا'],
};

function symbolAccepts(lang: LangCode, unit: ScriptUnit): string[] {
  const accept: string[] = [];
  if (unit.kind === 'numeral') for (const example of unit.examples) accept.push(example.text);
  if (unit.kind === 'letter') {
    if (lang === 'ar') accept.push(...(ARABIC_LETTER_NAMES[unit.symbol] ?? []));
    // "ye, i griega" → ye · i griega; "e muet (e caduc)" → e muet · e caduc
    else for (const name of (unit.name ?? '').split(/[,()]/)) if (name.trim()) accept.push(name.trim());
  }
  return accept;
}

/** Can this symbol be sent on its own? One token, nothing that needs a carrier or a choice. */
function sayable(symbol: string): boolean {
  return symbol.length > 0 && !/[\s,/+\u25CC\u0640]/u.test(symbol);
}

export function planLanguage(lang: LangCode, input: AuthoredAudioInput, voices: readonly VoiceConfig[], options: PlanOptions = {}): LanguagePlan {
  const poolOf = (variety?: 'msa' | 'egy'): number[] => {
    const all = voices.map((_, index) => index);
    if (lang !== 'ar') return all;
    const pool = all.filter((index) => voices[index]?.variety === (variety ?? 'msa'));
    return pool.length ? pool : all;
  };

  const clips = new Map<string, PlannedClip>();
  const withheld = new Map<string, { key: string; text: string; category: Category }>();
  const add = (
    text: string,
    category: Category,
    voicesFor: (pool: number[]) => number[],
    extra: { variety?: string; accept?: string[]; rom?: string } = {},
  ): PlannedClip | null => {
    const send = sendText(text);
    if (!send) return null;
    const key = audioKey(text);
    const variety = lang === 'ar' ? arabicVariety(text, extra.variety) : undefined;
    const existing = clips.get(key);
    if (existing) {
      if (!existing.categories.includes(category)) existing.categories.push(category);
      for (const item of extra.accept ?? []) if (!existing.accept.includes(item)) existing.accept.push(item);
      // A pair needs every voice; any other use is satisfied by the voices already planned.
      if (category === 'pair') for (const voice of voicesFor(poolOf(existing.variety))) if (!existing.voices.includes(voice)) existing.voices.push(voice);
      existing.voices.sort((x, y) => x - y);
      return existing;
    }
    const pool = poolOf(variety);
    const had = (options.recorded?.(key) ?? []).filter((voice) => pool.includes(voice));
    if (had.length === 0 && options.noNew?.includes(category)) {
      if (!withheld.has(key)) withheld.set(key, { key, text, category });
      return null;
    }
    // Already recorded: keep those voices. A pair still needs the whole pool.
    const wanted = had.length === 0 ? voicesFor(pool) : category === 'pair' ? [...new Set([...had, ...voicesFor(pool)])] : had;
    const clip: PlannedClip = {
      lang,
      key,
      text,
      send,
      categories: [category],
      ...(variety ? { variety } : {}),
      voices: wanted.slice().sort((x, y) => x - y),
      accept: [...(extra.accept ?? [])],
      ...(extra.rom ? { rom: extra.rom } : {}),
    };
    clips.set(key, clip);
    return clip;
  };
  const everyVoice = (pool: number[]) => pool;
  const rotating = (turn: number) => (pool: number[]) => [pool[turn % pool.length] as number];

  // 1. Sound pairs: both words, every voice.
  const pairs: PlannedPair[] = [];
  for (const contrast of [...input.sounds].sort((x, y) => x.order - y.order)) {
    for (const pair of contrast.pairs) {
      const a = add(pair.a.text, 'pair', everyVoice, { variety: pair.a.variety, rom: pair.a.rom });
      const b = add(pair.b.text, 'pair', everyVoice, { variety: pair.b.variety, rom: pair.b.rom });
      if (!a || !b || a.key === b.key) continue;
      pairs.push({ contrast: contrast.id, a: a.key, b: b.key, aText: a.text, bText: b.text, voices: [] });
    }
  }

  // 2. Script: the symbol where it can be said alone, and every example word.
  const symbolsSkipped: Record<string, number> = {};
  const units = [...input.script].sort((x, y) => x.order - y.order || x.id.localeCompare(y.id));
  units.forEach((unit, turn) => {
    if (SPOKEN_SYMBOL_KINDS.has(unit.kind) && sayable(unit.symbol)) {
      add(unit.symbol, 'symbol', rotating(turn), { variety: 'msa', accept: symbolAccepts(lang, unit), rom: unit.rom });
    } else symbolsSkipped[unit.kind] = (symbolsSkipped[unit.kind] ?? 0) + 1;
    for (const example of unit.examples) add(example.text, 'example', rotating(turn), { variety: example.variety, rom: example.rom });
  });

  // 3. Set phrases, 4. checkpoint sentences.
  input.chunks.forEach((chunk, turn) => add(chunk.text, 'chunk', rotating(turn), { variety: chunk.variety, rom: chunk.rom }));
  input.checkpoint.imitation.forEach((sentence, turn) =>
    add(sentence.text, 'imitation', rotating(turn + 1), {
      variety: (sentence as { variety?: string }).variety,
      rom: sentence.rom,
    }),
  );

  for (const pair of pairs) {
    const a = clips.get(pair.a) as PlannedClip;
    const b = clips.get(pair.b) as PlannedClip;
    pair.voices = a.voices.filter((voice) => b.voices.includes(voice));
  }

  const list = [...clips.values()];
  const byCategory = Object.fromEntries(CATEGORIES.map((c) => [c, { clips: 0, requests: 0, characters: 0 }])) as LanguagePlan['byCategory'];
  const requests: PlannedRequest[] = [];
  for (const clip of list) {
    const category = CATEGORIES.find((c) => clip.categories.includes(c)) as Category;
    const characters = countCharacters(clip.send);
    byCategory[category].clips += 1;
    for (const voice of clip.voices) {
      requests.push({ lang, key: clip.key, voice, send: clip.send, characters, category });
      byCategory[category].requests += 1;
      byCategory[category].characters += characters;
    }
  }
  return {
    lang,
    clips: list,
    pairs,
    requests,
    characters: requests.reduce((n, r) => n + r.characters, 0),
    byCategory,
    symbolsSkipped,
    // A withheld text that another, open category went on to plan is not withheld after all.
    withheld: [...withheld.values()].filter((item) => !clips.has(item.key)),
  };
}

/** The category a clip is verified and reported under: its most demanding use. */
export function primaryCategory(clip: Pick<PlannedClip, 'categories'>): Category {
  return CATEGORIES.find((c) => clip.categories.includes(c)) as Category;
}
