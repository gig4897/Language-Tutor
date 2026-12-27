/**
 * Sample data for the gallery, the placeholder screens and the in-memory services.
 * It is typed against the contracts, so it doubles as a worked example of their shapes.
 * Nothing here is shown to learners once the real modules are wired in.
 */
import type {
  CultureNote,
  DictEntry,
  FluencyPoint,
  FluencySummary,
  LangCode,
  Sentence,
  SlangEntry,
  StrandBalance,
  TextToken,
  WeekProgress,
} from '@/contracts';
import type { FigureImage } from '../language/ImageFigure';

type Spec = string | [surface: string, gloss: string, options?: { rom?: string; state?: 'known' | 'new' | 'glossed'; pos?: string }];

/** Build a Sentence from a compact spec: plain strings are punctuation / spaces, tuples are words. */
export function sentence(lang: LangCode, en: string, specs: Spec[], extra: { rom?: string; speaker?: string } = {}): Sentence {
  const tokens: TextToken[] = specs.map((spec) => {
    if (typeof spec === 'string') return { surface: spec, isWord: false, itemIds: [], known: true, isNew: false };
    const [surface, gloss, options = {}] = spec;
    const state = options.state ?? 'known';
    return {
      surface,
      isWord: true,
      itemIds: [`lex:${lang}:${surface.toLocaleLowerCase()}|${options.pos ?? 'other'}`],
      rom: options.rom,
      gloss,
      known: state === 'known',
      isNew: state === 'new',
    };
  });
  return { text: tokens.map((t) => t.surface).join(''), en, tokens, ...extra };
}

