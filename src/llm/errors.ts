/**
 * Error taxonomy: every failure the harness can surface becomes a ModelError with a stable code
 * and a one-sentence, plain-language hint for the learner.
 *
 * Provider error bodies differ a lot (verified against live endpoints, 2026-12-27):
 *   OpenAI / Groq / DeepSeek / Together  {"error":{"message","type","code","param"}}
 *   Anthropic                            {"type":"error","error":{"type","message"}}
 *   OpenRouter                           {"error":{"message","code":401}}
 *   Gemini (OpenAI-compatible)           [{"error":{"code":400,"message","status"}}]   ← an array, and 400 for a bad key
 *   Mistral                              {"detail":"Invalid API Key"}  or  {"message":{"detail":[…]}}
 *   xAI                                  {"code":"invalid-argument","error":"Incorrect API key…"}  ← 400 for a bad key
 *   Cloudflare Workers AI                {"errors":[{"message":"AiError: AiError: {\"error\":{…}} (id)","code":5007}]}  ← the model server's own error, as text inside its message
 *   Ollama (native paths)                {"error":"model 'x' not found"}
 */
import { ModelError } from '@/contracts/model';
import type { EndpointReach, ModelErrorCode } from '@/contracts/model';

export interface ErrorContext {
  /** Provider preset id, e.g. 'openai', 'ollama'. */
  preset?: string;
  reach?: EndpointReach;
  selfHosted?: boolean;
  /** The request URL (never contains a secret). */
  url?: string;
  /** Protocol of the page making the request ('https:' in production). */
  pageProtocol?: string;
  /**
   * The endpoint is on the app's own origin: the household's server passing requests on to its
   * model (/api/model/v1). No key, no CORS and no browser permission are involved there.
   */
  sameOrigin?: boolean;
}

export const HINTS: Record<ModelErrorCode, string> = {
  auth: 'Check that your key is correct and still active, then try again.',
  quota:
    'You have hit this provider’s rate limit or run out of credit — wait a moment, or top up your account.',
  network: 'Could not reach the model — check your internet connection and the address.',
  permission:
    'Your browser blocked access to devices on your network — allow it for this site in the browser’s site settings, then try again.',
  'model-not-found':
    'The provider does not recognise this model name — pick one from the list or check the spelling.',
  'context-length':
    'That was too much for this model at once — try something shorter, or a model with a larger context window.',
  'bad-output':
    'The model did not return a usable answer — try again, or switch to a stronger model.',
  unsupported: 'This model cannot do that (for example, read images) — choose a model that can.',
  refused: 'The model declined to answer that — rephrase it, or try a different model.',
  unavailable: 'The model service is down or overloaded right now — try again in a moment.',
  aborted: 'Cancelled.',
  unknown: 'Something went wrong at the provider — try again in a moment.',
};

