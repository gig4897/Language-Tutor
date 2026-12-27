import { beforeAll, describe, expect, it } from 'vitest';
import { createMemoryContentRepo } from '@/content';
import type { ContentRepo } from '@/contracts/content';
import type { LangCode } from '@/contracts/languages';
import type { RawToken } from '@/contracts/services';
import { fixtureContent, id } from './test-fixtures';
import { createLanguageTools, type ExtendedLanguageTools } from './tools';

let tools: ExtendedLanguageTools;
beforeAll(() => {
  tools = createLanguageTools(createMemoryContentRepo(fixtureContent()));
});

/** Word tokens only, as "surface→first lemma" (or "surface→∅"). */
async function lemmas(lang: LangCode, text: string, t = tools): Promise<string[]> {
  const tokens = await t.tokenize(lang, text);
  return tokens
    .filter((tok) => tok.isWord)
    .map(
      (tok) =>
        `${tok.surface}→${tok.itemIds[0]?.replace(/^lex:\w+:/, '').replace(/\|\w+$/, '') ?? '∅'}`,
    );
}
async function token(lang: LangCode, text: string, surface: string, t = tools): Promise<RawToken> {
  const found = (await t.tokenize(lang, text)).find((tok) => tok.surface === surface);
  if (!found) throw new Error(`no token "${surface}" in "${text}"`);
  return found;
}

const SAMPLES: Record<LangCode, string> = {
  es: '¿Dámelo, por favor! Vámonos al cine del pueblo. Son las 3:30 😀',
  fr: "L'homme qu'il a vu aujourd'hui n'est pas là. Dis-moi, a-t-il 3,5 kg ?",
  pt: 'Disse-me que fazê-lo no guarda-chuva é difícil.',
  ar: 'وَالْبَيْتُ كبير، ذهبت للمدرسة بالسيارة. كتابه ٣ كتب ABC',
  hi: 'मैं हिन्दी सीखता हूँ। उसका नाम क्या है? ३ किताबें iPhone',
  bn: 'আমি বাংলা শিখছি। তোমার নাম কী? ছেলেটা বইগুলো পড়ে।',
  zh: '我喜欢吃苹果，你呢？王小明是ABC公司的3个员工之一。不好意思😀',
};

describe('tokenize: every language', () => {
  for (const [lang, text] of Object.entries(SAMPLES) as Array<[LangCode, string]>) {
    it(`${lang}: surfaces join back to the input`, async () => {
      const tokens = await tools.tokenize(lang, text);
      expect(tokens.map((t) => t.surface).join('')).toBe(text);
      expect(tokens.every((t) => Array.isArray(t.itemIds))).toBe(true);
      expect(
        tokens.filter((t) => !t.isWord).every((t) => t.itemIds.length === 0 && t.rom === undefined),
      ).toBe(true);
    });
  }

  it('never throws on odd input', async () => {
    for (const lang of Object.keys(SAMPLES) as LangCode[]) {
      expect(await tools.tokenize(lang, '')).toEqual([]);
      expect((await tools.tokenize(lang, '   \n\t ')).every((t) => !t.isWord)).toBe(true);
      expect((await tools.tokenize(lang, '😀👨‍👩‍👧 … —— 12,5% #@!')).every((t) => !t.isWord)).toBe(
        true,
      );
      const mixed = await tools.tokenize(lang, 'abc 你好 नमस्ते مرحبا হ্যালো \u0301\u200D\uFFFD 𠮷');
      expect(mixed.map((t) => t.surface).join('')).toBe(
        'abc 你好 नमस्ते مرحبا হ্যালো \u0301\u200D\uFFFD 𠮷',
      );
      expect(await tools.tokenize(lang, undefined as unknown as string)).toEqual([]);
      expect(
        (await tools.tokenize(lang, 42 as unknown as string)).map((t) => t.surface).join(''),
      ).toBe('42');
    }
  });

  it('treats numbers and punctuation as non-words', async () => {
    const tokens = await tools.tokenize('es', 'Son las 3:30, ¿no?');
    expect(tokens.filter((t) => !t.isWord && t.surface.trim()).map((t) => t.surface)).toEqual([
      '3',
      ':',
      '30',
      ',',
      '¿',
      '?',
    ]);
    expect((await token('hi', '३ किताबें', '३')).isWord).toBe(false);
    expect((await token('ar', '٣ كتب', '٣')).isWord).toBe(false);
  });
});

