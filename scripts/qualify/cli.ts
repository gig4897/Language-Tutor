/**
 * The qualification runner, as a function: sit the exam against one model, keep the result,
 * rebuild the published page and board. `run.ts` is the command; tests call `runCli` with a
 * fake `fetch`.
 *
 *   pnpm exec tsx scripts/qualify/run.ts --base-url <url> --model <id> [options]
 *
 *   --base-url <url>      OpenAI-compatible base URL (…/v1), or an Anthropic one with --protocol anthropic
 *   --model <id>          model name as the endpoint knows it
 *   --key-env <NAME>      read the API key from this environment variable (default: LLM_KEY). The key is
 *                         never printed, logged or written to a file.
 *   --key <key>           the API key itself (prefer --key-env: a key on the command line ends up in your shell history)
 *   --langs es,fr,…       languages to run (default: all seven)
 *   --quick | --full      exam size (default: quick). The full exam includes the conversation test
 *                         for every language that has a learner script (scripts/qualify/conversations).
 *   --no-conversation     full exam without the conversation test
 *   --app-limits          conversation test: hold the tutor to the app's own time limits on its
 *                         bookkeeping (goal checks, debrief) instead of giving it time — what a learner
 *                         would see on this very server
 *   --out <dir>           where result files go (default: docs/models/results; the page and the board
 *                         are rebuilt only from there)
 *   --preset <id>         provider preset (default: ollama for localhost, openrouter-key for OpenRouter, else custom)
 *   --protocol <p>        openai-compatible (default) | anthropic
 *   --concurrency <n>     items in flight at once (default: 1 local, 4 remote)
 *   --timeout-ms <n>      per-item time limit (default: 20 min local, 3 min remote; a conversation gets five times that)
 *   --sections a,b        only these sections
 *   --merge               with --sections: sit those sections again and keep the rest of an earlier result
 *                         (e.g. --sections conversation --merge: the conversation test alone, on top of a paper already sat)
 *   --seed <s>            item-selection seed (default: the paper seed, the same for every model)
 *   --max-usd <x>         stop before the next language once this run has cost more than x (OpenRouter)
 *   --cap-usd <x>         stop before the next language once the key's total spend exceeds x (OpenRouter)
 *   --rpm <n>             start at most n model requests per minute (some providers cap new accounts at 20)
 *   --no-think            ask the server not to "think" before answering (local reasoning models on CPU)
 *   --variant "<text>"    run the same model a second way (e.g. "reasoning off") and keep it as a separate row
 *   --note "<text>"       a run note recorded in the result file and shown on the page
 *   --unload              tell Ollama to unload the model afterwards
 *   --resume              continue languages that were interrupted
 *   --skip-done           leave alone the languages that already have a complete result under this exam version
 *   --freeze              snapshot the content the exam reads, then exit (do this once per ladder)
 *   --freeze-conversation snapshot the content the conversation test is played on, apart from the paper's
 *   --live-content        ignore the snapshot and read the live content files
 *   --rescore             re-apply the current scoring to the replies stored in every result file (no model
 *                         calls) against the content snapshot they sat, re-compute section scores, say which
 *                         verdicts moved, rebuild the page and exit
 *   --readme-only         rebuild docs/models/README.md and public/models/board.json from the result files and exit
 *
 * Reading the conversations (no model calls):
 *   --judge-sheet [dir]   write one sheet per model × language that has sat the conversation test and is
 *                         not yet read (default dir: .cache/qualify/judge). A sheet does not say which model
 *                         it is. With --readers 2, also for cells that only one reader has judged.
 *   --judgements <path>   take in a judgement file (or every .json in a directory): checked against the
 *                         stored lines, kept with the result, scores re-computed, disagreements listed
 *
 * For OpenRouter behind this sandbox's proxy: NODE_USE_ENV_PROXY=1 … --key proxy-injected
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LANG_CODES, isLangCode } from '../../src/contracts/languages';
import type { LangCode } from '../../src/contracts/languages';
import type { ModelProtocol, TutorModel } from '../../src/contracts/model';
import { createEngine } from '../../src/engine';
import { createLanguageTools } from '../../src/lang';
import { classifyReach, createMemoryStorage, createModelHub } from '../../src/llm';
import {
  LIVE_PROMPTS_EDITION,
  EXAM_VERSION, ExamCancelled, PAPER_SEED, SECTIONS, applyJudgements, buildJudgeSheet, disagreementsOf, judge, loadBank, mergeReadings, regrade, runExam, sheetIdOf, summarise, zJudgementFile,
} from '../../src/qualify';
import type { Bank, ConversationDeps, ConversationFile, ExamCheckpoint, ExamResult, ItemResult, SectionId } from '../../src/qualify';
import { createTutor } from '../../src/tutor';
import { loadConversationFile } from './conversations/tool';
import {
  CONVERSATION_SNAPSHOT_DIR, PARTIAL_DIR, RESCORE_PATH, RESULTS_DIR, SNAPSHOT_INFO_PATH, contentCommit, contentFingerprint, createDiskContentRepo, createMeter, describeContent, freezeContent, hasSnapshot, neverOpened, isOpenRouter,
  openRouterPrice, openRouterUsage, renderTextPng, restoreSnapshot, slugOf, snapshotDate,
} from './lib';
import type { SnapshotInfo } from './lib';
import { talkOf } from './board';
import { writeReadme } from './report';
import type { LangResult, ModelResultFile, RescoreRecord } from './report';

/** What the command needs from the outside world; tests replace all of it. */
export interface CliIo {
  /** The network (default: the real `fetch`). */
  fetch?: typeof fetch;
  env?: Record<string, string | undefined>;
  say?: (line: string) => void;
  /** Where the learner scripts of the conversation test are (default: scripts/qualify/conversations). */
  conversationsDir?: string;
}

