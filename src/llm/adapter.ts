/**
 * Pick the adapter for a connection's wire protocol.
 */
import { AnthropicModel } from './anthropic';
import { OpenAICompatibleModel } from './openai';
import { PRESET_QUIRKS } from './presets';
import type { AdapterConfig, ProbeableModel } from './types';

export function createTutorModel(config: AdapterConfig): ProbeableModel {
  const quirks = { ...PRESET_QUIRKS[config.connection.preset], ...config.quirks };
  const merged: AdapterConfig = { ...config, quirks };
  return config.connection.protocol === 'anthropic'
    ? new AnthropicModel(merged)
    : new OpenAICompatibleModel(merged);
}
