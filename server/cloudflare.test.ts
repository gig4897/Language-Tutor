// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { relayedUrl } from '@/llm/reach';
import { handle as publicSite } from '../cloudflare/worker';
import { CLOUDFLARE_MOUNT, relayToCloudflare } from './cloudflare';
import type { CloudflareRelayOptions } from './cloudflare';

const ACCOUNT = '0123456789abcdef0123456789abcdef';
const CHAT = `/${ACCOUNT}/ai/v1/chat/completions`;
const MODELS = `/${ACCOUNT}/ai/models/search`;
const SITE = 'https://site.test';

function relay(
  path: string,
  init: RequestInit = {},
  options: CloudflareRelayOptions = {},
  answer: () => Response | Promise<Response> = () => Response.json({ ok: true }),
) {
  const sent: Array<{ url: string; init: RequestInit }> = [];
  const doFetch = vi.fn(async (url: string | URL | Request, given?: RequestInit) => {
    sent.push({ url: String(url), init: given ?? {} });
    return answer();
  }) as unknown as typeof fetch;
  const request = new Request(`${SITE}${CLOUDFLARE_MOUNT}${path}`, {
    ...init,
    headers: { authorization: 'Bearer learner-token', ...(init.headers as object) },
  });
  const pathname = new URL(request.url).pathname.slice(CLOUDFLARE_MOUNT.length);
  return {
    sent,
    response: relayToCloudflare(request, pathname, { fetch: doFetch, ...options }),
  };
}
const post = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: 'POST',
  body: JSON.stringify(body),
  headers: { 'content-type': 'application/json', ...headers },
});
const later = <T>(ms: number, value: T) =>
  new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

