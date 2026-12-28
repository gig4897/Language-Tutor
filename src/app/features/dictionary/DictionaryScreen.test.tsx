import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LearnEvent, NewEvent } from '@/contracts';
import { DEFAULT_A11Y } from '@/contracts/learner';
import { useA11yStore } from '@/ui';
import { useLangStore } from '../../hooks';
import { bare, createTestServices, fakeModel, FR_LEXICON, renderAt } from '../words/testkit';
import type { TestServices } from '../words/testkit';
import { resetLookupMemory } from '../words/useWords';
import { DictionaryScreen } from './DictionaryScreen';
import { resetRecentsCache } from './recents';

const DAY = 86_400_000;
const POMME = 'lex:fr:pomme|noun';
const open = (itemId: string, q = '') => `/dictionary?${q ? `q=${encodeURIComponent(q)}&` : ''}w=${encodeURIComponent(itemId)}`;

/** A word met in a text yesterday and recalled once: being learned. */
const learning = (itemId: string): NewEvent[] => {
  const start = Date.now() - 2 * DAY;
  return [
    { type: 'item.introduced', lang: 'fr', itemId, source: 'story', ts: start },
    { type: 'item.review', lang: 'fr', itemId, prompt: 'produce', skill: 'writing', rating: 3, ms: 3000, assisted: false, ts: start + DAY },
  ];
};

/** A word recalled at widening gaps over four months: known. */
const known = (itemId: string): NewEvent[] => {
  const start = Date.now() - 125 * DAY;
  return [
    { type: 'item.introduced', lang: 'fr', itemId, source: 'story', ts: start },
    ...[1, 4, 12, 30, 70, 120].map(
      (day): NewEvent => ({ type: 'item.review', lang: 'fr', itemId, prompt: 'produce', skill: 'writing', rating: 3, ms: 3000, assisted: false, ts: start + day * DAY }),
    ),
  ];
};

const search = () => screen.getByRole('searchbox');
const type = (value: string) => fireEvent.change(search(), { target: { value } });
const rows = async () => within(await screen.findByRole('region', { name: 'Results' })).findAllByRole('link');
const lookups = (events: LearnEvent[]) => events.filter((event) => event.type === 'item.encounter' && event.lookedUp);

async function show(path: string, options: Parameters<typeof createTestServices>[0] = {}): Promise<TestServices> {
  const services = await createTestServices(options);
  renderAt(<DictionaryScreen />, services, path);
  return services;
}

beforeEach(() => {
  localStorage.clear();
  resetRecentsCache();
  resetLookupMemory();
  useA11yStore.setState({ prefs: { ...DEFAULT_A11Y } });
  useLangStore.setState({ chosen: 'fr' });
});
afterEach(cleanup);

describe('dictionary — search', () => {
  it('searches as you type and shows results in the order the dictionary ranked them', async () => {
    const services = await show('/dictionary');
    type('pom');
    const ranked = (await services.content.search('fr', 'pom')).map((entry) => entry.headword);
    expect(ranked).toEqual(['pomme', 'pompier', 'pompe']);
    const links = await rows();
    expect(links.map((link) => link.querySelector('[lang="fr-FR"]')?.textContent)).toEqual(ranked);
    expect(links[0]).toHaveTextContent('noun · apple; potato');
    expect(await screen.findByText('3 results for pom')).toHaveAttribute('role', 'status');
    expect(await services.log()).toEqual([]); // browsing the list records nothing
  });

  it('finds target words from English', async () => {
    await show('/dictionary');
    type('apple');
    expect((await rows())[0]).toHaveTextContent('pomme');
  });

  it('says so calmly when nothing matches', async () => {
    await show('/dictionary');
    type('zzzz');
    expect(await screen.findByText('Nothing found for that')).toBeInTheDocument();
  });

  it('opens the best match on Enter', async () => {
    const { router } = renderAt(<DictionaryScreen />, await createTestServices(), '/dictionary');
    type('pom');
    await rows();
    fireEvent.keyDown(search(), { key: 'Enter' });
    await waitFor(() => expect(new URLSearchParams(router.state.location.search).get('w')).toBe(POMME));
    expect(await screen.findByRole('heading', { level: 2, name: 'pomme' })).toBeInTheDocument();
  });

  it('points a searched form at its dictionary word', async () => {
    await show('/dictionary');
    type('sauce');
    const links = await rows();
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveTextContent('saucer');
    expect(links[0]).toHaveTextContent('sauce is a form of this word');
  });

  it('credits the dictionary data with its licence', async () => {
    await show('/dictionary');
    const source = await screen.findByRole('link', { name: /English Wiktionary \(French entries\)/ });
    expect(source).toHaveAttribute('href', 'https://kaikki.org/dictionary/French/index.html');
    expect(screen.getByText(/CC BY-SA 4\.0 · retrieved Dec 2026/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^CC BY-SA 4\.0/ })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by-sa/4.0/');
    expect(screen.getByRole('link', { name: /Full credits/ })).toHaveAttribute('href', '/packs/ATTRIBUTION.md');
  });
});

