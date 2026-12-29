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
  EndpointReach,
  ModelCapabilities,
  ModelProtocol,
} from '@/contracts/model';
import { createTutorModel } from './adapter';
import { authHeaders } from './auth';
import { HINTS, NETWORK_HINTS, httpError, toModelError } from './errors';
import { twoColorPngDataUrl } from './png';
import type { Rgb } from './png';
import { classifyReach, joinUrl } from './reach';
import type { Transport, TransportEndpoint } from './reach';
import type { RetryOptions } from './retry';
import type { AdapterConnection, CapabilityKey, ProbeableModel, Quirks } from './types';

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
      sameOrigin: access.transport.isSameOrigin?.(url) ?? false,
    });
  }
  return response.json();
}

/** On Cloudflare but no tutor: its decision models, safety classifiers, and bases for fine-tunes. */
const CLOUDFLARE_NOT_CHAT = /^@cf\/cloudflare\/|guard|-lora$/;

/**
 * Cloudflare has no `/v1/models`. Its catalogue is a search route beside the OpenAI-style one,
 * with ids under `name` and facts in a list of properties.
 */
async function listCloudflareModels(access: EndpointAccess): Promise<ListedModel[]> {
  const baseUrl = access.baseUrl.replace(/\/v1\/?$/, '');
  const json = (await getJson(
    { ...access, baseUrl },
    '/models/search?per_page=100&task=Text%20Generation',
  )) as { result?: unknown } | null;
  const out: ListedModel[] = [];
  for (const entry of Array.isArray(json?.result) ? (json.result as unknown[]) : []) {
    const { name, properties } = (entry ?? {}) as { name?: unknown; properties?: unknown };
    if (typeof name !== 'string' || CLOUDFLARE_NOT_CHAT.test(name)) continue;
    const facts = Array.isArray(properties)
      ? (properties as Array<{ property_id?: unknown; value?: unknown }>)
      : [];
    const context = facts.find((fact) => fact?.property_id === 'context_window')?.value;
    out.push({ id: name, contextTokens: positiveInt(Number(context)) });
  }
  return out;
}

