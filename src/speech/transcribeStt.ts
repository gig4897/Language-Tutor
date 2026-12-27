/**
 * Listening by recording the learner and sending the audio to the connected provider's
 * transcription endpoint (OpenAI-compatible `/audio/transcriptions`).
 *
 * This is the primary path because it works everywhere a microphone does — including
 * installed iOS web apps, where the browser's own recognition cannot be relied on.
 */
import { SpeechError } from '@/contracts/speech';
import type { LangCode } from '@/contracts/languages';
import type { ModelHub } from '@/contracts/model';
import type {
  ListeningSession,
  ListenOptions,
  SttProvider,
  Transcript,
  TranscriptWord,
} from '@/contracts/speech';
import { EndpointSource } from './endpoint';
import type { Serving } from './endpoint';
import type { SpeechEnv } from './env';
import {
  aborted,
  HINTS,
  httpError,
  isNotServed,
  quiet,
  throwIfAborted,
  toSpeechError,
} from './errors';
import { extensionFor, MicCapture } from './recorder';
import type { CaptureResult } from './recorder';
import { SILENT_PEAK } from './turnDetector';

export const DEFAULT_SILENCE_MS = 1800;
export const DEFAULT_MAX_MS = 60_000;

/**
 * Request shapes for `/audio/transcriptions`, richest first. Servers differ in what they accept,
 * so each model family starts on the richest shape its documentation allows and steps down one
 * rung whenever the server rejects the request as malformed (400 / 415 / 422).
 *
 * Checked against provider documentation on 2026-12-27:
 *   - OpenAI `gpt-transcribe`: `languages[]` (not `language`; `zh-cn` for Mandarin), `keywords[]`,
 *     `prompt`, json only, `include[]=logprobs`;
 *   - Whisper family (OpenAI `whisper-1`, Groq, Together, self-hosted): `language`, `prompt`,
 *     `verbose_json` with `timestamp_granularities[]`;
 *   - OpenAI `gpt-4o-*-transcribe`: `language`, `prompt`, json with `include[]=logprobs`;
 *   - Mistral Voxtral: `language` only (no `prompt` or `response_format`).
 */
export type TranscriptionDetail =
  | 'multi' // languages[] + keywords[] + prompt, json with log-probabilities
  | 'langs' // languages[] only
  | 'words' // language + prompt, verbose_json with word and segment timestamps
  | 'logprobs' // language + prompt, json with log-probabilities
  | 'plain' // language + prompt, json
  | 'minimal' // language only
  | 'bare'; // file and model only — every server understands this

export function ladderFor(model: string): TranscriptionDetail[] {
  if (/whisper/i.test(model)) return ['words', 'plain', 'bare'];
  if (/^gpt-4o/i.test(model)) return ['logprobs', 'plain', 'bare'];
  if (/^gpt-.*transcribe/i.test(model)) return ['multi', 'langs', 'bare'];
  if (/voxtral/i.test(model)) return ['minimal', 'bare'];
  return ['plain', 'minimal', 'bare'];
}

/** Whisper writes Mandarin in Traditional characters unless nudged; the prompt sets the style. */
const PROMPT_LEAD: Partial<Record<LangCode, string>> = {
  zh: '以下是普通话的句子，使用简体中文。',
};
const HINT_SEPARATOR: Partial<Record<LangCode, string>> = { zh: '，', ar: '، ' };
const MAX_PROMPT_CHARS = 400;

/** `languages[]` takes regional codes for Chinese; mainland Mandarin is written in Simplified. */
const MULTI_LANGUAGE: Partial<Record<LangCode, string>> = { zh: 'zh-cn' };

/** Keywords must be single lines without angle brackets. */
function keywordSafe(hint: string): string {
  return hint.replace(/[<>\s]+/g, ' ').trim();
}

