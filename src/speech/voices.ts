/**
 * Picking a device voice for a language: which installed voices speak it, and which is best.
 *
 * Privacy comes first. A network voice sends the text it speaks to the browser's vendor, so:
 *   - if the device has ANY voice of its own for the language, network voices are not used at all;
 *   - if it has none, network voices are used only where the caller says the learner agreed.
 * A voice counts as local only when the browser says so (`localService === true`, or Android's
 * "-local" voice names); a voice that does not say is treated as a network voice.
 *
 * Among the voices that may be used, the order of preference is:
 *   1. voices worth listening to before robotic ones (eSpeak, Eloquence…), whatever their locale;
 *   2. the taught variety first, following `speechLocales` (es-MX before es-ES, pt-BR before pt-PT);
 *   3. quality: premium → enhanced/natural → standard → compact.
 */
import { LANGUAGES } from '@/contracts/languages';
import type { LangCode } from '@/contracts/languages';
import type { VoiceLike } from './env';

export type VoiceQuality = 'premium' | 'enhanced' | 'network' | 'standard' | 'compact' | 'poor';

export interface RankedVoice {
  voice: VoiceLike;
  /** Index into the language's `speechLocales` (lower = closer to the taught variety). */
  localeRank: number;
  quality: VoiceQuality;
  /** Runs on the device (works offline). */
  local: boolean;
}

/** ISO 639-2/3 codes some engines (notably Android TTS) report instead of two-letter ones. */
const PRIMARY_ALIASES: Record<string, string> = {
  zho: 'zh',
  chi: 'zh',
  cmn: 'zh',
  hin: 'hi',
  spa: 'es',
  ara: 'ar',
  arb: 'ar',
  arz: 'ar',
  fra: 'fr',
  fre: 'fr',
  ben: 'bn',
  por: 'pt',
};

interface Tag {
  primary: string;
  region?: string;
  rest: string[];
}

function parseTag(tag: string): Tag {
  const parts = tag.trim().replace(/_/g, '-').toLowerCase().split('-').filter(Boolean);
  const first = parts[0] ?? '';
  const primary = PRIMARY_ALIASES[first] ?? first;
  // A region is a 2-letter or 3-digit subtag after the language (and optional 4-letter script).
  const region = parts.slice(1).find((p) => /^([a-z]{2}|\d{3})$/.test(p));
  return { primary, region, rest: parts.slice(1) };
}

/**
 * Where a voice's locale sits in the language's `speechLocales` list, or -1 if it does not speak
 * the language. A bare entry such as "es" accepts any region; Cantonese is never Mandarin.
 */
export function localeRank(voiceLang: string, lang: LangCode): number {
  const voice = parseTag(voiceLang);
  if (!voice.primary) return -1;
  if (
    lang === 'zh' &&
    (voice.region === 'hk' || voice.region === 'mo' || voice.rest.includes('yue'))
  )
    return -1;
  const locales = LANGUAGES[lang].speechLocales;
  for (let i = 0; i < locales.length; i += 1) {
    const want = parseTag(locales[i]!);
    if (want.primary !== voice.primary) continue;
    if (!want.region || want.region === voice.region) return i;
  }
  return -1;
}

const POOR =
  /espeak|e-speak|speech-?dispatcher|speechd|eloquence|festival|flite|\bpico\b|mbrola|rhvoice/;
const PREMIUM = /premium/;
const ENHANCED = /enhanced|natural|neural|\bsiri\b/;
const COMPACT = /compact/;

export function classifyVoice(voice: VoiceLike): { quality: VoiceQuality; local: boolean } {
  const id = `${voice.name} ${voice.voiceURI}`.toLowerCase();
  // Android reports localService unreliably but names its voices "...-network" / "...-local".
  const local = /-network\b/.test(id)
    ? false
    : /-local\b/.test(id)
      ? true
      : voice.localService === true;
  let quality: VoiceQuality;
  if (POOR.test(id)) quality = 'poor';
  else if (PREMIUM.test(id)) quality = local ? 'premium' : 'network';
  else if (ENHANCED.test(id)) quality = local ? 'enhanced' : 'network';
  else if (!local) quality = 'network';
  else if (COMPACT.test(id)) quality = 'compact';
  else quality = 'standard';
  return { quality, local };
}

const QUALITY_ORDER: Record<VoiceQuality, number> = {
  premium: 5,
  enhanced: 4,
  network: 3,
  standard: 2,
  compact: 1,
  poor: 0,
};

/** Among network voices, the "natural" ones (Edge's online voices) beat plain ones. */
function networkBonus(voice: VoiceLike): number {
  return ENHANCED.test(`${voice.name} ${voice.voiceURI}`.toLowerCase()) ||
    PREMIUM.test(voice.name.toLowerCase())
    ? 1
    : 0;
}

/**
 * The device voices that may speak `lang`, best first, without duplicates.
 *
 * Local voices always win: when there is one, network voices are left out entirely. When there
 * is none, network voices are returned only if `network` is true (the learner agreed to send
 * text to the browser's vendor) and the device is online.
 */
export function rankVoices(
  voices: readonly VoiceLike[],
  lang: LangCode,
  options: { online?: boolean; network?: boolean } = {},
): RankedVoice[] {
  const seen = new Set<string>();
  let ranked: RankedVoice[] = [];
  for (const voice of voices) {
    const rank = localeRank(voice.lang, lang);
    if (rank < 0) continue;
    const key = voice.voiceURI || `${voice.name}|${voice.lang}`;
    if (seen.has(key)) continue;
    seen.add(key);
    ranked.push({ voice, localeRank: rank, ...classifyVoice(voice) });
  }
  const local = ranked.filter((v) => v.local);
  if (local.length > 0) ranked = local;
  // Network voices need the learner's agreement — and a connection (they hang without one).
  else if (options.network !== true || options.online === false) ranked = [];

  return ranked.sort((a, b) => {
    const poor = Number(a.quality === 'poor') - Number(b.quality === 'poor');
    if (poor !== 0) return poor;
    if (a.localeRank !== b.localeRank) return a.localeRank - b.localeRank;
    const quality = QUALITY_ORDER[b.quality] - QUALITY_ORDER[a.quality];
    if (quality !== 0) return quality;
    const bonus = networkBonus(b.voice) - networkBonus(a.voice);
    if (bonus !== 0) return bonus;
    const preferred = Number(b.voice.default) - Number(a.voice.default);
    if (preferred !== 0) return preferred;
    return a.voice.name < b.voice.name ? -1 : a.voice.name > b.voice.name ? 1 : 0;
  });
}

/** The language has voices on this device's list, but every one of them is a network voice. */
export function onlyNetworkVoices(voices: readonly VoiceLike[], lang: LangCode): boolean {
  const speaking = voices.filter((voice) => localeRank(voice.lang, lang) >= 0);
  return speaking.length > 0 && speaking.every((voice) => !classifyVoice(voice).local);
}

/** Voices good enough to learn from; robotic ones are kept only as a last resort. */
export function splitByQuality(ranked: RankedVoice[]): {
  good: RankedVoice[];
  poor: RankedVoice[];
} {
  return {
    good: ranked.filter((v) => v.quality !== 'poor'),
    poor: ranked.filter((v) => v.quality === 'poor'),
  };
}
