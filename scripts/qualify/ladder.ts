/**
 * The wider run, as one command: the conversation test for the models already on the table,
 * then the new candidates (scripts/qualify/candidates.ts), within a budget.
 *
 *   pnpm exec tsx scripts/qualify/ladder.ts --budget 15                      # show the plan; calls no model
 *   NODE_USE_ENV_PROXY=1 pnpm exec tsx scripts/qualify/ladder.ts --budget 15 --go --key-env OPENROUTER_KEY
 *
 *   --budget 15|30|60     which plan (each includes the ones below it)
 *   --go                  run it (without this, the plan is only printed)
 *   --key-env <NAME>      environment variable that holds the OpenRouter key (default LLM_KEY); or --key <key>
 *   --spend <usd>         stop once this much has been spent by this command (default: the budget)
 *   --minutes <n>         start no new model after this many minutes (default 100); run the same command again to carry on
 *   --only <part>         tested | hostable | open-large | cloud | remainders
 *   --langs fr,es         only these languages
 *
 * Every model is run with --full --resume --skip-done, so the command can be stopped and run
 * again as often as needed: what is done is left alone. It reads what the ACCOUNT has left
 * before each model (not the key's own limit) and stops rather than run dry mid-language.
 */
import { LANG_CODES } from '../../src/contracts/languages';
import { CANDIDATES, MARGIN, REMAINDERS, TESTED_CONVERSATION_USD, TOO_DEAR, candidateUsd, planFor, remainderUsd } from './candidates';
import type { Budget, Candidate } from './candidates';
import { runCli } from './cli';
import { openRouterCredit } from './lib';
import { loadResults } from './report';
import type { ModelResultFile } from './report';

export const OPENROUTER = 'https://openrouter.ai/api/v1';
/** Models whose provider caps requests per minute on a new account. */
const PACED = /^(anthropic\/claude-(sonnet|opus)|openai\/gpt-6|google\/gemini-4|x-ai\/grok)/;
const FLAGSHIP_ROWS = /claude-sonnet|claude-opus|gpt-6\.2-sol|gemini-4-carbon|grok-4\.7/;

export interface Step {
  part: 'tested' | 'hostable' | 'open-large' | 'cloud' | 'remainders';
  model: string;
  /** What is sat, in words. */
  what: string;
  /** Arguments for the runner, after --base-url, --model and the key. */
  args: string[];
  /** Estimated US$, margin included. */
  usd: number;
}

const pacing = (model: string) => (PACED.test(model) ? ['--rpm', '18', '--concurrency', '3'] : []);
const variantArgs = (variant: string | undefined) => (variant ? ['--variant', variant, ...(/reasoning off/i.test(variant) ? ['--no-think'] : [])] : []);

/** The steps of a plan, in the order they are run: cheapest answers to the owner's question first. */
export function stepsFor(budget: Budget, tested: readonly ModelResultFile[]): Step[] {
  const plan = planFor(budget);
  const steps: Step[] = [];
  // 1. The conversation test alone, on top of the paper every tested model has already sat.
  const rows = tested.filter((file) => file.endpoint === 'openrouter' && !FLAGSHIP_ROWS.test(file.model));
  for (const file of rows) {
    steps.push({ part: 'tested', model: file.model, what: `conversation test${file.variant ? ` (${file.variant})` : ''}`, args: ['--full', '--sections', 'conversation', '--merge', '--resume', '--skip-done', ...variantArgs(file.variant), ...pacing(file.model)], usd: TESTED_CONVERSATION_USD.others / Math.max(1, rows.length) });
  }
  // 2. New models: the paper and the conversation test.
  const order: Array<Candidate['group']> = ['hostable', 'open-large', 'cloud'];
  for (const group of order) {
    for (const candidate of plan.candidates.filter((c) => c.group === group)) {
      steps.push({
        part: group as Step['part'],
        model: candidate.id,
        what: `paper and conversation test${candidate.noThink ? ' (reasoning off)' : ''}`,
        args: ['--full', '--resume', '--skip-done', ...(candidate.noThink ? variantArgs('reasoning off') : []), ...pacing(candidate.id)],
        usd: candidateUsd(candidate),
      });
    }
  }
  // 3. Flagships left unfinished: the missing languages in full, then the conversation test on the rest.
  for (const remainder of plan.remainders) {
    const base = ['--resume', '--skip-done', ...variantArgs(remainder.variant), ...pacing(remainder.id)];
    if (remainder.paper.length) steps.push({ part: 'remainders', model: remainder.id, what: `paper and conversation test in ${remainder.paper.join(', ')}`, args: ['--full', '--langs', remainder.paper.join(','), ...base], usd: remainderUsd({ ...remainder }) * (remainder.paper.length / LANG_CODES.length) });
    steps.push({ part: 'remainders', model: remainder.id, what: 'conversation test in the languages already sat', args: ['--full', '--sections', 'conversation', '--merge', ...base], usd: remainderUsd({ ...remainder, paper: [] }) * ((LANG_CODES.length - remainder.paper.length) / LANG_CODES.length) });
  }
  return steps;
}

