/**
 * Test helpers for the dictionary and lens screens: fake services with a small real-looking
 * pack, the real engine (so events → learner state is the genuine article), and a render
 * helper with the providers a screen expects. Tests only — nothing here ships.
 */
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { vi } from 'vitest';
import type { DictEntry, LangCode, LearnEvent, LensResult, LexEntry, ModelCapabilities, NewEvent, PackManifest, Sentence, SlangEntry, TextToken, Tutor, TutorModel } from '@/contracts';
import { createMemoryContentRepo, makeLexEntry } from '@/content';
import { createEngine } from '@/engine';
import { A11yProvider, ToastProvider } from '@/ui';
import { createSampleServices } from '../../sample/services';
import { ServicesProvider } from '../../services';
import type { Services } from '../../services';

export const FR_LEXICON: LexEntry[] = [
  makeLexEntry('fr', 'le', 'det', 1, ['the'], { ipa: '/lə/', forms: ['la', 'les', "l'"] }),
  makeLexEntry('fr', 'manger', 'verb', 240, ['to eat'], { ipa: '/mɑ̃.ʒe/', forms: ['mange', 'mangeons', 'mangé'] }),
  makeLexEntry('fr', 'pomme', 'noun', 1703, ['apple', 'potato'], {
    ipa: '/pɔm/',
    gender: 'f',
    forms: ['pommes'],
    emoji: '🍎',
    examples: [
      { text: 'Je mange une pomme.', en: 'I am eating an apple.', source: 'tatoeba' },
      { text: 'Elle coupa la pomme en deux.', en: 'She cut the apple in two.', source: 'tatoeba' },
    ],
  }),
  makeLexEntry('fr', 'pompier', 'noun', 3100, ['firefighter'], { gender: 'm' }),
  makeLexEntry('fr', 'pompe', 'noun', 4200, ['pump'], { gender: 'f' }),
  makeLexEntry('fr', 'pain', 'noun', 900, ['bread'], { gender: 'm', emoji: '🍞' }),
  makeLexEntry('fr', 'merde', 'noun', 800, ['shit'], { gender: 'f', tags: ['vulgar'] }),
  makeLexEntry('fr', 'meuf', 'noun', 2100, ['woman', 'girlfriend'], { gender: 'f', tags: ['slang'] }),
];

export const FR_WIDER: DictEntry[] = [
  { headword: 'boulangerie', pos: 'noun', glosses: ['bakery'], gender: 'f', ipa: '/bu.lɑ̃ʒ.ʁi/' },
  { headword: 'saucer', pos: 'verb', glosses: ['to mop up the sauce'] },
  { headword: 'sauce', pos: 'verb', glosses: ['to mop up the sauce'], formOf: 'saucer' },
];

export const FR_SLANG: SlangEntry[] = [
  {
    id: 'slang:fr:meuf',
    term: 'meuf',
    meaning: 'woman, girl; girlfriend',
    literal: 'verlan of “femme”',
    register: 'slang',
    offensiveness: 1,
    regions: ['FR', 'BE'],
    usage: 'Everyday among friends. Not for formal situations.',
    example: { text: "C'est ma meuf.", en: 'She is my girlfriend.' },
    firstSeen: '1980s',
    origin: 'Back-slang (verlan) of femme.',
    sources: ['https://fr.wiktionary.org/wiki/meuf', 'https://dictionnaire.lerobert.com/definition/meuf'],
    asOf: '2026-12-01',
    reviewBy: '2099-01-01',
    minCefr: 'A2',
  },
  {
    id: 'slang:fr:avoir-le-seum',
    term: 'avoir le seum',
    meaning: 'to be gutted, bitter',
    register: 'slang',
    offensiveness: 0,
    regions: ['FR'],
    usage: 'Said when something has annoyed or disappointed you.',
    example: { text: "J'ai le seum.", en: 'I am gutted.' },
    sources: ['https://fr.wiktionary.org/wiki/avoir_le_seum', 'https://www.larousse.fr/'],
    asOf: '2026-12-01',
    reviewBy: '2099-01-01',
    minCefr: 'B1',
  },
  {
    id: 'slang:fr:charo',
    term: 'charo',
    meaning: 'a womaniser',
    register: 'slang',
    offensiveness: 2,
    regions: ['FR'],
    usage: 'Insulting. Heard among young people; do not say it to someone.',
    example: { text: "C'est un charo.", en: 'He is a womaniser.' },
    sources: ['https://fr.wiktionary.org/wiki/charo', 'https://www.lemonde.fr/'],
    asOf: '2026-12-01',
    reviewBy: '2099-01-01',
    minCefr: 'B2',
  },
];

export const AR_LEXICON: LexEntry[] = [makeLexEntry('ar', 'كِتَاب', 'noun', 420, ['book'], { rom: 'kitāb', gender: 'm', tags: ['msa'] })];
export const ZH_LEXICON: LexEntry[] = [makeLexEntry('zh', '苹果', 'noun', 2482, ['apple'], { rom: 'píngguǒ', classifier: '个', emoji: '🍎' })];

