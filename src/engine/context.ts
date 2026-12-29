/**
 * The compact description of the learner handed to the model so it can pitch its language:
 * "knows roughly the N most frequent words, plus these, minus those".
 */
import type { LearnerContext } from '@/contracts/activity';
import type { LexEntry } from '@/contracts/content';
import { scoreToCefr } from '@/contracts/difficulty';
import { CEFR_LEVELS } from '@/contracts/languages';
import type { LearnerError, LearnerState, Profile } from '@/contracts/learner';
import { overallLevel } from './ability';
import { isKnown } from './known';
import {
  CONTEXT_BAND_KNOWN_SHARE,
  CONTEXT_MAX_KNOWN_EXTRA,
  CONTEXT_MAX_UNKNOWN_IN_BAND,
  CONTEXT_RECENT_ERRORS,
} from './params';
import { extrasOf } from './state';

const sortedCache = new WeakMap<LexEntry[], LexEntry[]>();

/** Lexicon in frequency order (cached per lexicon array). */
export function byRank(lexicon: LexEntry[]): LexEntry[] {
  let sorted = sortedCache.get(lexicon);
  if (!sorted) {
    sorted = [...lexicon].sort(
      (a, b) => a.rank - b.rank || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    sortedCache.set(lexicon, sorted);
  }
  return sorted;
}

/** "A2 (working towards B1)" — the label given to the model. */
export function cefrLabel(level: number): string {
  const { cefr } = scoreToCefr(level * 100);
  if (cefr === 'pre-A1') return 'pre-A1 (beginner, working towards A1)';
  const next = CEFR_LEVELS[CEFR_LEVELS.indexOf(cefr) + 1];
  return next ? `${cefr} (working towards ${next})` : cefr;
}

export function learnerContext(
  state: LearnerState,
  profile: Profile,
  lexicon: LexEntry[],
): LearnerContext {
  const now = extrasOf(state).asOf;
  const level = overallLevel(state.abilities);
  const sorted = byRank(lexicon);

  // Largest frequency band of which the learner knows at least CONTEXT_BAND_KNOWN_SHARE.
  const known: boolean[] = new Array(sorted.length);
  let running = 0;
  let bandEnd = -1;
  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i]!;
    known[i] = isKnown(state, entry.id, entry.b, now);
    if (known[i]) running++;
    if (known[i] && running / (i + 1) >= CONTEXT_BAND_KNOWN_SHARE) bandEnd = i;
  }
  const knownTopRank = bandEnd >= 0 ? sorted[bandEnd]!.rank : 0;

  const unknownInBand: string[] = [];
  for (let i = 0; i <= bandEnd && unknownInBand.length < CONTEXT_MAX_UNKNOWN_IN_BAND; i++) {
    if (!known[i]) unknownInBand.push(sorted[i]!.lemma);
  }

  const lemmaById = new Map<string, LexEntry>();
  for (const entry of sorted) lemmaById.set(entry.id, entry);
  const extras: Array<{ text: string; seen: number }> = [];
  const grammarSeen: Array<{ id: string; at: number }> = [];
  for (const item of state.items.values()) {
    if (item.kind === 'gram') {
      grammarSeen.push({ id: item.itemId, at: item.introducedAt });
      continue;
    }
    if (item.kind !== 'lex' && item.kind !== 'chunk' && item.kind !== 'slang') continue;
    const entry = lemmaById.get(item.itemId);
    if (entry && entry.rank <= knownTopRank) continue;
    const text = entry ? entry.lemma : item.snapshot?.text;
    if (!text) continue;
    if (isKnown(state, item.itemId, item.b, now)) extras.push({ text, seen: item.lastSeenAt });
  }
  extras.sort((a, b) => b.seen - a.seen || (a.text < b.text ? -1 : a.text > b.text ? 1 : 0));
  grammarSeen.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));

  const recentErrors: LearnerError[] = [];
  for (
    let i = state.errors.length - 1;
    i >= 0 && recentErrors.length < CONTEXT_RECENT_ERRORS;
    i--
  ) {
    const error = state.errors[i]!;
    if (error.repaired === 0) recentErrors.push(error);
  }

  return {
    lang: state.lang,
    level: Math.round(level * 100) / 100,
    cefrLabel: cefrLabel(level),
    reason: profile.reason,
    interests: profile.interests,
    knownTopRank,
    knownExtra: [...new Set(extras.map((e) => e.text))].slice(0, CONTEXT_MAX_KNOWN_EXTRA),
    unknownInBand,
    grammarSeen: grammarSeen.map((g) => g.id),
    recentErrors,
  };
}
