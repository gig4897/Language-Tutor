import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpeechError } from '@/contracts/speech';
import type { ProviderPreset } from '@/contracts/model';
import type { ListenOptions, Transcript } from '@/contracts/speech';
import { EndpointSource } from './endpoint';
import { HINTS } from './errors';
import { extensionFor, MIME_CANDIDATES, pickMimeType } from './recorder';
import {
  defaultRespond,
  fakeEnv,
  fakeModelHub,
  fakeRecorderClass,
  flush,
  OPENAI_PRESET,
  PLATFORMS,
  TEXT_ONLY_PRESET,
} from './testing/fakes';
import type { FakeEnv, FakeEnvOptions, FakeModelHub } from './testing/fakes';
import {
  buildTranscriptionForm,
  createTranscribeStt,
  ladderFor,
  parseTranscription,
  promptFor,
  TranscribeStt,
} from './transcribeStt';

const QUIET = 0.002;
const SPEECH = 0.2;

function setup(options: { preset?: ProviderPreset | null; env?: FakeEnvOptions } = {}) {
  const env = fakeEnv(options.env);
  const modelHub = fakeModelHub(options.preset === undefined ? OPENAI_PRESET : options.preset);
  const endpoints = new EndpointSource(modelHub, env);
  const stt = new TranscribeStt({ endpoints, env });
  return { env, modelHub, endpoints, stt };
}

const transcriptions = (modelHub: FakeModelHub) =>
  modelHub.requests.filter((r) => r.path === '/audio/transcriptions');
const formOf = (modelHub: FakeModelHub, index = -1) =>
  transcriptions(modelHub).at(index)?.init?.body as FormData;

/** Say something for `ms`, then go quiet. */
async function say(env: FakeEnv, ms: number) {
  env.graph.level = SPEECH;
  await vi.advanceTimersByTimeAsync(ms);
  env.graph.level = QUIET;
}

async function failure(promise: Promise<unknown>): Promise<SpeechError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(SpeechError);
  return error as SpeechError;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('recording format', () => {
  it('prefers WebM/Opus on Chromium and Firefox', () => {
    const chromium = fakeRecorderClass({
      supported: ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'],
    });
    expect(pickMimeType(chromium)).toBe('audio/webm;codecs=opus');
    const firefox = fakeRecorderClass({
      supported: ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus'],
    });
    expect(pickMimeType(firefox)).toBe('audio/webm;codecs=opus');
  });

  it('uses MP4/AAC on Safari, even where Safari also reports WebM', () => {
    const oldSafari = fakeRecorderClass({ supported: ['audio/mp4'] });
    expect(pickMimeType(oldSafari)).toBe('audio/mp4');
    const newSafari = fakeRecorderClass({
      supported: ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus'],
    });
    expect(pickMimeType(newSafari, true)).toBe('audio/mp4;codecs=mp4a.40.2');
    expect(pickMimeType(newSafari, false)).toBe('audio/webm;codecs=opus');
  });

  it('lets the browser choose when nothing on the list is supported or it cannot say', () => {
    expect(pickMimeType(fakeRecorderClass({ supported: [] }))).toBeUndefined();
    expect(pickMimeType({})).toBeUndefined();
    expect(
      pickMimeType({
        isTypeSupported: () => {
          throw new Error('boom');
        },
      }),
    ).toBeUndefined();
  });

  it('names the upload so the endpoint recognises the container', () => {
    expect(extensionFor('audio/webm;codecs=opus')).toBe('webm');
    expect(extensionFor('audio/mp4;codecs=mp4a.40.2')).toBe('mp4');
    expect(extensionFor('audio/ogg; codecs=opus')).toBe('ogg');
    expect(extensionFor('audio/wav')).toBe('wav');
    expect(extensionFor('')).toBe('webm');
    expect(MIME_CANDIDATES[0]).toBe('audio/webm;codecs=opus');
  });
});

