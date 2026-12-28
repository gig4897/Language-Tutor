/**
 * Small hand-made lexicons for the language-tools tests: a few dozen entries per language,
 * chosen to exercise ambiguity (como / comer, vino / venir), clitics, attached particles,
 * suffixes and segmentation. Not real frequency data.
 */
import { makeLexEntry, type MemoryContent } from '@/content';
import type { DictEntry, LexEntry } from '@/contracts/content';

const es: LexEntry[] = [
  makeLexEntry('es', 'de', 'prep', 1, ['of', 'from']),
  makeLexEntry('es', 'el', 'det', 2, 'the', { forms: ['la', 'los', 'las', 'lo'] }),
  makeLexEntry('es', 'que', 'conj', 3, 'that'),
  makeLexEntry('es', 'a', 'prep', 5, 'to'),
  makeLexEntry('es', 'ser', 'verb', 8, 'to be', {
    forms: ['soy', 'eres', 'es', 'somos', 'son', 'era', 'fue', 'fui'],
  }),
  makeLexEntry('es', 'no', 'adv', 9, ['no', 'not']),
  makeLexEntry('es', 'se', 'pron', 10, 'oneself'),
  makeLexEntry('es', 'yo', 'pron', 12, 'I', { forms: ['me'] }),
  makeLexEntry('es', 'él', 'pron', 15, 'he', { forms: ['le', 'les'] }),
  makeLexEntry('es', 'como', 'conj', 20, ['like', 'as']),
  makeLexEntry('es', 'por', 'prep', 22, ['for', 'by']),
  makeLexEntry('es', 'ir', 'verb', 30, 'to go', {
    forms: ['voy', 'vas', 'va', 'vamos', 'van', 'fue', 'fui', 've'],
  }),
  makeLexEntry('es', 'decir', 'verb', 35, ['to say', 'to tell'], {
    forms: ['digo', 'dice', 'di', 'dijo', 'diciendo'],
  }),
  makeLexEntry('es', 'dar', 'verb', 40, 'to give', {
    forms: ['doy', 'das', 'da', 'dan', 'dio', 'dando'],
  }),
  makeLexEntry('es', 'venir', 'verb', 60, 'to come', {
    forms: ['vengo', 'vienes', 'viene', 'vino', 'vine'],
  }),
  makeLexEntry('es', 'año', 'noun', 90, 'year', { forms: ['años'] }),
  makeLexEntry('es', 'casa', 'noun', 100, ['house', 'home'], {
    forms: ['casas'],
    gender: 'f',
    emoji: '🏠',
  }),
  makeLexEntry('es', 'favor', 'noun', 250, 'favor', { forms: ['favores'] }),
  makeLexEntry('es', 'comer', 'verb', 300, 'to eat', {
    forms: ['como', 'comes', 'come', 'comemos', 'comen', 'comí', 'comió', 'comiendo'],
  }),
  makeLexEntry('es', 'mañana', 'noun', 320, ['tomorrow', 'morning']),
  makeLexEntry('es', 'tomar', 'verb', 350, ['to take', 'to drink'], {
    forms: ['tomo', 'tomas', 'toma', 'toman'],
  }),
  makeLexEntry('es', 'poder', 'verb', 45, ['can', 'to be able to'], {
    forms: ['puedo', 'puede', 'pueden'],
  }),
  makeLexEntry('es', 'poder', 'noun', 700, 'power', { forms: ['poderes'] }),
  makeLexEntry('es', 'para', 'prep', 25, ['for', 'in order to']),
  makeLexEntry('es', 'vino', 'noun', 900, 'wine', { forms: ['vinos'] }),
  makeLexEntry('es', 'cine', 'noun', 1100, 'cinema'),
  makeLexEntry('es', 'canción', 'noun', 1200, 'song', { forms: ['canciones'] }),
  makeLexEntry('es', 'casar', 'verb', 1500, 'to marry', {
    forms: ['caso', 'casas', 'casa', 'casan'],
  }),
  makeLexEntry('es', 'callar', 'verb', 2000, 'to be quiet', {
    forms: ['callo', 'callas', 'calla'],
  }),
];