describe('tokenize: Spanish', () => {
  it('lemmatises through forms, ignoring case', async () => {
    expect(await lemmas('es', 'Comió canciones en Casa')).toEqual([
      'Comió→comer',
      'canciones→canción',
      'en→∅',
      'Casa→casa',
    ]);
  });

  it('orders ambiguous candidates best first', async () => {
    expect((await token('es', 'como', 'como')).itemIds).toEqual([
      id('es', 'como', 'conj'),
      id('es', 'comer', 'verb'),
    ]);
    // A frequent verb's form outranks a rare noun of the same spelling…
    expect((await token('es', 'vino', 'vino')).itemIds).toEqual([
      id('es', 'venir', 'verb'),
      id('es', 'vino', 'noun'),
    ]);
    expect((await token('es', 'fue', 'fue')).itemIds).toEqual([
      id('es', 'ser', 'verb'),
      id('es', 'ir', 'verb'),
    ]);
  });

  it('uses the word before to choose between noun and verb', async () => {
    expect((await token('es', 'el vino es bueno', 'vino')).itemIds[0]).toBe(
      id('es', 'vino', 'noun'),
    );
    expect((await token('es', 'él vino ayer', 'vino')).itemIds[0]).toBe(id('es', 'venir', 'verb'));
    expect((await token('es', 'se casa mañana', 'casa')).itemIds[0]).toBe(
      id('es', 'casar', 'verb'),
    );
    expect((await token('es', 'en casa', 'casa')).itemIds[0]).toBe(id('es', 'casa', 'noun'));
    // After a determiner even an infinitive is a noun; after a preposition it stays a verb.
    expect((await token('es', 'el poder', 'poder')).itemIds[0]).toBe(id('es', 'poder', 'noun'));
    expect((await token('es', 'para poder', 'poder')).itemIds[0]).toBe(id('es', 'poder', 'verb'));
    expect((await token('es', 'poder', 'poder')).itemIds[0]).toBe(id('es', 'poder', 'verb'));
    // …but punctuation ends the context.
    expect((await token('es', 'él, vino', 'vino')).itemIds[0]).toBe(id('es', 'venir', 'verb'));
    expect((await token('es', 'el. Casa', 'Casa')).itemIds[0]).toBe(id('es', 'casa', 'noun'));
  });

  it('resolves contractions to their parts', async () => {
    expect((await token('es', 'del', 'del')).itemIds).toEqual([
      id('es', 'de', 'prep'),
      id('es', 'el', 'det'),
    ]);
    expect((await token('es', 'al cine', 'al')).itemIds).toEqual([
      id('es', 'a', 'prep'),
      id('es', 'el', 'det'),
    ]);
  });

  it('strips enclitic pronouns from verbs', async () => {
    expect(await lemmas('es', 'Dámelo comerlo diciéndole cállate Vámonos dime')).toEqual([
      'Dámelo→dar',
      'comerlo→comer',
      'diciéndole→decir',
      'cállate→callar',
      'Vámonos→ir',
      'dime→decir',
    ]);
  });

  it('does not mistake a noun for verb + pronoun', async () => {
    expect(await lemmas('es', 'tomate')).toEqual(['tomate→∅']); // tómate would be tomar + te
    expect(await lemmas('es', 'chocolate')).toEqual(['chocolate→∅']);
  });

  it('restores accents the writer left out, but respects written ones', async () => {
    expect(await lemmas('es', 'cancion manana')).toEqual(['cancion→canción', 'manana→mañana']);
    expect(await lemmas('es', 'cómo')).toEqual(['cómo→∅']);
  });

  it('falls back to the wider dictionary for forms the lexicon does not list', async () => {
    expect(await lemmas('es', 'comiste')).toEqual(['comiste→comer']);
    expect(await lemmas('es', 'cantaré')).toEqual(['cantaré→∅']); // cantar is not in the core lexicon
  });
});