/** Ask the endpoint which models it serves (`GET {baseUrl}/models`). */
export async function listModels(access: EndpointAccess): Promise<ListedModel[]> {
  if (access.endpoint.preset === 'cloudflare') return listCloudflareModels(access);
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

/** What the learner is waiting for while a connection is tested. */
export type ProbeStep =
  | 'models' // asking the endpoint which models it serves
  | 'reply' // waiting for a first short reply (a self-hosted model may be loading)
  | 'json' // checking structured (JSON) output
  | 'vision'; // checking whether the model can read a picture

export interface ProbeTimeouts {
  /** Listing the endpoint's models. */
  list: number;
  /** The first short reply; includes the time a self-hosted model takes to load. */
  reply: number;
  /** Each ability check. */
  ability: number;
}

/**
 * Per-request time limits. A cloud provider that has not answered a tiny request in 45 s is not
 * going to; a model on someone's own machine may need minutes to load and to answer on a busy CPU.
 */
export function probeTimeouts(
  reach: EndpointReach,
  selfHosted: boolean | undefined,
): ProbeTimeouts {
  return selfHosted || reach !== 'public'
    ? { list: 20_000, reply: 300_000, ability: 240_000 }
    : { list: 15_000, reply: 45_000, ability: 45_000 };
}

/** Longest rate-limit wait inside a test; must fit within the time limits above. */
const PROBE_MAX_WAIT_MS = 20_000;

/** The last definite answer for each ability (true or false); absent = never answered. */
export type ConfirmedCapabilities = Partial<Record<CapabilityKey | 'streaming', boolean>>;

/** What earlier probes established, for a connection whose record predates `confirmed`. */
export function confirmedFrom(capabilities: ModelCapabilities | undefined): ConfirmedCapabilities {
  if (!capabilities || !(capabilities.probedAt > 0)) return {};
  const confirmed: ConfirmedCapabilities = { streaming: capabilities.streaming };
  for (const key of CAPABILITY_KEYS) {
    if (!capabilities.uncertain?.includes(key)) confirmed[key] = capabilities[key];
  }
  return confirmed;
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
  /** Override the reach-scaled limits: one number for every request, or per phase. */
  timeoutMs?: number | Partial<ProbeTimeouts>;
  /** Definite answers from earlier probes of this same model; kept when a check goes unanswered. */
  previous?: ConfirmedCapabilities;
  /** Called as each phase starts. */
  onProgress?: (step: ProbeStep) => void;
  now?: () => number;
  random?: () => number;
}

export interface ProbeResult extends ConnectionTest {
  /** Request-shape facts learned while probing, to be saved with the connection. */
  quirks?: Quirks;
  /** Definite answers so far (this probe's and earlier ones'), to be saved with the connection. */
  confirmed?: ConfirmedCapabilities;
}

const CAPABILITY_KEYS = ['jsonSchema', 'jsonMode', 'vision'] as const;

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

/** The endpoint cannot be used at all: no point asking it anything else. */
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

/** The server went away or stopped answering: further questions would only make the learner wait. */
function serverGone(err: ModelError): boolean {
  return ['network', 'unavailable', 'permission', 'auth', 'model-not-found'].includes(err.code);
}

/**
 * Did the endpoint actually answer "no"? Only then may an ability be recorded as absent. A
 * rejected request shape, a refusal to take an image, or a reply that fails the check all count.
 * A dropped connection, a timeout, an overloaded server or a rate limit do not: nobody answered.
 */
function showsAbsence(err: ModelError): boolean {
  if (err.code === 'unsupported' || err.code === 'bad-output') return true;
  const status = err.status ?? 0;
  return err.code === 'unknown' && [400, 415, 422, 501].includes(status);
}

function failure(err: ModelError, models?: string[]): ProbeResult {
  return {
    ok: false,
    models,
    error: { code: err.code, message: err.message, hint: err.hint ?? HINTS[err.code] },
  };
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

type Outcome = { known: true; value: boolean } | { known: false; error?: ModelError };

export async function probeConnection(options: ProbeOptions): Promise<ProbeResult> {
  const now = options.now ?? (() => Date.now());
  const random = options.random ?? Math.random;
  const { connection } = options;
  const reach = connection.reach ?? classifyReach(connection.baseUrl);
  const scaled = probeTimeouts(reach, options.selfHosted);
  const limits: ProbeTimeouts =
    typeof options.timeoutMs === 'number'
      ? { list: options.timeoutMs, reply: options.timeoutMs, ability: options.timeoutMs }
      : { ...scaled, ...options.timeoutMs };
  const previous = options.previous ?? {};
  let lastStep: ProbeStep | undefined;
  const progress = (step: ProbeStep) => {
    if (step === lastStep) return;
    lastStep = step;
    try {
      options.onProgress?.(step);
    } catch {
      /* a listener must not break the probe */
    }
  };
  const endpoint: TransportEndpoint = {
    preset: connection.preset,
    reach,
    selfHosted: options.selfHosted,
  };

  const limited = async <T>(
    ms: number,
    run: (signal: AbortSignal) => Promise<T>,
    outer: AbortSignal | undefined = options.signal,
  ): Promise<T> => {
    const limit = timeLimit(outer, ms);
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
    // Someone is watching this run: do not sit out a long rate limit inside it.
    retry: { maxWaitMs: PROBE_MAX_WAIT_MS, ...options.retry },
  });

  // 1. Which models does the endpoint serve? Free, and an unreachable server or a bad key shows
  //    up here before anything slow is tried.
  progress('models');
  let listed: ListedModel[] | undefined;
  try {
    listed = await limited(limits.list, (signal) => listModels(access(signal)));
  } catch (raw) {
    const err = toModelError(raw, {}, options.signal);
    if (['auth', 'aborted', 'permission', 'network', 'unavailable'].includes(err.code)) {
      return failure(err);
    }
    // Anything else (no /models route, a server that lists nothing): carry on without a list.
  }
  const models = orderModels(listed, options.suggested);

  // 2. One tiny completion: proves the key, the model name and the route, and times a round trip.
  progress('reply');
  let streaming: Outcome = { known: true, value: true };
  let started = now();
  try {
    await limited(limits.reply, async (signal) => {
      let text = '';
      for await (const piece of model.streamText({ messages: TEXT_PROMPT, maxTokens: 64, signal }))
        text += piece;
      if (!text.trim())
        throw new ModelError('bad-output', 'The model returned nothing.', NETWORK_HINTS.empty);
    });
  } catch (raw) {
    const err = toModelError(raw, {}, options.signal);
    if (isFatal(err)) return failure(err, models);
    streaming = showsAbsence(err) ? { known: true, value: false } : { known: false, error: err };
    started = now();
    try {
      const text = await limited(limits.reply, (signal) =>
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

  // 3. Abilities. Each is recorded as absent only if the model answered and the answer shows it.
  let info: AnthropicModelInfo = {};
  if (connection.protocol === 'anthropic') {
    info = await limited(limits.list, (signal) =>
      anthropicModelInfo(access(signal), connection.model),
    ).catch(() => ({}));
  }
  type Check = (signal: AbortSignal | undefined) => Promise<boolean>;
  const objectCheck =
    (mode: 'schema' | 'json'): Check =>
    (outer) =>
      limited(
        limits.ability,
        (signal) =>
          model.tryMode(mode, {
            messages: OBJECT_PROMPT,
            schema: ProbeSchema,
            schemaName: 'probe',
            maxTokens: 256,
            signal,
          }),
        outer,
      ).then(() => true);
  const checks: Record<CapabilityKey, Check | boolean> = {
    jsonSchema: info.jsonSchema ?? objectCheck('schema'),
    jsonMode: connection.protocol === 'anthropic' ? false : objectCheck('json'),
    vision:
      info.vision ??
      ((outer) => limited(limits.ability, (signal) => probeVision(model, random, signal), outer)),
  };

  const ask = async (check: Check | boolean, signal: AbortSignal | undefined): Promise<Outcome> => {
    if (typeof check === 'boolean') return { known: true, value: check };
    try {
      return { known: true, value: await check(signal) };
    } catch (raw) {
      const err = toModelError(raw, {}, signal);
      return showsAbsence(err) ? { known: true, value: false } : { known: false, error: err };
    }
  };

  const outcomes = {} as Record<CapabilityKey, Outcome>;
  const stepOf = (key: CapabilityKey): ProbeStep => (key === 'vision' ? 'vision' : 'json');
  const local = !!options.selfHosted || reach !== 'public';
  if (local) {
    // One question at a time: a single machine answers them in turn anyway, so each gets its
    // full time limit, and the first sign that the server is gone ends the wait.
    let gone: ModelError | undefined;
    for (const key of CAPABILITY_KEYS) {
      if (gone) {
        outcomes[key] = { known: false, error: gone };
        continue;
      }
      if (typeof checks[key] !== 'boolean') progress(stepOf(key));
      const outcome = await ask(checks[key], options.signal);
      outcomes[key] = outcome;
      if (options.signal?.aborted) break;
      if (!outcome.known && outcome.error && serverGone(outcome.error)) gone = outcome.error;
    }
  } else {
    // A cloud provider answers side by side. If one check shows the provider is gone, the
    // others are cancelled rather than waited for.
    const phase = new AbortController();
    const onOuter = () => phase.abort(options.signal?.reason);
    if (options.signal?.aborted) onOuter();
    else options.signal?.addEventListener('abort', onOuter, { once: true });
    const running = CAPABILITY_KEYS.map(async (key) => {
      const outcome = await ask(checks[key], phase.signal);
      if (!outcome.known && outcome.error && serverGone(outcome.error)) phase.abort();
      outcomes[key] = outcome;
    });
    const pending = (key: CapabilityKey) => typeof checks[key] !== 'boolean';
    if (pending('jsonSchema') || pending('jsonMode')) progress('json');
    else if (pending('vision')) progress('vision');
    let visionDone = false;
    void running[2]?.then(() => (visionDone = true));
    void Promise.all([running[0], running[1]]).then(() => {
      if (!visionDone && pending('vision') && (pending('jsonSchema') || pending('jsonMode'))) {
        progress('vision');
      }
    });
    await Promise.all(running);
    options.signal?.removeEventListener('abort', onOuter);
  }
  if (options.signal?.aborted) {
    return failure(new ModelError('aborted', 'The request was cancelled.', HINTS.aborted), models);
  }

  // Unanswered checks keep what an earlier probe established, and are listed as uncertain so the
  // app never tells the learner "this model cannot…" on the strength of a dropped connection.
  const confirmed: ConfirmedCapabilities = { ...previous };
  const uncertain: CapabilityKey[] = [];
  const settle = (key: CapabilityKey | 'streaming', outcome: Outcome | undefined): boolean => {
    if (outcome?.known) {
      confirmed[key] = outcome.value;
      return outcome.value;
    }
    if (key !== 'streaming') uncertain.push(key);
    return previous[key] ?? false;
  };
  const capabilities: ModelCapabilities = {
    jsonSchema: settle('jsonSchema', outcomes.jsonSchema),
    jsonMode: settle('jsonMode', outcomes.jsonMode),
    vision: settle('vision', outcomes.vision),
    streaming: settle('streaming', streaming),
    contextTokens:
      info.contextTokens ?? listed?.find((m) => m.id === connection.model)?.contextTokens,
    probedAt: now(),
  };
  if (uncertain.length > 0) capabilities.uncertain = uncertain;
  return { ok: true, capabilities, models, latencyMs, quirks: model.quirks(), confirmed };
}
