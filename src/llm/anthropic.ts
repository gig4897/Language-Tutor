/**
 * Anthropic adapter: the native Messages API (POST {baseUrl}/messages) with plain fetch, called
 * straight from the browser with the learner's own key.
 *
 * Request shapes follow Anthropic's current API reference (API version 2026-10-21):
 *   • Sampling parameters are gone on this API version (a `temperature` is a 400 on every model),
 *     so GenerateOptions.temperature is not sent.
 *   • Thinking is left to the model's default (adaptive on current models; `disabled` is a 400 on
 *     Sonnet 5.6 / Opus 5.6). Depth is steered with `output_config.effort`: conversational turns
 *     ask for `low` to keep the tutor responsive; structured generation uses the model default.
 *   • Hidden thinking counts against `max_tokens`, so a caller's cap gets headroom, and a reply cut
 *     off before any text is retried once with more room.
 *   • Structured output uses `output_config.format` (JSON schema); a `schema_enforcement_failed`
 *     stop is discarded and the ladder falls through to the described-schema prompt.
 *   • `stop_reason: "refusal"` surfaces as ModelError('refused'). Anthropic's server-side
 *     `fallbacks: "default"` (beta), which would have another model answer a declined request, is
 *     OFF by default: a learner is billed only for the model they chose. It can be switched on
 *     with `refusalFallback: true`.
 *   • Multi-turn conversations opt into automatic prompt caching.
 * The optional extras (effort, caching, and fallbacks when enabled) are not accepted by every
 * model. If a request that carries them gets a 400 it is resent without them, and if that works
 * they are left off for good.
 */
import { ModelError } from '@/contracts/model';
import type {
  ChatMessage,
  GenerateObjectOptions,
  GenerateOptions,
  ModelCapabilities,
} from '@/contracts/model';
import { authHeaders } from './auth';
import {
  HINTS,
  NETWORK_HINTS,
  httpError,
  streamError,
  throwIfAborted,
  toModelError,
} from './errors';
import type { ErrorContext } from './errors';
import { schemaInstructions, toWireSchema, validateJsonText } from './json';
import type { JsonSchema, WireSchema } from './json';
import { runLadder } from './ladder';
import type { LadderHost, ObjectMode, RungResult } from './ladder';
import { classifyReach, createTransport, joinUrl } from './reach';
import type { Transport, TransportEndpoint } from './reach';
import { sendWithRetry } from './retry';
import type { RetryOptions } from './retry';
import { readSse } from './sse';
import { appendUserText, hasImages, parseDataUrl, partsOf } from './text';
import { UNPROBED, mayHave, reportFinish, resolveSecret } from './types';
import type { AdapterConfig, ProbeableModel, Quirks, SecretSource } from './types';

export const ANTHROPIC_FALLBACK_BETA = 'server-side-fallback-2026-07-01';
/** Used when the caller sets no cap; the API requires one. */
export const ANTHROPIC_DEFAULT_MAX_TOKENS = 16000;
/** Room for hidden thinking on top of a caller's cap. */
export const ANTHROPIC_THINKING_HEADROOM = 4096;

type Purpose = 'chat' | 'object';

interface CallExtras {
  purpose: Purpose;
  /** JSON schema for output_config.format. */
  format?: JsonSchema;
}

type AnthropicBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } };

interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: string | AnthropicBlock[];
}

/**
 * Convert chat messages. System messages (wherever they appear) are gathered into the top-level
 * `system` field, which every Claude model accepts; the conversation must open with a user turn.
 */