export const NETWORK_HINTS = {
  offline: 'You appear to be offline — reconnect and try again.',
  selfHosted:
    'Could not reach your model server — check that it is running, that the address starts with https:// (or http://localhost on this computer), and that this app is in its allowed origins.',
  loopback:
    'Could not reach the model on this computer — check that it is running, that this app is in its allowed origins, and that you allowed the browser’s permission prompt.',
  mixedContent:
    'This app can only use an http:// address on this same computer — give your server an https:// address (Tailscale Serve does this) and paste that instead.',
  openai:
    'Could not reach OpenAI — a mistyped key looks like this too, so check your key as well as your connection.',
  timeout: 'The model took too long to answer — try again, or use a faster model.',
  rateLimit:
    'You are sending requests faster than this provider allows — wait a few seconds and try again.',
  credit:
    'This account is out of credit or over its spending limit — top it up, or connect a different model.',
  forbidden:
    'This key is not allowed to use that model or feature — check the key’s permissions with the provider.',
  serverTrouble: 'The model service is having trouble right now — try again in a moment.',
  notFoundSelfHosted:
    'The server did not recognise that model or address — check the model name, and that the address ends with /v1.',
  keyMissing: 'This connection needs its key again — open the connection and paste the key.',
  redirect: 'The address answered with a redirect — use the final address it leads to instead.',
  cloudflareToken:
    'Cloudflare did not accept this token — check that it is complete, that it belongs to this account ID, and that it has both permissions: Workers AI – Read and Workers AI – Edit.',
  cloudflareAccount:
    'Cloudflare does not know this account ID — copy it again from the same page as the token.',
  cloudflarePaidModel:
    'Cloudflare offers this model only on its paid Workers plan — choose another model, or upgrade in your Cloudflare dashboard.',
  cloudflareAllowance:
    'Today’s free Workers AI allowance on your Cloudflare account is used up — it renews at midnight UTC. Until then, use another model, or upgrade in your Cloudflare dashboard.',
  empty: 'The model returned nothing — try again, or switch to a different model.',
  thisServer: 'Could not reach this server — check your connection to it, then try again.',
  signIn: 'Sign in to this server, then try again.',
  serverNoModel:
    'This server has no model set up — whoever runs it needs to connect one in its settings, or you can connect a model of your own here.',
  serverOrigin:
    'This server was not set up for the address you opened it at — whoever runs it needs to add that address to its APP_ORIGIN setting.',
  serverModelDown:
    'This server could not reach its model — check that the model server is running, then try again.',
  serverModelSettings:
    'The model refused this server’s own settings — whoever runs the server needs to check its model address and key.',
} as const;

/**
 * Error codes of the app's own server when it passes a request on to its model (server/proxy.ts).
 * Its messages are written for learners; these add what to do next.
 */
const OWN_SERVER: Record<string, { code: ModelErrorCode; hint: string }> = {
  not_configured: { code: 'unavailable', hint: NETWORK_HINTS.serverNoModel },
  upstream_unreachable: { code: 'unavailable', hint: NETWORK_HINTS.serverModelDown },
  upstream_timeout: { code: 'network', hint: NETWORK_HINTS.timeout },
  upstream_rejected: { code: 'unavailable', hint: NETWORK_HINTS.serverModelSettings },
  upstream_redirect: { code: 'unavailable', hint: NETWORK_HINTS.serverModelSettings },
  bad_origin: { code: 'unavailable', hint: NETWORK_HINTS.serverOrigin },
};

export interface ParsedErrorBody {
  message: string;
  type?: string;
  code?: string;
  param?: string;
}

function asText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value == null) return '';
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function str(value: unknown): string | undefined {
  if (typeof value === 'string' && value) return value;
  if (typeof value === 'number') return String(value);
  return undefined;
}

/**
 * Cloudflare hands on a model server's error as text: `AiError: AiError: {"error":{"message",
 * "param"}} (request id)`. Take out what the model server said.
 */
function unwrapAiError(text: string): { message: string; param?: string } {
  const said = text.replace(/^(AiError:\s*)+/, '').replace(/\s*\([0-9a-f-]{36}\)\s*$/, '');
  if (said.startsWith('{')) {
    try {
      const inner = (JSON.parse(said) as { error?: { message?: unknown; param?: unknown } }).error;
      if (inner?.message)
        return { message: asText(inner.message).slice(0, 600), param: str(inner.param) };
    } catch {
      /* cut short or not JSON after all: keep the text */
    }
  }
  return { message: said.slice(0, 600) };
}

