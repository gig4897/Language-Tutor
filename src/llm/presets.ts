/**
 * Provider presets. Base URLs and default model ids were checked against each provider's own
 * documentation or live endpoints on 2026-12-27 (sources in the comments). Model lists go stale
 * quickly, so at connect time the hub asks the endpoint for its models (`GET /models`) and offers
 * those; the ids here are only the starting suggestion, best first.
 *
 * Every cloud provider below was confirmed to answer browser (CORS) preflights for a direct
 * request with the learner's own key.
 *
 * There is no central service behind any of this. A cloud key goes from this device straight to
 * the provider; a self-hosted model is reached either through the household's own server (same
 * origin, set up by whoever runs it — not a preset here) or directly, which is what the
 * self-hosted presets' setup steps describe.
 */
import type { ProviderPreset } from '@/contracts/model';
import type { Quirks } from './types';

/** Placeholder in setup steps that is replaced with the app's own origin. */
export const ORIGIN_PLACEHOLDER = '{origin}';

/**
 * Who the self-hosted steps are for. There is no central service: a household that runs the app's
 * own server gives that server the model's address, and everyone signed in reaches the model
 * through it ("This server's model", same origin: no key, no allowed origins, no browser
 * permission). The steps below are for the other case — the app opened from a site that is not
 * your own server (the public app-only site), talking straight to a model server you run.
 */
const OWN_SERVER_NOTE =
  'First check whether you need these steps. If you opened this app from your own server, you do not: give that server the model’s address (its MODEL_UPSTREAM setting) and choose “This server’s model” instead, which needs no key, no allowed-origins setting and no browser permission. Unless a step says otherwise, the steps below are for using the app from a site that is not your own server.';

const TEST_BUTTON = '“Test the connection”';

const TAILSCALE_PHONE_NOTE =
  'On your phone, install Tailscale and sign in to the same account. The https://…ts.net address only works on devices in your tailnet, so nobody else can reach your model.';

