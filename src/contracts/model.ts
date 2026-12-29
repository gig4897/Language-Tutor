/**
 * The model harness contract: how the app talks to ANY LLM.
 *
 * The learner brings their own model. Three ways to connect, all through the same interface:
 *   • a cloud key (OpenAI, Anthropic, Gemini, OpenRouter, Groq, Mistral, …) — the key is stored
 *     encrypted on this device only and requests go straight from the browser to the provider;
 *   • one-tap OpenRouter sign-in (OAuth PKCE) — no key to paste;
 *   • their own model server (Ollama, LM Studio, llama.cpp, vLLM…) at a URL they give us —
 *     typically an HTTPS address from Tailscale Serve or another tunnel so it also works from a
 *     phone, or http://localhost on a desktop browser.
 *
 * Inference never runs inside the app. Scheduling and scoring never depend on the model.
 */
import type { z } from 'zod';

export type ContentPart =
  | { type: 'text'; text: string }
  /** A data: URL (image/jpeg or image/png, base64). */
  | { type: 'image'; dataUrl: string };

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ContentPart[];
}

export interface GenerateOptions {
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  /**
   * Called once when generation ends normally. `truncated` is true when the provider stopped
   * because the token limit was reached (the text may end mid-sentence or mid-word) — callers
   * that show the text to a learner must not present a truncated line as complete.
   */
  onFinish?: (info: { truncated: boolean }) => void;
}

export interface GenerateObjectOptions<T> extends GenerateOptions {
  /** Zod schema the result must satisfy. */
  schema: z.ZodType<T>;
  /** Short identifier for the schema (used as the JSON-schema name). */
  schemaName: string;
  /** Extra repair attempts after a validation failure (default 1). */
  repairs?: number;
}

/** What a connected model can do, discovered by probing — never assumed from its name. */
export interface ModelCapabilities {
  /** Honours a JSON schema natively (structured outputs). */
  jsonSchema: boolean;
  /** Has a JSON mode (valid JSON, no schema guarantee). */
  jsonMode: boolean;
  /** Accepts image input. */
  vision: boolean;
  streaming: boolean;
  /** Context window in tokens, if the provider reports it. */
  contextTokens?: number;
  probedAt: number;
  /**
   * Capabilities whose test did not get an answer (server dropped, timed out). They are
   * reported false above but are NOT known to be absent: retry the probe before telling the
   * learner the model cannot do them.
   */
  uncertain?: Array<'jsonSchema' | 'jsonMode' | 'vision'>;
}

export interface TutorModel {
  readonly connectionId: string;
  /** e.g. "Claude Sonnet via Anthropic" or "llama3.3 on my-server". */
  readonly label: string;
  readonly capabilities: ModelCapabilities;
  generateText(options: GenerateOptions): Promise<string>;
  streamText(options: GenerateOptions): AsyncIterable<string>;
  /**
   * Structured output with a degradation ladder: native JSON schema → JSON mode → plain prompt,
   * each validated with the Zod schema and repaired once on failure. Throws ModelError
   * ('bad-output') if the model cannot produce a valid object.
   */
  generateObject<T>(options: GenerateObjectOptions<T>): Promise<T>;
}

export type ModelErrorCode =
  | 'auth' // key missing/invalid
  | 'quota' // rate limit or out of credit
  | 'network' // unreachable, CORS, mixed content, offline
  | 'permission' // browser local-network permission denied
  | 'model-not-found'
  | 'context-length'
  | 'bad-output' // could not produce valid structured output
  | 'unsupported' // capability missing (e.g. vision)
  | 'refused' // the model declined to answer
  | 'unavailable' // provider is down or overloaded (after retries)
  | 'aborted'
  | 'unknown';

export class ModelError extends Error {
  constructor(
    public readonly code: ModelErrorCode,
    message: string,
    /** A plain-language next step for the learner. */
    public readonly hint?: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'ModelError';
  }
}

/** Wire protocols we speak. Almost everything is OpenAI-compatible; Anthropic is native. */
export type ModelProtocol = 'openai-compatible' | 'anthropic';

/** Where the endpoint lives, which decides how the browser is allowed to reach it. */
export type EndpointReach =
  | 'public' // ordinary internet host over HTTPS
  | 'loopback' // http://localhost / 127.0.0.1 (desktop only, behind a browser permission prompt)
  | 'private'; // LAN / tailnet address

/** A saved connection. The secret itself is held in the key vault, never in this record. */
export interface ModelConnection {
  id: string;
  /** Provider preset id ('openai', 'anthropic', 'openrouter', 'ollama', 'custom', …). */
  preset: string;
  protocol: ModelProtocol;
  baseUrl: string;
  model: string;
  label: string;
  reach: EndpointReach;
  /** Whether a secret is stored in the vault for this connection. */
  hasKey: boolean;
  capabilities?: ModelCapabilities;
  createdAt: number;
  /** Speech endpoints this same account can serve (auto-detected), so no extra setup is needed. */
  speech?: { tts: boolean; stt: boolean; ttsModel?: string; ttsVoices?: string[]; sttModel?: string };
  /**
   * How well this model did on the per-language qualification exam (src/qualify), keyed by
   * language code. Missing = not yet checked for that language.
   */
  fitness?: Partial<Record<string, ModelFitness>>;
}

