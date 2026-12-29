import { describe, expect, it } from 'vitest';
import {
  addressSpaceFor,
  classifyReach,
  createTransport,
  joinUrl,
  normalizeBaseUrl,
} from './reach';

describe('classifyReach', () => {
  it.each([
    ['https://api.openai.com/v1', 'public'],
    ['https://openrouter.ai/api/v1', 'public'],
    ['https://8.8.8.8/v1', 'public'],
    ['https://172.32.0.1/v1', 'public'],
    ['https://100.128.0.1/v1', 'public'],
    ['http://localhost:11434/v1', 'loopback'],
    ['http://LOCALHOST:1234/v1', 'loopback'],
    ['http://ollama.localhost:11434', 'loopback'],
    ['http://127.0.0.1:11434/v1', 'loopback'],
    ['http://127.5.5.5/v1', 'loopback'],
    ['http://[::1]:8080/v1', 'loopback'],
    ['http://0.0.0.0:11434/v1', 'loopback'],
    ['http://[::ffff:127.0.0.1]:8080', 'loopback'],
    ['http://192.168.1.20:11434/v1', 'private'],
    ['http://10.0.0.5:8000/v1', 'private'],
    ['http://172.16.4.4/v1', 'private'],
    ['http://172.31.255.1/v1', 'private'],
    ['http://169.254.10.10/v1', 'private'],
    ['http://100.101.102.103:11434/v1', 'private'],
    ['https://my-mac.tail1234.ts.net/v1', 'private'],
    ['http://studio.local:1234/v1', 'private'],
    ['http://nas.lan/v1', 'private'],
    ['http://gpu-box:8000/v1', 'private'],
    ['http://[fd12:3456::1]:8080/v1', 'private'],
    ['http://[fe80::1]:8080/v1', 'private'],
    ['http://[2001:db8::1]/v1', 'public'],
    ['not a url', 'public'],
  ] as const)('%s → %s', (url, reach) => {
    expect(classifyReach(url)).toBe(reach);
  });
});

describe('addressSpaceFor', () => {
  it('declares a space only for http:// to loopback or private hosts', () => {
    expect(addressSpaceFor('http://localhost:11434/v1/chat/completions')).toBe('loopback');
    expect(addressSpaceFor('http://192.168.1.20:11434/v1')).toBe('local');
    expect(addressSpaceFor('http://gpu-box:8000/v1')).toBe('local');
    expect(addressSpaceFor('https://my-mac.tail1234.ts.net/v1')).toBeUndefined();
    expect(addressSpaceFor('https://localhost:8443/v1')).toBeUndefined();
    expect(addressSpaceFor('https://api.openai.com/v1')).toBeUndefined();
    expect(addressSpaceFor('http://example.com/v1')).toBeUndefined();
  });
});

function recorder(
  behaviour: (
    init: RequestInit & { targetAddressSpace?: string },
    index: number,
  ) => Response | Promise<Response>,
) {
  const inits: (RequestInit & { targetAddressSpace?: string })[] = [];
  const fetchImpl = (async (_input: RequestInfo | URL, init: RequestInit = {}) => {
    inits.push(init);
    return behaviour(init, inits.length - 1);
  }) as typeof fetch;
  return { fetch: fetchImpl, inits };
}

const ok = () => new Response('{}', { status: 200 });