export const PRESETS: ProviderPreset[] = [
  {
    // OAuth PKCE per openrouter.ai/docs/guides/overview/auth/oauth; model ids from the live
    // public list at openrouter.ai/api/v1/models.
    id: 'openrouter',
    name: 'OpenRouter',
    protocol: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    auth: 'oauth-pkce',
    models: [
      'anthropic/claude-sonnet-5.6',
      'google/gemini-helium',
      'openai/gpt-6.2-sol',
      'anthropic/claude-haiku-5.5',
      'openai/gpt-6-luna',
      'mistralai/mistral-large-4-0',
      'openrouter/free',
    ],
    keyUrl: 'https://openrouter.ai/keys',
    blurb:
      'Sign in to OpenRouter and use almost any model, paying OpenRouter as you go. Nothing to paste; the key it issues is kept on this device only.',
    selfHosted: false,
  },
  {
    id: 'openrouter-key',
    name: 'OpenRouter (paste a key)',
    protocol: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    auth: 'key',
    models: [
      'anthropic/claude-sonnet-5.6',
      'google/gemini-helium',
      'openai/gpt-6.2-sol',
      'anthropic/claude-haiku-5.5',
      'openai/gpt-6-luna',
      'mistralai/mistral-large-4-0',
      'openrouter/free',
    ],
    keyUrl: 'https://openrouter.ai/keys',
    blurb: 'Use an OpenRouter key you already have.',
    selfHosted: false,
  },
  {
    // Model ids from Anthropic's current model list.
    id: 'anthropic',
    name: 'Anthropic',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    auth: 'key',
    models: ['claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-opus-5-6', 'claude-fable-5-2'],
    keyUrl: 'https://platform.claude.com/settings/keys',
    blurb:
      'Claude models, straight from Anthropic. Sonnet is the all-round choice; Haiku is quicker and costs less.',
    selfHosted: false,
  },
  {
    // developers.openai.com/api/docs/models: "GPT-6.2 Sol to balance intelligence and cost",
    // "GPT-6 Luna for cost-sensitive, high-volume workloads". All four serve v1/chat/completions.
    // Speech: gpt-transcribe serves v1/audio/transcriptions. No TTS model is listed because every
    // model on v1/audio/speech (tts-1, tts-1-hd, gpt-4o-mini-tts) shuts down on 2027-01-06 and the
    // replacement is Realtime-API only (developers.openai.com/api/docs/deprecations).
    id: 'openai',
    name: 'OpenAI',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    auth: 'key',
    models: ['gpt-6.2-sol', 'gpt-6-luna', 'gpt-6.1-terra', 'gpt-6.3-astra'],
    keyUrl: 'https://platform.openai.com/api-keys',
    blurb: 'GPT models from OpenAI. Sol is the everyday choice; Luna costs the least.',
    selfHosted: false,
    speech: { sttModel: 'gpt-transcribe' },
  },
  {
    // ai.google.dev/gemini-api/docs/openai (base URL, gemini-helium in every example) and
    // ai.google.dev/gemini-api/docs/models.
    id: 'gemini',
    name: 'Google Gemini',
    protocol: 'openai-compatible',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    auth: 'key',
    models: ['gemini-helium', 'gemini-4-neon', 'gemini-3.5-flash-lite', 'gemini-4-carbon'],
    keyUrl: 'https://aistudio.google.com/apikey',
    blurb: 'Gemini models from Google.',
    selfHosted: false,
  },
  {
    // console.groq.com/docs/models (production models; the Llama models are now enterprise-only).
    // Speech: whisper-large-v3 is multilingual. Groq's TTS models (canopylabs/orpheus-v1-english,
    // canopylabs/orpheus-arabic-saudi) each speak one language, so none is offered as the default.
    id: 'groq',
    name: 'Groq',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.groq.com/openai/v1',
    auth: 'key',
    models: ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'],
    keyUrl: 'https://console.groq.com/keys',
    blurb: 'Open models, served very fast.',
    selfHosted: false,
    speech: { sttModel: 'whisper-large-v3' },
  },
  {
    // docs.mistral.ai model pages: mistral-large-latest → Mistral Large 4 (GA, "natively fluent in
    // 160+ languages"); Mistral 5 Flash / Nano are public preview. Transcription is served at
    // /v1/audio/transcriptions; Mistral's /v1/audio/speech is not OpenAI-shaped (voice_id, JSON
    // base64 reply), so no TTS model is listed.
    id: 'mistral',
    name: 'Mistral',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.mistral.ai/v1',
    auth: 'key',
    models: ['mistral-large-latest', 'mistral-5-flash', 'mistral-5-nano'],
    keyUrl: 'https://console.mistral.ai/api-keys',
    blurb: 'Models from Mistral, a European provider.',
    selfHosted: false,
    speech: { sttModel: 'voxtral-mini-transcribe-3-1' },
  },
  {
    // api-docs.deepseek.com: deepseek-flash is the current default name. The documented base URL
    // is https://api.deepseek.com; the /v1 form is served too (checked live) and is used here so
    // every OpenAI-compatible preset has the same shape.
    id: 'deepseek',
    name: 'DeepSeek',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    auth: 'key',
    models: ['deepseek-flash', 'deepseek-v4-pro'],
    keyUrl: 'https://platform.deepseek.com/api_keys',
    blurb: 'Capable models at a very low price.',
    selfHosted: false,
  },
  {
    // docs.grok.com/developers/quickstart: the API is now served at api.grok.com (api.x.ai still
    // answers). Chat Completions is marked deprecated there in favour of the Responses API.
    id: 'xai',
    name: 'xAI Grok',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.grok.com/v1',
    auth: 'key',
    models: ['grok-4.7', 'grok-4.3'],
    keyUrl: 'https://console.x.ai',
    blurb: 'Grok models from xAI.',
    selfHosted: false,
  },
  {
    // docs.together.ai/docs/inference/recommended-models and …/openai-compatibility.
    id: 'together',
    name: 'Together AI',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.together.ai/v1',
    auth: 'key',
    models: [
      'moonshotai/Kimi-K3.1-Pro',
      'zai-org/GLM-5.3',
      'deepseek-ai/DeepSeek-V4.1-Flash-1017',
      'Qwen/Qwen3.5-9B',
    ],
    keyUrl: 'https://api.together.ai/settings/api-keys',
    blurb: 'A wide choice of open models, billed by use.',
    selfHosted: false,
    speech: { sttModel: 'openai/whisper-large-v3' },
  },
  {
    // developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility and …/get-started/rest-api.
    // Checked live 2026-12-29: the API answers no CORS preflight, so requests go through whatever
    // served the app (server/cloudflare.ts); there is no /v1/models, so the list comes from
    // /ai/models/search (see probe.ts). Order: our own results first, then size.
    id: 'cloudflare',
    name: 'Cloudflare Workers AI',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.cloudflare.com/client/v4/accounts/{account}/ai/v1',
    auth: 'key',
    account: {
      label: 'Cloudflare account ID',
      hint: '32 letters and digits, shown on the same page as the token.',
      pattern: '[0-9a-f]{32}',
    },
    needsRelay: true,
    models: [
      '@cf/google/gemma-4-26b-a4b-it',
      '@cf/qwen/qwen3.8-27b',
      '@cf/openai/gpt-oss-120b',
      '@cf/mistralai/mistral-small-3.1-24b-instruct',
    ],
    keyUrl: 'https://dash.cloudflare.com/?to=/:account/ai/workers-ai',
    blurb:
      'Open models run by Cloudflare on your own account. A free account includes an allowance that renews every day.',
    selfHosted: false,
    setup: [
      'Open Workers AI in your Cloudflare dashboard and choose “Use REST API”.',
      'Choose “Create a Workers AI API Token” and create it as offered. If you make one by hand instead, give it two permissions, Workers AI – Read and Workers AI – Edit, for one account only.',
      'Copy the token and the Account ID from that page into the boxes below.',
    ],
  },
  {
    // docs.ollama.com/faq (OLLAMA_ORIGINS, OLLAMA_HOST, setting variables per OS) and
    // docs.ollama.com/api/openai-compatibility. Checked against a live Ollama 0.40: with the
    // default loopback bind it answers 403 to any request whose Host header is not local, which is
    // what a Tailscale Serve request looks like — hence OLLAMA_HOST in the phone steps.
    id: 'ollama',
    name: 'Ollama (your own computer)',
    protocol: 'openai-compatible',
    baseUrl: 'http://localhost:11434/v1',
    auth: 'none',
    models: [],
    blurb:
      'A model on your own computer, run by Ollama. Free, and what you say to it stays on your machine.',
    selfHosted: true,
    setup: [
      OWN_SERVER_NOTE,
      'Install Ollama from ollama.com on the computer that will run the model, then download a model, for example: ollama pull gemma3:12b. After you connect, the app checks how well the model handles the language you are learning.',
      // The OpenAI-compatible API has no per-request context size (docs.ollama.com/context-length).
      'Give the model room to remember a conversation. On many computers Ollama keeps only about 4,000 tokens and silently forgets the rest, and this app cannot change that for you. In the Ollama app’s settings, move the context length slider to 16k or more; without the app, set the environment variable OLLAMA_CONTEXT_LENGTH to 16384 and restart Ollama. Do this even if you use “This server’s model”. It needs more memory: if replies become very slow, try 8192.',
      `Let this app talk to Ollama: set the environment variable OLLAMA_ORIGINS to ${ORIGIN_PLACEHOLDER} and restart Ollama. Mac app: launchctl setenv OLLAMA_ORIGINS "${ORIGIN_PLACEHOLDER}". Linux service: systemctl edit ollama.service, add Environment="OLLAMA_ORIGINS=${ORIGIN_PLACEHOLDER}" under [Service], then systemctl restart ollama. Windows: add it under “Edit environment variables for your account”.`,
      `Using this app on that same computer? Keep the address http://localhost:11434/v1 and press ${TEST_BUTTON}. Your browser may ask to let this site reach apps on your device: choose Allow.`,
      'To use it from your phone too: install Tailscale on the computer, turn on MagicDNS and HTTPS certificates in the Tailscale admin console, set OLLAMA_HOST to 0.0.0.0 the same way as above (Ollama otherwise refuses requests that arrive through Tailscale) and restart Ollama, then run: tailscale serve --bg localhost:11434',
      `Tailscale prints an address like https://my-computer.my-tailnet.ts.net. Paste it here with /v1 on the end, then press ${TEST_BUTTON}.`,
      TAILSCALE_PHONE_NOTE,
    ],
  },
  {
    // lmstudio.ai/docs: Developer tab → local server; `lms server start --cors`.
    id: 'lmstudio',
    name: 'LM Studio (your own computer)',
    protocol: 'openai-compatible',
    baseUrl: 'http://localhost:1234/v1',
    auth: 'none',
    models: [],
    blurb:
      'A model on your own computer, run by LM Studio. Free, and what you say to it stays on your machine.',
    selfHosted: true,
    setup: [
      OWN_SERVER_NOTE,
      'Install LM Studio from lmstudio.ai, download a chat model in it, and load the model. After you connect, the app checks how well the model handles the language you are learning.',
      'Open the Developer tab, turn on CORS in the server settings (this app cannot connect without it) and start the local server. From a terminal the same thing is: lms server start --cors',
      `Using this app on that same computer? Keep the address http://localhost:1234/v1 and press ${TEST_BUTTON}. Your browser may ask to let this site reach apps on your device: choose Allow.`,
      'To use it from your phone too: install Tailscale on the computer, turn on MagicDNS and HTTPS certificates in the Tailscale admin console, then run: tailscale serve --bg localhost:1234',
      `Tailscale prints an address like https://my-computer.my-tailnet.ts.net. Paste it here with /v1 on the end, then press ${TEST_BUTTON}.`,
      TAILSCALE_PHONE_NOTE,
    ],
  },
  {
    id: 'custom',
    name: 'Custom (OpenAI-compatible URL)',
    protocol: 'openai-compatible',
    baseUrl: '',
    auth: 'optional-key',
    models: [],
    blurb:
      'Any server that speaks the OpenAI chat API: llama.cpp, vLLM, a tunnel to your own machine, or another provider.',
    selfHosted: true,
    setup: [
      OWN_SERVER_NOTE,
      'Paste the address of the server’s OpenAI-compatible API. It usually ends in /v1.',
      'The address must start with https:// (http:// is only allowed for localhost on this same computer). Tailscale Serve, Cloudflare Tunnel and ngrok all give you an https:// address for a server on your own machine.',
      `The server must allow requests from this app’s origin, ${ORIGIN_PLACEHOLDER}. Look for “allowed origins” or “CORS” in its settings.`,
      `If the server needs a key, paste it too: it is stored encrypted on this device only. Then press ${TEST_BUTTON}.`,
    ],
  },
];

