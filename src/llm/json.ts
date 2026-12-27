/**
 * Structured-output helpers: turn a Zod schema into the JSON Schema each rung needs, pull JSON out
 * of whatever a model wrote around it, and validate with useful error text for a repair turn.
 */
import { z } from 'zod';

export type JsonSchema = Record<string, unknown>;

export interface WireSchema {
  /** The whole schema, every constraint kept: used when the schema is described in the prompt. */
  full: JsonSchema;
  /**
   * The subset providers accept for constrained decoding (OpenAI/Groq strict mode, Anthropic
   * structured outputs): every object closed, every property required (optional ones nullable),
   * unsupported keywords removed and restated in the description.
   */
  strict: JsonSchema;
  /** False when the schema cannot be expressed in the strict subset (maps, tuples, recursion…). */
  strictOk: boolean;
}

const SAFE_FORMATS = new Set([
  'date-time',
  'time',
  'date',
  'duration',
  'email',
  'hostname',
  'ipv4',
  'ipv6',
  'uuid',
]);
/** Constraints the strict subset drops; they are restated in `description` and enforced by Zod. */
const NOTED = [
  'minLength',
  'maxLength',
  'pattern',
  'format',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minItems',
  'maxItems',
  'uniqueItems',
];
/** Keywords that have no strict-mode equivalent at all. */
const BLOCKERS = [
  'prefixItems',
  'patternProperties',
  'not',
  'if',
  'then',
  'else',
  'allOf',
  '$ref',
  'dependentSchemas',
  'contains',
];

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function allowsNull(schema: JsonSchema): boolean {
  if (schema.type === 'null') return true;
  if (Array.isArray(schema.type) && schema.type.includes('null')) return true;
  if (Array.isArray(schema.anyOf)) return schema.anyOf.some((s) => isObject(s) && allowsNull(s));
  if (Array.isArray(schema.enum)) return schema.enum.includes(null);
  return schema.const === null;
}

function makeNullable(schema: JsonSchema): JsonSchema {
  if (allowsNull(schema)) return schema;
  if (typeof schema.type === 'string' && !schema.enum && schema.const === undefined) {
    return { ...schema, type: [schema.type, 'null'] };
  }
  if (Array.isArray(schema.type) && !schema.enum)
    return { ...schema, type: [...schema.type, 'null'] };
  const { description, ...rest } = schema;
  const wrapped: JsonSchema = { anyOf: [rest, { type: 'null' }] };
  if (typeof description === 'string') wrapped.description = description;
  return wrapped;
}

function strictify(node: unknown, state: { ok: boolean }): unknown {
  if (Array.isArray(node)) return node.map((n) => strictify(n, state));
  if (!isObject(node)) return node;
  if (BLOCKERS.some((k) => k in node)) state.ok = false;

  const out: JsonSchema = {};
  const notes: string[] = [];
  for (const key of NOTED) {
    if (node[key] === undefined) continue;
    if (key === 'format' && typeof node.format === 'string' && SAFE_FORMATS.has(node.format)) {
      out.format = node.format;
    } else {
      notes.push(
        `${key}: ${typeof node[key] === 'string' ? node[key] : JSON.stringify(node[key])}`,
      );
    }
  }
  if (node.type !== undefined) out.type = node.type;
  if (Array.isArray(node.enum)) out.enum = node.enum;
  if (node.const !== undefined) out.const = node.const;
  if (typeof node.title === 'string') out.title = node.title;

  const variants = node.anyOf ?? node.oneOf;
  if (Array.isArray(variants)) out.anyOf = variants.map((v) => strictify(v, state));
  if (node.items !== undefined) {
    if (isObject(node.items)) out.items = strictify(node.items, state);
    else state.ok = false;
  }

  const describesObject =
    node.type === 'object' || (Array.isArray(node.type) && node.type.includes('object'));
  if (isObject(node.properties)) {
    const required = new Set(Array.isArray(node.required) ? (node.required as string[]) : []);
    const properties: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(node.properties)) {
      const child = strictify(value, state) as JsonSchema;
      properties[name] = required.has(name) ? child : makeNullable(child);
    }
    out.properties = properties;
    out.required = Object.keys(properties);
    out.additionalProperties = false;
    if (isObject(node.additionalProperties) || node.additionalProperties === true) state.ok = false;
  } else if (describesObject) {
    // A map (z.record) or an open object: constrained decoding would force it to {}.
    state.ok = false;
    out.additionalProperties = false;
  }

  const description = typeof node.description === 'string' ? node.description : '';
  const noteText = notes.length ? `(${notes.join(', ')})` : '';
  const merged = [description, noteText].filter(Boolean).join(' ');
  if (merged) out.description = merged;
  return out;
}

/** Build both forms of the JSON Schema for a Zod schema. */
export function toWireSchema(schema: z.ZodType): WireSchema {
  let full: JsonSchema;
  try {
    full = z.toJSONSchema(schema, {
      io: 'input',
      unrepresentable: 'any',
      reused: 'inline',
      cycles: 'ref',
    }) as JsonSchema;
  } catch {
    return { full: {}, strict: {}, strictOk: false };
  }
  delete full.$schema;
  const state = { ok: true };
  const strict = strictify(full, state) as JsonSchema;
  // Providers require the root of a structured output to be an object.
  if (strict.type !== 'object' || !isObject(strict.properties)) state.ok = false;
  return { full, strict, strictOk: state.ok };
}

/** Instruction block that describes the schema in the prompt (JSON-mode and plain-prompt rungs). */
export function schemaInstructions(full: JsonSchema, schemaName: string): string {
  return [
    `Reply with one JSON value that matches the JSON Schema "${schemaName}" below.`,
    'Output only the JSON: no explanation, no code fences, no text before or after it.',
    '<json_schema>',
    JSON.stringify(full),
    '</json_schema>',
  ].join('\n');
}