export const SAMPLE_SENTENCES: Record<LangCode, Sentence[]> = {
  zh: [
    sentence(
      'zh',
      'I would like a cup of coffee.',
      [
        ['我', 'I; me', { rom: 'wǒ', pos: 'pron' }],
        ['想', 'would like to; to want', { rom: 'xiǎng', pos: 'verb' }],
        ['喝', 'to drink', { rom: 'hē', pos: 'verb' }],
        ['一', 'one', { rom: 'yì', pos: 'num' }],
        ['杯', 'cup (measure word for drinks)', { rom: 'bēi', pos: 'classifier', state: 'glossed' }],
        ['咖啡', 'coffee', { rom: 'kāfēi', pos: 'noun', state: 'new' }],
        '。',
      ],
      { rom: 'Wǒ xiǎng hē yì bēi kāfēi.' },
    ),
    sentence(
      'zh',
      "The weather is lovely today — let's go to the park.",
      [
        ['今天', 'today', { rom: 'jīntiān', pos: 'noun' }],
        ['天气', 'weather', { rom: 'tiānqì', pos: 'noun' }],
        ['很', 'very (often just links to an adjective)', { rom: 'hěn', pos: 'adv' }],
        ['好', 'good', { rom: 'hǎo', pos: 'adj' }],
        '，',
        ['我们', 'we; us', { rom: 'wǒmen', pos: 'pron' }],
        ['去', 'to go', { rom: 'qù', pos: 'verb' }],
        ['公园', 'park', { rom: 'gōngyuán', pos: 'noun', state: 'new' }],
        ['吧', 'particle: makes a suggestion', { rom: 'ba', pos: 'part', state: 'glossed' }],
        '。',
      ],
      { rom: 'Jīntiān tiānqì hěn hǎo, wǒmen qù gōngyuán ba.' },
    ),
  ],
  ar: [
    sentence(
      'ar',
      'I would like a coffee, please.',
      [
        ['أُرِيدُ', 'I want; I would like', { rom: 'urīdu', pos: 'verb' }],
        ' ',
        ['قَهْوَةً', 'coffee', { rom: 'qahwatan', pos: 'noun', state: 'new' }],
        ' ',
        ['مِنْ', 'from', { rom: 'min', pos: 'prep' }],
        ' ',
        ['فَضْلِكَ', 'your kindness — "min faḍlika" means please', { rom: 'faḍlika', pos: 'noun', state: 'glossed' }],
        '.',
      ],
      { rom: 'urīdu qahwatan min faḍlika.' },
    ),
    sentence(
      'ar',
      'The market is close to the house.',
      [
        ['السُّوقُ', 'the market', { rom: 'as-sūqu', pos: 'noun', state: 'new' }],
        ' ',
        ['قَرِيبٌ', 'near; close', { rom: 'qarībun', pos: 'adj' }],
        ' ',
        ['مِنَ', 'from; to (after "near")', { rom: 'mina', pos: 'prep' }],
        ' ',
        ['البَيْتِ', 'the house', { rom: 'l-bayti', pos: 'noun' }],
        '.',
      ],
      { rom: 'as-sūqu qarībun mina l-bayti.' },
    ),
    sentence(
      'ar',
      'I want a coffee, please. (Egyptian)',
      [
        ['عايز', 'wanting; I want (said by a man)', { rom: 'ʿāyiz', pos: 'adj', state: 'glossed' }],
        ' ',
        ['قهوة', 'coffee — the q is a glottal stop in Cairo', { rom: 'ʾahwa', pos: 'noun' }],
        '، ',
        ['لو', 'if', { rom: 'law', pos: 'conj' }],
        ' ',
        ['سمحت', 'you allowed — "law samaḥt" means please', { rom: 'samaḥt', pos: 'verb', state: 'new' }],
        '.',
      ],
      { rom: 'ʿāyiz ʾahwa, law samaḥt.' },
    ),
  ],
  hi: [
    sentence(
      'hi',
      'I would like a cup of tea.',
      [
        ['मुझे', 'to me', { rom: 'mujhe', pos: 'pron' }],
        ' ',
        ['एक', 'one; a', { rom: 'ek', pos: 'num' }],
        ' ',
        ['कप', 'cup', { rom: 'kap', pos: 'noun' }],
        ' ',
        ['चाय', 'tea', { rom: 'chāy', pos: 'noun', state: 'new' }],
        ' ',
        ['चाहिए', 'is wanted; is needed', { rom: 'chāhie', pos: 'verb', state: 'glossed' }],
        '।',
      ],
      { rom: 'mujhe ek kap chāy chāhie.' },
    ),
  ],
  es: [
    sentence('es', 'Could I have a coffee with milk, please?', [
      '¿',
      ['Me', 'to me', { pos: 'pron' }],
      ' ',
      ['das', 'you give (dar)', { pos: 'verb', state: 'glossed' }],
      ' ',
      ['un', 'a; one', { pos: 'det' }],
      ' ',
      ['café', 'coffee', { pos: 'noun' }],
      ' ',
      ['con', 'with', { pos: 'prep' }],
      ' ',
      ['leche', 'milk', { pos: 'noun', state: 'new' }],
      ', ',
      ['por', 'for; by', { pos: 'prep' }],
      ' ',
      ['favor', 'favour — "por favor" means please', { pos: 'noun' }],
      '?',
    ]),
    sentence('es', 'The bakery opens at seven in the morning.', [
      ['La', 'the', { pos: 'det' }],
      ' ',
      ['panadería', 'bakery', { pos: 'noun', state: 'new' }],
      ' ',
      ['abre', 'opens (abrir)', { pos: 'verb' }],
      ' ',
      ['a', 'at; to', { pos: 'prep' }],
      ' ',
      ['las', 'the', { pos: 'det' }],
      ' ',
      ['siete', 'seven', { pos: 'num' }],
      ' ',
      ['de', 'of; from', { pos: 'prep' }],
      ' ',
      ['la', 'the', { pos: 'det' }],
      ' ',
      ['mañana', 'morning; tomorrow', { pos: 'noun', state: 'glossed' }],
      '.',
    ]),
  ],
  fr: [
    sentence('fr', 'I would like a coffee, please.', [
      ['Je', 'I', { pos: 'pron' }],
      ' ',
      ['voudrais', 'would like (vouloir)', { pos: 'verb', state: 'glossed' }],
      ' ',
      ['un', 'a; one', { pos: 'det' }],
      ' ',
      ['café', 'coffee', { pos: 'noun', state: 'new' }],
      ', ',
      ["s'il", 'if it', { pos: 'conj' }],
      ' ',
      ['vous', 'you (polite or plural)', { pos: 'pron' }],
      ' ',
      ['plaît', 'pleases — "s\'il vous plaît" means please', { pos: 'verb' }],
      '.',
    ]),
  ],
  bn: [
    sentence(
      'bn',
      'I want a cup of tea.',
      [
        ['আমি', 'I', { rom: 'āmi', pos: 'pron' }],
        ' ',
        ['এক', 'one; a', { rom: 'ek', pos: 'num' }],
        ' ',
        ['কাপ', 'cup', { rom: 'kāp', pos: 'noun' }],
        ' ',
        ['চা', 'tea', { rom: 'chā', pos: 'noun', state: 'new' }],
        ' ',
        ['চাই', '(I) want', { rom: 'chāi', pos: 'verb', state: 'glossed' }],
        '।',
      ],
      { rom: 'āmi ek kāp chā chāi.' },
    ),
  ],
  pt: [
    sentence('pt', 'I would like a little coffee, please.', [
      ['Eu', 'I', { pos: 'pron' }],
      ' ',
      ['queria', 'would like; wanted (querer)', { pos: 'verb', state: 'glossed' }],
      ' ',
      ['um', 'a; one', { pos: 'det' }],
      ' ',
      ['cafezinho', 'a small coffee — the everyday Brazilian espresso', { pos: 'noun', state: 'new' }],
      ', ',
      ['por', 'for; by', { pos: 'prep' }],
      ' ',
      ['favor', 'favour — "por favor" means please', { pos: 'noun' }],
      '.',
    ]),
  ],
};