export function toAnthropicMessages(messages: ChatMessage[]): {
  system?: string;
  messages: AnthropicMessage[];
} {
  const system: string[] = [];
  const out: AnthropicMessage[] = [];
  for (const message of messages) {
    const parts = partsOf(message.content);
    if (message.role === 'system') {
      const text = parts
        .map((p) => (p.type === 'text' ? p.text : ''))
        .join('\n')
        .trim();
      if (text) system.push(text);
      continue;
    }
    const blocks: AnthropicBlock[] = [];
    for (const part of parts) {
      if (part.type === 'text') {
        if (part.text.trim()) blocks.push({ type: 'text', text: part.text });
      } else {
        const { mediaType, base64 } = parseDataUrl(part.dataUrl);
        blocks.push({
          type: 'image',
          source: { type: 'base64', media_type: mediaType, data: base64 },
        });
      }
    }
    if (blocks.length === 0) continue;
    const onlyText = blocks.every((b) => b.type === 'text');
    out.push({
      role: message.role,
      content: onlyText ? blocks.map((b) => (b.type === 'text' ? b.text : '')).join('\n') : blocks,
    });
  }
  if (out.length === 0 || out[0]?.role !== 'user')
    out.unshift({ role: 'user', content: '(Begin.)' });
  return { system: system.length ? system.join('\n\n') : undefined, messages: out };
}

interface AnthropicResponse {
  content?: { type?: string; text?: unknown }[];
  stop_reason?: string | null;
}

/** Out of room: the request's own cap, or the model's whole context window. */
function isLengthStop(stop: string | undefined): boolean {
  return stop === 'max_tokens' || stop === 'model_context_window_exceeded';
}

export class AnthropicModel implements ProbeableModel {
  readonly connectionId: string;
  readonly label: string;
  readonly capabilities: ModelCapabilities;

  private readonly model: string;
  private readonly baseUrl: string;
  private readonly transport: Transport;
  private readonly endpoint: TransportEndpoint;
  private readonly ctx: ErrorContext;
  private readonly secret: SecretSource;
  private readonly onQuirks?: (quirks: Quirks) => void;
  private readonly retry?: RetryOptions;
  private readonly refusalFallback: boolean;
  private q: Quirks;
  /** One per model, so what the ladder learns carries over between calls. */
  private readonly ladderHost: LadderHost;

  constructor(config: AdapterConfig) {
    const c = config.connection;
    this.connectionId = c.id;
    this.label = c.label;
    this.retry = config.retry;
    this.refusalFallback = config.refusalFallback === true;
    this.capabilities = c.capabilities ?? { ...UNPROBED, jsonMode: false };
    this.model = c.model;
    this.baseUrl = c.baseUrl;
    const reach = c.reach ?? classifyReach(c.baseUrl);
    this.endpoint = { preset: c.preset, reach, selfHosted: config.selfHosted };
    this.transport =
      config.transport ?? createTransport({ fetch: config.fetch, origin: config.origin });
    this.ctx = {
      preset: c.preset,
      reach,
      selfHosted: config.selfHosted,
      url: c.baseUrl,
      sameOrigin: this.transport.isSameOrigin?.(c.baseUrl) ?? false,
    };
    // Held as a closure, so the key is never an enumerable property of the model object.
    const secret = config.secret;
    this.secret = typeof secret === 'function' ? secret : () => secret;
    this.onQuirks = config.onQuirks;
    this.q = { ...config.quirks };
    this.ladderHost = this.createLadderHost();
  }

  quirks(): Quirks {
    return { ...this.q };
  }

  async generateText(options: GenerateOptions): Promise<string> {
    const result = await this.complete(options, { purpose: 'chat' });
    reportFinish(options, result.truncated);
    return result.text;
  }

