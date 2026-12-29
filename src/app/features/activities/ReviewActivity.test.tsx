import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ItemState, LearnerState, ReviewContent, ReviewPrompt } from '@/contracts';
import { makePlan, makeSentence, makeState } from '../stream/testing';
import ReviewActivity, { buildSteps, hintLadder, itemTokenIndex, meaningOf, withGap } from './ReviewActivity';
import { eventsOf, mount } from './testing';

afterEach(cleanup);

const CHAT = 'lex:fr:chat|noun';
const ECOLE = 'lex:fr:école|noun';

const item = (itemId: string): ItemState => ({
  itemId,
  kind: 'lex',
  lang: 'fr',
  source: 'frequency',
  stage: 'learning',
  introducedAt: 0,
  encounters: 3,
  recalls: 1,
  lapses: 0,
  lookups: 0,
  lastSeenAt: 0,
  stability: 2,
  difficulty: 5,
  dueAt: 0,
  b: 1,
});

/** A learner who has already met the given items. */
function knowing(...ids: string[]): LearnerState {
  const state = makeState('fr');
  for (const id of ids) state.items.set(id, item(id));
  return state;
}

const catSentence = makeSentence('The cat is sleeping.', [['Le', 'lex:fr:le|det'], ' ', ['chat', CHAT, 'cat'], ' ', ['dort', 'lex:fr:dormir|verb', 'sleeps'], '.']);
const schoolSentence = makeSentence('I am going to school.', [
  ['Je', 'lex:fr:je|pron'],
  ' ',
  ['vais', 'lex:fr:aller|verb'],
  ' ',
  ['à', 'lex:fr:à|prep'],
  ' ',
  ["l'", 'lex:fr:le|det'],
  ['école', ECOLE, 'school'],
  '.',
]);

const cloze = (overrides: Partial<ReviewPrompt> = {}): ReviewPrompt => ({
  itemId: CHAT,
  prompt: 'cloze',
  skill: 'writing',
  sentence: catSentence,
  gapTokenIndex: 2,
  answers: ['chat'],
  hint: 'c…',
  item: { itemId: CHAT, kind: 'lex', stage: 'learning' },
  ...overrides,
});

const review = (...prompts: ReviewPrompt[]): ReviewContent => ({ kind: 'review', prompts });
const plan = makePlan('review');

