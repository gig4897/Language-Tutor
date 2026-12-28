/**
 * Model harness — lets the app use any LLM the learner brings, straight from the browser.
 *
 * There is no central service: requests go from this device to the provider, to the learner's own
 * model server, or to the household's own server, which passes them on to its model. Keys stay in the device's encrypted vault. Inference never runs
 * inside the app.
 *
 * Other modules use `createModelHub()` (through the ModelHub contract) and, in tests,
 * `createScriptedModel()`.
 */
export { createModelHub } from './hub';
export type {
  ConnectionDraft,
  ConnectionTestDraft,
  LlmHub,
  ModelHubOptions,
  ProbeRunOptions,
} from './hub';

export { createTutorModel } from './adapter';
export { OpenAICompatibleModel, createOpenAICompatibleModel, toOpenAIMessages } from './openai';
export { AnthropicModel, createAnthropicModel, toAnthropicMessages } from './anthropic';
export { ANTHROPIC_VERSION } from './auth';
export type { AdapterConfig, AdapterConnection, ProbeableModel, Quirks } from './types';

export { PRESETS, PRESET_QUIRKS, findPreset, presetsFor, suggestLabel } from './presets';

export { createScriptedModel } from './scripted';
export type { ScriptedCall, ScriptedHandlers, ScriptedModel } from './scripted';

export { classifyReach, normalizeBaseUrl, createTransport } from './reach';
export type { Transport } from './reach';
export { HINTS, httpError, networkError, toModelError } from './errors';
export { probeConnection, listModels } from './probe';
export type { ProbeStep } from './probe';
export { createKeyVault } from './vault';
export type { KeyVault } from './vault';
export { createMemoryStorage, createIndexedDbStorage, openLlmStorage } from './storage';
export type { LlmStorage } from './storage';
export { OAUTH_CALLBACK_PATH, challengeFor, createVerifier, openRouterAuthUrl } from './pkce';
export { validateJsonText, extractJsonCandidates, toWireSchema } from './json';
