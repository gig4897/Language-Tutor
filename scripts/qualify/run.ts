/**
 * Run the model qualification exam against one model and (re)build docs/models/README.md.
 *
 *   pnpm exec tsx scripts/qualify/run.ts --base-url <url> --model <id> [options]
 *
 *   --base-url <url>      OpenAI-compatible base URL (…/v1), or an Anthropic one with --protocol anthropic
 *   --model <id>          model name as the endpoint knows it
 *   --key <key>           API key (or env LLM_KEY). Never printed, logged or written to a file.
 *   --langs es,fr,…       languages to run (default: all seven)
 *   --quick | --full      exam size (default: quick)
 *   --out <dir>           where result files go (default: docs/models/results)
 *   --preset <id>         provider preset (default: ollama for localhost, openrouter-key for OpenRouter, else custom)
 *   --protocol <p>        openai-compatible (default) | anthropic
 *   --concurrency <n>     items in flight at once (default: 1 local, 4 remote)
 *   --timeout-ms <n>      per-item time limit (default: 20 min local, 3 min remote)
 *   --sections a,b        only these sections
 *   --merge               with --sections: sit those sections again and keep the rest of an earlier result
 *                         (used to re-check grammar-dependent sections after the content packs were corrected)
 *   --seed <s>            item-selection seed (default: the exam version)
 *   --max-usd <x>         stop before the next language once this run has cost more than x (OpenRouter)
 *   --cap-usd <x>         stop before the next language once the key's total spend exceeds x (OpenRouter)
 *   --rpm <n>             start at most n model requests per minute (some providers cap new accounts at 20)
 *   --no-think            ask the server not to "think" before answering (local reasoning models on CPU)
 *   --variant "<text>"    run the same model a second way (e.g. "reasoning off") and keep it as a separate row
 *   --note "<text>"       a run note recorded in the result file and shown on the page
 *   --unload              tell Ollama to unload the model afterwards
 *   --resume              continue languages that were interrupted
 *   --freeze              snapshot the content the exam reads, then exit (do this once per ladder)
 *   --live-content        ignore the snapshot and read the live content files
 *   --rescore             re-apply the current scoring to the replies stored in every result file (no model
 *                         calls), re-compute section scores, rebuild the page and exit
 *   --readme-only         rebuild docs/models/README.md from the result files and exit
 *
 * For OpenRouter behind this sandbox's proxy: NODE_USE_ENV_PROXY=1 … --key proxy-injected
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LANG_CODES, isLangCode } from '../../src/contracts/languages';
import type { LangCode } from '../../src/contracts/languages';
import type { ModelProtocol, TutorModel } from '../../src/contracts/model';
import { createLanguageTools } from '../../src/lang';
import { classifyReach, createMemoryStorage, createModelHub } from '../../src/llm';
import { EXAM_VERSION, ExamCancelled, SECTIONS, judge, regrade, runExam, summarise } from '../../src/qualify';
import type { ExamCheckpoint, ExamResult, ItemResult, SectionId } from '../../src/qualify';
import {
  PARTIAL_DIR, RESULTS_DIR, contentCommit, contentFingerprint, createDiskContentRepo, createMeter, freezeContent, hasSnapshot, isOpenRouter, openRouterPrice, openRouterUsage, renderTextPng,
  slugOf, snapshotDate,
} from './lib';
import { writeReadme } from './report';
import type { LangResult, ModelResultFile } from './report';

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const arg = (name: string): string | undefined => {
  const at = argv.indexOf(`--${name}`);
  return at !== -1 ? argv[at + 1] : undefined;
};
const say = (line = '') => process.stdout.write(`${line}\n`);
const stamp = () => new Date().toISOString().slice(11, 19);

/**
 * On the shared CPU-only test machine a long item can run out of time through no fault of the
 * model. For local runs such items are left out of the scores (and counted in a run note)
 * instead of being scored zero. Hosted models keep their timeouts: there the wait is real.
 */
function dropLocalTimeouts(items: ItemResult[]): ItemResult[] {
  return items.map((item) => (item.error === 'timeout' && !item.skipped ? { ...item, skipped: true } : item));
}