describe('TranscribeStt availability', () => {
  it('needs a transcription model on the active connection', async () => {
    expect(await setup().stt.available('bn')).toBe(true);
    expect(await setup({ preset: null }).stt.available('bn')).toBe(false);
    expect(await setup({ preset: TEXT_ONLY_PRESET }).stt.available('bn')).toBe(false);
    expect(
      await setup({ preset: { ...OPENAI_PRESET, speech: { ttsModel: 'tts-1' } } }).stt.available(
        'bn',
      ),
    ).toBe(false);
  });

  it('needs a microphone API and a recorder', async () => {
    expect(await setup({ env: { without: ['mic'] } }).stt.available('es')).toBe(false);
    expect(await setup({ env: { without: ['recorder'] } }).stt.available('es')).toBe(false);
    // The level meter is optional.
    expect(await setup({ env: { without: ['audioContext'] } }).stt.available('es')).toBe(true);
  });

  it('respects the connection probe and connectivity', async () => {
    const { stt, modelHub, env } = setup();
    modelHub.connect(OPENAI_PRESET, { speech: { tts: true, stt: false } });
    expect(await stt.available('es')).toBe(false);
    modelHub.connect(OPENAI_PRESET);
    env.setOnline(false);
    expect(await stt.available('es')).toBe(false);
  });

  it('respects a preset that limits transcription to some languages', async () => {
    const preset = {
      ...OPENAI_PRESET,
      speech: { sttModel: 'whisper-1', sttLanguages: ['es', 'fr'] },
    };
    const { stt } = setup({ preset });
    expect(await stt.available('es')).toBe(true);
    expect(await stt.available('bn')).toBe(false);
  });

  it('refuses to listen without an endpoint, and says typing still works', async () => {
    const error = await failure(setup({ preset: null }).stt.listen({ lang: 'es' }));
    expect(error.code).toBe('no-recognizer');
    expect(error.hint).toBe(HINTS.noRecognizer);
  });
});

