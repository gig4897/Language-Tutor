/**
 * The wider run, as one command: open models under 250B parameters, tested on the paper and then
 * in conversation.
 *
 *   pnpm exec tsx scripts/qualify/ladder.ts                 # show the plan and what it costs; calls no model
 *   NODE_USE_ENV_PROXY=1 pnpm exec tsx scripts/qualify/ladder.ts --go --spend 10 --key-env OPENROUTER_KEY
 *
 *   --go                  run it (without this, the plan is only printed)
 *   --spend <usd>         stop once this much has been spent by this command; required with --go
 *   --key-env <NAME>      environment variable that holds the OpenRouter key (default LLM_KEY); or --key <key>
 *   --minutes <n>         start no new model after this many minutes (default 100); run the same command again to carry on
 *   --only <part>         tested | hostable | workstation
 *   --models a,b          only these model ids
 *
 * What is tested, and what is not (the owner's decision, 2026-12-29): only models with fewer than
 * 250B parameters, and no frontier models. See `inScope` in candidates.ts.
 *
 * The conversation test costs about three times the paper, and every line of it has to be read,
 * so a model sits it only in the languages where its paper is at least usable: a model that is
 * not acceptable on paper cannot become acceptable by talking.
 *
 * Every model is run with --full --resume --skip-done, so the command can be stopped and run
 * again as often as needed: what is done is left alone. It reads what the ACCOUNT has left
 * before each step (not the key's own limit) and stops rather than run dry mid-language.
 */
import { existsSync, readFileSync } from 'node:fs';
import { LANG_CODES } from '../../src/contracts/languages';
import type { LangCode } from '../../src/contracts/languages';
import { LIVE_PROMPTS_EDITION, judge } from '../../src/qualify';
import { CANDIDATES, MARGIN, MAX_PARAMS_B, TOKENS, candidateUsd, estimateUsd, inScope } from './candidates';
import type { Candidate } from './candidates';
import { runCli } from './cli';
import { CONVERSATION_SNAPSHOT_DIR, SNAPSHOT_INFO_PATH, contentCommit, freezeContent, hasSnapshot, neverOpened, openRouterCredit, restoreSnapshot } from './lib';
import type { SnapshotInfo } from './lib';
import { metaOf } from './models';
import { loadResults } from './report';
import type { ModelResultFile } from './report';

export const OPENROUTER = 'https://openrouter.ai/api/v1';

export type Part = 'tested' | Candidate['group'];

export interface Step {
  part: Part;
  model: string;
  variant?: string;
  /** Sit the paper first (a new model). The conversation test always follows, where it is due. */
  paper: boolean;
  /** Languages due the conversation test; known in advance only for a model already on the table. */
  langs?: LangCode[];
  /** Arguments every run of this model takes. */
  args: string[];
  /** Estimated US$, margin included. For a new model: the most it can cost, all seven conversations. */
  usd: number;
}

const variantArgs = (variant: string | undefined) => (variant ? ['--variant', variant, ...(/reasoning off/i.test(variant) ? ['--no-think'] : [])] : []);
const REASONING_OFF = 'reasoning off';

/** The languages in which a model's paper is at least usable — the ones it sits the conversation test in. */
export function langsDue(file: ModelResultFile): LangCode[] {
  return LANG_CODES.filter((lang) => {
    const result = file.languages[lang];
    if (!result || result.error || !result.items.length) return false;
    return judge(lang, result.sections, result.speed, undefined, result.bands, null).verdict !== 'poor';
  });
}

/** Has it talked in this language, from the first line to the last? */
const holdsConversation = (file: ModelResultFile, lang: LangCode) => {
  if ((file.languages[lang]?.livePrompts ?? 1) !== LIVE_PROMPTS_EDITION) return false;
  const items = file.languages[lang]?.items ?? [];
  return items.some((item) => item.section === 'conversation') && !items.some(neverOpened);
};

/** What the conversation test costs a model already on the table, from the tokens its own paper took. */
export function conversationUsd(file: ModelResultFile, langs: number): number {
  const results = Object.values(file.languages).filter((r) => r && !r.error);
  const perLang = results.reduce((sum, r) => sum + (r?.usage.completionTokens ?? 0), 0) / Math.max(1, results.length);
  const price: [number, number] = [file.pricing?.prompt ?? 0, file.pricing?.completion ?? 0];
  return estimateUsd(price, false, { paperLangs: 0, conversationLangs: langs, outputFactor: Math.max(1, perLang / TOKENS.paperOut) });
}

