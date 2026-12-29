/**
 * The wider run: models we have not tested yet, what each would cost to test, and the plan for
 * three budgets. `ladder.ts` is the command that runs a plan.
 *
 * Drawn up on 2026-12-29 from OpenRouter's public model list (`GET /api/v1/models`, no key
 * needed). For every model:
 *   - open or closed is OpenRouter's own `is_open_weight` flag, never a guess;
 *   - the size of an open model is the parameter count on its Hugging Face page (marked "HF"),
 *     or the figure in its published name (marked "name");
 *   - the price is the listed US$ per million tokens on that day. `ladder.ts` reads the live
 *     price again before it runs anything.
 *
 * The cost figures are estimates from token counts measured here:
 *   - the paper: about 40 000 tokens in and 5 400 out per language (the median of the 28 models
 *     run on exam 2026-12-28.2; 137 requests);
 *   - the conversation test: about 112 000 tokens in and 7 900 out per language (the real tutor's
 *     prompts for the eight French conversations, counted through a stand-in endpoint; about 130
 *     requests) — nearly three times the paper, because every turn sends the conversation so far;
 *   - a model that reasons before it answers writes about 4.6 times as many output tokens
 *     (the median of the reasoning models we ran; some wrote 12 to 55 times as many).
 * Providers also charged up to 2.5 times the listed price for some open models. Read every
 * figure as "this, give or take half".
 */
import { LANG_CODES } from '../../src/contracts/languages';
import type { LangCode } from '../../src/contracts/languages';

export const TOKENS = { paperIn: 40_000, paperOut: 5_400, conversationIn: 112_000, conversationOut: 7_900, reasoningFactor: 4.6 } as const;
/** Added to every estimate for retries, repairs and providers that charge above the listed price. */
export const MARGIN = 1.25;

export type CandidateGroup = 'hostable' | 'open-large' | 'cloud' | 'flagship';

export interface Candidate {
  /** The id OpenRouter serves it under. */
  id: string;
  name: string;
  family: string;
  open: boolean;
  /** Total parameters in billions (open models). */
  paramsB?: number;
  /** Where open/closed and the size come from. */
  source: string;
  note?: string;
  tier?: 'small' | 'flagship';
  group: CandidateGroup;
  /** Listed US$ per million tokens (prompt, completion) on 2026-12-29. */
  price: [number, number];
  /** The listing says the model can reason before answering. */
  reasons: boolean;
  /**
   * Run it with reasoning switched off, as a separate "reasoning off" row — how a model of this
   * size is run at home, and a twentieth of the cost. (Reasoning on lost Gemma 4 26B sixteen answers.)
   */
  noThink?: boolean;
  /** The budget (US$) from which it is included. */
  budget: 15 | 30 | 60;
  why: string;
}

const hostable = (id: string, name: string, family: string, paramsB: number, source: string, price: [number, number], reasons: boolean, why: string, note?: string): Candidate => ({
  id, name, family, open: true, paramsB, source, ...(note ? { note } : {}), group: 'hostable', price, reasons, ...(reasons ? { noThink: true } : {}), budget: 15, why,
});
const large = (id: string, name: string, family: string, paramsB: number, source: string, price: [number, number], reasons: boolean, budget: Candidate['budget'], why: string, note?: string): Candidate => ({
  id, name, family, open: true, paramsB, source, ...(note ? { note } : {}), group: 'open-large', price, reasons, budget, why,
});
const cloud = (id: string, name: string, family: string, price: [number, number], budget: Candidate['budget'], why: string, tier: 'small' | 'flagship' = 'small'): Candidate => ({
  id, name, family, open: false, source: 'OpenRouter: not open weight', tier, group: tier === 'flagship' ? 'flagship' : 'cloud', price, reasons: true, budget, why,
});

