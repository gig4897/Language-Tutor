import { describe, expect, it, vi } from 'vitest';
import { MODEL_BOARD_PATH, zModelBoard } from '@/contracts';
import { LANG_CODES } from '@/contracts/languages';
import { createBoardLoader, fetchModelBoard } from './board';
import type { BoardFetch } from './board';
import { pendingBoard, SAMPLE_BOARD } from './fixtures';

const answer = (body: unknown, ok = true): Awaited<ReturnType<BoardFetch>> => ({ ok, json: async () => body });

describe('the fixtures', () => {
  it('are boards the contract accepts, and cover every state the page draws', () => {
    expect(zModelBoard.safeParse(SAMPLE_BOARD).success).toBe(true);
    const cells = SAMPLE_BOARD.models.flatMap((model) => Object.values(model.results));
    expect(SAMPLE_BOARD.models.some((model) => model.recommendedAll)).toBe(true);
    expect(cells.some((cell) => cell.recommended)).toBe(true);
    expect(cells.some((cell) => cell.provisional && !cell.conversation)).toBe(true); // has not sat the conversation test
    expect(cells.some((cell) => cell.provisional && cell.conversation && !cell.conversation.read)).toBe(true); // sat, not yet read
    expect(cells.some((cell) => cell.verdict === 'marginal')).toBe(true);
    expect(cells.some((cell) => cell.verdict === 'poor')).toBe(true);
    expect(cells.some((cell) => cell.stale)).toBe(true);
    expect(cells.some((cell) => cell.beginnersOnly)).toBe(true); // fit for beginners only, in the board's own field
    expect(cells.some((cell) => cell.beginnersOnly && !cell.notes)).toBe(true); // … with no note to read it from
    expect(SAMPLE_BOARD.models.some((model) => LANG_CODES.some((lang) => !model.results[lang]))).toBe(true); // a language not sat
    expect(SAMPLE_BOARD.models.some((model) => model.open && model.hardware && model.paramsB)).toBe(true);
    expect(SAMPLE_BOARD.models.some((model) => !model.open)).toBe(true);
    // Never both at once.
    expect(cells.some((cell) => cell.recommended && cell.provisional)).toBe(false);
  });

  it('include today’s state: the conversation test not yet run, so nothing is solidly recommended', () => {
    const today = pendingBoard();
    expect(zModelBoard.safeParse(today).success).toBe(true);
    expect(today.conversationPending).toBe(true);
    const cells = today.models.flatMap((model) => Object.values(model.results));
    expect(cells.some((cell) => cell.recommended)).toBe(false);
    expect(cells.some((cell) => cell.conversation)).toBe(false);
    expect(cells.filter((cell) => cell.provisional).length).toBeGreaterThan(10);
    expect(today.models.some((model) => model.recommendedAll)).toBe(false);
  });
});

describe('fetching the board', () => {
  it('asks for the published file and returns it when it matches the contract', async () => {
    const fetchImpl = vi.fn<BoardFetch>(async () => answer(SAMPLE_BOARD));
    const board = await fetchModelBoard(fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]![0]).toBe(MODEL_BOARD_PATH);
    expect(MODEL_BOARD_PATH).toBe('/models/board.json');
    expect(board).toEqual(SAMPLE_BOARD);
  });

  it('fails soft: a missing file, a page of HTML, a broken board, no network — all are "no board"', async () => {
    expect(await fetchModelBoard(async () => answer(null, false))).toBeNull(); // 404
    expect(
      await fetchModelBoard(async () => ({
        ok: true,
        json: async () => {
          throw new SyntaxError('Unexpected token <'); // the host answered with its HTML page
        },
      })),
    ).toBeNull();
    expect(await fetchModelBoard(async () => answer({ ...SAMPLE_BOARD, thresholds: { fit: 900 } }))).toBeNull(); // not the contract's shape
    expect(await fetchModelBoard(async () => answer({ ...SAMPLE_BOARD, models: [{ id: 'x' }] }))).toBeNull();
    expect(await fetchModelBoard(async () => answer('<!doctype html>'))).toBeNull();
    expect(
      await fetchModelBoard(async () => {
        throw new TypeError('Failed to fetch');
      }),
    ).toBeNull();
  });

  it('does nothing where there is no fetch at all', async () => {
    const original = globalThis.fetch;
    // @ts-expect-error — an environment without fetch
    delete globalThis.fetch;
    try {
      expect(await fetchModelBoard()).toBeNull();
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe('the loader', () => {
  it('shares one request between everyone who asks, and remembers the board', async () => {
    const fetchImpl = vi.fn<BoardFetch>(async () => answer(SAMPLE_BOARD));
    const loader = createBoardLoader(fetchImpl);
    expect(loader.peek()).toBeUndefined();
    const [a, b] = await Promise.all([loader.load(), loader.load()]);
    expect(a).toBe(b);
    expect(a?.models).toHaveLength(SAMPLE_BOARD.models.length);
    expect(loader.peek()).toBe(a);
    await loader.load();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('asks again after a failure, so the board appears once it can be had', async () => {
    let online = false;
    const fetchImpl = vi.fn<BoardFetch>(async () => (online ? answer(SAMPLE_BOARD) : answer(null, false)));
    const loader = createBoardLoader(fetchImpl);
    expect(await loader.load()).toBeNull();
    expect(loader.peek()).toBeNull();
    online = true;
    expect((await loader.load())?.examVersion).toBe(SAMPLE_BOARD.examVersion);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    loader.reset();
    expect(loader.peek()).toBeUndefined();
  });
});
