/**
 * One place for "try again in a moment": a rate limit or a provider hiccup (429, 500, 502, 503,
 * 529) is retried a couple of times with a short wait before the learner ever sees an error.
 * Network failures are not retried here (they are usually CORS, permission or a wrong address),
 * and neither is an out-of-credit reply, which waiting cannot fix.
 */
import { ModelError } from '@/contracts/model';
import { HINTS } from './errors';
import type { Transport, TransportEndpoint } from './reach';

export interface RetryOptions {
  /** Extra attempts after the first (default 2; 0 turns retrying off). */
  attempts?: number;
  /** Wait function (tests replace it). Must reject if the signal aborts. */
  sleep?: (ms: number, signal?: AbortSignal | null) => Promise<void>;
}

const RETRYABLE = new Set([429, 500, 502, 503, 529]);
/** A provider that asks for a longer wait than this gets its error shown instead. */
const MAX_WAIT_MS = 10_000;
const NO_POINT =
  /insufficient[\s_-]?(balance|credits?|quota|funds)|insufficient_quota|exceeded your current quota|billing|spend(ing)? limit/i;

export function abortableSleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    const cancelled = () => new ModelError('aborted', 'The request was cancelled.', HINTS.aborted);
    if (signal?.aborted) return reject(cancelled());
    const onAbort = () => {
      clearTimeout(timer);
      reject(cancelled());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface SendResult {
  response: Response;
  /** Body text of a non-2xx response (already read). */
  errorText?: string;
}

export async function sendWithRetry(
  transport: Transport,
  url: string,
  init: RequestInit,
  endpoint: TransportEndpoint,
  options: RetryOptions = {},
): Promise<SendResult> {
  const attempts = options.attempts ?? 2;
  const sleep = options.sleep ?? abortableSleep;
  for (let attempt = 0; ; attempt++) {
    const response = await transport.send(url, init, endpoint);
    if (response.ok) return { response };
    const errorText = await response.text().catch(() => '');
    if (!RETRYABLE.has(response.status) || attempt >= attempts || NO_POINT.test(errorText))
      return { response, errorText };
    const asked = Number(response.headers.get('retry-after'));
    const wait = Number.isFinite(asked) && asked > 0 ? asked * 1000 : 600 * 3 ** attempt;
    if (wait > MAX_WAIT_MS) return { response, errorText };
    await sleep(wait, init.signal);
  }
}
