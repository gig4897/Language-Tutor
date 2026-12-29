import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LensResult, NewEvent, Sentence } from '@/contracts';
import { DEFAULT_A11Y } from '@/contracts/learner';
import { ModelError } from '@/contracts/model';
import { useA11yStore } from '@/ui';
import { useLangStore } from '../../hooks';
import { annotateWith, bare, createTestServices, fakeModel, FR_LEXICON, renderAt } from '../words/testkit';
import type { TestServices } from '../words/testkit';
import { resetLookupMemory } from '../words/useWords';
import { frameToJpeg } from './capture';
import { otherSensesOf } from './LensResultSheet';
import { LensScreen } from './LensScreen';

const SHOT = 'data:image/jpeg;base64,SHOT';

vi.mock('./capture', async (original) => ({
  ...(await original<typeof import('./capture')>()),
  frameToJpeg: vi.fn(() => SHOT),
  fileToJpeg: vi.fn(async () => SHOT),
}));

const entry = (lemma: string) => FR_LEXICON.find((candidate) => candidate.lemma === lemma)!;
const line = (text: string, en: string): Sentence => annotateWith(FR_LEXICON, text, en);

const TEXT_RESULT: LensResult = {
  mode: 'text',
  lines: [line('Pain frais', 'Fresh bread'), line('Je mange une pomme', 'I am eating an apple')],
  candidates: [
    { itemId: 'lex:fr:pain|noun', text: { text: 'pain', en: 'bread' }, entry: entry('pain'), alreadyKnown: false },
    { itemId: 'lex:fr:pomme|noun', text: { text: 'pomme', en: 'apple' }, entry: entry('pomme'), alreadyKnown: false },
    { itemId: 'lex:fr:manger|verb', text: { text: 'manger', en: 'to eat' }, entry: entry('manger'), alreadyKnown: true },
  ],
  via: 'vision-model',
};

const objectResult = (confidence: number): LensResult => ({
  mode: 'object',
  object: {
    label: { text: 'pomme', en: 'apple' },
    withArticle: 'la pomme',
    example: line('Je mange une pomme', 'I am eating an apple'),
    confidence,
    alternatives: [{ text: 'fruit', en: 'fruit' }],
  },
  candidates: [{ itemId: 'lex:fr:pomme|noun', text: { text: 'pomme', en: 'apple' }, entry: entry('pomme'), alreadyKnown: false }],
  via: 'vision-model',
});

/* ───────────── a fake camera ───────────── */

const getUserMedia = vi.fn();
let permission: PermissionState = 'prompt';
const track = { stop: vi.fn(), addEventListener: vi.fn() };
let stream: MediaStream;

function installCamera(present = true) {
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: present ? { getUserMedia } : undefined });
  Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: vi.fn(async () => ({ state: permission })) } });
}

async function show(options: Parameters<typeof createTestServices>[0] = { model: fakeModel() }): Promise<TestServices> {
  const services = await createTestServices(options);
  renderAt(<LensScreen />, services, '/lens');
  return services;
}

const choosePhoto = async () => {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  await act(async () => {
    fireEvent.change(input, { target: { files: [new File(['x'], 'sign.jpg', { type: 'image/jpeg' })] } });
  });
};
const shutter = () => screen.findByRole('button', { name: /Take the picture/ });
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

beforeEach(() => {
  localStorage.clear();
  resetLookupMemory();
  useA11yStore.setState({ prefs: { ...DEFAULT_A11Y } });
  useLangStore.setState({ chosen: 'fr' });
  permission = 'prompt';
  stream = Object.assign(new MediaStream(), { getTracks: () => [track], getVideoTracks: () => [track] }) as unknown as MediaStream;
  getUserMedia.mockReset().mockResolvedValue(stream);
  track.stop.mockClear();
  HTMLMediaElement.prototype.play = vi.fn(async () => {});
  installCamera();
});
afterEach(cleanup);

