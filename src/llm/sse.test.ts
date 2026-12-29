import { describe, expect, it } from 'vitest';
import { createSseParser, readSse } from './sse';
import { streamResponse } from './test-helpers';

async function events(pieces: (string | Uint8Array)[]) {
  const out = [];
  for await (const event of readSse(streamResponse(pieces).body!)) out.push(event);
  return out;
}

describe('SSE parser', () => {
  it('parses data-only events and named events', () => {
    const parser = createSseParser();
    expect(
      parser.push('data: one\n\nevent: message_stop\ndata: {"type":"message_stop"}\n\n'),
    ).toEqual([
      { event: undefined, data: 'one' },
      { event: 'message_stop', data: '{"type":"message_stop"}' },
    ]);
  });

  it('joins an event that arrives split across chunks, even mid-field and mid-line-ending', () => {
    const parser = createSseParser();
    const out = [
      ...parser.push('da'),
      ...parser.push('ta: {"a":'),
      ...parser.push('1}\r'),
      ...parser.push('\n\r\n'),
      ...parser.push('data: two\r\n\r\n'),
    ];
    expect(out.map((e) => e.data)).toEqual(['{"a":1}', 'two']);
  });

  it('handles \\r\\n, lone \\r and \\n line endings', () => {
    const parser = createSseParser();
    expect(parser.push('data: a\r\n\r\ndata: b\r\rdata: c\n\n').map((e) => e.data)).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('ignores comments and unknown fields, and joins multi-line data', () => {
    const parser = createSseParser();
    const out = parser.push(
      ': OPENROUTER PROCESSING\n\nid: 7\nretry: 100\ndata: line one\ndata: line two\n\n',
    );
    expect(out).toEqual([{ event: undefined, data: 'line one\nline two' }]);
  });

  it('keeps a value that has no space after the colon and one that contains colons', () => {
    const parser = createSseParser();
    expect(parser.push('data:{"url":"http://x"}\n\n')[0]?.data).toBe('{"url":"http://x"}');
  });

  it('emits a final event that was not terminated by a blank line', () => {
    const parser = createSseParser();
    expect(parser.push('data: [DONE]')).toEqual([]);
    expect(parser.flush()).toEqual([{ event: undefined, data: '[DONE]' }]);
  });
});

describe('readSse', () => {
  it('reads events from a byte stream delivered in arbitrary pieces', async () => {
    const text = 'event: a\ndata: {"n":1}\n\nevent: b\ndata: {"n":2}\n\n';
    const pieces = text.match(/[\s\S]{1,5}/g)!;
    expect(await events(pieces)).toEqual([
      { event: 'a', data: '{"n":1}' },
      { event: 'b', data: '{"n":2}' },
    ]);
  });

  it('decodes a multi-byte character split between two chunks', async () => {
    const bytes = new TextEncoder().encode('data: {"t":"你好 नमस्ते"}\n\n');
    const cut = 13; // inside the first Chinese character
    const out = await events([bytes.slice(0, cut), bytes.slice(cut)]);
    expect(JSON.parse(out[0]!.data).t).toBe('你好 नमस्ते');
  });

  it('stops reading when the consumer breaks out', async () => {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new TextEncoder().encode('data: x\n\n'));
      },
      cancel() {
        cancelled = true;
      },
    });
    for await (const event of readSse(stream)) {
      expect(event.data).toBe('x');
      break;
    }
    expect(cancelled).toBe(true);
  });
});
