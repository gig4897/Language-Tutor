/**
 * Live smoke test of the tutor brain against a real OpenAI-compatible endpoint.
 * Not part of the unit tests (it uses the network).
 *
 *   pnpm exec tsx src/tutor/live/smoke.ts --base-url http://localhost:11434/v1 --model gemma3:4b
 *
 * Options:
 *   --base-url <url>   OpenAI-compatible base URL (required)
 *   --model <id>       model name (required)
 *   --key <key>        API key, or env LLM_KEY (never printed)
 *   --harness          use the real model harness (src/llm) instead of the minimal client below
 *   --only story|task  run just one part
 *   --debrief          also run the post-task debrief
 *   --verbose          print every prompt and raw completion
 *
 * It builds one Spanish A1 story and runs a three-turn café task for a learner who knows about
 * 115 common words, using small in-memory packs (src/tutor/testing) for everything that is not
 * the model, and prints what the tutor produced and how it was verified.
 */
import { z } from 'zod';
import { ModelError } from '@/contracts';
import type {
  ChatMessage,
  GenerateObjectOptions,
  GenerateOptions,
  ModelCapabilities,
  Sentence,
  TutorModel,
} from '@/contracts';
import { createTutor } from '../index';
import type { VerifiedStoryContent } from '../index';
import {
  fakeContent,
  fakeEngine,
  fakeTools,
  makeContext,
  makePlan,
  makeState,
} from '../testing/fakes';
import { ES_LEXICON, ES_PACKS } from '../testing/fixtures';

interface NodeProcess {
  argv: string[];
  env: Record<string, string | undefined>;
  exit(code: number): never;
  stdout: { write(text: string): void };
}
const proc = (globalThis as unknown as { process: NodeProcess }).process;
const flag = (name: string) => proc.argv.includes(`--${name}`);
const arg = (name: string) => {
  const at = proc.argv.indexOf(`--${name}`);
  return at !== -1 ? proc.argv[at + 1] : undefined;
};
const say = (line = '') => proc.stdout.write(`${line}\n`);
const VERBOSE = flag('verbose');

/* ───────────── a minimal OpenAI-compatible client (smoke script only) ───────────── */

function toWire(messages: ChatMessage[]): unknown[] {
  return messages.map((m) => ({
    role: m.role,
    content:
      typeof m.content === 'string'
        ? m.content
        : m.content.map((p) =>
            p.type === 'text'
              ? { type: 'text', text: p.text }
              : { type: 'image_url', image_url: { url: p.dataUrl } },
          ),
  }));
}

function extractJson(text: string): unknown {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/```(?:json)?/gi, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no JSON object in the reply');
  return JSON.parse(cleaned.slice(start, end + 1));
}

class MinimalModel implements TutorModel {
  readonly connectionId = 'smoke';
  readonly label: string;
  readonly capabilities: ModelCapabilities = {
    jsonSchema: true,
    jsonMode: true,
    vision: false,
    streaming: true,
    probedAt: Date.now(),
  };
  calls = 0;

  constructor(
    private readonly baseUrl: string,
    private readonly model: string,
    private readonly key?: string,
  ) {
    this.label = `${model} (minimal client)`;
  }

  private async post(options: GenerateOptions, extra: Record<string, unknown>): Promise<Response> {
    this.calls++;
    if (VERBOSE)
      say(
        `\n>>> PROMPT\n${options.messages.map((m) => `[${m.role}] ${typeof m.content === 'string' ? m.content : '(parts)'}`).join('\n')}\n<<<`,
      );
    const response = await fetch(`${this.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(this.key ? { authorization: `Bearer ${this.key}` } : {}),
      },
      body: JSON.stringify({
        model: this.model,
        messages: toWire(options.messages),
        temperature: options.temperature ?? 0.7,
        max_tokens: options.maxTokens ?? 800,
        ...extra,
      }),
      signal: options.signal,
    });
    if (!response.ok)
      throw new ModelError(
        response.status === 401 ? 'auth' : 'unknown',
        `HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`,
        undefined,
        response.status,
      );
    return response;
  }

  async generateText(options: GenerateOptions): Promise<string> {
    const body = (await (await this.post(options, {})).json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = body.choices?.[0]?.message?.content ?? '';
    if (VERBOSE) say(`=== COMPLETION\n${text}\n===`);
    return text;
  }

  async *streamText(options: GenerateOptions): AsyncIterable<string> {
    const response = await this.post(options, { stream: true });
    const reader = response.body?.getReader();
    if (!reader) return;
    const decoder = new TextDecoder();
    let buffer = '';
    let all = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl = buffer.indexOf('\n');
      while (nl >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        nl = buffer.indexOf('\n');
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') continue;
        try {
          const delta = (JSON.parse(data) as { choices?: Array<{ delta?: { content?: string } }> })
            .choices?.[0]?.delta?.content;
          if (delta) {
            all += delta;
            yield delta;
          }
        } catch {
          /* keep-alive or partial line */
        }
      }
    }
    if (VERBOSE) say(`=== STREAMED\n${all}\n===`);
  }

  async generateObject<T>(options: GenerateObjectOptions<T>): Promise<T> {
    const jsonSchema = z.toJSONSchema(options.schema);
    const modes: Array<Record<string, unknown>> = [
      {
        response_format: {
          type: 'json_schema',
          json_schema: { name: options.schemaName, schema: jsonSchema },
        },
      },
      { response_format: { type: 'json_object' } },
      {},
    ];
    let lastError = 'no attempt made';
    for (const mode of modes) {
      let messages = options.messages;
      for (let attempt = 0; attempt <= (options.repairs ?? 1); attempt++) {
        let text: string;
        try {
          const body = (await (await this.post({ ...options, messages }, mode)).json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          text = body.choices?.[0]?.message?.content ?? '';
        } catch (error) {
          if (error instanceof ModelError && error.status === 400) {
            lastError = error.message;
            break; // this mode is not supported: try the next one
          }
          throw error;
        }
        if (VERBOSE) say(`=== COMPLETION (${options.schemaName})\n${text}\n===`);
        try {
          const parsed = options.schema.safeParse(extractJson(text));
          if (parsed.success) return parsed.data;
          lastError = parsed.error.message;
        } catch (error) {
          lastError = (error as Error).message;
        }
        messages = [
          ...options.messages,
          { role: 'assistant', content: text },
          {
            role: 'user',
            content: `That was not valid: ${lastError.slice(0, 300)}. Reply again with only the corrected JSON.`,
          },
        ];
      }
    }
    throw new ModelError(
      'bad-output',
      `Could not get valid ${options.schemaName}: ${lastError.slice(0, 200)}`,
    );
  }
}