describe('Cloudflare relay', () => {
  it('passes a chat request on with the learner’s own token, and nothing else about them', async () => {
    const { sent, response } = relay(
      CHAT,
      post(
        { model: 'm' },
        { cookie: 'session=secret', 'x-forwarded-for': '10.0.0.1', referer: SITE },
      ),
    );
    const res = await response;
    expect(res.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe(
      `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/v1/chat/completions`,
    );
    expect(Object.fromEntries(sent[0]!.init.headers as Headers)).toEqual({
      authorization: 'Bearer learner-token',
      'content-type': 'application/json',
    });
    expect(sent[0]!.init.body).toBe('{"model":"m"}');
    expect(sent[0]!.init.redirect).toBe('manual');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('passes the model search on with its query', async () => {
    const { sent, response } = relay(`${MODELS}?per_page=100&task=Text%20Generation`);
    expect((await response).status).toBe(200);
    expect(sent[0]!.url).toBe(
      `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/models/search?per_page=100&task=Text%20Generation`,
    );
  });

  it.each([
    ['another Cloudflare API', 'GET', `/${ACCOUNT}/workers/scripts`],
    ['a chat request that is a GET', 'GET', CHAT],
    ['a search that is a POST', 'POST', MODELS],
    ['running a model by the other route', 'POST', `/${ACCOUNT}/ai/run/@cf/some/model`],
    ['something that is no account id', 'POST', '/me/ai/v1/chat/completions'],
    ['climbing out of the account', 'GET', `/${ACCOUNT}/ai/models/search/../../../tokens`],
    ['an encoded climb', 'GET', `/${ACCOUNT}/ai%2f..%2f..%2fai/models/search`],
    ['more path after the end', 'POST', `${CHAT}/x`],
    ['another host in disguise', 'GET', `//evil.test/${ACCOUNT}/ai/models/search`],
  ])('refuses %s', async (_what, method, path) => {
    const { sent, response } = relay(path, { method });
    expect((await response).status).toBe(404);
    expect(sent).toHaveLength(0);
  });

  it('refuses a request with no token, from another site, or too large', async () => {
    const without = await relayToCloudflare(
      new Request(`${SITE}${CLOUDFLARE_MOUNT}${CHAT}`, { method: 'POST', body: '{}' }),
      CHAT,
    );
    expect(without.status).toBe(401);
    const foreign = relay(CHAT, post({}, { 'sec-fetch-site': 'cross-site' }));
    expect((await foreign.response).status).toBe(403);
    const large = relay(CHAT, post({ text: 'x'.repeat(200) }), { maxBytes: 100 });
    expect((await large.response).status).toBe(413);
    expect(foreign.sent.length + large.sent.length).toBe(0);
  });

  it('hands Cloudflare’s own errors back as they are, but not its cookies', async () => {
    const said = { errors: [{ code: 10000, message: 'Authentication error' }] };
    const { response } = relay(CHAT, post({}), {}, () =>
      Response.json(said, { status: 401, headers: { 'set-cookie': 'a=b', 'cf-ray': 'r1' } }),
    );
    const res = await response;
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual(said);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('cf-ray')).toBe('r1');
  });

  it('does not follow a redirect, and says when Cloudflare cannot be reached or is too slow', async () => {
    const moved = relay(
      CHAT,
      post({}),
      {},
      () => new Response(null, { status: 302, headers: { location: 'https://evil.test' } }),
    );
    expect((await moved.response).status).toBe(502);
    const down = relay(CHAT, post({}), {}, () => Promise.reject(new TypeError('no route')));
    expect((await down.response).status).toBe(502);
    const slow = await relayToCloudflare(
      new Request(`${SITE}${CLOUDFLARE_MOUNT}${CHAT}`, {
        ...post({}),
        headers: { authorization: 'Bearer t' },
      }),
      CHAT,
      {
        timeoutMs: 20,
        fetch: ((_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal!.addEventListener('abort', () => reject(new Error('aborted')));
          })) as unknown as typeof fetch,
      },
    );
    expect(slow.status).toBe(504);
  });

  describe('when Cloudflare is slow to begin', () => {
    it('begins the reply anyway, and the JSON that follows still reads', async () => {
      const { response } = relay(CHAT, post({}), { holdMs: 10 }, () =>
        later(60, Response.json({ choices: [{ message: { content: 'hola' } }] })),
      );
      const res = await response;
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ choices: [{ message: { content: 'hola' } }] });
    });

    it('writes a late failure into the body, with its status and Cloudflare’s words', async () => {
      const { response } = relay(CHAT, post({}), { holdMs: 10 }, () =>
        later(60, Response.json({ errors: [{ message: 'Capacity exceeded' }] }, { status: 429 })),
      );
      expect(await (await response).json()).toEqual({
        error: { code: 429, message: 'Capacity exceeded' },
      });
    });

    it('fills a stream with comment lines, which readers skip', async () => {
      const { response } = relay(CHAT, post({ stream: true }), { holdMs: 10 }, () =>
        later(60, new Response('data: {"a":1}\n\n')),
      );
      const res = await response;
      expect(res.headers.get('content-type')).toBe('text/event-stream');
      expect(await res.text()).toBe(': waiting\n\ndata: {"a":1}\n\n');
    });

    it('stops the request to Cloudflare when the learner goes away', async () => {
      let aborted = false;
      const res = await relayToCloudflare(
        new Request(`${SITE}${CLOUDFLARE_MOUNT}${CHAT}`, {
          ...post({}),
          headers: { authorization: 'Bearer t' },
        }),
        CHAT,
        {
          holdMs: 5,
          fetch: ((_url: string, init: RequestInit) =>
            new Promise((_resolve, reject) => {
              init.signal!.addEventListener('abort', () => {
                aborted = true;
                reject(new Error('aborted'));
              });
            })) as unknown as typeof fetch,
        },
      );
      await res.body!.cancel();
      expect(aborted).toBe(true);
    });
  });

  it('is where the app sends these requests, on the public site and on a server of one’s own', async () => {
    const real = `https://api.cloudflare.com/client/v4/accounts${CHAT}`;
    expect(relayedUrl(real, SITE)).toBe(`${SITE}${CLOUDFLARE_MOUNT}${CHAT}`);
    // The public site's script answers for itself what is not to be passed on.
    const res = await publicSite(new Request(`${SITE}${CLOUDFLARE_MOUNT}/x`), {
      ASSETS: { fetch },
    });
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe('not_found');
  });
});
