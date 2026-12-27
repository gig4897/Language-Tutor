import { describe, expect, it } from 'vitest';
import { ModelError } from '@/contracts/model';
import {
  HINTS,
  NETWORK_HINTS,
  httpError,
  networkError,
  parseErrorBody,
  streamError,
  toModelError,
} from './errors';

const body = (value: unknown) => JSON.stringify(value);

describe('parseErrorBody', () => {
  it('reads the shapes real providers send', () => {
    expect(
      parseErrorBody(
        body({
          error: {
            message: 'Invalid API Key',
            type: 'invalid_request_error',
            code: 'invalid_api_key',
          },
        }),
      ),
    ).toMatchObject({
      message: 'Invalid API Key',
      code: 'invalid_api_key',
    });
    expect(
      parseErrorBody(
        body({
          type: 'error',
          error: { type: 'authentication_error', message: 'invalid x-api-key' },
        }),
      ),
    ).toMatchObject({
      message: 'invalid x-api-key',
      type: 'authentication_error',
    });
    expect(
      parseErrorBody(
        body([
          {
            error: {
              code: 400,
              message: 'Please pass a valid API key',
              status: 'INVALID_ARGUMENT',
            },
          },
        ]),
      ),
    ).toMatchObject({
      message: 'Please pass a valid API key',
      code: '400',
      type: 'INVALID_ARGUMENT',
    });
    expect(parseErrorBody(body({ detail: 'Invalid API Key' })).message).toBe('Invalid API Key');
    expect(
      parseErrorBody(body({ code: 'invalid-argument', error: 'Incorrect API key provided.' })),
    ).toMatchObject({
      message: 'Incorrect API key provided.',
      code: 'invalid-argument',
    });
    expect(
      parseErrorBody(
        body({
          message: {
            detail: [{ type: 'extra_forbidden', loc: ['body', 'max_completion_tokens'] }],
          },
        }),
      ).message,
    ).toContain('max_completion_tokens');
    expect(parseErrorBody('<html><body><h1>502 Bad Gateway</h1></body></html>').message).toBe(
      '502 Bad Gateway',
    );
    expect(parseErrorBody('').message).toBe('');
  });
});

describe('httpError', () => {
  const cases: [string, number, unknown, string][] = [
    [
      'OpenAI-style bad key',
      401,
      { error: { message: 'Incorrect API key provided: sk-abc***', code: 'invalid_api_key' } },
      'auth',
    ],
    [
      'Anthropic bad key',
      401,
      { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } },
      'auth',
    ],
    [
      'Gemini bad key arrives as 400',
      400,
      [
        {
          error: {
            code: 400,
            message: 'API key not valid. Please pass a valid API key.',
            status: 'INVALID_ARGUMENT',
          },
        },
      ],
      'auth',
    ],
    [
      'xAI bad key arrives as 400',
      400,
      {
        code: 'invalid-argument',
        error: 'Incorrect API key provided. You can obtain an API key from https://console.x.ai.',
      },
      'auth',
    ],
    ['Mistral bad key', 401, { detail: 'Invalid API Key' }, 'auth'],
    [
      'forbidden',
      403,
      { error: { type: 'permission_error', message: 'Not allowed for this workspace' } },
      'auth',
    ],
    [
      'rate limit',
      429,
      { error: { message: 'Rate limit reached for requests', type: 'rate_limit_error' } },
      'quota',
    ],
    [
      'OpenAI out of quota',
      429,
      { error: { message: 'You exceeded your current quota', code: 'insufficient_quota' } },
      'quota',
    ],
    ['payment required', 402, { error: { message: 'Insufficient Balance' } }, 'quota'],
    [
      'OpenRouter credits',
      402,
      { error: { message: 'This request requires more credits', code: 402 } },
      'quota',
    ],
    [
      'OpenAI unknown model',
      404,
      { error: { message: 'The model `gpt-9` does not exist', code: 'model_not_found' } },
      'model-not-found',
    ],
    [
      'Ollama unknown model',
      404,
      { error: { message: "model 'llama9' not found" } },
      'model-not-found',
    ],
    [
      'Anthropic unknown model',
      404,
      { type: 'error', error: { type: 'not_found_error', message: 'model: claude-x' } },
      'model-not-found',
    ],
    [
      'DeepSeek unknown model as 400',
      400,
      { error: { message: 'Model Not Exist' } },
      'model-not-found',
    ],
    [
      'context overflow',
      400,
      {
        error: {
          message: "This model's maximum context length is 8192 tokens.",
          code: 'context_length_exceeded',
        },
      },
      'context-length',
    ],
    [
      'Anthropic prompt too long',
      400,
      {
        type: 'error',
        error: {
          type: 'invalid_request_error',
          message: 'prompt is too long: 1200000 tokens > 1000000 maximum',
        },
      },
      'context-length',
    ],
    [
      'request too large',
      413,
      { error: { type: 'request_too_large', message: 'Request exceeds the maximum size' } },
      'context-length',
    ],
    [
      'no vision',
      400,
      { error: { message: 'This model does not support image input' } },
      'unsupported',
    ],
    [
      'image_url rejected',
      422,
      { error: { message: 'image_url content is not supported by this model' } },
      'unsupported',
    ],
    ['gateway timeout', 504, '', 'network'],
    [
      'server trouble',
      500,
      { error: { type: 'api_error', message: 'Internal server error' } },
      'unknown',
    ],
    [
      'overloaded',
      529,
      { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } },
      'unavailable',
    ],
    [
      'plain bad request',
      400,
      { error: { message: 'response_format.json_schema is not supported' } },
      'unknown',
    ],
  ];

  it.each(cases)('%s → %s', (_name, status, payload, code) => {
    const err = httpError(status, typeof payload === 'string' ? payload : body(payload));
    expect(err).toBeInstanceOf(ModelError);
    expect(err.code).toBe(code);
    expect(err.status).toBe(status);
    expect(err.hint).toBeTruthy();
    expect(err.hint!.split(/[.!?] /).length).toBe(1); // one sentence
  });

  it('reports a provider that is down or overloaded as unavailable, and other 5xx as unknown', () => {
    expect(httpError(502, '<html><h1>502 Bad Gateway</h1></html>').code).toBe('unavailable');
    expect(httpError(503, body({ error: { message: 'server busy, please try again' } })).code).toBe(
      'unavailable',
    );
    expect(
      httpError(
        529,
        body({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }),
      ).code,
    ).toBe('unavailable');
    expect(
      httpError(500, body({ error: { message: 'The engine is currently overloaded' } })).code,
    ).toBe('unavailable');
    expect(
      httpError(500, body({ error: { type: 'api_error', message: 'Internal server error' } })).code,
    ).toBe('unknown');
    expect(httpError(503, '').hint).toBe(HINTS.unavailable);
    expect(HINTS.refused).toMatch(/declined/);
  });

  it('never repeats a provider message about keys (it can echo part of the key)', () => {
    const err = httpError(
      401,
      body({ error: { message: 'Incorrect API key provided: sk-proj-abc123' } }),
    );
    expect(err.message).not.toContain('sk-proj');
  });

  it('gives self-hosted servers a 404 hint about the address', () => {
    expect(httpError(404, '404 page not found', { selfHosted: true }).hint).toBe(
      NETWORK_HINTS.notFoundSelfHosted,
    );
  });

  it('has a one-sentence hint for every code', () => {
    for (const hint of Object.values(HINTS)) expect(hint.length).toBeGreaterThan(5);
  });

  it('maps Anthropic in-stream errors by type', () => {
    expect(streamError('overloaded_error', 'Overloaded')).toMatchObject({
      code: 'unavailable',
      status: 529,
    });
    expect(streamError('rate_limit_error', 'Too many requests').code).toBe('quota');
    expect(streamError('authentication_error', 'invalid x-api-key').code).toBe('auth');
  });
});

