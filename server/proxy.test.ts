// @vitest-environment node
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MAX_UPSTREAM_BODY_MB } from './env';
import { upstreamUrl } from './proxy';
import { Client, HAS_DB, IP_HEADER, createHarness } from './test/helpers';
import type { Harness } from './test/helpers';

interface Seen {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: string;
}

/** A stand-in for Ollama / LM Studio: an OpenAI-style HTTP server we can watch and steer. */
class FakeUpstream {
  readonly seen: Seen[] = [];
  /** Connections the client side closed before the response was finished. */
  aborted = 0;
  private server!: Server;
  private waiting: Array<() => void> = [];
  origin = '';

  async start(): Promise<void> {
    this.server = createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.origin = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    this.release();
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  /** Let a held response continue. */
  release(): void {
    for (const go of this.waiting.splice(0)) go();
  }

  private hold(): Promise<void> {
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks).toString('utf8');
    const url = req.url ?? '';
    this.seen.push({ method: req.method ?? '', url, headers: req.headers, body });
    res.on('close', () => {
      if (!res.writableFinished) this.aborted += 1;
    });
    const path = url.split('?')[0];

    if (path === '/v1/models') {
      res.writeHead(200, {
        'content-type': 'application/json',
        'set-cookie': 'upstream=evil; Path=/',
        'x-request-id': 'req_123',
        'x-internal-secret': 'do-not-leak',
      });
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'gemma3:4b' }] }));
    } else if (path === '/v1/chat/completions' && body.includes('"stream":true')) {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('data: {"choices":[{"delta":{"content":"Ho"}}]}\n\n');
      await this.hold();
      res.write('data: {"choices":[{"delta":{"content":"la"}}]}\n\n');
      res.end('data: [DONE]\n\n');
    } else if (path === '/v1/chat/completions') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Hola' } }] }));
    } else if (path === '/v1/audio/speech') {
      res.writeHead(200, { 'content-type': 'audio/mpeg' });
      res.end(Buffer.from([0xff, 0xfb, 0x90, 0x00, 0x01, 0x02]));
    } else if (path === '/v1/redirect') {
      res.writeHead(302, { location: 'http://127.0.0.1:9/elsewhere' });
      res.end();
    } else if (path === '/v1/denied') {
      res.writeHead(401, { 'content-type': 'application/json', 'www-authenticate': 'Bearer' });
      res.end(JSON.stringify({ error: { message: 'Incorrect API key' } }));
    } else if (path === '/v1/bad') {
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'model "nope" not found' } }));
    } else if (path === '/v1/slow') {
      await this.hold(); // never answers on its own
      res.end();
    } else {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('reached something that must not be reachable');
    }
  }
}

describe('upstreamUrl', () => {
  const upstream = { origin: 'http://127.0.0.1:11434', basePath: '' };

  it('keeps the path and query under the fixed origin', () => {
    expect(upstreamUrl(upstream, '/v1/chat/completions', '')?.href).toBe(
      'http://127.0.0.1:11434/v1/chat/completions',
    );
    expect(upstreamUrl(upstream, '/v1/models/gemma3:4b', '?verbose=1')?.href).toBe(
      'http://127.0.0.1:11434/v1/models/gemma3:4b?verbose=1',
    );
    expect(
      upstreamUrl(
        { origin: 'https://speech.internal', basePath: '/openai' },
        '/v1/audio/speech',
        '',
      )?.href,
    ).toBe('https://speech.internal/openai/v1/audio/speech');
  });

  it('refuses everything that is not a plain /v1/… path', () => {
    for (const path of [
      '',
      '/',
      '/v1x',
      '/v2/models',
      '/api/tags',
      '/v1/../admin',
      '/v1/./models',
      '/v1/%2e%2e/admin',
      '/v1/chat%2fcompletions',
      '/v1//evil.example/x',
      '//evil.example/v1/models',
      '/v1/a b',
      '/v1/a\\b',
      '/v1/@evil.example',
      '/v1/models?x',
      '/v1/models#x',
      'http://evil.example/v1/models',
    ]) {
      expect(upstreamUrl(upstream, path, ''), JSON.stringify(path)).toBeNull();
    }
  });
});

