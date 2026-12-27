/**
 * Request headers that carry the learner's key. The only place a secret is put on the wire.
 */
import type { ModelProtocol } from '@/contracts/model';

/** Anthropic API version sent with every request (see anthropic.ts for what it implies). */
export const ANTHROPIC_VERSION = '2026-10-21';

export function authHeaders(
  protocol: ModelProtocol,
  secret: string | undefined,
): Record<string, string> {
  if (protocol === 'anthropic') {
    const headers: Record<string, string> = {
      'anthropic-version': ANTHROPIC_VERSION,
      // Required for Anthropic to answer a browser (CORS) request made with the learner's own key.
      'anthropic-dangerous-direct-browser-access': 'true',
    };
    if (secret) headers['x-api-key'] = secret;
    return headers;
  }
  return secret ? { authorization: `Bearer ${secret}` } : {};
}
