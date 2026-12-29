/**
 * Passes a learner's requests on to Cloudflare Workers AI, on their own account.
 *
 *   /api/cloudflare/<account id>/ai/v1/chat/completions
 *     → https://api.cloudflare.com/client/v4/accounts/<account id>/ai/v1/chat/completions
 *
 * Why it exists: Cloudflare's API answers no CORS preflight (checked 2026-12-29: 405, no
 * Access-Control headers), so a web page cannot call it, whoever's token it holds. Whatever
 * served the app has to make the call.
 *
 * What it is not: a shared account. There is no Cloudflare token here. Each request carries the
 * learner's own account id and token, both kept on their device, and is billed to them. Nothing
 * is stored or logged on the way through.
 *
 * What keeps it from being an open relay: one fixed host, two fixed paths, one method each, a
 * token required, no redirects followed, no cookie or address passed on, and only pages of this
 * same site may use it.
 *
 * Used by the self-hosted server (server/app.ts) and by the public site (cloudflare/worker.ts,
 * and netlify/edge-functions/cloudflare.ts for the old address). Those run outside Node, so this
 * file imports nothing.
 */

/** Where the app sends these requests on its own origin. `src/llm/reach.ts` holds the same path. */
export const CLOUDFLARE_MOUNT = '/api/cloudflare';
const CLOUDFLARE_ACCOUNTS = 'https://api.cloudflare.com/client/v4/accounts';

const ACCOUNT = '[0-9a-f]{32}';
const ROUTES = [
  { method: 'POST', path: new RegExp(`^/${ACCOUNT}/ai/v1/chat/completions$`) },
  { method: 'GET', path: new RegExp(`^/${ACCOUNT}/ai/models/search$`) },
];
const FORWARD_REQUEST = ['content-type', 'accept', 'authorization'];
const FORWARD_RESPONSE = ['content-type', 'retry-after', 'cf-ray'];

export interface CloudflareRelayOptions {
  /** How long to wait for Cloudflare to start answering. */
  timeoutMs?: number;
  /**
   * Start answering the learner after this long even if Cloudflare has not, and keep the
   * connection alive until it does. Hosts give up on a silent request (Netlify after 40 s), and
   * a long answer that is not streamed can take longer than that to write.
   */
  holdMs?: number;
  /** Largest request accepted, in bytes (a photo is the largest thing the app sends). */
  maxBytes?: number;
  fetch?: typeof fetch;
}

const HEADERS = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };

function refuse(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { ...HEADERS, 'content-type': 'application/json' },
  });
}

/** What went wrong, out of Cloudflare's `{"errors":[{"message"}]}` or whatever else came back. */
function saidIn(text: string): string {
  try {
    const body = JSON.parse(text) as { errors?: Array<{ message?: unknown }> };
    const message = body.errors?.[0]?.message;
    if (typeof message === 'string') return message;
  } catch {
    /* not JSON: use it as it is */
  }
  return text.slice(0, 600);
}

/** @param path the request path after the mount point */
export async function relayToCloudflare(
  request: Request,
  path: string,
  options: CloudflareRelayOptions = {},
): Promise<Response> {
  const { timeoutMs = 120_000, holdMs = 20_000, maxBytes = 12 * 1024 * 1024 } = options;
  const doFetch = options.fetch ?? fetch;
  const url = new URL(request.url);

  if (!ROUTES.some((route) => route.method === request.method && route.path.test(path)))
    return refuse(404, 'not_found', 'Only Workers AI chat and its model list are passed on.');
  if (request.headers.get('sec-fetch-site') === 'cross-site')
    return refuse(403, 'bad_origin', 'Only this site’s own pages may use this address.');
  if (!request.headers.get('authorization'))
    return refuse(401, 'no_token', 'No Cloudflare token was sent.');

  let body: string | undefined;
  if (request.method === 'POST') {
    const tooLarge = () => refuse(413, 'too_large', 'That request is too large to pass on.');
    if (Number(request.headers.get('content-length') ?? 0) > maxBytes) return tooLarge();
    body = await request.text();
    if (body.length > maxBytes) return tooLarge();
  }

  const headers = new Headers();
  for (const name of FORWARD_REQUEST) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  const cutOff = new AbortController();
  const limit = setTimeout(() => cutOff.abort(), timeoutMs);
  const answer = doFetch(`${CLOUDFLARE_ACCOUNTS}${path}${url.search}`, {
    method: request.method,
    headers,
    body,
    redirect: 'manual',
    // Stop the model working if the learner's request goes away.
    signal: AbortSignal.any([cutOff.signal, request.signal]),
  }).then(
    (response) => {
      clearTimeout(limit);
      if (response.status < 300 || response.status >= 400) return response;
      void response.body?.cancel().catch(() => {});
      return refuse(502, 'cloudflare_redirect', 'Cloudflare answered with a redirect.');
    },
    () => {
      clearTimeout(limit);
      return cutOff.signal.aborted
        ? refuse(504, 'cloudflare_timeout', 'Cloudflare took too long to answer.')
        : refuse(502, 'cloudflare_unreachable', 'Cloudflare could not be reached.');
    },
  );

  let hold: ReturnType<typeof setTimeout> | undefined;
  const early = await Promise.race([
    answer,
    new Promise<null>((resolve) => {
      hold = setTimeout(() => resolve(null), holdMs);
    }),
  ]);
  clearTimeout(hold);

  if (early) {
    const out = new Headers(HEADERS);
    for (const name of FORWARD_RESPONSE) {
      const value = early.headers.get(name);
      if (value) out.set(name, value);
    }
    if ((out.get('content-type') ?? '').includes('text/event-stream'))
      out.set('x-accel-buffering', 'no');
    return new Response(early.body, { status: early.status, headers: out });
  }

  // Cloudflare is slow. Begin the reply now and fill the wait with something the reader skips:
  // blank space before JSON, a comment line in an event stream. The status can no longer say
  // that something failed, so a failure is written into the body, in the shape the app reads.
  // (A quote inside a message is escaped in JSON, so this text can only be the option itself.)
  const streamed = body?.includes('"stream":true') ?? false;
  const encoder = new TextEncoder();
  const filler = encoder.encode(streamed ? ': waiting\n\n' : ' ');
  let beat: ReturnType<typeof setInterval> | undefined;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const waiting = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(filler);
      beat = setInterval(() => controller.enqueue(filler), 10_000);
      const response = await answer;
      clearInterval(beat);
      try {
        if (!response.ok) {
          const message = saidIn(await response.text());
          const failure = JSON.stringify({ error: { code: response.status, message } });
          controller.enqueue(encoder.encode(streamed ? `data: ${failure}\n\n` : failure));
        } else if (response.body) {
          reader = response.body.getReader() as ReadableStreamDefaultReader<Uint8Array>;
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            controller.enqueue(value);
          }
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
    cancel(reason) {
      clearInterval(beat);
      cutOff.abort();
      return reader?.cancel(reason);
    },
  });
  return new Response(waiting, {
    status: 200,
    headers: {
      ...HEADERS,
      'content-type': streamed ? 'text/event-stream' : 'application/json',
      'x-accel-buffering': 'no',
    },
  });
}
