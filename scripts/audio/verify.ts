/**
 * Checks every recorded clip and decides what may ship.
 *
 *   NODE_USE_ENV_PROXY=1 pnpm exec tsx scripts/audio/verify.ts [lang ...] [--no-stt] [--controls] [--only pairs|others]
 *
 * 1. Mechanics (ffmpeg): decodes, has speech, plausible length, no long gap. Extra silence at
 *    either end is cut off on MP3 frame boundaries into .cache/audio/final/<lang>/.
 * 2. Sound pairs — every clip, every voice: the two words are played to the recogniser one after
 *    the other, in both orders. First with no help; if that fails, again with the two words
 *    given as key terms (so it can spell a rare word). A voice passes a pair only if both orders
 *    come back right.
 * 3. Everything else — every clip, not a sample: clips of one voice are played in short lists
 *    (a recogniser is far better at a list of words than at one word alone) and each clip's
 *    words are compared with its text by the app's own answer checker. A clip that fails in a
 *    list gets one more hearing on its own. If the recogniser wrote a loanword in Latin letters
 *    ("Doctor" for डॉक्टर), it is asked once more with the expected words as key terms, so
 *    that the spelling — not the hearing — is what changes.
 * 4. `--controls`: the same word is played twice. A recogniser that "hears" two different words
 *    there is guessing, so that voice's pass for the pair is withdrawn. Every pass that needed
 *    key terms gets this control (key terms push the recogniser toward writing both words);
 *    of the passes that needed no help, one pair in ten is sampled. The rates are reported.
 *
 * Results are cached by file hash in .cache/audio/verify/<lang>.json, so a re-run only pays for
 * what changed. `redo.json` lists the takes worth recording again.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join as joinPath } from 'node:path';
import { LANG_CODES, type LangCode } from '../../src/contracts/languages';
import { AUDIO_CONFIG, CACHE_DIR, CHARACTER_CAP } from './lib/config';
import { loadAuthored } from './lib/content';
import { heardInOrder, judgeMechanics, matchHeard, passes, settlePairs, type MatchKind, type PairEvidence } from './lib/check';
import { pool, STT_LANGUAGE, withRetries, type FetchLike, type TranscriptResult } from './lib/elevenlabs';
import { API_BASE, PROXY_KEY_PLACEHOLDER } from './lib/config';
import { Ledger } from './lib/ledger';
import { cut, decode, join, measure, type ClipMeasure } from './lib/media';
import { clipFile, planLanguage, primaryCategory, type Category, type LanguagePlan, type PlannedClip } from './lib/plan';
import { clipsDir } from './record';

export const STT_MODEL = 'scribe_v3';
export const STT_LEDGER_FILE = joinPath(CACHE_DIR, 'stt-ledger.json');
const STT_CONCURRENCY = 4;
const LATIN_SCRIPT: ReadonlySet<LangCode> = new Set(['es', 'fr', 'pt']);
const PAIR_GAP_MS = 500;
const LIST_GAP_MS = 700;

export const finalDir = (lang: LangCode, cacheDir = CACHE_DIR): string => joinPath(cacheDir, 'final', lang);
export const verifyFile = (lang: LangCode, cacheDir = CACHE_DIR): string => joinPath(cacheDir, 'verify', `${lang}.json`);

export interface ClipState {
  key: string;
  voice: number;
  rawHash: string;
  measure: ClipMeasure;
  problems: string[];
  trimmed: boolean;
  /** Non-pair clips: what the recogniser wrote, and how it compares. */
  heard?: string;
  match?: MatchKind;
  level?: 'list' | 'single' | 'spelled';
  ok?: boolean;
}

export interface OrderState {
  heard: string;
  level: 'plain' | 'keyterm' | null;
  ok: boolean;
}

export interface PairState {
  contrast: string;
  a: string;
  b: string;
  voice: number;
  hash: string;
  ab: OrderState;
  ba: OrderState;
  pass: boolean;
  /**
   * Control: the same word twice, heard at the level the pass was earned at. `fooled` if the
   * recogniser wrote two different words — the pass is then withdrawn (`pass` false).
   */
  control?: { aa: string; bb: string; fooled: boolean; level: 'plain' | 'keyterm' };
}

