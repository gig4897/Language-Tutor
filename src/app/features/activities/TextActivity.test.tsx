import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ItemState, LearnerState, StoryContent } from '@/contracts';
import { SAMPLE_CULTURE, SAMPLE_SENTENCES, SAMPLE_SLANG } from '@/ui/sample/data';
import { makePlan, makeSentence, makeState } from '../stream/testing';
import { oneSourcePerHost } from '../../sources';
import TextActivity, { countWords } from './TextActivity';
import { eventsOf, mount } from './testing';

afterEach(cleanup);

const CAFE = 'lex:fr:café|noun';
const LAIT = 'lex:fr:lait|noun';
const VEUT = 'lex:fr:vouloir|verb';

const s1 = makeSentence('Léa wants a coffee.', [
  ['Léa', 'lex:fr:léa|name'],
  ' ',
  ['veut', VEUT, 'wants'],
  ' ',
  ['un', 'lex:fr:un|det'],
  ' ',
  ['café', CAFE, 'coffee', { isNew: true, known: false }],
  '.',
]);
const s2 = makeSentence('With milk.', [['Avec', 'lex:fr:avec|prep'], ' ', ['du', 'lex:fr:du|det'], ' ', ['lait', LAIT, 'milk', { known: false }], '.']);

const story = (overrides: Partial<StoryContent> = {}): StoryContent => ({
  kind: 'story',
  title: { text: 'Au café', en: 'At the café' },
  sentences: [s1, s2],
  questions: [
    {
      question: { text: 'What does Léa want?', en: 'What does Léa want?' },
      options: [
        { text: 'A tea', en: 'A tea' },
        { text: 'A coffee', en: 'A coffee' },
        { text: 'Water', en: 'Water' },
      ],
      answerIndex: 1,
      skill: 'reading',
      b: 0.8,
    },
  ],
  coverage: 0.96,
  newItems: [{ itemId: CAFE, entry: null, text: { text: 'café', en: 'coffee' }, emoji: '☕' }],
  ...overrides,
});