interface Cli {
  flag(name: string): boolean;
  arg(name: string): string | undefined;
  say(line?: string): void;
}

const stamp = () => new Date().toISOString().slice(11, 19);
/** Working files of the read checks: sheets for readers, and the index that says whose they are. */
export const JUDGE_DIR = join(PARTIAL_DIR, '..', 'judge');

/**
 * On the shared CPU-only test machine a long item can run out of time through no fault of the
 * model. For local runs such items are left out of the scores (and counted in a run note)
 * instead of being scored zero. Hosted models keep their timeouts: there the wait is real.
 */
function dropLocalTimeouts(items: ItemResult[]): ItemResult[] {
  return items.map((item) => (item.error === 'timeout' && !item.skipped ? { ...item, skipped: true } : item));
}

/**
 * Re-apply the current scoring to every stored result — against the content snapshot the models
 * sat, never the live files — then rebuild the page. Prints what moved, and when the exam
 * version changed records it in docs/models/rescore.json for the page.
 */
async function rescore({ say }: Cli): Promise<number> {
  const names = readdirSync(RESULTS_DIR).filter((f) => f.endsWith('.json')).sort();
  const files = names.map((name) => ({ path: join(RESULTS_DIR, name), file: JSON.parse(readFileSync(join(RESULTS_DIR, name), 'utf8')) as ModelResultFile }));
  if (!hasSnapshot()) {
    const commits = [...new Set(files.flatMap(({ file }) => Object.values(file.languages).map((r) => r?.contentCommit).filter((c): c is string => !!c)))];
    if (commits.length !== 1 || !restoreSnapshot(commits[0] as string)) {
      say(`no content snapshot, and it cannot be rebuilt from git (results record ${commits.length ? commits.join(', ') : 'no commit'}); nothing re-scored`);
      return 1;
    }
    say(`content snapshot rebuilt from commit ${commits[0]}`);
  }
  const content = createDiskContentRepo(true);
  const tools = createLanguageTools(content);
  const banks = new Map<LangCode, Bank>();
  const moved = { raised: 0, lowered: 0, dropped: 0 };
  const bySection: Record<string, { raised: number; lowered: number; dropped: number }> = {};
  const verdicts: RescoreRecord['verdicts'] = [];
  const otherContent: string[] = [];
  let versionChanged = false;
  let fromVersion = '';
  for (const { path, file } of files) {
    for (const [lang, entry] of Object.entries(file.languages) as Array<[LangCode, LangResult]>) {
      if (!entry || entry.error || !entry.items.length) continue;
      // Never mix snapshots: a result that sat other content is left exactly as it is.
      if (entry.contentFingerprint !== contentFingerprint(lang, true)) {
        otherContent.push(`${file.slug} ${lang}`);
        continue;
      }
      let bank = banks.get(lang);
      if (!bank) {
        bank = await loadBank(lang, content, tools);
        banks.set(lang, bank);
      }
      const regraded = regrade(lang, entry.items, tools, { bank });
      const items = file.endpoint === 'local' ? dropLocalTimeouts(regraded) : regraded;
      items.forEach((item, i) => {
        const before = entry.items[i] as ItemResult;
        const section = (bySection[item.section] ??= { raised: 0, lowered: 0, dropped: 0 });
        const kind = item.skipped && !before.skipped ? 'dropped' : item.score > before.score + 1e-9 ? 'raised' : item.score < before.score - 1e-9 ? 'lowered' : null;
        if (!kind) return;
        moved[kind]++;
        section[kind]++;
      });
      const rolled = summarise(items, entry.readings);
      const was = judge(lang, entry.sections, entry.speed, undefined, entry.bands, entry.conversation ?? null);
      const now = judge(lang, rolled.sections, rolled.speed, undefined, rolled.bands, rolled.conversation);
      // A standing changes when the verdict does, or when "fit" is narrowed to / widened from "beginners only".
      const mark = was.beginnersOnly !== now.beginnersOnly;
      if (was.verdict !== now.verdict || mark) {
        verdicts.push({
          slug: file.slug, model: file.model, variant: file.variant, endpoint: file.endpoint, lang, size: entry.size, before: was.verdict, after: now.verdict, scoreBefore: was.score, scoreAfter: now.score,
          ...(was.beginnersOnly || now.beginnersOnly ? { beginnersBefore: was.beginnersOnly, beginnersAfter: now.beginnersOnly } : {}),
          ...(mark && entry.bands?.intermediate && rolled.bands?.intermediate ? { intermediateBefore: entry.bands.intermediate.score, intermediateAfter: rolled.bands.intermediate.score } : {}),
        });
      }
      const changedVersion = entry.examVersion !== EXAM_VERSION;
      if (changedVersion) {
        versionChanged = true;
        fromVersion ||= entry.examVersion;
      }
      file.languages[lang] = {
        ...entry,
        items,
        sections: rolled.sections,
        bands: rolled.bands,
        ...(rolled.conversation ? { conversation: rolled.conversation } : {}),
        speed: rolled.speed,
        examVersion: EXAM_VERSION,
        ...(changedVersion ? { rescored: { from: entry.rescored?.from ?? entry.examVersion, date: new Date().toISOString() } } : {}),
      };
    }
    writeFileSync(path, `${JSON.stringify(file, null, 1)}\n`);
  }
  // The snapshot directory is a cache: keep what it was next to the results.
  const info = describeContent(true);
  const kept: SnapshotInfo | null = existsSync(SNAPSHOT_INFO_PATH) ? (JSON.parse(readFileSync(SNAPSHOT_INFO_PATH, 'utf8')) as SnapshotInfo) : null;
  writeFileSync(SNAPSHOT_INFO_PATH, `${JSON.stringify({ ...info, frozenAt: info.frozenAt ?? kept?.frozenAt ?? null }, null, 1)}\n`);
  if (versionChanged) {
    const record: RescoreRecord = { examVersion: EXAM_VERSION, from: fromVersion, date: new Date().toISOString(), contentCommit: info.commit, items: moved, bySection, verdicts };
    writeFileSync(RESCORE_PATH, `${JSON.stringify(record, null, 1)}\n`);
  }
  writeReadme();
  say(`re-scored against the snapshot of ${info.frozenAt?.slice(0, 10) ?? '?'} (commit ${info.commit ?? '?'}): ${moved.raised} item score(s) raised, ${moved.lowered} lowered, ${moved.dropped} item(s) taken out of the scores`);
  for (const [section, n] of Object.entries(bySection)) if (n.raised + n.lowered + n.dropped) say(`  ${section}: +${n.raised} −${n.lowered} dropped ${n.dropped}`);
  // One decimal: a verdict that moves is usually within a point of a cut-off.
  const named = (verdict: string, beginners?: boolean) => (beginners ? `${verdict} (beginners only)` : verdict);
  for (const v of verdicts) say(`  standing ${v.slug} ${v.lang}: ${named(v.before, v.beginnersBefore)} ${(v.scoreBefore * 100).toFixed(1)} → ${named(v.after, v.beginnersAfter)} ${(v.scoreAfter * 100).toFixed(1)}`);
  if (!verdicts.length) say('  no verdict changed');
  if (otherContent.length) say(`  left alone (sat other content): ${otherContent.join(', ')}`);
  say('docs/models/README.md rebuilt');
  return 0;
}