/** The caller's likely words: trimmed, without repeats, within a total length budget. */
function usableHints(
  hints: readonly string[] | undefined,
  budget: number,
  separatorLength: number,
): string[] {
  const seen = new Set<string>();
  const kept: string[] = [];
  let length = 0;
  for (const raw of hints ?? []) {
    const hint = raw.trim();
    if (!hint || seen.has(hint)) continue;
    if (length + hint.length + separatorLength > budget) break;
    seen.add(hint);
    kept.push(hint);
    length += hint.length + separatorLength;
  }
  return kept;
}

/** The recognition prompt: a style lead for some languages plus the caller's likely words. */
export function promptFor(
  lang: LangCode,
  hints: readonly string[] | undefined,
): string | undefined {
  const separator = HINT_SEPARATOR[lang] ?? ', ';
  const lead = PROMPT_LEAD[lang] ?? '';
  const prompt =
    lead + usableHints(hints, MAX_PROMPT_CHARS - lead.length, separator.length).join(separator);
  return prompt || undefined;
}

export function buildTranscriptionForm(input: {
  blob: Blob;
  filename: string;
  model: string;
  lang: LangCode;
  hints?: readonly string[];
  detail: TranscriptionDetail;
}): FormData {
  const { detail, lang, hints } = input;
  const form = new FormData();
  // A real File, so the name (whose extension tells the server the container) always travels.
  const file =
    typeof File === 'function'
      ? new File([input.blob], input.filename, { type: input.blob.type })
      : input.blob;
  form.append('file', file, input.filename);
  form.append('model', input.model);
  if (detail === 'bare') return form;

  // Our language codes are the ISO 639-1 codes these endpoints expect.
  if (detail === 'multi' || detail === 'langs') {
    form.append('languages[]', MULTI_LANGUAGE[lang] ?? lang);
  } else {
    form.append('language', lang);
  }
  if (detail === 'minimal' || detail === 'langs') return form;

  if (detail === 'multi') {
    // Likely words go in as keywords; the prompt only carries the writing-style lead.
    for (const keyword of usableHints(hints?.map(keywordSafe), MAX_PROMPT_CHARS, 0)) {
      form.append('keywords[]', keyword);
    }
    const lead = PROMPT_LEAD[lang];
    if (lead) form.append('prompt', lead);
  } else {
    const prompt = promptFor(lang, hints);
    if (prompt) form.append('prompt', prompt);
  }

  if (detail === 'words') {
    form.append('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'word');
    form.append('timestamp_granularities[]', 'segment');
  } else {
    form.append('response_format', 'json');
    if (detail === 'multi' || detail === 'logprobs') form.append('include[]', 'logprobs');
  }
  return form;
}

export interface ParsedTranscription {
  text: string;
  words?: TranscriptWord[];
  confidence?: number;
  durationMs?: number;
  /** The model itself judged the audio to contain no speech. */
  noSpeech: boolean;
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** Reads a transcription response: plain text, `json`, or Whisper's `verbose_json`. */
export function parseTranscription(body: unknown): ParsedTranscription {
  if (typeof body === 'string') return { text: body.trim(), noSpeech: false };
  if (!body || typeof body !== 'object') return { text: '', noSpeech: false };
  const data = body as Record<string, unknown>;
  const parsed: ParsedTranscription = {
    text: typeof data.text === 'string' ? data.text.trim() : '',
    noSpeech: false,
  };

  const duration = num(data.duration);
  if (duration !== undefined) parsed.durationMs = Math.round(duration * 1000);

  if (Array.isArray(data.words)) {
    const words: TranscriptWord[] = [];
    for (const entry of data.words as Array<Record<string, unknown>>) {
      const word = typeof entry?.word === 'string' ? entry.word.trim() : '';
      const start = num(entry?.start);
      const end = num(entry?.end);
      if (word && start !== undefined && end !== undefined) {
        words.push({ word, startMs: Math.round(start * 1000), endMs: Math.round(end * 1000) });
      }
    }
    if (words.length > 0) parsed.words = words;
  }

  if (Array.isArray(data.segments) && data.segments.length > 0) {
    let weighted = 0;
    let total = 0;
    let allSilent = true;
    for (const entry of data.segments as Array<Record<string, unknown>>) {
      const logprob = num(entry?.avg_logprob);
      const noSpeech = num(entry?.no_speech_prob);
      const weight = Math.max(0.05, (num(entry?.end) ?? 0) - (num(entry?.start) ?? 0));
      if (logprob !== undefined) {
        weighted += logprob * weight;
        total += weight;
      }
      // Whisper's own rule of thumb for "this segment is not speech".
      if (!(noSpeech !== undefined && noSpeech > 0.6 && logprob !== undefined && logprob < -1))
        allSilent = false;
    }
    if (total > 0) parsed.confidence = Math.min(1, Math.max(0, Math.exp(weighted / total)));
    parsed.noSpeech = allSilent;
  } else if (Array.isArray(data.logprobs) && data.logprobs.length > 0) {
    let sum = 0;
    let count = 0;
    for (const entry of data.logprobs as Array<Record<string, unknown>>) {
      const logprob = num(entry?.logprob);
      if (logprob !== undefined) {
        sum += logprob;
        count += 1;
      }
    }
    if (count > 0) parsed.confidence = Math.min(1, Math.max(0, Math.exp(sum / count)));
  }
  return parsed;
}

/** Speaking span and pause share from word timestamps, when the microphone level gave nothing. */
function timingFromWords(words: TranscriptWord[]): { durationMs: number; pauseRatio: number } {
  const first = words[0]!;
  const last = words[words.length - 1]!;
  const span = Math.max(0, last.endMs - first.startMs);
  let paused = 0;
  for (let i = 1; i < words.length; i += 1) {
    const gap = words[i]!.startMs - words[i - 1]!.endMs;
    if (gap > 250) paused += gap;
  }
  return { durationMs: span, pauseRatio: span > 0 ? Math.min(1, paused / span) : 0 };
}

/** Recordings smaller than this hold no usable audio (just a container header). */
const MIN_AUDIO_BYTES = 200;

export interface TranscribeSttDeps {
  endpoints: EndpointSource;
  env: SpeechEnv;
}

export class TranscribeStt implements SttProvider {
  readonly id = 'transcribe';
  readonly label = 'Record and transcribe';

  /** Per connection:model, the rung of the request ladder that last worked this session. */
  private readonly rungs = new Map<string, number>();

  constructor(private readonly deps: TranscribeSttDeps) {}

  async available(lang: LangCode): Promise<boolean> {
    const { env, endpoints } = this.deps;
    if (!env.getUserMedia || !env.Recorder) return false;
    return (await endpoints.serving('stt', lang)) !== null;
  }

  async listen(options: ListenOptions): Promise<ListeningSession> {
    const { env, endpoints } = this.deps;
    const { signal } = options;
    throwIfAborted(signal);
    const serving = await endpoints.serving('stt', options.lang);
    if (!serving || !env.getUserMedia || !env.Recorder) {
      throw new SpeechError(
        'no-recognizer',
        'No transcription endpoint is connected.',
        HINTS.noRecognizer,
      );
    }

    let resolveDone!: (transcript: Transcript) => void;
    let rejectDone!: (error: SpeechError) => void;
    const done = quiet(
      new Promise<Transcript>((resolve, reject) => {
        resolveDone = resolve;
        rejectDone = reject;
      }),
    );
    const request = new AbortController();
    let capture: MicCapture | null = null;
    let finishing = false;
    let cancelled = false;

    const finish = (): Promise<Transcript> => {
      const active = capture;
      if (finishing || cancelled || !active) return done;
      finishing = true;
      void (async () => {
        try {
          const recorded = await active.stop();
          if (cancelled) return;
          resolveDone(await this.transcribe(serving, recorded, options, request.signal));
        } catch (error) {
          rejectDone(cancelled ? aborted() : toSpeechError(error));
        }
      })();
      return done;
    };

    const cancel = (): void => {
      if (cancelled) return;
      cancelled = true;
      capture?.cancel();
      request.abort();
      rejectDone(aborted());
    };

    capture = await MicCapture.open(env, {
      silenceMs: options.silenceMs ?? DEFAULT_SILENCE_MS,
      maxMs: options.maxMs ?? DEFAULT_MAX_MS,
      onLevel: options.onLevel,
      onAutoEnd: () => void finish(),
    });
    if (signal?.aborted) {
      capture.cancel();
      throw aborted();
    }
    signal?.addEventListener('abort', cancel, { once: true });
    const detach = () => signal?.removeEventListener('abort', cancel);
    done.then(detach, detach);

    return { stop: finish, cancel, done };
  }

  private async transcribe(
    serving: Serving,
    recorded: CaptureResult,
    options: ListenOptions,
    signal: AbortSignal,
  ): Promise<Transcript> {
    const { blob, mimeType, wallMs, stats } = recorded;
    // A working microphone that picked up nothing: don't pay for a transcription of silence,
    // and don't risk the model inventing words for it.
    const silent = stats.measurable && !stats.heardSpeech && stats.peakRms < SILENT_PEAK;
    if (silent || blob.size < MIN_AUDIO_BYTES) return { text: '', durationMs: 0 };

    const parsed = await this.request(
      serving,
      blob,
      `speech.${extensionFor(mimeType)}`,
      options,
      signal,
    );
    const text = parsed.noSpeech ? '' : parsed.text;
    const transcript: Transcript = { text, durationMs: wallMs };
    if (parsed.confidence !== undefined && text) transcript.confidence = parsed.confidence;
    if (parsed.words && text) transcript.words = parsed.words;

    if (stats.heardSpeech) {
      transcript.durationMs = stats.speechSpanMs;
      transcript.pauseRatio = stats.pauseRatio;
    } else if (transcript.words) {
      Object.assign(transcript, timingFromWords(transcript.words));
    } else if (parsed.durationMs !== undefined) {
      transcript.durationMs = parsed.durationMs;
    }
    return transcript;
  }

  private async request(
    serving: Serving,
    blob: Blob,
    filename: string,
    options: ListenOptions,
    signal: AbortSignal,
  ): Promise<ParsedTranscription> {
    const { endpoint, model } = serving;
    const memo = `${endpoint.connection.id}:${model}`;
    const ladder = ladderFor(model);
    const send = async (detail: TranscriptionDetail): Promise<Response> => {
      try {
        // No Content-Type header: the browser must add the multipart boundary itself.
        return await endpoint.request('/audio/transcriptions', {
          method: 'POST',
          body: buildTranscriptionForm({
            blob,
            filename,
            model,
            lang: options.lang,
            hints: options.hints,
            detail,
          }),
          signal,
        });
      } catch (error) {
        throw signal.aborted ? aborted() : toSpeechError(error);
      }
    };

    // Start on the rung that worked last time for this connection and model.
    let rung = Math.min(this.rungs.get(memo) ?? 0, ladder.length - 1);
    let response = await send(ladder[rung]!);
    while (!response.ok && isMalformed(response.status) && rung < ladder.length - 1) {
      rung += 1;
      response = await send(ladder[rung]!);
    }
    if (!response.ok) {
      if (isNotServed(response.status))
        this.deps.endpoints.markNotServed('stt', endpoint.connection.id);
      // The key may have been replaced since we last asked the hub for the endpoint.
      if (response.status === 401 || response.status === 403) this.deps.endpoints.refresh();
      throw httpError(response.status, 'stt', options.lang);
    }
    this.rungs.set(memo, rung);
    const raw = await response.text();
    try {
      return parseTranscription(JSON.parse(raw));
    } catch {
      return parseTranscription(raw);
    }
  }
}

/** The server understood the request but not its shape: worth retrying with a simpler one. */
function isMalformed(status: number): boolean {
  return status === 400 || status === 415 || status === 422;
}

/** A standalone record-and-transcribe STT bound to the hub's active connection. */
export function createTranscribeStt(deps: { modelHub: ModelHub; env: SpeechEnv }): TranscribeStt {
  return new TranscribeStt({
    endpoints: new EndpointSource(deps.modelHub, deps.env),
    env: deps.env,
  });
}
