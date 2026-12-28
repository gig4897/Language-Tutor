/**
 * The few fixed target-language strings the tutor needs without a model: character names for
 * generated texts (counted as known, never as vocabulary) and activity instructions.
 * Names are common given names in a country where the language is spoken.
 */
import type { LangCode, Text } from '@/contracts';

export const CHARACTER_NAMES: Record<LangCode, string[]> = {
  zh: ['小明', '丽丽', '王老师', '李华'],
  hi: ['राहुल', 'प्रिया', 'अमित', 'नेहा'],
  es: ['Ana', 'Luis', 'Sofía', 'Diego'],
  ar: ['أحمد', 'ليلى', 'عمر', 'سارة'],
  fr: ['Léa', 'Hugo', 'Emma', 'Paul'],
  bn: ['রাহুল', 'মিতা', 'অমিত', 'রিনা'],
  pt: ['Ana', 'João', 'Beatriz', 'Pedro'],
};

/** What the character says when its line had to be dropped and nothing else is left: "One moment, please." */
export const STALL: Record<LangCode, string> = {
  zh: '请等一下。',
  hi: 'एक मिनट।',
  es: 'Un momento, por favor.',
  ar: 'لحظة من فضلك.',
  fr: 'Un instant, s’il vous plaît.',
  bn: 'এক মিনিট।',
  pt: 'Um momento, por favor.',
};

type Key = 'shadow' | 'retell' | 'repeatTask' | 'speedread' | 'reading';

const INSTRUCTIONS: Record<Key, { en: string } & Record<LangCode, string>> = {
  shadow: {
    en: 'Listen, then say each sentence along with the speaker.',
    zh: '听一听，然后跟着说。',
    hi: 'सुनिए और साथ-साथ बोलिए।',
    es: 'Escucha y repite cada frase.',
    ar: 'اِسْتَمِعْ ثُمَّ كَرِّرْ كُلَّ جُمْلَة.',
    fr: 'Écoute et répète chaque phrase.',
    bn: 'শুনুন এবং সঙ্গে সঙ্গে বলুন।',
    pt: 'Escute e repita cada frase.',
  },
  retell: {
    en: 'Retell it in your own words. Each round is a little shorter.',
    zh: '用自己的话再说一遍。',
    hi: 'अपने शब्दों में फिर से बताइए।',
    es: 'Cuéntalo otra vez con tus palabras.',
    ar: 'أَعِدْ سَرْدَهُ بِكَلِماتِك.',
    fr: 'Raconte-le encore avec tes mots.',
    bn: 'নিজের ভাষায় আবার বলুন।',
    pt: 'Conte de novo com suas palavras.',
  },
  repeatTask: {
    en: 'Do the same task again, a little faster this time.',
    zh: '再做一次，这次快一点。',
    hi: 'वही काम फिर से कीजिए, इस बार थोड़ा तेज़।',
    es: 'Hazlo otra vez, un poco más rápido.',
    ar: 'اِفْعَلْها مَرَّةً أُخْرى، أَسْرَعَ قَليلًا.',
    fr: 'Refais-le, un peu plus vite.',
    bn: 'আবার করুন, এবার একটু তাড়াতাড়ি।',
    pt: 'Faça de novo, um pouco mais rápido.',
  },
  speedread: {
    en: 'Read this as quickly as you comfortably can.',
    zh: '快速读一读',
    hi: 'जल्दी पढ़िए',
    es: 'Lectura rápida',
    ar: 'قِراءَة سَريعَة',
    fr: 'Lecture rapide',
    bn: 'দ্রুত পড়ুন',
    pt: 'Leitura rápida',
  },
  reading: {
    en: 'Sentences to read',
    zh: '读一读',
    hi: 'पढ़िए',
    es: 'Para leer',
    ar: 'لِلقِراءَة',
    fr: 'À lire',
    bn: 'পড়ুন',
    pt: 'Para ler',
  },
};

/** A fixed instruction as a Text: `text` in the target language, `en` in English. */
export function instruction(key: Key, lang: LangCode, rom?: string): Text {
  const entry = INSTRUCTIONS[key];
  const text: Text = { text: entry[lang], en: entry.en };
  if (rom) text.rom = rom;
  return text;
}