describe('networkError', () => {
  const opaque = new TypeError('Failed to fetch');

  it('reports an abort as aborted', () => {
    const controller = new AbortController();
    controller.abort();
    expect(networkError(opaque, {}, controller.signal).code).toBe('aborted');
    expect(networkError(new DOMException('Aborted', 'AbortError')).code).toBe('aborted');
  });

  it('reports a timeout as a network problem', () => {
    const err = networkError(new DOMException('Timed out', 'TimeoutError'));
    expect(err.code).toBe('network');
    expect(err.hint).toBe(NETWORK_HINTS.timeout);
  });

  it('says so when the device is offline', () => {
    expect(networkError(opaque, { reach: 'public' }, null, { offline: true }).hint).toBe(
      NETWORK_HINTS.offline,
    );
  });

  it('reports a blocked local-network permission as permission', () => {
    const err = networkError(
      opaque,
      { reach: 'loopback', url: 'http://localhost:11434/v1' },
      null,
      { permission: 'denied' },
    );
    expect(err.code).toBe('permission');
    expect(err.hint).toBe(HINTS.permission);
  });

  it('hints at allowed origins, https and the permission prompt for a self-hosted address', () => {
    const tailnet = networkError(opaque, {
      reach: 'private',
      selfHosted: true,
      url: 'https://box.tail1.ts.net/v1',
      pageProtocol: 'https:',
    });
    expect(tailnet.code).toBe('network');
    expect(tailnet.hint).toMatch(/allowed origins/);
    expect(tailnet.hint).toMatch(/https:\/\//);
    const loopback = networkError(opaque, {
      reach: 'loopback',
      selfHosted: true,
      url: 'http://localhost:11434/v1',
      pageProtocol: 'https:',
    });
    expect(loopback.hint).toMatch(/allowed origins/);
    expect(loopback.hint).toMatch(/permission prompt/);
  });

  it('explains mixed content for an http:// address that is not on this computer', () => {
    const err = networkError(opaque, {
      reach: 'private',
      selfHosted: true,
      url: 'http://192.168.1.20:11434/v1',
      pageProtocol: 'https:',
    });
    expect(err.hint).toBe(NETWORK_HINTS.mixedContent);
  });

  it('warns that a bad OpenAI key looks like a network failure', () => {
    const err = networkError(opaque, { reach: 'public', preset: 'openai' });
    expect(err.code).toBe('network');
    expect(err.hint).toMatch(/key/);
  });

  it('keeps an existing ModelError and wraps unknown values', () => {
    const original = new ModelError('quota', 'x');
    expect(toModelError(original)).toBe(original);
    expect(toModelError(new Error('boom')).code).toBe('unknown');
    expect(toModelError(opaque).code).toBe('network');
  });
});
