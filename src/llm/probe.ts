/**
 * Capability probe: find out what a connected model can actually do by asking it, never by
 * reading its name. Kept cheap — one tiny completion for auth and latency, then three small
 * requests (JSON schema, JSON mode, a 64×64 image with an unambiguous answer).
 *
 * Anthropic reports a model's abilities and context window on its Models API; when that answer
 * is available it is used instead of spending probe requests.
 */
import { z } from 'zod';
import { ModelError } from '@/contracts/model';
import type {
  ChatMessage,
  ConnectionTest,
  ModelCapabilities,
  ModelProtocol,
} from '@/contracts/model';
import { createTutorModel } from './adapter';
import { authHeaders } from './auth';
import { NETWORK_HINTS, httpError, toModelError } from './errors';
import { twoColorPngDataUrl } from './png';
import type { Rgb } from './png';
import { classifyReach, joinUrl } from './reach';
import type { Transport, TransportEndpoint } from './reach';
import type { RetryOptions } from './retry';
import type { AdapterConnection, ProbeableModel, Quirks } from './types';

export interface ListedModel {
  id: string;
  contextTokens?: number;
}

export interface EndpointAccess {
  protocol: ModelProtocol;
  baseUrl: string;
  secret?: string;
  transport: Transport;
  endpoint: TransportEndpoint;
  signal?: AbortSignal;
}

function positiveInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : undefined;
}

async function getJson(access: EndpointAccess, path: string): Promise<unknown> {
  const url = joinUrl(access.baseUrl, path);
  const response = await access.transport.send(
    url,
    { method: 'GET', headers: authHeaders(access.protocol, access.secret), signal: access.signal },
    access.endpoint,
  );
  if (!response.ok) {
    throw httpError(response.status, await response.text().catch(() => ''), {
      preset: access.endpoint.preset,
      reach: access.endpoint.reach,
      selfHosted: access.endpoint.selfHosted,
      url,
    });
  }
  return response.json();
}

/** Ask the endpoint which models it serves (`GET {baseUrl}/models`). */
export async function listModels(access: EndpointAccess): Promise<ListedModel[]> {
  const json = await getJson(
    access,
    access.protocol === 'anthropic' ? '/models?limit=1000' : '/models',
  );
  const root = json as { data?: unknown; models?: unknown } | unknown[] | null;
  const entries = Array.isArray(root)
    ? root
    : Array.isArray(root?.data)
      ? root.data
      : Array.isArray(root?.models)
        ? root.models
        : [];
  const out: ListedModel[] = [];
  const seen = new Set<string>();
  for (const entry of entries as unknown[]) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const raw = typeof e.id === 'string' ? e.id : typeof e.name === 'string' ? e.name : '';
    const id = raw.replace(/^models\//, ''); // Gemini prefixes its ids
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const top = e.top_provider as Record<string, unknown> | undefined;
    out.push({
      id,
      contextTokens:
        positiveInt(e.context_length) ??
        positiveInt(e.context_window) ??
        positiveInt(e.max_context_length) ??
        positiveInt(e.max_input_tokens) ??
        positiveInt(top?.context_length),
    });
  }
  return out;
}

interface AnthropicModelInfo {
  contextTokens?: number;
  vision?: boolean;
  jsonSchema?: boolean;
}

/** Anthropic: `GET /models/{id}` reports max_input_tokens and a capabilities object. */
async function anthropicModelInfo(
  access: EndpointAccess,
  model: string,
): Promise<AnthropicModelInfo> {
  const json = (await getJson(access, `/models/${encodeURIComponent(model)}`)) as {
    max_input_tokens?: unknown;
    capabilities?: {
      image_input?: { supported?: unknown };
      structured_outputs?: { supported?: unknown };
    } | null;
  };
  const flag = (value: unknown) => (typeof value === 'boolean' ? value : undefined);
  return {
    contextTokens: positiveInt(json?.max_input_tokens),
    vision: flag(json?.capabilities?.image_input?.supported),
    jsonSchema: flag(json?.capabilities?.structured_outputs?.supported),
  };
}

const ProbeSchema = z.object({ word: z.enum(['ready', 'no']), number: z.number().int() });
const OBJECT_PROMPT: ChatMessage[] = [
  { role: 'user', content: 'Give the word "ready" and the number 7.' },
];
const TEXT_PROMPT: ChatMessage[] = [{ role: 'user', content: 'Reply with the single word: ready' }];