/** The run, in order: the models already on the table, then new ones, the smallest class first. */
export function stepsFor(tested: readonly ModelResultFile[]): Step[] {
  const steps: Step[] = [];
  for (const file of tested) {
    if (file.endpoint !== 'openrouter' || !inScope(metaOf(file.model))) continue;
    // A new model whose paper was cut short (by its own spending cap, say) finishes that first.
    const candidate = CANDIDATES.find((c) => c.id === file.model);
    const missing = LANG_CODES.filter((lang) => !file.languages[lang]?.items.length);
    if (candidate && missing.length && missing.length < LANG_CODES.length) {
      const costs = Object.values(file.languages).flatMap((r) => (r?.costUsd ? [r.costUsd] : []));
      const perLang = costs.reduce((sum, usd) => sum + usd, 0) / Math.max(1, costs.length);
      const talk = conversationUsd(file, LANG_CODES.length);
      steps.push({ part: candidate.group, model: file.model, ...(file.variant ? { variant: file.variant } : {}), paper: true, args: variantArgs(file.variant), usd: perLang * missing.length + talk });
      continue;
    }
    const langs = langsDue(file).filter((lang) => !holdsConversation(file, lang));
    if (langs.length) steps.push({ part: 'tested', model: file.model, ...(file.variant ? { variant: file.variant } : {}), paper: false, langs, args: variantArgs(file.variant), usd: conversationUsd(file, langs.length) });
  }
  const have = new Set(tested.map((file) => file.model));
  for (const group of ['hostable', 'workstation'] as const) {
    for (const candidate of CANDIDATES.filter((c) => c.group === group)) {
      if (have.has(candidate.id)) continue; // its paper is on the table: it is a "tested" step now
      const variant = candidate.noThink ? REASONING_OFF : undefined;
      steps.push({ part: group, model: candidate.id, ...(variant ? { variant } : {}), paper: true, args: variantArgs(variant), usd: candidateUsd(candidate) });
    }
  }
  const order: Part[] = ['tested', 'hostable', 'workstation'];
  return steps.sort((a, b) => order.indexOf(a.part) - order.indexOf(b.part));
}

const usd = (x: number) => `$${x.toFixed(2)}`;
const nameOf = (id: string) => metaOf(id)?.name ?? id;

export function describePlan(tested: readonly ModelResultFile[]): string[] {
  const steps = stepsFor(tested);
  const total = (part?: Part) => steps.filter((s) => !part || s.part === part).reduce((sum, s) => sum + s.usd, 0);
  const out = [`Open models under ${MAX_PARAMS_B}B only. Estimates include ${Math.round((MARGIN - 1) * 100)} % for retries and dearer providers; read each as "give or take half".`, ''];
  const heads: Array<[Part, string]> = [
    ['tested', 'Already on the table: the conversation test, in the languages where the paper is at least usable'],
    ['hostable', 'New, 36B and under: the paper, then the conversation test where it is due'],
    ['workstation', `New, 37B to ${MAX_PARAMS_B}B: the paper, then the conversation test where it is due`],
  ];
  for (const [part, head] of heads) {
    const mine = steps.filter((s) => s.part === part);
    if (!mine.length) continue;
    out.push(`${usd(total(part)).padStart(7)}  ${head} — ${mine.length} model(s)`);
    for (const s of mine) out.push(`         ${usd(s.usd).padStart(6)}  ${nameOf(s.model)}${s.variant ? ` (${s.variant})` : ''}${s.langs ? `: ${s.langs.join(' ')}` : ''}`);
    out.push('');
  }
  out.push(`${usd(total()).padStart(7)}  in all, at most: a new model that fails its paper in a language is not asked to talk in it`);
  const outside = tested.filter((f) => f.endpoint === 'openrouter' && !inScope(metaOf(f.model))).map((f) => nameOf(f.model));
  if (outside.length) out.push('', `Not tested further (${MAX_PARAMS_B}B or more, or size not published): ${[...new Set(outside)].join(', ')}.`);
  return out;
}

/** The paper every model on the table sat, and one frozen copy of today's tasks for the conversations. */
function ensureContent(say: (line: string) => void): boolean {
  if (!hasSnapshot()) {
    const info = existsSync(SNAPSHOT_INFO_PATH) ? (JSON.parse(readFileSync(SNAPSHOT_INFO_PATH, 'utf8')) as SnapshotInfo) : null;
    if (!info?.commit || !restoreSnapshot(info.commit)) {
      say('the content of the paper is gone and cannot be rebuilt from git; not starting');
      return false;
    }
    say(`paper content rebuilt from commit ${info.commit}`);
  }
  if (!hasSnapshot(CONVERSATION_SNAPSHOT_DIR)) freezeContent(CONVERSATION_SNAPSHOT_DIR);
  say(`paper on content ${contentCommit(true) ?? '?'}; conversations on content ${contentCommit(true, CONVERSATION_SNAPSHOT_DIR) ?? '?'}`);
  return true;
}