const fr: LexEntry[] = [
  makeLexEntry('fr', 'de', 'prep', 1, 'of'),
  makeLexEntry('fr', 'le', 'det', 2, 'the', { forms: ['la', 'les'] }),
  makeLexEntry('fr', 'être', 'verb', 3, 'to be', {
    forms: ['suis', 'es', 'est', 'sommes', 'êtes', 'sont', 'été'],
  }),
  makeLexEntry('fr', 'je', 'pron', 4, 'I'),
  makeLexEntry('fr', 'à', 'prep', 5, ['to', 'at']),
  makeLexEntry('fr', 'il', 'pron', 6, 'he'),
  makeLexEntry('fr', 'avoir', 'verb', 7, 'to have', {
    forms: ['ai', 'as', 'a', 'avons', 'avez', 'ont', 'eu'],
  }),
  makeLexEntry('fr', 'ne', 'adv', 8, 'not'),
  makeLexEntry('fr', 'pas', 'adv', 9, 'not'),
  makeLexEntry('fr', 'que', 'conj', 10, 'that'),
  makeLexEntry('fr', 'ce', 'pron', 11, ['this', 'it']),
  makeLexEntry('fr', 'un', 'det', 12, ['a', 'one'], { forms: ['une'] }),
  makeLexEntry('fr', 'moi', 'pron', 30, 'me'),
  makeLexEntry('fr', 'dire', 'verb', 40, 'to say', { forms: ['dis', 'dit', 'disons'] }),
  makeLexEntry('fr', 'pouvoir', 'verb', 45, 'to be able to', {
    forms: ['peux', 'peut', 'pouvons'],
  }),
  makeLexEntry('fr', 'voir', 'verb', 50, 'to see', { forms: ['vois', 'voit', 'vu'] }),
  makeLexEntry('fr', 'homme', 'noun', 120, 'man', { forms: ['hommes'] }),
  makeLexEntry('fr', "aujourd'hui", 'adv', 200, 'today'),
  makeLexEntry('fr', 'peut-être', 'adv', 220, ['maybe', 'perhaps']),
  makeLexEntry('fr', "c'est-à-dire", 'conj', 900, 'that is to say'),
  makeLexEntry('fr', 'après-midi', 'noun', 450, 'afternoon'),
  makeLexEntry('fr', 'ami', 'noun', 300, 'friend', { forms: ['amis', 'amie', 'amies'] }),
  makeLexEntry('fr', 'porter', 'verb', 400, ['to carry', 'to wear'], {
    forms: ['porte', 'portes', 'portent'],
  }),
  makeLexEntry('fr', 'porte', 'noun', 500, 'door', { forms: ['portes'] }),
  makeLexEntry('fr', 'cœur', 'noun', 600, 'heart'),
  makeLexEntry('fr', 'français', 'adj', 700, 'French'),
];