/** The first sample sentence of a language (every language has at least one). */
export function sampleSentence(lang: LangCode, index = 0): Sentence {
  const list = SAMPLE_SENTENCES[lang];
  return list[index % list.length]!;
}

/* ───────────────────────────── fluency ───────────────────────────── */

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Twelve weeks of believable history ending on `endDay`: a steady rise, a plateau, a nine-day
 * break (no points; the band is wider on return and the mean has not moved), then a new peak
 * followed by a small dip — so the chart shows the peak marker, the band and a gap.
 */
export function sampleHistory(endDay = '2026-12-27', days = 84): FluencyPoint[] {
  const DAY = 86_400_000;
  const [y, m, d] = endDay.split('-').map(Number);
  const end = Date.UTC(y ?? 2026, (m ?? 12) - 1, d ?? 27);
  const points: FluencyPoint[] = [];
  let seed = 7;
  const noise = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647 - 0.5;
  };
  for (let i = 0; i < days; i++) {
    const t = i / (days - 1);
    if (i >= 46 && i <= 54) continue; // the break
    let score = 118 + 62 * Math.pow(t, 0.85);
    if (i > 28 && i < 46) score -= (i - 28) * 0.45; // plateau
    if (i > 54) score -= 6 - Math.min(6, (i - 54) * 0.5); // nothing lost on return, then growth resumes
    if (i >= 70 && i <= 76) score += 9 - Math.abs(i - 73) * 2.2; // the peak
    score += noise() * 0.5;
    const afterBreak = i > 54 ? Math.max(0, 1 - (i - 55) / 12) : 0;
    const half = 9 + 9 * afterBreak + 7 * (1 - Math.min(1, i / 20)) + Math.abs(noise());
    const rounded = Math.round(score * 10) / 10;
    points.push({ day: isoDay(end - (days - 1 - i) * DAY), score: rounded, lo: Math.round((rounded - half) * 10) / 10, hi: Math.round((rounded + half) * 10) / 10 });
  }
  return points;
}

export function sampleFluency(endDay = '2026-12-27'): FluencySummary {
  const history = sampleHistory(endDay);
  const last = history[history.length - 1]!;
  const peak = Math.max(...history.map((p) => p.score));
  const now = Date.UTC(2026, 11, 27);
  const skill = (theta: number, sigma: number, n: number) => ({ theta, sigma, n, updatedAt: now });
  return {
    score: last.score,
    lo: last.lo,
    hi: last.hi,
    peak,
    cefr: 'A1',
    levelProgress: (last.score - 100) / 100,
    bySkill: { listening: skill(1.92, 0.14, 310), speaking: skill(1.61, 0.22, 96), reading: skill(2.04, 0.12, 402), writing: skill(1.7, 0.2, 121) },
    history,
    wordsKnown: 412,
    vocabEstimate: { value: 640, lo: 520, hi: 780 },
    studyMs: 31.5 * 3_600_000,
    hoursToNext: { lo: 9, hi: 16 },
  };
}

export const SAMPLE_STRANDS: StrandBalance = {
  ms: { input: 68 * 60_000, output: 34 * 60_000, language: 62 * 60_000, fluency: 48 * 60_000 },
  share: { input: 0.32, output: 0.16, language: 0.29, fluency: 0.23 },
  mostNeeded: 'output',
};

export const SAMPLE_WEEK: WeekProgress = {
  daysThisWeek: 4,
  goalDays: 5,
  days: ['2026-12-21', '2026-12-22', '2026-12-24', '2026-12-26'],
};

