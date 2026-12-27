import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  extractJsonCandidates,
  repairInstruction,
  schemaInstructions,
  toWireSchema,
  validateJsonText,
} from './json';
import { ThinkFilter, appendUserText, parseDataUrl, stripThink } from './text';

const Card = z.object({
  title: z.string().min(1).max(40).describe('Short title'),
  level: z.enum(['a1', 'a2']),
  tags: z.array(z.string()).min(1).max(3).optional(),
  note: z.string().nullable(),
  inner: z.object({ ok: z.boolean(), hint: z.string().optional() }),
});

describe('toWireSchema', () => {
  const wire = toWireSchema(Card);

  it('keeps every constraint in the full schema', () => {
    const props = wire.full.properties as Record<string, Record<string, unknown>>;
    expect(props.title).toMatchObject({ type: 'string', minLength: 1, maxLength: 40 });
    expect(wire.full.required).toEqual(['title', 'level', 'note', 'inner']);
    expect(wire.full).not.toHaveProperty('$schema');
  });

  it('builds a strict schema: closed objects, all properties required, optional ones nullable', () => {
    expect(wire.strictOk).toBe(true);
    const strict = wire.strict as {
      properties: Record<string, any>;
      required: string[];
      additionalProperties: unknown;
    };
    expect(strict.additionalProperties).toBe(false);
    expect(strict.required).toEqual(['title', 'level', 'tags', 'note', 'inner']);
    expect(strict.properties.tags.type).toEqual(['array', 'null']);
    expect(strict.properties.note.type).toEqual(['string', 'null']);
    expect(strict.properties.inner.additionalProperties).toBe(false);
    expect(strict.properties.inner.required).toEqual(['ok', 'hint']);
    expect(strict.properties.inner.properties.hint.type).toEqual(['string', 'null']);
  });

  it('drops unsupported keywords from the strict schema and restates them in the description', () => {
    const strict = wire.strict as { properties: Record<string, any> };
    expect(strict.properties.title).not.toHaveProperty('minLength');
    expect(strict.properties.title).not.toHaveProperty('maxLength');
    expect(strict.properties.title.description).toBe('Short title (minLength: 1, maxLength: 40)');
    expect(strict.properties.tags).not.toHaveProperty('minItems');
    expect(strict.properties.tags.description).toContain('maxItems: 3');
    expect(JSON.stringify(wire.strict)).not.toMatch(/"(default|\$schema|pattern|minimum)"/);
  });

  it('makes an optional enum nullable with anyOf', () => {
    const strict = toWireSchema(z.object({ mood: z.enum(['up', 'down']).optional() }))
      .strict as any;
    expect(strict.properties.mood.anyOf).toEqual([
      { type: 'string', enum: ['up', 'down'] },
      { type: 'null' },
    ]);
  });

  it('marks maps, tuples and non-object roots as outside the strict subset', () => {
    expect(toWireSchema(z.object({ scores: z.record(z.string(), z.number()) })).strictOk).toBe(
      false,
    );
    expect(toWireSchema(z.object({ pair: z.tuple([z.string(), z.number()]) })).strictOk).toBe(
      false,
    );
    expect(toWireSchema(z.array(z.string())).strictOk).toBe(false);
  });

  it('describes the schema for prompt rungs', () => {
    const text = schemaInstructions(wire.full, 'Card');
    expect(text).toContain('"Card"');
    expect(text).toContain('JSON');
    expect(text).toContain('"minLength":1');
  });
});

describe('extractJsonCandidates', () => {
  it('reads plain JSON', () => {
    expect(extractJsonCandidates('{"a":1}')).toEqual([{ a: 1 }]);
  });

  it('reads fenced JSON with chatter around it', () => {
    const text =
      'Sure! Here is the card:\n```json\n{"a": 1, "b": [2, 3]}\n```\nLet me know if you need anything else.';
    expect(extractJsonCandidates(text)[0]).toEqual({ a: 1, b: [2, 3] });
  });

  it('finds the first balanced object in prose, ignoring braces inside strings', () => {
    const text =
      'The answer is {"text": "a } tricky { string", "n": 2} — hope that helps {not json}';
    expect(extractJsonCandidates(text)[0]).toEqual({ text: 'a } tricky { string', n: 2 });
  });

  it('tolerates trailing commas and typographic quotes', () => {
    expect(extractJsonCandidates('{"a": [1, 2,], "b": 3,}')[0]).toEqual({ a: [1, 2], b: 3 });
    expect(extractJsonCandidates('{\u201Ca\u201D: \u201Cx\u201D}')[0]).toEqual({ a: 'x' });
  });

  it('reads an unterminated fence', () => {
    expect(extractJsonCandidates('```json\n{"a": 1}')[0]).toEqual({ a: 1 });
  });

  it('returns nothing for text with no JSON', () => {
    expect(extractJsonCandidates('I cannot help with that.')).toEqual([]);
    expect(extractJsonCandidates('{"a": 1')).toEqual([]);
  });
});