async function main(argv: string[]): Promise<number> {
  const flag = (name: string) => argv.includes(`--${name}`);
  const arg = (name: string) => {
    const at = argv.indexOf(`--${name}`);
    return at !== -1 ? argv[at + 1] : undefined;
  };
  const say = (line = '') => process.stdout.write(`${line}\n`);
  if (!flag('go')) {
    for (const line of describePlan(loadResults())) say(line);
    say('');
    say('Add --go --spend <usd> --key-env <NAME> to run it.');
    return 0;
  }
  const keyName = arg('key-env') ?? 'LLM_KEY';
  const key = arg('key') ?? process.env[keyName];
  const spendLimit = Number(arg('spend'));
  if (!key || !(spendLimit > 0)) {
    say(!key ? `the environment variable ${keyName} is not set` : 'say how much may be spent: --spend <usd>');
    return 2;
  }
  if (!ensureContent(say)) return 1;
  const deadline = Date.now() + Number(arg('minutes') ?? 100) * 60_000;
  const start = await openRouterCredit(OPENROUTER, key);
  if (!start) {
    say('could not read what the account has left (GET /credits); not starting');
    return 1;
  }
  say(`account: US$${start.left.toFixed(2)} left of ${start.total.toFixed(2)}. This command will spend at most US$${spendLimit.toFixed(2)}.`);
  const only = arg('only');
  const models = arg('models')?.split(',');
  const steps = stepsFor(loadResults()).filter((s) => (!only || s.part === only) && (!models || models.includes(s.model)));

  /** Money and time left for something that may cost this much? Says why not. */
  const room = async (what: string, cost: number): Promise<number | null> => {
    const now = await openRouterCredit(OPENROUTER, key);
    const spent = now ? now.used - start.used : 0;
    const why = Date.now() > deadline ? 'time is up; run the same command again to carry on'
      : !now ? 'the account could not be read'
        : spent >= spendLimit ? `US$${spent.toFixed(2)} spent, the limit is ${spendLimit.toFixed(2)}`
          : now.left < Math.max(0.25, cost * 0.5) ? `only US$${now.left.toFixed(2)} left` : null;
    if (why) say(`stopped before ${what}: ${why}.`);
    return why ? null : spendLimit - spent;
  };
  const run = (step: Step, args: string[], left: number) =>
    runCli(['--base-url', OPENROUTER, '--model', step.model, '--key-env', keyName, '--full', '--resume', '--skip-done', '--max-usd', Math.min(left, Math.max(0.2, step.usd * 2.5)).toFixed(2), ...step.args, ...args], { env: { ...process.env, [keyName]: key } });

  let failures = 0;
  for (const step of steps) {
    const name = `${nameOf(step.model)}${step.variant ? ` (${step.variant})` : ''}`;
    let langs = step.langs ?? [];
    if (step.paper) {
      const left = await room(name, step.usd);
      if (left === null) break;
      say(`── ${name}: the paper`);
      if ((await run(step, ['--no-conversation'], left)) !== 0) failures++;
      const file = loadResults().find((f) => f.model === step.model && f.variant === step.variant && f.endpoint === 'openrouter');
      langs = file ? langsDue(file) : [];
    }
    if (!langs.length) {
      const sat = loadResults().some((f) => f.model === step.model && f.variant === step.variant && f.endpoint === 'openrouter');
      say(sat ? `── ${name}: usable on paper in no language, so no conversation test` : `── ${name}: NOT TESTED, it could not be reached (see above)`);
      continue;
    }
    const left = await room(name, step.usd);
    if (left === null) break;
    say(`── ${name}: the conversation test in ${langs.join(', ')}`);
    if ((await run(step, ['--sections', 'conversation', '--merge', '--langs', langs.join(',')], left)) !== 0) failures++;
  }
  const end = await openRouterCredit(OPENROUTER, key);
  if (end) say(`spent US$${(end.used - start.used).toFixed(2)}; the account has US$${end.left.toFixed(2)} left.`);
  return failures ? 1 : 0;
}

if (process.argv[1] && /ladder\.ts$/.test(process.argv[1])) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      process.stderr.write(`${String((error as Error).stack ?? error)}\n`);
      process.exit(1);
    },
  );
}
