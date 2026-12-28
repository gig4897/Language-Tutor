/**
 * Records the planned clips with the ElevenLabs speech API.
 *
 *   NODE_USE_ENV_PROXY=1 pnpm exec tsx scripts/audio/record.ts [lang ...] [--only pair,symbol] [--limit N] [--dry]
 *   NODE_USE_ENV_PROXY=1 pnpm exec tsx scripts/audio/record.ts [lang ...] --delta [--limit N] [--dry]
 *   NODE_USE_ENV_PROXY=1 pnpm exec tsx scripts/audio/record.ts [--delta] --redo .cache/audio/verify/redo.json
 *
 * - Resumable: a clip already in .cache/audio/clips/<lang>/ is never requested again.
 * - Every request is counted in the ledger before it is sent; the run stops at the cap.
 * - At most CONCURRENCY requests are in flight (the plan's limit).
 * - `--delta` records only what this round adds to the round before (see lib/delta.ts), all
 *   languages together and in the agreed order: new set phrases, corrected set phrases, script
 *   examples and symbols, sound pairs — so a run that stops at the cap has the first of these.
 * - `--redo` takes a list of `{ lang, key, voice }` that failed verification: the old take is
 *   moved to clips/<lang>/rejected/ and a new one is requested with the next seed. With
 *   `--delta`, only clips of this round are taken again. A clip is never recorded more than
 *   MAX_TAKES times, and a clip of a category closed to new recordings is never taken again.
 * - A run gives up when the service refuses outright (401, 402, 403) or MAX_CONSECUTIVE_FAILURES
 *   requests fail one after another: every request sent is counted, heard or not.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { LANG_CODES, type LangCode } from '../../src/contracts/languages';
import { AUDIO_CONFIG, CACHE_DIR, CARRIER, CHARACTER_CAP, CONCURRENCY, isIsolatedWord, LEDGER_FILE, MAX_TAKES, NO_NEW_RECORDING } from './lib/config';
import { currentDelta, currentPlan } from './lib/current';
import { inRecordingOrder } from './lib/delta';
import { ApiError, pool, synthesize, withRetries, type FetchLike } from './lib/elevenlabs';
import { CapExceeded, Ledger, type Purpose } from './lib/ledger';
import { CATEGORIES, clipFile, type Category, type PlannedRequest } from './lib/plan';

export const BASE_SEED = 11;
/** Requests failing one after another before a run gives up. */
export const MAX_CONSECUTIVE_FAILURES = 5;
/** Answers that will not change on a second try: no credit, no permission. */
const REFUSALS: ReadonlySet<number> = new Set([401, 402, 403]);
export const clipsDir = (lang: LangCode, cacheDir = CACHE_DIR): string => join(cacheDir, 'clips', lang);

export interface TakeLog {
  file: string;
  key: string;
  voice: number;
  voiceId: string;
  model: string;
  seed: number;
  /** The request carried a spoken context (previous_text / next_text). */
  carrier?: boolean;
  characters: number;
  credits: number;
  requestId: string | null;
  at: string;
}

export interface RecordOptions {
  fetch: FetchLike;
  ledger: Ledger;
  cacheDir?: string;
  purpose?: Purpose;
  /** Takes already made of a clip (0 for the first); the seed moves on with each. */
  attempt?: (request: PlannedRequest) => number;
  /** Give isolated words a spoken context (see CARRIER). For second takes only. */
  carrier?: boolean;
  onProgress?: (done: number, total: number) => void;
}

export interface RecordOutcome {
  recorded: number;
  skipped: number;
  failed: Array<{ key: string; voice: number; reason: string }>;
  stoppedAtCap: boolean;
  /** Why the run gave up before the end, if it did (the service refusing, or failure after failure). */
  halted?: string;
}

