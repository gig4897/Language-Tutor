/**
 * Records the planned clips with the ElevenLabs speech API.
 *
 *   NODE_USE_ENV_PROXY=1 pnpm exec tsx scripts/audio/record.ts [lang ...] [--only pair,symbol] [--limit N] [--dry]
 *   NODE_USE_ENV_PROXY=1 pnpm exec tsx scripts/audio/record.ts --redo .cache/audio/verify/redo.json
 *
 * - Resumable: a clip already in .cache/audio/clips/<lang>/ is never requested again.
 * - Every request is counted in the ledger before it is sent; the run stops at the cap.
 * - At most CONCURRENCY requests are in flight (the plan's limit).
 * - `--redo` takes a list of `{ lang, key, voice }` that failed verification: the old take is
 *   moved to clips/<lang>/rejected/ and a new one is requested with the next seed.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { LANG_CODES, type LangCode } from '../../src/contracts/languages';
import { AUDIO_CONFIG, CACHE_DIR, CARRIER, CHARACTER_CAP, CONCURRENCY, isIsolatedWord, LEDGER_FILE } from './lib/config';
import { loadAuthored } from './lib/content';
import { ApiError, pool, synthesize, withRetries, type FetchLike } from './lib/elevenlabs';
import { CapExceeded, Ledger, type Purpose } from './lib/ledger';
import { CATEGORIES, clipFile, planLanguage, type Category, type PlannedRequest } from './lib/plan';

export const BASE_SEED = 11;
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
  await pool(todo, CONCURRENCY, async (request) => {
    if (outcome.stoppedAtCap) return;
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
    } catch (error) {
      if (error instanceof CapExceeded) outcome.stoppedAtCap = true;
      else outcome.failed.push({ key: request.key, voice: request.voice, reason: error instanceof ApiError ? `${error.status}` : String((error as Error).message).slice(0, 120) });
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

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const langs = args.filter((a) => (LANG_CODES as readonly string[]).includes(a)) as LangCode[];
  const only = option('only')?.split(',') as Category[] | undefined;
  const limit = option('limit') ? Number(option('limit')) : Infinity;
  const redoFile = option('redo');
  const dry = args.includes('--dry');
  const ledger = new Ledger(LEDGER_FILE, { cap: CHARACTER_CAP });

  for (const lang of langs.length ? langs : LANG_CODES) {
    const plan = planLanguage(lang, loadAuthored(lang), AUDIO_CONFIG[lang].voices);
    let requests = plan.requests.filter((r) => !only || only.includes(r.category));
    const takes = takesSoFar(lang);
    let purpose: Purpose = 'record';
    if (redoFile) {
      const redo = (JSON.parse(readFileSync(redoFile, 'utf8')) as Array<{ lang: LangCode; key: string; voice: number }>).filter((r) => r.lang === lang);
      const wanted = new Set(redo.map((r) => clipFile(r.key, r.voice)));
      requests = plan.requests.filter((r) => wanted.has(clipFile(r.key, r.voice)));
      purpose = 'retry';
      if (!dry)
        for (const request of requests) {
          const file = join(clipsDir(lang), clipFile(request.key, request.voice));
          if (!existsSync(file)) continue;
          const rejected = join(clipsDir(lang), 'rejected');
          mkdirSync(rejected, { recursive: true });
          renameSync(file, join(rejected, `${request.key}-${request.voice}.take${takes.get(clipFile(request.key, request.voice)) ?? 1}.mp3`));
        }
    }
    // Hardest first, so a run that stops at the cap has the drills rather than the long sentences.
    requests.sort((x, y) => CATEGORIES.indexOf(x.category) - CATEGORIES.indexOf(y.category));
    requests = requests.slice(0, limit);
    const pending = requests.filter((r) => !existsSync(join(clipsDir(lang), clipFile(r.key, r.voice))));
    const characters = pending.reduce((n, r) => n + r.characters, 0);
    console.log(`${lang}: ${pending.length} to record (${characters} characters), ${requests.length - pending.length} cached; ledger ${ledger.snapshot.characters}/${CHARACTER_CAP}`);
    if (dry || pending.length === 0) continue;
    if (!ledger.canSpend(characters, purpose)) console.log(`${lang}: this would pass the cap; recording until it is reached.`);
    let last = 0;
    const outcome = await recordRequests(requests, {
      fetch,
      ledger,
      purpose,
      carrier: purpose === 'retry',
      attempt: (request) => takes.get(clipFile(request.key, request.voice)) ?? 0,
      onProgress: (done, total) => {
        if (done - last >= 100 || done === total) {
          last = done;
          console.log(`${lang}: ${done}/${total}`);
        }
      },
    });
    console.log(`${lang}: recorded ${outcome.recorded}, failed ${outcome.failed.length}${outcome.stoppedAtCap ? ', STOPPED AT THE CAP' : ''}`);
    for (const failure of outcome.failed.slice(0, 10)) console.log(`  failed ${failure.key}-${failure.voice}: ${failure.reason}`);
    if (outcome.stoppedAtCap) break;
  }
  const s = ledger.snapshot;
  console.log(`ledger: ${s.characters}/${s.cap} characters in ${s.requests} requests; ${s.credits} speech credits reported`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
