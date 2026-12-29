/**
 * Run an exam: one item at a time (or a few at once for cloud models), cancellable, resumable,
 * with progress. Scoring is done by the items; this file handles failures, timing, roll-up.
 *
 *   runQuickCheck(model, lang, deps)  → ModelFitness     the in-app check when a model is connected
 *   runFullExam(model, lang, deps)    → ExamResult       the published table
 *   runExam(model, lang, deps, opts)  → ExamResult       either size, every option
 */
import type { LangCode } from '@/contracts/languages';
import { ModelError } from '@/contracts/model';
import type { ModelFitness, TutorModel } from '@/contracts/model';
import { buildExam } from './build';
import { summariseConversation } from './conversation/score';
import type { ConversationSummary, Reading } from './conversation/score';
import { mean, round } from './text';
import { PROMPTS_VERSION } from './tutor-seam';
import { BANDS, ExamCancelled, SECTIONS } from './types';
import type {
  Band, BandSummary, Exam, ExamCheckpoint, ExamDeps, ExamItem, ExamOptions, ExamResult, ItemOutcome, ItemResult, RunContext, Sample, SectionId, SectionSummary, SpeedSummary,
} from './types';
import { THRESHOLDS, speedScore, toFitness } from './verdict';

/** Problems with the connection, not with the model: the exam stops and the caller is told. */
const FATAL = new Set(['auth', 'quota', 'network', 'permission', 'model-not-found']);
const DEFAULT_ITEM_TIMEOUT_MS = 120_000;
/** This many items in a row failing for an unknown reason means something systemic is wrong. */
const MAX_CONSECUTIVE_UNKNOWN = 4;

function defaultClock(): () => number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? () => performance.now() : () => Date.now();
}

function errorCode(error: unknown): string {
  if (error instanceof ModelError) return error.code;
  if (error && typeof error === 'object' && 'code' in error && typeof (error as { code: unknown }).code === 'string') return (error as { code: string }).code;
  return 'unknown';
}

/* ───────────────────────────── roll-up ───────────────────────────── */

function metricMeans(items: readonly ItemResult[]): Record<string, number> {
  const groups = new Map<string, number[]>();
  for (const item of items) {
    for (const [key, value] of Object.entries(item.metrics ?? {})) {
      if (typeof value !== 'number' || !Number.isFinite(value)) continue;
      const list = groups.get(key);
      if (list) list.push(value);
      else groups.set(key, [value]);
    }
  }
  return Object.fromEntries([...groups.entries()].map(([key, values]) => [key, round(mean(values))]));
}

/** The sections whose items belong to a band of the course. */
const BANDED: readonly SectionId[] = ['grammar', 'correction', 'constraint', 'conduct', 'debrief'];

/**
 * Sub-scores on basic (A1–A2) and intermediate (B1–B2) material: for each band, the overall
 * score's own weights applied to that band's items alone (a section with no item in the band is
 * left out and the rest re-normalised).
 */
export function summariseBands(items: readonly ItemResult[]): Partial<Record<Band, BandSummary>> {
  const counted = items.filter((item) => !item.skipped && item.band);
  const out: Partial<Record<Band, BandSummary>> = {};
  for (const band of BANDS) {
    const parts: BandSummary['parts'] = {};
    let total = 0;
    let weight = 0;
    let n = 0;
    for (const id of BANDED) {
      const own = counted.filter((item) => item.band === band && item.section === id);
      if (!own.length) continue;
      const score = mean(own.map((item) => item.score));
      parts[id] = { score: round(score), n: own.length };
      total += THRESHOLDS.weights[id] * score;
      weight += THRESHOLDS.weights[id];
      n += own.length;
      if (id === 'correction') {
        for (const [key, marker] of [['fix', ':fix:'], ['keep', ':keep:']] as const) {
          const half = own.filter((item) => item.id.includes(marker));
          if (half.length) parts[key] = { score: round(mean(half.map((item) => item.score))), n: half.length };
        }
      }
    }
    if (weight > 0) out[band] = { score: round(total / weight), n, parts };
  }
  return out;
}

/**
 * Section scores from item results. Pure: the same items always give the same summary.
 * `readings` are readers' judgements of the conversation test's lines, when there are any.
 */