/** Result of the in-app model check for one language. */
export interface ModelFitness {
  /** good = fit to tutor this language; marginal = usable, expect mistakes; poor = not recommended. */
  verdict: 'good' | 'marginal' | 'poor';
  /** Overall exam score 0..1. */
  score: number;
  /** Section scores 0..1 (e.g. structure, grammar, vocabulary, script, constraint, conduct). */
  sections: Record<string, number>;
  /** Plain-language notes for the learner ("Often mixes scripts", "Slow: 3 words/sec"). */
  notes: string[];
  examVersion: string;
  checkedAt: number;
}

export interface ProviderPreset {
  id: string;
  name: string;
  protocol: ModelProtocol;
  baseUrl: string;
  /** How the learner authenticates. */
  auth: 'key' | 'oauth-pkce' | 'none' | 'optional-key';
  /** Sensible default model + a few good alternatives, best first. */
  models: string[];
  /** Where to get a key. */
  keyUrl?: string;
  /** One-line plain-English description shown on the connect screen. */
  blurb: string;
  /** True for self-hosted servers (Ollama, LM Studio, llama.cpp, custom). */
  selfHosted: boolean;
  /** Setup steps: allowed origins and an HTTPS tunnel for one's own server, or how to get a key. */
  setup?: string[];
  /** The address holds an account id the learner copies from the provider: `{account}` in `baseUrl`. */
  account?: { label: string; hint: string; /** What an id looks like (a regular expression). */ pattern: string };
  /**
   * The provider refuses requests from web pages, so whatever served the app passes them on.
   * Offered only where that happens (`ServerInfo.relays` names this preset).
   */
  needsRelay?: boolean;
  /** Speech models this provider serves on the same key (OpenAI-compatible audio endpoints). */
  speech?: {
    ttsModel?: string;
    ttsVoices?: string[];
    /** Language codes the TTS model can speak; absent = assume all. */
    ttsLanguages?: string[];
    sttModel?: string;
    /** Language codes the STT model can transcribe; absent = assume all. */
    sttLanguages?: string[];
  };
}

/** Result of testing a connection before saving it. */
export interface ConnectionTest {
  ok: boolean;
  capabilities?: ModelCapabilities;
  /** Models the endpoint reports, if it lists them. */
  models?: string[];
  error?: { code: ModelErrorCode; message: string; hint?: string };
  /** Round-trip time of a tiny completion, ms. */
  latencyMs?: number;
}

/** Progress and cancellation for a connection test or capability probe. */
export interface ProbeRunOptions {
  /** Called as each step starts: listing models, a first reply, structured output, images. */
  onProgress?: (step: 'models' | 'reply' | 'json' | 'vision') => void;
  signal?: AbortSignal;
}

/** The connection manager the UI talks to. Implemented in src/llm. */
export interface ModelHub {
  presets(): ProviderPreset[];
  list(): Promise<ModelConnection[]>;
  active(): Promise<TutorModel | null>;
  test(
    draft: Omit<ModelConnection, 'id' | 'createdAt' | 'hasKey' | 'capabilities'>,
    secret?: string,
    options?: ProbeRunOptions,
  ): Promise<ConnectionTest>;
  save(draft: Omit<ModelConnection, 'id' | 'createdAt' | 'hasKey'>, secret?: string): Promise<ModelConnection>;
  /** Change a saved connection (e.g. pick another model); pass `secret` to replace the key. */
  update(
    id: string,
    patch: Partial<Omit<ModelConnection, 'id' | 'createdAt' | 'hasKey'>>,
    secret?: string,
  ): Promise<ModelConnection>;
  /** Re-run the capability probe on a saved connection and store the result. */
  probe(id: string, options?: ProbeRunOptions): Promise<ConnectionTest>;
  setActive(id: string): Promise<void>;
  remove(id: string): Promise<void>;
  /** Begin OpenRouter sign-in; resolves after redirect back with a saved connection. */
  beginOAuth(presetId: string): Promise<void>;
  completeOAuth(url: string): Promise<ModelConnection | null>;
  /** Fires when the active connection changes. */
  subscribe(listener: () => void): () => void;
  /**
   * For sibling services (speech) that call other endpoints of the same account: an authorised
   * request function bound to the active connection. The secret itself never leaves src/llm.
   * `path` is relative to the connection's base URL, e.g. "/audio/speech".
   */
  activeEndpoint(): Promise<ActiveEndpoint | null>;
}

export interface ActiveEndpoint {
  connection: ModelConnection;
  preset: ProviderPreset | null;
  request(path: string, init?: RequestInit): Promise<Response>;
}