export const FR_MANIFEST: PackManifest = {
  lang: 'fr',
  version: 'test',
  generatedAt: '2026-12-27T00:00:00Z',
  lexicon: { file: 'lexicon.json', entries: FR_LEXICON.length },
  dict: { shards: 1, dir: 'dict', entries: FR_WIDER.length },
  authored: {},
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  attribution: '/packs/ATTRIBUTION.md',
  sources: [{ name: 'English Wiktionary (French entries)', url: 'https://kaikki.org/dictionary/French/index.html', license: 'CC BY-SA 4.0', retrieved: '2026-12-27' }],
};

const VISION: ModelCapabilities = { jsonSchema: true, jsonMode: true, vision: true, streaming: true, probedAt: 1 };

export function fakeModel(overrides: Partial<ModelCapabilities> = {}, label = 'Test model'): TutorModel {
  return {
    connectionId: 'test',
    label,
    capabilities: { ...VISION, ...overrides },
    generateText: async () => '',
    // eslint-disable-next-line require-yield
    streamText: async function* () {
      return;
    },
    generateObject: async () => {
      throw new Error('not scripted');
    },
  };
}

export interface TestServices extends Services {
  /** Every event appended so far (envelope stripped of ids for easy matching is up to the test). */
  log(): Promise<LearnEvent[]>;
  lens: ReturnType<typeof vi.fn<Tutor['lens']>>;
  explain: ReturnType<typeof vi.fn<Tutor['explain']>>;
}

export interface TestServicesOptions {
  /** The connected model, or null for none (the default). */
  model?: TutorModel | null;
  /** Events already in the log (ids and envelope are filled in). */
  seed?: NewEvent[];
  manifest?: PackManifest | null;
}

/** Split text into tokens and resolve each word against a lexicon — a stand-in for the tutor's annotator. */
export function annotateWith(lexicon: readonly LexEntry[], text: string, en = '', known: (id: string) => boolean = () => false): Sentence {
  const tokens: TextToken[] = (text.match(/[\p{L}\p{M}\p{N}'’]+|[^\p{L}\p{M}\p{N}'’]+/gu) ?? []).map((surface) => {
    const isWord = /[\p{L}\p{N}]/u.test(surface);
    const key = surface.toLocaleLowerCase();
    const entry = isWord ? lexicon.find((candidate) => candidate.lemma === key || candidate.forms?.includes(key)) : undefined;
    return { surface, isWord, itemIds: entry ? [entry.id] : [], gloss: entry?.glosses[0], rom: entry?.rom, known: entry ? known(entry.id) : false, isNew: false };
  });
  return { text, en, tokens };
}

export async function createTestServices(options: TestServicesOptions = {}): Promise<TestServices> {
  const base = createSampleServices();
  const engine = createEngine({ timeZone: 'UTC' });
  const lexicons: Partial<Record<LangCode, LexEntry[]>> = { fr: FR_LEXICON, ar: AR_LEXICON, zh: ZH_LEXICON };
  const repo = createMemoryContentRepo({
    fr: { lexicon: FR_LEXICON, dict: FR_WIDER, slang: FR_SLANG },
    ar: { lexicon: AR_LEXICON },
    zh: { lexicon: ZH_LEXICON },
  });
  const content = { ...repo, manifest: async (lang: LangCode) => (lang === 'fr' ? (options.manifest === undefined ? FR_MANIFEST : options.manifest) : null) };
  const model = options.model ?? null;
  const lens = vi.fn<Tutor['lens']>(async ({ mode }): Promise<LensResult> => ({ mode, lines: [], candidates: [], via: 'vision-model' }));
  const explain = vi.fn<Tutor['explain']>(async () => ({ answer: 'Use it before a noun.', grammarIds: [], grounded: false }));
  const tutor: Tutor = {
    ...base.tutor,
    lens,
    explain,
    annotate: async (lang, text, state, en) =>
      annotateWith(lexicons[lang] ?? [], text, en, (id) => {
        const item = state.items.get(id);
        return item ? item.stage === 'known' : false;
      }),
  };
  const models = {
    ...base.models,
    active: async () => model,
    list: async () =>
      model ? [{ id: 'test', preset: 'custom', protocol: 'openai-compatible' as const, baseUrl: 'https://example.test/v1', model: 'm', label: model.label, reach: 'public' as const, hasKey: false, createdAt: 1 }] : [],
  };
  if (options.seed?.length) await base.events.append(options.seed);
  return { ...base, engine, content, tutor, models, lens, explain, log: () => base.events.all('fr').then((events) => events) };
}

/** Render a screen at a path, with the providers the app gives every screen. */
export function renderAt(ui: ReactElement, services: Services, path: string) {
  const here = path.split('?')[0] as string;
  const routes = [
    { path: here, element: ui },
    ...['/lens', '/dictionary', '/connect'].filter((other) => other !== here).map((other) => ({ path: other, element: <h1>Stub for {other}</h1> })),
  ];
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(
    <A11yProvider>
      <ToastProvider>
        <ServicesProvider services={services}>
          <RouterProvider router={router} />
        </ServicesProvider>
      </ToastProvider>
    </A11yProvider>,
  );
  return { ...view, router };
}

/** The appended events without their envelope, for readable assertions. */
export function bare(events: LearnEvent[]): Array<Record<string, unknown>> {
  return events.map(({ id: _id, ts: _ts, device: _device, v: _v, ...rest }) => rest as Record<string, unknown>);
}