const pt: LexEntry[] = [
  makeLexEntry('pt', 'de', 'prep', 1, 'of'),
  makeLexEntry('pt', 'o', 'det', 2, 'the', { forms: ['a', 'os', 'as'] }),
  makeLexEntry('pt', 'que', 'conj', 3, 'that'),
  makeLexEntry('pt', 'em', 'prep', 4, 'in'),
  makeLexEntry('pt', 'ser', 'verb', 5, 'to be', { forms: ['sou', 'é', 'são', 'foi'] }),
  makeLexEntry('pt', 'não', 'adv', 6, ['no', 'not']),
  makeLexEntry('pt', 'um', 'det', 7, ['a', 'one'], { forms: ['uma', 'uns', 'umas'] }),
  makeLexEntry('pt', 'por', 'prep', 8, ['for', 'by']),
  makeLexEntry('pt', 'eu', 'pron', 9, 'I', { forms: ['me'] }),
  makeLexEntry('pt', 'se', 'pron', 10, 'oneself'),
  makeLexEntry('pt', 'ele', 'pron', 11, 'he', {
    forms: ['ela', 'eles', 'elas', 'lo', 'la', 'los', 'las'],
  }),
  makeLexEntry('pt', 'dizer', 'verb', 30, 'to say', { forms: ['digo', 'diz', 'disse'] }),
  makeLexEntry('pt', 'dar', 'verb', 35, 'to give', { forms: ['dou', 'dá', 'dão', 'deu'] }),
  makeLexEntry('pt', 'fazer', 'verb', 40, ['to do', 'to make'], {
    forms: ['faço', 'faz', 'fez', 'fazendo'],
  }),
  makeLexEntry('pt', 'casa', 'noun', 100, 'house', { forms: ['casas'] }),
  makeLexEntry('pt', 'difícil', 'adj', 400, 'difficult', { forms: ['difíceis'] }),
  makeLexEntry('pt', 'amar', 'verb', 500, 'to love', { forms: ['amo', 'ama', 'amam'] }),
  makeLexEntry('pt', 'guarda-chuva', 'noun', 3000, 'umbrella'),
];

const ar: LexEntry[] = [
  makeLexEntry('ar', 'وَ', 'conj', 1, 'and', { rom: 'wa' }),
  makeLexEntry('ar', 'فِي', 'prep', 3, 'in', { rom: 'fī' }),
  makeLexEntry('ar', 'إِلَى', 'prep', 8, 'to', { rom: 'ilā' }),
  makeLexEntry('ar', 'كَبِير', 'adj', 150, 'big', { rom: 'kabīr' }),
  makeLexEntry('ar', 'ذَهَبَ', 'verb', 180, 'to go', {
    rom: 'dhahaba',
    forms: ['ذهبت', 'يذهب', 'ذهبوا'],
  }),
  makeLexEntry('ar', 'بَيْت', 'noun', 200, 'house', { rom: 'bayt', forms: ['بيوت'] }),
  makeLexEntry('ar', 'كِتَاب', 'noun', 300, 'book', { rom: 'kitāb', forms: ['كتب'] }),
  makeLexEntry('ar', 'كَتَبَ', 'verb', 350, 'to write', { rom: 'kataba', forms: ['يكتب', 'كتبت'] }),
  makeLexEntry('ar', 'مَدْرَسَة', 'noun', 400, 'school', { rom: 'madrasa', forms: ['مدارس'] }),
  makeLexEntry('ar', 'وَلَد', 'noun', 500, 'boy', { rom: 'walad', forms: ['أولاد'] }),
  makeLexEntry('ar', 'شَمْس', 'noun', 600, 'sun', { rom: 'shams' }),
  makeLexEntry('ar', 'سَيَّارَة', 'noun', 700, 'car', { rom: 'sayyāra' }),
  makeLexEntry('ar', 'مُعَلِّم', 'noun', 800, 'teacher', { rom: 'muʿallim' }),
  makeLexEntry('ar', 'سَاق', 'noun', 1160, 'leg', { rom: 'sāq', forms: ['سيقان', 'سوق', 'السوق'] }),
  makeLexEntry('ar', 'سُوق', 'noun', 1506, 'market', { rom: 'sūq', forms: ['أسواق'] }),
];