describe('dictionary — a word', () => {
  it('shows the word as it should be learned: form, sound, meanings, frequency, examples', async () => {
    await show(open(POMME));
    const heading = await screen.findByRole('heading', { level: 2, name: 'pomme' });
    expect(heading).toHaveAttribute('lang', 'fr-FR');
    expect(heading).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText('/pɔm/')).toBeInTheDocument();
    expect(screen.getByText('la pomme')).toBeInTheDocument();
    expect(screen.getByText('among the 2,000 most common words')).toBeInTheDocument();
    expect(screen.getByText('feminine')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Meanings' })).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['apple', 'potato']);
    expect(screen.getByRole('button', { name: 'Hear pomme' })).toBeInTheDocument();

    const examples = screen.getByRole('region', { name: 'Examples' });
    await waitFor(() => expect(within(examples).getAllByRole('button', { name: /^mange/ }).length).toBeGreaterThan(0)); // words are tappable
    expect(within(examples).getAllByRole('button', { name: 'Hear this example' })).toHaveLength(2);
    // The meaning of an example stays hidden until asked for.
    expect(screen.queryByText('I am eating an apple.')).not.toBeInTheDocument();
    fireEvent.click(within(examples).getAllByRole('button', { name: 'Show meaning' })[0]!);
    expect(screen.getByText('I am eating an apple.')).toBeInTheDocument();
  });

  it('“Add to my words” records the lookup and the word shows as new', async () => {
    const services = await show(open(POMME));
    fireEvent.click(await screen.findByRole('button', { name: 'Add to my words' }));
    expect(await screen.findByText('Added to your words.')).toBeInTheDocument();
    expect(bare(await services.log())).toEqual([{ type: 'item.introduced', lang: 'fr', itemId: POMME, source: 'lookup' }]);
    expect(screen.queryByRole('button', { name: 'Add to my words' })).not.toBeInTheDocument();
    expect(screen.getByText('It will come up in your next reading or review')).toBeInTheDocument();
    expect(within(screen.getByRole('article')).getByText('new')).toBeInTheDocument();
    // …and nothing else was written for the same opening.
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(await services.log()).toHaveLength(1);
  });

  it('adds a word from the wider dictionary with a snapshot, so every device can show it', async () => {
    const services = await show('/dictionary');
    type('boulangerie');
    fireEvent.click((await rows())[0]!);
    expect(await screen.findByText('a less common word')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Add to my words' }));
    await screen.findByText('Added to your words.');
    expect(bare(await services.log())).toEqual([
      { type: 'item.introduced', lang: 'fr', itemId: 'lex:fr:boulangerie|noun', source: 'lookup', snapshot: { text: 'boulangerie', en: 'bakery', pos: 'noun' } },
    ]);
  });

  it('opening a word the learner already has counts as looking it up — once', async () => {
    const services = await createTestServices({ seed: learning(POMME) });
    const { router } = renderAt(<DictionaryScreen />, services, open(POMME));
    expect(await screen.findByText('Already in your words.')).toBeInTheDocument();
    expect(screen.getByText('You are learning this word.')).toBeInTheDocument();
    expect(within(screen.getByRole('article')).getByText('learning')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add to my words' })).not.toBeInTheDocument();
    await waitFor(async () => expect(lookups(await services.log())).toHaveLength(1));
    expect(bare(lookups(await services.log()))).toEqual([{ type: 'item.encounter', lang: 'fr', itemId: POMME, mode: 'read', lookedUp: true }]);
    expect(await screen.findByText('Looked up once since')).toBeInTheDocument();

    // Leaving and coming straight back is the same lookup, not a second one.
    await act(() => router.navigate('/dictionary'));
    await act(() => router.navigate(open(POMME)));
    await screen.findByText('Already in your words.');
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(lookups(await services.log())).toHaveLength(1);
  });

  it('shows a known word as known', async () => {
    const services = await show(open('lex:fr:manger|verb'), { seed: known('lex:fr:manger|verb') });
    expect(await screen.findByText('You know this word.')).toBeInTheDocument();
    expect(within(screen.getByRole('article')).getByText('known')).toBeInTheDocument();
    // Not vacuous: the engine itself reached "known" from the seeded reviews.
    const state = services.engine.reduce('fr', await services.log(), FR_LEXICON, Date.now());
    expect(state.items.get('lex:fr:manger|verb')?.stage).toBe('known');
  });

  it('marks each result with where the learner stands', async () => {
    await show('/dictionary', { seed: [...learning(POMME), ...known('lex:fr:manger|verb')] });
    type('pom');
    const links = await rows();
    await waitFor(() => expect(links[0]).toHaveTextContent('learning'));
    expect(links[1]).not.toHaveTextContent(/learning|known|new/);
    type('manger');
    await waitFor(async () => expect((await rows())[0]).toHaveTextContent('known'));
  });

  it('adds a word tapped inside an example', async () => {
    const services = await show(open(POMME));
    const examples = await screen.findByRole('region', { name: 'Examples' });
    fireEvent.click((await within(examples).findAllByRole('button', { name: /^mange/ }))[0]!);
    const gloss = await screen.findByRole('dialog', { name: 'Meaning of mange' });
    expect(gloss).toHaveTextContent('to eat');
    fireEvent.click(within(gloss).getByRole('button', { name: 'Add to my words' }));
    await waitFor(async () => expect(bare(await services.log())).toEqual([{ type: 'item.introduced', lang: 'fr', itemId: 'lex:fr:manger|verb', source: 'lookup' }]));
  });

  it('keeps recent lookups on this device, added or not', async () => {
    const services = await createTestServices();
    const { router } = renderAt(<DictionaryScreen />, services, open(POMME, 'pom'));
    await screen.findByRole('heading', { level: 2, name: 'pomme' });
    await act(() => router.navigate('/dictionary'));
    const recent = await screen.findByRole('region', { name: 'Recent lookups' });
    expect(within(recent).getByRole('link')).toHaveTextContent('pomme');
    expect(await services.log()).toEqual([]); // looked at, not added
    fireEvent.click(within(recent).getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Recent lookups' })).not.toBeInTheDocument());
  });

  it('says so when the address names a word the dictionary does not have', async () => {
    await show(open('lex:fr:zzz|noun'));
    expect(await screen.findByText('That word is not in the dictionary')).toBeInTheDocument();
  });
});

describe('dictionary — slang and words not for use', () => {
  it('shows a vetted slang note with register, region, date and sources', async () => {
    await show('/dictionary');
    type('meuf');
    const links = await rows();
    expect(links[0]).toHaveTextContent('slang');
    fireEvent.click(links[0]!);
    const note = await screen.findByRole('region', { name: 'How people really use it' });
    expect(within(screen.getByRole('article')).getByText('Register:').parentElement).toHaveTextContent('Register: slang');
    expect(note).toHaveTextContent('How rude: cheeky');
    expect(note).toHaveTextContent('France, Belgium');
    expect(note).toHaveTextContent('As of Dec 2026');
    expect(within(note).getByRole('link', { name: /fr\.wiktionary\.org/ })).toHaveAttribute('href', 'https://fr.wiktionary.org/wiki/meuf');
    expect(note).toHaveTextContent('Everyday among friends. Not for formal situations.');
    expect(note).toHaveTextContent('Around since1980s');
    // The entry's own vetted example leads the examples.
    expect(within(screen.getByRole('region', { name: 'Examples' })).getAllByRole('listitem')[0]).toHaveTextContent(/C'est.*ma.*meuf/);
    expect(screen.getByRole('button', { name: 'Add to my words' })).toBeInTheDocument(); // cheeky is fine to learn
  });

  it('labels an offensive entry and never offers it for practice', async () => {
    const services = await show(open('slang:fr:charo'));
    const note = await screen.findByRole('region', { name: 'How people really use it' });
    expect(note).toHaveTextContent('rude in polite company');
    expect(note).toHaveTextContent('Not one to say yourself.');
    expect(screen.queryByRole('button', { name: 'Add to my words' })).not.toBeInTheDocument();
    expect(screen.getByText('This one is for recognising, so it is not added to your practice.')).toBeInTheDocument();
    expect(await services.log()).toEqual([]);
  });

  it('treats a dictionary word marked vulgar the same way', async () => {
    await show(open('lex:fr:merde|noun'));
    expect(await screen.findByText(/Marked vulgar/)).toBeInTheDocument();
    expect(screen.getByText('vulgar')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add to my words' })).not.toBeInTheDocument();
  });
});

describe('dictionary — asking the model', () => {
  it('without a model, offers no question box — only a quiet pointer', async () => {
    await show(open(POMME));
    await screen.findByRole('heading', { level: 2, name: 'pomme' });
    expect(await screen.findByRole('link', { name: 'Connect a model' })).toHaveAttribute('href', '/connect');
    expect(screen.queryByRole('button', { name: 'Ask about this word' })).not.toBeInTheDocument();
  });

  it('labels an answer that is not from the vetted notes as an AI answer that may be wrong', async () => {
    const services = await show(open(POMME), { model: fakeModel() });
    fireEvent.click(await screen.findByRole('button', { name: 'Ask about this word' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Ask about this word' }), { target: { value: 'When do I use it?' } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ask' })).not.toHaveAttribute('aria-disabled'));
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText('Use it before a noun.')).toBeInTheDocument();
    expect(screen.getByText('AI answer')).toBeInTheDocument();
    expect(screen.getByText('Not from the vetted notes — it may be wrong.')).toBeInTheDocument();
    expect(services.explain).toHaveBeenCalledTimes(1);
    expect(services.explain.mock.calls[0]![0]).toMatchObject({ lang: 'fr', sentence: 'pomme', question: 'About “pomme”: When do I use it?' });
    expect(services.explain.mock.calls[0]![0].context.lang).toBe('fr');
  });

  it('labels a grounded answer as coming from the vetted notes', async () => {
    const services = await createTestServices({ model: fakeModel() });
    services.explain.mockResolvedValue({ answer: 'Feminine nouns take la.', grammarIds: ['gram:fr:articles'], grounded: true });
    renderAt(<DictionaryScreen />, services, open(POMME));
    fireEvent.click(await screen.findByRole('button', { name: 'Ask about this word' }));
    const suggestion = screen.getByRole('button', { name: 'How is it used?' });
    await waitFor(() => expect(suggestion).not.toHaveAttribute('aria-disabled')); // the learner's state has loaded
    fireEvent.click(suggestion);
    expect(await screen.findByText('Feminine nouns take la.')).toBeInTheDocument();
    expect(screen.getByText('From the vetted notes')).toBeInTheDocument();
    expect(screen.queryByText('AI answer')).not.toBeInTheDocument();
  });

  it('gives the model’s own hint when the question fails, and keeps the question', async () => {
    const services = await createTestServices({ model: fakeModel() });
    services.explain.mockRejectedValue(Object.assign(new Error('The model did not answer.'), { name: 'ModelError', code: 'network', hint: 'Check that your model server is running.' }));
    renderAt(<DictionaryScreen />, services, open(POMME));
    fireEvent.click(await screen.findByRole('button', { name: 'Ask about this word' }));
    const box = screen.getByRole('textbox', { name: 'Ask about this word' });
    fireEvent.change(box, { target: { value: 'Why la?' } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ask' })).not.toHaveAttribute('aria-disabled'));
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText('The model did not answer.')).toBeInTheDocument();
    expect(screen.getByText('Check that your model server is running.')).toBeInTheDocument();
    expect(box).toHaveValue('Why la?');
  });
});

describe('dictionary — other scripts', () => {
  it('renders Arabic right-to-left with its romanisation and variety', async () => {
    useLangStore.setState({ chosen: 'ar' });
    const services = await show(open('lex:ar:كِتَاب|noun'));
    const heading = await screen.findByRole('heading', { level: 2, name: 'كِتَاب' });
    expect(heading).toHaveAttribute('dir', 'rtl');
    expect(heading).toHaveAttribute('lang', 'ar-EG');
    const article = screen.getByRole('article');
    expect(within(article).getByText('kitāb')).toHaveAttribute('dir', 'ltr');
    expect(within(article).getByText('Standard Arabic')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add to my words' }));
    await screen.findByText('Added to your words.');
    expect(bare(await services.events.all('ar'))).toEqual([{ type: 'item.introduced', lang: 'ar', itemId: 'lex:ar:كِتَاب|noun', source: 'lookup' }]);
  });

  it('finds Mandarin by pinyin without tones and shows the measure word', async () => {
    useLangStore.setState({ chosen: 'zh' });
    await show('/dictionary');
    expect(search()).toHaveAttribute('placeholder', 'Characters, pinyin or English');
    type('pingguo');
    const links = await rows();
    expect(links[0]).toHaveTextContent('苹果');
    expect(links[0]).toHaveTextContent('píngguǒ');
    fireEvent.click(links[0]!);
    expect(await screen.findByRole('heading', { level: 2, name: '苹果' })).toHaveAttribute('lang', 'zh-CN');
    expect(screen.getByText('一个苹果')).toBeInTheDocument();
    expect(screen.getByText('measure word')).toBeInTheDocument();
  });
});