export async function runCli(argv: string[], io: CliIo = {}): Promise<number> {
  const flag = (name: string) => argv.includes(`--${name}`);
  const arg = (name: string): string | undefined => {
    const at = argv.indexOf(`--${name}`);
    const value = at !== -1 ? argv[at + 1] : undefined;
    return value !== undefined && !value.startsWith('--') ? value : undefined;
  };
  const say = io.say ?? ((line = '') => void process.stdout.write(`${line}\n`));
  const cli: Cli = { flag, arg, say: (line = '') => say(line) };
  const env = io.env ?? process.env;
  const network = io.fetch ?? fetch;

  if (flag('freeze')) {
    freezeContent();
    writeFileSync(SNAPSHOT_INFO_PATH, `${JSON.stringify(describeContent(true), null, 1)}\n`);
    say(`content snapshot written (${LANG_CODES.map((l) => `${l} ${contentFingerprint(l, true)}`).join(' · ')})`);
    return 0;
  }
  if (flag('freeze-conversation')) {
    freezeContent(CONVERSATION_SNAPSHOT_DIR);
    say(`conversation content written, commit ${contentCommit(true, CONVERSATION_SNAPSHOT_DIR) ?? '?'}`);
    return 0;
  }
  if (flag('rescore')) return rescore(cli);
  if (flag('judge-sheet')) return judgeSheets(cli);
  if (flag('judgements')) return takeJudgements(cli);
  if (flag('readme-only')) {
    writeReadme();
    say('docs/models/README.md and public/models/board.json rebuilt');
    return 0;
  }

  const baseUrl = arg('base-url');
  const modelId = arg('model');
  if (!baseUrl || !modelId) {
    say('usage: tsx scripts/qualify/run.ts --base-url <url> --model <id> [--key <key>] [--langs es,fr] [--quick|--full] [--out <dir>]  (see the file header for all options)');
    return 2;
  }
  // The key comes from the environment (or, if it must, the command line); it is only ever handed to the model hub.
  const key = arg('key') ?? env[arg('key-env') ?? 'LLM_KEY'];
  if (arg('key-env') && !key) {
    say(`the environment variable ${arg('key-env')} is not set`);
    return 2;
  }
  const protocol = (arg('protocol') ?? 'openai-compatible') as ModelProtocol;
  const local = /\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(baseUrl);
  // A box on the local network or a tailnet is somebody's own hardware too: one request at a time, and patience.
  const ownMachine = local || classifyReach(baseUrl) !== 'public';
  const router = isOpenRouter(baseUrl);
  const preset = arg('preset') ?? (protocol === 'anthropic' ? 'anthropic' : router ? 'openrouter-key' : local ? 'ollama' : 'custom');
  const size = flag('full') ? 'full' : 'quick';
  const langs = (arg('langs')?.split(',').map((s) => s.trim()).filter(Boolean) ?? [...LANG_CODES]).filter(isLangCode);
  const sections = arg('sections')?.split(',').filter((s): s is SectionId => (SECTIONS as readonly string[]).includes(s));
  const outDir = arg('out') ?? RESULTS_DIR;
  const concurrency = Number(arg('concurrency') ?? (ownMachine ? 1 : 4));
  const itemTimeoutMs = Number(arg('timeout-ms') ?? (ownMachine ? 20 * 60_000 : 180_000));
  const maxUsd = arg('max-usd') ? Number(arg('max-usd')) : undefined;
  const capUsd = arg('cap-usd') ? Number(arg('cap-usd')) : undefined;
  const useSnapshot = !flag('live-content') && hasSnapshot();
  // --variant "reasoning off": the same model run a second way; kept as its own row.
  const variant = arg('variant');
  const slug = slugOf(baseUrl, modelId) + (variant ? `--${variant.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : '');
  const outPath = join(outDir, `${slug}.json`);
  mkdirSync(outDir, { recursive: true });
  mkdirSync(PARTIAL_DIR, { recursive: true });

  const meter = createMeter({
    fetch: network,
    ...(flag('no-think') ? { rewriteBody: (body: Record<string, unknown>) => ({ ...body, reasoning_effort: 'none' }) } : {}),
    ...(arg('rpm') ? { requestsPerMinute: Number(arg('rpm')) } : {}),
  });
  const hub = createModelHub({ storage: createMemoryStorage(), origin: 'http://localhost:5173', fetch: meter.fetch, probeTimeoutMs: ownMachine ? 15 * 60_000 : 120_000 });
  const draft = { preset, protocol, baseUrl, model: modelId, label: modelId, reach: classifyReach(baseUrl) };

  say(`[${stamp()}] ${modelId} @ ${local ? 'local' : new URL(baseUrl).host} · ${size} exam ${EXAM_VERSION} · ${langs.join(',')} · content ${useSnapshot ? `snapshot ${snapshotDate()?.slice(0, 16)}` : 'LIVE (not frozen)'}`);
  const spendBefore = router ? await openRouterUsage(baseUrl, key) : null;
  if (router && capUsd !== undefined && spendBefore !== null && spendBefore >= capUsd) {
    say(`spend cap reached ($${spendBefore.toFixed(3)} ≥ $${capUsd}); not starting`);
    return 3;
  }
  const pricing = router ? await openRouterPrice(baseUrl, modelId) : null;

  const test = await hub.test(draft, key);
  if (!test.ok) {
    say(`connection test failed: [${test.error?.code}] ${test.error?.message}`);
    return 1;
  }
  await hub.save({ ...draft, capabilities: test.capabilities }, key);
  const model: TutorModel | null = await hub.active();
  if (!model) {
    say('no active model after saving the connection');
    return 1;
  }
  say(`[${stamp()}] connected · ${JSON.stringify({ ...test.capabilities, probedAt: undefined })} · probe ${test.latencyMs ?? '?'} ms`);

  const content = createDiskContentRepo(useSnapshot);
  const tools = createLanguageTools(content);
  // The conversation test: for every language of this run that has a learner script. It is played
  // on its own frozen content, or on the live files when none is frozen — never on the paper's,
  // whose tasks may be older than the scripts' step numbers.
  const talkSnapshot = !flag('live-content') && hasSnapshot(CONVERSATION_SNAPSHOT_DIR);
  const talkContent = createDiskContentRepo(talkSnapshot, CONVERSATION_SNAPSHOT_DIR);
  const talkTools = createLanguageTools(talkContent);
  const scripts = new Map<LangCode, ConversationFile>();
  if (size === 'full' && !flag('no-conversation') && (!sections || sections.includes('conversation'))) {
    for (const lang of langs) {
      try {
        const loaded = loadConversationFile(lang, { tasks: await talkContent.tasks(lang), grammar: await talkContent.grammar(lang), tools: talkTools }, io.conversationsDir);
        if (loaded) scripts.set(lang, loaded.file);
      } catch (error) {
        say(`[${stamp()}] ${lang}: the conversation test is left out — ${String((error as Error).message).split('\n').slice(0, 4).join(' ')}`);
      }
    }
    const without = langs.filter((lang) => !scripts.has(lang));
    if (without.length) say(`[${stamp()}] no conversation test for ${without.join(', ')} (no learner script)`);
  }
  const conversation: ConversationDeps = { engine: createEngine({ timeZone: 'UTC' }), createTutor, scripts: (lang) => scripts.get(lang), content: talkContent, tools: talkTools, appLimits: flag('app-limits') };
  const existing: ModelResultFile | null = existsSync(outPath) ? (JSON.parse(readFileSync(outPath, 'utf8')) as ModelResultFile) : null;
  const notes = new Set(existing?.runNotes ?? []);
  if (arg('note')) notes.add(arg('note') as string);
  if (flag('no-think')) notes.add('Run with reasoning switched off (reasoning_effort "none").');
  if (!useSnapshot) notes.add('Run against live content files, not a frozen snapshot.');
  if (flag('app-limits')) notes.add('Conversation test sat with the app\'s own time limits on the tutor\'s bookkeeping.');
  const file: ModelResultFile = {
    slug,
    model: modelId,
    endpoint: router ? 'openrouter' : local ? 'local' : new URL(baseUrl).host,
    label: model.label,
    ...(variant ? { variant } : {}),
    ...(ownMachine ? { selfHosted: true } : {}),
    capabilities: test.capabilities,
    pricing: pricing ? { prompt: pricing.prompt, completion: pricing.completion } : existing?.pricing,
    runNotes: [...notes],
    languages: existing?.languages ?? {},
    updatedAt: new Date().toISOString(),
  };
  const save = () => {
    file.updatedAt = new Date().toISOString();
    writeFileSync(outPath, `${JSON.stringify(file, null, 1)}\n`);
  };

  let failures = 0;
  for (const lang of langs) {
    // --skip-done: a language that already has a complete result under this exam version is
    // left alone, so the same command can be run again after an interruption.
    const done = file.languages[lang];
    // With --sections, "done" means the result already holds every one of those sections.
    const held = new Set((done?.items ?? []).map((item) => item.section));
    if (done?.items.some(neverOpened)) held.delete('conversation');
    if (flag('skip-done') && done && !done.error && done.items.length && done.examVersion === EXAM_VERSION && done.size === size && (!sections || sections.every((section) => held.has(section)))) {
      say(`[${stamp()}] ${lang} already done; skipped`);
      continue;
    }
    // Asked for the conversation test alone, in a language that has no learner script: nothing to sit.
    if (sections?.length && sections.every((section) => section === 'conversation') && !scripts.has(lang)) {
      say(`[${stamp()}] ${lang}: no learner script, so no conversation test; skipped`);
      continue;
    }
    // The account's own figure lags by a minute or so, so the running total is what the key
    // had spent when we started plus what this run's responses say they cost — or the
    // account's figure now, if other runs have pushed it higher.
    const live = router && capUsd !== undefined ? await openRouterUsage(baseUrl, key) : null;
    const spentNow = spendBefore !== null ? Math.max(spendBefore + meter.usage().costUsd, live ?? 0) : null;
    if (router && spentNow !== null) {
      if (capUsd !== undefined && spentNow >= capUsd) {
        say(`[${stamp()}] spend cap reached ($${spentNow.toFixed(3)} ≥ $${capUsd}); stopping before ${lang}`);
        break;
      }
      if (maxUsd !== undefined && meter.usage().costUsd >= maxUsd) {
        say(`[${stamp()}] this run has cost $${meter.usage().costUsd.toFixed(3)} ≥ $${maxUsd}; stopping before ${lang}`);
        break;
      }
    }
    const partialPath = join(PARTIAL_DIR, `${slug}.${lang}.${size}.json`);
    let resume: ExamCheckpoint | undefined = flag('resume') && existsSync(partialPath) ? (JSON.parse(readFileSync(partialPath, 'utf8')) as ExamCheckpoint) : undefined;
    // Only the conversations that never began are sat again; the others were played on the same content and stand.
    if (flag('resume') && flag('merge') && !resume && done && !done.error && done.examVersion === EXAM_VERSION && done.size === size && done.items.some(neverOpened) && (done.livePrompts ?? 1) === LIVE_PROMPTS_EDITION
      && done.conversationContent?.fingerprint === contentFingerprint(lang, talkSnapshot, CONVERSATION_SNAPSHOT_DIR)) {
      resume = { version: done.examVersion, lang, size, seed: done.seed, items: done.items.filter((item) => item.section === 'conversation' && !neverOpened(item)) };
      say(`[${stamp()}] ${lang}: ${done.items.filter(neverOpened).length} conversation(s) that never opened are sat again`);
    }
    const usageStart = meter.usage();
    const started = Date.now();
    let lastShown = 0;
    let result: ExamResult;
    try {
      result = await runExam(model, lang, { content, tools, renderText: renderTextPng, meter, conversation }, {
        size,
        seed: arg('seed'),
        sections,
        concurrency,
        itemTimeoutMs,
        resume,
        onCheckpoint: (checkpoint) => writeFileSync(partialPath, JSON.stringify(checkpoint)),
        onProgress: (p) => {
          const now = Date.now();
          if (p.done === p.total || now - lastShown > (local ? 60_000 : 15_000)) {
            lastShown = now;
            say(`[${stamp()}]   ${lang} ${p.done}/${p.total} (${p.section})`);
          }
        },
      });
    } catch (error) {
      failures++;
      const code = error instanceof ExamCancelled ? 'cancelled' : ((error as { code?: string }).code ?? 'error');
      say(`[${stamp()}] ${lang} FAILED [${code}] ${String((error as Error).message ?? error).slice(0, 300)}`);
      if (!file.languages[lang]) {
        file.languages[lang] = { size, date: new Date().toISOString(), examVersion: EXAM_VERSION, promptsVersion: '', seed: arg('seed') ?? PAPER_SEED, contentFingerprint: contentFingerprint(lang, useSnapshot), sections: {}, speed: null, durationMs: Date.now() - started, usage: { requests: 0, promptTokens: 0, completionTokens: 0, reasoningTokens: 0 }, items: [], samples: [], error: code };
        save();
      }
      if (['auth', 'quota', 'network', 'model-not-found', 'permission'].includes(code)) break;
      continue;
    }

    // Let the last streamed responses finish reporting their usage.
    await new Promise((r) => setTimeout(r, 300));
    const usageEnd = meter.usage();
    const fingerprint = contentFingerprint(lang, useSnapshot);
    const usage = {
      requests: usageEnd.requests - usageStart.requests,
      promptTokens: usageEnd.promptTokens - usageStart.promptTokens,
      completionTokens: usageEnd.completionTokens - usageStart.completionTokens,
      reasoningTokens: usageEnd.reasoningTokens - usageStart.reasoningTokens,
    };
    const cost = usageEnd.costReported ? Math.round((usageEnd.costUsd - usageStart.costUsd) * 1e6) / 1e6 : undefined;
    // --merge: some sections were sat again (e.g. against corrected content); the rest is kept.
    const prior = flag('merge') && sections?.length ? file.languages[lang] : undefined;
    let entry: LangResult;
    if (prior && !prior.error && prior.size === size && prior.examVersion === result.examVersion) {
      const again = new Set<string>(sections);
      const merged = [...prior.items.filter((item) => !again.has(item.section)), ...result.items];
      const items = local ? dropLocalTimeouts(merged) : merged;
      // Readings stay with the result: a judgement only counts for the words it was made for.
      const rolled = summarise(items, prior.readings);
      entry = {
        ...prior,
        sections: rolled.sections,
        bands: rolled.bands,
        conversation: rolled.conversation,
        speed: rolled.speed,
        durationMs: prior.durationMs + (Date.now() - started),
        usage: {
          requests: prior.usage.requests + usage.requests,
          promptTokens: prior.usage.promptTokens + usage.promptTokens,
          completionTokens: prior.usage.completionTokens + usage.completionTokens,
          reasoningTokens: prior.usage.reasoningTokens + usage.reasoningTokens,
        },
        ...(cost !== undefined || prior.costUsd !== undefined ? { costUsd: Math.round(((prior.costUsd ?? 0) + (cost ?? 0)) * 1e6) / 1e6 } : {}),
        items,
        samples: items.flatMap((item) => item.samples ?? []),
        resat: { sections: [...again] as SectionId[], date: new Date(result.startedAt).toISOString(), contentFingerprint: fingerprint, contentCommit: contentCommit(useSnapshot) ?? undefined },
      };
    } else {
      entry = {
        size,
        date: new Date(result.startedAt).toISOString(),
        examVersion: result.examVersion,
        promptsVersion: result.promptsVersion,
        seed: result.seed,
        contentFingerprint: fingerprint,
        contentCommit: contentCommit(useSnapshot) ?? undefined,
        sections: result.sections,
        bands: result.bands,
        conversation: result.conversation,
        speed: result.speed,
        durationMs: Date.now() - started,
        usage,
        ...(cost !== undefined ? { costUsd: cost } : {}),
        items: result.items,
        samples: result.samples,
      };
      if (local && result.items.some((item) => item.error === 'timeout')) {
        const items = dropLocalTimeouts(result.items);
        const rolled = summarise(items);
        entry = { ...entry, items, sections: rolled.sections, bands: rolled.bands, conversation: rolled.conversation, speed: rolled.speed };
      }
    }
    if (entry.conversation && result.items.some((item) => item.section === 'conversation')) {
      entry.conversationContent = { fingerprint: contentFingerprint(lang, talkSnapshot, CONVERSATION_SNAPSHOT_DIR), commit: contentCommit(talkSnapshot, CONVERSATION_SNAPSHOT_DIR) ?? undefined };
      entry.livePrompts = LIVE_PROMPTS_EDITION;
    }
    file.languages[lang] = entry;
    save();
    rmSync(partialPath, { force: true });

    const verdict = judge(lang, entry.sections, entry.speed, undefined, entry.bands, entry.conversation ?? null);
    const talk = entry.conversation ? ` · conversation ${Math.round(entry.conversation.score * 100)} (${Object.entries(entry.conversation.byLevel).map(([level, score]) => `${level} ${Math.round((score ?? 0) * 100)}`).join(' ')}; not yet read)` : '';
    const line = Object.entries(entry.sections)
      .map(([id, s]) => `${id} ${Math.round((s?.score ?? 0) * 100)}`)
      .join(' · ');
    say(`[${stamp()}] ${lang} → ${verdict.verdict.toUpperCase()}${verdict.beginnersOnly ? ' (beginners only)' : ''} ${Math.round(verdict.score * 100)} · basic ${verdict.basic !== undefined ? Math.round(verdict.basic * 100) : '–'} · intermediate ${verdict.intermediate !== undefined ? Math.round(verdict.intermediate * 100) : '–'}${talk} · ${line}${entry.costUsd !== undefined ? ` · $${entry.costUsd.toFixed(4)}` : ''} · ${Math.round(entry.durationMs / 1000)} s · ${entry.usage.requests} requests`);
  }

  if (flag('unload') && local) {
    await network(`${new URL(baseUrl).origin}/api/generate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: modelId, keep_alive: 0 }) }).catch(() => undefined);
    say(`[${stamp()}] asked the server to unload ${modelId}`);
  }
  if (router) say(`[${stamp()}] run cost $${meter.usage().costUsd.toFixed(4)} (as reported per request, probe included) · key total before this run $${spendBefore?.toFixed(4) ?? '?'}`);
  // The page and the board are built from the published results only.
  if (outDir === RESULTS_DIR) writeReadme();
  say(`[${stamp()}] result kept in ${outPath}`);
  return failures ? 1 : 0;
}

