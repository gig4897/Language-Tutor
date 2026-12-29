/**
 * Internal types shared inside src/llm. Nothing here is part of the app-wide contract.
 */
import type {
  EndpointReach,
  ModelCapabilities,
  ModelProtocol,
  TutorModel,
  GenerateObjectOptions,
  GenerateOptions,
} from '@/contracts/model';
import type { ObjectMode } from './ladder';
import type { Transport } from './reach';
import type { RetryOptions } from './retry';

/**
 * Request-shape facts learned about an endpoint at run time (never guessed from a model name).
 * They are remembered with the connection so each quirk costs one failed request, once.
 */
export interface Quirks {
  /** Which field carries the output-token cap. */
  tokenParam?: 'max_tokens' | 'max_completion_tokens';
  /** The endpoint rejects a temperature other than its default. */
  noTemperature?: boolean;
  /** Reasoning effort to ask for on every call; null once the endpoint has rejected it. */
  reasoningEffort?: string | null;
  /**
   * Turn thinking off through the chat template (`chat_template_kwargs.enable_thinking`), which
   * is where vLLM-style servers keep that switch; null once the endpoint has rejected it.
   */
  templateThinking?: false | null;
  /** The model spends output tokens on hidden reasoning, so token caps need headroom. */
  headroom?: boolean;
  /** `response_format: json_schema` / `output_config.format` was rejected. */
  noJsonSchema?: boolean;
  /** `response_format: json_object` was rejected. */
  noJsonMode?: boolean;
  /** Structured output starts at this rung: the ones above it failed where this one worked. */
  objectStart?: ObjectMode;
  /** Anthropic: the optional request extras (effort, fallbacks, caching) were rejected together. */
  plain?: boolean;
}

/** What an adapter needs to know about a connection. */
export interface AdapterConnection {
  id: string;
  preset: string;
  protocol: ModelProtocol;
  baseUrl: string;
  model: string;
  label: string;
  reach?: EndpointReach;
  capabilities?: ModelCapabilities;
}

export type SecretSource =
  string | undefined | (() => string | undefined | Promise<string | undefined>);

export interface AdapterConfig {
  connection: AdapterConnection;
  /** The key, or a function that fetches it from the vault. Never stored on the adapter's public surface. */
  secret?: SecretSource;
  /** True when the connection is known to have a key in the vault (so a missing one is an error). */
  expectsSecret?: boolean;
  fetch?: typeof fetch;
  /** Origin of the app page; used only to word network hints. */
  origin?: string;
  transport?: Transport;
  selfHosted?: boolean;
  /** Automatic retry of rate limits and provider hiccups (default: two more attempts). */
  retry?: RetryOptions;
  /**
   * Anthropic only, default false: let Anthropic answer a declined request with its recommended
   * fallback model (server-side `fallbacks: "default"`, beta), billed at that model's rate.
   */
  refusalFallback?: boolean;
  quirks?: Quirks;
  /** Called whenever a quirk is learned, so the hub can persist it. */
  onQuirks?: (quirks: Quirks) => void;
}

/** A TutorModel plus the single-rung entry point the capability probe uses. */
export interface ProbeableModel extends TutorModel {
  /** One rung, no repair, no fallback. Throws if the rung fails. */
  tryMode<T>(mode: ObjectMode, options: GenerateObjectOptions<T>): Promise<T>;
  /** Request-shape facts learned so far. */
  quirks(): Quirks;
}

export type CapabilityKey = 'jsonSchema' | 'jsonMode' | 'vision';

/**
 * Whether a request that needs this capability should be attempted. False only when a probe got
 * an answer showing the capability is absent — not when the connection was never probed, and not
 * when the probe's question went unanswered (`uncertain`).
 */
export function mayHave(capabilities: ModelCapabilities, key: CapabilityKey): boolean {
  return (
    capabilities.probedAt === 0 || capabilities[key] || !!capabilities.uncertain?.includes(key)
  );
}

/** Capabilities reported before a connection has been probed: probedAt 0 means "not known yet". */
export const UNPROBED: ModelCapabilities = {
  jsonSchema: true,
  jsonMode: true,
  vision: false,
  streaming: true,
  probedAt: 0,
};

/**
 * Tell the caller a generation ended normally, and whether the token limit cut it short. Called
 * once per generation, after its last text; never after an error or a cancel.
 */
export function reportFinish(
  options: Pick<GenerateOptions, 'onFinish' | 'signal'>,
  truncated: boolean,
): void {
  if (options.signal?.aborted) return;
  try {
    options.onFinish?.({ truncated });
  } catch {
    /* a listener must not break the call */
  }
}

export async function resolveSecret(source: SecretSource): Promise<string | undefined> {
  const value = typeof source === 'function' ? await source() : source;
  return value || undefined;
}
