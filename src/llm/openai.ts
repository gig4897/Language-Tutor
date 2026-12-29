/**
 * OpenAI-compatible adapter: POST {baseUrl}/chat/completions with plain fetch.
 *
 * This one protocol covers OpenAI, OpenRouter, Gemini's OpenAI endpoint, Groq, Mistral, DeepSeek,
 * xAI, Together, and self-hosted servers (Ollama, LM Studio, llama.cpp, vLLM…). They disagree on
 * details, so the adapter learns each endpoint's request shape from its own error replies instead
 * of guessing from the model name:
 *   • `max_tokens` vs `max_completion_tokens` (current OpenAI models accept only the latter);
 *   • whether a non-default `temperature` is allowed;
 *   • whether `reasoning_effort` is understood (sent on chat and structured calls alike);
 *   • whether hidden reasoning eats the output budget (an empty reply cut off at the limit is
 *     retried once with more room, and headroom is added from then on).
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
  parseErrorBody,
  throwIfAborted,
  toModelError,
} from './errors';
import type { ErrorContext } from './errors';
import { schemaInstructions, toWireSchema, validateJsonText } from './json';
import type { WireSchema } from './json';
import { runLadder } from './ladder';
import type { LadderHost, ObjectMode, RungResult } from './ladder';
import { classifyReach, createTransport, joinUrl } from './reach';
import type { Transport, TransportEndpoint } from './reach';
import { sendWithRetry } from './retry';
import type { RetryOptions } from './retry';
import { readSse } from './sse';
import { ThinkFilter, appendUserText, hasImages, partsOf, stripThink } from './text';
import { UNPROBED, mayHave, reportFinish, resolveSecret } from './types';
import type { AdapterConfig, ProbeableModel, Quirks, SecretSource } from './types';

/** Extra output tokens allowed when a model is known to spend some on hidden reasoning. */
export const REASONING_HEADROOM = 4096;

/** Rejections that name no parameter (OpenRouter's wrapper, Gemini's generic 400, an empty body). */
const OPAQUE_REJECTION =
  /^(provider returned error|bad request|invalid (request|argument)|request contains an invalid argument)?\.?$/i;

/** Ollama says "does not support thinking" when it refuses a reasoning effort. */
const EFFORT_NAMED = /reasoning|thinking|\bthink\b/;

interface CallExtras {
  responseFormat?: Record<string, unknown>;
}

function contentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  let out = '';
  for (const part of content) {
    if (part && typeof part === 'object') {
      const p = part as { type?: string; text?: unknown };
      if ((p.type === 'text' || p.type === 'output_text') && typeof p.text === 'string')
        out += p.text;
    }
  }
  return out;
}

/**
 * Why the reply (or this chunk of it) ended. Ollama's own name for the field is `done_reason`,
 * and some gateways pass another provider's word for "token limit" straight through.
 */
function finishOf(reply: Record<string, unknown>): string | undefined {
  const choice = (Array.isArray(reply.choices) ? reply.choices[0] : undefined) as
    { finish_reason?: unknown; done_reason?: unknown } | undefined;
  const reason = choice?.finish_reason ?? choice?.done_reason ?? reply.done_reason;
  if (typeof reason !== 'string' || !reason) return undefined;
  return /^(length|max_tokens|max_output_tokens)$/i.test(reason) ? 'length' : reason;
}

export function toOpenAIMessages(messages: ChatMessage[]): Record<string, unknown>[] {
  return messages.map((message) => {
    if (typeof message.content === 'string')
      return { role: message.role, content: message.content };
    const parts = partsOf(message.content);
    if (parts.every((p) => p.type === 'text')) {
      // Plain strings are accepted everywhere; part arrays are not (many local chat templates).
      return {
        role: message.role,
        content: parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n'),
      };
    }
    return {
      role: message.role,
      content: parts.map((p) =>
        p.type === 'text'
          ? { type: 'text', text: p.text }
          : { type: 'image_url', image_url: { url: p.dataUrl } },
      ),
    };
  });
}

function safeSchemaName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  return cleaned || 'result';
}

export class OpenAICompatibleModel implements ProbeableModel {
  readonly connectionId: string;
  readonly label: string;
  readonly capabilities: ModelCapabilities;

