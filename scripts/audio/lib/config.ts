/**
 * Fixed choices for the pre-recorded audio: where things live, the character budget, and — per
 * language — the model, the request settings and the voices. Voice ids were taken from the
 * ElevenLabs voice library listing on 2026-12-28 (never from memory); the model and settings were
 * chosen from the pilot (see README.md, "What the pilot showed").
 */
import { join, resolve } from 'node:path';
import type { LangCode } from '../../../src/contracts/languages';

export const ROOT = resolve(import.meta.dirname, '../../..');
export const CONTENT_DIR = join(ROOT, 'content');
export const CACHE_DIR = join(ROOT, '.cache/audio');
export const OUT_DIR = join(ROOT, 'public/audio');
export const LEDGER_FILE = join(CACHE_DIR, 'ledger.json');

/**
 * Hard cap on characters sent to the speech API, pilot, tests and retries included. 40,000 for
 * the first recording; raised to 46,000 (approved by the owner) to record the intermediate
 * phrases added to the content afterwards.
 */
export const CHARACTER_CAP = 46_000;
/** A clip is recorded at most this many times (a first take and two retakes). */
export const MAX_TAKES = 3;
/**
 * Categories that get no NEW recordings. The periodic checkpoint is being retired from the
 * product, so no further `imitation` sentence is recorded; the clips that exist stay published.
 */
export const NO_NEW_RECORDING = ['imitation'] as const;
/** The pilot may spend at most this much of the cap. */
export const PILOT_CAP = 1_500;
/** Requests in flight at once (the Starter plan allows 3; the response headers confirm it). */
export const CONCURRENCY = 3;

export const PROVIDER = 'ElevenLabs';
export const API_BASE = 'https://api.elevenlabs.io/v1';
export const OUTPUT_FORMAT = 'mp3_22050_32';
/** The dummy value the sandbox proxy replaces with the real key. Never a real credential. */
export const PROXY_KEY_PLACEHOLDER = 'proxy-injected';

export interface VoiceConfig {
  id: string;
  name: string;
  gender: 'female' | 'male';
  /** Accent as the library labels it. */
  accent: string;
  /** ar only: which strings this voice records. */
  variety?: 'msa' | 'egy';
}

export interface VoiceSettings {
  stability: number;
  similarity_boost: number;
  style: number;
  use_speaker_boost?: boolean;
  speed?: number;
}

export interface LanguageAudioConfig {
  model: string;
  /** Sent as `language_code` when the model accepts one. */
  languageCode: string | null;
  settings: VoiceSettings;
  /** Credits the model charges per character (from the `character-cost` response header). */
  creditsPerCharacter: number;
  voices: VoiceConfig[];
}

/**
 * The carrier for a second take of an isolated word. A lone word gives the model nothing to go
 * on — in the pilot, Mandarin single syllables came out with the wrong or an unclear tone often
 * enough that the hardest tone pairs failed in every voice. Giving the request a spoken context
 * ("Repeat after me: … . Once more.") as `previous_text` / `next_text` fixed most of them: the
 * context is not spoken, not billed, and nothing has to be cut out of the audio. A first take is
 * always bare; the carrier is used only when a bare take failed verification. The service can
 * occasionally speak a scrap of the context, which is one more reason every take is verified.
 */
export const CARRIER: Record<LangCode, { previous: string; next: string }> = {
  zh: { previous: '请跟我读：', next: '。再读一遍。' },
  hi: { previous: 'मेरे बाद दोहराइए: ', next: '। एक बार फिर।' },
  es: { previous: 'Repite después de mí: ', next: '. Otra vez.' },
  ar: { previous: 'كَرِّرْ بَعْدِي: ', next: '. مَرَّةً أُخْرَى.' },
  fr: { previous: 'Répétez après moi : ', next: '. Encore une fois.' },
  bn: { previous: 'আমার পরে বলুন: ', next: '। আরেকবার।' },
  pt: { previous: 'Repita comigo: ', next: '. Mais uma vez.' },
};

/** One token with no spaces or punctuation: the kind of text the carrier is for. */
export function isIsolatedWord(send: string): boolean {
  return send.length > 0 && !/[\s\p{P}]/u.test(send);
}

const SETTINGS: VoiceSettings = { stability: 0.75, similarity_boost: 0.75, style: 0, use_speaker_boost: true };