const type = (value: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('review — pure helpers', () => {
  it('shows a never-met word before asking for it, and does not ask a meaning prompt twice', () => {
    const recognise = cloze({ itemId: ECOLE, prompt: 'recognize', skill: 'reading', sentence: schoolSentence, gapTokenIndex: undefined, answers: ['school'] });
    const steps = buildSteps([cloze(), recognise], makeState());
    expect(steps.map((s) => `${s.type}:${s.prompt.itemId === CHAT ? 'chat' : 'école'}`)).toEqual(['meet:chat', 'meet:école', 'ask:chat']);
    // Items the learner has met are simply asked.
    expect(buildSteps([cloze(), recognise], knowing(CHAT, ECOLE)).map((s) => s.type)).toEqual(['ask', 'ask']);
  });

  it('plays a first meeting where the tutor put it, and the recall where the tutor put that', () => {
    const meetSchool = cloze({ itemId: ECOLE, prompt: 'recognize', skill: 'reading', sentence: schoolSentence, gapTokenIndex: 7, answers: ['school'], intro: { text: { text: 'école', en: 'school' }, entry: null, emoji: '🏫' } });
    const recallSchool = cloze({ itemId: ECOLE, sentence: schoolSentence, gapTokenIndex: 7, answers: ['école'] });
    const steps = buildSteps([meetSchool, cloze(), recallSchool], knowing(CHAT));
    expect(steps.map((s) => `${s.type}:${s.prompt.itemId === CHAT ? 'chat' : 'école'}`)).toEqual(['meet:école', 'ask:chat', 'ask:école']);
  });

  it('hides the answer in the gap, and a sentence romanisation that would give it away', () => {
    const zh = makeSentence('You are mine.', [['你', 'lex:zh:你|pron'], ['是', 'lex:zh:是|verb'], ['我', 'lex:zh:我|pron', 'I', { rom: 'wǒ' }], '。'], 'nǐ shì wǒ.');
    const gapped = withGap(zh, 2);
    expect(gapped.text).toBe('你是_____。');
    expect(gapped.text).not.toContain('我');
    expect(gapped.rom).toBeUndefined();
    expect(withGap({ ...zh, rom: 'nǐ shì ….' }, 2).rom).toBe('nǐ shì ….');
    expect(withGap(catSentence, 2, 'c').text).toBe('Le c_____ dort.');
  });

  it('offers first letter → romanisation → answer', () => {
    expect(hintLadder(cloze(), 'fr').map((h) => `${h.kind}:${h.text}`)).toEqual(['letter:c', 'answer:chat']);
    const zh = cloze({ itemId: 'lex:zh:我|pron', answers: ['我'], hint: 'wǒ', sentence: makeSentence('I', [['我', 'lex:zh:我|pron', 'I', { rom: 'wǒ' }]]), gapTokenIndex: 0 });
    expect(hintLadder(zh, 'zh').map((h) => `${h.kind}:${h.text}`)).toEqual(['rom:wǒ', 'answer:我']);
  });

  it('finds the item and its meaning', () => {
    expect(itemTokenIndex(cloze())).toBe(2);
    expect(itemTokenIndex(cloze({ gapTokenIndex: undefined }))).toBe(2);
    expect(meaningOf(cloze())).toBe('cat');
    expect(meaningOf(cloze({ prompt: 'recognize', answers: ['cat', 'tomcat'] }))).toBe('cat, tomcat');
  });
});

describe('review — typed recall', () => {
  it('never shows a word bank or multiple choice for a recall prompt', () => {
    mount(ReviewActivity, { plan, content: review(cloze()), state: knowing(CHAT) });
    expect(screen.getByRole('textbox', { name: 'The missing word' })).toBeInTheDocument();
    expect(screen.queryByRole('group')).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
    // The answer is not on screen before the attempt.
    expect(document.body.textContent).not.toMatch(/\bchat\b/);
    expect(document.body.textContent).toContain('Le _____ dort.');
    expect(screen.getByText('The cat is sleeping.')).toBeInTheDocument();
  });

  it('grades a correct first answer "good" and records it unassisted', () => {
    const h = mount(ReviewActivity, { plan, content: review(cloze()), state: knowing(CHAT) });
    type('chat');
    press('Check');
    expect(screen.getByText('Yes.')).toBeInTheDocument();
    press('Continue');
    const [event] = eventsOf(h.outcome(), 'item.review');
    expect(event).toMatchObject({ itemId: CHAT, prompt: 'cloze', skill: 'writing', rating: 3, assisted: false, activityId: plan.id });
    expect('selfChecked' in event!).toBe(false); // typed and checked: it can add to the score
    expect(eventsOf(h.outcome(), 'item.introduced')).toHaveLength(0);
    expect(eventsOf(h.outcome(), 'activity.completed')[0]).toMatchObject({ kind: 'review', strand: 'language', completed: true });
    expect(h.outcome().completed).toBe(true);
  });

  it('lets the learner say it was easy', () => {
    const h = mount(ReviewActivity, { plan, content: review(cloze()), state: knowing(CHAT) });
    type('chat');
    press('Check');
    press('Too easy');
    expect(eventsOf(h.outcome(), 'item.review')[0]).toMatchObject({ rating: 4, assisted: false });
  });

  it('accepts an accent slip and points it out gently', () => {
    const prompt = cloze({ itemId: ECOLE, sentence: schoolSentence, gapTokenIndex: 8, answers: ['école'] });
    const h = mount(ReviewActivity, { plan, content: review(prompt), state: knowing(ECOLE) });
    type('ecole');
    press('Check');
    expect(screen.getByText('Yes.')).toBeInTheDocument();
    expect(screen.getByText('Mind the accents: école')).toBeInTheDocument();
    press('Continue');
    expect(eventsOf(h.outcome(), 'item.review')[0]).toMatchObject({ rating: 3, assisted: false });
  });

  it('gives a near miss one more try, and grades it "hard" either way', () => {
    const prompt = cloze({ itemId: ECOLE, sentence: schoolSentence, gapTokenIndex: 8, answers: ['école'] });
    const h = mount(ReviewActivity, { plan, content: review(prompt), state: knowing(ECOLE) });
    type('écolle');
    press('Check');
    expect(screen.getByText('Close. Check the spelling and try once more.')).toBeInTheDocument();
    expect(h.onDone).not.toHaveBeenCalled();
    type('école');
    press('Check');
    press('Continue');
    expect(eventsOf(h.outcome(), 'item.review')[0]).toMatchObject({ rating: 2 });
    // "Too easy" is not offered after a near miss.
  });

  it('marks an answer that needed a hint as assisted', () => {
    const h = mount(ReviewActivity, { plan, content: review(cloze()), state: knowing(CHAT) });
    press('A hint');
    expect(screen.getByText('First letter:')).toBeInTheDocument();
    expect(document.body.textContent).toContain('Le c_____ dort.');
    type('chat');
    press('Check');
    expect(screen.getByText('Yes, with a hint.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Too easy' })).toBeNull();
    press('Continue');
    expect(eventsOf(h.outcome(), 'item.review')[0]).toMatchObject({ rating: 2, assisted: true });
  });

  it('shows the answer at the end of the ladder and grades it "again"', () => {
    const h = mount(ReviewActivity, { plan, content: review(cloze()), state: knowing(CHAT) });
    press('A hint');
    press('Show me the answer');
    expect(screen.getByText('Not this time.')).toBeInTheDocument();
    press('Continue');
    expect(eventsOf(h.outcome(), 'item.review')[0]).toMatchObject({ rating: 1, assisted: true });
  });

  it('grades a wrong answer "again" and shows the right one', () => {
    const h = mount(ReviewActivity, { plan, content: review(cloze()), state: knowing(CHAT) });
    type('maison');
    press('Check');
    expect(screen.getByText('Not this time.')).toBeInTheDocument();
    press('Continue');
    expect(eventsOf(h.outcome(), 'item.review')[0]).toMatchObject({ rating: 1, assisted: false });
  });

  it('saves a checkpoint after each answer, closed as not completed', () => {
    const second = cloze({ itemId: ECOLE, sentence: schoolSentence, gapTokenIndex: 8, answers: ['école'] });
    const h = mount(ReviewActivity, { plan, content: review(cloze(), second), state: knowing(CHAT, ECOLE) });
    type('chat');
    press('Check');
    press('Continue');
    const partial = h.session.checkpoint.mock.calls.at(-1)?.[0] as Array<{ type: string; completed?: boolean }>;
    expect(partial.map((event) => event.type)).toEqual(['item.review', 'activity.completed']);
    expect(partial.at(-1)).toMatchObject({ completed: false });
    expect(h.onDone).not.toHaveBeenCalled();
    press('Stop here');
    expect(h.session.setAside).toHaveBeenCalled();
  });
});

