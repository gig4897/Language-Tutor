/**
 * Rule 10: romanisation is a per-item fading scaffold — shown at first, on tap after about
 * five exposures, gone at mastery — unless the learner asked for it to stay (accessibility).
 */
import { LANGUAGES, type LangCode } from '@/contracts/languages';
import type { A11yPrefs, ItemState } from '@/contracts/learner';
import { ROMANIZATION_ITEM_EXPOSURES } from './params';

export function romanizationFor(
  lang: LangCode,
  item: Pick<ItemState, 'encounters' | 'stage'> | undefined,
  a11y?: Pick<A11yPrefs, 'alwaysRomanize'>,
): 'shown' | 'on-tap' | 'off' {
  if (LANGUAGES[lang].romanization === 'none') return 'off';
  if (a11y?.alwaysRomanize) return 'shown';
  if (!item || item.encounters < ROMANIZATION_ITEM_EXPOSURES) return 'shown';
  return item.stage === 'known' ? 'off' : 'on-tap';
}
