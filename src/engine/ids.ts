/** Item-id helpers. Ids look like `lex:es:comer|verb`, `gram:es:ser-vs-estar`, `script:hi:ka` … */
import { fnv1a32 } from '@/contracts/dict-key';
import { isLangCode, type LangCode } from '@/contracts/languages';
import type { ItemKind } from '@/contracts/learner';

const KINDS: readonly ItemKind[] = ['lex', 'gram', 'script', 'sound', 'chunk', 'slang'];

/** Kind of an item, from its id prefix. Unknown prefixes are treated as words. */
export function itemKindOf(itemId: string): ItemKind {
  const prefix = itemId.slice(0, itemId.indexOf(':'));
  return (KINDS as readonly string[]).includes(prefix) ? (prefix as ItemKind) : 'lex';
}

/** Language segment of an item id, if it has a valid one. */
export function itemLangOf(itemId: string): LangCode | null {
  const first = itemId.indexOf(':');
  if (first < 0) return null;
  const second = itemId.indexOf(':', first + 1);
  if (second < 0) return null;
  const code = itemId.slice(first + 1, second);
  return isLangCode(code) ? code : null;
}

/** Items that go through sentence-based reviews (as opposed to script and perception drills). */
export function isReviewKind(kind: ItemKind): boolean {
  return kind === 'lex' || kind === 'chunk' || kind === 'gram' || kind === 'slang';
}

/**
 * A stable id for one of the learner's own errors that could not be matched to a pack item, so
 * that "errors become scheduled items" (rule 7). Deterministic in the corrected form: the same
 * correction made twice maps to the same item.
 */
export function errorItemId(lang: LangCode, corrected: string): string {
  const key = corrected.normalize('NFC').trim().toLowerCase();
  return `chunk:${lang}:err-${fnv1a32(key).toString(36)}`;
}

export function isErrorItemId(itemId: string): boolean {
  return /^chunk:[a-z]{2}:err-[a-z0-9]+$/.test(itemId);
}

/**
 * The key of one way of playing a task in `LearnerState.seenVariations`: `<taskId>#<variationId>`,
 * and `<taskId>#` for the base scenario.
 */
export function variationKey(taskId: string, variationId?: string | null): string {
  return `${taskId}#${variationId ?? ''}`;
}

/** Small deterministic hash → [0, 1). Used for stable, learner-independent tie-breaking. */
export function hash01(text: string): number {
  return fnv1a32(text) / 0x1_0000_0000;
}
