import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createScriptedModel } from './scripted';
import { collect } from './test-helpers';

const Turn = z.object({ reply: z.string(), done: z.boolean() });
const user = (content: string) => [{ role: 'user' as const, content }];

describe('createScriptedModel', () => {
  it('is deterministic and records its calls', async () => {
    const model = createScriptedModel({
      text: (o) =>
        `echo: ${typeof o.messages.at(-1)!.content === 'string' ? o.messages.at(-1)!.content : ''}`,
    });
    expect(await model.generateText({ messages: user('hola') })).toBe('echo: hola');
    expect(await model.generateText({ messages: user('hola') })).toBe('echo: hola');
    expect(model.calls.map((c) => c.kind)).toEqual(['text', 'text']);
    expect(model.lastUserText()).toBe('hola');
    expect(model.capabilities).toMatchObject({ jsonSchema: true, vision: true, streaming: true });
    model.reset();
    expect(model.calls).toEqual([]);
  });

  it('streams the text reply word by word unless a stream script is given', async () => {
    expect(
      await collect(
        createScriptedModel({ text: 'uno dos tres' }).streamText({ messages: user('x') }),
      ),
    ).toEqual(['uno ', 'dos ', 'tres']);
    expect(
      await collect(
        createScriptedModel({ stream: () => ['a', 'b'] }).streamText({ messages: user('x') }),
      ),
    ).toEqual(['a', 'b']);
    expect(await collect(createScriptedModel().streamText({ messages: user('x') }))).toEqual([
      'ok',
    ]);
  });

  it('returns scripted objects by schema name and validates them', async () => {
    const model = createScriptedModel({
      objects: { Turn: { reply: '¿Qué tal?', done: false }, Broken: { reply: 5 } },
      object: () => ({ reply: 'fallback', done: true }),
    });
    expect(
      await model.generateObject({ messages: user('x'), schema: Turn, schemaName: 'Turn' }),
    ).toEqual({ reply: '¿Qué tal?', done: false });
    expect(
      await model.generateObject({ messages: user('x'), schema: Turn, schemaName: 'Other' }),
    ).toEqual({ reply: 'fallback', done: true });
    await expect(
      model.generateObject({ messages: user('x'), schema: Turn, schemaName: 'Broken' }),
    ).rejects.toMatchObject({ name: 'ModelError', code: 'bad-output' });
    expect(model.calls.at(-1)).toMatchObject({ kind: 'object', schemaName: 'Broken' });
  });

  it('fails with bad-output when nothing is scripted for a schema, and passes handler errors through', async () => {
    await expect(
      createScriptedModel().generateObject({
        messages: user('x'),
        schema: Turn,
        schemaName: 'Turn',
      }),
    ).rejects.toMatchObject({ code: 'bad-output' });
    const failing = createScriptedModel({
      text: () => {
        throw new Error('scripted failure');
      },
    });
    await expect(failing.generateText({ messages: user('x') })).rejects.toThrow('scripted failure');
  });

  it('honours an aborted signal and capability overrides', async () => {
    const controller = new AbortController();
    controller.abort();
    const model = createScriptedModel({
      capabilities: { vision: false },
      label: 'Fake',
      connectionId: 'c9',
    });
    await expect(
      model.generateText({ messages: user('x'), signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'aborted' });
    expect(model).toMatchObject({ label: 'Fake', connectionId: 'c9' });
    expect(model.capabilities.vision).toBe(false);
  });
});

describe('scripted model: onFinish', () => {
  it('reports a complete reply by default, and a cut-off one when told to', async () => {
    const seen: boolean[] = [];
    const options = {
      messages: [{ role: 'user' as const, content: 'x' }],
      onFinish: (info: { truncated: boolean }) => void seen.push(info.truncated),
    };
    await createScriptedModel().generateText(options);
    for await (const piece of createScriptedModel({ truncated: true }).streamText(options))
      void piece;
    expect(seen).toEqual([false, true]);
  });
});
