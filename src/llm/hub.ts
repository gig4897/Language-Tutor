/**
 * The model hub: connections the learner has made, which one is active, and a TutorModel for it.
 * Implements the ModelHub contract. Everything is device-local; nothing here is synced.
 */
import { ModelError } from '@/contracts/model';
import type {
  ActiveEndpoint,
  ConnectionTest,
  ModelConnection,
  ModelHub,
  ProviderPreset,
  TutorModel,
} from '@/contracts/model';
import { createTutorModel } from './adapter';
import { authHeaders } from './auth';
import { HINTS, NETWORK_HINTS, toModelError } from './errors';
import {
  OAUTH_CALLBACK_PATH,
  OAUTH_PENDING_TTL_MS,
  challengeFor,
  createVerifier,
  exchangeOpenRouterCode,
  openRouterAuthUrl,
} from './pkce';
import { findPreset, presetsFor, suggestLabel } from './presets';
import { confirmedFrom, listModels, probeConnection } from './probe';
import type { ConfirmedCapabilities, ProbeResult, ProbeStep, ProbeTimeouts } from './probe';
import { classifyReach, createTransport, joinUrl, normalizeBaseUrl } from './reach';
import type { Transport } from './reach';
import type { RetryOptions } from './retry';
import { DEFAULT_DB_NAME, openLlmStorage } from './storage';
import type { LlmStorage } from './storage';
import type { Quirks } from './types';
import { createKeyVault } from './vault';
import type { KeyVault } from './vault';

export interface ModelHubOptions {
  fetch?: typeof fetch;
  /** Origin of the app (defaults to location.origin): used for the OAuth callback and setup text. */
  origin?: string;
  /** Storage override (tests, scripts). Defaults to this module's own IndexedDB database. */
  storage?: LlmStorage;
  dbName?: string;
  /** Where to send the browser for sign-in (defaults to location.assign). */
  navigate?: (url: string) => void;
  /** Shown as the key's label in the learner's OpenRouter account. */
  appName?: string;
  transport?: Transport;
  now?: () => number;
  /**
   * Per-request time limits while testing a connection. By default they scale with where the
   * model lives: short for a cloud provider, long for a model on the learner's own machine.
   */
  probeTimeoutMs?: number | Partial<ProbeTimeouts>;
  /** Automatic retry of rate limits and provider hiccups (default: two more attempts). */
  retry?: RetryOptions;
  /**
   * Default false. When true, Anthropic connections opt into server-side refusal fallbacks, so a
   * declined request may be answered (and billed) by a different Claude model.
   */
  anthropicRefusalFallback?: boolean;
}

export type ConnectionDraft = Omit<ModelConnection, 'id' | 'createdAt' | 'hasKey'>;
export type ConnectionTestDraft = Omit<
  ModelConnection,
  'id' | 'createdAt' | 'hasKey' | 'capabilities'
>;

/** Optional extras for a connection test. */
export interface ProbeRunOptions {
  /** Called as each phase of the test starts, so the screen can say what it is waiting for. */
  onProgress?: (step: ProbeStep) => void;
  /** Cancels the test; it then resolves with an `aborted` error. */
  signal?: AbortSignal;
}

/**
 * The contract's ModelHub, with the optional third argument on `test` and second on `probe`
 * (progress and cancel) until the contract declares them.
 */
export interface LlmHub extends ModelHub {
  test(
    draft: ConnectionTestDraft,
    secret?: string,
    options?: ProbeRunOptions,
  ): Promise<ConnectionTest>;
  probe(id: string, options?: ProbeRunOptions): Promise<ConnectionTest>;
}

interface StoredConnection {
  connection: ModelConnection;
  quirks?: Quirks;
  /** The last definite answer per ability, so an unanswered re-test does not erase what is known. */
  confirmed?: ConfirmedCapabilities;
}

interface PendingOAuth {
  presetId: string;
  verifier: string;
  state: string;
  createdAt: number;
}

const ACTIVE = 'active';
const OAUTH = 'oauth';

function originOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).origin;
  } catch {
    return baseUrl;
  }
}