/** Walk forward from an opening bracket to its match, respecting strings and escapes. */
function balancedSlice(text: string, start: number): string | null {
  const open = text[start];
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

function tryParse(text: string): { ok: true; value: unknown } | { ok: false } {
  const attempts = [
    text,
    // weak models: trailing commas, and typographic quotes around keys/strings
    text.replace(/,\s*([}\]])/g, '$1'),
    text.replace(/[\u201C\u201D]/g, '"').replace(/,\s*([}\]])/g, '$1'),
  ];
  for (const candidate of attempts) {
    try {
      return { ok: true, value: JSON.parse(candidate) };
    } catch {
      /* next */
    }
  }
  return { ok: false };
}

/**
 * Every plausible JSON value in a model reply, best first: the whole text, fenced blocks, then
 * the first balanced object or array inside surrounding chatter.
 */
export function extractJsonCandidates(raw: string): unknown[] {
  const text = raw.replace(/^\uFEFF/, '').trim();
  const found: unknown[] = [];
  const seen = new Set<string>();
  const consider = (snippet: string | null | undefined) => {
    const s = snippet?.trim();
    if (!s || seen.has(s)) return;
    seen.add(s);
    const parsed = tryParse(s);
    if (parsed.ok && parsed.value !== null && typeof parsed.value === 'object')
      found.push(parsed.value);
  };

  consider(text);
  const fence = /```[a-zA-Z0-9_-]*\s*\n?([\s\S]*?)```/g;
  for (let m = fence.exec(text); m; m = fence.exec(text)) consider(m[1]);
  // An unterminated fence (reply cut off after the opening line).
  const openFence = /^```[a-zA-Z0-9_-]*\s*\n([\s\S]*)$/.exec(text);
  if (openFence) consider(openFence[1]?.replace(/```\s*$/, ''));

  for (let i = 0; i < text.length && found.length < 4; i++) {
    const ch = text[i];
    if (ch !== '{' && ch !== '[') continue;
    const slice = balancedSlice(text, i);
    if (slice) {
      const before = found.length;
      consider(slice);
      if (found.length > before) i += slice.length - 1;
    }
  }
  return found;
}

export function formatIssues(error: z.ZodError, limit = 12): string[] {
  const lines = error.issues.slice(0, limit).map((issue) => {
    const path = issue.path.length ? issue.path.map(String).join('.') : '(root)';
    return `${path}: ${issue.message}`;
  });
  if (error.issues.length > limit) lines.push(`…and ${error.issues.length - limit} more`);
  return lines;
}

export type Validation<T> =
  { ok: true; value: T } | { ok: false; problems: string[]; parsed: boolean };

/**
 * Remove the nulls a validation complained about. Strict mode turns optional fields into
 * nullable ones, so a model writes `null` where the Zod schema expects the key to be absent;
 * nulls the schema accepts are left alone.
 */
function withoutRejectedNulls(value: unknown, error: z.ZodError): unknown | undefined {
  const copy = structuredClone(value);
  let changed = false;
  for (const issue of error.issues) {
    if (issue.path.length === 0) continue;
    let parent: unknown = copy;
    for (const key of issue.path.slice(0, -1)) {
      parent =
        parent && typeof parent === 'object'
          ? (parent as Record<PropertyKey, unknown>)[key as PropertyKey]
          : undefined;
    }
    const last = issue.path[issue.path.length - 1] as PropertyKey;
    if (isObject(parent) && parent[last as string] === null) {
      delete parent[last as string];
      changed = true;
    }
  }
  return changed ? copy : undefined;
}

function check<T>(
  value: unknown,
  schema: z.ZodType<T>,
): { ok: true; value: T } | { ok: false; error: z.ZodError } {
  let current = value;
  let first: z.ZodError | undefined;
  for (let round = 0; round < 4; round++) {
    const result = schema.safeParse(current);
    if (result.success) return { ok: true, value: result.data };
    first ??= result.error;
    const pruned = withoutRejectedNulls(current, result.error);
    if (pruned === undefined) break;
    current = pruned;
  }
  return { ok: false, error: first as z.ZodError };
}

/** Find JSON in `text` and validate it; tolerant of fences, chatter, null-for-absent and a wrapper key. */
export function validateJsonText<T>(text: string, schema: z.ZodType<T>): Validation<T> {
  const candidates = extractJsonCandidates(text);
  if (candidates.length === 0) {
    return { ok: false, parsed: false, problems: ['The reply was not valid JSON.'] };
  }
  let firstProblems: string[] | undefined;
  for (const candidate of candidates) {
    const variants: unknown[] = [candidate];
    if (isObject(candidate)) {
      const keys = Object.keys(candidate);
      const inner = keys.length === 1 ? candidate[keys[0] as string] : undefined;
      if (inner && typeof inner === 'object') variants.push(inner);
    }
    for (const variant of variants) {
      const result = check(variant, schema);
      if (result.ok) return { ok: true, value: result.value };
      firstProblems ??= formatIssues(result.error);
    }
  }
  return {
    ok: false,
    parsed: true,
    problems: firstProblems ?? ['The JSON did not match the required shape.'],
  };
}

/** The user turn that asks a model to fix its previous reply. */
export function repairInstruction(problems: string[], truncated: boolean): string {
  if (truncated) {
    return [
      'Your reply was cut off before the JSON was complete.',
      'Reply again with the complete JSON only, as compactly as you can: no explanation, no code fences.',
    ].join('\n');
  }
  return [
    'Your reply did not match the required JSON format. Problems found:',
    ...problems.map((p) => `- ${p}`),
    'Reply again with the complete, corrected JSON only: no explanation, no code fences.',
  ].join('\n');
}