describe('validateJsonText', () => {
  const good = { title: 'Hola', level: 'a1', note: null, inner: { ok: true } };

  it('accepts a valid object', () => {
    expect(validateJsonText(JSON.stringify(good), Card)).toEqual({ ok: true, value: good });
  });

  it('accepts null for an optional field (strict mode makes optional fields nullable)', () => {
    const reply = { ...good, tags: null, inner: { ok: true, hint: null } };
    const result = validateJsonText(JSON.stringify(reply), Card);
    expect(result).toEqual({ ok: true, value: good });
  });

  it('unwraps a single wrapper key', () => {
    expect(validateJsonText(JSON.stringify({ Card: good }), Card)).toEqual({
      ok: true,
      value: good,
    });
  });

  it('reports each problem with its path', () => {
    const result = validateJsonText('{"title":"","level":"b2","note":null,"inner":{}}', Card);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.parsed).toBe(true);
      expect(result.problems.join('\n')).toMatch(/title: /);
      expect(result.problems.join('\n')).toMatch(/level: /);
      expect(result.problems.join('\n')).toMatch(/inner\.ok: /);
    }
  });

  it('says so when there is no JSON at all', () => {
    expect(validateJsonText('Sorry, no.', Card)).toEqual({
      ok: false,
      parsed: false,
      problems: ['The reply was not valid JSON.'],
    });
  });

  it('keeps a null the schema asks for and still rejects a null in a required field', () => {
    const result = validateJsonText(JSON.stringify({ ...good, title: null }), Card);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems.join(' ')).toMatch(/title: /);
  });

  it('writes a repair turn that lists the problems, or explains a cut-off', () => {
    expect(repairInstruction(['title: Too small'], false)).toContain('- title: Too small');
    expect(repairInstruction([], true)).toContain('cut off');
  });
});

describe('text helpers', () => {
  it('strips a leading reasoning block', () => {
    expect(stripThink('<think>\nhmm\n</think>\n\nHola')).toBe('Hola');
    expect(stripThink('reasoning without an opening tag</think>\nHola')).toBe('Hola');
    expect(stripThink('Use the <think> tag like this')).toBe('Use the <think> tag like this');
    expect(stripThink('<think>never closed')).toBe('');
  });

  it('strips a reasoning block from a stream, whatever the chunking', () => {
    const full = '<think>step one\nstep two</think>\n\nHola, ¿qué tal?';
    for (const size of [1, 2, 3, 7, 100]) {
      const filter = new ThinkFilter();
      let out = '';
      for (const piece of full.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g'))!)
        out += filter.push(piece);
      out += filter.flush();
      expect(out).toBe('Hola, ¿qué tal?');
    }
  });

  it('passes ordinary streamed text through untouched, including a leading "<"', () => {
    const filter = new ThinkFilter();
    expect(filter.push('<')).toBe('');
    expect(filter.push('b>bold</b>')).toBe('<b>bold</b>');
    expect(filter.push(' and <think>')).toBe(' and <think>');
    const short = new ThinkFilter();
    expect(short.push('<th') + short.flush()).toBe('<th');
  });

  it('parses data URLs and rejects anything else', () => {
    expect(parseDataUrl('data:image/png;base64,AAAA')).toEqual({
      mediaType: 'image/png',
      base64: 'AAAA',
    });
    expect(() => parseDataUrl('https://example.com/a.png')).toThrowError(/data: URLs/);
  });

  it('appends text to the last user turn, or adds one', () => {
    expect(appendUserText([{ role: 'user', content: 'a' }], 'b')).toEqual([
      { role: 'user', content: 'a\n\nb' },
    ]);
    expect(
      appendUserText(
        [{ role: 'user', content: [{ type: 'image', dataUrl: 'data:image/png;base64,AA' }] }],
        'b',
      ),
    ).toEqual([
      {
        role: 'user',
        content: [
          { type: 'image', dataUrl: 'data:image/png;base64,AA' },
          { type: 'text', text: 'b' },
        ],
      },
    ]);
    expect(appendUserText([{ role: 'assistant', content: 'a' }], 'b')).toEqual([
      { role: 'assistant', content: 'a' },
      { role: 'user', content: 'b' },
    ]);
  });
});