/** The real harness, if the model-harness team's module is present and loads. */
async function harnessModel(baseUrl: string, model: string, key?: string): Promise<TutorModel> {
  const llm = (await import('@/llm')) as unknown as {
    createModelHub(options: { storage: unknown; origin: string }): {
      test(
        draft: unknown,
        secret?: string,
      ): Promise<{ ok: boolean; capabilities?: ModelCapabilities; error?: { message: string } }>;
      save(draft: unknown, secret?: string): Promise<unknown>;
      active(): Promise<TutorModel | null>;
    };
    createMemoryStorage(): unknown;
    classifyReach(url: string): string;
  };
  const hub = llm.createModelHub({
    storage: llm.createMemoryStorage(),
    origin: 'http://localhost:5173',
  });
  const draft = {
    preset: 'custom',
    protocol: 'openai-compatible',
    baseUrl,
    model,
    label: `${model} (harness)`,
    reach: llm.classifyReach(baseUrl),
  };
  const test = await hub.test(draft, key);
  if (!test.ok)
    throw new Error(`harness connection test failed: ${test.error?.message ?? 'unknown'}`);
  await hub.save({ ...draft, capabilities: test.capabilities }, key);
  const active = await hub.active();
  if (!active) throw new Error('harness returned no active model');
  return active;
}

/* ───────────── printing ───────────── */

function showSentence(s: Sentence): string {
  const marks = s.tokens
    .map((t) =>
      !t.isWord ? t.surface : t.isNew ? `[+${t.surface}]` : t.known ? t.surface : `[?${t.surface}]`,
    )
    .join('');
  return `${s.speaker ? `${s.speaker}: ` : ''}${marks}\n        = ${s.en || '(no translation)'}`;
}

