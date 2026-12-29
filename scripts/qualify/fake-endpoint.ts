/**
 * A fake OpenAI-compatible endpoint, as a `fetch`: it answers the model harness's requests from a
 * scripted model, so the whole runner can be exercised — connection test, structured calls,
 * streaming, the key in the header — without a network. Used by the runner's tests and by the
 * cost estimate (it counts what was sent and what came back).
 */
import { z } from 'zod';
import type { ChatMessage, TutorModel } from '../../src/contracts/model';

export interface FakeEndpointOptions {
  /** The model id the endpoint serves. */
  model: string;
  /** Answers every request that is not part of the connection test. */
  brain: TutorModel;
  /** When set, a request without `Authorization: Bearer <key>` is refused with 401. */
  key?: string;
  /** Characters per token used for the usage the endpoint reports (default 4). */
  charsPerToken?: number;
  /** Refuse every chat request after this many, as if the key had been revoked (to interrupt a run). */
  revokeAfter?: number;
}

export interface FakeEndpoint {
  fetch: typeof fetch;
  /** One entry per chat request: the schema asked for (if any), and the sizes in characters. */
  requests: Array<{ schema?: string; stream: boolean; promptChars: number; completionChars: number }>;
  /** Requests refused for a missing or wrong key. */
  refused: number;
}

type WirePart = { type: string; text?: string; image_url?: { url?: string } };
type WireMessage = { role: 'system' | 'user' | 'assistant'; content: string | WirePart[] };

function fromWire(messages: WireMessage[]): ChatMessage[] {
  return messages.map((m) => ({
    role: m.role,
    content: typeof m.content === 'string' ? m.content : m.content.map((p) => (p.type === 'text' ? { type: 'text' as const, text: p.text ?? '' } : { type: 'image' as const, dataUrl: p.image_url?.url ?? '' })),
  }));
}

const textOf = (messages: WireMessage[]): string => messages.map((m) => (typeof m.content === 'string' ? m.content : m.content.map((p) => p.text ?? '').join(' '))).join('\n');
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export function createFakeEndpoint(options: FakeEndpointOptions): FakeEndpoint {
  const per = options.charsPerToken ?? 4;
  const state: FakeEndpoint = { fetch: undefined as unknown as typeof fetch, requests: [], refused: 0 };

  state.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    const method = (init.method ?? 'GET').toUpperCase();
    if (init.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (method === 'GET' && /\/models(?:\?.*)?$/.test(url)) return json({ object: 'list', data: [{ id: options.model, object: 'model', context_length: 32768 }] });
    if (!(method === 'POST' && /\/chat\/completions$/.test(url))) return json({ error: { message: 'not found' } }, 404);

    const revoked = options.revokeAfter !== undefined && state.requests.length >= options.revokeAfter;
    if (revoked || (options.key !== undefined && new Headers(init.headers).get('authorization') !== `Bearer ${options.key}`)) {
      state.refused++;
      return json({ error: { message: 'Incorrect API key provided.', type: 'invalid_request_error', code: 'invalid_api_key' } }, 401);
    }
    const body = JSON.parse(String(init.body)) as { messages: WireMessage[]; stream?: boolean; response_format?: { type?: string; json_schema?: { name?: string } } };
    const prompt = textOf(body.messages);
    const messages = fromWire(body.messages);
    const schema = body.response_format?.type === 'json_schema' ? body.response_format.json_schema?.name : undefined;
    const hasImage = body.messages.some((m) => typeof m.content !== 'string' && m.content.some((p) => p.type !== 'text'));

    let content: string;
    // The connection test's own three questions.
    if (prompt.includes('Reply with the single word: ready')) content = 'ready';
    else if (prompt.includes('Give the word "ready" and the number 7.')) content = '{"word":"ready","number":7}';
    else if (hasImage) content = 'I cannot see images.';
    else if (schema || body.response_format?.type === 'json_object') content = JSON.stringify(await options.brain.generateObject({ messages, schema: z.any(), schemaName: schema ?? 'object' }));
    else if (body.stream) {
      let text = '';
      for await (const piece of options.brain.streamText({ messages })) text += piece;
      content = text;
    } else content = await options.brain.generateText({ messages });

    state.requests.push({ ...(schema ? { schema } : {}), stream: !!body.stream, promptChars: prompt.length, completionChars: content.length });
    const usage = { prompt_tokens: Math.ceil(prompt.length / per), completion_tokens: Math.ceil(content.length / per), total_tokens: Math.ceil((prompt.length + content.length) / per) };
    if (!body.stream) return json({ id: 'fake', object: 'chat.completion', model: options.model, choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }], usage });

    // Streamed: a few chunks, then the usage, then [DONE] — as OpenAI-compatible servers send it.
    const encoder = new TextEncoder();
    const pieces = content.match(/[\s\S]{1,24}/g) ?? [''];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const piece of pieces) controller.enqueue(encoder.encode(`data: ${JSON.stringify({ id: 'fake', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: piece }, finish_reason: null }] })}\n\n`));
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ id: 'fake', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage })}\n\n`));
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    });
    return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  }) as typeof fetch;
  return state;
}
