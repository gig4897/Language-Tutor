/**
 * The wider run: models we have not tested yet, and what each would cost to test. `ladder.ts`
 * is the command that runs it.
 *
 * Only models with fewer than 250 billion parameters are tested, and no frontier models (the
 * owner's decision, 2026-12-29). A closed model whose size is not published cannot be shown to
 * be under the limit, so everything here has open weights.
 *
 * Drawn up on 2026-12-29 from OpenRouter's public model list (`GET /api/v1/models`, no key
 * needed). For every model:
 *   - open weights is OpenRouter's own `is_open_weight` flag, never a guess;
 *   - the size is the parameter count on its Hugging Face page (marked "HF"),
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

/** Nothing of this many billion parameters or more is tested. */
export const MAX_PARAMS_B = 250;

/** May this model be part of a paid run? */
export const inScope = (model: { open?: boolean; paramsB?: number } | undefined): boolean =>
  !!model?.open && model.paramsB !== undefined && model.paramsB < MAX_PARAMS_B;

/** `hostable`: 36B and under, for one graphics card. `workstation`: larger, up to the limit. */
export type CandidateGroup = 'hostable' | 'workstation';

export interface Candidate {
  /** The id OpenRouter serves it under. */
  id: string;
  name: string;
  family: string;
  open: true;
  /** Total parameters in billions. */
  paramsB: number;
  /** Where the size comes from. */
  source: string;
  note?: string;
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
  why: string;
}

/** Providers of these refuse a request with reasoning switched off (HTTP 400, seen 2026-12-29), so they sit as they come. */
const ALWAYS_REASONS = new Set(['meta/muse-glimmer-1.5', 'liquid/lfm-2.5-24b-a2b']);

const hostable = (id: string, name: string, family: string, paramsB: number, source: string, price: [number, number], reasons: boolean, why: string, note?: string): Candidate => ({
  id, name, family, open: true, paramsB, source, ...(note ? { note } : {}), group: 'hostable', price, reasons, ...(reasons && !ALWAYS_REASONS.has(id) ? { noThink: true } : {}), why,
});
const workstation = (id: string, name: string, family: string, paramsB: number, source: string, price: [number, number], reasons: boolean, why: string, note?: string): Candidate => ({
  id, name, family, open: true, paramsB, source, ...(note ? { note } : {}), group: 'workstation', price, reasons, why,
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

  /* ── larger open weights, under the limit (a workstation or a small server) ── */
  workstation('meta-llama/llama-4-scout', 'Llama 4 Scout 109B (A17B)', 'Llama', 109, 'HF: 108.6B', [0.1, 0.3], false, 'Llama 4: Llama 3.3 70B was fit in no language.', 'mixture-of-experts, 17B active'),
  workstation('tencent/hy4.1-flash', 'Hunyuan 4.1 Flash 220B', 'Hunyuan', 220, 'HF: 220B', [0.035, 0.14], true, 'Tencent\'s open flash model; very cheap.'),
  workstation('nvidia/nemotron-3-super-120b-a12b', 'Nemotron 3 Super 120B (A12B)', 'Nemotron', 120, 'name: 120B, 12B active', [0.075, 0.4], true, 'Workstation size, 12B active.', 'mixture-of-experts, ~12B active'),
  workstation('minimax/minimax-m3.1-flash', 'MiniMax M3.1 Flash 220B', 'MiniMax', 220, 'HF: 220B', [0.09, 0.38], true, 'MiniMax\'s open flash model.'),
  workstation('mistralai/mistral-small-2603', 'Mistral Small 4 119B', 'Mistral', 119, 'name: 119B', [0.15, 0.6], true, 'The successor to Mistral Small 3.2, which was fit in Spanish and French only.'),
  workstation('cohere/command-a-plus', 'Command A+ 219B', 'Command', 218.8, 'HF: 218.8B, Apache-2.0', [0.3, 1.5], true, 'Lists Bengali, Hindi and Arabic: the three languages where open models are weakest.'),
  workstation('qwen/qwen3-next-80b-a3b-instruct', 'Qwen 3 Next 80B (A3B)', 'Qwen', 80, 'name: 80B, 3B active', [0.09, 1.1], false, 'Workstation size, fast.', 'mixture-of-experts, ~3B active'),
  workstation('qwen/qwen3.5-122b-a10b', 'Qwen 3.5 122B (A10B)', 'Qwen', 122, 'name: 122B, 10B active', [0.26, 2.08], true, 'The largest Qwen that still fits a workstation.', 'mixture-of-experts, ~10B active'),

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

/** A candidate's entry for the model list (so that a result of it is named and sized on the page). */
export function candidateMeta(id: string): { name: string; family: string; paramsB?: number; open: boolean; note?: string } | undefined {
  const c = CANDIDATES.find((candidate) => candidate.id === id);
  if (!c) return undefined;
  return { name: c.name, family: c.family, open: c.open, paramsB: c.paramsB, ...(c.note ? { note: c.note } : {}) };
}