const tracked = (itemId: string): ItemState => ({
  itemId,
  kind: 'lex',
  lang: 'fr',
  source: 'story',
  stage: 'learning',
  introducedAt: 0,
  encounters: 2,
  recalls: 0,
  lapses: 0,
  lookups: 0,
  lastSeenAt: 0,
  stability: 1,
  difficulty: 5,
  dueAt: 0,
  b: 1,
});
const withItems = (...ids: string[]): LearnerState => {
  const state = makeState('fr');
  for (const id of ids) state.items.set(id, tracked(id));
  return state;
};

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('story', () => {
  const plan = makePlan('story', { newItemIds: [CAFE], constraints: { coverage: [0.95, 0.98], maxNewItems: 1, lengthTokens: 20, romanization: 'off', metaLanguage: 'en' } });

  it('shows new words with their meaning, the text with the right language, and no translation until asked', async () => {
    mount(TextActivity, { plan, content: story() });
    const fresh = screen.getByRole('region', { name: 'New in this text' });
    expect(within(fresh).getByText('coffee')).toBeInTheDocument();
    expect(within(fresh).getByText('☕')).toBeInTheDocument();
    const text = screen.getByRole('list', { name: 'The text' });
    expect(text.querySelector('p.tl')).toHaveAttribute('lang', 'fr-FR');
    expect(screen.queryByText('Léa wants a coffee.')).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Show meaning' })[0]!);
    expect(screen.getByText('Léa wants a coffee.')).toBeInTheDocument();
  });

  it('plays the text sentence by sentence', async () => {
    const h = mount(TextActivity, { plan, content: story() });
    fireEvent.click(await screen.findByRole('button', { name: 'Listen' }));
    await waitFor(() => expect(h.speech.spoken.map((u) => u.text)).toEqual([s1.text, s2.text]));
  });

  it('records a tapped word as a lookup, the answer as evidence and the listening mode', async () => {
    const h = mount(TextActivity, { plan, content: story(), state: withItems(LAIT) });
    fireEvent.click(await screen.findByRole('button', { name: 'Listen' }));
    await waitFor(() => expect(h.speech.spoken).toHaveLength(2));
    fireEvent.click(screen.getByRole('button', { name: /lait/ })); // a gloss is opened
    press('On to the questions');
    fireEvent.click(screen.getByRole('button', { name: 'A coffee' }));
    expect(screen.getByText('That is what it says.')).toBeInTheDocument();
    press('Continue');

    const outcome = h.outcome();
    expect(outcome.completed).toBe(true);
    expect(outcome.carry?.sentences).toEqual([s1, s2]);
    expect(eventsOf(outcome, 'item.introduced')).toEqual([expect.objectContaining({ itemId: CAFE, source: 'story' })]);
    expect(eventsOf(outcome, 'item.encounter')).toContainEqual(expect.objectContaining({ itemId: LAIT, lookedUp: true, mode: 'listen' }));
    expect(eventsOf(outcome, 'ability.evidence')).toEqual([expect.objectContaining({ skill: 'reading', b: 0.8, score: 1, origin: 'comprehension' })]);
    expect(eventsOf(outcome, 'activity.completed')[0]).toMatchObject({ kind: 'story', strand: 'input', completed: true, coverage: 0.96 });
  });

  it('hands the engine the lexicon, so a text understood without lookups counts for words it only assumed were known', async () => {
    const sample = SAMPLE_SENTENCES.fr.slice(0, 2);
    const known = sample.flatMap((sentence) => sentence.tokens).find((token) => token.isWord && token.known && !token.isNew)!;
    const h = mount(TextActivity, { plan: makePlan('story'), content: story({ sentences: sample, newItems: [] }) });
    // The learner store loads the lexicon a moment after mounting.
    await screen.findAllByRole('button', { name: 'Play this sentence' });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    press('On to the questions');
    fireEvent.click(screen.getByRole('button', { name: 'A coffee' }));
    press('Continue');
    expect(eventsOf(h.outcome(), 'item.encounter')).toContainEqual(expect.objectContaining({ itemId: known.itemIds[0], lookedUp: false }));
    // A tapped word is never credited this way: it is reported as a lookup instead.
  });

  it('a planned word the text does not contain is not recorded as met (a micro-text holds only some of what was planned)', () => {
    // Two words planned; the reading that could be built carries only the first.
    const two = makePlan('story', { newItemIds: [CAFE, 'lex:fr:thé|noun', 'chunk:fr:s-il-vous-plait'] });
    const h = mount(TextActivity, { plan: two, content: story({ questions: [] }) });
    press('Continue');
    const introduced = eventsOf(h.outcome(), 'item.introduced').map((event) => (event as { itemId: string }).itemId);
    expect(introduced).toContain(CAFE);
    expect(introduced).not.toContain('lex:fr:thé|noun');
    // Chunks do not show as single tokens: those stay with the engine's own rule.
    expect(introduced).toContain('chunk:fr:s-il-vous-plait');
  });

  it('reports every tapped word as a lookup, new ones included', () => {
    const h = mount(TextActivity, { plan, content: story({ questions: [] }) });
    fireEvent.click(screen.getByRole('button', { name: /café/ }));
    fireEvent.click(screen.getByRole('button', { name: /veut/ }));
    const partial = h.session.checkpoint.mock.calls.at(-1)?.[0] as Array<{ type: string; itemId?: string; source?: string }>;
    expect(partial).toContainEqual(expect.objectContaining({ type: 'item.introduced', itemId: VEUT, source: 'lookup' }));
  });

  it('starts tracking an untracked word the learner looked up', () => {
    const h = mount(TextActivity, { plan, content: story({ questions: [] }) });
    fireEvent.click(screen.getByRole('button', { name: /veut/ }));
    press('Continue');
    expect(eventsOf(h.outcome(), 'item.introduced')).toContainEqual(expect.objectContaining({ itemId: VEUT, source: 'lookup' }));
  });

  it('scores a wrong first answer as wrong and shows the right one', () => {
    const h = mount(TextActivity, { plan, content: story() });
    press('On to the questions');
    fireEvent.click(screen.getByRole('button', { name: 'A tea' }));
    expect(screen.getByText(/Not quite/)).toBeInTheDocument();
    // The choice is final: a second tap does not change the first attempt.
    fireEvent.click(screen.getByRole('button', { name: /A coffee/ }));
    press('Continue');
    expect(eventsOf(h.outcome(), 'ability.evidence')).toEqual([expect.objectContaining({ score: 0 })]);
  });

  it('does not count an answer as evidence once a translation has been revealed', () => {
    const h = mount(TextActivity, { plan, content: story() });
    fireEvent.click(screen.getAllByRole('button', { name: 'Show meaning' })[0]!);
    press('On to the questions');
    fireEvent.click(screen.getByRole('button', { name: 'A coffee' }));
    press('Continue');
    expect(eventsOf(h.outcome(), 'ability.evidence')).toHaveLength(0);
    expect(eventsOf(h.outcome(), 'activity.completed')).toHaveLength(1);
  });

  it('reads without audio when sound is off, and records reading', () => {
    const h = mount(TextActivity, { plan, content: story({ questions: [] }), a11y: { noAudio: true }, state: withItems(LAIT) });
    expect(screen.queryByRole('button', { name: 'Listen' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Play this sentence' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /lait/ }));
    press('Continue');
    expect(eventsOf(h.outcome(), 'item.encounter')[0]).toMatchObject({ mode: 'read' });
  });

  it('checkpoints only what was reached when the learner stops early', async () => {
    const h = mount(TextActivity, { plan, content: story(), state: withItems(LAIT) });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Play this sentence' }))[0]!);
    await waitFor(() => expect(h.session.checkpoint).toHaveBeenCalled());
    const partial = h.session.checkpoint.mock.calls.at(-1)?.[0] as Array<{ type: string; itemId?: string; completed?: boolean }>;
    expect(partial.at(-1)).toMatchObject({ type: 'activity.completed', completed: false });
    // Only the first sentence was reached: the word in the second one is not recorded as met.
    expect(partial.some((event) => event.itemId === LAIT)).toBe(false);
    press('Not now');
    expect(h.session.setAside).toHaveBeenCalled();
  });
});

describe('culture and slang', () => {
  it('shows the image with its credit, the source and date, and the note after the reading', () => {
    const plan = makePlan('culture', { seed: { cultureId: SAMPLE_CULTURE.id } });
    const image = {
      id: 'img:es:x',
      file: 'media/es/x.webp',
      width: 800,
      height: 450,
      alt: 'A long lunch table in a courtyard',
      caption: 'A courtyard in Madrid',
      country: 'ES',
      place: 'Madrid',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:X.jpg',
      author: 'A. Photographer',
      license: 'CC BY-SA 4.0' as const,
      verifiedAt: '2026-12-01',
      verifiedBy: ['description' as const],
      depicts: ['table'],
    };
    const content = story({ kind: 'culture', culture: SAMPLE_CULTURE, image, provenance: { asOf: SAMPLE_CULTURE.asOf, sources: SAMPLE_CULTURE.sources }, questions: [], newItems: [] });
    const h = mount(TextActivity, { plan, content });
    expect(screen.getByRole('img', { name: image.alt })).toBeInTheDocument();
    expect(screen.getByText('A courtyard in Madrid')).toBeInTheDocument();
    expect(screen.getByText(/A\. Photographer/)).toBeInTheDocument();
    expect(screen.getByText(/As of/)).toBeInTheDocument();
    expect(screen.queryByText(SAMPLE_CULTURE.en)).toBeNull(); // the English is not handed over before the reading
    press('Continue');
    expect(screen.getByText(SAMPLE_CULTURE.en)).toBeInTheDocument();
    press('Continue');
    expect(eventsOf(h.outcome(), 'activity.completed')[0]).toMatchObject({ kind: 'culture', cultureId: SAMPLE_CULTURE.id });
  });

  it('names each source site once, however many of its pages are cited', () => {
    const plan = makePlan('culture', { seed: { cultureId: SAMPLE_CULTURE.id } });
    const sources = ['https://en.wikipedia.org/wiki/Sobremesa', 'https://en.wikipedia.org/wiki/Spanish_cuisine', 'https://www.rae.es/sobremesa'];
    mount(TextActivity, { plan, content: story({ kind: 'culture', culture: SAMPLE_CULTURE, provenance: { asOf: '2026-11-01', sources }, questions: [], newItems: [] }) });
    const line = screen.getByText(/As of/);
    expect(within(line).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['https://en.wikipedia.org/wiki/Sobremesa', 'https://www.rae.es/sobremesa']);
    expect(line.textContent?.match(/en\.wikipedia\.org/g)).toHaveLength(1);
    expect(oneSourcePerHost(['https://a.org/1', 'https://www.a.org/2', 'not a url', 'not a url', 'https://b.org'])).toEqual(['https://a.org/1', 'not a url', 'https://b.org']);
    expect(oneSourcePerHost(undefined)).toEqual([]);
  });

  it('labels slang with its register and explains it, with its date and sources', () => {
    const plan = makePlan('culture', { seed: { slangId: SAMPLE_SLANG.id } });
    const content = story({
      kind: 'culture',
      slang: SAMPLE_SLANG,
      title: { text: SAMPLE_SLANG.term, en: `“${SAMPLE_SLANG.term}”` },
      provenance: { asOf: SAMPLE_SLANG.asOf, sources: SAMPLE_SLANG.sources },
      questions: [],
      newItems: [],
    });
    mount(TextActivity, { plan, content });
    expect(screen.getByText(/As of/)).toBeInTheDocument();
    expect(screen.queryByText(SAMPLE_SLANG.usage)).toBeNull();
    press('Continue');
    expect(screen.getByText(SAMPLE_SLANG.usage)).toBeInTheDocument();
    expect(screen.getByText(SAMPLE_SLANG.meaning, { exact: false })).toBeInTheDocument();
  });
});

describe('speed read', () => {
  const plan = makePlan('speedread');
  const content = story({ kind: 'speedread', newItems: [], title: { text: 'Lecture rapide', en: 'Read this as quickly as you comfortably can.' } });

  it('keeps the text back until the clock starts, then times it and reports the pace', async () => {
    const h = mount(TextActivity, { plan, content });
    expect(screen.queryByRole('list', { name: 'The text' })).toBeNull();
    press('Start reading');
    expect(screen.getByRole('list', { name: 'The text' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Listen' })).toBeNull();
    press('I have finished');
    expect(await screen.findByText(/a minute/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'A coffee' }));
    press('Continue');
    const outcome = h.outcome();
    // Fluency work is on known material: no evidence about level, nothing introduced.
    expect(eventsOf(outcome, 'ability.evidence')).toHaveLength(0);
    expect(eventsOf(outcome, 'item.introduced')).toHaveLength(0);
    expect(eventsOf(outcome, 'activity.completed')[0]).toMatchObject({ kind: 'speedread', strand: 'fluency', completed: true });
    expect(h.session.describe).toHaveBeenCalledWith(expect.stringMatching(/^\d+ words a minute$/));
  });

  it('counts words, and characters for Chinese', () => {
    expect(countWords('fr', [s1, s2])).toBe(7);
    const zh = makeSentence('You are mine.', [['你', 'lex:zh:你|pron'], ['是', 'lex:zh:是|verb'], ['我的', 'lex:zh:我的|pron'], '。']);
    expect(countWords('zh', [zh])).toBe(4);
  });
});