/* ───────────────────────────── culture, slang, dictionary, images ───────────────────────────── */

export const SAMPLE_SLANG: SlangEntry = {
  id: 'slang:es:que-padre',
  term: '¡Qué padre!',
  meaning: 'How cool! — said when something is great or impressive.',
  literal: 'What a father!',
  register: 'colloquial',
  offensiveness: 0,
  regions: ['MX'],
  usage: 'Everyday Mexican Spanish among friends and family. Understood elsewhere, but it marks you as having learned Mexican Spanish.',
  example: { text: '¿Vas a Oaxaca? ¡Qué padre!', en: "You're going to Oaxaca? How cool!" },
  origin: 'In Mexico "padre" works as an adjective meaning great.',
  sources: ['https://dle.rae.es/padre', 'https://www.asale.org/damer/padre'],
  asOf: '2026-11-18',
  reviewBy: '2027-11-18',
  minCefr: 'A2',
};

export const SAMPLE_CULTURE: CultureNote = {
  id: 'cult:es:sobremesa',
  kind: 'custom',
  title: 'Sobremesa',
  en: 'In Spain and much of Latin America, people stay at the table talking long after a meal has ended. The time has its own name, sobremesa, and leaving straight after eating can seem abrupt.',
  region: { country: 'MX' },
  minCefr: 'A2',
  keyTerms: [{ text: 'la sobremesa', en: 'the time spent talking at the table after a meal' }],
  sources: ['https://dle.rae.es/sobremesa'],
  asOf: '2026-11-18',
};

export const SAMPLE_DICT: DictEntry[] = [
  { headword: 'leche', pos: 'noun', glosses: ['milk'], gender: 'f', ipa: '/ˈle.tʃe/', rank: 612 },
  { headword: 'panadería', pos: 'noun', glosses: ['bakery', "baker's shop"], gender: 'f', ipa: '/pa.na.ðeˈɾi.a/', rank: 3410 },
  { headword: 'mañana', pos: 'noun', glosses: ['morning'], gender: 'f', ipa: '/maˈɲa.na/', rank: 148 },
  { headword: 'mañana', pos: 'adv', glosses: ['tomorrow'], ipa: '/maˈɲa.na/', rank: 148 },
  { headword: 'padre', pos: 'adj', glosses: ['great, cool'], tags: ['colloquial', 'Mexico'], rank: 310 },
];

/** A drawn stand-in for a photograph, so layouts can be judged before the image pack exists. */
function placeholderScene(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6dfb4"/><stop offset="0.6" stop-color="#f3c98b"/><stop offset="1" stop-color="#e9a86a"/></linearGradient></defs>
<rect width="1200" height="800" fill="url(#s)"/>
<circle cx="880" cy="250" r="90" fill="#fbf1d9" opacity="0.9"/>
<path d="M0 520 C200 430 340 470 520 500 S 900 420 1200 480 V800 H0Z" fill="#b9673f"/>
<path d="M0 600 C260 520 420 590 640 600 S 1000 540 1200 590 V800 H0Z" fill="#8e4a2c"/>
<path d="M0 690 C300 640 520 700 760 690 S 1060 660 1200 680 V800 H0Z" fill="#0e5f56"/>
<g fill="#1c1b19" opacity="0.8"><rect x="210" y="500" width="70" height="120" rx="4"/><rect x="300" y="470" width="90" height="150" rx="4"/><rect x="410" y="520" width="60" height="100" rx="4"/></g>
<g fill="#fbf7f0" opacity="0.85"><rect x="228" y="520" width="14" height="20"/><rect x="252" y="520" width="14" height="20"/><rect x="322" y="495" width="16" height="24"/><rect x="352" y="495" width="16" height="24"/><rect x="426" y="540" width="12" height="18"/></g>
</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const SAMPLE_IMAGE_SRC = placeholderScene();

export const SAMPLE_IMAGE: FigureImage = {
  file: 'media/es/sample-placeholder.webp',
  width: 1200,
  height: 800,
  alt: 'A drawn placeholder: low buildings in front of terracotta hills at sunset.',
  caption: 'Placeholder artwork — real, verified photographs arrive with the image pack.',
  author: 'drawn in code — not a photograph',
  license: 'CC0',
  sourceUrl: '/__gallery#language',
  country: 'MX',
  place: 'Sample',
};