export interface VerifyState {
  lang: LangCode;
  sttModel: string;
  clips: Record<string, ClipState>;
  pairs: Record<string, PairState>;
}

const sha = (data: Buffer): string => createHash('sha1').update(data).digest('hex').slice(0, 16);

export function loadState(lang: LangCode, cacheDir = CACHE_DIR): VerifyState {
  const file = verifyFile(lang, cacheDir);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as VerifyState;
  return { lang, sttModel: STT_MODEL, clips: {}, pairs: {} };
}

function saveState(state: VerifyState, cacheDir = CACHE_DIR): void {
  const file = verifyFile(state.lang, cacheDir);
  mkdirSync(joinPath(cacheDir, 'verify'), { recursive: true });
  writeFileSync(file, JSON.stringify(state, null, 1));
}

async function hear(fetchImpl: FetchLike, ledger: Ledger, lang: LangCode, audio: Buffer, seconds: number, keyterms: string[] = []): Promise<TranscriptResult> {
  const result = await withRetries(async () => {
    const form = new FormData();
    form.set('model_id', STT_MODEL);
    form.set('language_code', STT_LANGUAGE[lang] as string);
    form.set('tag_audio_events', 'false');
    // Numbers as words: the lesson text writes 六月, not 6月.
    form.set('numbers_format', 'words');
    for (const term of keyterms) form.append('keyterms', term);
    form.set('file', new Blob([new Uint8Array(audio)], { type: 'audio/wav' }), 'clips.wav');
    const response = await fetchImpl(`${API_BASE}/speech-to-text`, { method: 'POST', headers: { 'xi-api-key': PROXY_KEY_PLACEHOLDER }, body: form });
    if (!response.ok) {
      const { ApiError } = await import('./lib/elevenlabs');
      throw new ApiError(response.status, (await response.text()).slice(0, 200));
    }
    const json = (await response.json()) as { text?: string; language_code?: string; words?: Array<{ text: string; start: number; end: number; type?: string }> };
    return {
      text: json.text ?? '',
      languageCode: json.language_code ?? null,
      languageProbability: null,
      words: (json.words ?? []).filter((w) => w.type === undefined || w.type === 'word'),
      seconds,
    } satisfies TranscriptResult;
  });
  // An estimate only (the account's own usage figure is the truth): on this plan transcription
  // came to about 0.54 credits per second of audio overall.
  ledger.transcribed(seconds, seconds * 0.54);
  return result;
}

/** Step 1: measure, judge and (if needed) trim every recorded take. */
async function prepare(plan: LanguagePlan, state: VerifyState): Promise<void> {
  const raw = clipsDir(plan.lang);
  const out = finalDir(plan.lang);
  mkdirSync(out, { recursive: true });
  const byKey = new Map(plan.clips.map((clip) => [clip.key, clip]));
  await pool(plan.requests, 4, async (request) => {
    const file = clipFile(request.key, request.voice);
    const source = joinPath(raw, file);
    if (!existsSync(source)) {
      delete state.clips[file];
      return;
    }
    const rawHash = sha(readFileSync(source));
    const known = state.clips[file];
    if (known && known.rawHash === rawHash && existsSync(joinPath(out, file))) return;
    const clip = byKey.get(request.key) as PlannedClip;
    let m: ClipMeasure;
    try {
      m = measure(await decode(source));
    } catch {
      state.clips[file] = { key: request.key, voice: request.voice, rawHash, measure: { durationMs: 0, leadMs: 0, trailMs: 0, speechMs: 0, longestGapMs: 0, peak: 0 }, problems: ['does not decode'], trimmed: false };
      return;
    }
    const verdict = judgeMechanics(plan.lang, clip.send, m);
    let trimmed = false;
    if (verdict.ok && verdict.trim) {
      await cut(source, joinPath(out, file), verdict.trim.startMs, verdict.trim.endMs);
      trimmed = true;
    } else copyFileSync(source, joinPath(out, file));
    state.clips[file] = { key: request.key, voice: request.voice, rawHash, measure: m, problems: verdict.problems, trimmed };
  });
}

