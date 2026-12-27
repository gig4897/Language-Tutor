/**
 * "Does the learner know this item right now?" — the question the coverage checker asks.
 *
 * Calibrated conservatively, because a text that is wrongly judged comprehensible is worse
 * than one that carries a gloss too many:
 *  - an item with a memory record is as known as FSRS says it is retrievable — unless the last
 *    thing we saw was a failure or a lookup, or it has never been answered without help;
 *  - an item without one falls back on ability versus difficulty, flattened by the uncertainty
 *    of the ability estimate, and capped if the learner looked it up or it was introduced as new.
 */
import type { TextToken } from '@/contracts/activity';
import type { LearnerState } from '@/contracts/learner';
import { priorKnown, receptiveAbility } from './ability';
import { retrievability } from './memory';
import { DAY_MS, KNOWN_THRESHOLD, P_CAP_DOUBT, P_CAP_LOOKED_UP, P_CAP_UNVERIFIED } from './params';
import { isOwnSource } from './reduce';
import { engineItem } from './state';

export function pKnown(state: LearnerState, itemId: string, b: number, now: number): number {
  const found = state.items.get(itemId);
  if (found) {
    const item = engineItem(found);
    if (item.stability > 0) {
      let p = retrievability(item.stability, (now - item.memAt) / DAY_MS);
      if (item.doubt) p = Math.min(p, P_CAP_DOUBT);
      else if (item.successes === 0) p = Math.min(p, P_CAP_UNVERIFIED);
      return p;
    }
    const { theta, sigma } = receptiveAbility(state.abilities);
    const prior = priorKnown(theta, sigma, Number.isFinite(b) ? b : item.b);
    if (item.doubt || item.lookups > 0 || isOwnSource(item.source))
      return Math.min(prior, P_CAP_LOOKED_UP);
    return Math.min(prior, P_CAP_UNVERIFIED);
  }
  if (!Number.isFinite(b)) return 0;
  const { theta, sigma } = receptiveAbility(state.abilities);
  return priorKnown(theta, sigma, b);
}

export function isKnown(state: LearnerState, itemId: string, b: number, now: number): boolean {
  return pKnown(state, itemId, b, now) >= KNOWN_THRESHOLD;
}

/**
 * Share of word tokens that are known. Glossed new items are left out of the count entirely
 * (rule 2 is about UNglossed text). A text with no countable words has coverage 1.
 */
export function coverage(tokens: TextToken[]): number {
  let words = 0;
  let known = 0;
  for (const token of tokens) {
    if (!token.isWord || token.isNew) continue;
    words++;
    if (token.known) known++;
  }
  return words === 0 ? 1 : known / words;
}