  async *streamText(options: GenerateOptions): AsyncGenerator<string, void, void> {
    this.guard(options);
    let budget = this.budget(options.maxTokens);
    for (let pass = 0; ; pass++) {
      const response = await this.post(
        (plain) => this.body(options, { purpose: 'chat' }, budget, true, plain),
        options.signal,
      );
      const type = response.headers.get('content-type') ?? '';
      if (!response.body || (/json/i.test(type) && !/event-stream/i.test(type))) {
        const result = this.readMessage(
          (await this.readJson(response, options.signal)) as AnthropicResponse,
          false,
        );
        if (result.text) yield result.text;
        reportFinish(options, result.truncated);
        return;
      }
      let emitted = false;
      let stop: string | undefined;
      try {
        for await (const event of readSse(response.body)) {
          let data: {
            type?: string;
            delta?: { type?: string; text?: unknown; stop_reason?: string | null };
            error?: { type?: string; message?: string };
          };
          try {
            data = JSON.parse(event.data);
          } catch {
            continue;
          }
          if (data.type === 'content_block_delta') {
            const text =
              data.delta?.type === 'text_delta' && typeof data.delta.text === 'string'
                ? data.delta.text
                : '';
            if (text) {
              if (text.trim()) emitted = true;
              yield text;
            }
          } else if (data.type === 'message_delta') {
            if (data.delta?.stop_reason) stop = data.delta.stop_reason;
          } else if (data.type === 'error') {
            throw streamError(data.error?.type, data.error?.message, this.ctx);
          }
        }
      } catch (err) {
        throw toModelError(err, this.ctx, options.signal);
      }
      if (stop === 'refusal') {
        // Any text already shown is a partial the caller should discard.
        throw new ModelError('refused', 'The model declined to answer.', HINTS.refused);
      }
      if (emitted || !isLengthStop(stop)) {
        reportFinish(options, isLengthStop(stop));
        return;
      }
      if (pass === 0) {
        budget = budget * 4;
        continue;
      }
      throw new ModelError(
        'bad-output',
        'The reply was cut off before any text arrived.',
        NETWORK_HINTS.empty,
      );
    }
  }

  generateObject<T>(options: GenerateObjectOptions<T>): Promise<T> {
    this.guard(options);
    return runLadder(this.ladderHost, options);
  }

  async tryMode<T>(mode: ObjectMode, options: GenerateObjectOptions<T>): Promise<T> {
    if (mode === 'json') {
      throw new ModelError(
        'unsupported',
        'The Anthropic API has no separate JSON mode.',
        HINTS.unsupported,
      );
    }
    const wire = toWireSchema(options.schema);
    if (mode === 'schema' && !wire.strictOk) {
      throw new ModelError(
        'unsupported',
        'This schema cannot be used with native structured output.',
        HINTS.unsupported,
      );
    }
    const messages =
      mode === 'schema'
        ? options.messages
        : appendUserText(options.messages, schemaInstructions(wire.full, options.schemaName));
    const result = await this.callMode(mode, { ...options, messages }, wire);
    if (result.enforcementFailed) {
      throw new ModelError(
        'bad-output',
        'The provider could not fit the reply to the schema.',
        HINTS['bad-output'],
      );
    }
    const validation = validateJsonText(result.text, options.schema);
    if (!validation.ok)
      throw new ModelError('bad-output', validation.problems.join('; '), HINTS['bad-output']);
    return validation.value;
  }

  /* ───────────── internals ───────────── */

  private createLadderHost(): LadderHost {
    return {
      looseSchema: false,
      start: () => this.q.objectStart,
      setStart: (mode) => this.learn({ objectStart: mode }),
      schemaMisses: 0,
      modes: () => {
        const modes: ObjectMode[] = [];
        if (mayHave(this.capabilities, 'jsonSchema') && !this.q.noJsonSchema) modes.push('schema');
        modes.push('prompt');
        return modes;
      },
      callMode: (mode, options, wire) => this.callMode(mode, options, wire),
      markUnsupported: (mode) => {
        if (mode === 'schema') this.learn({ noJsonSchema: true });
      },
    };
  }

  private callMode(
    mode: ObjectMode,
    options: GenerateOptions,
    wire: WireSchema,
  ): Promise<RungResult> {
    return this.complete(options, {
      purpose: 'object',
      format: mode === 'schema' ? wire.strict : undefined,
    });
  }

  private guard(options: GenerateOptions): void {
    throwIfAborted(options.signal);
    if (hasImages(options.messages) && !mayHave(this.capabilities, 'vision')) {
      throw new ModelError('unsupported', 'This model does not accept images.', HINTS.unsupported);
    }
  }

  private learn(patch: Quirks): void {
    this.q = { ...this.q, ...patch };
    this.onQuirks?.({ ...this.q });
  }

  private budget(maxTokens: number | undefined): number {
    return maxTokens === undefined
      ? ANTHROPIC_DEFAULT_MAX_TOKENS
      : maxTokens + ANTHROPIC_THINKING_HEADROOM;
  }

