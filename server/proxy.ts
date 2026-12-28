/**
 * Pass-through to the household's own model (or speech) server.
 *
 *   /api/model/v1/chat/completions  →  <MODEL_UPSTREAM>/v1/chat/completions
 *
 * Why it exists: the app, the sync API and the model then share one origin, so a phone that can
 * reach this server can reach the model too — no CORS setup on the model server, no second
 * address to publish, no key in the browser.
 *
 * What keeps it from being an open relay:
 *  - the caller must be signed in (checked by the route before this runs);
 *  - the destination host is fixed at start-up — nothing in a request can change it, and
 *    redirects from the upstream are not followed;
 *  - only OpenAI-style `/v1/...` paths made of plain path characters are accepted;
 *  - request headers are forwarded from a short allowlist: the session cookie, any
 *    Authorization the browser sent and the client's address never reach the upstream;
 *  - the upstream's key is added here and its response headers are filtered on the way back
 *    (it cannot set cookies on this origin).
 */
import type { Upstream } from './env';
import { ApiError, errorResponse } from './http';

/** `/v1`, then segments of unreserved characters (model ids such as `gemma3:4b` included). */
const ALLOWED_PATH = /^\/v1(?:\/[A-Za-z0-9._:~-]+)*\/?$/;

const FORWARD_REQUEST_HEADERS = [
  'content-type',
  'accept',
  'accept-language',
  'idempotency-key',
  'openai-beta',
];
const FORWARD_RESPONSE_HEADERS = [
  'content-type',
  'retry-after',
  'x-request-id',
  'openai-processing-ms',
  'x-ratelimit-limit-requests',
  'x-ratelimit-remaining-requests',
  'x-ratelimit-reset-requests',
  'x-ratelimit-limit-tokens',
  'x-ratelimit-remaining-tokens',
  'x-ratelimit-reset-tokens',
];

export interface PassThroughOptions {
  upstream: Upstream;
  /** What to call the upstream in error messages. */
  label: 'model' | 'speech';
  /** How long to wait for the upstream to start answering. */
  timeoutMs: number;
  /** How long a streamed answer may go quiet before it is cut off. */
  idleMs: number;
  /** Requests one account may have running at once. */
  maxConcurrent: number;
  fetch?: typeof fetch;
}

/** Build the upstream URL for a request path, or null if the path is not one we forward. */
export function upstreamUrl(upstream: Upstream, path: string, search: string): URL | null {
  if (!ALLOWED_PATH.test(path)) return null;
  if (path.split('/').some((segment) => segment === '.' || segment === '..')) return null;
  const url = new URL(`${upstream.origin}${upstream.basePath}${path}${search}`);
  // Cannot differ given the checks above; asserted because everything depends on it.
  if (url.origin !== upstream.origin) return null;
  return url;
}

/**
 * Hand a response body on chunk by chunk, but give up on it if nothing arrives (or nothing is
 * taken) for `idleMs`: a model that hangs mid-answer, or a phone that walked away without
 * closing the connection, must not hold a request — and the model — for ever.
 */
function relay(
  body: ReadableStream<Uint8Array>,
  idleMs: number,
  onIdle: () => void,
  onEnd: () => void,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ended = false;
  let stalled = false;
  const end = () => {
    if (ended) return;
    ended = true;
    clearTimeout(timer);
    onEnd();
  };
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      onIdle();
      end();
      void reader.cancel().catch(() => {});
    }, idleMs);
  };
  arm();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (stalled) throw new Error('the upstream went quiet');
        if (done) {
          end();
          controller.close();
          return;
        }
        arm();
        controller.enqueue(value);
      } catch (err) {
        end();
        controller.error(stalled ? new Error('the upstream went quiet') : err);
      }
    },
    cancel(reason) {
      end();
      return reader.cancel(reason);
    },
  });
}