const pcmCache = new Map<string, Int16Array>();
async function pcm(lang: LangCode, file: string): Promise<Int16Array> {
  const path = joinPath(finalDir(lang), file);
  let samples = pcmCache.get(path);
  if (!samples) {
    samples = await decode(path);
    if (pcmCache.size > 4000) pcmCache.clear();
    pcmCache.set(path, samples);
  }
  return samples;
}

/** Step 2: the contrast test for every pair in every voice. */
async function verifyPairs(plan: LanguagePlan, state: VerifyState, fetchImpl: FetchLike, ledger: Ledger, controls: boolean): Promise<void> {
  const jobs: Array<{ id: string; contrast: string; a: PlannedClip; b: PlannedClip; voice: number; hash: string; index: number }> = [];
  const byKey = new Map(plan.clips.map((clip) => [clip.key, clip]));
  plan.pairs.forEach((pair, index) => {
    for (const voice of pair.voices) {
      const fa = state.clips[clipFile(pair.a, voice)];
      const fb = state.clips[clipFile(pair.b, voice)];
      const id = `${pair.a}|${pair.b}|${voice}`;
      if (!fa || !fb || fa.problems.length || fb.problems.length) {
        delete state.pairs[id];
        continue;
      }
      jobs.push({ id, contrast: pair.contrast, a: byKey.get(pair.a) as PlannedClip, b: byKey.get(pair.b) as PlannedClip, voice, hash: `${fa.rawHash}${fb.rawHash}`, index });
    }
  });
  let done = 0;
  await pool(jobs, STT_CONCURRENCY, async (job) => {
    const known = state.pairs[job.id];
    const fresh = known && known.hash === job.hash;
    const [sa, sb] = [await pcm(plan.lang, clipFile(job.a.key, job.voice)), await pcm(plan.lang, clipFile(job.b.key, job.voice))];
    const terms = [job.a.send, job.b.send];
    const order = async (first: PlannedClip, second: PlannedClip, x: Int16Array, y: Int16Array): Promise<OrderState> => {
      const joined = join([x, y], PAIR_GAP_MS);
      const plain = await hear(fetchImpl, ledger, plan.lang, joined.audio, joined.seconds);
      if (heardInOrder(plan.lang, first.text, second.text, plain.text)) return { heard: plain.text, level: 'plain', ok: true };
      const helped = await hear(fetchImpl, ledger, plan.lang, joined.audio, joined.seconds, terms);
      const ok = heardInOrder(plan.lang, first.text, second.text, helped.text);
      return { heard: ok ? helped.text : `${plain.text} ‖ ${helped.text}`, level: ok ? 'keyterm' : null, ok };
    };
    let result: PairState;
    if (fresh) result = known;
    else {
      const ab = await order(job.a, job.b, sa, sb);
      // No point paying for the second order when the first already failed.
      const ba = ab.ok ? await order(job.b, job.a, sb, sa) : { heard: '', level: null, ok: false };
      result = { contrast: job.contrast, a: job.a.key, b: job.b.key, voice: job.voice, hash: job.hash, ab, ba, pass: ab.ok && ba.ok };
    }
    const helped = result.ab.level === 'keyterm' || result.ba.level === 'keyterm';
    const sampled = job.index % 10 === 0 && job.voice === Math.min(...(plan.pairs[job.index]?.voices ?? [0]));
    if (controls && result.pass && !result.control && (helped || sampled)) {
      const same = async (x: Int16Array): Promise<string> => {
        const joined = join([x, x], PAIR_GAP_MS);
        return (await hear(fetchImpl, ledger, plan.lang, joined.audio, joined.seconds, helped ? terms : [])).text;
      };
      const [aa, bb] = [await same(sa), await same(sb)];
      const differs = (heard: string) => heardInOrder(plan.lang, job.a.text, job.b.text, heard) || heardInOrder(plan.lang, job.b.text, job.a.text, heard);
      const fooled = differs(aa) || differs(bb);
      result = { ...result, pass: !fooled, control: { aa, bb, fooled, level: helped ? 'keyterm' : 'plain' } };
    }
    state.pairs[job.id] = result;
    done += 1;
    if (done % 100 === 0) {
      console.log(`${plan.lang}: pairs ${done}/${jobs.length}`);
      saveState(state);
    }
  });
}