/* ───────────────────────────── the read checks ───────────────────────────── */

function resultFiles(dir: string): Array<{ path: string; file: ModelResultFile }> {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => ({ path: join(dir, name), file: JSON.parse(readFileSync(join(dir, name), 'utf8')) as ModelResultFile }));
}

/** How many readers have judged every line of a cell. */
function completeReadings(entry: LangResult): number {
  const lines = entry.conversation?.lines ?? 0;
  return (entry.readings ?? []).filter((reading) => lines > 0 && summarise(entry.items, [reading]).conversation?.readLines === lines).length;
}

/** Write a sheet for every model × language that has sat the conversation test and still needs a reader. */
async function judgeSheets({ flag, arg, say }: Cli): Promise<number> {
  const dir = arg('judge-sheet') ?? JUDGE_DIR;
  const resultsDir = arg('out') ?? RESULTS_DIR;
  const wanted = Number(arg('readers') ?? 1);
  const only = arg('langs')?.split(',');
  const model = arg('model');
  // The scene and the goal a reader sees are those the conversation was played on, not the paper's.
  const content = createDiskContentRepo(!flag('live-content') && hasSnapshot(CONVERSATION_SNAPSHOT_DIR), CONVERSATION_SNAPSHOT_DIR);
  const tools = createLanguageTools(content);
  mkdirSync(join(dir, 'sheets'), { recursive: true });
  const indexPath = join(dir, 'index.json');
  const index: Record<string, { slug: string; model: string; lang: LangCode; lines: number; written: string }> = existsSync(indexPath) ? JSON.parse(readFileSync(indexPath, 'utf8')) : {};
  let written = 0;
  for (const { file } of resultFiles(resultsDir)) {
    if (model && !file.slug.includes(model) && file.model !== model) continue;
    for (const [lang, entry] of Object.entries(file.languages) as Array<[LangCode, LangResult]>) {
      if (!talkOf(entry) || !entry || entry.error || (only && !only.includes(lang))) continue;
      if (completeReadings(entry) >= wanted) continue;
      const tasks = await content.tasks(lang);
      let script: ConversationFile | undefined;
      try {
        script = loadConversationFile(lang, { tasks, grammar: await content.grammar(lang), tools })?.file;
      } catch {
        script = undefined; // the English of the learner's lines is a help, not a need
      }
      const sheet = buildJudgeSheet(file.slug, lang, entry.items, { tasks, ...(script ? { file: script } : {}) });
      if (!sheet) continue;
      writeFileSync(join(dir, 'sheets', `${sheet.sheet}.json`), `${JSON.stringify(sheet, null, 1)}\n`);
      index[sheet.sheet] = { slug: file.slug, model: file.model, lang, lines: sheet.conversations.reduce((n, c) => n + c.lines.length, 0), written: new Date().toISOString() };
      written++;
    }
  }
  // The index says whose sheet is whose: it stays here, and is never given to a reader.
  writeFileSync(indexPath, `${JSON.stringify(index, null, 1)}\n`);
  say(`${written} sheet(s) written to ${join(dir, 'sheets')} — give readers the sheets only; ${indexPath} names the models and stays with you`);
  if (!written) say('nothing to read: no result has an unread conversation test');
  return 0;
}