const usd = (x: number) => `$${x.toFixed(2)}`;

export function describePlan(budget: Budget, tested: readonly ModelResultFile[]): string[] {
  const plan = planFor(budget);
  const out: string[] = [`Plan for about US$${budget} (estimates include ${Math.round((MARGIN - 1) * 100)} % for retries and dearer providers; read each as "give or take half"):`, ''];
  for (const line of plan.lines) out.push(`  ${usd(line.usd).padStart(7)}  ${line.what} — ${line.models} model(s)`);
  out.push(`  ${usd(plan.usd).padStart(7)}  in all`, '');
  for (const step of stepsFor(budget, tested)) out.push(`  ${step.part.padEnd(10)} ${step.model.padEnd(44)} ${usd(step.usd).padStart(6)}  ${step.what}`);
  out.push('', 'Left out of every plan (say the word and they are added):');
  for (const item of TOO_DEAR) out.push(`  ${usd(item.usd).padStart(7)}  ${item.name} — ${item.why}`);
  return out;
}

async function main(argv: string[]): Promise<number> {
  const flag = (name: string) => argv.includes(`--${name}`);
  const arg = (name: string) => {
    const at = argv.indexOf(`--${name}`);
    return at !== -1 ? argv[at + 1] : undefined;
  };
  const say = (line = '') => process.stdout.write(`${line}\n`);
  const budget = Number(arg('budget') ?? 15) as Budget;
  if (![15, 30, 60].includes(budget)) {
    say('usage: tsx scripts/qualify/ladder.ts --budget 15|30|60 [--go --key-env NAME] [--spend usd] [--minutes n] [--only part] [--langs fr,es]');
    return 2;
  }
  const tested = loadResults();
  if (!flag('go')) {
    for (const line of describePlan(budget, tested)) say(line);
    say('');
    say(`${CANDIDATES.length} candidates and ${REMAINDERS.length} unfinished flagships are listed in scripts/qualify/candidates.ts. Add --go (and --key-env) to run this plan.`);
    return 0;
  }

  const keyName = arg('key-env') ?? 'LLM_KEY';
  const key = arg('key') ?? process.env[keyName];
  if (!key) {
    say(`the environment variable ${keyName} is not set`);
    return 2;
  }
  const only = arg('only');
  const spendLimit = Number(arg('spend') ?? budget);
  const deadline = Date.now() + Number(arg('minutes') ?? 100) * 60_000;
  const start = await openRouterCredit(OPENROUTER, key);
  if (!start) {
    say('could not read what the account has left (GET /credits); not starting');
    return 1;
  }
  say(`account: US$${start.left.toFixed(2)} left of ${start.total.toFixed(2)}. This command will spend at most US$${spendLimit.toFixed(2)}.`);
  const steps = stepsFor(budget, tested).filter((step) => !only || step.part === only);
  let failures = 0;
  for (const step of steps) {
    const now = await openRouterCredit(OPENROUTER, key);
    const spent = now ? now.used - start.used : 0;
    if (Date.now() > deadline) {
      say(`time is up; stopped before ${step.model}. Run the same command again to carry on.`);
      break;
    }
    if (!now || now.left < Math.max(0.25, step.usd * 0.5) || spent >= spendLimit) {
      say(`stopped before ${step.model}: ${!now ? 'the account could not be read' : spent >= spendLimit ? `US$${spent.toFixed(2)} spent, the limit is ${spendLimit.toFixed(2)}` : `only US$${now.left.toFixed(2)} left`}.`);
      break;
    }
    say(`── ${step.model}: ${step.what} (about ${usd(step.usd)}; US$${spent.toFixed(2)} spent so far)`);
    const code = await runCli(['--base-url', OPENROUTER, '--model', step.model, '--key-env', keyName, '--max-usd', String(Math.max(0.2, step.usd * 2.5).toFixed(2)), ...(arg('langs') ? ['--langs', arg('langs') as string] : []), ...step.args], { env: { ...process.env, [keyName]: key } });
    if (code !== 0) failures++;
  }
  const end = await openRouterCredit(OPENROUTER, key);
  if (end) say(`spent US$${(end.used - start.used).toFixed(2)}; the account has US$${end.left.toFixed(2)} left.`);
  return failures ? 1 : 0;
}

if (process.argv[1] && /ladder\.ts$/.test(process.argv[1])) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error: unknown) => {
      process.stdout.write(`FAILED: ${(error as Error)?.message ?? String(error)}\n`);
      process.exit(1);
    },
  );
}