export const CANDIDATES: Candidate[] = [
  /* ── open weights you can run at home (36B and under), families and sizes not yet tested ── */
  hostable('thinkingmachines/inkling-2-mini', 'Inkling 2 Mini 26B', 'Inkling', 26.4, 'HF: 26.4B, Apache-2.0', [0.025, 0.099], true, 'A new family at the size where Gemma 4 becomes fit; the cheapest model on the list.', 'mixture-of-experts'),
  hostable('meta/muse-glimmer-1.5', 'Muse Glimmer 1.5 30B', 'Muse', 29.8, 'HF: 29.8B, Apache-2.0', [0.3, 1.2], true, 'Meta\'s open Muse model of hostable size.'),
  hostable('z-ai/glm-4.7-flash', 'GLM 4.7 Flash 31B', 'GLM', 31.2, 'HF: 31.2B, MIT', [0.061, 0.4], true, 'The GLM family at a hostable size; Chinese-first, so a check on Mandarin.'),
  hostable('nvidia/nemotron-3.5-lightning', 'Nemotron 3.5 Lightning 30B (A3B)', 'Nemotron', 30, 'name: 30B, 3B active', [0.05, 0.16], true, 'NVIDIA\'s small mixture-of-experts model: fast on a single card.', 'mixture-of-experts, ~3B active'),
  hostable('liquid/lfm-2.5-24b-a2b', 'LFM 2.5 24B (A2B)', 'LFM', 24, 'HF: 24.0B', [0.05, 0.7], true, 'Liquid\'s edge model; lists Arabic and Hindi among its languages.', 'mixture-of-experts, ~2B active'),
  hostable('ibm-granite/granite-4.2-8b', 'Granite 4.2 8B', 'Granite', 8.8, 'HF: 8.8B, Apache-2.0', [0.06, 0.15], true, 'A current 8B model: nothing at 8–9B is fit yet outside Portuguese.'),
  hostable('cohere/command-r7b-12-2024', 'Command R7B 8B', 'Command', 8, 'HF: 8.0B, CC BY-NC 4.0', [0.037, 0.15], false, 'Cohere trains for many languages; this one lists Arabic and Hindi.', 'non-commercial licence'),
  hostable('cohere/command-r-08-2024', 'Command R 32B', 'Command', 32.3, 'HF: 32.3B, CC BY-NC 4.0', [0.15, 0.6], false, 'The same family at 32B.', 'non-commercial licence'),
  hostable('qwen/qwen3.6-35b-a3b', 'Qwen 3.6 35B (A3B)', 'Qwen', 36, 'HF: 36.0B, Apache-2.0', [0.12, 0.9], true, 'Between Qwen 3.5 and Qwen 4, which was fit in five languages.', 'mixture-of-experts, ~3B active'),
  hostable('qwen/qwen3-14b', 'Qwen 3 14B', 'Qwen', 14.8, 'HF: 14.8B, Apache-2.0', [0.12, 0.24], true, 'A size we have no Qwen at: 12–14B is where Spanish and French start to work.'),
  hostable('qwen/qwen3-30b-a3b-instruct-2507', 'Qwen 3 30B (A3B) Instruct', 'Qwen', 30.5, 'HF: 30.5B, Apache-2.0', [0.1, 0.32], false, 'A widely hosted non-reasoning build.', 'mixture-of-experts, ~3B active'),
  hostable('prism-ml/ternary-bonsai-2-9b', 'Ternary Bonsai 2 9B (2-bit)', 'Bonsai', 9, 'HF: a ternary (about 2 bits a weight) build of Qwen 3.5 9B, Apache-2.0', [0.08, 0.13], true, 'Runs in about 3 GB: what a 2-bit model can do matters to anyone without a graphics card.', 'ternary weights; a build of Qwen 3.5 9B'),
  hostable('prism-ml/ternary-bonsai-2-27b', 'Ternary Bonsai 2 27B (2-bit)', 'Bonsai', 27, 'HF: a ternary (about 2 bits a weight) build of Qwen 3.8 27B, Apache-2.0', [0.075, 0.5], true, 'Qwen 3.8 27B in about 8 GB. If it holds up, it changes the hardware table.', 'ternary weights; a build of Qwen 3.8 27B'),
  hostable('liquid/lfm-3-1.7b', 'LFM 3 1.7B', 'LFM', 1.7, 'HF: 1.7B', [0.08, 0.2], true, 'A current model of phone size, to mark the floor.'),
  hostable('meta-llama/llama-3.2-3b-instruct', 'Llama 3.2 3B', 'Llama', 3.2, 'name: 3B', [0.05, 0.33], false, 'Sat only the short check so far, at 4-bit.'),

  /* ── larger open weights (a workstation or a server), other families ── */
  large('meta-llama/llama-4-scout', 'Llama 4 Scout 109B (A17B)', 'Llama', 109, 'HF: 108.6B', [0.1, 0.3], false, 15, 'Llama 4: Llama 3.3 70B was fit in no language.', 'mixture-of-experts, 17B active'),
  large('tencent/hy4.1-flash', 'Hunyuan 4.1 Flash 220B', 'Hunyuan', 220, 'HF: 220B', [0.035, 0.14], true, 15, 'Tencent\'s open flash model; very cheap.'),
  large('z-ai/glm-5.3-flash', 'GLM 5.3 Flash 321B', 'GLM', 321, 'HF: 321B, MIT', [0.075, 0.25], true, 15, 'The current GLM flash model.'),
  large('nvidia/nemotron-3-super-120b-a12b', 'Nemotron 3 Super 120B (A12B)', 'Nemotron', 120, 'name: 120B, 12B active', [0.075, 0.4], true, 15, 'Workstation size, 12B active.', 'mixture-of-experts, ~12B active'),
  large('minimax/minimax-m3.1-flash', 'MiniMax M3.1 Flash 220B', 'MiniMax', 220, 'HF: 220B', [0.09, 0.38], true, 15, 'MiniMax\'s open flash model.'),
  large('meta-llama/llama-4-maverick', 'Llama 4 Maverick 400B (A17B)', 'Llama', 400, 'name: 17B × 128 experts', [0.35, 1.0], false, 30, 'The larger Llama 4.', 'mixture-of-experts, 17B active'),
  large('mistralai/mistral-small-2603', 'Mistral Small 4 119B', 'Mistral', 119, 'name: 119B', [0.15, 0.6], true, 30, 'The successor to Mistral Small 3.2, which was fit in Spanish and French only.'),
  large('mistralai/mistral-large-2512', 'Mistral Large 3 675B', 'Mistral', 675, 'name: 675B', [0.5, 1.5], false, 30, 'Mistral\'s large open model, without reasoning.'),
  large('cohere/command-a-plus', 'Command A+ 219B', 'Command', 218.8, 'HF: 218.8B, Apache-2.0', [0.3, 1.5], true, 30, 'Lists Bengali, Hindi and Arabic: the three languages where open models are weakest.'),
  large('thinkingmachines/inkling-2-small', 'Inkling 2 Small 594B', 'Inkling', 594, 'HF: 594B, Apache-2.0', [0.15, 0.5], true, 30, 'The larger Inkling.'),
  large('xiaomi/mimo-v2.6-flash', 'MiMo V2.6 Flash 311B', 'MiMo', 310.8, 'HF: 310.8B, MIT', [0.14, 0.28], true, 30, 'Another open family.'),
  large('baidu/ernie-5.5-flash-preview', 'ERNIE 5.5 Flash 300B', 'ERNIE', 299.6, 'HF: 299.6B, Apache-2.0', [0.28, 1.13], true, 30, 'Baidu\'s open model: a check on Mandarin.'),
  large('qwen/qwen3-next-80b-a3b-instruct', 'Qwen 3 Next 80B (A3B)', 'Qwen', 80, 'name: 80B, 3B active', [0.09, 1.1], false, 30, 'Workstation size, fast.', 'mixture-of-experts, ~3B active'),
  large('qwen/qwen3.5-122b-a10b', 'Qwen 3.5 122B (A10B)', 'Qwen', 122, 'name: 122B, 10B active', [0.26, 2.08], true, 30, 'The largest Qwen that still fits a workstation.', 'mixture-of-experts, ~10B active'),
  large('z-ai/glm-5.3', 'GLM 5.3 753B', 'GLM', 753, 'HF: 753B', [0.45, 2.0], true, 60, 'GLM\'s large model, as a reference.'),
  large('deepseek/deepseek-v4-pro', 'DeepSeek V4 Pro 1.6T', 'DeepSeek', 1599, 'HF: 1 599B, MIT', [0.89, 1.507], true, 60, 'DeepSeek V4.1 Flash was fit in all seven; this is its larger sibling.'),
  large('mistralai/mistral-large-4-0', 'Mistral Large 4 1T (A52B)', 'Mistral', 1000, 'name: 1T, 52B active', [0.7, 2.1], true, 60, 'Mistral\'s largest, as a reference.', 'mixture-of-experts, ~52B active'),

  /* ── closed cloud models: the cheap and middle tiers of each provider ── */
  cloud('qwen/qwen3.7-flash', 'Qwen 3.7 Flash', 'Qwen', [0.03, 0.13], 15, 'The cheapest closed model listed.'),
  cloud('upstage/solar-mini-4-5', 'Solar Mini 4.5', 'Solar', [0.03, 0.12], 15, 'Upstage\'s small model.'),
  cloud('meta/muse-ember-1.1', 'Muse Ember 1.1', 'Muse', [0.07, 0.35], 15, 'Meta\'s cheap cloud tier.'),
  cloud('openai/gpt-5-nano', 'GPT-5 nano', 'OpenAI', [0.05, 0.4], 15, 'OpenAI\'s cheapest tier.'),
  cloud('qwen/qwen3.8-flash', 'Qwen 3.8 Flash', 'Qwen', [0.15, 0.47], 30, 'Alibaba\'s current flash tier.'),
  cloud('upstage/solar-pro4', 'Solar Pro 4', 'Solar', [0.15, 0.6], 30, 'Upstage\'s middle tier.'),
  cloud('bytedance-seed/seed-2.0-mini', 'Seed 2.0 Mini', 'Seed', [0.1, 0.4], 30, 'ByteDance\'s small model.'),
  cloud('moonshotai/kimi-k3.2-flash', 'Kimi K3.2 Flash', 'Kimi', [0.3, 1.2], 30, 'The Kimi family at a price that can be tested (the open Kimi K3 would cost about US$9).'),
  cloud('z-ai/glm-5.3-flashx', 'GLM 5.3 FlashX', 'GLM', [0.37, 1.25], 30, 'Z.ai\'s closed flash tier.'),
  cloud('qwen/qwen3.7-plus', 'Qwen 3.7 Plus', 'Qwen', [0.32, 1.28], 30, 'Alibaba\'s middle tier.'),
  cloud('amazon/nova-2-lite-v1', 'Nova 2 Lite', 'Nova', [0.33, 2.75], 30, 'Amazon\'s current small model.'),
  cloud('google/gemini-3.8-flash', 'Gemini 3.8 Flash', 'Google', [0.75, 3.75], 60, 'Google\'s middle tier: Flash-Lite is fit in three languages only.'),
  cloud('openai/gpt-6.1-terra', 'GPT-6.1 Terra', 'OpenAI', [1.0, 5.0], 60, 'OpenAI\'s middle tier.'),
  cloud('x-ai/grok-4.3', 'Grok 4.3', 'xAI', [1.25, 2.5], 60, 'xAI\'s cheaper model.'),
  cloud('minimax/minimax-m4', 'MiniMax M4', 'MiniMax', [0.8, 3.1], 60, 'MiniMax\'s closed model.'),
  cloud('meta/muse-spark-1.3', 'Muse Spark 1.3', 'Muse', [1.25, 4.25], 60, 'Meta\'s middle tier.'),
];