/** Record every request that is not in the cache yet. */
export async function recordRequests(requests: readonly PlannedRequest[], options: RecordOptions): Promise<RecordOutcome> {
  const outcome: RecordOutcome = { recorded: 0, skipped: 0, failed: [], stoppedAtCap: false };
  const todo: PlannedRequest[] = [];
  for (const request of requests) {
    if (existsSync(join(clipsDir(request.lang, options.cacheDir), clipFile(request.key, request.voice)))) outcome.skipped += 1;
    else todo.push(request);
  }
  let done = 0;
  let failuresInARow = 0;
  await pool(todo, CONCURRENCY, async (request) => {
    if (outcome.stoppedAtCap || outcome.halted) return;
    const config = AUDIO_CONFIG[request.lang];
    const voice = config.voices[request.voice];
    if (!voice) return;
    const dir = clipsDir(request.lang, options.cacheDir);
    const seed = BASE_SEED + (options.attempt?.(request) ?? 0);
    const carried = options.carrier === true && isIsolatedWord(request.send);
    try {
      const result = await withRetries(() => {
        // Counted per attempt: a request that fails in transit was still sent.
        options.ledger.spend({
          purpose: options.purpose ?? 'record',
          lang: request.lang,
          voice: voice.id,
          model: config.model,
          characters: request.characters,
          ref: `${request.key}-${request.voice}`,
        });
        return synthesize(options.fetch, {
          voiceId: voice.id,
          model: config.model,
          text: request.send,
          languageCode: config.languageCode,
          settings: config.settings,
          seed,
          ...(carried ? { previousText: CARRIER[request.lang].previous, nextText: CARRIER[request.lang].next } : {}),
        });
      });
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, clipFile(request.key, request.voice)), result.audio);
      options.ledger.charged(result.credits);
      const log: TakeLog = {
        file: clipFile(request.key, request.voice),
        key: request.key,
        voice: request.voice,
        voiceId: voice.id,
        model: config.model,
        seed,
        carrier: carried,
        characters: request.characters,
        credits: result.credits,
        requestId: result.requestId,
        at: new Date().toISOString(),
      };
      appendFileSync(join(dir, 'takes.jsonl'), `${JSON.stringify(log)}\n`);
      outcome.recorded += 1;
      failuresInARow = 0;
    } catch (error) {
      if (error instanceof CapExceeded) outcome.stoppedAtCap = true;
      else {
        outcome.failed.push({
          key: request.key,
          voice: request.voice,
          reason: error instanceof ApiError ? `${error.status} ${error.detail}`.trim().slice(0, 160) : String((error as Error).message).slice(0, 120),
        });
        failuresInARow += 1;
        if (error instanceof ApiError && REFUSALS.has(error.status)) outcome.halted ??= `the service refused (${error.status})`;
        else if (failuresInARow >= MAX_CONSECUTIVE_FAILURES) outcome.halted ??= `${failuresInARow} requests failed one after another`;
      }
    }
    done += 1;
    options.onProgress?.(done, todo.length);
  });
  return outcome;
}

/** How many takes of each clip the log shows (so a redo uses a fresh seed). */
export function takesSoFar(lang: LangCode, cacheDir = CACHE_DIR): Map<string, number> {
  const counts = new Map<string, number>();
  const file = join(clipsDir(lang, cacheDir), 'takes.jsonl');
  if (!existsSync(file)) return counts;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const take = JSON.parse(line) as TakeLog;
    counts.set(take.file, (counts.get(take.file) ?? 0) + 1);
  }
  return counts;
}