export const AUDIO_CONFIG: Record<LangCode, LanguageAudioConfig> = {
  zh: {
    model: 'eleven_v4',
    languageCode: 'zh',
    settings: SETTINGS,
    creditsPerCharacter: 0.4,
    voices: [
      { id: '8RCmdqih4CKjJ7Bd3ZxT', name: 'Ladaisy - Clear Mandarin Explainer', gender: 'female', accent: 'zh-standard' },
      { id: 'MI36FIkp9wRP7cpWKPTl', name: 'Evan Zhao - Warm, Calm and Trustworthy', gender: 'male', accent: 'zh-standard' },
      { id: 'V3z1DARAbkkTVEx5lmEl', name: 'Jill | Warm, Natural & Trustworthy', gender: 'female', accent: 'zh-standard' },
    ],
  },
  hi: {
    model: 'eleven_v4',
    languageCode: 'hi',
    settings: SETTINGS,
    creditsPerCharacter: 0.4,
    voices: [
      { id: 'ZI6I4a3UGgs1DXxqWjBV', name: 'Riya Rao - E-Learning Narration', gender: 'female', accent: 'hi-standard' },
      { id: 'j7yQHuKNC1hdt1LBPAks', name: 'Prashant - Warm, Clear Hindi Explainer', gender: 'male', accent: 'hi-standard' },
      { id: 'WeK8ylKjTV2trMlayizC', name: 'Srikant - Hindi Educator', gender: 'male', accent: 'hi-standard' },
    ],
  },
  es: {
    model: 'eleven_v4',
    languageCode: 'es',
    settings: SETTINGS,
    creditsPerCharacter: 0.4,
    voices: [
      { id: 'hHjbwzYZW17oh0p05AKv', name: 'Gabriela - Warm, Rich and Balanced', gender: 'female', accent: 'mexican' },
      { id: 'HS7W0ly7cmPolP5WMyz9', name: 'Carlos Garza | Mexican Narrator', gender: 'male', accent: 'es-latin-american' },
      { id: 'kl7d390GatBPfqhRTyAl', name: 'Liza – Natural Mexican Creator', gender: 'female', accent: 'es-mexican' },
    ],
  },
  ar: {
    model: 'eleven_v4',
    languageCode: 'ar',
    settings: SETTINGS,
    creditsPerCharacter: 0.4,
    voices: [
      { id: 'xvhpbk8otnNHtT3fjCpr', name: 'Omar – Premium Arabic Voice', gender: 'male', accent: 'ar-modern-standard', variety: 'msa' },
      { id: 's7VusoUfleDWGRQNqsF6', name: 'Areen Voice', gender: 'female', accent: 'ar-modern-standard', variety: 'msa' },
      { id: 'JAFpvTRfGNCbJ2St9kyT', name: 'saber', gender: 'male', accent: 'ar-modern-standard', variety: 'msa' },
      { id: 'Y65Dz2XsznJl6gZHkXPi', name: 'Sattar - Warm Egyptian explainer', gender: 'male', accent: 'ar-egyptian', variety: 'egy' },
      { id: 'NwMzeQCEU9Ecy3zXYTkV', name: 'Asmaa - Natural & Engaging Egyptian', gender: 'female', accent: 'ar-egyptian', variety: 'egy' },
    ],
  },
  fr: {
    model: 'eleven_v4',
    languageCode: 'fr',
    settings: SETTINGS,
    creditsPerCharacter: 0.4,
    voices: [
      { id: 'QbsdzCokdlo98elkq4Pc', name: 'Koraly - E-learning Instructor', gender: 'female', accent: 'parisian' },
      { id: 'AfbuxQ9DVtS4azaxN1W7', name: 'Léo - French Pro Voice Artist', gender: 'male', accent: 'fr-parisian' },
      { id: '5OnMHwgTFgvPVwE8jP6B', name: 'Anaïs - News, podcasting and e-learning', gender: 'female', accent: 'fr-standard' },
    ],
  },
  bn: {
    model: 'eleven_v4',
    languageCode: 'bn',
    settings: SETTINGS,
    creditsPerCharacter: 0.4,
    voices: [
      { id: 'bAflOx3qWJ0dSskWpOUH', name: 'Israt - Female Bangla Storyteller', gender: 'female', accent: 'bn-standard' },
      { id: 'DILxRymqpFvk807E7A8C', name: 'Mehedi - Calm Bangla Narrator', gender: 'male', accent: 'bn-standard' },
      { id: 'GuSivqtqi1qfWxEuGhqa', name: 'Dipankar – Natural, Calm Conversations', gender: 'male', accent: 'bn-standard' },
    ],
  },
  pt: {
    model: 'eleven_v4',
    languageCode: 'pt',
    settings: SETTINGS,
    creditsPerCharacter: 0.4,
    voices: [
      { id: 'CS07DI8x8kLXeSktyWLG', name: 'Guilherme (Brazilian Narrator)', gender: 'male', accent: 'pt-brazilian' },
      { id: 'm151rjrbWXbBqyq56tly', name: 'Carla - Institutional', gender: 'female', accent: 'pt-brazilian' },
      { id: 'GK4ZNLi5L8ZOBBT2Kaww', name: 'Leo - Brazilian Portuguese (Neutral)', gender: 'male', accent: 'pt-brazilian' },
    ],
  },
};
