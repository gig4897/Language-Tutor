/**
 * The model board, fetched: `/models/board.json`, written by the qualification runner and
 * published with the site. It is data, not code — never bundled, so that new results reach an
 * installed app without a new build (the service worker keeps the last copy for offline use).
 *
 * Loading fails soft. A missing, unreachable or malformed file is "no board": the models page
 * says the results could not be loaded, and the connect screen simply leaves its line out.
 */
import { useEffect, useState } from 'react';
import { MODEL_BOARD_PATH, zModelBoard } from '@/contracts';
import type { ModelBoard } from '@/contracts';
import { useServices } from '../../services';

export type BoardFetch = (input: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<Pick<Response, 'ok' | 'json'>>;

/**
 * Fetch and validate the board once. Resolves to null when there is none to be had — it never
 * rejects, and it never lets through a file that does not match the contract.
 */
export async function fetchModelBoard(fetchImpl: BoardFetch | undefined = globalThis.fetch?.bind(globalThis), path: string = MODEL_BOARD_PATH): Promise<ModelBoard | null> {
  if (!fetchImpl) return null;
  try {
    const response = await fetchImpl(path, { headers: { accept: 'application/json' } });
    if (!response.ok) return null;
    const parsed = zModelBoard.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    // Offline with nothing cached, a host that answers with its HTML page, a truncated file …
    return null;
  }
}

export interface BoardLoader {
  /** The board, or null if it cannot be had. Asked once; a failure is asked again next time. */
  load(): Promise<ModelBoard | null>;
  /** The board if it has already been loaded in this visit. */
  peek(): ModelBoard | null | undefined;
  /** Forget what was loaded (tests; "Try again"). */
  reset(): void;
}

/** A loader that remembers a board once it has one, and shares one request between callers. */
export function createBoardLoader(fetchImpl?: BoardFetch, path?: string): BoardLoader {
  let board: ModelBoard | null | undefined;
  let pending: Promise<ModelBoard | null> | null = null;
  return {
    load() {
      if (board) return Promise.resolve(board);
      pending ??= fetchModelBoard(fetchImpl, path).then((result) => {
        board = result;
        pending = null;
        return result;
      });
      return pending;
    },
    peek: () => board,
    reset() {
      board = undefined;
      pending = null;
    },
  };
}

/** The app's own loader: one board per visit, shared by the models page and the connect screen. */
export const modelBoard: BoardLoader = createBoardLoader();

export type BoardState = { status: 'loading'; board: null } | { status: 'ready'; board: ModelBoard } | { status: 'unavailable'; board: null };

/**
 * The board for a component. `retry` asks again after a failure. The loader is the one given,
 * else the services' own (tests, sample data), else the app's: the published file.
 */
export function useModelBoard(given?: BoardLoader): BoardState & { retry: () => void } {
  const provided = useServices().modelBoard;
  const loader = given ?? provided ?? modelBoard;
  const known = loader.peek();
  const [state, setState] = useState<BoardState>(known ? { status: 'ready', board: known } : { status: 'loading', board: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    const already = loader.peek();
    if (already) {
      setState({ status: 'ready', board: already });
      return;
    }
    setState({ status: 'loading', board: null });
    void loader.load().then((board) => {
      if (live) setState(board ? { status: 'ready', board } : { status: 'unavailable', board: null });
    });
    return () => {
      live = false;
    };
  }, [loader, attempt]);

  return {
    ...state,
    retry: () => {
      loader.reset();
      setAttempt((value) => value + 1);
    },
  };
}
