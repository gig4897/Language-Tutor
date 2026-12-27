/**
 * Fake fetch and canned provider responses for the unit tests in this directory. No network.
 */
export interface RecordedRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  /** Parsed JSON body, when there is one. */
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  init: RequestInit;
}

export type FakeHandler = (request: RecordedRequest, index: number) => Response | Promise<Response>;

export function fakeFetch(handler: FakeHandler): { fetch: typeof fetch; calls: RecordedRequest[] } {
  const calls: RecordedRequest[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((value, name) => {
      headers[name.toLowerCase()] = value;
    });
    let body: unknown;
    if (typeof init.body === 'string') {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    }
    const request: RecordedRequest = {
      url: String(input),
      method: init.method ?? 'GET',
      headers,
      body,
      init,
    };
    calls.push(request);
    if (init.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    return handler(request, calls.length - 1);
  }) as typeof fetch;
  return { fetch: fetchImpl, calls };
}

export function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

/** A streaming response whose body arrives in exactly the given pieces. */
export function streamResponse(
  pieces: (string | Uint8Array)[],
  contentType = 'text/event-stream',
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const piece of pieces)
        controller.enqueue(typeof piece === 'string' ? encoder.encode(piece) : piece);
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': contentType } });
}

export function openAiReply(content: string, finish: string = 'stop'): Response {
  return jsonResponse({
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: finish }],
  });
}

export function openAiError(
  status: number,
  message: string,
  extra: Record<string, unknown> = {},
): Response {
  return jsonResponse({ error: { message, type: 'invalid_request_error', ...extra } }, status);
}

export function openAiStream(deltas: string[], finish: string = 'stop'): Response {
  const events = deltas.map(
    (d) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: d } }] })}\n\n`,
  );
  events.push(
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: finish }] })}\n\n`,
    'data: [DONE]\n\n',
  );
  return streamResponse(events);
}

export function anthropicReply(text: string, stop: string = 'end_turn'): Response {
  return jsonResponse({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-sonnet-5-6',
    content: text ? [{ type: 'text', text }] : [],
    stop_reason: stop,
  });
}

export function anthropicError(status: number, type: string, message: string): Response {
  return jsonResponse({ type: 'error', error: { type, message } }, status);
}

export function anthropicStream(deltas: string[], stop: string = 'end_turn'): Response {
  const event = (name: string, data: unknown) =>
    `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
  const events = [
    event('message_start', {
      type: 'message_start',
      message: { id: 'msg_1', type: 'message', role: 'assistant', content: [] },
    }),
    event('content_block_start', {
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'thinking', thinking: '' },
    }),
    event('content_block_delta', {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'thinking_delta', thinking: '' },
    }),
    event('content_block_stop', { type: 'content_block_stop', index: 0 }),
    event('content_block_start', {
      type: 'content_block_start',
      index: 1,
      content_block: { type: 'text', text: '' },
    }),
    event('ping', { type: 'ping' }),
    ...deltas.map((text) =>
      event('content_block_delta', {
        type: 'content_block_delta',
        index: 1,
        delta: { type: 'text_delta', text },
      }),
    ),
    event('content_block_stop', { type: 'content_block_stop', index: 1 }),
    event('message_delta', {
      type: 'message_delta',
      delta: { stop_reason: stop },
      usage: { output_tokens: 5 },
    }),
    event('message_stop', { type: 'message_stop' }),
  ];
  return streamResponse(events);
}

export async function collect(stream: AsyncIterable<string>): Promise<string[]> {
  const out: string[] = [];
  for await (const piece of stream) out.push(piece);
  return out;
}

/** A 1×1 PNG as a data URL, for image-part tests. */
export const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