async function main(): Promise<number> {
  const baseUrl = arg('base-url');
  const modelName = arg('model');
  if (!baseUrl || !modelName) {
    say(
      'usage: tsx src/tutor/live/smoke.ts --base-url <url> --model <id> [--key <key>] [--harness] [--debrief] [--verbose]',
    );
    return 2;
  }
  const key = arg('key') ?? proc.env.LLM_KEY;
  const model = flag('harness')
    ? await harnessModel(baseUrl, modelName, key)
    : new MinimalModel(baseUrl, modelName, key);
  say(`model   ${model.label} at ${baseUrl}`);
  say(`legend  [+word] new item (glossed) · [?word] unknown to the learner · plain = known\n`);

  // A learner placed at A1: knows the ~115 common words in the fixture lexicon, none of the rarer ones.
  const tutor = createTutor({
    model,
    content: fakeContent(ES_PACKS),
    tools: fakeTools(ES_LEXICON),
    engine: fakeEngine({ knownB: 0.9 }),
  });
  const state = makeState('es');
  const context = makeContext('es', {
    level: 1.2,
    cefrLabel: 'A1',
    interests: ['food'],
    grammarSeen: ['gram:es:ser-vs-estar', 'gram:es:gustar'],
  });
  let failures = 0;

  const only = arg('only');
  let started = Date.now();

  /* 1 — story */
  if (!only || only === 'story')
    try {
      say('1. STORY (A1, 95–98% coverage, new words: mercado, desayuno)');
      const plan = makePlan('es', 'story', {
        id: `smoke-story-${Date.now() % 1000}`,
        newItemIds: ['lex:es:mercado|noun', 'lex:es:desayuno|noun'],
        reviewItemIds: ['lex:es:café|noun', 'lex:es:amigo|noun'],
        constraints: { lengthTokens: 50 },
      });
      const story = (await tutor.realise(plan, state, context)) as VerifiedStoryContent;
      say(`   took ${Date.now() - started} ms`);
      say(`   title     ${story.title.text} — ${story.title.en}`);
      for (const s of story.sentences) say(`   ${showSentence(s)}`);
      say(
        `   coverage  ${story.coverage}  (raw ${story.verification.rawCoverage.toFixed(3)}; source ${story.verification.source}; attempts ${story.verification.attempts}; repaired ${story.verification.repaired}; extra glossed: ${story.verification.extraGlossed.join(', ') || 'none'}; dropped lines ${story.verification.droppedLines})`,
      );
      say(
        `   new items ${story.newItems.map((n) => `${n.text.text} (${n.text.en})`).join(', ') || 'none'}`,
      );
      for (const q of story.questions)
        say(
          `   Q: ${q.question.text}\n      ${q.options.map((o, i) => `${i === q.answerIndex ? '✓' : '·'} ${o.text}`).join('   ')}`,
        );
    } catch (error) {
      failures++;
      say(`   FAILED: ${(error as Error).name}: ${(error as Error).message}`);
    }

  /* 2 — task */
  started = Date.now();
  if (!only || only === 'task')
    try {
      say('\n2. TASK (order a coffee; three learner turns)');
      const task = await tutor.realise(
        makePlan('es', 'task', {
          id: 'smoke-task',
          seed: { taskId: 'task:es:order-coffee' },
          skills: ['speaking', 'listening'],
        }),
        state,
        context,
      );
      if (task.kind !== 'task') throw new Error('expected task content');
      say(`   opening (${Date.now() - started} ms): ${showSentence(task.opening)}`);
      if (VERBOSE) say(`\n--- system prompt ---\n${task.systemPrompt}\n---`);
      const history: ChatMessage[] = [{ role: 'assistant', content: task.opening.text }];
      // Turn 2 is deliberately broken Spanish; turn 3 completes the goal.
      const learnerLines = [
        'Hola. Quiero un café con leche, por favor.',
        'Cuánto es costar?',
        'Gracias. Aquí tiene, cuarenta y cinco pesos.',
      ];
      for (const [i, line] of learnerLines.entries()) {
        started = Date.now();
        let streamed = '';
        let first = 0;
        const turn = await tutor.taskTurn({
          task,
          history,
          learnerSaid: line,
          state,
          context,
          onDelta: (text) => {
            if (!first) first = Date.now() - started;
            streamed += text;
          },
        });
        say(`\n   learner ${i + 1}: ${line}`);
        say(`   tutor    : ${showSentence(turn.reply)}`);
        say(
          `              streamed "${streamed}" (first text after ${first} ms, turn ${Date.now() - started} ms)`,
        );
        say(
          `              criteria ${JSON.stringify(turn.criteriaMet)} goalMet ${turn.goalMet}${turn.inflow ? ` · in-flow recast: ${turn.inflow.recast}` : ''}`,
        );
        if (streamed.trim() !== turn.reply.text.trim())
          say('              NOTE: streamed text differs from the final reply');
        history.push(
          { role: 'user', content: line },
          { role: 'assistant', content: turn.reply.text },
        );
      }

      if (flag('debrief')) {
        say('\n3. DEBRIEF');
        started = Date.now();
        const result = await tutor.debrief({ task, history, state, context });
        say(`   took ${Date.now() - started} ms`);
        say(
          `   goalMet ${result.goalMet} · level ${result.level} · confidence ${result.confidence} · passes ${JSON.stringify(result.passes)}`,
        );
        for (const e of result.errors)
          say(
            `   error [${e.category}] "${e.said}" → "${e.corrected}" — ${e.note}${e.itemId ? ` (${e.itemId})` : ''}`,
          );
        say(`   went well: ${result.wentWell}`);
        say(`   measures: ${JSON.stringify(result.measures)}`);
      }
    } catch (error) {
      failures++;
      say(`   FAILED: ${(error as Error).name}: ${(error as Error).message}`);
    }

  if (model instanceof MinimalModel) say(`\nmodel calls: ${model.calls}`);
  return failures ? 1 : 0;
}

main().then(
  (code) => proc.exit(code),
  (error) => {
    say(`smoke failed: ${(error as Error).stack ?? error}`);
    proc.exit(1);
  },
);