/** Pull a message / type / code / param out of whatever error shape a provider returned. */
export function parseErrorBody(text: string): ParsedErrorBody {
  const trimmed = (text ?? '').trim();
  if (!trimmed) return { message: '' };
  let json: unknown;
  try {
    json = JSON.parse(trimmed);
  } catch {
    // HTML error pages and plain text: keep it short.
    const plain = trimmed
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { message: plain.slice(0, 300) };
  }
  if (Array.isArray(json)) json = json[0];
  if (!json || typeof json !== 'object') return { message: asText(json).slice(0, 300) };
  const root = json as Record<string, unknown>;
  const err = root.error;
  if (err && typeof err === 'object') {
    const e = err as Record<string, unknown>;
    return {
      message: asText(e.message ?? e.detail ?? e).slice(0, 600),
      type: str(e.type) ?? str(e.status),
      code: str(e.code),
      param: str(e.param),
    };
  }
  if (typeof err === 'string') {
    return { message: err.slice(0, 600), code: str(root.code), type: str(root.type) };
  }
  if (Array.isArray(root.errors) && root.errors[0] && typeof root.errors[0] === 'object') {
    const first = root.errors[0] as Record<string, unknown>;
    return { code: str(first.code), ...unwrapAiError(asText(first.message)) };
  }
  const message = root.message ?? root.detail ?? root.msg;
  if (message !== undefined) {
    return {
      message: asText(message).slice(0, 600),
      type: str(root.type),
      code: str(root.code),
      param: str(root.param),
    };
  }
  return { message: asText(root).slice(0, 300) };
}

