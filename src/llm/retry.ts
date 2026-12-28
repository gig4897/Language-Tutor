/**
 * One place for "try again in a moment": a rate limit or a provider hiccup (429, 500, 502, 503,
 * 529) is retried a couple of times before the learner ever sees an error. The wait is short,
 * unless the provider says how long its rate limit lasts: then it is as long as it asks, capped.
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
  /** Never wait longer than this at once (default: 65 s for a rate limit, 10 s otherwise). */
  maxWaitMs?: number;
}

const RETRYABLE = new Set([429, 500, 502, 503, 529]);
/** The longest wait after a server hiccup; a provider that asks for more gets its error shown. */
const MAX_WAIT_MS = 10_000;
/** The longest wait for a rate limit: enough for any per-minute window to reopen. */
const MAX_RATE_LIMIT_WAIT_MS = 65_000;
/** The longest one request may spend waiting, over all its attempts. */
const MAX_TOTAL_WAIT_MS = 90_000;
/** First wait for a per-minute limit that does not say when it reopens; doubled on the second. */
const PER_MINUTE_WAIT_MS = 20_000;

const NO_POINT = /insufficient[\s_-]?(balance|credits?|quota|funds)|spend(ing)? limit/i;
/** Google uses these words for ordinary per-minute limits too, but then says when to retry. */
const NO_POINT_UNLESS_TOLD =
  /exceeded your current quota|billing|per[\s_-]?day|\bdaily\b|\b[rt]pd\b/i;
const PER_MINUTE = /per[\s_-]?min(ute)?|\/\s?min(ute)?\b|\b[rt]pm\b/i;

const UNIT_MS: Record<string, number> = { h: 3_600_000, m: 60_000, s: 1000, ms: 1 };

/** "7.66s", "1m2.5s", "120ms", "20 seconds" → milliseconds. */
function durationMs(text: string): number | undefined {
  let total: number | undefined;
  for (const [, amount, unit = ''] of text.matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)/gi)) {
    const u = unit.toLowerCase();
    const key = u === 'ms' || u.startsWith('milli') ? 'ms' : u.charAt(0);
    total = (total ?? 0) + Number(amount) * (UNIT_MS[key] ?? 0);
  }
  return total;
}

/** A moment given as epoch seconds or milliseconds → how long until then. */
function untilEpoch(value: number, now: number): number | undefined {
  const at = value > 1e12 ? value : value > 1e9 ? value * 1000 : undefined;
  return at === undefined ? undefined : at - now;
}

/**
 * How long the provider asked us to wait, if it said. Browsers hide Retry-After unless the
 * provider exposes it to other origins, so the error text is read as well.
 */
export function askedWaitMs(headers: Headers, body: string, now: number): number | undefined {
  const positive = (ms: number | undefined) =>
    ms !== undefined && Number.isFinite(ms) && ms > 0 ? Math.ceil(ms) : undefined;

  const header = headers.get('retry-after')?.trim();
  if (header) {
    const seconds = Number(header);
    const ms = positive(Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - now);
    if (ms !== undefined) return ms;
  }
  // Google: "retryDelay": "34s"
  const field = /"retry_?(?:delay|after)(_ms)?(?:_seconds)?"\s*:\s*"?(\d+(?:\.\d+)?)/i.exec(body);
  if (field) {
    const ms = positive(Number(field[2]) * (field[1] ? 1 : 1000));
    if (ms !== undefined) return ms;
  }
  // OpenAI, Groq: "Please try again in 1m2.5s."
  const said =
    /\b(?:try again|retry|wait)\b(?:\s+(?:in|after|for|at least|about))*\s+((?:\d+(?:\.\d+)?\s*(?:hours?|h|minutes?|mins?|milliseconds?|ms|m|seconds?|secs?|s)(?![a-z])\s*)+)/i.exec(
      body,
    );
  if (said?.[1]) {
    const ms = positive(durationMs(said[1]));
    if (ms !== undefined) return ms;
  }
  // OpenRouter: a reset moment, as a header or echoed in the error's metadata
  const reset =
    headers.get('x-ratelimit-reset') ?? /"x-ratelimit-reset"\s*:\s*"?(\d+)/i.exec(body)?.[1];
  return reset ? positive(untilEpoch(Number(reset), now)) : undefined;
}

/** How long to wait before the next attempt; undefined when waiting is not worth it. */
function waitBefore(
  response: Response,
  errorText: string,
  attempt: number,
  maxWaitMs: number,
): number | undefined {
  if (!RETRYABLE.has(response.status) || NO_POINT.test(errorText)) return undefined;
  const asked = askedWaitMs(response.headers, errorText, Date.now());
  if (asked === undefined && NO_POINT_UNLESS_TOLD.test(errorText)) return undefined;
  const limited = response.status === 429;
  const wait =
    asked ??
    (limited && PER_MINUTE.test(errorText)
      ? PER_MINUTE_WAIT_MS * 2 ** attempt
      : 600 * 3 ** attempt);
  return wait > Math.min(maxWaitMs, limited ? MAX_RATE_LIMIT_WAIT_MS : MAX_WAIT_MS)
    ? undefined
    : wait;
}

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
  let waited = 0;
  for (let attempt = 0; ; attempt++) {
    const response = await transport.send(url, init, endpoint);
    if (response.ok) return { response };
    const errorText = await response.text().catch(() => '');
    const wait =
      attempt < attempts
        ? waitBefore(response, errorText, attempt, options.maxWaitMs ?? Infinity)
        : undefined;
    if (wait === undefined || waited + wait > MAX_TOTAL_WAIT_MS) return { response, errorText };
    waited += wait;
    try {
      await sleep(wait, init.signal);
    } catch (err) {
      // Out of time while waiting: the provider's own answer says more than "timed out".
      const reason = init.signal?.reason as { name?: string } | undefined;
      if (reason?.name === 'TimeoutError') return { response, errorText };
      throw err;
    }
  }
}
