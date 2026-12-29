/**
 * A deterministic fake TutorModel for tests in other modules. No network, no timers.
 *
 *   const model = createScriptedModel({
 *     text: (o) => 'Hola',
 *     objects: { TaskTurn: { reply: '¿Qué tal?', done: false } },
 *   });
 *
 * generateObject validates what the script returns against the caller's Zod schema, exactly like
 * a real adapter, and throws ModelError('bad-output') when it does not fit — so a fixture that
 * drifts from its schema fails the test instead of passing silently.
 */
import { ModelError } from '@/contracts/model';
import type {
  ContentPart,
  GenerateObjectOptions,
  GenerateOptions,
  ModelCapabilities,
  TutorModel,
} from '@/contracts/model';
import { HINTS } from './errors';
import { formatIssues } from './json';
import { reportFinish } from './types';

type MaybePromise<T> = T | Promise<T>;
type ObjectHandler = (options: GenerateObjectOptions<unknown>) => MaybePromise<unknown>;

export interface ScriptedHandlers {
  /** Reply for generateText (and streamText, when `stream` is not given). Default: "ok". */
  text?: string | ((options: GenerateOptions) => MaybePromise<string>);
  /** Chunks for streamText. Default: the `text` reply split into words. */
  stream?: (options: GenerateOptions) => Iterable<string> | AsyncIterable<string>;
  /** Reply for generateObject, for any schema not listed in `objects`. */
  object?: ObjectHandler;
  /** Replies for generateObject by schemaName: a value, or a function of the options. */
  objects?: Record<string, unknown | ObjectHandler>;
  /** Report text and stream replies as cut off by the token limit. Default: false. */
  truncated?: boolean | ((options: GenerateOptions) => boolean);
  capabilities?: Partial<ModelCapabilities>;
  label?: string;
  connectionId?: string;
}

export interface ScriptedCall {
  kind: 'text' | 'stream' | 'object';
  options: GenerateOptions;
  schemaName?: string;
}

export interface ScriptedModel extends TutorModel {
  /** Every call made so far, in order. */
  readonly calls: ScriptedCall[];
  /** The text of the last user message of the most recent call (handy in assertions). */
  lastUserText(): string;
  reset(): void;
}

function aborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new ModelError('aborted', 'The request was cancelled.', HINTS.aborted);
}

function textOfContent(content: string | ContentPart[]): string {
  if (typeof content === 'string') return content;
  return content.map((p) => (p.type === 'text' ? p.text : '')).join('\n');
}

export function createScriptedModel(handlers: ScriptedHandlers = {}): ScriptedModel {
  const calls: ScriptedCall[] = [];
  const capabilities: ModelCapabilities = {
    jsonSchema: true,
    jsonMode: true,
    vision: true,
    streaming: true,
    probedAt: 1,
    ...handlers.capabilities,
  };

  async function text(options: GenerateOptions): Promise<string> {
    const source = handlers.text ?? 'ok';
    return typeof source === 'function' ? source(options) : source;
  }

  function finish(options: GenerateOptions): void {
    const cut = handlers.truncated ?? false;
    reportFinish(options, typeof cut === 'function' ? cut(options) : cut);
  }

  return {
    connectionId: handlers.connectionId ?? 'scripted',
    label: handlers.label ?? 'Scripted model',
    capabilities,
    calls,

    async generateText(options) {
      aborted(options.signal);
      calls.push({ kind: 'text', options });
      const reply = await text(options);
      finish(options);
      return reply;
    },

    async *streamText(options) {
      aborted(options.signal);
      calls.push({ kind: 'stream', options });
      const chunks = handlers.stream
        ? handlers.stream(options)
        : ((await text(options)).match(/\S+\s*/g) ?? []);
      for await (const chunk of chunks) {
        aborted(options.signal);
        yield chunk;
      }
      finish(options);
    },

    async generateObject<T>(options: GenerateObjectOptions<T>): Promise<T> {
      aborted(options.signal);
      calls.push({ kind: 'object', options, schemaName: options.schemaName });
      const scripted =
        handlers.objects && options.schemaName in handlers.objects
          ? handlers.objects[options.schemaName]
          : handlers.object;
      if (scripted === undefined) {
        throw new ModelError(
          'bad-output',
          `Scripted model has no reply for schema "${options.schemaName}".`,
          HINTS['bad-output'],
        );
      }
      const value =
        typeof scripted === 'function'
          ? await (scripted as ObjectHandler)(options as GenerateObjectOptions<unknown>)
          : scripted;
      const parsed = options.schema.safeParse(value);
      if (!parsed.success) {
        throw new ModelError(
          'bad-output',
          `Scripted reply for "${options.schemaName}" does not match its schema: ${formatIssues(parsed.error).join('; ')}`,
          HINTS['bad-output'],
        );
      }
      reportFinish(options, false);
      return parsed.data;
    },

    lastUserText() {
      const last = calls[calls.length - 1];
      const message = last
        ? [...last.options.messages].reverse().find((m) => m.role === 'user')
        : undefined;
      return message ? textOfContent(message.content) : '';
    },

    reset() {
      calls.length = 0;
    },
  };
}