describe('tokenize: French', () => {
  it('splits elided words and resolves them', async () => {
    expect(await lemmas('fr', "L'homme qu'il n'est pas")).toEqual([
      "L'→le",
      'homme→homme',
      "qu'→que",
      'il→il',
      "n'→ne",
      'est→être',
      'pas→pas',
    ]);
    expect(await lemmas('fr', 'J’ai')).toEqual(['J’→je', 'ai→avoir']);
  });

  it('keeps words with an apostrophe or hyphen that the lexicon lists whole', async () => {
    expect(await lemmas('fr', "aujourd'hui peut-être")).toEqual([
      "aujourd'hui→aujourd'hui",
      'peut-être→peut-être',
    ]);
    expect(await lemmas('fr', "qu'aujourd’hui")).toEqual(["qu'→que", "aujourd’hui→aujourd'hui"]);
    expect(await lemmas('fr', "C'est-à-dire, l'après-midi")).toEqual([
      "C'est-à-dire→c'est-à-dire",
      "l'→le",
      'après-midi→après-midi',
    ]);
    expect(await lemmas('fr', "c'est à dire")).toEqual(["c'→ce", 'est→être', 'à→à', 'dire→dire']);
  });

  it('leaves inversion hyphens alone and drops the liaison t', async () => {
    expect(await lemmas('fr', 'Dis-moi, a-t-il')).toEqual([
      'Dis→dire',
      'moi→moi',
      'a→avoir',
      'il→il',
    ]);
    expect((await token('fr', 'a-t-il', 't')).isWord).toBe(false);
  });

  it('does not strip a written accent to force a match', async () => {
    expect(await lemmas('fr', 'là')).toEqual(['là→∅']);
    expect(await lemmas('fr', 'etre')).toEqual(['etre→être']);
  });

  it('does not split apostrophes it does not understand', async () => {
    expect(await lemmas('fr', "O'Neil rock'n'roll")).toEqual(["O'Neil→∅", "rock'n'roll→∅"]);
  });

  it('uses the word before to choose between noun and verb', async () => {
    expect((await token('fr', 'une porte', 'porte')).itemIds[0]).toBe(id('fr', 'porte', 'noun'));
    expect((await token('fr', 'je porte', 'porte')).itemIds[0]).toBe(id('fr', 'porter', 'verb'));
  });
});

describe('tokenize: Portuguese', () => {
  it('handles hyphenated clitics and verb forms cut short before -lo', async () => {
    expect(await lemmas('pt', 'Disse-me que fazê-lo é difícil')).toEqual([
      'Disse→dizer',
      'me→eu',
      'que→que',
      'fazê→fazer',
      'lo→ele',
      'é→ser',
      'difícil→difícil',
    ]);
    expect(await lemmas('pt', 'Amá-la')).toEqual(['Amá→amar', 'la→ele']);
    expect(await lemmas('pt', 'fazê')).toEqual(['fazê→∅']);
  });

  it('keeps hyphenated compounds the lexicon lists', async () => {
    expect(await lemmas('pt', 'o guarda-chuva')).toEqual(['o→o', 'guarda-chuva→guarda-chuva']);
  });

  it('resolves contractions to their parts', async () => {
    expect((await token('pt', 'no', 'no')).itemIds).toEqual([
      id('pt', 'em', 'prep'),
      id('pt', 'o', 'det'),
    ]);
    expect((await token('pt', 'dele', 'dele')).itemIds).toEqual([
      id('pt', 'de', 'prep'),
      id('pt', 'ele', 'pron'),
    ]);
    expect((await token('pt', 'pelas', 'pelas')).itemIds).toEqual([
      id('pt', 'por', 'prep'),
      id('pt', 'o', 'det'),
    ]);
    expect((await token('pt', 'numa', 'numa')).itemIds).toEqual([
      id('pt', 'em', 'prep'),
      id('pt', 'um', 'det'),
    ]);
  });
});