export function summarise(
  items: readonly ItemResult[],
  readings: readonly Reading[] = [],
): { sections: Partial<Record<SectionId, SectionSummary>>; speed: SpeedSummary | null; bands: Partial<Record<Band, BandSummary>>; conversation: ConversationSummary | null } {
  const counted = items.filter((item) => !item.skipped);
  const sections: Partial<Record<SectionId, SectionSummary>> = {};

  for (const id of SECTIONS) {
    if (id === 'structure' || id === 'speed' || id === 'script') continue;
    const own = counted.filter((item) => item.section === id);
    if (own.length) sections[id] = { score: round(mean(own.map((item) => item.score))), n: own.length, metrics: metricMeans(own) };
  }

  // Script (non-Latin scripts): half purity — the share of ALL generated texts written purely in
  // the language's own script — and half the script skills (transcription, pinyin, variety).
  const texts = counted.flatMap((item) => item.texts ?? []);
  const skills = counted.filter((item) => item.section === 'script');
  if (texts.length || skills.length) {
    const purity = texts.length ? texts.filter((t) => t.clean).length / texts.length : undefined;
    const skill = skills.length ? mean(skills.map((item) => item.score)) : undefined;
    const score = purity !== undefined && skill !== undefined ? 0.5 * purity + 0.5 * skill : (purity ?? skill ?? 0);
    sections.script = {
      score: round(score),
      n: texts.length + skills.length,
      metrics: { ...(purity !== undefined ? { purity: round(purity), texts: texts.length } : {}), ...(skill !== undefined ? { skill: round(skill) } : {}) },
    };
  }

  // Structure: the dedicated items, plus one observation for every structured call made elsewhere.
  const dedicated = counted.filter((item) => item.section === 'structure');
  const elsewhere = counted.filter((item) => item.section !== 'structure').flatMap((item) => item.structured ?? []);
  const everything = counted.flatMap((item) => item.structured ?? []);
  const structureScores = [...dedicated.map((item) => item.score), ...elsewhere.map((obs) => (obs.ok ? 1 : 0))];
  if (structureScores.length) {
    const metered = everything.filter((obs) => obs.requests !== undefined);
    sections.structure = {
      score: round(mean(structureScores)),
      n: structureScores.length,
      metrics: {
        ...metricMeans(dedicated),
        successRate: everything.length ? round(everything.filter((obs) => obs.ok).length / everything.length) : 0,
        ...(metered.length ? { firstTryRate: round(metered.filter((obs) => obs.ok && obs.requests === 1).length / metered.length), requestsPerCall: round(mean(metered.map((obs) => obs.requests as number))) } : {}),
      },
    };
  }

  // Speed: from the timed free-writing items.
  const timed = counted.filter((item) => item.id.startsWith('write:') && typeof item.metrics?.wordsPerSec === 'number' && typeof item.metrics?.ttftMs === 'number');
  let speed: SpeedSummary | null = null;
  if (timed.length) {
    speed = {
      ttftMs: Math.round(mean(timed.map((item) => item.metrics?.ttftMs as number))),
      wordsPerSec: round(mean(timed.map((item) => item.metrics?.wordsPerSec as number)), 2),
      chunksPerSec: round(mean(timed.map((item) => item.metrics?.chunksPerSec ?? 0)), 2),
    };
    sections.speed = { score: speedScore(speed), n: timed.length, metrics: { ttftMs: speed.ttftMs, wordsPerSec: speed.wordsPerSec, chunksPerSec: speed.chunksPerSec } };
  }
  return { sections, speed, bands: summariseBands(items), conversation: summariseConversation(items, readings) };
}

/* ───────────────────────────── running ───────────────────────────── */

async function runItem(item: ExamItem, base: Omit<RunContext, 'signal'>, outer: AbortSignal | undefined, timeoutMs: number): Promise<ItemResult> {
  const controller = new AbortController();
  const onOuter = () => controller.abort();
  if (outer?.aborted) controller.abort();
  else outer?.addEventListener('abort', onOuter, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs * (item.timeoutFactor ?? 1));
  const started = base.clock();
  const head = { id: item.id, section: item.section, ...(item.level ? { level: item.level } : {}), ...(item.band ? { band: item.band } : {}) };
  try {
    const outcome: ItemOutcome = await item.run({ ...base, signal: controller.signal });
    return { ...head, ...outcome, score: outcome.skipped ? 0 : Math.min(1, Math.max(0, outcome.score)), ms: Math.round(base.clock() - started) };
  } catch (error) {
    const ms = Math.round(base.clock() - started);
    if (timedOut) return { ...head, score: 0, ms, error: 'timeout' };
    if (outer?.aborted) throw error;
    const code = errorCode(error);
    if (FATAL.has(code)) throw error;
    // The model has no vision (or similar): the item does not apply.
    if (code === 'unsupported') return { ...head, score: 0, ms, skipped: true, error: code };
    return { ...head, score: 0, ms, error: code, detail: { message: String((error as Error)?.message ?? error).slice(0, 240) } };
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onOuter);
  }
}

