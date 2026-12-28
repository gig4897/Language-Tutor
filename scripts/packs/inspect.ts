/**
 * Read a built lexicon the way a reviewer would.
 *
 *   tsx scripts/packs/inspect.ts <lang> [from-to]        entries in a rank range (default 1-40)
 *   tsx scripts/packs/inspect.ts <lang> --find <text>    entries whose lemma, form or gloss matches
 *   tsx scripts/packs/inspect.ts <lang> --random <n>     n random entries from ranks 1,000–3,000
 *   tsx scripts/packs/inspect.ts <lang> --emoji          every entry that carries an emoji
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { zLexiconPack, type LexEntry } from '../../src/contracts/content';
import { OUT_DIR } from './lib/config';
import { seededRandom } from './lib/io';

const [lang, ...rest] = process.argv.slice(2);
if (!lang) {
  console.error('usage: tsx scripts/packs/inspect.ts <lang> [from-to | --find text | --random n | --emoji]');
  process.exit(1);
}
const pack = zLexiconPack.parse(JSON.parse(readFileSync(join(OUT_DIR, lang, 'lexicon.json'), 'utf8')));

const line = (e: LexEntry): string =>
  [
    String(e.rank).padStart(5),
    e.lemma,
    e.rom ? `(${e.rom})` : '',
    `[${e.pos}${e.gender ? ` ${e.gender}` : ''}]`,
    e.glosses.join(' · '),
    e.emoji ?? '',
    e.classifier ? `CL:${e.classifier}` : '',
    e.tags?.length ? `#${e.tags.join(',')}` : '',
    e.forms?.length ? `{${e.forms.slice(0, 6).join(' ')}${e.forms.length > 6 ? ' …' : ''}}` : '',
    e.examples?.[0] ? `“${e.examples[0].text}”${e.examples[0].rom ? ` (${e.examples[0].rom})` : ''} = ${e.examples[0].en}` : '',
  ]
    .filter(Boolean)
    .join(' ');

let shown: LexEntry[];
if (rest[0] === '--find' && rest[1]) {
  const q = rest[1].toLowerCase();
  shown = pack.entries.filter((e) => e.lemma.toLowerCase() === q || e.forms?.includes(q) || e.glosses.some((g) => g.toLowerCase() === q));
} else if (rest[0] === '--random') {
  const n = Number(rest[1] ?? 15);
  const pool = pack.entries.filter((e) => e.rank >= 1000 && e.rank <= 3000);
  const rand = seededRandom(Number(rest[2] ?? 7));
  const picks = new Set<LexEntry>();
  while (picks.size < Math.min(n, pool.length)) picks.add(pool[Math.floor(rand() * pool.length)]!);
  shown = [...picks].sort((a, b) => a.rank - b.rank);
} else if (rest[0] === '--emoji') {
  shown = pack.entries.filter((e) => e.emoji);
} else {
  const [from, to] = (rest[0] ?? '1-40').split('-').map(Number);
  shown = pack.entries.filter((e) => e.rank >= (from ?? 1) && e.rank <= (to ?? from ?? 40));
}
for (const e of shown) console.log(line(e));
console.log(`\n${shown.length} of ${pack.entries.length} entries · ${pack.lang} ${pack.version}`);