/** Step 3: every other clip, in short same-voice lists, then alone if the list misheard it. */
async function verifyOthers(plan: LanguagePlan, state: VerifyState, fetchImpl: FetchLike, ledger: Ledger): Promise<void> {
  const pending: Array<{ clip: PlannedClip; voice: number; file: string; sentence: boolean }> = [];
  for (const clip of plan.clips) {
    const category = primaryCategory(clip);
    if (category === 'pair') continue;
    for (const voice of clip.voices) {
      const file = clipFile(clip.key, voice);
      const known = state.clips[file];
      if (!known || known.problems.length || known.ok !== undefined) continue;
      pending.push({ clip, voice, file, sentence: category === 'chunk' || category === 'imitation' });
    }
  }
  const lists: Array<typeof pending> = [];
  for (const sentence of [false, true]) {
    const size = sentence ? 3 : 5;
    const byVoice = new Map<number, typeof pending>();
    for (const item of pending.filter((p) => p.sentence === sentence)) byVoice.set(item.voice, [...(byVoice.get(item.voice) ?? []), item]);
    for (const items of byVoice.values()) for (let i = 0; i < items.length; i += size) lists.push(items.slice(i, i + size));
  }
  const judge = (item: (typeof pending)[number], heard: string): MatchKind => matchHeard(plan.lang, [item.clip.text, item.clip.send, ...item.clip.accept], heard);
  const glue = plan.lang === 'zh' ? '' : ' ';
  let done = 0;
  await pool(lists, STT_CONCURRENCY, async (list) => {
    const samples = await Promise.all(list.map((item) => pcm(plan.lang, item.file)));
    const joined = join(samples, LIST_GAP_MS);
    const heard = await hear(fetchImpl, ledger, plan.lang, joined.audio, joined.seconds);
    for (const [i, item] of list.entries()) {
      const span = joined.spans[i] as { start: number; end: number };
      const lo = i === 0 ? -1 : (span.start + (joined.spans[i - 1] as { end: number }).end) / 2;
      const hi = i === list.length - 1 ? Infinity : (span.end + (joined.spans[i + 1] as { start: number }).start) / 2;
      const text = heard.words.filter((w) => (w.start + w.end) / 2 >= lo && (w.start + w.end) / 2 < hi).map((w) => w.text).join(glue);
      const kind = judge(item, text);
      const entry = state.clips[item.file] as ClipState;
      if (passes(kind, item.sentence)) Object.assign(entry, { heard: text, match: kind, level: 'list', ok: true });
      else {
        const alone = await hear(fetchImpl, ledger, plan.lang, join([samples[i] as Int16Array], 0).audio, (samples[i] as Int16Array).length / 16000);
        const second = judge(item, alone.text);
        if (passes(second, item.sentence)) Object.assign(entry, { heard: alone.text, match: second, level: 'single', ok: true });
        else {
          let verdict: Partial<ClipState> = { heard: `${text} ‖ ${alone.text}`, match: second === 'no' ? kind : second, level: 'single', ok: false };
          // The word was heard, but written in Latin letters (an English loan): ask for our spelling.
          if (LATIN_SCRIPT.has(plan.lang) === false && /[A-Za-z]{2}/.test(alone.text)) {
            const terms = item.clip.send.split(/[\s\p{P}]+/u).filter((word) => word.length > 1 && word.length <= 50).slice(0, 12);
            const spelled = await hear(fetchImpl, ledger, plan.lang, join([samples[i] as Int16Array], 0).audio, (samples[i] as Int16Array).length / 16000, terms);
            const third = judge(item, spelled.text);
            if (passes(third, item.sentence)) verdict = { heard: `${alone.text} ‖ ${spelled.text}`, match: third, level: 'spelled', ok: true };
          }
          Object.assign(entry, verdict);
        }
      }
    }
    done += 1;
    if (done % 100 === 0) {
      console.log(`${plan.lang}: lists ${done}/${lists.length}`);
      saveState(state);
    }
  });
}