function checkpointOf(exam: Exam, results: ReadonlyMap<string, ItemResult>): ExamCheckpoint {
  // In exam order, so a checkpoint is stable whatever order items finished in.
  const items = exam.items.map((item) => results.get(item.id)).filter((r): r is ItemResult => !!r);
  return { version: exam.version, lang: exam.lang, size: exam.size, seed: exam.seed, items };
}

/** Run a prepared exam. Throws `ExamCancelled` (with a checkpoint) if the signal aborts. */
export async function runPreparedExam(model: TutorModel, exam: Exam, deps: ExamDeps, options: ExamOptions = {}): Promise<ExamResult> {
  const clock = deps.clock ?? defaultClock();
  const startedAt = Date.now();
  const t0 = clock();
  const results = new Map<string, ItemResult>();
  const resume = options.resume;
  if (resume && resume.version === exam.version && resume.lang === exam.lang && resume.size === exam.size && resume.seed === exam.seed) {
    const ids = new Set(exam.items.map((item) => item.id));
    for (const item of resume.items) if (ids.has(item.id)) results.set(item.id, item);
  }

  const pending = exam.items.filter((item) => !results.has(item.id));
  const total = exam.items.length;
  const base = { model, lang: exam.lang, deps, clock };
  const timeoutMs = options.itemTimeoutMs ?? DEFAULT_ITEM_TIMEOUT_MS;
  const concurrency = Math.max(1, Math.floor(options.concurrency ?? 1));
  let cursor = 0;
  let unknownStreak = 0;
  let failure: unknown;

  const worker = async (): Promise<void> => {
    while (!failure) {
      if (options.signal?.aborted) return;
      const item = pending[cursor++];
      if (!item) return;
      let result: ItemResult;
      try {
        result = await runItem(item, base, options.signal, timeoutMs);
        if (result.error === 'unavailable') result = await runItem(item, base, options.signal, timeoutMs); // one more go
      } catch (error) {
        if (!options.signal?.aborted) failure = error;
        return;
      }
      if (result.error === 'unknown' || result.error === 'unavailable') {
        unknownStreak++;
        if (unknownStreak >= MAX_CONSECUTIVE_UNKNOWN) {
          failure = new ModelError('unavailable', `The model check stopped: ${unknownStreak} requests in a row failed (${String(result.detail?.message ?? result.error)}).`, 'Check that the model server is running and try again.');
          return;
        }
      } else unknownStreak = 0;
      results.set(item.id, result);
      options.onProgress?.({ done: results.size, total, itemId: item.id, section: item.section });
      options.onCheckpoint?.(checkpointOf(exam, results));
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, pending.length)) }, () => worker()));

  if (options.signal?.aborted) throw new ExamCancelled(checkpointOf(exam, results));
  if (failure) throw failure;

  const items = checkpointOf(exam, results).items;
  const { sections, speed, bands, conversation } = summarise(items);
  const samples: Sample[] = items.flatMap((item) => item.samples ?? []);
  return {
    examVersion: exam.version,
    promptsVersion: PROMPTS_VERSION,
    lang: exam.lang,
    size: exam.size,
    seed: exam.seed,
    model: model.label,
    startedAt,
    durationMs: Math.round(clock() - t0),
    complete: items.length === total,
    items,
    sections,
    bands,
    conversation,
    speed,
    samples,
    fitness: toFitness(exam.lang, sections, speed, startedAt, bands),
  };
}

export async function runExam(model: TutorModel, lang: LangCode, deps: ExamDeps, options: ExamOptions = {}): Promise<ExamResult> {
  const exam = await buildExam(lang, deps, { size: options.size ?? 'quick', seed: options.seed, sections: options.sections });
  if (!exam.items.length) throw new Error(`No exam content is available for "${lang}".`);
  return runPreparedExam(model, exam, deps, options);
}

/**
 * The in-app check: about 22 items, a few thousand tokens. Resolves with the `ModelFitness` to
 * store on the connection (`connection.fitness[lang]`). Cancel with `options.signal`; the
 * rejection is an `ExamCancelled` whose `checkpoint` can be passed back as `options.resume`.
 */
export async function runQuickCheck(model: TutorModel, lang: LangCode, deps: ExamDeps, options: Omit<ExamOptions, 'size'> = {}): Promise<ModelFitness> {
  return (await runExam(model, lang, deps, { ...options, size: 'quick' })).fitness;
}

/** The full exam behind the published table. */
export function runFullExam(model: TutorModel, lang: LangCode, deps: ExamDeps, options: Omit<ExamOptions, 'size'> = {}): Promise<ExamResult> {
  return runExam(model, lang, deps, { ...options, size: 'full' });
}
