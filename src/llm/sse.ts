/**
 * Server-Sent Events parsing for streamed completions (both wire protocols use SSE).
 * Handles events split across network chunks, all three line endings, comment lines
 * (": keep-alive", ": OPENROUTER PROCESSING"), multi-line data, and multi-byte characters
 * split between chunks.
 */
export interface SseEvent {
  event?: string;
  data: string;
}

export interface SseParser {
  /** Feed decoded text; returns the events completed by it. */
  push(chunk: string): SseEvent[];
  /** End of stream: emit an event left without its terminating blank line. */
  flush(): SseEvent[];
}

export function createSseParser(): SseParser {
  let buffer = '';
  let eventName: string | undefined;
  let dataLines: string[] = [];

  function dispatch(out: SseEvent[]) {
    if (dataLines.length > 0) out.push({ event: eventName, data: dataLines.join('\n') });
    eventName = undefined;
    dataLines = [];
  }

  function line(text: string, out: SseEvent[]) {
    if (text === '') return dispatch(out);
    if (text.startsWith(':')) return;
    const colon = text.indexOf(':');
    const field = colon === -1 ? text : text.slice(0, colon);
    let value = colon === -1 ? '' : text.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') dataLines.push(value);
    else if (field === 'event') eventName = value;
  }

  return {
    push(chunk) {
      const out: SseEvent[] = [];
      buffer += chunk;
      let start = 0;
      for (;;) {
        let end = -1;
        let next = -1;
        for (let i = start; i < buffer.length; i++) {
          const ch = buffer.charCodeAt(i);
          if (ch === 10) {
            end = i;
            next = i + 1;
            break;
          }
          if (ch === 13) {
            // A lone \r at the very end may be the first half of \r\n: wait for more.
            if (i + 1 >= buffer.length) break;
            end = i;
            next = buffer.charCodeAt(i + 1) === 10 ? i + 2 : i + 1;
            break;
          }
        }
        if (end === -1) break;
        line(buffer.slice(start, end), out);
        start = next;
      }
      buffer = buffer.slice(start);
      return out;
    },
    flush() {
      const out: SseEvent[] = [];
      const rest = buffer.replace(/\r$/, '');
      buffer = '';
      if (rest) line(rest, out);
      dispatch(out);
      return out;
    },
  };
}

/** Read a response body as SSE events. Cancels the underlying stream when the consumer stops. */
export async function* readSse(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<SseEvent, void, void> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  const parser = createSseParser();
  let finished = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        for (const event of parser.push(decoder.decode(value, { stream: true }))) yield event;
      }
    }
    const tail = decoder.decode();
    if (tail) for (const event of parser.push(tail)) yield event;
    for (const event of parser.flush()) yield event;
    finished = true;
  } finally {
    if (!finished) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