/** Rows already on the table that a plan finishes or extends. */
export interface Remainder {
  id: string;
  /** Which result row (a variant has its own). */
  variant?: string;
  /** Languages whose paper is still to sit. */
  paper: LangCode[];
  /** Output tokens relative to a model that does not reason, measured on its own run. */
  outputFactor: number;
  price: [number, number];
  budget: 15 | 30 | 60;
  why: string;
}

/**
 * The flagships of the last ladder that ran out of credit part-way. The conversation test is
 * sat in all seven languages; the paper only where it is missing.
 */
export const REMAINDERS: Remainder[] = [
  { id: 'openai/gpt-6.2-sol', paper: ['pt'], outputFactor: 1, price: [2, 10], budget: 30, why: 'One language short of a full row; a flagship as a reference.' },
  { id: 'anthropic/claude-sonnet-5.6', paper: ['fr', 'pt'], outputFactor: 2.8, price: [2, 10], budget: 60, why: 'Two languages short; the strongest model on the table.' },
  { id: 'x-ai/grok-4.7', paper: ['zh', 'hi', 'es', 'ar', 'fr', 'pt'], outputFactor: 2.5, price: [2, 6], budget: 60, why: 'Bengali only so far.' },
];

/** Left out of every plan, with what each would cost: say so rather than run it by default. */
export const TOO_DEAR: Array<{ id: string; name: string; usd: number; why: string }> = [
  { id: 'google/gemini-4-carbon', name: 'Gemini 4 Carbon (six languages and the conversation test)', usd: 10.6, why: 'US$4 / 20 per million tokens.' },
  { id: 'anthropic/claude-opus-5.6', name: 'Claude Opus 5.6', usd: 16, why: 'US$4 / 20 per million tokens; Sonnet 5.6 already scores 97–100.' },
  { id: 'moonshotai/kimi-k3', name: 'Kimi K3 (open, 2 780B)', usd: 8.8, why: 'US$15.90 per million output tokens, and it reasons.' },
  { id: 'google/gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', usd: 6, why: 'US$1.5 / 7.5 per million tokens.' },
  { id: 'mistralai/mistral-medium-3-5', name: 'Mistral Medium 3.5 (open, 128B)', usd: 6, why: 'US$1.5 / 7.5 per million tokens.' },
  { id: 'meta/muse-spark-open', name: 'Muse Spark Open (open, 816B)', usd: 3.9, why: 'A server-only model at flagship prices.' },
  { id: 'openai/gpt-6.3-astra', name: 'GPT-6.3 Astra', usd: 32, why: 'US$8 / 40 per million tokens.' },
  { id: 'anthropic/claude-fable-5.2', name: 'Claude Fable 5.2', usd: 32, why: 'US$8 / 40 per million tokens.' },
];