describe('tokenize: Arabic', () => {
  it('ignores vowel marks and strips attached particles', async () => {
    expect(await lemmas('ar', 'وَالْبَيْتُ كبير للمدرسة بالسيارة')).toEqual([
      'وَالْبَيْتُ→بَيْت',
      'كبير→كَبِير',
      'للمدرسة→مَدْرَسَة',
      'بالسيارة→سَيَّارَة',
    ]);
    expect(await lemmas('ar', 'كتابه ومدرستهم الكبيرة')).toEqual([
      'كتابه→كِتَاب',
      'ومدرستهم→مَدْرَسَة',
      'الكبيرة→كَبِير',
    ]);
  });

  it('prefers the word itself to a particle split, and lists homographs best first', async () => {
    expect((await token('ar', 'ولد', 'ولد')).itemIds).toEqual([id('ar', 'وَلَد', 'noun')]);
    expect((await token('ar', 'كتب', 'كتب')).itemIds).toEqual([
      id('ar', 'كَتَبَ', 'verb'),
      id('ar', 'كِتَاب', 'noun'),
    ]);
  });

  it('lets written vowels pick the homograph', async () => {
    expect((await token('ar', 'كُتُب', 'كُتُب')).itemIds[0]).toBe(id('ar', 'كِتَاب', 'noun')); // kutub: books, a form of kitāb
    expect((await token('ar', 'كَتَبَ', 'كَتَبَ')).itemIds[0]).toBe(id('ar', 'كَتَبَ', 'verb'));
    expect((await token('ar', 'كتب', 'كتب')).itemIds[0]).toBe(id('ar', 'كَتَبَ', 'verb')); // unvowelled: by frequency
    expect((await token('ar', 'السُّوقِ', 'السُّوقِ')).itemIds[0]).toBe(id('ar', 'سُوق', 'noun'));
  });

  it('reads particle + headword before a rarer listed form of another word', async () => {
    const market = await token('ar', 'السوق', 'السوق');
    expect(market.itemIds).toEqual([id('ar', 'سُوق', 'noun'), id('ar', 'سَاق', 'noun')]);
    expect(market.rom).toBe('as-sūq');
  });

  it('romanises only what it can read: vowelled text, headwords, headwords behind particles', async () => {
    expect((await token('ar', 'وَالْبَيْتُ', 'وَالْبَيْتُ')).rom).toBe('wa-l-baytu');
    expect((await token('ar', 'كبير', 'كبير')).rom).toBe('kabīr');
    expect((await token('ar', 'للمدرسة', 'للمدرسة')).rom).toBe('li-l-madrasa');
    expect((await token('ar', 'بالسيارة', 'بالسيارة')).rom).toBe('bi-s-sayyāra');
    expect((await token('ar', 'الشمس', 'الشمس')).rom).toBe('aš-šams');
    expect((await token('ar', 'كتابه', 'كتابه')).rom).toBeUndefined();
    expect((await token('ar', 'ذهبت', 'ذهبت')).rom).toBeUndefined();
  });

  it('uses form-of data from the wider dictionary', async () => {
    expect(await lemmas('ar', 'يذهبون')).toEqual(['يذهبون→ذَهَبَ']);
  });
});

describe('tokenize: Hindi', () => {
  it('matches spelling variants and strips postpositions and common endings', async () => {
    expect(await lemmas('hi', 'मैं हिन्दी सीखता हूँ। उसका नाम क्या है?')).toEqual([
      'मैं→मैं',
      'हिन्दी→हिंदी',
      'सीखता→सीखना',
      'हूँ→होना',
      'उसका→वह',
      'नाम→नाम',
      'क्या→क्या',
      'है→होना',
    ]);
    expect(await lemmas('hi', 'लड़कियाँ किताबें करेगा जाऊँगा अच्छी लड़के आया जरूरत')).toEqual([
      'लड़कियाँ→लड़की',
      'किताबें→किताब',
      'करेगा→करना',
      'जाऊँगा→जाना',
      'अच्छी→अच्छा',
      'लड़के→लड़का',
      'आया→आना',
      'जरूरत→ज़रूरत',
    ]);
  });

  it('gives headwords their own romanisation and transliterates the rest', async () => {
    expect((await token('hi', 'नाम', 'नाम')).rom).toBe('nām');
    expect((await token('hi', 'सीखता', 'सीखता')).rom).toBe('sīkhtā');
    expect((await token('hi', 'लड़के', 'लड़के')).rom).toBe('laṛke');
    expect((await token('hi', 'iPhone', 'iPhone')).rom).toBeUndefined();
  });

  it('does not strip endings from words it cannot confirm', async () => {
    expect(await lemmas('hi', 'मौका पानी')).toEqual(['मौका→∅', 'पानी→∅']);
  });
});