describe('TranscribeStt recording', () => {
  it('records in one piece with the chosen format and releases the microphone afterwards', async () => {
    const { stt, env } = setup();
    const session = await stt.listen({ lang: 'es' });
    const recorder = env.recorders.instances[0]!;
    expect(recorder.options).toEqual({
      mimeType: 'audio/webm;codecs=opus',
      audioBitsPerSecond: 48_000,
    });
    expect(recorder.startArgs).toEqual([undefined]); // no timeslice
    expect(recorder.state).toBe('recording');
    expect(env.streams[0]?.released).toBe(false);

    await say(env, 500);
    await session.stop();
    expect(recorder.state).toBe('inactive');
    expect(env.streams[0]?.released).toBe(true);
    expect(env.graph.closed).toBe(1);
  });

  it('records MP4 on iOS', async () => {
    const { stt, env, modelHub } = setup({
      env: {
        platform: PLATFORMS.iosStandalone,
        recorder: {
          supported: ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus'],
        },
      },
    });
    const session = await stt.listen({ lang: 'fr' });
    expect(env.recorders.instances[0]?.options?.mimeType).toBe('audio/mp4;codecs=mp4a.40.2');
    await say(env, 500);
    await session.stop();
    const file = formOf(modelHub).get('file') as File;
    expect(file.name).toBe('speech.mp4');
    expect(file.type).toBe('audio/mp4');
  });

  it('reports the live level', async () => {
    const { stt, env } = setup();
    const levels: number[] = [];
    const session = await stt.listen({ lang: 'es', onLevel: (level) => levels.push(level) });
    await vi.advanceTimersByTimeAsync(200);
    const quiet = Math.max(...levels);
    await say(env, 300);
    const loud = Math.max(...levels);
    expect(quiet).toBeLessThan(0.1);
    expect(loud).toBeGreaterThan(0.6);
    expect(loud).toBeLessThanOrEqual(1);
    await session.stop();
    expect(levels.at(-1)).toBe(0); // the animation is reset
  });

  it('ends the turn by itself after trailing silence', async () => {
    const { stt, env, modelHub } = setup();
    const session = await stt.listen({ lang: 'es', silenceMs: 1000 });
    let transcript: Transcript | null = null;
    void session.done.then((t) => {
      transcript = t;
    });

    await vi.advanceTimersByTimeAsync(4000); // thinking first: silence before speech never ends the turn
    expect(transcriptions(modelHub)).toHaveLength(0);
    await say(env, 1200);
    await vi.advanceTimersByTimeAsync(900);
    expect(transcriptions(modelHub)).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(300);
    expect(transcriptions(modelHub)).toHaveLength(1);
    expect(transcript).toMatchObject({ text: 'hola mundo' });
    expect(env.streams[0]?.released).toBe(true);
  });

  it('uses 1.8 s of silence by default', async () => {
    const { stt, env, modelHub } = setup();
    await stt.listen({ lang: 'es' });
    await say(env, 500);
    await vi.advanceTimersByTimeAsync(1700);
    expect(transcriptions(modelHub)).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(200);
    expect(transcriptions(modelHub)).toHaveLength(1);
  });

  it('stops at maxMs even if the learner is still talking', async () => {
    const { stt, env, modelHub } = setup();
    const session = await stt.listen({ lang: 'es', maxMs: 3000 });
    env.graph.level = SPEECH;
    await vi.advanceTimersByTimeAsync(2900);
    expect(transcriptions(modelHub)).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(200);
    expect((await session.done).text).toBe('hola mundo');
  });

  it('measures speaking time and pauses from the microphone level', async () => {
    const { stt, env } = setup();
    const session = await stt.listen({ lang: 'es', silenceMs: 5000 });
    await vi.advanceTimersByTimeAsync(1000); // leading silence
    await say(env, 1000);
    await vi.advanceTimersByTimeAsync(500); // a pause
    await say(env, 1000);
    await vi.advanceTimersByTimeAsync(700); // trailing silence
    const transcript = await session.stop();
    expect(transcript.durationMs).toBeGreaterThanOrEqual(2400);
    expect(transcript.durationMs).toBeLessThanOrEqual(2600);
    expect(transcript.pauseRatio).toBeGreaterThan(0.17);
    expect(transcript.pauseRatio).toBeLessThan(0.25);
  });

  it('does not send a recording of silence to the provider', async () => {
    const { stt, modelHub } = setup();
    const session = await stt.listen({ lang: 'es' });
    await vi.advanceTimersByTimeAsync(3000);
    expect(await session.stop()).toEqual({ text: '', durationMs: 0 });
    expect(transcriptions(modelHub)).toHaveLength(0);
  });

  it('still transcribes when the level meter is unavailable, and falls back to word timings', async () => {
    const { stt, modelHub } = setup({ env: { without: ['audioContext'] } });
    const session = await stt.listen({ lang: 'es' });
    await vi.advanceTimersByTimeAsync(2000);
    const transcript = await session.stop();
    expect(transcriptions(modelHub)).toHaveLength(1);
    // From the response's word timestamps: 0.2 s → 1.2 s, one 100 ms gap (not a pause).
    expect(transcript).toMatchObject({ text: 'hola mundo', durationMs: 1000, pauseRatio: 0 });
  });

  it('never auto-stops on a meter that reports nothing (suspended audio context)', async () => {
    const { stt, env, modelHub } = setup();
    env.graph.state = 'suspended';
    const session = await stt.listen({ lang: 'es', silenceMs: 500 });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(transcriptions(modelHub)).toHaveLength(0);
    const transcript = await session.stop();
    expect(transcriptions(modelHub)).toHaveLength(1); // not measurable → let the provider decide
    expect(transcript.text).toBe('hola mundo');
  });

  it('cancel() discards the audio, frees the microphone and rejects as aborted', async () => {
    const { stt, env, modelHub } = setup();
    const session = await stt.listen({ lang: 'es' });
    await say(env, 500);
    session.cancel();
    expect((await failure(session.done)).code).toBe('aborted');
    expect(env.streams[0]?.released).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(transcriptions(modelHub)).toHaveLength(0);
  });

  it('an abort signal cancels, before or during recording', async () => {
    const { stt, env } = setup();
    const before = new AbortController();
    before.abort();
    expect((await failure(stt.listen({ lang: 'es', signal: before.signal }))).code).toBe('aborted');
    expect(env.streams).toHaveLength(0);

    const during = new AbortController();
    const session = await stt.listen({ lang: 'es', signal: during.signal });
    during.abort();
    expect((await failure(session.done)).code).toBe('aborted');
    expect(env.streams[0]?.released).toBe(true);
  });

  it('cancelling while the transcription is in flight aborts the request', async () => {
    const { stt, env, modelHub } = setup();
    let seen: AbortSignal | null | undefined;
    modelHub.respond = (_path, init) => {
      seen = init?.signal;
      return new Promise(() => undefined);
    };
    const session = await stt.listen({ lang: 'es' });
    await say(env, 500);
    void session.stop();
    await flush();
    await vi.advanceTimersByTimeAsync(1);
    expect(seen?.aborted).toBe(false);
    session.cancel();
    expect(seen?.aborted).toBe(true);
    expect((await failure(session.done)).code).toBe('aborted');
  });

  it('stop() twice returns the same transcript and sends one request', async () => {
    const { stt, env, modelHub } = setup();
    const session = await stt.listen({ lang: 'es' });
    await say(env, 500);
    const [a, b] = await Promise.all([session.stop(), session.stop()]);
    expect(a).toBe(b);
    expect(await session.done).toBe(a);
    expect(transcriptions(modelHub)).toHaveLength(1);
  });
});