export interface CostOptions {
  /** Languages whose paper is sat (default 7). */
  paperLangs?: number;
  /** Languages whose conversation test is sat (default 7). */
  conversationLangs?: number;
  /** Output tokens relative to a non-reasoning model (default: 4.6 for a model that reasons, else 1). */
  outputFactor?: number;
  margin?: number;
}

/** Estimated US$ to sit the paper and the conversation test, from the listed price per million tokens. */
export function estimateUsd(price: readonly [number, number], reasons: boolean, options: CostOptions = {}): number {
  const factor = options.outputFactor ?? (reasons ? TOKENS.reasoningFactor : 1);
  const paper = (TOKENS.paperIn * price[0] + TOKENS.paperOut * factor * price[1]) / 1e6;
  const talk = (TOKENS.conversationIn * price[0] + TOKENS.conversationOut * factor * price[1]) / 1e6;
  const usd = paper * (options.paperLangs ?? LANG_CODES.length) + talk * (options.conversationLangs ?? LANG_CODES.length);
  return usd * (options.margin ?? MARGIN);
}

/** A candidate as it will be run: a hostable model that reasons is run with reasoning off. */
export function candidateUsd(candidate: Candidate): number {
  return estimateUsd(candidate.price, candidate.reasons && !candidate.noThink);
}

