import { describe, expect, it } from 'vitest';
import type { BoardModel, ModelBoard } from '@/contracts';
import { SAMPLE_BOARD } from './fixtures';
import { asVerdict, boardSentence, boardWord, findBoardModel, findBoardModels, modelParts, variantOf } from './match';

const found = (id: string, board: Pick<ModelBoard, 'models'> = SAMPLE_BOARD): string | null => findBoardModel(board, id)?.id ?? null;
const row = (id: string, paramsB?: number, extra: Partial<BoardModel> = {}): BoardModel => ({ id, name: id, family: 'x', open: true, ...(paramsB ? { paramsB } : {}), results: {}, recommendedAll: false, ...extra });

describe('finding a connected model on the board', () => {
  it('finds the same id, whatever its case or routing suffix', () => {
    expect(found('google/gemma-4-31b-it')).toBe('google/gemma-4-31b-it');
    expect(found('  Google/Gemma-4-31B-it ')).toBe('google/gemma-4-31b-it');
    expect(found('google/gemma-4-31b-it:free')).toBe('google/gemma-4-31b-it');
    expect(found('anthropic/claude-sonnet-5.6:nitro')).toBe('anthropic/claude-sonnet-5.6');
  });

  it('finds a self-served name for the same model: no provider, its own tags, a quantisation', () => {
    for (const name of [
      'gemma-4-31b-it', // the provider's own API
      'models/gemma-4-31b-it',
      'gemma4:31b', // Ollama
      'gemma4:31b-it-q4_K_M',
      'gemma4:31b-it-qat',
      'gemma-4-31b-it-GGUF', // LM Studio
      'lmstudio-community/gemma-4-31b-it-GGUF',
      'gemma-4-31b-it@q8_0',
      'gemma-4-31b-it-mlx-4bit',
    ])
      expect(found(name), name).toBe('google/gemma-4-31b-it');
    expect(found('gemma3:12b')).toBe('google/gemma-3-12b-it');
    expect(found('qwen3.5:9b')).toBe('qwen/qwen3.5-9b');
    expect(found('qwen3.5:9b-q4_K_M')).toBe('qwen/qwen3.5-9b');
    expect(found('llama3.1:8b')).toBe('meta-llama/llama-3.1-8b-instruct');
    expect(found('llama3.1:8b-instruct-fp16')).toBe('meta-llama/llama-3.1-8b-instruct');
    expect(found('mistral-small3.2:24b')).toBe('mistralai/mistral-small-3.2-24b-instruct');
  });

  it('finds a cloud model as its own provider names it', () => {
    expect(found('claude-sonnet-5-6')).toBe('anthropic/claude-sonnet-5.6');
    expect(found('claude-sonnet-5-6-20261001')).toBe('anthropic/claude-sonnet-5.6');
    expect(found('gemini-3.5-flash-lite')).toBe('google/gemini-3.5-flash-lite');
    expect(found('models/gemini-3.5-flash-lite')).toBe('google/gemini-3.5-flash-lite');
  });

  it('says "not tested" rather than guess: another size, version or variant is another model', () => {
    for (const name of [
      '',
      '   ',
      'gemma4', // a bare family: which size?
      'gemma4:latest',
      'gemma4:12b', // a size we did not test
      'gemma4:27b',
      'gemma5:31b', // another version
      'gemma-4-31b-it-abliterated', // a fine-tune
      'someone/gemma-4-31b-roleplay',
      'gemma-4-31b-preview',
      'qwen3.5:14b',
      'qwen3:9b',
      'llama3.1:70b',
      'llama3:8b',
      'claude-sonnet-5', // another version of the line
      'claude-opus-5.6',
      'gemini-3.5-flash', // not the "lite"
      'gemini-3.5-flash-lite-thinking',
      'gpt-6.2-sol',
      'my-own-model',
    ])
      expect(found(name), name).toBeNull();
    expect(found(null as unknown as string)).toBeNull();
  });

  it('refuses when rows that share a name are not plainly the same model', () => {
    const board = { models: [row('acme/atlas-2-9b', 9, { family: 'Atlas' }), row('other/atlas-2-9b-instruct', 9, { family: 'Other Atlas' })] };
    expect(found('atlas2:9b', board)).toBeNull();
    expect(findBoardModels(board, 'atlas2:9b')).toEqual([]);
  });

  it('treats the same model listed twice — as served and as run at home, or run another way — as one model', () => {
    // As on the published board: a provider's row, a row for the same model with reasoning off,
    // and a row someone made by running it themselves.
    const cell = (score: number, extra: object = {}) => ({ score, verdict: score >= 90 ? 'good' : score >= 85 ? 'marginal' : 'poor', recommended: false, ...extra }) as const;
    const board = {
      examVersion: 'x',
      generatedAt: '2026-12-29T00:00:00Z',
      thresholds: { fit: 90, usable: 85 },
      rules: ['r'],
      models: [
        row('qwen/qwen3.5-9b', 9, { name: 'Qwen 3.5 9B', family: 'Qwen', results: { es: cell(89, { stale: true }), zh: cell(79, { stale: true }) } }),
        row('qwen/qwen3.5-9b#reasoning-off', 9, { name: 'Qwen 3.5 9B (reasoning off)', family: 'Qwen', results: { es: cell(85), pt: cell(90, { provisional: true }) } }),
        row('google/gemma-3-4b-it', 4.3, { name: 'Gemma 3 4B', family: 'Gemma', results: { es: cell(79), fr: cell(84) } }),
        row('gemma3:4b', 4.3, { name: 'Gemma 3 4B (local)', family: 'Gemma', results: { es: cell(89, { stale: true }), bn: cell(53, { stale: true }) } }),
        row('qwen/qwen3.8-27b#reasoning-off', 27, { name: 'Qwen 3.8 27B (reasoning off)', family: 'Qwen', results: { es: cell(93, { provisional: true }) } }),
      ],
    } satisfies ModelBoard;
    expect(variantOf(board.models[1]!)).toBe('reasoning off');
    expect(variantOf(board.models[0]!)).toBeNull();
    // Every row of the model, the learner's own id first, plain before variant.
    expect(findBoardModels(board, 'qwen3.5:9b').map((model) => model.id)).toEqual(['qwen/qwen3.5-9b', 'qwen/qwen3.5-9b#reasoning-off']);
    expect(findBoardModels(board, 'gemma3:4b').map((model) => model.id)).toEqual(['gemma3:4b', 'google/gemma-3-4b-it']);
    expect(findBoardModels(board, 'google/gemma-3-4b-it').map((model) => model.id)).toEqual(['google/gemma-3-4b-it', 'gemma3:4b']);
    expect(found('qwen/qwen3.5-9b', board)).toBe('qwen/qwen3.5-9b');

    const say = (id: string, lang: 'es' | 'pt' | 'zh' | 'fr' | 'bn' | 'hi', language: string) => boardSentence(boardWord(board, id, lang), language);
    // The result on the current paper is the one quoted, and how it was run is said.
    expect(say('qwen3.5:9b', 'es', 'Spanish')).toBe('Usable for Spanish in our results; expect mistakes. That is with reasoning off.');
    expect(say('qwen/qwen3.5-9b', 'pt', 'Portuguese')).toBe('Provisionally recommended for Portuguese: it meets everything tested so far, and the conversation test is still to come. That is with reasoning off.');
    // Only an older result exists for this language: it is quoted as such.
    expect(say('qwen3.5:9b', 'zh', 'Mandarin Chinese')).toBe('Not recommended for Mandarin Chinese in our results. You can still use it. That result is from an earlier paper or an unfinished run.');
    // A model run at home and its provider's row: the current result wins over the old one.
    expect(say('gemma3:4b', 'es', 'Spanish')).toBe('Not recommended for Spanish in our results. You can still use it.');
    expect(say('gemma3:4b', 'fr', 'French')).toBe('Not recommended for French in our results. You can still use it.');
    expect(say('gemma3:4b', 'bn', 'Bengali')).toMatch(/^Not recommended for Bengali .* earlier paper/);
    expect(say('gemma3:4b', 'hi', 'Hindi')).toMatch(/^Not tested for Hindi: /);
    // Tested only one way: that is what there is to say, with how.
    expect(say('qwen3.8:27b', 'es', 'Spanish')).toBe('Provisionally recommended for Spanish: it meets everything tested so far, and the conversation test is still to come. That is with reasoning off.');
    expect(say('qwen3.8:14b', 'es', 'Spanish')).toMatch(/^Not tested: /);
  });

  it('reads the board’s own fields for a variant and for rows that are the same model', () => {
    const cell = (score: number, extra: object = {}) => ({ score, verdict: score >= 90 ? 'good' : score >= 85 ? 'marginal' : 'poor', recommended: false, ...extra }) as const;
    const board = {
      examVersion: 'x',
      generatedAt: '2026-12-29T00:00:00Z',
      thresholds: { fit: 90, usable: 85 },
      rules: ['r'],
      models: [
        row('acme/atlas-2-9b', 9, { name: 'Atlas 2 9B', family: 'Atlas', results: { es: cell(84), fr: cell(92, { provisional: true }) } }),
        // The same model run another way. The field says how; the id need not.
        row('acme/atlas-2-9b-nothink', 9, { name: 'Atlas 2 9B (reasoning off)', family: 'Atlas', variant: 'reasoning off', sameAs: 'acme/atlas-2-9b', results: { es: cell(91, { provisional: true }) } }),
        // An older run of it under a name of someone's own: only the board can know these are one model.
        row('homelab-tutor', 9, { name: 'Atlas 2 9B (local, 4-bit)', family: 'Atlas', sameAs: 'acme/atlas-2-9b', results: { es: cell(70, { stale: true }), bn: cell(55, { stale: true }) } }),
        // The field wins over a tag in the id.
        row('acme/borealis-7b#reasoning-off', 7, { name: 'Borealis 7B', family: 'Borealis', variant: 'thinking switched off', results: { es: cell(88) } }),
        // A link to a row the board does not have is ignored.
        row('acme/cirrus-3b', 3, { name: 'Cirrus 3B', family: 'Cirrus', sameAs: 'acme/gone', results: { es: cell(60) } }),
      ],
    } satisfies ModelBoard;
    expect(board.models.map(variantOf)).toEqual([null, 'reasoning off', null, 'thinking switched off', null]);

    // Whichever row the learner's id names, every row of the model is found: own id first, the plain row before the others.
    expect(findBoardModels(board, 'atlas2:9b').map((model) => model.id)).toEqual(['acme/atlas-2-9b', 'acme/atlas-2-9b-nothink', 'homelab-tutor']);
    expect(findBoardModels(board, 'homelab-tutor').map((model) => model.id)).toEqual(['homelab-tutor', 'acme/atlas-2-9b', 'acme/atlas-2-9b-nothink']);
    expect(findBoardModels(board, 'acme/atlas-2-9b-nothink').map((model) => model.id)).toEqual(['acme/atlas-2-9b-nothink', 'acme/atlas-2-9b', 'homelab-tutor']);
    expect(findBoardModels(board, 'cirrus:3b').map((model) => model.id)).toEqual(['acme/cirrus-3b']);
    expect(findBoardModels(board, 'atlas2:14b')).toEqual([]);

    const say = (id: string, lang: 'es' | 'fr' | 'bn' | 'hi', language: string) => boardSentence(boardWord(board, id, lang), language);
    // The plain row's current result is quoted first; a variant's only when it is the one there is, and then with how it was run.
    expect(say('atlas2:9b', 'es', 'Spanish')).toBe('Not recommended for Spanish in our results. You can still use it.');
    expect(say('homelab-tutor', 'es', 'Spanish')).toBe('Not recommended for Spanish in our results. You can still use it.');
    expect(say('homelab-tutor', 'fr', 'French')).toBe('Provisionally recommended for French: it meets everything tested so far, and the conversation test is still to come.');
    expect(say('acme/atlas-2-9b-nothink', 'es', 'Spanish')).toBe('Provisionally recommended for Spanish: it meets everything tested so far, and the conversation test is still to come. That is with reasoning off.');
    expect(say('atlas2:9b', 'bn', 'Bengali')).toBe('Not recommended for Bengali in our results. You can still use it. That result is from an earlier paper or an unfinished run.');
    expect(say('atlas2:9b', 'hi', 'Hindi')).toBe('Not tested for Hindi: Atlas 2 9B is in our results, but did not sit the Hindi exam.');
    expect(say('borealis:7b', 'es', 'Spanish')).toBe('Usable for Spanish in our results; expect mistakes. That is with thinking switched off.');
  });

  it('takes a size the id does not spell out from the board', () => {
    const board = { models: [row('mistralai/mistral-nemo', 12.2), row('microsoft/phi-4', 14.7)] };
    expect(found('mistral-nemo', board)).toBe('mistralai/mistral-nemo');
    expect(found('mistral-nemo:12b', board)).toBe('mistralai/mistral-nemo');
    expect(found('mistral-nemo:7b', board)).toBeNull();
    expect(found('phi4', board)).toBe('microsoft/phi-4');
    expect(found('phi4:14b', board)).toBe('microsoft/phi-4'); // tags round the size down
    expect(found('phi4:12b', board)).toBeNull();
    expect(found('phi4:16b', board)).toBeNull();
    expect(found('phi4-mini', board)).toBeNull();
  });

  it('reduces an id to family, version and size', () => {
    // Cloudflare's names: its own prefix, and a tag for faster serving of the same weights.
    expect(modelParts('@cf/google/gemma-4-26b-a4b-it')).toEqual(modelParts('google/gemma-4-26b-a4b-it'));
    expect(modelParts('@cf/meta/llama-3.3-70b-instruct-fp8-fast')).toEqual(modelParts('meta-llama/llama-3.3-70b-instruct'));
    expect(modelParts('x/some-model-9b-fast')).not.toEqual(modelParts('x/some-model-9b'));
    expect(modelParts('google/gemma-4-31b-it')).toEqual({ words: ['gemma', '4'], sizes: [31] });
    expect(modelParts('gemma4:31b-it-q4_K_M')).toEqual({ words: ['gemma', '4'], sizes: [31] });
    expect(modelParts('qwen/qwen3.5-0.8b')).toEqual({ words: ['qwen', '3', '5'], sizes: [0.8] });
    expect(modelParts('qwen3.5:0.8b')).toEqual({ words: ['qwen', '3', '5'], sizes: [0.8] });
    expect(modelParts('claude-sonnet-5-6-20261001')).toEqual({ words: ['claude', 'sonnet', '5', '6'], sizes: [] });
    expect(modelParts('mistralai/ministral-8b-2512')).toEqual({ words: ['ministral', '2512'], sizes: [8] });
  });
});