describe('tokenize: Bengali', () => {
  it('lemmatises through forms, case endings, classifiers and verb endings', async () => {
    expect(await lemmas('bn', 'আমি বাংলা শিখছি। তোমার নাম কী?')).toEqual([
      'আমি→আমি',
      'বাংলা→বাংলা',
      'শিখছি→শেখা',
      'তোমার→তুমি',
      'নাম→নাম',
      'কী→কী',
    ]);
    expect(await lemmas('bn', 'ছেলেটা বইগুলো পড়ে করছি খাচ্ছি বাড়িতে ছেলেদের')).toEqual([
      'ছেলেটা→ছেলে',
      'বইগুলো→বই',
      'পড়ে→পড়া',
      'করছি→করা',
      'খাচ্ছি→খাওয়া',
      'বাড়িতে→বাড়ি',
      'ছেলেদের→ছেলে',
    ]);
  });

  it('romanises headwords from the lexicon and inflected forms by rule', async () => {
    expect((await token('bn', 'বই', 'বই')).rom).toBe('boi');
    expect((await token('bn', 'ছেলেটা', 'ছেলেটা')).rom).toBe('cheleṭa');
    expect((await token('bn', 'করছি', 'করছি')).rom).toBe('korchi');
  });
});

describe('tokenize: Chinese', () => {
  it('segments with the lexicon, repairing and splitting what ICU proposes', async () => {
    expect(await lemmas('zh', '我喜欢吃苹果，你呢？')).toEqual([
      '我→我',
      '喜欢→喜欢',
      '吃→吃',
      '苹果→苹果',
      '你→你',
      '呢→呢',
    ]);
    expect(await lemmas('zh', '研究生命')).toEqual(['研究→研究', '生命→生命']);
    expect(await lemmas('zh', '不好意思')).toEqual(['不好意思→不好意思']);
    expect(await lemmas('zh', '火车站在哪里')).toEqual([
      '火车→火车',
      '站→站',
      '在→在',
      '哪里→哪里',
    ]);
  });

  it('keeps a word the wider dictionary knows whole, and splits it when the dictionary is off', async () => {
    expect(await lemmas('zh', '我的电脑坏了')).toEqual([
      '我→我',
      '的→的',
      '电脑→∅',
      '坏→坏',
      '了→了',
    ]);
    const offline = createLanguageTools(createMemoryContentRepo(fixtureContent()), {
      dictFallback: false,
    });
    expect(await lemmas('zh', '我的电脑坏了', offline)).toEqual([
      '我→我',
      '的→的',
      '电→电',
      '脑→脑',
      '坏→坏',
      '了→了',
    ]);
  });

  it('keeps unknown names and foreign words as single unknown words', async () => {
    expect(await lemmas('zh', '王小明是ABC公司的3个员工')).toEqual([
      '王→∅',
      '小明→∅',
      '是→是',
      'ABC→∅',
      '公司→∅',
      '的→的',
      '个→∅',
      '员工→∅',
    ]);
  });

  it('gives pinyin from the lexicon for its words and in-context readings for the rest', async () => {
    expect((await token('zh', '苹果', '苹果')).rom).toBe('píng guǒ');
    expect((await token('zh', '起源', '起源')).rom).toBe('qǐ yuán');
    expect((await token('zh', '银行', '银行')).rom).toBe('yín háng');
    expect((await token('zh', 'ABC', 'ABC')).rom).toBeUndefined();
  });

  it('lists every reading of a polyphonic character as a candidate', async () => {
    const xing = await token('zh', '行不行', '行');
    expect(xing.itemIds).toEqual([id('zh', '行', 'verb'), id('zh', '行', 'noun')]);
    expect(xing.rom).toBe('xíng');
  });
});

