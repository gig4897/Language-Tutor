/**
 * Prints what would be recorded — clips, requests and characters per language and category —
 * without touching the network.
 *
 *   pnpm exec tsx scripts/audio/plan.ts [lang ...] [--json] [--list]
 *   pnpm exec tsx scripts/audio/plan.ts [lang ...] --delta [--list]
 *
 * `--delta` prints only what this round adds to the round before (new and corrected texts, by
 * language and category, with what is already in the take cache) and what it leaves behind
 * (orphans). Run it before spending anything.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { LANG_CODES, type LangCode } from '../../src/contracts/languages';
import { CACHE_DIR, CHARACTER_CAP, LEDGER_FILE } from './lib/config';
import { CONTENT_COMMIT, RECORDED_COMMIT } from './lib/content';
import { currentDelta, currentPlan } from './lib/current';
import type { LanguageDelta } from './lib/delta';
import { Ledger } from './lib/ledger';
import { CATEGORIES, clipFile, primaryCategory, type LanguagePlan } from './lib/plan';

export function planAll(langs: readonly LangCode[] = LANG_CODES): LanguagePlan[] {
  return langs.map((lang) => currentPlan(lang).plan);
}

export function deltaAll(langs: readonly LangCode[] = LANG_CODES): LanguageDelta[] {
  return langs.map((lang) => currentDelta(lang));
}

const pad = (value: unknown, width: number): string => String(value).padStart(width);

function printDelta(langs: readonly LangCode[], list: boolean): void {
  const deltas = deltaAll(langs);
  const cached = (delta: LanguageDelta, key: string, voice: number) => existsSync(join(CACHE_DIR, 'clips', delta.lang, clipFile(key, voice)));
  if (list) {
    for (const delta of deltas) {
      for (const clip of delta.clips) console.log([delta.lang, clip.category, clip.reason, clip.voices.join(''), clip.characters, JSON.stringify(clip.send)].join('\t'));
      for (const orphan of delta.orphans) console.log([delta.lang, orphan.categories.join('+'), orphan.kept ? 'orphan-kept' : 'orphan', orphan.voices.join(''), 0, JSON.stringify(orphan.text)].join('\t'));
      for (const item of delta.withheld) console.log([delta.lang, item.category, 'withheld', '', 0, JSON.stringify(item.text)].join('\t'));
    }
    return;
  }
  console.log(`delta: content at ${CONTENT_COMMIT.slice(0, 7)} against the recording made from ${RECORDED_COMMIT.slice(0, 7)}`);
  console.log('lang  category      new  corrected  more-voices  requests  characters  in-cache  to-record(chars)');
  const sum = { requests: 0, characters: 0, pending: 0, pendingCharacters: 0, orphans: 0, removable: 0, withheld: 0 };
  for (const delta of deltas) {
    for (const category of CATEGORIES) {
      const clips = delta.clips.filter((clip) => clip.category === category);
      const requests = delta.requests.filter((request) => request.category === category);
      const pending = requests.filter((request) => !cached(delta, request.key, request.voice));
      const count = (reason: string) => clips.filter((clip) => clip.reason === reason).length;
      const characters = requests.reduce((n, r) => n + r.characters, 0);
      const pendingCharacters = pending.reduce((n, r) => n + r.characters, 0);
      console.log(
        `${delta.lang}    ${category.padEnd(10)} ${pad(count('new'), 6)} ${pad(count('corrected'), 10)} ${pad(count('voice'), 12)} ${pad(requests.length, 9)} ${pad(characters, 11)} ${pad(requests.length - pending.length, 9)}  ${pad(pending.length, 5)} (${pendingCharacters})`,
      );
      sum.requests += requests.length;
      sum.characters += characters;
      sum.pending += pending.length;
      sum.pendingCharacters += pendingCharacters;
    }
    const removable = delta.orphans.filter((orphan) => !orphan.kept);
    console.log(
      `${delta.lang}    ${'total'.padEnd(10)} ${pad(delta.clips.length, 6)} texts, ${delta.requests.length} requests, ${delta.characters} characters; ` +
        `orphans ${delta.orphans.length} (to remove ${removable.length}, kept ${delta.orphans.length - removable.length}); ` +
        `not recorded, category closed: ${delta.withheld.length}`,
    );
    sum.orphans += delta.orphans.length;
    sum.removable += removable.length;
    sum.withheld += delta.withheld.length;
  }
  const ledger = new Ledger(existsSync(LEDGER_FILE) ? LEDGER_FILE : null, { cap: CHARACTER_CAP });
  console.log(
    `all   ${sum.requests} requests, ${sum.characters} characters in the delta; ${sum.pending} requests (${sum.pendingCharacters} characters) not in the cache yet; ` +
      `orphans ${sum.orphans} (to remove ${sum.removable}); category closed ${sum.withheld}`,
  );
  console.log(`ledger ${ledger.snapshot.characters}/${CHARACTER_CAP}: ${ledger.remaining} characters left, ${ledger.remaining - sum.pendingCharacters} after first takes`);
}

function main(): void {
  const args = process.argv.slice(2);
  const langs = args.filter((a) => (LANG_CODES as readonly string[]).includes(a)) as LangCode[];
  const chosen = langs.length ? langs : LANG_CODES;
  if (args.includes('--delta')) return printDelta(chosen, args.includes('--list'));
  const plans = planAll(chosen);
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
    console.log(`${plan.lang}    ${'total'.padEnd(10)} ${String(plan.clips.length).padStart(5)} ${String(plan.requests.length).padStart(9)} ${String(plan.characters).padStart(11)}   pairs ${plan.pairs.length}; symbols not recorded alone: ${JSON.stringify(plan.symbolsSkipped)}; category closed: ${plan.withheld.length}`);
    total += plan.characters;
    requests += plan.requests.length;
  }
  console.log(`all   ${requests} requests, ${total} characters (cap ${CHARACTER_CAP})`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
