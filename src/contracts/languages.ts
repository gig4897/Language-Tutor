/**
 * The seven launch languages (the most-spoken languages after English, by total speakers)
 * and the fixed, opinionated defaults for each. There are deliberately no per-language
 * settings for the learner to tune: variety, script strategy and romanisation policy are
 * decided here from the research brief in docs/PLAN.md.
 */

export const LANG_CODES = ['zh', 'hi', 'es', 'ar', 'fr', 'bn', 'pt'] as const;
export type LangCode = (typeof LANG_CODES)[number];

export type ScriptKind = 'latin' | 'han' | 'devanagari' | 'arabic' | 'bengali';
export type RomanizationKind = 'none' | 'pinyin' | 'hindi' | 'arabic' | 'bengali';

/** CEFR levels. The engine's ability scale puts each level 1.0 apart (A1 achieved = 1.0 … C2 = 6.0). */
export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export type Cefr = (typeof CEFR_LEVELS)[number];

export interface LanguageInfo {
  code: LangCode;
  /** English name shown in the UI. */
  name: string;
  /** Name of the language in the language itself. */
  endonym: string;
  /** The default variety taught, in plain English. */
  variety: string;
  /** BCP-47 tag for the taught variety (used for speech, Intl.Segmenter, lang attributes). */
  bcp47: string;
  /** Locales to try, in order, when picking a speech-synthesis / recognition voice. */
  speechLocales: string[];
  script: ScriptKind;
  dir: 'ltr' | 'rtl';
  romanization: RomanizationKind;
  /**
   * Whether beginners get a script-and-sounds bootstrap (non-Latin scripts) or only a
   * sound–spelling guide (Latin scripts).
   */
  scriptBootstrap: boolean;
  /** US Foreign Service Institute category for English speakers (I easiest … IV hardest). */
  fsiCategory: 1 | 2 | 3 | 4;
  /**
   * FSI class hours to professional working proficiency (≈ CEFR C1). FSI learners are
   * full-time, selected and teacher-led, so this is shown only as a rough yardstick.
   */
  fsiClassHours: number;
  /** ISO 3166-1 alpha-2 countries whose imagery/culture is in scope for this language. */
  cultureCountries: string[];
  /** One-line notes on the variety decision, surfaced in the "About this course" sheet. */
  varietyNote: string;
}