async function main(): Promise<number> {
  if (flag('freeze')) {
    freezeContent();
    say(`content snapshot written (${LANG_CODES.map((l) => `${l} ${contentFingerprint(l, true)}`).join(' · ')})`);
    return 0;
  }
  if (flag('rescore')) {
    const tools = createLanguageTools(createDiskContentRepo());
    let changed = 0;
    for (const name of readdirSync(RESULTS_DIR).filter((f) => f.endsWith('.json'))) {
      const path = join(RESULTS_DIR, name);
      const file = JSON.parse(readFileSync(path, 'utf8')) as ModelResultFile;
      for (const [lang, entry] of Object.entries(file.languages) as Array<[LangCode, LangResult]>) {
        if (!entry || entry.error || !entry.items.length) continue;
        const regraded = regrade(lang, entry.items, tools);
        const items = file.endpoint === 'local' ? dropLocalTimeouts(regraded) : regraded;
        changed += items.filter((item, i) => item !== entry.items[i]).length;
        const rolled = summarise(items);
        file.languages[lang] = { ...entry, items, sections: rolled.sections, speed: rolled.speed };
      }
      writeFileSync(path, `${JSON.stringify(file, null, 1)}\n`);
    }
    writeReadme();
    say(`re-scored: ${changed} item score(s) raised; docs/models/README.md rebuilt`);
    return 0;
  }
  if (flag('readme-only')) {
    writeReadme();
    say('docs/models/README.md rebuilt');
    return 0;
  }

  const baseUrl = arg('base-url');
  const modelId = arg('model');
  if (!baseUrl || !modelId) {
    say('usage: tsx scripts/qualify/run.ts --base-url <url> --model <id> [--key <key>] [--langs es,fr] [--quick|--full] [--out <dir>]  (see the file header for all options)');
    return 2;
  }
  const key = arg('key') ?? process.env.LLM_KEY;
  const protocol = (arg('protocol') ?? 'openai-compatible') as ModelProtocol;
  const local = /\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(baseUrl);
  const router = isOpenRouter(baseUrl);
  const preset = arg('preset') ?? (protocol === 'anthropic' ? 'anthropic' : router ? 'openrouter-key' : local ? 'ollama' : 'custom');
  const size = flag('full') ? 'full' : 'quick';
  const langs = (arg('langs')?.split(',').map((s) => s.trim()).filter(Boolean) ?? [...LANG_CODES]).filter(isLangCode);
  const sections = arg('sections')?.split(',').filter((s): s is SectionId => (SECTIONS as readonly string[]).includes(s));
  const outDir = arg('out') ?? RESULTS_DIR;
  const concurrency = Number(arg('concurrency') ?? (local ? 1 : 4));
  const itemTimeoutMs = Number(arg('timeout-ms') ?? (local ? 20 * 60_000 : 180_000));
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
    ...(flag('no-think') ? { rewriteBody: (body: Record<string, unknown>) => ({ ...body, reasoning_effort: 'none' }) } : {}),
    ...(arg('rpm') ? { requestsPerMinute: Number(arg('rpm')) } : {}),
  });
  const hub = createModelHub({ storage: createMemoryStorage(), origin: 'http://localhost:5173', fetch: meter.fetch, probeTimeoutMs: local ? 15 * 60_000 : 120_000 });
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
  const existing: ModelResultFile | null = existsSync(outPath) ? (JSON.parse(readFileSync(outPath, 'utf8')) as ModelResultFile) : null;
  const notes = new Set(existing?.runNotes ?? []);
  if (arg('note')) notes.add(arg('note') as string);
  if (flag('no-think')) notes.add('Run with reasoning switched off (reasoning_effort "none").');
  if (!useSnapshot) notes.add('Run against live content files, not a frozen snapshot.');
  const file: ModelResultFile = {
    slug,
    model: modelId,
    endpoint: router ? 'openrouter' : local ? 'local' : new URL(baseUrl).host,
    label: model.label,
    ...(variant ? { variant } : {}),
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
    // The account's own figure lags by a minute or so, so the running total is what the key
    // had spent when we started plus what this run's responses say they cost.
    const spentNow = spendBefore !== null ? spendBefore + meter.usage().costUsd : null;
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
    const resume: ExamCheckpoint | undefined = flag('resume') && existsSync(partialPath) ? (JSON.parse(readFileSync(partialPath, 'utf8')) as ExamCheckpoint) : undefined;
    const usageStart = meter.usage();
    const started = Date.now();
    let lastShown = 0;
    let result: ExamResult;
    try {
      result = await runExam(model, lang, { content, tools, renderText: renderTextPng, meter }, {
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
        file.languages[lang] = { size, date: new Date().toISOString(), examVersion: EXAM_VERSION, promptsVersion: '', seed: arg('seed') ?? EXAM_VERSION, contentFingerprint: contentFingerprint(lang, useSnapshot), sections: {}, speed: null, durationMs: Date.now() - started, usage: { requests: 0, promptTokens: 0, completionTokens: 0, reasoningTokens: 0 }, items: [], samples: [], error: code };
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
      const rolled = summarise(items);
      entry = {
        ...prior,
        sections: rolled.sections,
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
        entry = { ...entry, items, sections: rolled.sections, speed: rolled.speed };
      }
    }
    file.languages[lang] = entry;
    save();
    rmSync(partialPath, { force: true });

    const verdict = judge(lang, entry.sections, entry.speed);
    const line = Object.entries(entry.sections)
      .map(([id, s]) => `${id} ${Math.round((s?.score ?? 0) * 100)}`)
      .join(' · ');
    say(`[${stamp()}] ${lang} → ${verdict.verdict.toUpperCase()} ${Math.round(verdict.score * 100)} · ${line}${entry.costUsd !== undefined ? ` · $${entry.costUsd.toFixed(4)}` : ''} · ${Math.round(entry.durationMs / 1000)} s · ${entry.usage.requests} requests`);
  }

  if (flag('unload') && local) {
    await fetch(`${new URL(baseUrl).origin}/api/generate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: modelId, keep_alive: 0 }) }).catch(() => undefined);
    say(`[${stamp()}] asked the server to unload ${modelId}`);
  }
  if (router) say(`[${stamp()}] run cost $${meter.usage().costUsd.toFixed(4)} (as reported per request, probe included) · key total before this run $${spendBefore?.toFixed(4) ?? '?'}`);
  writeReadme();
  return failures ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    const e = error as { name?: string; code?: string; message?: string };
    say(`FAILED ${e?.name ?? 'Error'}${e?.code ? ` [${e.code}]` : ''}: ${e?.message ?? String(error)}`);
    process.exit(1);
  },
);