export function createPassThrough(options: PassThroughOptions) {
  const { upstream, label, timeoutMs, idleMs, maxConcurrent } = options;
  const doFetch = options.fetch ?? fetch;
  const name = label === 'model' ? 'model server' : 'speech server';
  /** Requests in flight, by account. In memory: the pass-through runs in one server process. */
  const running = new Map<string, number>();

  /**
   * @param path the request path after the mount point, e.g. `/v1/chat/completions`
   * @param userId the signed-in account making the request
   */
  return async function passThrough(
    request: Request,
    path: string,
    userId: string,
  ): Promise<Response> {
    const incoming = new URL(request.url);
    const target = upstreamUrl(upstream, path, incoming.search);
    if (!target) throw new ApiError(404, 'not_found', 'Only /v1/… paths are forwarded.');

    // One account cannot occupy the household's model with a pile of parallel requests.
    const inFlight = running.get(userId) ?? 0;
    if (inFlight >= maxConcurrent) {
      throw new ApiError(
        429,
        'too_many_requests',
        `This account already has ${inFlight} requests running on the ${name}. Wait for one to finish.`,
      );
    }
    running.set(userId, inFlight + 1);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      const left = (running.get(userId) ?? 1) - 1;
      if (left > 0) running.set(userId, left);
      else running.delete(userId);
    };

    try {
      const headers = new Headers();
      for (const header of FORWARD_REQUEST_HEADERS) {
        const value = request.headers.get(header);
        if (value) headers.set(header, value);
      }
      if (upstream.key) headers.set('authorization', `Bearer ${upstream.key}`);

      // Buffered (the route caps its size) so the upstream gets a Content-Length: some small
      // model servers do not accept chunked uploads.
      const body = request.method === 'GET' ? undefined : await request.arrayBuffer();

      const cutOff = new AbortController();
      const timer = setTimeout(() => cutOff.abort(), timeoutMs);
      let response: Response;
      try {
        response = await doFetch(target, {
          method: request.method,
          headers,
          body,
          redirect: 'manual',
          // Stop the model working if the learner's request goes away.
          signal: AbortSignal.any([cutOff.signal, request.signal]),
        });
      } catch {
        release();
        if (cutOff.signal.aborted) {
          return errorResponse(504, 'upstream_timeout', `The ${name} took too long to answer.`);
        }
        if (request.signal.aborted) return new Response(null, { status: 499 });
        return errorResponse(
          502,
          'upstream_unreachable',
          `This server could not reach the ${name}.`,
        );
      } finally {
        clearTimeout(timer);
      }

      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel().catch(() => {});
        release();
        return errorResponse(
          502,
          'upstream_redirect',
          `The ${name} answered with a redirect, which is not followed.`,
        );
      }
      if (response.status === 401 || response.status === 403 || response.status === 407) {
        // A 401 from here would look like "your session ended" to the app. It is this server's
        // key the upstream refused, which only whoever runs the server can fix.
        await response.body?.cancel().catch(() => {});
        release();
        return errorResponse(
          502,
          'upstream_rejected',
          `The ${name} refused this server's credentials.`,
        );
      }

      const out = new Headers();
      for (const header of FORWARD_RESPONSE_HEADERS) {
        const value = response.headers.get(header);
        if (value) out.set(header, value);
      }
      // Tell any proxy in front of us (nginx and friends) not to hold a stream back.
      if ((out.get('content-type') ?? '').includes('text/event-stream'))
        out.set('x-accel-buffering', 'no');
      if (!response.body) {
        release();
        return new Response(null, { status: response.status, headers: out });
      }
      // The body is handed on as it arrives: tokens reach the learner as the model produces
      // them. The account's slot is freed when the body ends, fails, is abandoned or stalls.
      return new Response(
        relay(response.body, idleMs, () => cutOff.abort(), release),
        { status: response.status, headers: out },
      );
    } catch (err) {
      release();
      throw err;
    }
  };
}