describe('review — first meetings and meaning prompts', () => {
  it('introduces a never-met word with its meaning, then asks for it', () => {
    const h = mount(ReviewActivity, { plan, content: review(cloze()), state: makeState('fr') });
    // The meeting: the word, its meaning, the sentence with its English.
    expect(screen.getByText('cat')).toBeInTheDocument();
    expect(screen.getByText('The cat is sleeping.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    press('Continue');
    type('chat');
    press('Check');
    press('Continue');
    const outcome = h.outcome();
    expect(eventsOf(outcome, 'item.introduced')).toEqual([expect.objectContaining({ itemId: CHAT, source: 'frequency' })]);
    expect(eventsOf(outcome, 'item.review')[0]).toMatchObject({ itemId: CHAT, rating: 3 });
  });

  it('shows the tutor’s first meeting — word, meaning, emoji, sentence — then the easy recall', () => {
    const meet = cloze({ prompt: 'recognize', skill: 'reading', answers: ['cat'], intro: { text: { text: 'chat', en: 'cat, tomcat' }, entry: null, emoji: '🐈' } });
    const h = mount(ReviewActivity, { plan, content: review(meet, cloze()), state: makeState('fr') });
    // One meeting (not two), with what the tutor sent.
    expect(screen.getByText('new')).toBeInTheDocument();
    expect(screen.getByText('cat, tomcat')).toBeInTheDocument();
    expect(screen.getByText('🐈')).toBeInTheDocument();
    expect(screen.getByText('The cat is sleeping.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    press('Continue');
    // Straight to the recall: typed, with a hint on offer.
    expect(screen.getByRole('button', { name: 'A hint' })).toBeInTheDocument();
    type('chat');
    press('Check');
    press('Continue');
    const outcome = h.outcome();
    expect(eventsOf(outcome, 'item.introduced')).toEqual([expect.objectContaining({ itemId: CHAT })]);
    expect(eventsOf(outcome, 'item.review').map((event) => [event.prompt, event.rating, event.assisted])).toEqual([
      ['recognize', 2, true], // the meeting: shown, not recalled
      ['cloze', 3, false],
    ]);
  });

  it('shows the picture of a first meeting with its caption and credit', () => {
    const image = { id: 'img:fr:cat', file: 'media/fr/cat.webp', width: 800, height: 450, alt: 'A cat on a wall in Lyon', caption: 'A cat in Lyon', author: 'A. Photographer', license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/', country: 'FR', depicts: ['cat'] };
    const meet = cloze({ prompt: 'recognize', skill: 'reading', answers: ['cat'], intro: { text: { text: 'chat', en: 'cat' }, entry: null, emoji: '🐈', image: image as never } });
    mount(ReviewActivity, { plan, content: review(meet, cloze()), state: makeState('fr') });
    expect(screen.getByRole('img', { name: 'A cat on a wall in Lyon' })).toBeInTheDocument();
    expect(screen.getByText(/A\. Photographer/)).toBeInTheDocument();
  });

  it('records a word that was shown but not yet asked for when the learner stops', () => {
    const h = mount(ReviewActivity, { plan, content: review(cloze()), state: makeState('fr') });
    press('Continue');
    const partial = h.session.checkpoint.mock.calls.at(-1)?.[0] as Array<{ type: string; itemId?: string }>;
    expect(partial.map((event) => event.type)).toEqual(['item.introduced', 'activity.completed']);
  });

  it('counts a brand-new word’s meaning prompt as shown, not recalled', () => {
    const recognise = cloze({ prompt: 'recognize', skill: 'reading', gapTokenIndex: undefined, answers: ['cat'] });
    const h = mount(ReviewActivity, { plan, content: review(recognise), state: makeState('fr') });
    press('Continue');
    expect(eventsOf(h.outcome(), 'item.review')[0]).toMatchObject({ prompt: 'recognize', rating: 2, assisted: true });
  });

  it('asks a meaning prompt as think-then-check and takes the learner’s word for it', () => {
    const recognise = cloze({ prompt: 'recognize', skill: 'reading', gapTokenIndex: undefined, answers: ['cat'] });
    const h = mount(ReviewActivity, { plan, content: review(recognise), state: knowing(CHAT) });
    expect(screen.queryByText('cat')).toBeNull(); // the meaning is not handed over first
    press('Show the answer');
    expect(screen.getByText('cat')).toBeInTheDocument();
    press('Not yet');
    // Their word is taken for it — and recorded as theirs: it cannot add a word to the score.
    expect(eventsOf(h.outcome(), 'item.review')[0]).toMatchObject({ prompt: 'recognize', skill: 'reading', rating: 1, assisted: false, selfChecked: true });
  });

  it('plays a listening prompt, and falls back to reading when audio is off', async () => {
    const listen = cloze({ prompt: 'listen', skill: 'listening', gapTokenIndex: undefined, answers: ['cat'] });
    const h = mount(ReviewActivity, { plan, content: review(listen), state: knowing(CHAT) });
    await screen.findByRole('button', { name: 'Play' });
    expect(document.body.textContent).not.toContain('Le chat dort.'); // heard, not read
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(h.speech.spoken[0]?.text).toBe('Le chat dort.'));
    press('Show the answer');
    press('I had it');
    expect(eventsOf(h.outcome(), 'item.review')[0]).toMatchObject({ prompt: 'listen', skill: 'listening', rating: 3, selfChecked: true });
    cleanup();

    const quiet = mount(ReviewActivity, { plan, content: review(listen), state: knowing(CHAT), a11y: { noAudio: true } });
    await waitFor(() => expect(document.body.textContent).toContain('Le chat dort.'));
    press('Show the answer');
    press('I had it');
    expect(eventsOf(quiet.outcome(), 'item.review')[0]).toMatchObject({ prompt: 'recognize', skill: 'reading' });
  });
});

describe('review — speaking', () => {
  const speak = cloze({ prompt: 'speak', skill: 'speaking', cue: 'cat' });

  it('reports whether the recogniser understood, never an accent score', async () => {
    const h = mount(ReviewActivity, { plan, content: review(speak), state: knowing(CHAT), speech: { canListen: true, sttProvider: 'test' } });
    h.speech.transcript = 'chat';
    fireEvent.click(await screen.findByRole('button', { name: 'Start speaking' }));
    expect(await screen.findByText('The recogniser understood you.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/accent score|pronunciation score|%/i);
    press('Continue');
    const [event] = eventsOf(h.outcome(), 'item.review');
    expect(event).toMatchObject({ prompt: 'speak', skill: 'speaking', rating: 3 });
    expect('selfChecked' in event!).toBe(false); // the recogniser checked it
  });

  it('offers a second go when the recogniser did not catch it', async () => {
    const h = mount(ReviewActivity, { plan, content: review(speak), state: knowing(CHAT), speech: { canListen: true, sttProvider: 'test' } });
    h.speech.transcript = 'chien';
    fireEvent.click(await screen.findByRole('button', { name: 'Start speaking' }));
    expect(await screen.findByText('The recogniser did not catch that')).toBeInTheDocument();
    expect(h.onDone).not.toHaveBeenCalled();
    h.speech.transcript = 'chat';
    fireEvent.click(await screen.findByRole('button', { name: 'Start speaking' }));
    expect(await screen.findByText('The recogniser understood you.')).toBeInTheDocument();
  });

  it('accepts typing when there is no microphone, and records it as written', async () => {
    const h = mount(ReviewActivity, { plan, content: review(speak), state: knowing(CHAT), a11y: { noMic: true }, speech: { canListen: true } });
    const field = await screen.findByRole('textbox');
    fireEvent.change(field, { target: { value: 'chat' } });
    press('Check');
    press('Continue');
    const [event] = eventsOf(h.outcome(), 'item.review');
    expect(event).toMatchObject({ prompt: 'produce', skill: 'writing', rating: 3 });
    expect('selfChecked' in event!).toBe(false);
  });
});
