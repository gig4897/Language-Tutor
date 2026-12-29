/**
 * What we know about the models in the ladder that the endpoints do not tell us: parameter
 * count (to answer "what is the smallest model that works") and whether the weights are open.
 * A model that is not listed here still runs and is reported; it just has no size.
 */
import { candidateMeta } from './candidates';

export interface ModelMeta {
  name: string;
  family: string;
  /** Billions of parameters (total, not "active"), when the weights are open. */
  paramsB?: number;
  open: boolean;
  /** 'small' | 'flagship' tier for cloud models. */
  tier?: 'small' | 'flagship';
  note?: string;
}

export const MODEL_META: Record<string, ModelMeta> = {
  /* ── local (Ollama, quantised Q4_K_M) ── */
  'gemma3:1b': { name: 'Gemma 3 1B', family: 'Gemma', paramsB: 1, open: true },
  'gemma3:4b': { name: 'Gemma 3 4B', family: 'Gemma', paramsB: 4.3, open: true },
  'gemma3:12b': { name: 'Gemma 3 12B', family: 'Gemma', paramsB: 12.2, open: true },
  'gemma4:e4b': { name: 'Gemma 4 E4B', family: 'Gemma', paramsB: 4, open: true, note: '"effective 4B"' },
  'gemma4:12b': { name: 'Gemma 4 12B', family: 'Gemma', paramsB: 12, open: true },
  'llama3.2:1b': { name: 'Llama 3.2 1B', family: 'Llama', paramsB: 1.2, open: true },
  'llama3.2:3b': { name: 'Llama 3.2 3B', family: 'Llama', paramsB: 3.2, open: true },
  'llama3.1:8b': { name: 'Llama 3.1 8B', family: 'Llama', paramsB: 8, open: true },
  'qwen3.5:0.8b': { name: 'Qwen 3.5 0.8B', family: 'Qwen', paramsB: 0.8, open: true },
  'qwen3.5:4b': { name: 'Qwen 3.5 4B', family: 'Qwen', paramsB: 4, open: true },
  'qwen3.5:9b': { name: 'Qwen 3.5 9B', family: 'Qwen', paramsB: 9, open: true },
  'mistral-nemo:12b': { name: 'Mistral Nemo 12B', family: 'Mistral', paramsB: 12.2, open: true },

  /* ── open weights, served by OpenRouter providers ── */
  'google/gemma-3-4b-it': { name: 'Gemma 3 4B', family: 'Gemma', paramsB: 4.3, open: true },
  'google/gemma-3-12b-it': { name: 'Gemma 3 12B', family: 'Gemma', paramsB: 12.2, open: true },
  'google/gemma-3-27b-it': { name: 'Gemma 3 27B', family: 'Gemma', paramsB: 27.4, open: true },
  'google/gemma-4-26b-a4b-it': { name: 'Gemma 4 26B (A4B)', family: 'Gemma', paramsB: 26, open: true, note: 'mixture-of-experts, ~4B active' },
  'google/gemma-4-31b-it': { name: 'Gemma 4 31B', family: 'Gemma', paramsB: 31, open: true },
  'meta-llama/llama-3.1-8b-instruct': { name: 'Llama 3.1 8B', family: 'Llama', paramsB: 8, open: true },
  'meta-llama/llama-3.3-70b-instruct': { name: 'Llama 3.3 70B', family: 'Llama', paramsB: 70.6, open: true },
  'meta-llama/llama-4-scout': { name: 'Llama 4 Scout', family: 'Llama', paramsB: 109, open: true, note: 'mixture-of-experts, 17B active' },
  'meta-llama/llama-4-maverick': { name: 'Llama 4 Maverick', family: 'Llama', paramsB: 400, open: true, note: 'mixture-of-experts, 17B active' },
  'mistralai/mistral-nemo': { name: 'Mistral Nemo 12B', family: 'Mistral', paramsB: 12.2, open: true },
  'mistralai/mistral-small-3.2-24b-instruct': { name: 'Mistral Small 3.2 24B', family: 'Mistral', paramsB: 24, open: true },
  'mistralai/ministral-3b-2512': { name: 'Ministral 3 3B', family: 'Mistral', paramsB: 3, open: true },
  'mistralai/ministral-8b-2512': { name: 'Ministral 3 8B', family: 'Mistral', paramsB: 8, open: true },
  'mistralai/ministral-14b-2512': { name: 'Ministral 3 14B', family: 'Mistral', paramsB: 14, open: true },
  'qwen/qwen3.5-9b': { name: 'Qwen 3.5 9B', family: 'Qwen', paramsB: 9, open: true },
  'qwen/qwen3.5-27b': { name: 'Qwen 3.5 27B', family: 'Qwen', paramsB: 27, open: true },
  'qwen/qwen3.8-27b': { name: 'Qwen 3.8 27B', family: 'Qwen', paramsB: 27, open: true },
  'qwen/qwen4-35b-a3b': { name: 'Qwen 4 35B (A3B)', family: 'Qwen', paramsB: 35, open: true, note: 'mixture-of-experts, ~3B active' },
  'qwen/qwen3.5-122b-a10b': { name: 'Qwen 3.5 122B (A10B)', family: 'Qwen', paramsB: 122, open: true, note: 'mixture-of-experts, ~10B active' },
  'openai/gpt-oss-20b': { name: 'gpt-oss 20B', family: 'gpt-oss', paramsB: 21, open: true, note: 'mixture-of-experts, 3.6B active' },
  'openai/gpt-oss-120b': { name: 'gpt-oss 120B', family: 'gpt-oss', paramsB: 117, open: true, note: 'mixture-of-experts, 5.1B active' },
  'microsoft/phi-4': { name: 'Phi-4 14B', family: 'Phi', paramsB: 14.7, open: true },
  // Listed by OpenRouter with open weights (mistralai/NemoChonk-Nano-95B-A7B-Preview and …-Flash-422B-A24B-Preview).
  'mistralai/mistral-5-nano': { name: 'Mistral 5 Nano 95B (A7B)', family: 'Mistral', paramsB: 95, open: true, note: 'mixture-of-experts, ~7B active' },
  'mistralai/mistral-5-flash': { name: 'Mistral 5 Flash 422B (A24B)', family: 'Mistral', paramsB: 422, open: true, note: 'mixture-of-experts, ~24B active' },
  'nvidia/nemotron-3-super-120b-a12b': { name: 'Nemotron 3 Super 120B', family: 'Nemotron', paramsB: 120, open: true, note: 'mixture-of-experts, ~12B active' },

  /* ── cloud models ── */
  'anthropic/claude-haiku-5.5': { name: 'Claude Haiku 5.5', family: 'Anthropic', open: false, tier: 'small' },
  'anthropic/claude-sonnet-5.6': { name: 'Claude Sonnet 5.6', family: 'Anthropic', open: false, tier: 'flagship' },
  'anthropic/claude-opus-5.6': { name: 'Claude Opus 5.6', family: 'Anthropic', open: false, tier: 'flagship' },
  'anthropic/claude-fable-5.2': { name: 'Claude Fable 5.2', family: 'Anthropic', open: false, tier: 'flagship' },
  'openai/gpt-6-luna': { name: 'GPT-6 Luna', family: 'OpenAI', open: false, tier: 'small' },
  'openai/gpt-6.2-sol': { name: 'GPT-6.2 Sol', family: 'OpenAI', open: false, tier: 'flagship' },
  'openai/gpt-6.1-terra': { name: 'GPT-6.1 Terra', family: 'OpenAI', open: false, tier: 'flagship' },
  'google/gemini-3.5-flash-lite': { name: 'Gemini 3.5 Flash-Lite', family: 'Google', open: false, tier: 'small' },
  'google/gemini-3.8-flash': { name: 'Gemini 3.8 Flash', family: 'Google', open: false, tier: 'small' },
  'google/gemini-4-hydrogen': { name: 'Gemini 4 Hydrogen', family: 'Google', open: false, tier: 'flagship' },
  'google/gemini-4-carbon': { name: 'Gemini 4 Carbon', family: 'Google', open: false, tier: 'flagship' },
  'google/gemini-4-neon': { name: 'Gemini 4 Neon', family: 'Google', open: false, tier: 'flagship' },
  // Open weights (deepseek-ai/DeepSeek-V4.1-Flash on Hugging Face: 763B parameters, MIT). It was listed here as a
  // closed cloud model until 2026-12-29; OpenRouter's `is_open_weight` flag and the model page say otherwise.
  'deepseek/deepseek-v4.1-flash': { name: 'DeepSeek V4.1 Flash', family: 'DeepSeek', paramsB: 763, open: true },
  'x-ai/grok-4.7': { name: 'Grok 4.7', family: 'xAI', open: false, tier: 'flagship' },

  'mistralai/mistral-large-4-0': { name: 'Mistral Large 4 1T (A52B)', family: 'Mistral', paramsB: 1000, open: true, note: 'mixture-of-experts, ~52B active' },
};

/** What we know about a model: the tested ones above, then the candidates of the wider run. */
export function metaOf(model: string): ModelMeta | undefined {
  return MODEL_META[model] ?? candidateMeta(model);
}