describe('romanize', () => {
  it('is undefined for languages written in Latin script and for empty text', async () => {
    expect(await tools.romanize('es', 'hola')).toBeUndefined();
    expect(await tools.romanize('fr', 'bonjour')).toBeUndefined();
    expect(await tools.romanize('pt', 'olá')).toBeUndefined();
    expect(await tools.romanize('zh', '  ')).toBeUndefined();
    expect(await tools.romanize('zh', '123 ABC')).toBeUndefined();
  });

  it('zh: pinyin with tone marks, word by word, punctuation mapped', async () => {
    expect(await tools.romanize('zh', '我喜欢吃苹果，你呢？')).toBe(
      'wǒ xǐ huan chī píng guǒ, nǐ ne?',
    );
    expect(await tools.romanize('zh', '你好！我买了3个苹果。')).toBe(
      'nǐ hǎo! wǒ mǎi le 3 gè píng guǒ.',
    );
    expect(await tools.romanize('zh', '银行（行不行）')).toBe('yín háng (xíng bù xíng)');
  });

  it('hi: lexicon romanisation for headwords, schwa-deleting transliteration otherwise', async () => {
    expect(await tools.romanize('hi', 'उसका नाम क्या है?')).toBe('uskā nām kyā hai?');
    expect(await tools.romanize('hi', 'मेरी ३ किताबें।')).toBe('merī 3 kitābẽ.');
    expect(await tools.romanize('hi', 'नमस्ते Sam')).toBe('namaste Sam');
  });

  it('bn: lexicon romanisation for headwords, transliteration otherwise', async () => {
    expect(await tools.romanize('bn', 'তোমার নাম কী?')).toBe('tōmar nam ki?');
    expect(await tools.romanize('bn', 'আমি বাংলা শিখছি।')).toBe('ami baṅla śikhchi.');
  });

  it('ar: vowelled text is read off the page', async () => {
    expect(await tools.romanize('ar', 'ذَهَبَ الوَلَدُ إِلَى المَدْرَسَةِ.')).toBe(
      'ḏahaba al-waladu ʔilā al-madrasati.',
    );
  });

  it('ar: unvowelled text is romanised only when every word is a known headword', async () => {
    expect(await tools.romanize('ar', 'البيت كبير')).toBe('al-bayt kabīr');
    expect(await tools.romanize('ar', 'في المدرسة، والولد')).toBe('fī al-madrasa, wa-l-walad');
    expect(await tools.romanize('ar', 'ذهبت إلى البيت')).toBeUndefined();
    expect(await tools.romanize('ar', 'قمر')).toBeUndefined();
  });

  it('ar: takes the romanisation of an inflected form from the wider dictionary when it has one', async () => {
    expect(await tools.romanize('ar', 'يذهبون')).toBe('yaḏhabūna');
  });
});

describe('compare and normalize', () => {
  const RIGHT = { correct: true, close: false, accentOnly: false };
  const TONES = { correct: false, close: true, accentOnly: true };

  it('delegates to the answer checker', () => {
    expect(tools.normalize('es', ' ¡Hola! ')).toBe('hola');
    expect(tools.compare('es', ['canción'], 'cancion')).toEqual({
      correct: true,
      close: false,
      accentOnly: true,
    });
    expect(tools.compare('fr', ['bonjour'], 'bonjuor')).toEqual({
      correct: false,
      close: true,
      accentOnly: false,
    });
    expect(tools.compare('es', ['a'], undefined as unknown as string)).toEqual({
      correct: false,
      close: false,
      accentOnly: false,
    });
    expect(tools.compare('es', undefined as unknown as string[], 'a')).toEqual({
      correct: false,
      close: false,
      accentOnly: false,
    });
  });

  it('zh: accepts pinyin for short character answers once the language is loaded', async () => {
    await tools.preload('zh');
    expect(tools.compare('zh', ['你好'], 'ni3hao3')).toEqual(RIGHT);
    expect(tools.compare('zh', ['你好'], 'Nǐ hǎo!')).toEqual(RIGHT);
    expect(tools.compare('zh', ['你好'], 'nihao')).toEqual(TONES);
    expect(tools.compare('zh', ['买'], 'mai3')).toEqual(RIGHT);
    expect(tools.compare('zh', ['买'], 'mai4')).toEqual(TONES); // that is 卖, to sell
    expect(tools.compare('zh', ['喜欢'], 'xi3huan')).toEqual(RIGHT);
    expect(tools.compare('zh', ['喜欢'], 'xi3 huan5')).toEqual(RIGHT);
    expect(tools.compare('zh', ['女儿'], 'nv3 er2')).toEqual(RIGHT);
    expect(tools.compare('zh', ['女儿'], 'nǚ’ér')).toEqual(RIGHT);
  });

  it('zh: accepts any reading of a single character, and tone sandhi as spoken or as written', async () => {
    await tools.preload('zh');
    expect(tools.compare('zh', ['行'], 'xing2')).toEqual(RIGHT);
    expect(tools.compare('zh', ['行'], 'hang2')).toEqual(RIGHT);
    expect(tools.compare('zh', ['不是'], 'bu4 shi4')).toEqual(RIGHT);
    expect(tools.compare('zh', ['不是'], 'bu2 shi4')).toEqual(RIGHT);
  });

  it('zh: does not accept pinyin for a long answer', async () => {
    await tools.preload('zh');
    expect(tools.compare('zh', ['我喜欢吃苹果'], 'wo3 xi3huan chi1 ping2guo3').correct).toBe(false);
    expect(tools.compare('zh', ['我喜欢吃苹果'], '我喜欢吃苹果。')).toEqual(RIGHT);
  });
});

