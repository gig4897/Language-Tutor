/**
 * Live smoke test against a real endpoint. Not part of the unit tests (it uses the network).
 *
 *   pnpm exec tsx src/llm/live/smoke.ts --base-url http://localhost:11434/v1 --model gemma3:4b
 *   pnpm exec tsx src/llm/live/smoke.ts --base-url https://api.anthropic.com/v1 --model claude-haiku-5-5 \
 *       --protocol anthropic --preset anthropic --key "$KEY"
 *
 * Options: --base-url, --model, --key (or env LLM_KEY), --protocol openai-compatible|anthropic,
 * --preset <preset id>. Runs the connection test and capability probe, a streamed completion and
 * a generateObject call, and prints what happened. The key is never printed.
 */
import { z } from 'zod';
import type { ModelProtocol } from '@/contracts/model';
import { createModelHub } from '../hub';
import { classifyReach } from '../reach';
import { createMemoryStorage } from '../storage';
import type { ProbeableModel } from '../types';

interface NodeProcess {
  argv: string[];
  env: Record<string, string | undefined>;
  exit(code: number): never;
  stdout: { write(text: string): void };
}
const proc = (globalThis as unknown as { process: NodeProcess }).process;

function arg(name: string): string | undefined {
  const at = proc.argv.indexOf(`--${name}`);
  return at !== -1 ? proc.argv[at + 1] : undefined;
}

const say = (line = '') => proc.stdout.write(`${line}\n`);

async function main(): Promise<number> {
  const baseUrl = arg('base-url');
  const model = arg('model');
  if (!baseUrl || !model) {
    say(
      'usage: tsx src/llm/live/smoke.ts --base-url <url> --model <id> [--key <key>] [--protocol anthropic] [--preset <id>]',
    );
    return 2;
  }
  const key = arg('key') ?? proc.env.LLM_KEY;
  const protocol = (arg('protocol') ?? 'openai-compatible') as ModelProtocol;
  const preset = arg('preset') ?? (protocol === 'anthropic' ? 'anthropic' : 'custom');

  const hub = createModelHub({ storage: createMemoryStorage(), origin: 'http://localhost:5173' });
  const draft = {
    preset,
    protocol,
    baseUrl,
    model,
    label: `${model} (smoke)`,
    reach: classifyReach(baseUrl),
  };

  say(`endpoint  ${baseUrl}  (${draft.reach}, ${protocol}, key: ${key ? 'yes' : 'no'})`);
  say(`model     ${model}`);
  say();

  say('1. test + capability probe');
  let started = Date.now();
  const test = await hub.test(draft, key);
  say(`   took ${Date.now() - started} ms`);
  say(`   ${JSON.stringify({ ...test, models: test.models?.slice(0, 8) })}`);
  if (!test.ok) return 1;

  await hub.save({ ...draft, capabilities: test.capabilities }, key);
  const tutor = (await hub.active()) as ProbeableModel | null;
  if (!tutor) {
    say('   no active model after save');
    return 1;
  }

  say();
  say('2. streamed completion');
  started = Date.now();
  let first = 0;
  let chunks = 0;
  let text = '';
  for await (const piece of tutor.streamText({
    messages: [
      {
        role: 'system',
        content: 'You are a friendly Spanish tutor. Keep replies to one short sentence.',
      },
      { role: 'user', content: 'Greet me in Spanish and ask how I am.' },
    ],
    maxTokens: 120,
  })) {
    if (!first) first = Date.now() - started;
    chunks++;
    text += piece;
  }
  say(`   first chunk ${first} ms, total ${Date.now() - started} ms, ${chunks} chunks`);
  say(`   ${JSON.stringify(text)}`);

  say();
  say('3. generateObject');
  const Phrase = z.object({
    phrase: z.string().min(1).describe('A short everyday phrase in Spanish'),
    english: z.string().min(1).describe('Its English meaning'),
    words: z
      .array(z.string().min(1))
      .min(2)
      .max(8)
      .describe('The Spanish words of the phrase, in order'),
    formal: z.boolean(),
  });
  started = Date.now();
  const object = await tutor.generateObject({
    messages: [
      { role: 'user', content: 'Give me one everyday Spanish phrase for ordering coffee.' },
    ],
    schema: Phrase,
    schemaName: 'Phrase',
    maxTokens: 300,
  });
  say(`   took ${Date.now() - started} ms`);
  say(`   ${JSON.stringify(object)}`);

  say();
  say(`request shape learned: ${JSON.stringify(tutor.quirks())}`);
  return 0;
}

main().then(
  (code) => proc.exit(code),
  (err: unknown) => {
    const e = err as { name?: string; code?: string; message?: string; hint?: string };
    say(
      `FAILED ${e?.name ?? 'Error'}${e?.code ? ` [${e.code}]` : ''}: ${e?.message ?? String(err)}`,
    );
    if (e?.hint) say(`hint: ${e.hint}`);
    proc.exit(1);
  },
);
