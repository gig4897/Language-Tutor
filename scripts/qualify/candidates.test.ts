import { describe, expect, it } from 'vitest';
import { LANG_CODES } from '../../src/contracts/languages';
import { CANDIDATES, MARGIN, MAX_PARAMS_B, TOKENS, candidateUsd, estimateUsd, inScope } from './candidates';
import { conversationUsd, describePlan, langsDue, stepsFor } from './ladder';
import { MODEL_META, metaOf } from './models';
import { loadResults } from './report';

describe('the wider run: who is tested and what it costs', () => {
  const tested = loadResults();

  it('tests only models under 250B with a published size', () => {
    expect(MAX_PARAMS_B).toBe(250);
    expect(CANDIDATES.length).toBeGreaterThan(15);
    for (const c of CANDIDATES) expect(inScope(c), c.id).toBe(true);
    expect(inScope({ open: true, paramsB: 250 })).toBe(false);
    expect(inScope({ open: true })).toBe(false); // no size: cannot be shown to be under the limit
    expect(inScope({ open: false, paramsB: 30 })).toBe(false);
    expect(inScope(undefined)).toBe(false);
    // … and that holds for the models already on the table, too
    const models = new Set(stepsFor(tested).map((step) => step.model));
    for (const id of ['mistralai/mistral-5-flash', 'deepseek/deepseek-v4.1-flash', 'anthropic/claude-haiku-5.5', 'openai/gpt-6-luna', 'openai/gpt-6.2-sol', 'google/gemini-3.5-flash-lite', 'x-ai/grok-4.7']) expect(models.has(id), id).toBe(false);
    for (const model of models) expect(metaOf(model)?.paramsB, model).toBeLessThan(250);
  });

  it('lists each candidate once, with where its size comes from', () => {
    expect(new Set(CANDIDATES.map((c) => c.id)).size).toBe(CANDIDATES.length);
    for (const c of CANDIDATES) {
      expect(c.source.length, c.id).toBeGreaterThan(5);
      expect(c.why.length, c.id).toBeGreaterThan(10);
      expect(c.price[0], c.id).toBeGreaterThan(0);
      if (c.group === 'hostable') expect(c.paramsB, c.id).toBeLessThanOrEqual(36);
      else expect(c.paramsB, c.id).toBeGreaterThan(36);
      // a model that reasons, of a size run at home, is run the way it is run at home
      if (c.group === 'hostable') expect(!!c.noThink, c.id).toBe(c.reasons);
      // the page can name it and size it when its result arrives
      expect(metaOf(c.id), c.id).toMatchObject({ open: true, family: c.family, paramsB: c.paramsB });
    }
    const families = new Set(CANDIDATES.map((c) => c.family));
    for (const family of ['Llama', 'Muse', 'Qwen', 'GLM', 'Granite', 'Command', 'Nemotron', 'LFM', 'Hunyuan', 'MiniMax', 'Mistral']) expect(families.has(family), family).toBe(true);
  });

  it('knows an open model that was once listed as closed', () => {
    expect(MODEL_META['deepseek/deepseek-v4.1-flash']).toMatchObject({ open: true, paramsB: 763 });
  });

  it('estimates cost from measured token counts', () => {
    // one language, no margin, a model that does not reason, at US$1 / 1 per million tokens
    const one = estimateUsd([1, 1], false, { paperLangs: 1, conversationLangs: 1, margin: 1 });
    expect(one).toBeCloseTo((TOKENS.paperIn + TOKENS.paperOut + TOKENS.conversationIn + TOKENS.conversationOut) / 1e6, 9);
    expect(TOKENS.conversationIn / TOKENS.paperIn).toBeGreaterThan(2.5);
    // reasoning multiplies the output only
    expect(estimateUsd([0, 1], true, { margin: 1 }) / estimateUsd([0, 1], false, { margin: 1 })).toBeCloseTo(TOKENS.reasoningFactor, 6);
    expect(estimateUsd([1, 0], true)).toBeCloseTo(estimateUsd([1, 0], false), 9);
    expect(estimateUsd([1, 1], false) / estimateUsd([1, 1], false, { margin: 1 })).toBeCloseTo(MARGIN, 9);
    // a hostable model that reasons is costed as it will be run: with reasoning off
    const inkling = CANDIDATES.find((c) => c.id === 'thinkingmachines/inkling-2-mini');
    expect(inkling && candidateUsd(inkling)).toBeCloseTo(estimateUsd([0.025, 0.099], false), 9);
    // a tested model that wrote four times the usual output on its paper is costed for it
    const file = structuredClone(tested.find((f) => f.model === 'google/gemma-3-12b-it'));
    expect(file).toBeDefined();
    if (!file) return;
    file.pricing = { prompt: 0, completion: 1 };
    for (const lang of LANG_CODES) if (file.languages[lang]) file.languages[lang].usage.completionTokens = TOKENS.paperOut * 4;
    expect(conversationUsd(file, 1)).toBeCloseTo((TOKENS.conversationOut * 4 * MARGIN) / 1e6, 9);
  });

  it('gives a conversation test only where the paper is at least usable', () => {
    const steps = stepsFor(tested).filter((step) => step.part === 'tested');
    expect(steps.length).toBeGreaterThan(5);
    for (const step of steps) {
      const file = tested.find((f) => f.model === step.model && f.variant === step.variant && f.endpoint === 'openrouter');
      expect(file, step.model).toBeDefined();
      if (!file) continue;
      expect(step.paper).toBe(false);
      expect(langsDue(file)).toEqual(expect.arrayContaining(step.langs ?? []));
      expect(step.usd, step.model).toBeGreaterThan(0);
    }
    // Llama 3.1 8B is usable on paper nowhere: nothing to talk about
    expect(steps.some((step) => step.model === 'meta-llama/llama-3.1-8b-instruct')).toBe(false);
  });

  it('runs a new model on the paper first, the way that model is run at home', () => {
    const steps = stepsFor(tested);
    const inkling = steps.find((step) => step.model === 'thinkingmachines/inkling-2-mini');
    if (inkling?.part === 'hostable') {
      expect(inkling).toMatchObject({ paper: true, variant: 'reasoning off' });
      expect(inkling.args).toEqual(['--variant', 'reasoning off', '--no-think']);
      expect(inkling.langs).toBeUndefined();
    }
    const parts = steps.map((step) => step.part).filter((part, i, all) => part !== all[i - 1]);
    expect(['tested', 'hostable', 'workstation'].filter((part) => (parts as string[]).includes(part))).toEqual(parts);
    const text = describePlan(tested).join('\n');
    expect(text).toMatch(/Open models under 250B only/);
    expect(text).toMatch(/Not tested further .*Claude Haiku 5\.5/);
  });
});