describe.skipIf(!HAS_DB)('model and speech pass-through', () => {
  const model = new FakeUpstream();
  const speech = new FakeUpstream();
  let h: Harness;
  let learner: Client;

  beforeAll(async () => {
    await Promise.all([model.start(), speech.start()]);
    h = await createHarness({
      MODEL_UPSTREAM: model.origin,
      MODEL_UPSTREAM_KEY: 'sk-upstream-secret',
      SPEECH_UPSTREAM: `${speech.origin}/v1`,
    });
    learner = new Client(h.app);
    await learner.signUp();
  });
  afterAll(async () => {
    await h?.close();
    await Promise.all([model.stop(), speech.stop()]);
  });
  beforeEach(() => {
    model.seen.length = 0;
    speech.seen.length = 0;
    model.aborted = 0;
  });

  const chat = (extra: Record<string, unknown> = {}) => ({
    model: 'gemma3:4b',
    messages: [{ role: 'user', content: 'Di hola' }],
    ...extra,
  });

  it('is only for signed-in learners', async () => {
    const stranger = new Client(h.app);
    for (const res of [
      await stranger.get('/api/model/v1/models'),
      await stranger.post('/api/model/v1/chat/completions', chat()),
      await stranger.post('/api/speech/v1/audio/speech', { input: 'hola' }),
    ]) {
      expect(res.status).toBe(401);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe('unauthorized');
    }
    expect(model.seen).toEqual([]);
    expect(speech.seen).toEqual([]);
  });

  it('forwards the request to the same path, with the body intact', async () => {
    const res = await learner.post('/api/model/v1/chat/completions?trace=1', chat());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      choices: [{ message: { role: 'assistant', content: 'Hola' } }],
    });

    expect(model.seen).toHaveLength(1);
    const [seen] = model.seen;
    expect(seen!.method).toBe('POST');
    expect(seen!.url).toBe('/v1/chat/completions?trace=1');
    expect(JSON.parse(seen!.body)).toEqual(chat());
    expect(seen!.headers['content-type']).toBe('application/json');
    expect(seen!.headers['content-length']).toBe(String(Buffer.byteLength(JSON.stringify(chat()))));
  });

  it('keeps the session cookie, the browser’s Authorization and the client address to itself, and adds the server’s key', async () => {
    await learner.post('/api/model/v1/chat/completions', chat(), {
      authorization: 'Bearer key-typed-into-the-app',
      'x-forwarded-for': '203.0.113.5',
      'x-api-key': 'another-key',
      referer: 'http://app.test/learn',
    });
    const headers = model.seen[0]!.headers;
    expect(headers.authorization).toBe('Bearer sk-upstream-secret');
    expect(headers.cookie).toBeUndefined();
    expect(headers.origin).toBeUndefined();
    expect(headers.referer).toBeUndefined();
    expect(headers['x-api-key']).toBeUndefined();
    expect(headers['x-forwarded-for']).toBeUndefined();
    expect(headers[IP_HEADER]).toBeUndefined();
    expect(JSON.stringify(headers)).not.toContain('lt.session_token');

    // The speech server has no key configured: nothing is invented for it.
    await learner.post(
      '/api/speech/v1/audio/speech',
      { input: 'hola' },
      { authorization: 'Bearer nope' },
    );
    expect(speech.seen[0]!.headers.authorization).toBeUndefined();
  });

  it('never tells the browser the upstream’s address or key', async () => {
    const res = await learner.get('/api/model/v1/models');
    const text = await res.text();
    expect(JSON.parse(text).data[0].id).toBe('gemma3:4b');
    const all = text + JSON.stringify([...res.headers]);
    expect(all).not.toContain('sk-upstream-secret');
    expect(all).not.toContain(model.origin);
  });

  it('filters what comes back: no cookies or stray headers from the upstream', async () => {
    const res = await learner.get('/api/model/v1/models');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(res.headers.get('x-request-id')).toBe('req_123');
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(res.headers.get('x-internal-secret')).toBeNull();
    // Still an API response of this server.
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(learner.cookies.has('upstream')).toBe(false);
  });

  it('streams: the first tokens arrive while the model is still generating', async () => {
    const res = await learner.post('/api/model/v1/chat/completions', chat({ stream: true }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/event-stream');
    expect(res.headers.get('x-accel-buffering')).toBe('no');

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    const first = decoder.decode((await reader.read()).value);
    expect(first).toContain('"content":"Ho"');
    expect(first).not.toContain('[DONE]');

    // Only now does the model produce the rest.
    model.release();
    let rest = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      rest += decoder.decode(value);
    }
    expect(rest).toContain('"content":"la"');
    expect(rest).toContain('[DONE]');
  });

  it('stops the model when the learner goes away mid-answer', async () => {
    const leaving = new Client(h.app);
    for (const [k, v] of learner.cookies) leaving.cookies.set(k, v);
    const abort = new AbortController();
    leaving.signal = abort.signal;

    const res = await leaving.post('/api/model/v1/chat/completions', chat({ stream: true }));
    const reader = res.body!.getReader();
    await reader.read();
    abort.abort();
    await reader.cancel().catch(() => {});

    await expect.poll(() => model.aborted, { timeout: 3_000 }).toBe(1);
  });

  it('passes the upstream’s own errors through', async () => {
    const res = await learner.post('/api/model/v1/bad', chat({ model: 'nope' }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { message: 'model "nope" not found' } });
  });

  it('forwards only /v1/… paths', async () => {
    for (const path of [
      '/api/model/api/tags',
      '/api/model/v2/models',
      '/api/model/v1/../api/tags',
      '/api/model/v1/%2e%2e/api/tags',
      '/api/model/v1/models%2f..%2f..%2fapi%2ftags',
      '/api/model//127.0.0.1:9/v1/models',
      '/api/model',
      '/api/model/',
    ]) {
      const res = await learner.get(path);
      expect(res.status, path).toBe(404);
    }
    expect(model.seen.filter((s) => !s.url.startsWith('/v1/'))).toEqual([]);
    expect(model.seen).toEqual([]);
  });

  it('accepts only GET and POST', async () => {
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      expect((await learner.request(method, '/api/model/v1/models', {})).status, method).toBe(404);
    }
    expect(model.seen).toEqual([]);
  });

  it('does not follow a redirect to another host', async () => {
    const res = await learner.get('/api/model/v1/redirect');
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      'upstream_redirect',
    );
    expect(res.headers.get('location')).toBeNull();
  });

  it('reports a rejected upstream key as this server’s problem, not as a lost session', async () => {
    const res = await learner.get('/api/model/v1/denied');
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      'upstream_rejected',
    );
    expect(res.headers.get('www-authenticate')).toBeNull();
  });

  it('demands an allowed Origin on POST like every other route', async () => {
    const elsewhere = new Client(h.app, 'https://evil.example');
    for (const [k, v] of learner.cookies) elsewhere.cookies.set(k, v);
    expect((await elsewhere.post('/api/model/v1/chat/completions', chat())).status).toBe(403);
    expect(model.seen).toEqual([]);
  });

  it('refuses an oversized request, and the cap can be lowered', async () => {
    const tooBig = 'x'.repeat(MAX_UPSTREAM_BODY_MB * 1024 * 1024 + 1);
    const res = await learner.request('POST', '/api/model/v1/chat/completions', tooBig);
    expect(res.status).toBe(413);
    expect(model.seen).toEqual([]);

    const small = await createHarness({ MODEL_UPSTREAM: model.origin, UPSTREAM_MAX_BODY_MB: '1' });
    try {
      const c = new Client(small.app);
      await c.signUp();
      const fits = await c.request(
        'POST',
        '/api/model/v1/chat/completions',
        JSON.stringify(chat({ pad: 'x'.repeat(900_000) })),
      );
      expect(fits.status).toBe(200);
      const over = await c.request(
        'POST',
        '/api/model/v1/chat/completions',
        'x'.repeat(1024 * 1024 + 1),
      );
      expect(over.status).toBe(413);
    } finally {
      await small.close();
    }
  });

  it('lets one account run only a few requests at once, and frees the slot when one ends', async () => {
    const capped = await createHarness({
      MODEL_UPSTREAM: model.origin,
      UPSTREAM_MAX_CONCURRENT: '2',
    });
    try {
      const greedy = new Client(capped.app);
      await greedy.signUp();
      const other = new Client(capped.app);
      await other.signUp();

      // Two answers still streaming…
      const first = await greedy.post('/api/model/v1/chat/completions', chat({ stream: true }));
      const second = await greedy.post('/api/model/v1/chat/completions', chat({ stream: true }));
      expect([first.status, second.status]).toEqual([200, 200]);

      // …so a third from the same account is refused, without reaching the model.
      const seenBefore = model.seen.length;
      const third = await greedy.post('/api/model/v1/chat/completions', chat());
      expect(third.status).toBe(429);
      expect(((await third.json()) as { error: { code: string } }).error.code).toBe(
        'too_many_requests',
      );
      expect(model.seen.length).toBe(seenBefore);
      // Another member of the household is not affected.
      expect((await other.post('/api/model/v1/chat/completions', chat())).status).toBe(200);

      // When the answers finish, the account can ask again.
      model.release();
      await Promise.all([first.text(), second.text()]);
      expect((await greedy.post('/api/model/v1/chat/completions', chat())).status).toBe(200);

      // Errors give the slot back too.
      for (let i = 0; i < 4; i++)
        expect((await greedy.get('/api/model/v1/denied')).status).toBe(502);
      for (let i = 0; i < 4; i++)
        expect((await greedy.get('/api/model/v1/redirect')).status).toBe(502);
      expect((await greedy.get('/api/model/v1/models')).status).toBe(200);
    } finally {
      model.release();
      await capped.close();
    }
  });

  it('cuts off an answer that goes quiet, stops the model and frees the slot', async () => {
    const strict = await createHarness({
      MODEL_UPSTREAM: model.origin,
      UPSTREAM_IDLE_SECONDS: '1',
      UPSTREAM_MAX_CONCURRENT: '1',
    });
    try {
      const c = new Client(strict.app);
      await c.signUp();
      const res = await c.post('/api/model/v1/chat/completions', chat({ stream: true }));
      const reader = res.body!.getReader();
      expect(new TextDecoder().decode((await reader.read()).value)).toContain('"content":"Ho"');

      // The model now says nothing more. The stream must not hang for ever.
      const started = Date.now();
      await expect(reader.read()).rejects.toThrow(/quiet/);
      expect(Date.now() - started).toBeGreaterThan(700);
      expect(Date.now() - started).toBeLessThan(4_000);
      await expect.poll(() => model.aborted, { timeout: 3_000 }).toBeGreaterThanOrEqual(1);

      // The single slot is free again.
      expect((await c.get('/api/model/v1/models')).status).toBe(200);
    } finally {
      model.release();
      await strict.close();
    }
  });

  it('reaches the speech server separately and hands binary audio back untouched', async () => {
    const res = await learner.post('/api/speech/v1/audio/speech', {
      model: 'tts-1',
      input: 'hola',
      voice: 'alloy',
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('audio/mpeg');
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([
      0xff, 0xfb, 0x90, 0x00, 0x01, 0x02,
    ]);
    expect(speech.seen.map((s) => s.url)).toEqual(['/v1/audio/speech']);
    expect(model.seen).toEqual([]);
  });

  it('gives up on an upstream that does not answer, and says so', async () => {
    const impatient = await createHarness({
      MODEL_UPSTREAM: model.origin,
      UPSTREAM_TIMEOUT_SECONDS: '1',
    });
    try {
      const c = new Client(impatient.app);
      await c.signUp();
      const started = Date.now();
      const res = await c.get('/api/model/v1/slow');
      expect(res.status).toBe(504);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
        'upstream_timeout',
      );
      expect(Date.now() - started).toBeLessThan(5_000);
    } finally {
      model.release();
      await impatient.close();
    }
  });

  it('reports an upstream that is not running', async () => {
    const dead = await createHarness({ MODEL_UPSTREAM: 'http://127.0.0.1:9' });
    try {
      const c = new Client(dead.app);
      await c.signUp();
      const res = await c.get('/api/model/v1/models');
      expect(res.status).toBe(502);
      const error = ((await res.json()) as { error: { code: string; message: string } }).error;
      expect(error.code).toBe('upstream_unreachable');
      expect(error.message).not.toContain('127.0.0.1');
    } finally {
      await dead.close();
    }
  });

  it('answers 404 when no upstream is configured', async () => {
    const plain = await createHarness();
    try {
      const c = new Client(plain.app);
      await c.signUp();
      for (const path of ['/api/model/v1/models', '/api/speech/v1/audio/speech']) {
        const res = await c.get(path);
        expect(res.status).toBe(404);
        expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
          'not_configured',
        );
      }
    } finally {
      await plain.close();
    }
  });
});