const RE = {
  auth: /(invalid|incorrect|missing|wrong|expired|revoked|no)\b.{0,24}\b(api[\s_-]?key|x-api-key|credentials?|bearer|token\b)|\b(api[\s_-]?key|x-api-key)\b.{0,40}\b(invalid|incorrect|not valid|expired|missing|required)|pass a valid api key|authentication (fail|error)|authentication_error|invalid_api_key|unauthori[sz]ed|unauthenticated/i,
  credit:
    /insufficient[\s_-]?(balance|credits?|quota|funds)|insufficient_quota|exceeded your current quota|out of credits?|credit balance|billing|payment required|spend(ing)? limit|enforced_spend_limit_reached/i,
  context:
    /context[\s_-]?(length|window|size)|maximum context|prompt is too long|input is too long|too many (input )?tokens|token limit|reduce the length|exceeds? the (model'?s )?(maximum|max)\b.{0,24}(tokens?|context|length)|context_length_exceeded|request too large|payload too large/i,
  model:
    /model\b.{0,60}\b(not found|does not exist|doesn't exist|not exist|no such|decommissioned|is not a valid model)|\b(unknown|invalid|no such) model\b|model_not_found|model not exist/i,
  vision:
    /\b(images?|image_url|vision|multimodal|multi-modal)\b.{0,80}\b(not supported|unsupported|does not support|doesn't support|do not support|cannot|can't|not enabled|invalid)|\b(not support|unsupported|does not support|doesn't support)\b.{0,80}\b(images?|image_url|vision|multimodal|image input)/i,
};

/** Map a non-2xx HTTP response to a ModelError. `bodyText` is the raw response body. */
export function httpError(status: number, bodyText: string, ctx: ErrorContext = {}): ModelError {
  const parsed = parseErrorBody(bodyText);
  const probe = `${parsed.message} ${parsed.type ?? ''} ${parsed.code ?? ''}`;
  const said = parsed.message ? `: ${parsed.message}` : '';
  const make = (code: ModelErrorCode, message: string, hint: string = HINTS[code]) =>
    new ModelError(code, message, hint, status);

  const own = parsed.code ? OWN_SERVER[parsed.code] : undefined;
  if (own)
    return make(
      own.code,
      `${parsed.message || 'This server could not use its model'} (HTTP ${status})`,
      own.hint,
    );
  if (ctx.sameOrigin && status === 401) {
    return make(
      'auth',
      'This server only passes requests on for people who are signed in (HTTP 401).',
      NETWORK_HINTS.signIn,
    );
  }

  if (ctx.preset === 'cloudflare') {
    if (/object identifier is invalid/i.test(probe))
      return make('auth', `Account not found (HTTP ${status}).`, NETWORK_HINTS.cloudflareAccount);
    if (/workers free plan/i.test(probe))
      return make(
        'quota',
        `Not on the free plan (HTTP ${status}).`,
        NETWORK_HINTS.cloudflarePaidModel,
      );
    if (/\bneurons\b|free allocation/i.test(probe))
      return make(
        'quota',
        `Daily allowance used up (HTTP ${status})${said}`,
        NETWORK_HINTS.cloudflareAllowance,
      );
    if (status === 401 || status === 403 || /authentication error/i.test(probe))
      return make(
        'auth',
        `Cloudflare rejected the token (HTTP ${status}).`,
        NETWORK_HINTS.cloudflareToken,
      );
    // gpt-oss and the other text-only models say this of a message that holds a picture.
    if (/type mismatch of '\/messages\/\d+\/content'/i.test(probe))
      return make('unsupported', `This model does not accept images (HTTP ${status})`);
  }

  // Auth first. Messages about keys can echo part of the key, so the provider text is not passed on.
  if (status === 401 || RE.auth.test(probe)) {
    return make('auth', `The provider rejected the key (HTTP ${status}).`);
  }
  if (status === 402 || RE.credit.test(probe)) {
    return make(
      'quota',
      `Out of credit or over the spending limit (HTTP ${status})${said}`,
      NETWORK_HINTS.credit,
    );
  }
  if (status === 429) {
    return make('quota', `Rate limit reached (HTTP 429)${said}`, NETWORK_HINTS.rateLimit);
  }
  if (status === 403) {
    return make('auth', `Not allowed (HTTP 403)${said}`, NETWORK_HINTS.forbidden);
  }
  if (status === 413 || RE.context.test(probe)) {
    return make(
      'context-length',
      `The request was too large for this model (HTTP ${status})${said}`,
    );
  }
  if (RE.vision.test(probe)) {
    return make('unsupported', `This model does not accept images (HTTP ${status})${said}`);
  }
  if (status === 404 || RE.model.test(probe)) {
    return make(
      'model-not-found',
      `Model or address not found (HTTP ${status})${said}`,
      ctx.selfHosted ? NETWORK_HINTS.notFoundSelfHosted : HINTS['model-not-found'],
    );
  }
  if (status === 408 || status === 504) {
    return make('network', `The request timed out (HTTP ${status})${said}`, NETWORK_HINTS.timeout);
  }
  if (
    status === 502 ||
    status === 503 ||
    status === 529 ||
    parsed.type === 'overloaded_error' ||
    (status >= 500 && /overloaded|over capacity|unavailable/i.test(probe))
  ) {
    // Reached only after the automatic retries (see retry.ts) have been used up.
    return make('unavailable', `The model service is down or overloaded (HTTP ${status})${said}`);
  }
  if (status >= 500) {
    return make(
      'unknown',
      `The model service failed (HTTP ${status})${said}`,
      NETWORK_HINTS.serverTrouble,
    );
  }
  return make('unknown', `The request was rejected (HTTP ${status})${said}`);
}

/** Anthropic sends errors inside a 200 stream as {"type":"error","error":{"type","message"}}. */
export function streamError(
  type: string | undefined,
  message: string | undefined,
  ctx: ErrorContext = {},
): ModelError {
  const status =
    type === 'authentication_error'
      ? 401
      : type === 'permission_error'
        ? 403
        : type === 'billing_error'
          ? 402
          : type === 'rate_limit_error'
            ? 429
            : type === 'not_found_error'
              ? 404
              : type === 'request_too_large'
                ? 413
                : type === 'timeout_error'
                  ? 504
                  : type === 'overloaded_error'
                    ? 529
                    : type === 'invalid_request_error'
                      ? 400
                      : 500;
  return httpError(status, JSON.stringify({ error: { type, message } }), ctx);
}

export function isAbort(err: unknown, signal?: AbortSignal | null): boolean {
  if (signal?.aborted) return true;
  return !!err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError';
}

function isTimeout(err: unknown): boolean {
  return !!err && typeof err === 'object' && (err as { name?: string }).name === 'TimeoutError';
}

export interface NetworkFailureFacts {
  /** navigator.onLine === false */
  offline?: boolean;
  /** State of the browser's local-network / loopback-network permission, when it could be read. */
  permission?: 'granted' | 'denied' | 'prompt';
}

/**
 * Map a thrown fetch failure. Browsers hide the reason for CORS, mixed-content and DNS failures
 * behind one opaque TypeError, so the hint is chosen from what we know about the endpoint.
 */
export function networkError(
  err: unknown,
  ctx: ErrorContext = {},
  signal?: AbortSignal | null,
  facts: NetworkFailureFacts = {},
): ModelError {
  if (err instanceof ModelError) return ensureHint(err);
  if (isTimeout(err) || isTimeout(signal?.reason)) {
    return new ModelError('network', 'The request timed out.', NETWORK_HINTS.timeout);
  }
  if (isAbort(err, signal))
    return new ModelError('aborted', 'The request was cancelled.', HINTS.aborted);
  if (facts.offline)
    return new ModelError('network', 'The device is offline.', NETWORK_HINTS.offline);

  if (ctx.sameOrigin) {
    return new ModelError('network', 'Could not reach this server.', NETWORK_HINTS.thisServer);
  }
  const local = ctx.reach === 'loopback' || ctx.reach === 'private';
  if (local && facts.permission === 'denied') {
    return new ModelError(
      'permission',
      'The browser’s local network permission is blocked for this site.',
      HINTS.permission,
    );
  }
  const insecure = !!ctx.url && /^http:/i.test(ctx.url);
  if (insecure && ctx.reach !== 'loopback' && ctx.pageProtocol === 'https:') {
    return new ModelError(
      'network',
      'An http:// address cannot be reached from this app.',
      NETWORK_HINTS.mixedContent,
    );
  }
  if (ctx.reach === 'loopback') {
    return new ModelError(
      'network',
      'Could not reach the model server on this computer.',
      NETWORK_HINTS.loopback,
    );
  }
  if (local || ctx.selfHosted) {
    return new ModelError('network', 'Could not reach the model server.', NETWORK_HINTS.selfHosted);
  }
  if (ctx.preset === 'openai') {
    // Verified 2026-12-27: api.openai.com answers 401 without CORS headers, so the browser reports
    // a bad key as a network failure.
    return new ModelError('network', 'Could not reach OpenAI.', NETWORK_HINTS.openai);
  }
  return new ModelError('network', 'Could not reach the model provider.', HINTS.network);
}

/**
 * Every ModelError that leaves this module carries a learner-ready hint. One that arrives without
 * (built elsewhere, or by older code) has the standard hint for its code filled in. It stays the
 * same object, so identity checks and the original stack still hold.
 */
export function ensureHint(err: ModelError): ModelError {
  if (err.hint) return err;
  (err as { hint?: string }).hint = HINTS[err.code] ?? HINTS.unknown;
  return err;
}

/** Anything → ModelError (always with a hint), without losing one that already is. */
export function toModelError(
  err: unknown,
  ctx: ErrorContext = {},
  signal?: AbortSignal | null,
): ModelError {
  if (err instanceof ModelError) return ensureHint(err);
  if (isAbort(err, signal))
    return new ModelError('aborted', 'The request was cancelled.', HINTS.aborted);
  if (err instanceof TypeError) return networkError(err, ctx, signal);
  const message = err instanceof Error ? err.message : String(err);
  return new ModelError('unknown', message || 'Unknown error', HINTS.unknown);
}

export function throwIfAborted(signal?: AbortSignal | null): void {
  if (signal?.aborted) throw new ModelError('aborted', 'The request was cancelled.', HINTS.aborted);
}