function option(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

/**
 * Which of the takes a verification run wants again may be recorded again: only clips the plan
 * still has, never one in a category closed to new recordings, never one that has had
 * `maxTakes` takes. Pure.
 */
export function redoRequests(
  requests: readonly PlannedRequest[],
  wanted: ReadonlySet<string>,
  takes: (request: PlannedRequest) => number,
  options: { closed?: readonly Category[]; maxTakes?: number } = {},
): { requests: PlannedRequest[]; closed: number; spent: number } {
  const out = { requests: [] as PlannedRequest[], closed: 0, spent: 0 };
  for (const request of requests) {
    if (!wanted.has(`${request.lang}/${clipFile(request.key, request.voice)}`)) continue;
    if (options.closed?.includes(request.category)) out.closed += 1;
    else if (takes(request) >= (options.maxTakes ?? Infinity)) out.spent += 1;
    else out.requests.push(request);
  }
  return out;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const langs = args.filter((a) => (LANG_CODES as readonly string[]).includes(a)) as LangCode[];
  const chosen = langs.length ? langs : LANG_CODES;
  const only = option('only')?.split(',') as Category[] | undefined;
  const limit = option('limit') ? Number(option('limit')) : Infinity;
  const redoFile = option('redo');
  const dry = args.includes('--dry');
  const delta = args.includes('--delta');
  const ledger = new Ledger(LEDGER_FILE, { cap: CHARACTER_CAP });
  const takes = new Map(chosen.map((lang) => [lang, takesSoFar(lang)]));
  const takesOf = (request: PlannedRequest): number => takes.get(request.lang)?.get(clipFile(request.key, request.voice)) ?? 0;
  const wanted = redoFile
    ? new Set((JSON.parse(readFileSync(redoFile, 'utf8')) as Array<{ lang: LangCode; key: string; voice: number }>).map((r) => `${r.lang}/${clipFile(r.key, r.voice)}`))
    : null;
  const purpose: Purpose = wanted ? 'retry' : 'record';

  // One batch per language — or, for the delta, one batch for all of them, so that the order
  // of recording holds across languages if the cap is reached.
  const batches: Array<{ label: string; requests: PlannedRequest[] }> = delta
    ? [{ label: 'delta', requests: inRecordingOrder(chosen.map((lang) => currentDelta(lang))) }]
    : chosen.map((lang) => ({
        label: lang,
        // Hardest first, so a run that stops at the cap has the drills rather than the long sentences.
        requests: currentPlan(lang).plan.requests.slice().sort((x, y) => CATEGORIES.indexOf(x.category) - CATEGORIES.indexOf(y.category)),
      }));

  let stopped = false;
  for (const batch of batches) {
    let requests = batch.requests.filter((r) => !only || only.includes(r.category));
    if (wanted) {
      const redo = redoRequests(requests, wanted, takesOf, { closed: NO_NEW_RECORDING, maxTakes: MAX_TAKES });
      requests = redo.requests.slice(0, limit);
      if (redo.closed || redo.spent) console.log(`${batch.label}: not taken again — ${redo.spent} with ${MAX_TAKES} takes already, ${redo.closed} in a closed category`);
      if (!dry)
        for (const request of requests) {
          const file = join(clipsDir(request.lang), clipFile(request.key, request.voice));
          if (!existsSync(file)) continue;
          const rejected = join(clipsDir(request.lang), 'rejected');
          mkdirSync(rejected, { recursive: true });
          renameSync(file, join(rejected, `${request.key}-${request.voice}.take${takesOf(request) || 1}.mp3`));
        }
    } else requests = requests.slice(0, limit);
    // In a dry run nothing was moved aside, so a take to be redone still counts as pending.
    const pending = requests.filter((r) => (wanted && dry) || !existsSync(join(clipsDir(r.lang), clipFile(r.key, r.voice))));
    const characters = pending.reduce((n, r) => n + r.characters, 0);
    console.log(`${batch.label}: ${pending.length} to record (${characters} characters), ${requests.length - pending.length} cached; ledger ${ledger.snapshot.characters}/${CHARACTER_CAP}`);
    if (dry || pending.length === 0) continue;
    if (!ledger.canSpend(characters, purpose)) console.log(`${batch.label}: this would pass the cap; recording until it is reached.`);
    let last = 0;
    const outcome = await recordRequests(requests, {
      fetch,
      ledger,
      purpose,
      carrier: purpose === 'retry',
      attempt: takesOf,
      onProgress: (done, total) => {
        if (done - last >= 100 || done === total) {
          last = done;
          console.log(`${batch.label}: ${done}/${total}`);
        }
      },
    });
    console.log(`${batch.label}: recorded ${outcome.recorded}, failed ${outcome.failed.length}${outcome.stoppedAtCap ? ', STOPPED AT THE CAP' : ''}${outcome.halted ? `, GAVE UP: ${outcome.halted}` : ''}`);
    for (const failure of outcome.failed.slice(0, 10)) console.log(`  failed ${failure.key}-${failure.voice}: ${failure.reason}`);
    if (outcome.stoppedAtCap || outcome.halted) {
      stopped = true;
      const left = requests.filter((r) => !existsSync(join(clipsDir(r.lang), clipFile(r.key, r.voice))));
      console.log(`${batch.label}: ${left.length} left unrecorded (${left.reduce((n, r) => n + r.characters, 0)} characters)`);
      break;
    }
  }
  const s = ledger.snapshot;
  console.log(`ledger: ${s.characters}/${s.cap} characters in ${s.requests} requests; ${s.credits} speech credits reported`);
  if (stopped) process.exitCode = 2;
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