describe('what the board says, in one line', () => {
  const MISTRAL = 'mistral-small3.2:24b';
  const say = (id: string, lang: Parameters<typeof boardWord>[2], language: string) => boardSentence(boardWord(SAMPLE_BOARD, id, lang), language);

  it('covers every standing, in words', () => {
    expect(say(MISTRAL, 'es', 'Spanish')).toBe('Recommended for Spanish in our results.');
    expect(say(MISTRAL, 'hi', 'Hindi')).toBe('Provisionally recommended for Hindi: it meets everything tested so far, and the conversation test is still to come.');
    expect(say(MISTRAL, 'ar', 'Arabic')).toBe('Fit for beginners only in Arabic, in our results.');
    expect(say(MISTRAL, 'zh', 'Mandarin Chinese')).toBe('Usable for Mandarin Chinese in our results; expect mistakes.');
    expect(say(MISTRAL, 'bn', 'Bengali')).toBe('Not recommended for Bengali in our results. You can still use it.');
    expect(say('gemma3:12b', 'hi', 'Hindi')).toBe('Fit on the Hindi exam in our results, but not recommended at every level. That result is from an earlier paper or an unfinished run.');
  });

  it('says "not tested" for a language the model did not sit, and for a model that is not there', () => {
    expect(boardWord(SAMPLE_BOARD, 'gemma3:12b', 'bn')).toMatchObject({ kind: 'no-language' });
    expect(say('gemma3:12b', 'bn', 'Bengali')).toBe('Not tested for Bengali: Gemma 3 12B is in our results, but did not sit the Bengali exam.');
    expect(boardWord(SAMPLE_BOARD, 'my-own-model', 'es')).toEqual({ kind: 'not-tested' });
    expect(say('my-own-model', 'es', 'Spanish')).toMatch(/^Not tested: /);
    expect(say('gemma4:12b', 'es', 'Spanish')).toMatch(/^Not tested: /); // a size we did not test is not guessed at
  });

  it('maps a standing onto the in-app check’s verdicts, to tell when the two disagree', () => {
    expect((['recommended', 'provisional', 'beginners', 'fit', 'usable', 'poor'] as const).map(asVerdict)).toEqual(['good', 'good', 'good', 'good', 'marginal', 'poor']);
  });
});