const hi: LexEntry[] = [
  makeLexEntry('hi', 'का', 'prep', 1, 'of', { rom: 'kā', forms: ['की', 'के'] }),
  makeLexEntry('hi', 'होना', 'verb', 2, 'to be', {
    rom: 'honā',
    forms: ['है', 'हूँ', 'हैं', 'था', 'थी'],
  }),
  makeLexEntry('hi', 'मैं', 'pron', 5, 'I', { rom: 'ma͠i', forms: ['मुझ', 'मुझे'] }),
  makeLexEntry('hi', 'वह', 'pron', 8, ['he', 'she', 'that'], {
    rom: 'vah',
    forms: ['उस', 'उसे', 'वे', 'उन'],
  }),
  makeLexEntry('hi', 'करना', 'verb', 10, 'to do', { rom: 'karnā', forms: ['किया', 'की'] }),
  makeLexEntry('hi', 'जाना', 'verb', 12, 'to go', { rom: 'jānā', forms: ['गया', 'गई', 'गए'] }),
  makeLexEntry('hi', 'क्या', 'pron', 15, 'what', { rom: 'kyā' }),
  makeLexEntry('hi', 'आना', 'verb', 25, 'to come', { rom: 'ānā' }),
  makeLexEntry('hi', 'नाम', 'noun', 120, 'name', { rom: 'nām' }),
  makeLexEntry('hi', 'अच्छा', 'adj', 130, 'good', { rom: 'acchā' }),
  makeLexEntry('hi', 'लड़का', 'noun', 240, 'boy', { rom: 'laṛkā' }),
  makeLexEntry('hi', 'लड़की', 'noun', 250, 'girl', { rom: 'laṛkī' }),
  makeLexEntry('hi', 'किताब', 'noun', 300, 'book', { rom: 'kitāb' }),
  makeLexEntry('hi', 'ज़रूरत', 'noun', 350, 'need', { rom: 'zarūrat' }),
  makeLexEntry('hi', 'हिंदी', 'name', 400, 'Hindi', { rom: 'hindī' }),
  makeLexEntry('hi', 'सीखना', 'verb', 600, 'to learn', { rom: 'sīkhnā', forms: ['सीखा'] }),
];

const bn: LexEntry[] = [
  makeLexEntry('bn', 'আমি', 'pron', 3, 'I', { rom: 'ami', forms: ['আমার', 'আমাকে'] }),
  makeLexEntry('bn', 'তুমি', 'pron', 6, 'you', { rom: 'tumi', forms: ['তোমার', 'তোমাকে'] }),
  makeLexEntry('bn', 'করা', 'verb', 10, 'to do', { rom: 'kôra' }),
  makeLexEntry('bn', 'কী', 'pron', 15, 'what', { rom: 'ki' }),
  makeLexEntry('bn', 'খাওয়া', 'verb', 100, 'to eat', { rom: 'khaoa' }),
  makeLexEntry('bn', 'নাম', 'noun', 150, 'name', { rom: 'nam' }),
  makeLexEntry('bn', 'বাংলা', 'noun', 200, 'Bengali', { rom: 'bangla' }),
  makeLexEntry('bn', 'ছেলে', 'noun', 300, 'boy', { rom: 'chhele' }),
  makeLexEntry('bn', 'বই', 'noun', 350, 'book', { rom: 'boi' }),
  makeLexEntry('bn', 'পড়া', 'verb', 400, 'to read', { rom: 'pôṛa', forms: ['পড়ে', 'পড়ি'] }),
  makeLexEntry('bn', 'বাড়ি', 'noun', 450, 'house', { rom: 'baṛi' }),
  makeLexEntry('bn', 'শেখা', 'verb', 700, 'to learn', { rom: 'shekha', forms: ['শিখছি', 'শিখি'] }),
];