describe('loading and limits', () => {
  function counting(overrides: Partial<ContentRepo> = {}) {
    const inner = createMemoryContentRepo(fixtureContent());
    const calls = { lexicon: 0, lookup: 0 };
    const content: ContentRepo = {
      ...inner,
      lexicon: (lang) => (calls.lexicon++, inner.lexicon(lang)),
      lookup: (lang, form) => (calls.lookup++, inner.lookup(lang, form)),
      ...overrides,
    };
    return { content, calls };
  }

  it('loads the lexicon once per language, however many calls race', async () => {
    const { content, calls } = counting();
    const t = createLanguageTools(content);
    await Promise.all([
      t.tokenize('es', 'la casa'),
      t.tokenize('es', 'el vino'),
      t.romanize('es', 'x'),
      t.preload('es'),
    ]);
    await t.tokenize('es', 'por favor');
    expect(calls.lexicon).toBe(1);
  });

  it('asks the dictionary once per unknown form and remembers the answer', async () => {
    const { content, calls } = counting();
    const t = createLanguageTools(content);
    await t.tokenize('es', 'comiste comiste zzz comiste');
    expect(calls.lookup).toBe(2);
    await t.tokenize('es', 'zzz comiste');
    expect(calls.lookup).toBe(2);
  });

  it('bounds new dictionary lookups per call', async () => {
    const { content, calls } = counting();
    const t = createLanguageTools(content, { maxDictLookups: 3 });
    const words = Array.from({ length: 20 }, (_, i) => `palabra${'x'.repeat(i + 1)}`).join(' ');
    await t.tokenize('es', words);
    expect(calls.lookup).toBe(3);
  });

  it('does not ask the dictionary when the fallback is off, or about known and foreign words', async () => {
    const off = counting();
    await createLanguageTools(off.content, { dictFallback: false }).tokenize('es', 'comiste zzz');
    expect(off.calls.lookup).toBe(0);
    const on = counting();
    await createLanguageTools(on.content).tokenize('hi', 'नाम iPhone 123 है');
    expect(on.calls.lookup).toBe(0);
  });

  it('answers within the time budget even if the dictionary never does', async () => {
    const { content } = counting({ lookup: () => new Promise(() => undefined) });
    const t = createLanguageTools(content, { dictBudgetMs: 20 });
    const started = performance.now();
    expect(await lemmas('es', 'la casa zzz', t)).toEqual(['la→el', 'casa→casa', 'zzz→∅']);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('survives a dictionary that throws', async () => {
    const { content } = counting({ lookup: () => Promise.reject(new Error('offline')) });
    expect(await lemmas('es', 'la casa zzz', createLanguageTools(content))).toEqual([
      'la→el',
      'casa→casa',
      'zzz→∅',
    ]);
  });

  it('still tokenises when the lexicon cannot be loaded, and tries again next time', async () => {
    const inner = createMemoryContentRepo(fixtureContent());
    let fail = true;
    let calls = 0;
    const content: ContentRepo = {
      ...inner,
      lexicon: (lang) => (
        calls++,
        fail ? Promise.reject(new Error('offline')) : inner.lexicon(lang)
      ),
    };
    const t = createLanguageTools(content, { dictFallback: false });
    expect(await lemmas('es', 'la casa', t)).toEqual(['la→∅', 'casa→∅']);
    fail = false;
    expect(await lemmas('es', 'la casa', t)).toEqual(['la→el', 'casa→casa']);
    expect(calls).toBe(2);
  });

  it('tokenises a few hundred tokens in a few milliseconds once loaded', async () => {
    const t = createLanguageTools(createMemoryContentRepo(fixtureContent()), {
      dictFallback: false,
    });
    for (const lang of ['es', 'zh', 'ar', 'hi'] as LangCode[]) {
      const text = Array.from({ length: 40 }, () => SAMPLES[lang]).join(' ');
      await t.tokenize(lang, text); // load + warm up
      const started = performance.now();
      const tokens = await t.tokenize(lang, text);
      const elapsed = performance.now() - started;
      expect(tokens.length).toBeGreaterThan(400);
      expect(elapsed).toBeLessThan(60); // ~1 ms in practice; generous for a busy CI machine
    }
  });
});