export const LANGUAGES: Record<LangCode, LanguageInfo> = {
  zh: {
    code: 'zh',
    name: 'Mandarin Chinese',
    endonym: '中文',
    variety: 'Standard Mandarin (Putonghua), Simplified characters',
    bcp47: 'zh-CN',
    speechLocales: ['zh-CN', 'cmn-Hans-CN', 'zh'],
    script: 'han',
    dir: 'ltr',
    romanization: 'pinyin',
    scriptBootstrap: true,
    fsiCategory: 4,
    fsiClassHours: 2200,
    cultureCountries: ['CN', 'TW', 'SG', 'MY', 'HK', 'MO'],
    varietyNote:
      'Simplified characters and pinyin. Sounds and tones first, with high-frequency characters introduced for recognition from the start.',
  },
  hi: {
    code: 'hi',
    name: 'Hindi',
    endonym: 'हिन्दी',
    variety: 'Standard Hindi in Devanagari',
    bcp47: 'hi-IN',
    speechLocales: ['hi-IN', 'hi'],
    script: 'devanagari',
    dir: 'ltr',
    romanization: 'hindi',
    scriptBootstrap: true,
    fsiCategory: 3,
    fsiClassHours: 1100,
    cultureCountries: ['IN', 'FJ', 'NP'],
    varietyNote:
      'Standard Hindi written in Devanagari, with everyday Hindustani and Hinglish taught for understanding.',
  },
  es: {
    code: 'es',
    name: 'Spanish',
    endonym: 'Español',
    variety: 'Latin American Spanish (Mexican-neutral)',
    bcp47: 'es-MX',
    speechLocales: ['es-MX', 'es-US', 'es-419', 'es-ES', 'es'],
    script: 'latin',
    dir: 'ltr',
    romanization: 'none',
    scriptBootstrap: false,
    fsiCategory: 1,
    fsiClassHours: 750,
    cultureCountries: [
      'MX', 'CO', 'AR', 'PE', 'CL', 'ES', 'VE', 'EC', 'GT', 'CU', 'BO', 'DO', 'HN', 'PY', 'SV',
      'NI', 'CR', 'PA', 'UY', 'PR', 'GQ',
    ],
    varietyNote:
      'Latin American Spanish. Forms used mainly in Spain (vosotros) are taught for understanding only.',
  },
  ar: {
    code: 'ar',
    name: 'Arabic',
    endonym: 'العربية',
    variety: 'Modern Standard Arabic for reading, Egyptian Arabic for conversation',
    bcp47: 'ar-EG',
    speechLocales: ['ar-EG', 'ar-SA', 'ar-XA', 'ar'],
    script: 'arabic',
    dir: 'rtl',
    romanization: 'arabic',
    scriptBootstrap: true,
    fsiCategory: 4,
    fsiClassHours: 2200,
    cultureCountries: [
      'EG', 'SA', 'MA', 'DZ', 'TN', 'JO', 'LB', 'SY', 'IQ', 'AE', 'QA', 'KW', 'OM', 'BH', 'YE',
      'LY', 'SD', 'PS',
    ],
    varietyNote:
      'Taught the integrated way: Modern Standard Arabic for reading and formal listening, Egyptian Arabic for speaking. Every item is labelled with its variety.',
  },
  fr: {
    code: 'fr',
    name: 'French',
    endonym: 'Français',
    variety: 'Metropolitan French',
    bcp47: 'fr-FR',
    speechLocales: ['fr-FR', 'fr-CA', 'fr-BE', 'fr-CH', 'fr'],
    script: 'latin',
    dir: 'ltr',
    romanization: 'none',
    scriptBootstrap: false,
    fsiCategory: 1,
    fsiClassHours: 750,
    cultureCountries: [
      'FR', 'CA', 'BE', 'CH', 'SN', 'CI', 'CD', 'CM', 'MA', 'DZ', 'TN', 'MG', 'HT', 'LU', 'MC',
      'ML', 'BF', 'BJ', 'TG', 'NE', 'GA', 'CG',
    ],
    varietyNote:
      'Metropolitan French, with Québec and African French featured in cultural content.',
  },
  bn: {
    code: 'bn',
    name: 'Bengali',
    endonym: 'বাংলা',
    variety: 'Standard Colloquial Bengali',
    bcp47: 'bn-BD',
    speechLocales: ['bn-BD', 'bn-IN', 'bn'],
    script: 'bengali',
    dir: 'ltr',
    romanization: 'bengali',
    scriptBootstrap: true,
    fsiCategory: 3,
    fsiClassHours: 1100,
    cultureCountries: ['BD', 'IN'],
    varietyNote:
      'Standard Colloquial Bengali. Words that differ between Bangladesh and West Bengal are flagged.',
  },
  pt: {
    code: 'pt',
    name: 'Portuguese',
    endonym: 'Português',
    variety: 'Brazilian Portuguese',
    bcp47: 'pt-BR',
    speechLocales: ['pt-BR', 'pt-PT', 'pt'],
    script: 'latin',
    dir: 'ltr',
    romanization: 'none',
    scriptBootstrap: false,
    fsiCategory: 1,
    fsiClassHours: 600,
    cultureCountries: ['BR', 'PT', 'AO', 'MZ', 'CV', 'GW', 'ST', 'TL'],
    varietyNote: 'Brazilian Portuguese, with European Portuguese differences pointed out.',
  },
};

export function isLangCode(value: unknown): value is LangCode {
  return typeof value === 'string' && (LANG_CODES as readonly string[]).includes(value);
}