function randomId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  const bytes = c?.getRandomValues
    ? c.getRandomValues(new Uint8Array(16))
    : Uint8Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function createModelHub(options: ModelHubOptions = {}): LlmHub {
  const now = options.now ?? (() => Date.now());
  const storage = options.storage ?? openLlmStorage(options.dbName ?? DEFAULT_DB_NAME);
  const vault: KeyVault = createKeyVault(storage);
  const origin = options.origin ?? (typeof location !== 'undefined' ? location.origin : undefined);
  const transport = options.transport ?? createTransport({ fetch: options.fetch, origin });
  const listeners = new Set<() => void>();
  const models = new Map<string, { stamp: string; model: TutorModel }>();
  /** Probe results from test(), so the save() that follows keeps what was learned. */
  const probed = new Map<string, ProbeResult>();
  const oauthDone = new Map<string, Promise<ModelConnection | null>>();

  const channel =
    typeof BroadcastChannel === 'function'
      ? new BroadcastChannel(`${options.dbName ?? DEFAULT_DB_NAME}:changes`)
      : undefined;
  if (channel) {
    // Node keeps a process alive for an open channel; browsers have no unref.
    (channel as { unref?: () => void }).unref?.();
    channel.onmessage = () => {
      models.clear();
      for (const listener of [...listeners]) listener();
    };
  }

  function notify(): void {
    models.clear();
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        /* a listener must not break the hub */
      }
    }
    try {
      channel?.postMessage('changed');
    } catch {
      /* channel closed */
    }
  }

  const probeKey = (protocol: string, baseUrl: string, model: string) =>
    `${protocol}|${baseUrl}|${model}`;

  function speechOf(preset: ProviderPreset | null): ModelConnection['speech'] {
    if (!preset?.speech) return undefined;
    const { ttsModel, ttsVoices, sttModel } = preset.speech;
    const speech: NonNullable<ModelConnection['speech']> = { tts: !!ttsModel, stt: !!sttModel };
    if (ttsModel) speech.ttsModel = ttsModel;
    if (ttsVoices) speech.ttsVoices = [...ttsVoices];
    if (sttModel) speech.sttModel = sttModel;
    return speech;
  }

  /** Drop languages whose result was set to undefined (how a caller removes one). */
  function tidyFitness(fitness: ModelConnection['fitness']): ModelConnection['fitness'] {
    if (!fitness) return undefined;
    const kept = Object.fromEntries(Object.entries(fitness).filter(([, value]) => value));
    return Object.keys(kept).length > 0 ? kept : undefined;
  }

  /** What earlier tests of this exact model established, saved or from this session. */
  async function previousFor(
    protocol: string,
    baseUrl: string,
    model: string,
  ): Promise<ConfirmedCapabilities> {
    const remembered = probed.get(probeKey(protocol, baseUrl, model));
    if (remembered?.confirmed) return remembered.confirmed;
    const all = await storage.all<StoredConnection>('connections');
    const match = all.find(
      (s) =>
        s.connection.protocol === protocol &&
        s.connection.baseUrl === baseUrl &&
        s.connection.model === model,
    );
    return match ? (match.confirmed ?? confirmedFrom(match.connection.capabilities)) : {};
  }

  async function record(id: string): Promise<StoredConnection | undefined> {
    return storage.get<StoredConnection>('connections', id);
  }

  async function activeRecord(): Promise<StoredConnection | undefined> {
    const id = await storage.get<string>('meta', ACTIVE);
    return id ? record(id) : undefined;
  }

  /**
   * The connection's key, but only while the saved connection still points at the host the caller
   * is about to call: a key saved for a new address must not go out on a request for the old one.
   */
  async function keyFor(connection: ModelConnection): Promise<string | undefined> {
    const current = await record(connection.id);
    if (!current || originOf(current.connection.baseUrl) !== originOf(connection.baseUrl))
      return undefined;
    return vault.get(connection.id);
  }

  async function rememberQuirks(learnedOn: ModelConnection, quirks: Quirks): Promise<void> {
    const { id, baseUrl, model } = learnedOn;
    const current = await record(id);
    // A late lesson about the model this connection used before must not stick to the new one.
    if (current?.connection.baseUrl === baseUrl && current.connection.model === model)
      await storage.set('connections', id, { ...current, quirks });
  }

  function resolveDraft(draft: Partial<ConnectionDraft> & { preset: string }) {
    const preset = findPreset(draft.preset);
    const baseUrl = normalizeBaseUrl(draft.baseUrl || preset?.baseUrl || '');
    const protocol = draft.protocol ?? preset?.protocol ?? 'openai-compatible';
    return { preset, baseUrl, protocol, model: (draft.model ?? '').trim() };
  }

  async function write(
    id: string,
    draft: ConnectionDraft,
    secret: string | undefined,
    existing: StoredConnection | undefined,
  ): Promise<ModelConnection> {
    const { preset, baseUrl, protocol, model } = resolveDraft(draft);
    if (!baseUrl) {
      throw new ModelError(
        'network',
        'A server address is needed.',
        'Paste the address of your model server.',
      );
    }
    const remembered = probed.get(probeKey(protocol, baseUrl, model));
    const sameTarget =
      !!existing && existing.connection.baseUrl === baseUrl && existing.connection.model === model;
    // A key belongs to the host it was given for. At a new one, only a key supplied now is used,
    // and what was found out about the old one says nothing.
    const moved = !!existing && originOf(existing.connection.baseUrl) !== originOf(baseUrl);
    if (moved) {
      await vault.delete(id);
      const carried = (value: unknown, old: unknown) =>
        !!value && JSON.stringify(value) === JSON.stringify(old);
      draft = { ...draft };
      if (carried(draft.capabilities, existing.connection.capabilities))
        draft.capabilities = undefined;
      if (carried(draft.fitness, existing.connection.fitness)) draft.fitness = undefined;
    } else if (secret) {
      await vault.put(id, secret);
    }
    const connection: ModelConnection = {
      id,
      preset: draft.preset,
      protocol,
      baseUrl,
      model,
      label: draft.label?.trim() || suggestLabel(draft.preset, model, baseUrl),
      reach: classifyReach(baseUrl),
      hasKey: !!secret || (existing ? await vault.has(id) : false),
      capabilities:
        draft.capabilities ??
        remembered?.capabilities ??
        (sameTarget ? existing?.connection.capabilities : undefined),
      createdAt: existing?.connection.createdAt ?? now(),
      speech:
        draft.speech ?? (sameTarget ? existing?.connection.speech : undefined) ?? speechOf(preset),
    };
    // The per-language model check describes one model at one address: it is kept when that
    // same target is saved again, and dropped when either changes.
    const fitness = tidyFitness(
      draft.fitness ?? (sameTarget ? existing?.connection.fitness : undefined),
    );
    if (fitness) connection.fitness = fitness;
    const quirks = remembered?.quirks ?? (sameTarget ? existing?.quirks : undefined);
    const confirmed =
      remembered?.confirmed ??
      (sameTarget
        ? (existing?.confirmed ?? confirmedFrom(existing?.connection.capabilities))
        : undefined);
    await storage.set('connections', id, {
      connection,
      quirks,
      confirmed,
    } satisfies StoredConnection);
    // Stored only once the record names the new host, so the two never mismatch.
    if (moved && secret) await vault.put(id, secret);
    if (!(await storage.get<string>('meta', ACTIVE))) await storage.set('meta', ACTIVE, id);
    notify();
    return connection;
  }

  async function runProbe(
    draft: Partial<ConnectionDraft> & { preset: string },
    secret: string | undefined,
    run: ProbeRunOptions = {},
    quirks?: Quirks,
    previous?: ConfirmedCapabilities,
  ): Promise<ProbeResult> {
    const { preset, baseUrl, protocol, model } = resolveDraft(draft);
    if (!baseUrl) {
      return {
        ok: false,
        error: {
          code: 'network',
          message: 'A server address is needed.',
          hint: 'Paste the address of your model server.',
        },
      };
    }
    const needsKey =
      protocol === 'anthropic' || preset?.auth === 'key' || preset?.auth === 'oauth-pkce';
    if (needsKey && !secret) {
      return {
        ok: false,
        error: {
          code: 'auth',
          message: 'A key is needed for this provider.',
          hint: 'Paste your key, then try again.',
        },
      };
    }
    const reach = classifyReach(baseUrl);
    const selfHosted = preset?.selfHosted ?? reach !== 'public';
    if (!model) {
      // No model chosen yet: report what the endpoint serves so the learner can pick one.
      try {
        const listed = await listModels({
          protocol,
          baseUrl,
          secret,
          transport,
          endpoint: { preset: draft.preset, reach, selfHosted },
          signal: run.signal,
        });
        return {
          ok: false,
          models: listed.map((m) => m.id),
          error: {
            code: 'model-not-found',
            message: 'No model chosen yet.',
            hint: 'Pick a model from the list.',
          },
        };
      } catch (raw) {
        const err = toModelError(raw, {}, run.signal);
        return { ok: false, error: { code: err.code, message: err.message, hint: err.hint } };
      }
    }
    const result = await probeConnection({
      connection: {
        id: 'probe',
        preset: draft.preset,
        protocol,
        baseUrl,
        model,
        label: draft.label ?? model,
        reach,
      },
      secret,
      transport,
      selfHosted,
      suggested: preset?.models,
      quirks,
      retry: options.retry,
      timeoutMs: options.probeTimeoutMs,
      previous: previous ?? (await previousFor(protocol, baseUrl, model)),
      onProgress: run.onProgress,
      signal: run.signal,
      now,
    });
    if (result.ok) probed.set(probeKey(protocol, baseUrl, model), result);
    return result;
  }

  function publicResult(result: ProbeResult): ConnectionTest {
    const { quirks: _quirks, confirmed: _confirmed, ...test } = result;
    void _quirks;
    void _confirmed;
    return test;
  }

  function modelFor(stored: StoredConnection): TutorModel {
    const { connection } = stored;
    const stamp = JSON.stringify(connection);
    const cached = models.get(connection.id);
    if (cached && cached.stamp === stamp) return cached.model;
    const model = createTutorModel({
      connection,
      secret: () => keyFor(connection),
      expectsSecret: connection.hasKey,
      transport,
      selfHosted: findPreset(connection.preset)?.selfHosted ?? connection.reach !== 'public',
      quirks: stored.quirks,
      retry: options.retry,
      refusalFallback: options.anthropicRefusalFallback,
      onQuirks: (quirks) => {
        void rememberQuirks(connection, quirks).catch(() => undefined);
      },
    });
    models.set(connection.id, { stamp, model });
    return model;
  }

  const hub: LlmHub = {
    presets() {
      return presetsFor(origin);
    },

    async list() {
      const all = await storage.all<StoredConnection>('connections');
      return all.map((s) => s.connection).sort((a, b) => a.createdAt - b.createdAt);
    },

    async active() {
      const stored = await activeRecord();
      return stored ? modelFor(stored) : null;
    },

    async test(draft: ConnectionTestDraft, secret?: string, run?: ProbeRunOptions) {
      return publicResult(await runProbe(draft, secret, run));
    },

    async save(draft: ConnectionDraft, secret?: string) {
      const givenId = (draft as { id?: unknown }).id;
      const existing = typeof givenId === 'string' ? await record(givenId) : undefined;
      return write(existing ? existing.connection.id : randomId(), draft, secret, existing);
    },

    async update(id, patch, secret) {
      const existing = await record(id);
      if (!existing)
        throw new ModelError(
          'unknown',
          'That connection no longer exists.',
          'Connect the model again.',
        );
      const {
        id: _id,
        createdAt: _createdAt,
        hasKey: _hasKey,
        capabilities,
        ...rest
      } = existing.connection;
      void _id;
      void _createdAt;
      void _hasKey;
      const next: ConnectionDraft = { ...rest, ...patch };
      const target = resolveDraft(next);
      const unchanged =
        target.baseUrl === existing.connection.baseUrl &&
        target.model === existing.connection.model;
      if (patch.capabilities === undefined && unchanged) next.capabilities = capabilities;
      // Model-check results are patched per language (a check of one language must not erase
      // another's); they describe the old model, so they go when the model or address changes.
      next.fitness = unchanged
        ? { ...existing.connection.fitness, ...patch.fitness }
        : patch.fitness;
      if (!unchanged && patch.speech === undefined) next.speech = undefined;
      return write(id, next, secret, existing);
    },

    async probe(id, run?: ProbeRunOptions) {
      const existing = await record(id);
      if (!existing) {
        return {
          ok: false,
          error: {
            code: 'unknown',
            message: 'That connection no longer exists.',
            hint: 'Connect the model again.',
          },
        };
      }
      const secret = await keyFor(existing.connection);
      if (existing.connection.hasKey && !secret) {
        return {
          ok: false,
          error: {
            code: 'auth',
            message: 'No key is stored on this device for this connection.',
            hint: NETWORK_HINTS.keyMissing,
          },
        };
      }
      const result = await runProbe(
        existing.connection,
        secret,
        run,
        existing.quirks,
        existing.confirmed ?? confirmedFrom(existing.connection.capabilities),
      );
      // A test that failed outright (server unreachable, cancelled) changes nothing that is saved.
      if (result.ok && result.capabilities) {
        const fresh = await record(id);
        if (
          fresh?.connection.baseUrl === existing.connection.baseUrl &&
          fresh.connection.model === existing.connection.model
        ) {
          await storage.set('connections', id, {
            connection: { ...fresh.connection, capabilities: result.capabilities },
            quirks: { ...fresh.quirks, ...result.quirks },
            confirmed: result.confirmed,
          } satisfies StoredConnection);
          notify();
        }
      }
      return publicResult(result);
    },

    async setActive(id) {
      if (!(await record(id)))
        throw new ModelError(
          'unknown',
          'That connection no longer exists.',
          'Connect the model again.',
        );
      await storage.set('meta', ACTIVE, id);
      notify();
    },

    async remove(id) {
      await storage.delete('connections', id);
      await vault.delete(id);
      if ((await storage.get<string>('meta', ACTIVE)) === id) {
        const rest = await hub.list();
        const next = rest[rest.length - 1];
        if (next) await storage.set('meta', ACTIVE, next.id);
        else await storage.delete('meta', ACTIVE);
      }
      notify();
    },

    async beginOAuth(presetId) {
      const preset = findPreset(presetId);
      if (!preset || preset.auth !== 'oauth-pkce') {
        throw new ModelError(
          'unsupported',
          'This provider has no sign-in; paste a key instead.',
          HINTS.unsupported,
        );
      }
      if (!origin)
        throw new ModelError('unknown', 'Sign-in needs a browser window.', HINTS.unknown);
      const verifier = createVerifier();
      const state = createVerifier().slice(0, 22);
      const pending: PendingOAuth = { presetId, verifier, state, createdAt: now() };
      await storage.set('meta', OAUTH, pending);
      const url = openRouterAuthUrl({
        callbackUrl: `${origin.replace(/\/+$/, '')}${OAUTH_CALLBACK_PATH}`,
        challenge: await challengeFor(verifier),
        state,
        keyLabel: options.appName,
      });
      const navigate = options.navigate ?? ((target: string) => location.assign(target));
      navigate(url);
    },

    completeOAuth(url) {
      let params: URLSearchParams;
      try {
        params = new URL(url, origin ?? 'http://localhost').searchParams;
      } catch {
        return Promise.resolve(null);
      }
      const code = params.get('code');
      if (!code) return Promise.resolve(null);
      // The callback screen can mount twice; the code can only be spent once.
      let done = oauthDone.get(code);
      if (!done) {
        done = (async () => {
          const pending = await storage.get<PendingOAuth>('meta', OAUTH);
          const returned = params.get('state');
          if (
            !pending ||
            now() - pending.createdAt > OAUTH_PENDING_TTL_MS ||
            (returned !== null && returned !== pending.state)
          ) {
            throw new ModelError(
              'auth',
              'The sign-in could not be matched to this device.',
              'Start the sign-in again.',
            );
          }
          const key = await exchangeOpenRouterCode(transport, code, pending.verifier);
          await storage.delete('meta', OAUTH);
          const preset = findPreset(pending.presetId);
          const model = preset?.models[0] ?? '';
          const connection = await write(
            randomId(),
            {
              preset: pending.presetId,
              protocol: preset?.protocol ?? 'openai-compatible',
              baseUrl: preset?.baseUrl ?? 'https://openrouter.ai/api/v1',
              model,
              label: suggestLabel(pending.presetId, model, preset?.baseUrl ?? ''),
              reach: 'public',
            },
            key,
            undefined,
          );
          await storage.set('meta', ACTIVE, connection.id);
          notify();
          // Find out what the default model can do. A failure here (no credit yet) is not a failed sign-in.
          await hub.probe(connection.id).catch(() => undefined);
          return (await record(connection.id))?.connection ?? connection;
        })();
        oauthDone.set(code, done);
        done.catch(() => oauthDone.delete(code));
      }
      return done;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async activeEndpoint(): Promise<ActiveEndpoint | null> {
      const stored = await activeRecord();
      if (!stored) return null;
      const { connection } = stored;
      const preset = presetsFor(origin).find((p) => p.id === connection.preset) ?? null;
      const selfHosted = preset?.selfHosted ?? connection.reach !== 'public';
      return {
        connection,
        preset,
        async request(path, init = {}) {
          // joinUrl refuses absolute URLs and anything off the connection's host, so the key
          // cannot be sent anywhere else.
          const url = joinUrl(connection.baseUrl, path);
          const secret = await keyFor(connection);
          if (connection.hasKey && !secret) {
            throw new ModelError(
              'auth',
              'No key is stored on this device for this connection.',
              NETWORK_HINTS.keyMissing,
            );
          }
          const headers = new Headers(init.headers);
          for (const [name, value] of Object.entries(authHeaders(connection.protocol, secret)))
            headers.set(name, value);
          return transport.send(
            url,
            { ...init, headers },
            { preset: connection.preset, reach: connection.reach, selfHosted },
          );
        },
      };
    },
  };

  return hub;
}