export interface Shipping {
  /** file name → ships? */
  files: Map<string, boolean>;
  pairs: ReturnType<typeof settlePairs>;
}

/** What may ship, from the verification state. Pure. */
export function decideShipping(plan: LanguagePlan, state: VerifyState, options: { cascade?: boolean } = {}): Shipping {
  const evidence: PairEvidence[] = plan.pairs.map((pair) => ({
    a: pair.a,
    b: pair.b,
    passed: pair.voices.filter((voice) => state.pairs[`${pair.a}|${pair.b}|${voice}`]?.pass === true),
  }));
  const usable = (key: string, voice: number) => {
    const clip = state.clips[clipFile(key, voice)];
    return !!clip && clip.problems.length === 0;
  };
  const pairs = settlePairs(plan.pairs, evidence, usable, 2, options.cascade !== false);
  const files = new Map<string, boolean>();
  for (const clip of plan.clips) {
    const isPair = clip.categories.includes('pair');
    for (const voice of clip.voices) {
      const file = clipFile(clip.key, voice);
      const known = state.clips[file];
      if (!known || known.problems.length) files.set(file, false);
      else if (isPair) files.set(file, (pairs.voices.get(clip.key) ?? []).includes(voice));
      else files.set(file, known.ok === true);
    }
  }
  return { files, pairs };
}

export interface CategoryReport {
  planned: number;
  recorded: number;
  mechanical: number;
  verified: number;
  shipped: number;
}