  private readonly model: string;
  private readonly baseUrl: string;
  private readonly transport: Transport;
  private readonly endpoint: TransportEndpoint;
  private readonly ctx: ErrorContext;
  private readonly secret: SecretSource;
  private readonly expectsSecret: boolean;
  private readonly onQuirks?: (quirks: Quirks) => void;
  private readonly retry?: RetryOptions;
  private q: Quirks;
  /** One per model, so what the ladder learns carries over between calls. */
  private readonly ladderHost: LadderHost;

  constructor(config: AdapterConfig) {
    const c = config.connection;
    this.connectionId = c.id;
    this.label = c.label;
    this.retry = config.retry;
    this.capabilities = c.capabilities ?? UNPROBED;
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
    this.expectsSecret = !!config.expectsSecret;
    this.onQuirks = config.onQuirks;
    this.q = { ...config.quirks };
    this.ladderHost = this.createLadderHost();
  }

  quirks(): Quirks {
    return { ...this.q };
  }

  async generateText(options: GenerateOptions): Promise<string> {
    const result = await this.complete(options, {});
    reportFinish(options, result.truncated);
    return result.text;
  }

  async *streamText(options: GenerateOptions): AsyncGenerator<string, void, void> {
    this.guard(options);
    if (this.capabilities.probedAt > 0 && !this.capabilities.streaming) {
      const text = await this.generateText(options);
      if (text) yield text;
      return;
    }
    let budget = this.budget(options.maxTokens);
    for (let pass = 0; ; pass++) {
      const response = await this.post(() => this.body(options, {}, budget, true), options.signal);
      let emitted = false;
      let finish: string | undefined;
      for await (const piece of this.readStream(response, options.signal, (f) => (finish = f))) {
        if (piece.trim()) emitted = true;
        yield piece;
      }
      if (!emitted && finish === 'content_filter') {
        throw new ModelError('refused', 'The model declined to answer.', HINTS.refused);
      }
      if (emitted || finish !== 'length') {
        reportFinish(options, finish === 'length');
        return;
      }
      // Cut off before any visible text: the budget went on hidden reasoning.
      if (pass === 0 && budget !== undefined) {
        budget = budget * 4 + REASONING_HEADROOM;
        this.learnReasoning();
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
    const wire = toWireSchema(options.schema);
    const messages =
      mode === 'schema'
        ? options.messages
        : appendUserText(options.messages, schemaInstructions(wire.full, options.schemaName));
    const result = await this.callMode(mode, { ...options, messages }, wire, options.schemaName);
    const validation = validateJsonText(result.text, options.schema);
    if (!validation.ok)
      throw new ModelError('bad-output', validation.problems.join('; '), HINTS['bad-output']);
    return validation.value;
  }

  /* ───────────── internals ───────────── */

  private createLadderHost(): LadderHost {
    return {
      looseSchema: true,
      start: () => this.q.objectStart,
      setStart: (mode) => this.learn({ objectStart: mode }),
      schemaMisses: 0,
      modes: () => {
        const modes: ObjectMode[] = [];
        if (mayHave(this.capabilities, 'jsonSchema') && !this.q.noJsonSchema) modes.push('schema');
        if (mayHave(this.capabilities, 'jsonMode') && !this.q.noJsonMode) modes.push('json');
        modes.push('prompt');
        return modes;
      },
      callMode: (mode, options, wire, name) => this.callMode(mode, options, wire, name),
      markUnsupported: (mode) =>
        this.learn(mode === 'schema' ? { noJsonSchema: true } : { noJsonMode: true }),
    };
  }

  private callMode(
    mode: ObjectMode,
    options: GenerateOptions,
    wire: WireSchema,
    name: string,
  ): Promise<RungResult> {
    let responseFormat: Record<string, unknown> | undefined;
    if (mode === 'schema') {
      responseFormat = {
        type: 'json_schema',
        json_schema: {
          name: safeSchemaName(name),
          strict: wire.strictOk,
          schema: wire.strictOk ? wire.strict : wire.full,
        },
      };
    } else if (mode === 'json') {
      responseFormat = { type: 'json_object' };
    }
    return this.complete(options, { responseFormat });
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

  /**
   * The whole budget went on hidden reasoning. Allow for it from now on, and if this endpoint has
   * never been asked to reason less, ask: a self-hosted model to skip it (most local models only
   * have on and off, where "low" means on), a hosted one to keep it low.
   */
  private learnReasoning(): void {
    const patch: Quirks = { headroom: true };
    if (this.q.reasoningEffort === undefined)
      patch.reasoningEffort = this.ctx.selfHosted ? 'none' : 'low';
    this.learn(patch);
  }

  private budget(maxTokens: number | undefined): number | undefined {
    if (maxTokens === undefined) return undefined;
    return this.q.headroom ? maxTokens + REASONING_HEADROOM : maxTokens;
  }

  private body(
    options: GenerateOptions,
    extras: CallExtras,
    budget: number | undefined,
    stream: boolean,
  ) {
    const body: Record<string, unknown> = {
      model: this.model,
      messages: toOpenAIMessages(options.messages),
    };
    if (stream) body.stream = true;
    if (budget !== undefined) body[this.q.tokenParam ?? 'max_tokens'] = budget;
    if (options.temperature !== undefined && !this.q.noTemperature)
      body.temperature = options.temperature;
    if (this.q.reasoningEffort) body.reasoning_effort = this.q.reasoningEffort;
    if (this.q.templateThinking === false) body.chat_template_kwargs = { enable_thinking: false };
    if (extras.responseFormat) body.response_format = extras.responseFormat;
    return body;
  }

  private async headers(): Promise<Record<string, string>> {
    const secret = await resolveSecret(this.secret);
    if (!secret && this.expectsSecret) {
      throw new ModelError(
        'auth',
        'No key is stored on this device for this connection.',
        NETWORK_HINTS.keyMissing,
      );
    }
    return { 'content-type': 'application/json', ...authHeaders('openai-compatible', secret) };
  }

  /**
   * Send the request; when the endpoint rejects a parameter we can do without, adjust and resend.
   * `build` is called again after each adjustment so the new request shape is used.
   */
  private async post(
    build: () => Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Response> {
    const url = joinUrl(this.baseUrl, '/chat/completions');
    const headers = await this.headers();
    let trialWithoutEffort = false;
    for (let attempt = 0; ; attempt++) {
      const body = build();
      if (trialWithoutEffort) delete body.reasoning_effort;
      const { response, errorText = '' } = await sendWithRetry(
        this.transport,
        url,
        { method: 'POST', headers, body: JSON.stringify(body), signal },
        this.endpoint,
        this.retry,
      );
      if (response.ok) {
        if (trialWithoutEffort) this.learn({ reasoningEffort: null });
        return response;
      }
      if (
        (response.status === 400 || response.status === 422) &&
        attempt < 3 &&
        this.adapt(body, errorText)
      )
        continue;
      // A 400 that does not say what it objects to: see whether it was the reasoning setting.
      if (
        (response.status === 400 || response.status === 422) &&
        'reasoning_effort' in body &&
        OPAQUE_REJECTION.test(parseErrorBody(errorText).message.trim())
      ) {
        trialWithoutEffort = true;
        continue;
      }
      throw httpError(response.status, errorText, this.ctx);
    }
  }

  /** Learn from a 400/422. Returns true when the request should be rebuilt and resent. */
  private adapt(body: Record<string, unknown>, errorText: string): boolean {
    const parsed = parseErrorBody(errorText);
    const hay = `${parsed.param ?? ''} ${parsed.code ?? ''} ${parsed.message}`.toLowerCase();
    const rejected =
      /unsupported|not supported|does not support|unrecogni[sz]ed|unknown|unexpected|not permitted|extra_forbidden|not allowed|only the default|deprecated|invalid/.test(
        hay,
      );
    if (!rejected && !('reasoning_effort' in body && /reasoning[_ ]effort/.test(hay))) return false;
    // "not accepted at all" — as opposed to "accepted, but that value is out of range"
    const unknownField =
      /unsupported|not supported|unrecogni[sz]ed|unknown|unexpected|not permitted|extra_forbidden|deprecated/.test(
        hay,
      );
    if (
      'max_tokens' in body &&
      (hay.includes('max_completion_tokens') || (unknownField && /\bmax_tokens\b/.test(hay)))
    ) {
      this.learn({ tokenParam: 'max_completion_tokens' });
      return true;
    }
    if ('max_completion_tokens' in body && unknownField && hay.includes('max_completion_tokens')) {
      this.learn({ tokenParam: 'max_tokens' });
      return true;
    }
    if ('chat_template_kwargs' in body && hay.includes('chat_template')) {
      this.learn({ templateThinking: null });
      return true;
    }
    if ('reasoning_effort' in body && EFFORT_NAMED.test(hay)) {
      this.learn({ reasoningEffort: null });
      return true;
    }
    if ('temperature' in body && hay.includes('temperature')) {
      this.learn({ noTemperature: true });
      return true;
    }
    return false;
  }

  private payloadError(error: unknown): ModelError {
    const status =
      error && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'number'
        ? ((error as { code: number }).code as number)
        : 500;
    return httpError(
      status >= 400 && status < 600 ? status : 500,
      JSON.stringify({ error }),
      this.ctx,
    );
  }

  private async readJson(
    response: Response,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    let json: unknown;
    try {
      json = await response.json();
    } catch (err) {
      if (signal?.aborted) throw toModelError(err, this.ctx, signal);
      throw new ModelError(
        'bad-output',
        'The server sent a reply that was not JSON.',
        HINTS['bad-output'],
        response.status,
      );
    }
    if (!json || typeof json !== 'object') {
      throw new ModelError(
        'bad-output',
        'The server sent an unexpected reply.',
        HINTS['bad-output'],
        response.status,
      );
    }
    const record = json as Record<string, unknown>;
    if (record.error && !record.choices) throw this.payloadError(record.error);
    return record;
  }

  private async complete(options: GenerateOptions, extras: CallExtras): Promise<RungResult> {
    this.guard(options);
    let budget = this.budget(options.maxTokens);
    for (let pass = 0; ; pass++) {
      const response = await this.post(
        () => this.body(options, extras, budget, false),
        options.signal,
      );
      const json = await this.readJson(response, options.signal);
      const choice = (Array.isArray(json.choices) ? json.choices[0] : undefined) as
        { message?: { content?: unknown; refusal?: unknown } } | undefined;
      const text = stripThink(contentText(choice?.message?.content));
      const finish = finishOf(json);
      const truncated = finish === 'length';
      const declined =
        (typeof choice?.message?.refusal === 'string' && !!choice.message.refusal) ||
        finish === 'content_filter';
      if (!text.trim() && declined) {
        throw new ModelError('refused', 'The model declined to answer.', HINTS.refused);
      }
      if (!text.trim() && truncated) {
        if (pass === 0 && budget !== undefined) {
          budget = budget * 4 + REASONING_HEADROOM;
          this.learnReasoning();
          continue;
        }
        throw new ModelError(
          'bad-output',
          'The reply was cut off before any text arrived.',
          NETWORK_HINTS.empty,
        );
      }
      return { text, truncated };
    }
  }

  private async *readStream(
    response: Response,
    signal: AbortSignal | undefined,
    onFinish: (finishReason: string) => void,
  ): AsyncGenerator<string, void, void> {
    const type = response.headers.get('content-type') ?? '';
    if (!response.body || (/json/i.test(type) && !/event-stream/i.test(type))) {
      // The server ignored `stream: true` and answered in one piece.
      const json = await this.readJson(response, signal);
      const choice = (Array.isArray(json.choices) ? json.choices[0] : undefined) as
        { message?: { content?: unknown } } | undefined;
      const finish = finishOf(json);
      if (finish) onFinish(finish);
      const text = stripThink(contentText(choice?.message?.content));
      if (text) yield text;
      return;
    }
    const filter = new ThinkFilter();
    try {
      for await (const event of readSse(response.body)) {
        if (event.data === '[DONE]') break;
        let chunk: Record<string, unknown>;
        try {
          chunk = JSON.parse(event.data) as Record<string, unknown>;
        } catch {
          continue;
        }
        if (chunk.error) throw this.payloadError(chunk.error);
        const choice = (Array.isArray(chunk.choices) ? chunk.choices[0] : undefined) as
          { delta?: { content?: unknown } } | undefined;
        const finish = finishOf(chunk);
        if (finish) onFinish(finish);
        const delta = contentText(choice?.delta?.content);
        if (delta) {
          const out = filter.push(delta);
          if (out) yield out;
        }
      }
      const tail = filter.flush();
      if (tail) yield tail;
    } catch (err) {
      throw toModelError(err, this.ctx, signal);
    }
  }
}

export function createOpenAICompatibleModel(config: AdapterConfig): ProbeableModel {
  return new OpenAICompatibleModel(config);
}