describe('TranscribeStt microphone errors', () => {
  it.each([
    ['NotAllowedError', 'mic-denied', HINTS.micDenied],
    ['SecurityError', 'mic-denied', HINTS.micDenied],
    ['NotFoundError', 'mic-unavailable', HINTS.micUnavailable],
    ['NotReadableError', 'mic-unavailable', HINTS.micUnavailable],
  ] as const)('maps %s to %s', async (name, code, hint) => {
    const { stt, env } = setup();
    env.micError = name;
    const error = await failure(stt.listen({ lang: 'es' }));
    expect(error.code).toBe(code);
    expect(error.hint).toBe(hint);
  });
});

describe('transcription request', () => {
  async function record(
    options: Partial<ListenOptions> = {},
    preset: ProviderPreset = OPENAI_PRESET,
  ) {
    const context = setup({ preset });
    const session = await context.stt.listen({ lang: 'es', ...options });
    await say(context.env, 500);
    const outcome = await session.stop().then(
      (transcript) => ({ transcript, error: null }),
      (error: unknown) => ({ transcript: null, error: error as SpeechError }),
    );
    return { ...context, ...outcome };
  }

  it('posts multipart form data to /audio/transcriptions with the language and word timestamps', async () => {
    const { modelHub, transcript } = await record({ lang: 'hi' });
    const [request] = transcriptions(modelHub);
    expect(request?.init?.method).toBe('POST');
    // No Content-Type header: the browser has to write the multipart boundary.
    expect(new Headers(request?.init?.headers).has('Content-Type')).toBe(false);
    expect(request?.init?.signal).toBeInstanceOf(AbortSignal);

    const form = formOf(modelHub);
    expect(form).toBeInstanceOf(FormData);
    const file = form.get('file') as File;
    expect(file.name).toBe('speech.webm');
    expect(file.type).toBe('audio/webm'); // codec parameter stripped
    expect(file.size).toBe(4000);
    expect(form.get('model')).toBe('whisper-1');
    expect(form.get('language')).toBe('hi');
    expect(form.get('response_format')).toBe('verbose_json');
    expect(form.getAll('timestamp_granularities[]')).toEqual(['word', 'segment']);
    expect(form.has('prompt')).toBe(false);

    expect(transcript?.text).toBe('hola mundo');
    expect(transcript?.words).toEqual([
      { word: 'hola', startMs: 200, endMs: 600 },
      { word: 'mundo', startMs: 700, endMs: 1200 },
    ]);
    expect(transcript?.confidence).toBeCloseTo(Math.exp(-0.2));
  });

  it('passes hints as the prompt', async () => {
    const { modelHub } = await record({
      lang: 'es',
      hints: ['¿Dónde está el baño?', ' baño ', '', 'baño'],
    });
    expect(formOf(modelHub).get('prompt')).toBe('¿Dónde está el baño?, baño');
  });

  it('asks gpt-4o transcription models for JSON with log-probabilities instead of verbose_json', async () => {
    const preset = { ...OPENAI_PRESET, speech: { sttModel: 'gpt-4o-mini-transcribe' } };
    const context = setup({ preset });
    context.modelHub.respond = () =>
      new Response(
        JSON.stringify({
          text: 'bonjour',
          logprobs: [
            { token: 'bon', logprob: -0.1 },
            { token: 'jour', logprob: -0.3 },
          ],
        }),
        { status: 200 },
      );
    const session = await context.stt.listen({ lang: 'fr' });
    await say(context.env, 500);
    const transcript = await session.stop();

    const form = formOf(context.modelHub);
    expect(form.get('model')).toBe('gpt-4o-mini-transcribe');
    expect(form.get('response_format')).toBe('json');
    expect(form.getAll('include[]')).toEqual(['logprobs']);
    expect(form.has('timestamp_granularities[]')).toBe(false);
    expect(transcript.text).toBe('bonjour');
    expect(transcript.confidence).toBeCloseTo(Math.exp(-0.2));
    expect(transcript.words).toBeUndefined();
  });

  it('sends OpenAI gpt-transcribe its own shape: languages[], keywords[], JSON with log-probabilities', async () => {
    const preset = { ...OPENAI_PRESET, speech: { sttModel: 'gpt-transcribe' } };
    const context = setup({ preset });
    context.modelHub.respond = () =>
      new Response(
        JSON.stringify({
          text: '你好',
          languages: [{ code: 'zh' }],
          logprobs: [{ token: '你好', logprob: -0.05 }],
          usage: { type: 'tokens', input_tokens: 14, output_tokens: 3, total_tokens: 17 },
        }),
        { status: 200 },
      );
    const session = await context.stt.listen({ lang: 'zh', hints: ['你好', '谢谢', 'a <b>\nc'] });
    await say(context.env, 500);
    const transcript = await session.stop();

    const form = formOf(context.modelHub);
    expect(form.get('model')).toBe('gpt-transcribe');
    expect(form.getAll('languages[]')).toEqual(['zh-cn']); // regional code: mainland Mandarin
    expect(form.has('language')).toBe(false); // the two must not be sent together
    expect(form.getAll('keywords[]')).toEqual(['你好', '谢谢', 'a b c']); // one line, no angle brackets
    expect(form.get('prompt')).toBe('以下是普通话的句子，使用简体中文。');
    expect(form.get('response_format')).toBe('json');
    expect(form.getAll('include[]')).toEqual(['logprobs']);
    expect(form.has('timestamp_granularities[]')).toBe(false);
    expect(transcript.text).toBe('你好');
    expect(transcript.confidence).toBeCloseTo(Math.exp(-0.05));
  });

  it('sends Mistral Voxtral only what it documents: file, model, language', async () => {
    const preset = { ...OPENAI_PRESET, speech: { sttModel: 'voxtral-mini-transcribe-3-1' } };
    const context = setup({ preset });
    context.modelHub.respond = () =>
      new Response(
        JSON.stringify({
          model: 'voxtral-mini-transcribe-3-1',
          text: 'bonjour',
          language: 'fr',
          segments: [
            { start: 0.1, end: 0.8, text: 'bonjour', score: 0.9, type: 'transcription_segment' },
          ],
        }),
        { status: 200 },
      );
    const session = await context.stt.listen({ lang: 'fr', hints: ['bonjour'] });
    await say(context.env, 500);
    const transcript = await session.stop();
    expect([...formOf(context.modelHub).keys()]).toEqual(['file', 'model', 'language']);
    expect(transcript.text).toBe('bonjour');
    expect(transcript.confidence).toBeUndefined();
  });

  it('steps down to a simpler request when the server rejects the shape, and remembers what worked', async () => {
    const context = setup();
    context.modelHub.respond = (_path, init) => {
      const form = init?.body as FormData;
      return form.get('response_format') === 'verbose_json'
        ? new Response('unsupported response_format', { status: 400 })
        : new Response(JSON.stringify({ text: 'olá' }), { status: 200 });
    };
    const first = await context.stt.listen({ lang: 'pt' });
    await say(context.env, 500);
    expect((await first.stop()).text).toBe('olá');
    expect(
      transcriptions(context.modelHub).map((r) =>
        (r.init?.body as FormData).get('response_format'),
      ),
    ).toEqual(['verbose_json', 'json']);
    expect(formOf(context.modelHub).has('timestamp_granularities[]')).toBe(false);
    expect(formOf(context.modelHub).get('language')).toBe('pt');

    const second = await context.stt.listen({ lang: 'pt' });
    await say(context.env, 500);
    await second.stop();
    expect(transcriptions(context.modelHub)).toHaveLength(3); // straight to the shape that worked
  });

  it('ends on the bare request (file and model) that every server accepts', async () => {
    const context = setup({ preset: { ...OPENAI_PRESET, speech: { sttModel: 'my-local-model' } } });
    context.modelHub.respond = (_path, init) => {
      const keys = [...(init?.body as FormData).keys()];
      return keys.length > 2
        ? new Response('unknown field', { status: 422 })
        : new Response(JSON.stringify({ text: 'hola' }), { status: 200 });
    };
    const session = await context.stt.listen({ lang: 'es', hints: ['hola'] });
    await say(context.env, 500);
    expect((await session.stop()).text).toBe('hola');
    expect(
      transcriptions(context.modelHub).map((r) => [...(r.init?.body as FormData).keys()]),
    ).toEqual([
      ['file', 'model', 'language', 'prompt', 'response_format'],
      ['file', 'model', 'language'],
      ['file', 'model'],
    ]);
  });

  it('does not remember a simpler shape after a failure that was not about the shape', async () => {
    const context = setup();
    context.modelHub.respond = () => new Response('audio too short', { status: 400 });
    const first = await context.stt.listen({ lang: 'es' });
    await say(context.env, 500);
    expect((await failure(first.stop())).code).toBe('unknown');
    expect(transcriptions(context.modelHub)).toHaveLength(3); // tried every rung, then gave up

    context.modelHub.respond = defaultRespond;
    const second = await context.stt.listen({ lang: 'es' });
    await say(context.env, 500);
    await second.stop();
    expect(formOf(context.modelHub).get('response_format')).toBe('verbose_json'); // back at the top
  });

  it('accepts a plain-text response', async () => {
    const context = setup();
    context.modelHub.respond = () => new Response('  مرحبا  ', { status: 200 });
    const session = await context.stt.listen({ lang: 'ar' });
    await say(context.env, 500);
    expect((await session.stop()).text).toBe('مرحبا');
  });

  it('returns nothing when the model itself says the audio had no speech', async () => {
    const context = setup();
    context.modelHub.respond = () =>
      new Response(
        JSON.stringify({
          text: 'Thank you for watching.',
          segments: [{ start: 0, end: 2, avg_logprob: -1.4, no_speech_prob: 0.9 }],
        }),
        { status: 200 },
      );
    const session = await context.stt.listen({ lang: 'es' });
    await say(context.env, 500);
    const transcript = await session.stop();
    expect(transcript.text).toBe('');
    expect(transcript.confidence).toBeUndefined();
  });

  it.each([
    [401, 'auth', HINTS.auth],
    [429, 'unknown', HINTS.busy],
    [503, 'network', HINTS.network],
  ] as const)('maps HTTP %i to %s', async (status, code, hint) => {
    const context = setup();
    context.modelHub.respond = () => new Response('nope', { status });
    const session = await context.stt.listen({ lang: 'es' });
    await say(context.env, 500);
    const error = await failure(session.stop());
    expect(error.code).toBe(code);
    expect(error.hint).toBe(hint);
  });

  it('treats 404 as "no transcription here" and stops offering it', async () => {
    const context = setup();
    context.modelHub.respond = () => new Response('not found', { status: 404 });
    const session = await context.stt.listen({ lang: 'es' });
    await say(context.env, 500);
    const error = await failure(session.stop());
    expect(error.code).toBe('no-recognizer');
    expect(await context.stt.available('es')).toBe(false);
  });

  it('maps an unreachable server to a network error', async () => {
    const context = setup();
    context.modelHub.respond = () => {
      throw new TypeError('Failed to fetch');
    };
    const session = await context.stt.listen({ lang: 'es' });
    await say(context.env, 500);
    expect((await failure(session.stop())).code).toBe('network');
  });
});