describe('lens — what it needs', () => {
  it('with no model: says so, points to connecting one and to the dictionary, and never touches the camera', async () => {
    const services = await show({ model: null });
    expect(await screen.findByRole('heading', { name: 'Lens needs a model that can see' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Connect a model' })).toHaveAttribute('href', '/connect');
    expect(screen.getByRole('link', { name: 'Open the dictionary' })).toHaveAttribute('href', '/dictionary');
    expect(screen.queryByRole('button', { name: /Take the picture/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Turn on the camera' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'What to look for' })).not.toBeInTheDocument();
    await settle();
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(services.lens).not.toHaveBeenCalled();
  });

  it('with a model that cannot take images: names it and says what would work', async () => {
    permission = 'granted';
    await show({ model: fakeModel({ vision: false }, 'tiny-text on my server') });
    expect(await screen.findByRole('heading', { name: 'This model cannot see pictures' })).toBeInTheDocument();
    expect(screen.getByText(/tiny-text on my server only reads text/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Connect another model' })).toHaveAttribute('href', '/connect');
    await settle();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('with a model whose check for images got no answer: says it is not known, and tests again on request', async () => {
    permission = 'granted';
    let current = fakeModel({ vision: false, uncertain: ['vision'] }, 'gemma on my server');
    const services = await createTestServices({ model: current });
    const listeners = new Set<() => void>();
    const probe = vi.fn(async (_id: string, run?: { signal?: AbortSignal }) => {
      expect(run?.signal).toBeInstanceOf(AbortSignal);
      current = fakeModel({}, 'gemma on my server'); // this time the question was answered: it can see
      listeners.forEach((listener) => listener());
      return { ok: true };
    });
    services.models = {
      ...services.models,
      active: async () => current,
      probe,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
    };
    renderAt(<LensScreen />, services, '/lens');
    expect(await screen.findByRole('heading', { name: 'Not sure yet whether this model can see pictures' })).toBeInTheDocument();
    // Never "cannot": the check simply got no answer.
    expect(screen.queryByText(/cannot see pictures/)).toBeNull();
    expect(screen.queryByText(/only reads text/)).toBeNull();
    expect(screen.getByText(/the question about pictures got no answer/)).toBeInTheDocument();
    expect(getUserMedia).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Test it again' }));
    await waitFor(() => expect(probe).toHaveBeenCalledWith('test', expect.anything()));
    // Settled: the camera is on offer.
    expect(await shutter()).toBeInTheDocument();
  });

  it('asks for the camera only after a tap, and says where the photo goes first', async () => {
    await show();
    const turnOn = await screen.findByRole('button', { name: 'Turn on the camera' });
    const frame = turnOn.closest('.bg-viewfinder') as HTMLElement;
    expect(within(frame).getByText('Your photo goes only to the model you connected — which can be your own server — and is never stored.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose a photo' })).toBeInTheDocument();
    await settle();
    expect(getUserMedia).not.toHaveBeenCalled();

    fireEvent.click(turnOn);
    expect(await shutter()).toBeInTheDocument();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(getUserMedia.mock.calls[0]![0]).toMatchObject({ audio: false, video: { facingMode: { ideal: 'environment' } } });
    const video = screen.getByLabelText('Camera view') as HTMLVideoElement;
    expect(video).toHaveAttribute('playsinline');
    expect(video.muted).toBe(true);
    expect(video.srcObject).toBe(stream);
  });

  it('starts by itself when the camera was already allowed, and lets go of it on leaving', async () => {
    permission = 'granted';
    await show();
    expect(await shutter()).toBeInTheDocument();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    cleanup();
    expect(track.stop).toHaveBeenCalled();
  });

  it('when the camera is refused: explains how to allow it and offers a photo instead', async () => {
    getUserMedia.mockRejectedValue(new DOMException('Permission denied', 'NotAllowedError'));
    await show();
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on the camera' }));
    expect(await screen.findByRole('heading', { name: 'The camera is switched off for this site' })).toBeInTheDocument();
    expect(screen.getByText(/allow the camera for this site, then try again/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose a photo instead' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try the camera again' })).toBeInTheDocument();
  });

  it('when there is no camera at all: a photo still works', async () => {
    installCamera(false);
    const services = await show();
    expect(await screen.findByRole('heading', { name: 'The camera cannot be used here' })).toBeInTheDocument();
    services.lens.mockResolvedValue(TEXT_RESULT);
    await choosePhoto();
    expect(await screen.findByRole('dialog', { name: 'What it says' })).toBeInTheDocument();
  });
});

describe('lens — Read', () => {
  it('sends the downscaled picture to the tutor and shows each line, meaning hidden until asked', async () => {
    const services = await show();
    services.lens.mockResolvedValue(TEXT_RESULT);
    await screen.findByRole('button', { name: 'Choose a photo' });
    await choosePhoto();
    const sheet = await screen.findByRole('dialog', { name: 'What it says' });
    expect(services.lens).toHaveBeenCalledTimes(1);
    expect(services.lens.mock.calls[0]![0]).toMatchObject({ mode: 'text', imageDataUrl: SHOT, lang: 'fr' });
    expect(services.lens.mock.calls[0]![0].state.lang).toBe('fr');

    const lines = within(within(sheet).getByRole('region', { name: 'Text in the picture' })).getAllByRole('listitem');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toHaveTextContent(/Pain.*frais/);
    expect(within(lines[0]!).getByRole('button', { name: /^Pain/ })).toBeInTheDocument(); // words are tappable
    expect(within(sheet).queryByText('Fresh bread')).not.toBeInTheDocument();
    fireEvent.click(within(lines[0]!).getByRole('button', { name: 'Show meaning' }));
    expect(within(sheet).getByText('Fresh bread')).toBeInTheDocument();
    expect(within(sheet).getByText('Read by your connected model (Test model). It can make mistakes.')).toBeInTheDocument();
  });

  it('pre-selects the words not yet known, and “Add N words” writes them to the learner’s log', async () => {
    const services = await show();
    services.lens.mockResolvedValue(TEXT_RESULT);
    await screen.findByRole('button', { name: 'Choose a photo' });
    await choosePhoto();
    const sheet = await screen.findByRole('dialog', { name: 'What it says' });
    const keep = within(sheet).getByRole('region', { name: 'Words to keep' });
    const chip = (name: RegExp) => within(keep).getByRole('button', { name });
    expect(chip(/^pain/)).toHaveAttribute('aria-pressed', 'true');
    expect(chip(/^pomme/)).toHaveAttribute('aria-pressed', 'true');
    expect(chip(/^manger/)).toHaveAttribute('aria-pressed', 'false'); // already known: left out
    expect(within(sheet).getByRole('button', { name: 'Add 2 words' })).toBeInTheDocument();

    fireEvent.click(chip(/^pomme/));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add 1 word' }));
    await waitFor(async () => expect(await services.log()).toHaveLength(2));
    expect(bare(await services.log())).toEqual([
      { type: 'item.introduced', lang: 'fr', itemId: 'lex:fr:pain|noun', source: 'lens-text', snapshot: { text: 'pain', en: 'bread', pos: 'noun', rank: 900 } },
      { type: 'lens.captured', lang: 'fr', mode: 'text', itemIds: ['lex:fr:pain|noun'] },
    ]);
    // The sheet closes, and the word is in "From your lens".
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Add \d/ })).not.toBeInTheDocument());
    const history = screen.getByRole('complementary', { name: 'From your lens' });
    expect(await within(history).findByRole('link', { name: /pain/ })).toHaveAttribute('href', '/dictionary?w=lex%3Afr%3Apain%7Cnoun');
    expect(within(history).getByRole('link', { name: /pain/ })).toHaveTextContent('new');
  });

  it('a word the learner already has gets a plain encounter, not a second introduction', async () => {
    const seed: NewEvent[] = [{ type: 'item.introduced', lang: 'fr', itemId: 'lex:fr:pomme|noun', source: 'story', ts: Date.now() - 86_400_000 }];
    const services = await show({ model: fakeModel(), seed });
    services.lens.mockResolvedValue(TEXT_RESULT);
    await screen.findByRole('button', { name: 'Choose a photo' });
    await choosePhoto();
    const sheet = await screen.findByRole('dialog', { name: 'What it says' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add 2 words' }));
    await waitFor(async () => expect(await services.log()).toHaveLength(4));
    expect(bare(await services.log()).slice(1)).toEqual([
      { type: 'item.introduced', lang: 'fr', itemId: 'lex:fr:pain|noun', source: 'lens-text', snapshot: { text: 'pain', en: 'bread', pos: 'noun', rank: 900 } },
      { type: 'item.encounter', lang: 'fr', itemId: 'lex:fr:pomme|noun', mode: 'read', lookedUp: false },
      { type: 'lens.captured', lang: 'fr', mode: 'text', itemIds: ['lex:fr:pain|noun', 'lex:fr:pomme|noun'] },
    ]);
  });

  it('keeps a single word straight from its gloss', async () => {
    const services = await show();
    services.lens.mockResolvedValue(TEXT_RESULT);
    await screen.findByRole('button', { name: 'Choose a photo' });
    await choosePhoto();
    const sheet = await screen.findByRole('dialog', { name: 'What it says' });
    fireEvent.click(within(sheet).getByRole('button', { name: /^Pain/ }));
    const gloss = await screen.findByRole('dialog', { name: 'Meaning of Pain' });
    expect(gloss).toHaveTextContent('bread');
    fireEvent.click(within(gloss).getByRole('button', { name: 'Add to my words' }));
    await waitFor(async () => expect(await services.log()).toHaveLength(2));
    expect(bare(await services.log())[0]).toMatchObject({ type: 'item.introduced', itemId: 'lex:fr:pain|noun', source: 'lens-text' });
    expect(within(sheet).getByRole('button', { name: 'Add 1 word' })).toBeInTheDocument(); // pain is done; pomme is still chosen
  });

  it('says plainly when the picture holds no words', async () => {
    const services = await show();
    services.lens.mockResolvedValue({ mode: 'text', lines: [], candidates: [], via: 'vision-model' });
    await screen.findByRole('button', { name: 'Choose a photo' });
    await choosePhoto();
    const sheet = await screen.findByRole('dialog', { name: 'What it says' });
    expect(within(sheet).getByText('No words found in that picture')).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: /^Add/ })).not.toBeInTheDocument();
  });

  it('captures from the live view', async () => {
    permission = 'granted';
    const services = await show();
    services.lens.mockResolvedValue(TEXT_RESULT);
    fireEvent.click(await shutter());
    await screen.findByRole('dialog', { name: 'What it says' });
    expect(frameToJpeg).toHaveBeenCalledWith(screen.getByLabelText('Camera view'));
    expect(services.lens.mock.calls[0]![0]).toMatchObject({ mode: 'text', imageDataUrl: SHOT });
    expect(localStorage.getItem('continuo.lens.privacy.v1')).toBe('1');
  });
});

describe('lens — Name it', () => {
  const nameIt = async (services: TestServices) => {
    fireEvent.click(await screen.findByRole('radio', { name: /Name it/ }));
    await choosePhoto();
    expect(services.lens.mock.calls.at(-1)![0]).toMatchObject({ mode: 'object', imageDataUrl: SHOT });
  };

  it('shows the name as it should be learned, with an example, and adds it as a lens object', async () => {
    const services = await show();
    services.lens.mockResolvedValue(objectResult(0.92));
    await nameIt(services);
    const sheet = await screen.findByRole('dialog', { name: 'What it is called' });
    expect(within(sheet).getByText('la pomme')).toHaveAttribute('lang', 'fr-FR');
    expect(within(sheet).getByText('apple')).toBeInTheDocument();
    expect(within(sheet).getByText('This is')).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Hear pomme' })).toBeInTheDocument();
    expect(within(sheet).queryByText('I am eating an apple')).not.toBeInTheDocument(); // example meaning on request
    expect(within(sheet).getByRole('button', { name: /^fruit/ })).toBeInTheDocument();
    expect(within(sheet).getByText('Named by your connected model (Test model). It can make mistakes.')).toBeInTheDocument();

    fireEvent.click(within(sheet).getByRole('button', { name: 'Add to my words' }));
    await waitFor(async () => expect(await services.log()).toHaveLength(2));
    expect(bare(await services.log())).toEqual([
      { type: 'item.introduced', lang: 'fr', itemId: 'lex:fr:pomme|noun', source: 'lens-object', snapshot: { text: 'pomme', en: 'apple', pos: 'noun', rank: 1703 } },
      { type: 'lens.captured', lang: 'fr', mode: 'object', itemIds: ['lex:fr:pomme|noun'] },
    ]);
  });

  it('shows what the thing in the photo is, with the word list’s other senses second', async () => {
    const services = await show();
    // The word list's first sense of "baguette" is "stick, rod"; the model saw a loaf of bread.
    const baguette = { ...entry('pomme'), id: 'lex:fr:baguette|noun', lemma: 'baguette', glosses: ['stick, rod', 'baguette (bread)', 'wand'] };
    services.lens.mockResolvedValue({
      mode: 'object',
      object: { label: { text: 'baguette', en: 'baguette (bread)' }, withArticle: 'la baguette', example: line('Une baguette, s’il vous plaît', 'A baguette, please'), confidence: 0.95, alternatives: [] },
      candidates: [{ itemId: baguette.id, text: { text: 'baguette', en: 'baguette (bread)' }, entry: baguette, alreadyKnown: false }],
      via: 'vision-model',
    });
    await nameIt(services);
    const sheet = await screen.findByRole('dialog', { name: 'What it is called' });
    expect(within(sheet).getByText('baguette (bread)')).toBeInTheDocument();
    const second = within(sheet).getByTestId('lens-other-senses');
    expect(second).toHaveTextContent('In the dictionary: stick, rod; wand');
    // The meaning for the thing comes first on the page.
    expect(within(sheet).getByText('baguette (bread)').compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // What is kept is the meaning that was shown.
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add to my words' }));
    await waitFor(async () => expect(await services.log()).toHaveLength(2));
    expect(bare(await services.log())[0]).toMatchObject({ itemId: baguette.id, snapshot: { text: 'baguette', en: 'baguette (bread)' } });
  });

  it('says nothing second when the word list says the same thing', async () => {
    const services = await show();
    const same = objectResult(0.92);
    same.candidates[0]!.entry = { ...entry('pomme'), glosses: ['apple'] };
    services.lens.mockResolvedValue(same);
    await nameIt(services);
    const sheet = await screen.findByRole('dialog', { name: 'What it is called' });
    expect(within(sheet).getByText('apple')).toBeInTheDocument();
    expect(within(sheet).queryByTestId('lens-other-senses')).not.toBeInTheDocument();
    expect(otherSensesOf('baguette (bread)', ['stick, rod', 'baguette (bread)', 'wand', 'chopstick'])).toEqual(['stick, rod', 'wand']);
    expect(otherSensesOf('table', ['table'])).toEqual([]);
    expect(otherSensesOf('desk', ['table'])).toEqual(['table']);
    expect(otherSensesOf('mug', undefined)).toEqual([]);
  });

  it('asks instead of asserting when the model is unsure, and adds nothing until the learner agrees', async () => {
    const services = await show();
    services.lens.mockResolvedValue(objectResult(0.4));
    await nameIt(services);
    const sheet = await screen.findByRole('dialog', { name: 'Not sure about this one' });
    expect(within(sheet).getByText('Is this')).toBeInTheDocument();
    expect(within(sheet).getByText('apple?')).toBeInTheDocument();
    const add = within(sheet).getByRole('button', { name: 'Add to my words' });
    expect(add).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(add);
    await settle();
    expect(await services.log()).toEqual([]);

    fireEvent.click(within(sheet).getByRole('button', { name: 'Yes, that is it' }));
    expect(await screen.findByRole('dialog', { name: 'What it is called' })).toBeInTheDocument();
    const confirmed = screen.getByRole('button', { name: 'Add to my words' });
    expect(confirmed).not.toHaveAttribute('aria-disabled');
    fireEvent.click(confirmed);
    await waitFor(async () => expect(bare(await services.log())[0]).toMatchObject({ itemId: 'lex:fr:pomme|noun', source: 'lens-object' }));
  });

  it('“No” adds nothing and offers the other guesses', async () => {
    const services = await show();
    services.lens.mockResolvedValue(objectResult(0.4));
    await nameIt(services);
    const sheet = await screen.findByRole('dialog', { name: 'Not sure about this one' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'No' }));
    expect(within(sheet).getByText(/nothing was added/)).toBeInTheDocument();
    expect(within(sheet).getByText('Other guesses')).toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: 'Add to my words' })).not.toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(await services.log()).toEqual([]);
  });
});