describe('transport', () => {
  it('passes targetAddressSpace for a loopback http:// endpoint', async () => {
    const { fetch, inits } = recorder(ok);
    const transport = createTransport({ fetch, acceptsTargetAddressSpace: () => true });
    await transport.send(
      'http://localhost:11434/v1/models',
      { method: 'GET' },
      { reach: 'loopback' },
    );
    expect(inits[0]!.targetAddressSpace).toBe('loopback');
    expect(inits[0]!.method).toBe('GET');
  });

  it('passes "local" for a private http:// endpoint and nothing for https:// or public hosts', async () => {
    const { fetch, inits } = recorder(ok);
    const transport = createTransport({ fetch, acceptsTargetAddressSpace: () => true });
    await transport.send('http://192.168.1.20:1234/v1/models', {}, { reach: 'private' });
    await transport.send('https://my-mac.tail1234.ts.net/v1/models', {}, { reach: 'private' });
    await transport.send('https://api.openai.com/v1/models', {}, { reach: 'public' });
    expect(inits.map((i) => i.targetAddressSpace)).toEqual(['local', undefined, undefined]);
  });

  it('retries without the option when it causes a TypeError (Safari), and stops sending it to that host', async () => {
    const { fetch, inits } = recorder((init) => {
      if ('targetAddressSpace' in init)
        throw new TypeError("Failed to construct 'Request': invalid enum value");
      return ok();
    });
    const transport = createTransport({ fetch, acceptsTargetAddressSpace: () => true });
    const first = await transport.send(
      'http://localhost:11434/v1/models',
      {},
      { reach: 'loopback' },
    );
    expect(first.status).toBe(200);
    expect(inits).toHaveLength(2);
    expect('targetAddressSpace' in inits[1]!).toBe(false);
    await transport.send('http://localhost:11434/v1/chat/completions', {}, { reach: 'loopback' });
    expect(inits).toHaveLength(3);
    expect('targetAddressSpace' in inits[2]!).toBe(false);
  });

  it('never sends the option when feature detection says the browser rejects it', async () => {
    const { fetch, inits } = recorder(ok);
    const transport = createTransport({ fetch, acceptsTargetAddressSpace: () => false });
    await transport.send('http://localhost:11434/v1/models', {}, { reach: 'loopback' });
    expect(inits).toHaveLength(1);
    expect('targetAddressSpace' in inits[0]!).toBe(false);
  });

  it('keeps sending the option when both attempts fail (the server is simply down)', async () => {
    const { fetch, inits } = recorder(() => {
      throw new TypeError('Failed to fetch');
    });
    const transport = createTransport({
      fetch,
      origin: 'https://app.example.com',
      acceptsTargetAddressSpace: () => true,
      queryPermission: async () => 'granted',
    });
    const err = await transport
      .send('http://localhost:11434/v1/models', {}, { reach: 'loopback', selfHosted: true })
      .catch((e) => e);
    expect(err).toMatchObject({ name: 'ModelError', code: 'network' });
    expect(err.hint).toMatch(/allowed origins/);
    expect(inits).toHaveLength(2);
    await transport
      .send('http://localhost:11434/v1/models', {}, { reach: 'loopback', selfHosted: true })
      .catch(() => undefined);
    expect('targetAddressSpace' in inits[2]!).toBe(true);
  });

  it('reports a blocked browser permission as a permission error', async () => {
    const { fetch } = recorder(() => {
      throw new TypeError('Failed to fetch');
    });
    const asked: string[] = [];
    const transport = createTransport({
      fetch,
      acceptsTargetAddressSpace: () => true,
      queryPermission: async (reach) => {
        asked.push(reach);
        return 'denied';
      },
    });
    const err = await transport
      .send('http://192.168.1.20:1234/v1/models', {}, { reach: 'private', selfHosted: true })
      .catch((e) => e);
    expect(err).toMatchObject({ code: 'permission' });
    expect(asked).toEqual(['private']);
  });

  it('does not retry or reinterpret an abort', async () => {
    const controller = new AbortController();
    const { fetch, inits } = recorder(() => {
      controller.abort();
      throw new DOMException('Aborted', 'AbortError');
    });
    const transport = createTransport({ fetch, acceptsTargetAddressSpace: () => true });
    const err = await transport
      .send(
        'http://localhost:11434/v1/models',
        { signal: controller.signal },
        { reach: 'loopback' },
      )
      .catch((e) => e);
    expect(err).toMatchObject({ code: 'aborted' });
    expect(inits).toHaveLength(1);
  });

  it('explains mixed content for an http:// LAN address from an https page', async () => {
    const { fetch } = recorder(() => {
      throw new TypeError('Failed to fetch');
    });
    const transport = createTransport({
      fetch,
      origin: 'https://app.example.com',
      acceptsTargetAddressSpace: () => true,
      queryPermission: async () => 'prompt',
    });
    const err = await transport
      .send('http://192.168.1.20:1234/v1/models', {}, { reach: 'private', selfHosted: true })
      .catch((e) => e);
    expect(err.hint).toMatch(/https:\/\//);
    expect(err.hint).toMatch(/Tailscale Serve/);
  });

  it('returns non-2xx responses untouched', async () => {
    const transport = createTransport({
      fetch: (async () => new Response('nope', { status: 401 })) as typeof fetch,
    });
    expect(
      (await transport.send('https://api.example.com/v1/models', {}, { reach: 'public' })).status,
    ).toBe(401);
  });
});

describe('transport: redirects', () => {
  const url = 'https://llm.example.com/v1/chat/completions';
  const redirect = () =>
    new Response(null, { status: 307, headers: { location: 'https://x.example/' } });
  const opaque = () => {
    const response = new Response(null, { status: 200 });
    Object.defineProperty(response, 'type', { value: 'opaqueredirect' }); // what a browser returns
    return response;
  };

  it.each([
    ['authorization', { authorization: 'Bearer k' }],
    ['x-api-key', { 'x-api-key': 'k' }],
  ])('never follows one with a key (%s), and explains it', async (_name, headers) => {
    const seen: RequestInit[] = [];
    const transport = createTransport({
      fetch: (async (_url: unknown, init: RequestInit) => {
        seen.push(init);
        if (init.redirect === 'error') throw new TypeError('Failed to fetch');
        return opaque();
      }) as typeof fetch,
    });
    const err = await transport
      .send(url, { method: 'POST', headers, body: 'private' }, { reach: 'public' })
      .catch((e) => e);
    expect(err).toMatchObject({ name: 'ModelError', code: 'network' });
    expect(err.hint).toMatch(/^The address answered with a redirect — use the final address/);
    expect(seen[0]!.redirect).toBe('error');
    expect(seen[1]).toMatchObject({ method: 'GET', redirect: 'manual' });
    expect(seen[1]!.headers).toBeUndefined();
    expect(seen[1]!.body).toBeUndefined();
  });

  it('still reports an ordinary failure of a keyed request as one', async () => {
    const { fetch } = recorder(() => {
      throw new TypeError('Failed to fetch');
    });
    const err = await createTransport({ fetch })
      .send(url, { headers: { authorization: 'Bearer k' } }, { reach: 'public', preset: 'openai' })
      .catch((e) => e);
    expect(err.hint).toMatch(/OpenAI/);
  });

  it('does not follow one from another host without a key either', async () => {
    for (const answer of [redirect, opaque]) {
      const { fetch, inits } = recorder(answer);
      await expect(
        createTransport({ fetch }).send(url, {}, { reach: 'public', selfHosted: true }),
      ).rejects.toMatchObject({ code: 'network', hint: expect.stringMatching(/redirect/) });
      expect(inits).toHaveLength(1);
      expect(inits[0]!.redirect).toBe('manual');
    }
  });

  it('lets the app’s own server redirect, but only within its origin', async () => {
    const { fetch, inits } = recorder(ok);
    const transport = createTransport({ fetch, origin: 'https://app.example.com' });
    await transport.send('https://app.example.com/api/model/v1/models', {}, { reach: 'public' });
    expect(inits[0]).toMatchObject({ redirect: 'follow', mode: 'same-origin' });
  });
});

describe('transport: a model the learner serves themselves gets a few requests at a time', () => {
  const OWN = { reach: 'private', selfHosted: true } as const;

  /** A server that answers each request only when the test says so, and counts what is running. */
  function slowServer() {
    const open: Array<{ url: string; finish: (text?: string) => void }> = [];
    let peak = 0;
    const fetchFn = ((input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        const entry = {
          url: String(input),
          finish: (text = 'ok') => {
            open.splice(open.indexOf(entry), 1);
            resolve(new Response(text, { status: 200 }));
          },
        };
        init?.signal?.addEventListener('abort', () => {
          open.splice(open.indexOf(entry), 1);
          reject(new DOMException('aborted', 'AbortError'));
        });
        open.push(entry);
        peak = Math.max(peak, open.length);
      })) as typeof fetch;
    return { fetchFn, open, peak: () => peak };
  }
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('holds the fourth request until one of the first three has been read to the end', async () => {
    const server = slowServer();
    const transport = createTransport({ fetch: server.fetchFn, origin: 'https://app.example' });
    const sent = [1, 2, 3, 4, 5].map((n) =>
      transport.send(
        `http://192.168.1.20:11434/v1/chat/completions?n=${n}`,
        { method: 'POST' },
        OWN,
      ),
    );
    await tick();
    expect(server.open.map((entry) => entry.url.slice(-1))).toEqual(['1', '2', '3']);

    // Answered, but not read yet: the model is still busy with it (a stream), so the turn is kept.
    server.open[0]!.finish('first');
    const first = await sent[0]!;
    await tick();
    expect(server.open.map((entry) => entry.url.slice(-1))).toEqual(['2', '3']);
    expect(await first.text()).toBe('first');
    await tick();
    expect(server.open.map((entry) => entry.url.slice(-1))).toEqual(['2', '3', '4']);

    // Each caller reads its reply as it comes, as the adapters do; the fifth gets its turn then.
    const texts = sent.slice(1).map((pending) => pending.then((response) => response.text()));
    for (let i = 0; i < 4; i++) {
      server.open[0]?.finish();
      await tick();
      await tick();
    }
    expect(await Promise.all(texts)).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(server.peak()).toBe(3);
  });

  it('gives the turn back when a response is cancelled or the request fails', async () => {
    const server = slowServer();
    const transport = createTransport({
      fetch: server.fetchFn,
      origin: 'https://app.example',
      ownServerConcurrency: 1,
    });
    const one = transport.send(
      'http://localhost:11434/v1/a',
      {},
      { reach: 'loopback', selfHosted: true },
    );
    const two = transport.send(
      'http://localhost:11434/v1/b',
      {},
      { reach: 'loopback', selfHosted: true },
    );
    await tick();
    server.open[0]!.finish();
    await (await one).body!.cancel();
    await tick();
    expect(server.open.map((entry) => entry.url.slice(-1))).toEqual(['b']);

    // The one in flight is aborted by its caller: the next in line goes ahead.
    const controller = new AbortController();
    const three = transport.send(
      'http://localhost:11434/v1/c',
      { signal: controller.signal },
      { reach: 'loopback', selfHosted: true },
    );
    const four = transport.send(
      'http://localhost:11434/v1/d',
      {},
      { reach: 'loopback', selfHosted: true },
    );
    server.open[0]!.finish();
    await (await two).text();
    await tick();
    expect(server.open.map((entry) => entry.url.slice(-1))).toEqual(['c']);
    controller.abort();
    await expect(three).rejects.toMatchObject({ code: 'aborted' });
    await tick();
    expect(server.open.map((entry) => entry.url.slice(-1))).toEqual(['d']);
    server.open[0]!.finish();
    expect(await (await four).text()).toBe('ok');
  });

  it('a request cancelled while it waits never reaches the server', async () => {
    const server = slowServer();
    const transport = createTransport({
      fetch: server.fetchFn,
      origin: 'https://app.example',
      ownServerConcurrency: 1,
    });
    void transport.send('http://localhost:11434/v1/a', {}, { reach: 'loopback', selfHosted: true });
    const controller = new AbortController();
    const waiting = transport.send(
      'http://localhost:11434/v1/b',
      { signal: controller.signal },
      { reach: 'loopback', selfHosted: true },
    );
    await tick();
    controller.abort();
    await expect(waiting).rejects.toMatchObject({ code: 'aborted' });
    expect(server.open.map((entry) => entry.url.slice(-1))).toEqual(['a']);
  });

  it('covers the household server’s pass-through (same origin), and leaves cloud providers alone', async () => {
    const server = slowServer();
    const transport = createTransport({ fetch: server.fetchFn, origin: 'https://home.example' });
    for (let n = 1; n <= 5; n++)
      void transport.send(
        `https://home.example/api/model/v1/chat/completions?n=${n}`,
        {},
        { reach: 'public' },
      );
    await tick();
    expect(server.open).toHaveLength(3);
    for (let n = 1; n <= 6; n++)
      void transport.send(
        `https://openrouter.ai/api/v1/chat/completions?n=${n}`,
        {},
        { reach: 'public' },
      );
    await tick();
    expect(server.open).toHaveLength(3 + 6);
  });
});