/** Take judgement files in: check them against the stored lines, keep them with the result, re-compute, report. */
async function takeJudgements({ arg, say }: Cli): Promise<number> {
  const source = arg('judgements');
  const resultsDir = arg('out') ?? RESULTS_DIR;
  if (!source || !existsSync(source)) {
    say(`no judgement file at ${source ?? '(nothing given)'}`);
    return 2;
  }
  const paths = statSync(source).isDirectory() ? readdirSync(source).filter((name) => name.endsWith('.json')).sort().map((name) => join(source, name)) : [source];
  const files = resultFiles(resultsDir);
  const cells = new Map<string, { path: string; file: ModelResultFile; lang: LangCode }>();
  for (const { path, file } of files) for (const lang of Object.keys(file.languages) as LangCode[]) cells.set(sheetIdOf(file.slug, lang), { path, file, lang });
  let bad = 0;
  const touched = new Set<string>();
  for (const path of paths) {
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      say(`${path}: not JSON`);
      bad++;
      continue;
    }
    const parsed = zJudgementFile.safeParse(raw);
    if (!parsed.success) {
      say(`${path}: not a judgement file — ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
      bad++;
      continue;
    }
    const cell = cells.get(parsed.data.sheet);
    const entry = cell?.file.languages[cell.lang];
    if (!cell || !entry) {
      say(`${path}: no result matches sheet ${parsed.data.sheet}`);
      bad++;
      continue;
    }
    const applied = applyJudgements(entry.items, parsed.data, new Date().toISOString());
    const kept = Object.keys(applied.reading.lines).length;
    if (!kept) {
      say(`${path}: none of its ${parsed.data.judgements.length} judgement(s) fits the stored lines (the conversations were sat again since the sheet was made?)`);
      bad++;
      continue;
    }
    entry.readings = mergeReadings(entry.readings ?? [], applied.reading);
    const rolled = summarise(entry.items, entry.readings);
    entry.conversation = rolled.conversation;
    touched.add(cell.path);
    const summary = rolled.conversation;
    say(`${path}: ${parsed.data.reader} judged ${kept} line(s) of ${cell.file.slug} ${cell.lang}${applied.missing.length ? `, ${applied.missing.length} not judged` : ''}${applied.stale.length ? `, ${applied.stale.length} judgement(s) did not fit a stored line and were left out` : ''} → ${summary?.read ? `read: conversation ${Math.round(summary.score * 100)}` : `not yet read in full (${summary?.readLines}/${summary?.lines} lines)`}`);
    const split = disagreementsOf(entry.items, entry.readings);
    if (split.length) {
      say(`  readers disagree on ${new Set(split.map((d) => d.line)).size} line(s); each counts for half until a third reader settles it:`);
      for (const d of split.slice(0, 40)) say(`    ${d.line} · ${d.check}: ${Object.entries(d.votes).map(([reader, vote]) => `${reader} ${vote ? 'yes' : 'no'}`).join(', ')}`);
    }
  }
  for (const { path, file } of files) {
    if (!touched.has(path)) continue;
    file.updatedAt = new Date().toISOString();
    writeFileSync(path, `${JSON.stringify(file, null, 1)}\n`);
  }
  if (touched.size && resultsDir === RESULTS_DIR) writeReadme();
  return bad ? 1 : 0;
}
