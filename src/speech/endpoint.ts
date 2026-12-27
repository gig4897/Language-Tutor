/**
 * The active model connection, as far as speech is concerned.
 *
 * Speech reuses the learner's own connection: if its preset declares speech models, the same
 * account serves `/audio/speech` and `/audio/transcriptions`, with no extra setup. Requests go
 * through `ActiveEndpoint.request`, so the secret never reaches this module.
 */
import type { LangCode } from '@/contracts/languages';
import type { ActiveEndpoint, ModelConnection, ModelHub, ProviderPreset } from '@/contracts/model';
import type { SpeechEnv } from './env';

export type SpeechService = 'tts' | 'stt';

/**
 * `ttsLanguages` (in the contract) limits a preset's speech model to some languages. The same
 * limit for transcription is not in the contract yet (see the speech team's change request);
 * it is read defensively so presets can start declaring it.
 */
type SpeechPreset = NonNullable<ProviderPreset['speech']> & { sttLanguages?: readonly string[] };

/**
 * Speech models named on the connection itself, for self-hosted servers whose preset cannot
 * know them. Also not in the contract yet; a connection that carries them wins over its preset.
 */
type SpeechConnection = NonNullable<ModelConnection['speech']> & {
  ttsModel?: string;
  ttsVoices?: string[];
  sttModel?: string;
};

export interface Serving {
  endpoint: ActiveEndpoint;
  model: string;
  /** Voice names for text-to-speech, when any are declared. */
  voices: string[];
}

/** The hub is asked again after this long, in case it changed something without telling us. */
const ENDPOINT_TTL_MS = 5000;

export class EndpointSource {
  private cached: Promise<ActiveEndpoint | null> | null = null;
  private cachedAt = 0;
  private readonly unsubscribe: () => void;
  private readonly listeners = new Set<() => void>();
  /** Connections whose server turned out not to serve a speech path (404/405/501) this session. */
  private readonly notServed = new Set<string>();

  constructor(
    private readonly modelHub: ModelHub,
    private readonly env: SpeechEnv,
  ) {
    this.unsubscribe = modelHub.subscribe(() => {
      this.cached = null;
      for (const listener of this.listeners) listener();
    });
  }

  /** The active endpoint, or null when nothing is connected (or the hub cannot say). */
  get(): Promise<ActiveEndpoint | null> {
    const now = this.env.now();
    if (!this.cached || now - this.cachedAt > ENDPOINT_TTL_MS) {
      const pending: Promise<ActiveEndpoint | null> = Promise.resolve()
        .then(() => this.modelHub.activeEndpoint())
        .catch(() => {
          if (this.cached === pending) this.cached = null;
          return null;
        });
      this.cached = pending;
      this.cachedAt = now;
    }
    return this.cached;
  }

  /** Ask the hub afresh next time (after an auth failure, say). */
  refresh(): void {
    this.cached = null;
  }

  /**
   * The endpoint and model to use for a speech service, or null if the active connection
   * cannot serve it right now: no connection, the preset declares no model for it (or not for
   * this language), the connection's own probe said no, the server refused the path earlier,
   * or we are offline (a server on this same machine is still reachable offline).
   */
  async serving(service: SpeechService, lang?: LangCode): Promise<Serving | null> {
    const endpoint = await this.get();
    if (!endpoint) return null;
    const preset: SpeechPreset | undefined = endpoint.preset?.speech;
    const own: SpeechConnection | undefined = endpoint.connection.speech;
    const model =
      service === 'tts' ? (own?.ttsModel ?? preset?.ttsModel) : (own?.sttModel ?? preset?.sttModel);
    if (!model) return null;
    const languages = service === 'tts' ? preset?.ttsLanguages : preset?.sttLanguages;
    if (lang && languages && !languages.includes(lang)) return null;
    if (own?.[service] === false) return null;
    if (this.notServed.has(`${service}:${endpoint.connection.id}`)) return null;
    if (!this.env.online() && endpoint.connection.reach !== 'loopback') return null;
    const voices = service === 'tts' ? (own?.ttsVoices ?? preset?.ttsVoices ?? []) : [];
    return { endpoint, model, voices };
  }

  /** Remember that this connection does not serve the path, and tell listeners status changed. */
  markNotServed(service: SpeechService, connectionId: string): void {
    this.notServed.add(`${service}:${connectionId}`);
    for (const listener of this.listeners) listener();
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    this.unsubscribe();
    this.listeners.clear();
  }
}