describe('normalizeBaseUrl', () => {
  it.each([
    ['localhost:11434', 'http://localhost:11434/v1'],
    ['localhost:11434/v1/', 'http://localhost:11434/v1'],
    ['http://localhost:1234/v1/chat/completions', 'http://localhost:1234/v1'],
    ['my-mac.tail1234.ts.net', 'https://my-mac.tail1234.ts.net/v1'],
    ['https://my-mac.tail1234.ts.net/', 'https://my-mac.tail1234.ts.net/v1'],
    ['192.168.1.20:8000/v1', 'http://192.168.1.20:8000/v1'],
    ['api.deepseek.com', 'https://api.deepseek.com/v1'],
    ['https://api.deepseek.com', 'https://api.deepseek.com/v1'],
    [
      'https://generativelanguage.googleapis.com/v1beta/openai/',
      'https://generativelanguage.googleapis.com/v1beta/openai',
    ],
    ['https://openrouter.ai/api/v1/models', 'https://openrouter.ai/api/v1'],
    ['  https://api.anthropic.com/v1/messages ', 'https://api.anthropic.com/v1'],
    ['', ''],
  ])('%s → %s', (input, expected) => {
    expect(normalizeBaseUrl(input)).toBe(expected);
  });
});

describe('joinUrl', () => {
  it('joins relative paths', () => {
    expect(joinUrl('https://api.openai.com/v1', '/audio/speech')).toBe(
      'https://api.openai.com/v1/audio/speech',
    );
    expect(joinUrl('https://api.openai.com/v1/', 'models?limit=5')).toBe(
      'https://api.openai.com/v1/models?limit=5',
    );
  });

  it('refuses absolute and protocol-relative targets so a key cannot be sent elsewhere', () => {
    expect(() => joinUrl('https://api.openai.com/v1', 'https://evil.example/steal')).toThrow(
      TypeError,
    );
    expect(() => joinUrl('https://api.openai.com/v1', '//evil.example/steal')).toThrow(TypeError);
    expect(() => joinUrl('https://api.openai.com/v1', '\\\\evil.example')).toThrow(TypeError);
  });
});