describe('request building blocks', () => {
  it('chooses the request ladder by model family', () => {
    expect(ladderFor('whisper-1')).toEqual(['words', 'plain', 'bare']);
    expect(ladderFor('whisper-large-v3')[0]).toBe('words');
    expect(ladderFor('openai/whisper-large-v3')[0]).toBe('words');
    expect(ladderFor('Systran/faster-whisper-small')[0]).toBe('words');
    expect(ladderFor('gpt-4o-mini-transcribe')).toEqual(['logprobs', 'plain', 'bare']);
    expect(ladderFor('gpt-transcribe')).toEqual(['multi', 'langs', 'bare']);
    expect(ladderFor('voxtral-mini-transcribe-3-1')).toEqual(['minimal', 'bare']);
    expect(ladderFor('something-else')).toEqual(['plain', 'minimal', 'bare']);
  });

  it('builds each request shape', () => {
    const blob = new Blob(['x'], { type: 'audio/webm' });
    const base = { blob, filename: 'speech.webm', model: 'm', lang: 'bn' as const };
    const keys = (
      detail: Parameters<typeof buildTranscriptionForm>[0]['detail'],
      hints?: string[],
    ) => [...new Set(buildTranscriptionForm({ ...base, detail, hints }).keys())];
    expect(keys('bare', ['x'])).toEqual(['file', 'model']);
    expect(keys('minimal', ['x'])).toEqual(['file', 'model', 'language']);
    expect(keys('plain')).toEqual(['file', 'model', 'language', 'response_format']);
    expect(keys('plain', ['x'])).toEqual([
      'file',
      'model',
      'language',
      'prompt',
      'response_format',
    ]);
    expect(keys('logprobs')).toEqual(['file', 'model', 'language', 'response_format', 'include[]']);
    expect(keys('words')).toEqual([
      'file',
      'model',
      'language',
      'response_format',
      'timestamp_granularities[]',
    ]);
    expect(keys('multi', ['x'])).toEqual([
      'file',
      'model',
      'languages[]',
      'keywords[]',
      'response_format',
      'include[]',
    ]);
    expect(keys('langs', ['x'])).toEqual(['file', 'model', 'languages[]']);
    expect(buildTranscriptionForm({ ...base, detail: 'langs' }).get('languages[]')).toBe('bn');

    const plain = buildTranscriptionForm({ ...base, detail: 'plain', hints: ['ভাত', 'মাছ'] });
    expect(plain.get('language')).toBe('bn');
    expect(plain.get('prompt')).toBe('ভাত, মাছ');
    expect(plain.get('response_format')).toBe('json');
  });

  it('nudges Mandarin towards Simplified characters and adds hints', () => {
    expect(promptFor('zh', undefined)).toBe('以下是普通话的句子，使用简体中文。');
    expect(promptFor('zh', ['你好', '谢谢'])).toBe('以下是普通话的句子，使用简体中文。你好，谢谢');
    expect(promptFor('es', undefined)).toBeUndefined();
    expect(promptFor('ar', ['مرحبا', 'شكرا'])).toBe('مرحبا، شكرا');
  });

  it('keeps the prompt short', () => {
    const hints = Array.from({ length: 200 }, (_, i) => `palabra${i}`);
    const prompt = promptFor('es', hints)!;
    expect(prompt.length).toBeLessThanOrEqual(400);
    expect(prompt.startsWith('palabra0, palabra1')).toBe(true);
  });

  it('parses each response format defensively', () => {
    expect(parseTranscription('  hola ')).toEqual({ text: 'hola', noSpeech: false });
    expect(parseTranscription(null)).toEqual({ text: '', noSpeech: false });
    expect(parseTranscription({ text: 'hola' })).toEqual({ text: 'hola', noSpeech: false });
    expect(
      parseTranscription({
        text: 'a',
        duration: 2.5,
        words: [{ word: ' a ', start: 0.5, end: 1 }, { word: 'bad' }],
      }),
    ).toEqual({
      text: 'a',
      durationMs: 2500,
      words: [{ word: 'a', startMs: 500, endMs: 1000 }],
      noSpeech: false,
    });
    // Confidence is weighted by segment length.
    const parsed = parseTranscription({
      text: 'a b',
      segments: [
        { start: 0, end: 3, avg_logprob: -0.1, no_speech_prob: 0.9 },
        { start: 3, end: 4, avg_logprob: -0.5, no_speech_prob: 0.1 },
      ],
    });
    expect(parsed.confidence).toBeCloseTo(Math.exp(-0.2));
    expect(parsed.noSpeech).toBe(false);
  });
});

describe('createTranscribeStt', () => {
  it('builds a standalone provider from a model hub', async () => {
    const stt = createTranscribeStt({ modelHub: fakeModelHub(), env: fakeEnv() });
    expect(stt.id).toBe('transcribe');
    expect(await stt.available('zh')).toBe(true);
  });

  it('uses the default answers of the fake endpoint', () => {
    expect(defaultRespond('/elsewhere').status).toBe(404);
  });
});