const COLOURS: Record<string, Rgb> = {
  red: [220, 30, 30],
  green: [30, 160, 60],
  blue: [30, 60, 220],
  yellow: [240, 210, 30],
};

/** Show a two-colour image and check the model names both halves in order. */
export async function probeVision(
  model: ProbeableModel,
  random: () => number,
  signal?: AbortSignal,
): Promise<boolean> {
  const names = Object.keys(COLOURS);
  const left = names[Math.floor(random() * names.length) % names.length] as string;
  const others = names.filter((n) => n !== left);
  const right = others[Math.floor(random() * others.length) % others.length] as string;
  const answer = await model.generateText({
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'image',
            dataUrl: twoColorPngDataUrl(COLOURS[left] as Rgb, COLOURS[right] as Rgb),
          },
          {
            type: 'text',
            text: 'This image has two halves, each one flat colour. Name the colour of the left half, then the colour of the right half. Answer with just the two colour words.',
          },
        ],
      },
    ],
    maxTokens: 64,
    signal,
  });
  const text = answer.toLowerCase();
  const at = text.indexOf(left);
  return at !== -1 && text.indexOf(right, at + left.length) !== -1;
}

export interface ProbeOptions {
  connection: AdapterConnection;
  secret?: string;
  transport: Transport;
  selfHosted?: boolean;
  /** The preset's suggested models, shown first when the endpoint lists them. */
  suggested?: string[];
  quirks?: Quirks;
  retry?: RetryOptions;
  signal?: AbortSignal;
  /** Per-request time limit (default 120 s — a local model may need to load first). */
  timeoutMs?: number;
  now?: () => number;
  random?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export interface ProbeResult extends ConnectionTest {
  /** Request-shape facts learned while probing, to be saved with the connection. */
  quirks?: Quirks;
}

function timeLimit(
  outer: AbortSignal | undefined,
  ms: number,
): { signal: AbortSignal; done: () => void } {
  const controller = new AbortController();
  const onOuter = () => controller.abort(outer?.reason);
  if (outer?.aborted) onOuter();
  else outer?.addEventListener('abort', onOuter, { once: true });
  const timer = setTimeout(() => {
    const reason =
      typeof DOMException === 'function'
        ? new DOMException('Timed out', 'TimeoutError')
        : new Error('Timed out');
    controller.abort(reason);
  }, ms);
  return {
    signal: controller.signal,
    done: () => {
      clearTimeout(timer);
      outer?.removeEventListener('abort', onOuter);
    },
  };
}

function isFatal(err: ModelError): boolean {
  return [
    'auth',
    'quota',
    'network',
    'permission',
    'model-not-found',
    'aborted',
    'context-length',
    'unavailable',
  ].includes(err.code);
}

function failure(err: ModelError, models?: string[]): ProbeResult {
  return { ok: false, models, error: { code: err.code, message: err.message, hint: err.hint } };
}

function orderModels(
  listed: ListedModel[] | undefined,
  suggested: string[] = [],
): string[] | undefined {
  if (!listed || listed.length === 0) return undefined;
  const ids = listed.map((m) => m.id);
  const first = suggested.filter((id) => ids.includes(id));
  const rest = ids.filter((id) => !first.includes(id)).sort((a, b) => a.localeCompare(b));
  return [...first, ...rest];
}

export async function probeConnection(options: ProbeOptions): Promise<ProbeResult> {
  const now = options.now ?? (() => Date.now());
  const random = options.random ?? Math.random;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const timeoutMs = options.timeoutMs ?? 120_000;
  const { connection } = options;
  const reach = connection.reach ?? classifyReach(connection.baseUrl);
  const endpoint: TransportEndpoint = {
    preset: connection.preset,
    reach,
    selfHosted: options.selfHosted,
  };

  const limited = async <T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const limit = timeLimit(options.signal, timeoutMs);
    try {
      return await run(limit.signal);
    } finally {
      limit.done();
    }
  };
  const access = (signal: AbortSignal): EndpointAccess => ({
    protocol: connection.protocol,
    baseUrl: connection.baseUrl,
    secret: options.secret,
    transport: options.transport,
    endpoint,
    signal,
  });