export function remainderUsd(remainder: Remainder): number {
  return estimateUsd(remainder.price, true, { paperLangs: remainder.paper.length, outputFactor: remainder.outputFactor });
}

export const BUDGETS = [15, 30, 60] as const;
export type Budget = (typeof BUDGETS)[number];

/**
 * What the conversation test alone costs for the rows already on the table (seven languages,
 * margin included), from each row's own token counts on the paper: the 24 rows that are not
 * flagships, and the four flagships.
 */
export const TESTED_CONVERSATION_USD = { others: 5.9, sonnet: 3.9, sol: 2.65, carbon: 7.4, grok: 3.0 } as const;

export interface PlanLine {
  what: string;
  models: number;
  usd: number;
}

export interface Plan {
  budget: Budget;
  lines: PlanLine[];
  usd: number;
  candidates: Candidate[];
  remainders: Remainder[];
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** Everything a budget buys (each budget includes the ones below it). */
export function planFor(budget: Budget): Plan {
  const candidates = CANDIDATES.filter((c) => c.budget <= budget);
  const remainders = REMAINDERS.filter((r) => r.budget <= budget);
  const of = (group: CandidateGroup) => candidates.filter((c) => c.group === group);
  const line = (what: string, list: Candidate[]): PlanLine[] => (list.length ? [{ what, models: list.length, usd: sum(list.map(candidateUsd)) }] : []);
  const lines: PlanLine[] = [
    { what: 'Conversation test for the 24 models already tested that are not flagships (26 rows)', models: 24, usd: TESTED_CONVERSATION_USD.others },
    ...line('New open models you can run at home (36B and under): paper and conversation test', of('hostable')),
    ...line('New larger open models: paper and conversation test', of('open-large')),
    ...line('New closed cloud models, cheap and middle tiers: paper and conversation test', of('cloud')),
    ...(remainders.length ? [{ what: `Flagships of the last ladder finished, with the conversation test (${remainders.map((r) => r.id.split('/')[1]).join(', ')})`, models: remainders.length, usd: sum(remainders.map(remainderUsd)) }] : []),
  ];
  return { budget, lines, usd: sum(lines.map((l) => l.usd)), candidates, remainders };
}

/** A candidate's entry for the model list (so that a result of it is named and sized on the page). */
export function candidateMeta(id: string): { name: string; family: string; paramsB?: number; open: boolean; tier?: 'small' | 'flagship'; note?: string } | undefined {
  const c = CANDIDATES.find((candidate) => candidate.id === id);
  if (!c) return undefined;
  return { name: c.name, family: c.family, open: c.open, ...(c.paramsB ? { paramsB: c.paramsB } : {}), ...(c.tier ? { tier: c.tier } : {}), ...(c.note ? { note: c.note } : {}) };
}