const zh: LexEntry[] = [
  makeLexEntry('zh', '的', 'part', 1, "'s", { rom: 'de' }),
  makeLexEntry('zh', '我', 'pron', 2, 'I', { rom: 'wǒ' }),
  makeLexEntry('zh', '你', 'pron', 3, 'you', { rom: 'nǐ' }),
  makeLexEntry('zh', '了', 'part', 4, '(completed action)', { rom: 'le' }),
  makeLexEntry('zh', '不', 'adv', 5, 'not', { rom: 'bù' }),
  makeLexEntry('zh', '是', 'verb', 6, 'to be', { rom: 'shì' }),
  makeLexEntry('zh', '在', 'prep', 10, 'at', { rom: 'zài' }),
  makeLexEntry('zh', '好', 'adj', 20, 'good', { rom: 'hǎo' }),
  makeLexEntry('zh', '小', 'adj', 60, 'small', { rom: 'xiǎo' }),
  makeLexEntry('zh', '呢', 'part', 80, '(question particle)', { rom: 'ne' }),
  makeLexEntry('zh', '喜欢', 'verb', 150, 'to like', { rom: 'xǐ huan' }),
  makeLexEntry('zh', '吃', 'verb', 200, 'to eat', { rom: 'chī' }),
  makeLexEntry('zh', '你好', 'intj', 300, 'hello', { rom: 'nǐ hǎo' }),
  makeLexEntry('zh', '买', 'verb', 350, 'to buy', { rom: 'mǎi' }),
  makeLexEntry('zh', '哪里', 'pron', 400, 'where', { rom: 'nǎ lǐ' }),
  makeLexEntry('zh', '研究', 'verb', 500, 'to research', { rom: 'yán jiū' }),
  makeLexEntry('zh', '意思', 'noun', 600, 'meaning', { rom: 'yì si' }),
  makeLexEntry('zh', '行', 'verb', 700, ['to be OK', 'to walk'], { rom: 'xíng' }),
  makeLexEntry('zh', '电', 'noun', 750, 'electricity', { rom: 'diàn' }),
  makeLexEntry('zh', '生命', 'noun', 800, 'life', { rom: 'shēng mìng' }),
  makeLexEntry('zh', '站', 'verb', 900, 'to stand', { rom: 'zhàn' }),
  makeLexEntry('zh', '坏', 'adj', 1000, 'bad', { rom: 'huài' }),
  makeLexEntry('zh', '银行', 'noun', 1200, 'bank', { rom: 'yín háng' }),
  makeLexEntry('zh', '苹果', 'noun', 1500, 'apple', { rom: 'píng guǒ', emoji: '🍎' }),
  makeLexEntry('zh', '命', 'noun', 1600, 'life; fate', { rom: 'mìng' }),
  makeLexEntry('zh', '火车', 'noun', 1800, 'train', { rom: 'huǒ chē' }),
  makeLexEntry('zh', '脑', 'noun', 2200, 'brain', { rom: 'nǎo' }),
  makeLexEntry('zh', '行', 'noun', 2500, ['row', 'profession'], { rom: 'háng' }),
  makeLexEntry('zh', '不好意思', 'phrase', 2600, 'sorry; embarrassed', { rom: 'bù hǎo yì si' }),
  makeLexEntry('zh', '研究生', 'noun', 3000, 'graduate student', { rom: 'yán jiū shēng' }),
];

const dictOf = (...entries: DictEntry[]): DictEntry[] => entries;

/** A fresh copy of the fixture content (tests may not share index state by accident). */
export function fixtureContent(): MemoryContent {
  return {
    es: {
      lexicon: es.slice(),
      dict: dictOf(
        {
          headword: 'cantaré',
          pos: 'verb',
          glosses: ['first-person singular future of cantar'],
          formOf: 'cantar',
        },
        {
          headword: 'comiste',
          pos: 'verb',
          glosses: ['second-person singular preterite of comer'],
          formOf: 'comer',
        },
        { headword: 'cantar', pos: 'verb', glosses: ['to sing'], rank: 800 },
      ),
    },
    fr: { lexicon: fr.slice() },
    pt: { lexicon: pt.slice() },
    ar: {
      lexicon: ar.slice(),
      dict: dictOf({
        headword: 'يذهبون',
        pos: 'verb',
        glosses: ['third-person masculine plural of ذَهَبَ'],
        formOf: 'ذَهَبَ',
        rom: 'yadhhabūna',
      }),
    },
    hi: { lexicon: hi.slice() },
    bn: { lexicon: bn.slice() },
    zh: {
      lexicon: zh.slice(),
      dict: dictOf(
        { headword: '电脑', pos: 'noun', glosses: ['computer'], rom: 'diàn nǎo' },
        { headword: '火车站', pos: 'noun', glosses: ['train station'], rom: 'huǒ chē zhàn' },
      ),
    },
  };
}

export const id = (lang: string, lemma: string, pos: string): string =>
  `lex:${lang}:${lemma}|${pos}`;
