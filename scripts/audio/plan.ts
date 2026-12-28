/**
 * Prints what would be recorded — clips, requests and characters per language and category —
 * without touching the network.
 *
 *   pnpm exec tsx scripts/audio/plan.ts [lang ...] [--json] [--list]
 */
import { LANG_CODES, type LangCode } from '../../src/contracts/languages';
import { AUDIO_CONFIG, CHARACTER_CAP } from './lib/config';
import { loadAuthored } from './lib/content';
import { CATEGORIES, planLanguage, primaryCategory, type LanguagePlan } from './lib/plan';

export function planAll(langs: readonly LangCode[] = LANG_CODES): LanguagePlan[] {
  return langs.map((lang) => planLanguage(lang, loadAuthored(lang), AUDIO_CONFIG[lang].voices));
}

function main(): void {
  const args = process.argv.slice(2);
  const langs = args.filter((a) => (LANG_CODES as readonly string[]).includes(a)) as LangCode[];
  const plans = planAll(langs.length ? langs : LANG_CODES);
  if (args.includes('--json')) {
    console.log(JSON.stringify(plans.map(({ clips, requests, ...rest }) => ({ ...rest, clips: clips.length, requests: requests.length })), null, 2));
    return;
  }
  if (args.includes('--list')) {
    for (const plan of plans) for (const clip of plan.clips) console.log([plan.lang, primaryCategory(clip), clip.voices.join(''), clip.variety ?? '', JSON.stringify(clip.send)].join('\t'));
    return;
  }
  let total = 0;
  let requests = 0;
  console.log('lang  category    clips  requests  characters');
  for (const plan of plans) {
    for (const category of CATEGORIES) {
      const c = plan.byCategory[category];
      console.log(`${plan.lang}    ${category.padEnd(10)} ${String(c.clips).padStart(5)} ${String(c.requests).padStart(9)} ${String(c.characters).padStart(11)}`);
    }
    console.log(`${plan.lang}    ${'total'.padEnd(10)} ${String(plan.clips.length).padStart(5)} ${String(plan.requests.length).padStart(9)} ${String(plan.characters).padStart(11)}   pairs ${plan.pairs.length}; symbols not recorded alone: ${JSON.stringify(plan.symbolsSkipped)}`);
    total += plan.characters;
    requests += plan.requests.length;
  }
  console.log(`all   ${requests} requests, ${total} characters (cap ${CHARACTER_CAP})`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