  private body(
    options: GenerateOptions,
    extras: CallExtras,
    budget: number,
    stream: boolean,
    plain: boolean,
  ) {
    const { system, messages } = toAnthropicMessages(options.messages);
    const body: Record<string, unknown> = { model: this.model, max_tokens: budget, messages };
    if (system) body.system = system;
    if (stream) body.stream = true;
    const outputConfig: Record<string, unknown> = {};
    if (extras.format) outputConfig.format = { type: 'json_schema', schema: extras.format };
    if (!plain) {
      if (extras.purpose === 'chat') outputConfig.effort = 'low';
      if (this.refusalFallback) body.fallbacks = 'default';
      // A conversation that already has a reply will be sent again next turn: cache its prefix.
      if (messages.some((m) => m.role === 'assistant')) body.cache_control = { type: 'ephemeral' };
    }
    if (Object.keys(outputConfig).length > 0) body.output_config = outputConfig;
    return body;
  }

  private async post(
    build: (plain: boolean) => Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Response> {
    const secret = await resolveSecret(this.secret);
    if (!secret) {
      throw new ModelError(
        'auth',
        'No key is stored on this device for this connection.',
        NETWORK_HINTS.keyMissing,
      );
    }
    const url = joinUrl(this.baseUrl, '/messages');
    const startedPlain = !!this.q.plain;
    let plain = startedPlain;
    for (;;) {
      const body = build(plain);
      const headers: Record<string, string> = {
        'content-type': 'application/json',
        ...authHeaders('anthropic', secret),
      };
      if ('fallbacks' in body) headers['anthropic-beta'] = ANTHROPIC_FALLBACK_BETA;
      const { response, errorText = '' } = await sendWithRetry(
        this.transport,
        url,
        { method: 'POST', headers, body: JSON.stringify(body), signal },
        this.endpoint,
        this.retry,
      );
      if (response.ok) {
        if (plain && !startedPlain) this.learn({ plain: true });
        return response;
      }
      if (response.status === 400 && !plain) {
        plain = true; // resend without the optional extras; if that also fails, that error is the real one
        continue;
      }
      throw httpError(response.status, errorText, this.ctx);
    }
  }

  private async readJson(response: Response, signal?: AbortSignal): Promise<unknown> {
    try {
      return await response.json();
    } catch (err) {
      if (signal?.aborted) throw toModelError(err, this.ctx, signal);
      throw new ModelError(
        'bad-output',
        'The server sent a reply that was not JSON.',
        HINTS['bad-output'],
        response.status,
      );
    }
  }

  private readMessage(message: AnthropicResponse, structured: boolean): RungResult {
    const stop = message?.stop_reason ?? undefined;
    if (stop === 'refusal') {
      throw new ModelError('refused', 'The model declined to answer.', HINTS.refused);
    }
    if (stop === 'schema_enforcement_failed')
      return { text: '', truncated: false, enforcementFailed: true };
    const texts = (Array.isArray(message?.content) ? message.content : [])
      .filter((b) => b?.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text as string);
    // Structured replies: the JSON is the last text block.
    const text = structured ? (texts[texts.length - 1] ?? '') : texts.join('');
    return { text, truncated: isLengthStop(stop) };
  }

  private async complete(options: GenerateOptions, extras: CallExtras): Promise<RungResult> {
    this.guard(options);
    let budget = this.budget(options.maxTokens);
    for (let pass = 0; ; pass++) {
      const response = await this.post(
        (plain) => this.body(options, extras, budget, false, plain),
        options.signal,
      );
      const result = this.readMessage(
        (await this.readJson(response, options.signal)) as AnthropicResponse,
        !!extras.format,
      );
      if (!result.text.trim() && result.truncated) {
        if (pass === 0) {
          budget = budget * 4;
          continue;
        }
        throw new ModelError(
          'bad-output',
          'The reply was cut off before any text arrived.',
          NETWORK_HINTS.empty,
        );
      }
      return result;
    }
  }
}

export function createAnthropicModel(config: AdapterConfig): ProbeableModel {
  return new AnthropicModel(config);
}
