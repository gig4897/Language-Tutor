/**
 * The structured-output degradation ladder shared by both adapters:
 *
 *   native JSON schema  →  JSON mode  →  plain prompt with the schema described
 *
 * Each rung's reply is validated with the caller's Zod schema. An invalid reply gets `repairs`
 * (default 1) corrective turns that show the model its validation errors; if that does not fix
 * it, or the endpoint rejects the rung's request outright, the next rung is tried. When nothing
 * validates the call fails with ModelError('bad-output').
 */
import { ModelError } from '@/contracts/model';
import type { ChatMessage, GenerateObjectOptions, GenerateOptions } from '@/contracts/model';
import { HINTS, throwIfAborted, toModelError } from './errors';
import { repairInstruction, schemaInstructions, toWireSchema, validateJsonText } from './json';
import type { WireSchema } from './json';
import { appendUserText } from './text';
import { reportFinish } from './types';

export type ObjectMode = 'schema' | 'json' | 'prompt';

export interface RungResult {
  text: string;
  /** The reply stopped at the token limit. */
  truncated: boolean;
  /** The provider reported that it could not fit the reply to the schema. */
  enforcementFailed?: boolean;
}

export interface LadderHost {
  /** Rungs this endpoint may be asked for, best first. Always ends with 'prompt'. */
  modes(): ObjectMode[];
  /** The rung that worked last time a higher one failed, if any. */
  start(): ObjectMode | undefined;
  /** Start here from now on. */
  setStart(mode: ObjectMode): void;
  /** Calls in a row whose first 'schema' reply was invalid. Kept by the host between calls. */
  schemaMisses: number;
  /** Whether 'schema' may be sent best-effort when the schema is outside the strict subset. */
  looseSchema: boolean;
  callMode(
    mode: ObjectMode,
    options: GenerateOptions,
    wire: WireSchema,
    schemaName: string,
  ): Promise<RungResult>;
  /** The endpoint rejected this rung's request shape; skip it from now on. */
  markUnsupported(mode: ObjectMode): void;
}

/**
 * After this many calls in a row whose first schema-mode reply needed a repair, the schema is
 * evidently not being enforced: start at the next rung, which spells the schema out.
 */
const MAX_SCHEMA_MISSES = 2;

/** Begin at the remembered rung; the ones above it become the last resort instead of the first. */
function orderedModes(host: LadderHost): ObjectMode[] {
  const modes = host.modes();
  const start = host.start();
  const at = start ? modes.indexOf(start) : -1;
  return at > 0 ? [...modes.slice(at), ...modes.slice(0, at)] : modes;
}

/** A 4xx that means "this endpoint does not take that request shape", not "you may not ask". */
function isRungRejection(err: ModelError): boolean {
  if (err.code === 'auth' || err.code === 'quota' || err.code === 'context-length') return false;
  if (err.code === 'aborted' || err.code === 'network' || err.code === 'permission') return false;
  const status = err.status ?? 0;
  return status === 400 || status === 415 || status === 422 || status === 501;
}

function withRepair(
  messages: ChatMessage[],
  reply: string,
  problems: string[],
  truncated: boolean,
): ChatMessage[] {
  const instruction = repairInstruction(problems, truncated);
  const shown = reply.trim().slice(0, 6000);
  if (!shown) return appendUserText(messages, instruction);
  return [
    ...messages,
    { role: 'assistant', content: shown },
    { role: 'user', content: instruction },
  ];
}

export async function runLadder<T>(
  host: LadderHost,
  options: GenerateObjectOptions<T>,
): Promise<T> {
  const wire = toWireSchema(options.schema);
  const repairs = Math.max(0, Math.floor(options.repairs ?? 1));
  const { schema, schemaName, repairs: _repairs, ...base } = options;
  void _repairs;
  let problems: string[] = ['The model did not reply.'];

  const modes = orderedModes(host);
  let failedRung = false;
  for (const mode of modes) {
    if (mode === 'schema' && !wire.strictOk && !host.looseSchema) continue;
    let messages =
      mode === 'schema'
        ? base.messages
        : appendUserText(base.messages, schemaInstructions(wire.full, schemaName));
    let maxTokens = base.maxTokens;
    let missedByLength = false;

    for (let attempt = 0; attempt <= repairs; attempt++) {
      throwIfAborted(base.signal);
      let result: RungResult;
      try {
        result = await host.callMode(mode, { ...base, messages, maxTokens }, wire, schemaName);
      } catch (raw) {
        const err = toModelError(raw, {}, base.signal);
        if (mode !== 'prompt' && isRungRejection(err)) {
          host.markUnsupported(mode);
          problems = [err.message];
          break;
        }
        throw err;
      }
      if (result.enforcementFailed) {
        problems = ['The provider could not fit the reply to the schema.'];
        break;
      }
      const validation = validateJsonText(result.text, schema);
      if (validation.ok) {
        if (failedRung) host.setStart(mode);
        if (mode === 'schema') {
          host.schemaMisses = attempt === 0 || missedByLength ? 0 : host.schemaMisses + 1;
          const next = modes[modes.indexOf(mode) + 1];
          if (host.schemaMisses >= MAX_SCHEMA_MISSES && next) {
            host.schemaMisses = 0;
            host.setStart(next);
          }
        }
        reportFinish(base, result.truncated);
        return validation.value;
      }
      if (result.truncated) missedByLength = true;
      problems = result.truncated
        ? ['The reply was cut off before the JSON was complete.']
        : validation.problems;
      if (attempt === repairs) break;
      messages = withRepair(messages, result.text, problems, result.truncated);
      if (result.truncated && maxTokens) maxTokens *= 2;
    }
    failedRung = true;
  }

  throw new ModelError(
    'bad-output',
    `The model could not produce valid "${schemaName}" output: ${problems.slice(0, 4).join('; ')}`,
    HINTS['bad-output'],
  );
}
