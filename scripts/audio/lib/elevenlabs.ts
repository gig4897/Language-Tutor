/**
 * The two ElevenLabs calls the recorder makes: text → speech and (for the round-trip check)
 * speech → text. `fetch` is injected so the tests never touch the network, and the key is never
 * handled here: the sandbox proxy swaps the placeholder header value for the real one.
 */
import { API_BASE, OUTPUT_FORMAT, PROXY_KEY_PLACEHOLDER } from './config';
import type { VoiceSettings } from './config';

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface SpeechRequest {
  voiceId: string;
  model: string;
  text: string;
  languageCode?: string | null;
  settings?: VoiceSettings;
  seed?: number;
  previousText?: string;
  nextText?: string;
  /** 'off' stops the service rewriting numerals and abbreviations. */
  normalization?: 'auto' | 'on' | 'off';
}

export interface SpeechResult {
  audio: Buffer;
  /** Credits charged, from the `character-cost` header (0 if absent). */
  credits: number;
  requestId: string | null;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string,
  ) {
    super(`ElevenLabs answered ${status}: ${detail}`);
    this.name = 'ApiError';
  }
  /** Worth trying again later (rate limit, overload, server error). */
  get transient(): boolean {
    return this.status === 429 || this.status === 409 || this.status >= 500;
  }
}

export function speechBody(request: SpeechRequest): Record<string, unknown> {
  const body: Record<string, unknown> = { text: request.text, model_id: request.model };
  if (request.languageCode) body.language_code = request.languageCode;
  if (request.settings) body.voice_settings = request.settings;
  if (request.seed !== undefined) body.seed = request.seed;
  if (request.previousText) body.previous_text = request.previousText;
  if (request.nextText) body.next_text = request.nextText;
  if (request.normalization) body.apply_text_normalization = request.normalization;
  return body;
}

async function failure(response: Response): Promise<ApiError> {
  let detail = '';
  try {
    detail = (await response.text()).slice(0, 300);
  } catch {
    /* no body */
  }
  return new ApiError(response.status, detail);
}

export async function synthesize(fetchImpl: FetchLike, request: SpeechRequest): Promise<SpeechResult> {
  const response = await fetchImpl(
    `${API_BASE}/text-to-speech/${encodeURIComponent(request.voiceId)}?output_format=${OUTPUT_FORMAT}`,
    {
      method: 'POST',
      headers: { 'xi-api-key': PROXY_KEY_PLACEHOLDER, 'content-type': 'application/json', accept: 'audio/mpeg' },
      body: JSON.stringify(speechBody(request)),
    },
  );
  if (!response.ok) throw await failure(response);
  const audio = Buffer.from(await response.arrayBuffer());
  if (audio.length === 0) throw new ApiError(response.status, 'empty audio');
  return {
    audio,
    credits: Number(response.headers.get('character-cost') ?? 0) || 0,
    requestId: response.headers.get('request-id'),
  };
}

export interface TranscriptWord {
  text: string;
  start: number;
  end: number;
  type?: string;
  logprob?: number;
}

export interface TranscriptResult {
  text: string;
  languageCode: string | null;
  languageProbability: number | null;
  words: TranscriptWord[];
  seconds: number;
}

/** ISO 639-1 → the 639-3 codes Scribe answers with (and accepts). */
export const STT_LANGUAGE: Record<string, string> = {
  zh: 'zho',
  hi: 'hin',
  es: 'spa',
  ar: 'ara',
  fr: 'fra',
  bn: 'ben',
  pt: 'por',
};

export async function transcribe(
  fetchImpl: FetchLike,
  audio: Buffer,
  options: { model: string; languageCode?: string | null; fileName?: string },
): Promise<TranscriptResult> {
  const form = new FormData();
  form.set('model_id', options.model);
  if (options.languageCode) form.set('language_code', options.languageCode);
  form.set('tag_audio_events', 'false');
  form.set('file', new Blob([new Uint8Array(audio)], { type: 'audio/mpeg' }), options.fileName ?? 'clip.mp3');
  const response = await fetchImpl(`${API_BASE}/speech-to-text`, {
    method: 'POST',
    headers: { 'xi-api-key': PROXY_KEY_PLACEHOLDER },
    body: form,
  });
  if (!response.ok) throw await failure(response);
  const json = (await response.json()) as {
    text?: string;
    language_code?: string;
    language_probability?: number;
    words?: TranscriptWord[];
    audio_duration_secs?: number;
  };
  return {
    text: json.text ?? '',
    languageCode: json.language_code ?? null,
    languageProbability: json.language_probability ?? null,
    words: (json.words ?? []).filter((w) => w.type === undefined || w.type === 'word'),
    seconds: json.audio_duration_secs ?? 0,
  };
}

/** Retry transient failures with a growing pause. Each attempt is passed its number (0-based). */
export async function withRetries<T>(
  run: (attempt: number) => Promise<T>,
  options: { attempts?: number; baseMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<T> {
  const attempts = options.attempts ?? 4;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  let last: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await run(attempt);
    } catch (error) {
      last = error;
      const transient = error instanceof ApiError ? error.transient : error instanceof TypeError;
      if (!transient || attempt === attempts - 1) throw error;
      await sleep((options.baseMs ?? 1500) * 2 ** attempt);
    }
  }
  throw last;
}

/** Run `work` over `items`, at most `limit` at a time, in order of arrival. */
export async function pool<T, R>(items: readonly T[], limit: number, work: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const runner = async () => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      results[index] = await work(items[index] as T, index);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, runner));
  return results;
}
