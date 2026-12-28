/**
 * What a round of recording adds to the round before it, and what it leaves behind. Pure: two
 * plans (and the content they were made from) in, the difference out.
 *
 *   new        a text the earlier content did not have
 *   corrected  a text that took the place of another: the same phrase id, the same example
 *              slot of the same script unit, the same side of the same sound pair
 *   voice      a text recorded before that now needs one more voice (it became a pair word)
 *   orphan     an earlier clip whose text nothing in the present content uses
 *
 * Should the budget run short, the order of recording is: (a) new set phrases, (b) corrected
 * set phrases, (c) script examples and symbols, (d) sound pairs. Categories closed to new
 * recordings add nothing, and their orphans are kept: such a clip is never removed.
 */
import { audioKey } from '../../../src/contracts/dict-key';
import type { LangCode } from '../../../src/contracts/languages';
import { countCharacters } from './ledger';
import { primaryCategory, type AuthoredAudioInput, type Category, type LanguagePlan, type PlannedRequest } from './plan';

export type DeltaReason = 'new' | 'corrected' | 'voice';

export interface DeltaClip {
  lang: LangCode;
  key: string;
  text: string;
  send: string;
  category: Category;
  reason: DeltaReason;
  /** The voices still to be recorded for it. */
  voices: number[];
  /** Characters for all of those voices. */
  characters: number;
  /** Place in the order of recording (0 first). */
  order: number;
}

export interface Orphan {
  lang: LangCode;
  key: string;
  text: string;
  categories: Category[];
  voices: number[];
  /** In a category that is closed to new recordings: stays published, never removed. */
  kept: boolean;
}

export interface DeltaRequest extends PlannedRequest {
  /** Place in the order of recording (0 first). */
  order: number;
}

export interface LanguageDelta {
  lang: LangCode;
  clips: DeltaClip[];
  /** One per clip and voice, in the order of recording. */
  requests: DeltaRequest[];
  characters: number;
  orphans: Orphan[];
  /** Texts of the present content that are not recorded because their category is closed. */
  withheld: LanguagePlan['withheld'];
}

/** Where a delta clip stands in the order of recording. */
export function recordingOrder(category: Category, reason: DeltaReason): number {
  if (category === 'chunk') return reason === 'new' ? 0 : 1;
  if (category === 'symbol' || category === 'example') return 2;
  if (category === 'pair') return 3;
  return 4;
}

/** The requests of several languages as one list, in the order of recording (languages in the order given within a step). */
export function inRecordingOrder(deltas: readonly LanguageDelta[]): DeltaRequest[] {
  return deltas.flatMap((delta) => delta.requests).sort((x, y) => x.order - y.order);
}

/** Every place a text can stand in the content, with the key of the text that stands there. */
function slots(input: AuthoredAudioInput): Map<string, string> {
  const out = new Map<string, string>();
  for (const chunk of input.chunks) out.set(`chunk|${chunk.id}`, audioKey(chunk.text));
  for (const unit of input.script) {
    out.set(`symbol|${unit.id}`, audioKey(unit.symbol));
    unit.examples.forEach((example, index) => out.set(`example|${unit.id}|${index}`, audioKey(example.text)));
  }
  for (const contrast of input.sounds)
    contrast.pairs.forEach((pair, index) => {
      out.set(`pair|${contrast.id}|${index}|a`, audioKey(pair.a.text));
      out.set(`pair|${contrast.id}|${index}|b`, audioKey(pair.b.text));
    });
  return out;
}

export function planDelta(
  before: { input: AuthoredAudioInput; plan: LanguagePlan },
  after: { input: AuthoredAudioInput; plan: LanguagePlan },
  closed: readonly Category[] = [],
): LanguageDelta {
  const lang = after.plan.lang;
  const earlier = new Map(before.plan.clips.map((clip) => [clip.key, clip]));
  const was = slots(before.input);
  // key → did it take the place of a different text?
  const replaced = new Set<string>();
  for (const [slot, key] of slots(after.input)) {
    const old = was.get(slot);
    if (old !== undefined && old !== key) replaced.add(key);
  }

  const clips: DeltaClip[] = [];
  for (const clip of after.plan.clips) {
    const old = earlier.get(clip.key);
    const voices = clip.voices.filter((voice) => !old?.voices.includes(voice));
    if (voices.length === 0) continue;
    const category = primaryCategory(clip);
    if (closed.includes(category)) continue;
    const reason: DeltaReason = old ? 'voice' : replaced.has(clip.key) ? 'corrected' : 'new';
    clips.push({ lang, key: clip.key, text: clip.text, send: clip.send, category, reason, voices, characters: countCharacters(clip.send) * voices.length, order: recordingOrder(category, reason) });
  }
  // A stable sort: within one step of the order, clips stay in the order of the plan.
  clips.sort((x, y) => x.order - y.order);
  const requests: DeltaRequest[] = clips.flatMap((clip) =>
    clip.voices.map((voice) => ({ lang, key: clip.key, voice, send: clip.send, characters: countCharacters(clip.send), category: clip.category, order: clip.order })),
  );

  const present = new Set([...after.plan.clips.map((clip) => clip.key), ...after.plan.withheld.map((item) => item.key)]);
  const orphans: Orphan[] = before.plan.clips
    .filter((clip) => !present.has(clip.key))
    .map((clip) => ({ lang, key: clip.key, text: clip.text, categories: clip.categories, voices: clip.voices, kept: clip.categories.some((category) => closed.includes(category)) }));

  return { lang, clips, requests, characters: requests.reduce((n, r) => n + r.characters, 0), orphans, withheld: after.plan.withheld };
}