describe('lens — when reading fails', () => {
  it('a model that turns out not to see is reported as that, not as a result', async () => {
    const services = await show();
    services.lens.mockRejectedValue(new ModelError('unsupported', 'Test model cannot read images.', 'Connect a model that can see images.'));
    await screen.findByRole('button', { name: 'Choose a photo' });
    await choosePhoto();
    expect(await screen.findByRole('heading', { name: 'This model cannot see pictures' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the dictionary' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'What it says' })).not.toBeInTheDocument();
  });

  it('keeps the photo, gives the model’s own hint, and tries the same picture again', async () => {
    const services = await show();
    services.lens.mockRejectedValueOnce(new ModelError('network', 'The model could not be reached.', 'Check that your model server is running.'));
    await screen.findByRole('button', { name: 'Choose a photo' });
    await choosePhoto();
    expect(await screen.findByRole('heading', { name: 'The model could not be reached.' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Check that your model server is running.');
    expect(screen.getByAltText('The photo being read')).toHaveAttribute('src', SHOT);

    services.lens.mockResolvedValue(TEXT_RESULT);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('dialog', { name: 'What it says' })).toBeInTheDocument();
    expect(services.lens).toHaveBeenCalledTimes(2);
    expect(services.lens.mock.calls[1]![0].imageDataUrl).toBe(SHOT);
  });

  it('can be cancelled while the model is still reading', async () => {
    const services = await show();
    let finish: (result: LensResult) => void = () => {};
    services.lens.mockReturnValue(new Promise<LensResult>((resolve) => (finish = resolve)));
    await screen.findByRole('button', { name: 'Choose a photo' });
    await choosePhoto();
    expect(await screen.findByText('Reading the words…')).toBeInTheDocument();
    const signal = services.lens.mock.calls[0]![0].signal;
    expect(signal?.aborted).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    // Cancel really cancels: the request to the model is aborted, not just hidden.
    expect(signal?.aborted).toBe(true);
    await act(async () => finish(TEXT_RESULT));
    await settle();
    expect(screen.queryByRole('button', { name: /^Add \d/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Turn on the camera' })).toBeInTheDocument();
  });
});
