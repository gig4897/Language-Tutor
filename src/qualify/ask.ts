/**
 * Model calls as the exam makes them: plain text, streamed text (timed), and structured output
 * through the harness's own ladder — exactly the entry points the tutor brain uses.
 */
import type { z } from 'zod';
import { ModelError } from '@/contracts/model';
import type { ChatMessage } from '@/contracts/model';
import type { LangCode } from '@/contracts/languages';
import { countWords, stripNoise } from './text';
import type { RunContext } from './types';

export const sys = (text: string): ChatMessage => ({ role: 'system', content: text });
export const usr = (text: string): ChatMessage => ({ role: 'user', content: text });

export interface TextCall {
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
}

export async function askText(ctx: RunContext, call: TextCall): Promise<string> {
  const text = await ctx.model.generateText({ messages: call.messages, temperature: call.temperature ?? 0, maxTokens: call.maxTokens ?? 200, signal: ctx.signal });
  return stripNoise(text);
}

export interface Timed {
  text: string;
  /** ms until the first visible text. */
  ttftMs: number;
  totalMs: number;
  chunks: number;
}

/** Stream a reply and time it. Falls back to one piece if the model does not stream. */
export async function askStream(ctx: RunContext, call: TextCall): Promise<Timed> {
  const started = ctx.clock();
  let first = -1;
  let chunks = 0;
  let text = '';
  for await (const piece of ctx.model.streamText({ messages: call.messages, temperature: call.temperature ?? 0.7, maxTokens: call.maxTokens ?? 400, signal: ctx.signal })) {
    if (!piece) continue;
    if (first < 0 && piece.trim()) first = ctx.clock() - started;
    chunks++;
    text += piece;
  }
  const totalMs = ctx.clock() - started;
  return { text: stripNoise(text), ttftMs: first < 0 ? totalMs : first, totalMs, chunks };
}

/** Speed numbers from one timed, streamed reply. */
export function speedOf(lang: LangCode, timed: Timed): { ttftMs: number; wordsPerSec: number; chunksPerSec: number } | null {
  const words = countWords(lang, timed.text);
  if (words < 5) return null;
  // Once text is flowing; if it all came in one piece, over the whole call.
  const flowing = timed.chunks > 1 ? Math.max(50, timed.totalMs - timed.ttftMs) : Math.max(50, timed.totalMs);
  return {
    ttftMs: Math.round(timed.ttftMs),
    wordsPerSec: words / (flowing / 1000),
    chunksPerSec: timed.chunks > 1 ? (timed.chunks - 1) / (flowing / 1000) : 0,
  };
}

export interface ObjectCall<T> {
  /** Schema name, as the tutor names it (prompt id). */
  id: string;
  messages: ChatMessage[];
  schema: z.ZodType<T>;
  temperature?: number;
  maxTokens?: number;
}

export interface ObjectReply<T> {
  value: T | null;
  /** The observation recorded for the structure section. */
  obs: { schema: string; ok: boolean; requests?: number };
}

/**
 * One structured call, with the tutor's settings (`repairs: 1`). A reply that never validates
 * is a result ({ value: null }), not an exception; connection problems still throw.
 */
export async function askObject<T>(ctx: RunContext, call: ObjectCall<T>): Promise<ObjectReply<T>> {
  const schema = call.id.replace(/[^a-zA-Z0-9_]/g, '_');
  const before = ctx.deps.meter?.requests();
  const requests = () => (before === undefined ? undefined : (ctx.deps.meter?.requests() ?? before) - before);
  try {
    const value = await ctx.model.generateObject<T>({
      messages: call.messages,
      schema: call.schema,
      schemaName: schema,
      temperature: call.temperature ?? 0.7,
      maxTokens: call.maxTokens,
      signal: ctx.signal,
      repairs: 1,
    });
    return { value, obs: { schema, ok: true, requests: requests() } };
  } catch (error) {
    if (error instanceof ModelError && error.code === 'bad-output') return { value: null, obs: { schema, ok: false, requests: requests() } };
    throw error;
  }
}
