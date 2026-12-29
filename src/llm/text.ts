/**
 * Small text helpers shared by the adapters: message flattening, data-URL parsing, and removal of
 * the <think>…</think> preamble that local reasoning models put in front of their answer.
 */
import { ModelError } from '@/contracts/model';
import type { ChatMessage, ContentPart } from '@/contracts/model';
import { HINTS } from './errors';

export function partsOf(content: string | ContentPart[]): ContentPart[] {
  return typeof content === 'string' ? [{ type: 'text', text: content }] : content;
}

export function textOf(content: string | ContentPart[]): string {
  if (typeof content === 'string') return content;
  return content
    .filter((p): p is Extract<ContentPart, { type: 'text' }> => p.type === 'text')
    .map((p) => p.text)
    .join('\n');
}

export function hasImages(messages: ChatMessage[]): boolean {
  return messages.some(
    (m) => typeof m.content !== 'string' && m.content.some((p) => p.type === 'image'),
  );
}

export interface ParsedDataUrl {
  mediaType: string;
  base64: string;
}

/** Split a base64 data: URL. Throws ModelError('unsupported') for anything else. */
export function parseDataUrl(dataUrl: string): ParsedDataUrl {
  const m = /^data:([a-z0-9.+/-]+)(?:;[a-z0-9=._-]+)*;base64,(.*)$/is.exec(dataUrl.trim());
  if (!m?.[1] || m[2] === undefined) {
    throw new ModelError(
      'unsupported',
      'Images must be base64 data: URLs (image/jpeg or image/png).',
      HINTS.unsupported,
    );
  }
  return { mediaType: m[1].toLowerCase(), base64: m[2].replace(/\s+/g, '') };
}

/** Append text to the last user message, or add a user message if the last turn is not the user's. */
export function appendUserText(messages: ChatMessage[], text: string): ChatMessage[] {
  const last = messages[messages.length - 1];
  if (last && last.role === 'user') {
    const merged: ChatMessage =
      typeof last.content === 'string'
        ? { role: 'user', content: last.content ? `${last.content}\n\n${text}` : text }
        : { role: 'user', content: [...last.content, { type: 'text', text }] };
    return [...messages.slice(0, -1), merged];
  }
  return [...messages, { role: 'user', content: text }];
}

const OPEN_TAGS = ['<think>', '<thinking>'];
const CLOSE_TAGS = ['</think>', '</thinking>'];

/** Remove a leading reasoning block (and a stray closing tag left by templates that open it in the prompt). */
export function stripThink(text: string): string {
  const lead = /^\s*<(think|thinking)>/i.exec(text);
  if (lead) {
    const close = new RegExp(`</${lead[1]}>`, 'i').exec(text);
    return close ? text.slice(close.index + close[0].length).replace(/^\s+/, '') : '';
  }
  const stray = /<\/(think|thinking)>/i.exec(text);
  if (stray && !/<(think|thinking)>/i.test(text.slice(0, stray.index))) {
    return text.slice(stray.index + stray[0].length).replace(/^\s+/, '');
  }
  return text;
}

/**
 * Streaming version of stripThink: holds back the start of the stream until it is clear whether
 * it opens a reasoning block, drops the block, then passes everything else through untouched.
 */
export class ThinkFilter {
  private state: 'start' | 'inside' | 'pass' = 'start';
  private held = '';
  private afterBlock = false;

  push(chunk: string): string {
    if (this.state === 'pass') return this.emit(chunk);
    this.held += chunk;
    if (this.state === 'start') {
      const trimmed = this.held.replace(/^\s+/, '');
      const lower = trimmed.toLowerCase();
      const opened = OPEN_TAGS.find((t) => lower.startsWith(t));
      if (opened) {
        this.state = 'inside';
        this.held = trimmed.slice(opened.length);
      } else if (trimmed === '' || OPEN_TAGS.some((t) => t.startsWith(lower))) {
        return ''; // still ambiguous
      } else {
        this.state = 'pass';
        const out = this.held;
        this.held = '';
        return out;
      }
    }
    // inside a reasoning block: look for the closing tag
    const lower = this.held.toLowerCase();
    for (const tag of CLOSE_TAGS) {
      const at = lower.indexOf(tag);
      if (at !== -1) {
        const rest = this.held.slice(at + tag.length);
        this.held = '';
        this.state = 'pass';
        this.afterBlock = true;
        return this.emit(rest);
      }
    }
    // keep only a tail that could be the start of a closing tag
    const keep = Math.max(...CLOSE_TAGS.map((t) => t.length)) - 1;
    if (this.held.length > keep) this.held = this.held.slice(-keep);
    return '';
  }

  /** End of stream: release anything still held (an unterminated reasoning block is dropped). */
  flush(): string {
    if (this.state === 'start') {
      const out = this.held;
      this.held = '';
      this.state = 'pass';
      return out;
    }
    this.held = '';
    return '';
  }

  private emit(text: string): string {
    if (!this.afterBlock) return text;
    const trimmed = text.replace(/^\s+/, '');
    if (trimmed) this.afterBlock = false;
    return trimmed;
  }
}