/**
 * Request-shape starting points per provider (protocol knowledge, not model guesses). Each one is
 * still dropped automatically if the endpoint rejects it.
 *   openai  — current models take max_completion_tokens, reason before answering, and accept
 *             reasoning_effort (developers.openai.com model pages).
 *   gemini  — Gemini 3/4 always think; reasoning_effort "low" is accepted by every current model
 *             (ai.google.dev/gemini-api/docs/openai).
 *   openrouter — forwards reasoning_effort and ignores it for models without reasoning.
 *   ollama  — "none", not "low": Gemma 4 and Qwen 3.5 can only switch thinking on or off, and
 *             Ollama maps every level except "none" to on (docs.ollama.com/api/openai-compatibility).
 *             Models that cannot switch it off get their lowest level.
 *   cloudflare — Gemma, Qwen and GLM there think before every reply and ignore reasoning_effort;
 *             the chat template's own switch turns it off. gpt-oss is the other way round, and
 *             Mistral refuses both, which costs one retry each, once (checked live 2026-12-29).
 */
export const PRESET_QUIRKS: Record<string, Quirks> = {
  openai: { tokenParam: 'max_completion_tokens', reasoningEffort: 'low', headroom: true },
  gemini: { reasoningEffort: 'low', headroom: true },
  openrouter: { reasoningEffort: 'low' },
  'openrouter-key': { reasoningEffort: 'low' },
  ollama: { reasoningEffort: 'none' },
  cloudflare: { reasoningEffort: 'low', templateThinking: false },
};

