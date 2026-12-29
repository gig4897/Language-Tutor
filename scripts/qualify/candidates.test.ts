import { describe, expect, it } from 'vitest';
import { BUDGETS, CANDIDATES, MARGIN, REMAINDERS, TOKENS, TOO_DEAR, candidateUsd, estimateUsd, planFor } from './candidates';
import { describePlan, stepsFor } from './ladder';
import { MODEL_META, metaOf } from './models';
import { loadResults } from './report';

describe('the wider run: candidates and what they cost', () => {
  const tested = loadResults();

  it('lists each candidate once, with where its open/closed status and size come from', () => {
    expect(new Set(CANDIDATES.map((c) => c.id)).size).toBe(CANDIDATES.length);
    for (const c of CANDIDATES) {
      expect(c.source.length, c.id).toBeGreaterThan(5);
      expect(c.why.length, c.id).toBeGreaterThan(10);
      expect(c.price[0], c.id).toBeGreaterThan(0);
      if (c.open) expect(c.paramsB, c.id).toBeGreaterThan(0); // an open model without a size cannot go in the hardware table
      else expect(c.paramsB, c.id).toBeUndefined();
      if (c.group === 'hostable') expect(c.paramsB, c.id).toBeLessThanOrEqual(36);
      // a model that reasons, of a size run at home, is run the way it is run at home
      if (c.group === 'hostable') expect(!!c.noThink, c.id).toBe(c.reasons);
      // the page can name it and size it when its result arrives
      expect(metaOf(c.id), c.id).toMatchObject({ open: c.open, family: c.family });
    }
    // nothing on the list has a result already
    const have = new Set(tested.map((file) => file.model));
    expect(CANDIDATES.filter((c) => have.has(c.id)).map((c) => c.id)).toEqual([]);
    for (const item of TOO_DEAR) expect(CANDIDATES.some((c) => c.id === item.id), item.id).toBe(false);
    // other families and sizes than the ones tested
    const families = new Set(CANDIDATES.map((c) => c.family));
    for (const family of ['Llama', 'Muse', 'Qwen', 'GLM', 'Kimi', 'Granite', 'Command', 'Nemotron', 'LFM', 'Solar', 'Hunyuan', 'MiniMax', 'Mistral']) expect(families.has(family), family).toBe(true);
  });

  it('corrects what was listed as closed and is not', () => {
    expect(MODEL_META['deepseek/deepseek-v4.1-flash']).toMatchObject({ open: true, paramsB: 763 });
    expect(MODEL_META['mistralai/mistral-large-4-0']).toMatchObject({ open: true });
  });

  it('estimates cost from measured token counts', () => {
    // one language, no margin, a model that does not reason, at US$1 / 1 per million tokens
    const one = estimateUsd([1, 1], false, { paperLangs: 1, conversationLangs: 1, margin: 1 });
    expect(one).toBeCloseTo((TOKENS.paperIn + TOKENS.paperOut + TOKENS.conversationIn + TOKENS.conversationOut) / 1e6, 9);
    // the conversation test sends nearly three times what the paper does
    expect(TOKENS.conversationIn / TOKENS.paperIn).toBeGreaterThan(2.5);
    // reasoning multiplies the output only
    expect(estimateUsd([0, 1], true, { margin: 1 }) / estimateUsd([0, 1], false, { margin: 1 })).toBeCloseTo(TOKENS.reasoningFactor, 6);
    expect(estimateUsd([1, 0], true)).toBeCloseTo(estimateUsd([1, 0], false), 9);
    expect(estimateUsd([1, 1], false) / estimateUsd([1, 1], false, { margin: 1 })).toBeCloseTo(MARGIN, 9);
    // the conversation test alone
    expect(estimateUsd([2, 10], true, { paperLangs: 0, outputFactor: 1, margin: 1 })).toBeCloseTo((7 * (TOKENS.conversationIn * 2 + TOKENS.conversationOut * 10)) / 1e6, 9);
    // a hostable model that reasons is costed as it will be run: with reasoning off
    const inkling = CANDIDATES.find((c) => c.id === 'thinkingmachines/inkling-2-mini');
    expect(inkling && candidateUsd(inkling)).toBeCloseTo(estimateUsd([0.025, 0.099], false), 9);
  });

  it('gives three plans, each inside its budget and each holding the one below', () => {
    let previous = 0;
    for (const budget of BUDGETS) {
      const plan = planFor(budget);
      expect(plan.usd, `plan ${budget}`).toBeLessThanOrEqual(budget);
      expect(plan.usd, `plan ${budget}`).toBeGreaterThan(budget * 0.6);
      expect(plan.usd).toBeGreaterThan(previous);
      previous = plan.usd;
      expect(plan.candidates.every((c) => c.budget <= budget)).toBe(true);
      expect(plan.usd).toBeCloseTo(plan.lines.reduce((sum, line) => sum + line.usd, 0), 6);
    }
    // the first plan already answers the question for every size that can be run at home
    expect(planFor(15).candidates.filter((c) => c.group === 'hostable')).toHaveLength(CANDIDATES.filter((c) => c.group === 'hostable').length);
    expect(planFor(15).remainders).toEqual([]);
    expect(planFor(60).remainders).toHaveLength(REMAINDERS.length);
  });

  it('turns a plan into runner commands that can be stopped and run again', () => {
    const steps = stepsFor(60, tested);
    for (const step of steps) {
      expect(step.args).toContain('--full');
      expect(step.args).toContain('--resume');
      expect(step.args).toContain('--skip-done');
      expect(step.usd).toBeGreaterThan(0);
    }
    // models already on the table sit the conversation test alone, on top of their paper
    const first = steps.filter((step) => step.part === 'tested');
    expect(first.length).toBe(tested.filter((file) => file.endpoint === 'openrouter').length - tested.filter((file) => /claude-sonnet|gpt-6\.2-sol|gemini-4-carbon|grok-4\.7/.test(file.model)).length);
    for (const step of first) expect(step.args.join(' ')).toContain('--sections conversation --merge');
    // a row that was run with reasoning off is continued the same way
    const variant = first.find((step) => step.what.includes('reasoning off'));
    if (variant) expect(variant.args.join(' ')).toContain('--variant reasoning off --no-think');
    // new hostable models that reason are run with reasoning off, as their own row
    const inkling = steps.find((step) => step.model === 'thinkingmachines/inkling-2-mini');
    expect(inkling?.args.join(' ')).toContain('--variant reasoning off --no-think');
    expect(steps.find((step) => step.model === 'cohere/command-r7b-12-2024')?.args).not.toContain('--no-think');
    // the unfinished flagships: missing languages in full, then the conversation test on the rest, paced
    const sonnet = steps.filter((step) => step.model === 'anthropic/claude-sonnet-5.6');
    expect(sonnet.map((step) => step.what)).toEqual(['paper and conversation test in fr, pt', 'conversation test in the languages already sat']);
    expect(sonnet[0]?.args.join(' ')).toContain('--langs fr,pt');
    expect(sonnet[0]?.args.join(' ')).toContain('--rpm 18 --concurrency 3');
    // order: tested first, then hostable, larger, cloud, flagships
    const parts = steps.map((step) => step.part).filter((part, i, all) => part !== all[i - 1]);
    expect(parts).toEqual(['tested', 'hostable', 'open-large', 'cloud', 'remainders']);
    const text = describePlan(15, tested).join('\n');
    expect(text).toMatch(/Plan for about US\$15/);
    expect(text).toMatch(/Left out of every plan[\s\S]*Claude Opus 5\.6/);
  });
});