export function report(plan: LanguagePlan, state: VerifyState, shipping: Shipping): Record<Category, CategoryReport> {
  const out = {} as Record<Category, CategoryReport>;
  for (const clip of plan.clips) {
    const category = primaryCategory(clip);
    const row = (out[category] ??= { planned: 0, recorded: 0, mechanical: 0, verified: 0, shipped: 0 });
    for (const voice of clip.voices) {
      const file = clipFile(clip.key, voice);
      const known = state.clips[file];
      row.planned += 1;
      if (!known) continue;
      row.recorded += 1;
      if (known.problems.length === 0) row.mechanical += 1;
      if (category === 'pair') {
        const involved = plan.pairs.filter((p) => (p.a === clip.key || p.b === clip.key) && p.voices.includes(voice));
        if (involved.length && involved.every((p) => state.pairs[`${p.a}|${p.b}|${voice}`]?.pass)) row.verified += 1;
      } else if (known.ok) row.verified += 1;
      if (shipping.files.get(file)) row.shipped += 1;
    }
  }
  return out;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const langs = args.filter((a) => (LANG_CODES as readonly string[]).includes(a)) as LangCode[];
  const noStt = args.includes('--no-stt');
  const controls = args.includes('--controls');
  const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : undefined;
  // Speech-to-text use is booked in its own file, so that a verification run can never write
  // over the character ledger while a recording run is counting into it.
  const ledger = new Ledger(STT_LEDGER_FILE, { cap: CHARACTER_CAP });
  const redo: Array<{ lang: LangCode; key: string; voice: number; why: string }> = [];

  for (const lang of langs.length ? langs : LANG_CODES) {
    const plan = planLanguage(lang, loadAuthored(lang), AUDIO_CONFIG[lang].voices);
    const state = loadState(lang);
    await prepare(plan, state);
    if (args.includes('--recheck') || args.includes('--recheck-others')) {
      // Hear again whatever failed last time (after a change to the recogniser's settings).
      for (const clip of Object.values(state.clips)) if (clip.ok === false) for (const field of ['ok', 'heard', 'match', 'level'] as const) delete clip[field];
      if (args.includes('--recheck')) for (const [id, pair] of Object.entries(state.pairs)) if (!pair.pass) delete state.pairs[id];
    }
    // Controls from before they were run at the level of the pass: run them again.
    for (const pair of Object.values(state.pairs)) if (pair.control && pair.control.level === undefined) delete pair.control;
    saveState(state);
    if (!noStt) {
      if (only !== 'others') await verifyPairs(plan, state, fetch, ledger, controls);
      saveState(state);
      if (only !== 'pairs') await verifyOthers(plan, state, fetch, ledger);
      saveState(state);
    }
    const shipping = decideShipping(plan, state);
    const rows = report(plan, state, shipping);
    console.log(`\n${lang}  category    planned recorded mechanical verified shipped`);
    for (const [category, r] of Object.entries(rows))
      console.log(`${lang}  ${category.padEnd(10)} ${String(r.planned).padStart(7)} ${String(r.recorded).padStart(8)} ${String(r.mechanical).padStart(10)} ${String(r.verified).padStart(8)} ${String(r.shipped).padStart(7)}`);
    const tested = Object.values(state.pairs);
    const controlsRun = tested.filter((p) => p.control);
    console.log(
      `${lang}  pairs: ${shipping.pairs.kept.length}/${plan.pairs.length} kept; pair-voices passed ${tested.filter((p) => p.pass).length}/${tested.length}` +
        ` (plain both orders ${tested.filter((p) => p.pass && p.ab.level === 'plain' && p.ba.level === 'plain').length})` +
        (controlsRun.length
          ? `; controls fooled: ${controlsRun.filter((p) => p.control?.fooled && p.control.level === 'plain').length}/${controlsRun.filter((p) => p.control?.level === 'plain').length} unaided, ` +
            `${controlsRun.filter((p) => p.control?.fooled && p.control.level === 'keyterm').length}/${controlsRun.filter((p) => p.control?.level === 'keyterm').length} with key terms`
          : ''),
    );
    const loose = decideShipping(plan, state, { cascade: false });
    if (loose.pairs.kept.length !== shipping.pairs.kept.length)
      console.log(`${lang}  (${loose.pairs.kept.length - shipping.pairs.kept.length} more pairs passed but share a word with a dropped pair)`);
    for (const [file, clip] of Object.entries(state.clips)) {
      if (clip.problems.length) redo.push({ lang, key: clip.key, voice: clip.voice, why: clip.problems.join('; ') });
      else if (clip.ok === false) redo.push({ lang, key: clip.key, voice: clip.voice, why: `heard ${JSON.stringify(clip.heard)}` });
      void file;
    }
    // A failed pair: record again the word that passes nowhere else in that voice — if its
    // partner passes in another pair, the partner is probably not the one at fault.
    const passesElsewhere = (key: string, voice: number) => tested.some((p) => p.pass && p.voice === voice && (p.a === key || p.b === key));
    for (const pair of tested) {
      if (pair.pass) continue;
      const suspects = [pair.a, pair.b].filter((key) => !passesElsewhere(key, pair.voice));
      for (const key of suspects.length ? suspects : [pair.a, pair.b]) redo.push({ lang, key, voice: pair.voice, why: `pair ${pair.contrast}` });
    }
  }
  const unique = [...new Map(redo.map((r) => [`${r.lang}/${r.key}-${r.voice}`, r])).values()];
  mkdirSync(joinPath(CACHE_DIR, 'verify'), { recursive: true });
  writeFileSync(joinPath(CACHE_DIR, 'verify', 'redo.json'), JSON.stringify(unique, null, 1));
  const s = ledger.snapshot;
  console.log(`\nredo candidates: ${unique.length} takes → .cache/audio/verify/redo.json`);
  console.log(`speech-to-text so far: ${Math.round(s.sttSeconds)} s, about ${Math.round(s.sttCredits)} credits`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