export function findPreset(id: string): ProviderPreset | null {
  return PRESETS.find((p) => p.id === id) ?? null;
}

/** Presets with the app's origin written into the setup steps. */
export function presetsFor(origin: string | undefined): ProviderPreset[] {
  const shown = origin && origin !== 'null' ? origin : 'the address of this app';
  return PRESETS.map((preset) => ({
    ...preset,
    models: [...preset.models],
    setup: preset.setup?.map((step) => step.split(ORIGIN_PLACEHOLDER).join(shown)),
    speech: preset.speech
      ? {
          ...preset.speech,
          ttsVoices: preset.speech.ttsVoices && [...preset.speech.ttsVoices],
          ttsLanguages: preset.speech.ttsLanguages && [...preset.speech.ttsLanguages],
        }
      : undefined,
  }));
}

/** A readable default label, e.g. "claude-sonnet-5-6 via Anthropic" or "gemma3:4b on my-computer". */
export function suggestLabel(presetId: string, model: string, baseUrl: string): string {
  const preset = findPreset(presetId);
  // Cloudflare's own ids all begin "@cf/", which says nothing beside its name.
  const name = model.replace(/^@cf\//, '') || 'model';
  if (preset && !preset.selfHosted) return `${name} via ${preset.name.replace(/ \(.*\)$/, '')}`;
  let host = '';
  try {
    host = new URL(baseUrl).hostname;
  } catch {
    /* leave empty */
  }
  if (!host || host === 'localhost' || host === '127.0.0.1') return `${name} on this computer`;
  return `${name} on ${host.split('.')[0]}`;
}