  const model = createTutorModel({
    connection: { ...connection, reach, capabilities: undefined },
    secret: options.secret,
    transport: options.transport,
    selfHosted: options.selfHosted,
    quirks: options.quirks,
    retry: options.retry,
  });

  // 1. Which models does the endpoint serve? Free, and a bad key usually shows up here.
  let listed: ListedModel[] | undefined;
  try {
    listed = await limited((signal) => listModels(access(signal)));
  } catch (raw) {
    const err = toModelError(raw, {}, options.signal);
    if (err.code === 'auth' || err.code === 'aborted' || err.code === 'permission')
      return failure(err);
  }
  const models = orderModels(listed, options.suggested);

  // 2. One tiny completion: proves the key, the model name and the route, and times a round trip.
  let streaming = true;
  let started = now();
  try {
    await limited(async (signal) => {
      let text = '';
      for await (const piece of model.streamText({ messages: TEXT_PROMPT, maxTokens: 64, signal }))
        text += piece;
      if (!text.trim())
        throw new ModelError('bad-output', 'The model returned nothing.', NETWORK_HINTS.empty);
    });
  } catch (raw) {
    const err = toModelError(raw, {}, options.signal);
    if (isFatal(err)) return failure(err, models);
    streaming = false;
    started = now();
    try {
      const text = await limited((signal) =>
        model.generateText({ messages: TEXT_PROMPT, maxTokens: 64, signal }),
      );
      if (!text.trim())
        return failure(
          new ModelError('bad-output', 'The model returned nothing.', NETWORK_HINTS.empty),
          models,
        );
    } catch (second) {
      return failure(toModelError(second, {}, options.signal), models);
    }
  }
  const latencyMs = Math.max(0, Math.round(now() - started));

  // 3. Abilities.
  let info: AnthropicModelInfo = {};
  if (connection.protocol === 'anthropic') {
    info = await limited((signal) => anthropicModelInfo(access(signal), connection.model)).catch(
      () => ({}),
    );
  }
  type Check = () => Promise<boolean>;
  const checks: Record<'jsonSchema' | 'jsonMode' | 'vision', Check | boolean> = {
    jsonSchema:
      info.jsonSchema ??
      (() =>
        limited((signal) =>
          model.tryMode('schema', {
            messages: OBJECT_PROMPT,
            schema: ProbeSchema,
            schemaName: 'probe',
            maxTokens: 256,
            signal,
          }),
        ).then(() => true)),
    jsonMode:
      connection.protocol === 'anthropic'
        ? false
        : () =>
            limited((signal) =>
              model.tryMode('json', {
                messages: OBJECT_PROMPT,
                schema: ProbeSchema,
                schemaName: 'probe',
                maxTokens: 256,
                signal,
              }),
            ).then(() => true),
    vision: info.vision ?? (() => limited((signal) => probeVision(model, random, signal))),
  };

  const run = async (check: Check | boolean): Promise<{ value: boolean; error?: ModelError }> => {
    if (typeof check === 'boolean') return { value: check };
    try {
      return { value: await check() };
    } catch (raw) {
      return { value: false, error: toModelError(raw, {}, options.signal) };
    }
  };
  const keys = ['jsonSchema', 'jsonMode', 'vision'] as const;
  const results = await Promise.all(keys.map((key) => run(checks[key])));
  for (let i = 0; i < keys.length; i++) {
    const result = results[i];
    if (result?.error?.code === 'aborted') return failure(result.error, models);
    // Probes run side by side; a rate limit says nothing about the ability, so ask again, one at a time.
    if (result?.error?.code === 'quota') {
      await sleep(1500);
      results[i] = await run(checks[keys[i] as (typeof keys)[number]]);
    }
  }

  const capabilities: ModelCapabilities = {
    jsonSchema: results[0]?.value ?? false,
    jsonMode: results[1]?.value ?? false,
    vision: results[2]?.value ?? false,
    streaming,
    contextTokens:
      info.contextTokens ?? listed?.find((m) => m.id === connection.model)?.contextTokens,
    probedAt: now(),
  };
  return { ok: true, capabilities, models, latencyMs, quirks: model.quirks() };
}
