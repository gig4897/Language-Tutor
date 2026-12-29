import { beforeAll, describe, expect, it } from 'vitest';
import type { LangCode } from '@/contracts/languages';
import type { LanguageTools } from '@/contracts/services';
import { checkIntelligibility, foldForHearing, primeIntelligibility } from './intelligibility';
import type { ZhReadings } from './intelligibility';

type Normalizer = Pick<LanguageTools, 'normalize'>;

/** A normaliser that does nothing: the checker must cope on its own. */
const RAW: Normalizer = { normalize: (_lang, text) => text };

/** Roughly what src/lang does: lower-case, drop punctuation, collapse spaces. */
const TYPICAL: Normalizer = {
  normalize: (_lang, text) =>
    text
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\p{P}\p{S}]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
};

const heardFlags = (result: ReturnType<typeof checkIntelligibility>) =>
  result.heard.map((h) => (h.ok ? '✓' : '✗')).join('');

describe.each([
  ['a pass-through normaliser', RAW],
  ['a typical normaliser', TYPICAL],
])('checkIntelligibility with %s', (_name, tools) => {
  const check = (lang: LangCode, target: string, transcript: string) =>
    checkIntelligibility(tools, lang, target, transcript, { zhReadings: null });

  describe('Latin scripts', () => {
    it('ignores case, punctuation and accents', () => {
      const result = check('es', '¿Dónde está el baño?', 'donde esta el baño');
      expect(result.understood).toBe(true);
      expect(result.match).toBe(1);
      expect(result.heard.map((h) => h.token)).toEqual(['Dónde', 'está', 'el', 'baño']);
      expect(result.transcript).toBe('donde esta el baño');
    });

    it('still tells ñ from n: a different letter is a different sound', () => {
      const result = check('es', 'Tengo veinte años', 'tengo veinte anos');
      expect(heardFlags(result)).toBe('✓✓✗');
      expect(result.understood).toBe(false);
    });

    it('requires short words exactly — that is where mispronunciation changes the word', () => {
      expect(heardFlags(check('es', 'pero', 'perro'))).toBe('✗');
      expect(heardFlags(check('es', 'la casa', 'la cosa'))).toBe('✓✗');
    });

    it('forgives one slip in a long word and two in a very long one', () => {
      expect(heardFlags(check('es', 'Necesito información', 'necesito informacion'))).toBe('✓✓');
      expect(heardFlags(check('pt', 'obrigado', 'obrigada'))).toBe('✓');
      expect(heardFlags(check('fr', 'malheureusement', 'malheuresement'))).toBe('✓');
      expect(heardFlags(check('fr', 'bonjour', 'toujours'))).toBe('✗');
    });

    it('marks exactly the missing words and keeps the rest aligned', () => {
      const result = check('fr', 'Je voudrais un café noir', 'je voudrais café');
      expect(heardFlags(result)).toBe('✓✓✗✓✗');
      expect(result.match).toBeCloseTo(0.6);
      expect(result.understood).toBe(false);
    });

    it('is not thrown by extra or repeated words in the transcript', () => {
      const result = check('pt', 'Eu gosto de café', 'eh eu eu gosto muito de café');
      expect(heardFlags(result)).toBe('✓✓✓✓');
      expect(result.understood).toBe(true);
    });

    it('joins elisions and hyphens however the recogniser wrote them', () => {
      expect(heardFlags(check('fr', "L'homme est là", 'l homme est la'))).toBe('✓✓✓');
      expect(heardFlags(check('fr', 'Peut-être demain', 'peut être demain'))).toBe('✓✓');
      expect(heardFlags(check('fr', 'peut être demain', 'peut-être demain'))).toBe('✓✓✓');
      expect(heardFlags(check('es', 'por que no', 'porque no'))).toBe('✓✓✓');
    });

    it('treats French ligatures as their letters', () => {
      expect(heardFlags(check('fr', 'ma sœur', 'ma soeur'))).toBe('✓✓');
    });

    it('allows one miss in five, none in a short phrase', () => {
      expect(check('es', 'uno dos tres cuatro cinco', 'uno dos tres cuatro').understood).toBe(true);
      expect(check('es', 'uno dos tres cuatro', 'uno dos tres').understood).toBe(false);
      expect(check('es', 'hola', '').understood).toBe(false);
      expect(check('es', 'hola', 'adiós').match).toBe(0);
    });
  });

  describe('Chinese', () => {
    it('compares character by character, ignoring spaces and punctuation', () => {
      const result = check('zh', '你好，我是学生。', '你好 我是学生');
      expect(result.heard.map((h) => h.token)).toEqual(['你', '好', '我', '是', '学', '生']);
      expect(result.match).toBe(1);
      expect(result.understood).toBe(true);
    });

    it('marks the characters that were not heard', () => {
      const result = check('zh', '我喜欢喝茶', '我喜欢喝咖啡');
      expect(heardFlags(result)).toBe('✓✓✓✓✗');
      expect(result.understood).toBe(true); // four of five
      expect(heardFlags(check('zh', '我想吃米饭', '我吃饭'))).toBe('✓✗✓✗✓');
    });

    it('forgives everyday homophones with the built-in list', () => {
      expect(heardFlags(check('zh', '她是我的朋友', '他是我的朋友'))).toBe('✓✓✓✓✓✓');
      expect(heardFlags(check('zh', '我在家做饭', '我再家作饭'))).toBe('✓✓✓✓✓');
      expect(heardFlags(check('zh', '跑得很快', '跑的很快'))).toBe('✓✓✓✓');
    });

    it('does not forgive a different sound', () => {
      expect(heardFlags(check('zh', '我买书', '我卖书'))).toBe('✓✗✓'); // mǎi / mài: the tone is the point
      expect(heardFlags(check('zh', '四十', '十四'))).not.toBe('✓✓');
    });

    it('reads digits the recogniser wrote as numerals', () => {
      expect(heardFlags(check('zh', '我有三个苹果', '我有3个苹果'))).toBe('✓✓✓✓✓✓');
      expect(heardFlags(check('zh', '我二十五岁', '我25岁'))).toBe('✓✓✓✓✓');
      expect(heardFlags(check('zh', '十二点', '12点'))).toBe('✓✓✓');
    });

    it('reads Traditional characters as their Simplified forms, without any dictionary', () => {
      expect(check('zh', '谢谢，没关系。', '謝謝沒關係').understood).toBe(true);
      expect(heardFlags(check('zh', '我们开车去学校', '我們開車去學校'))).toBe('✓✓✓✓✓✓✓');
      expect(heardFlags(check('zh', '很高兴认识你', '很高興認識你'))).toBe('✓✓✓✓✓✓');
      expect(heardFlags(check('zh', '他长大了', '他長大了'))).toBe('✓✓✓✓');
      // …in either direction: a Traditional target is shown in Simplified.
      expect(check('zh', '謝謝', '谢谢').heard).toEqual([
        { token: '谢', ok: true },
        { token: '谢', ok: true },
      ]);
    });

    it('keeps Latin runs whole', () => {
      const result = check('zh', '我用APP学中文', '我用app学中文');
      expect(result.heard.map((h) => h.token)).toEqual(['我', '用', 'app', '学', '中', '文']);
      expect(result.match).toBe(1);
    });
  });

  describe('Devanagari', () => {
    it('matches words with their vowel signs intact', () => {
      const result = check('hi', 'नमस्ते, आप कैसे हैं?', 'नमस्ते आप कैसे हैं');
      expect(result.heard.map((h) => h.token)).toEqual(['नमस्ते', 'आप', 'कैसे', 'हैं']);
      expect(result.understood).toBe(true);
    });

    it('treats spelling variants of the same sounds as heard', () => {
      expect(heardFlags(check('hi', 'मुझे हिन्दी पसन्द है', 'मुझे हिंदी पसंद है'))).toBe('✓✓✓✓'); // nasal spellings
      expect(heardFlags(check('hi', 'मैं ठीक हूँ', 'मैं ठीक हूं'))).toBe('✓✓✓'); // chandrabindu
      expect(heardFlags(check('hi', 'ज़रूर, बहुत ख़ुशी हुई', 'जरूर बहुत खुशी हुई'))).toBe('✓✓✓✓'); // loan-sound dots
      expect(heardFlags(check('hi', 'डॉक्टर', 'डाक्टर'))).toBe('✓');
      expect(heardFlags(check('hi', '\u0958\u093F\u0932\u093E', '\u0915\u093F\u0932\u093E'))).toBe(
        '✓',
      ); // precomposed क़
    });

    it('keeps real contrasts: है / हैं, रहा / रही, ड / ड़', () => {
      expect(heardFlags(check('hi', 'वे यहाँ हैं', 'वे यहाँ है'))).toBe('✓✓✗');
      expect(heardFlags(check('hi', 'वह जा रही है', 'वह जा रहा है'))).toBe('✓✓✗✓');
      expect(heardFlags(check('hi', 'पेड़', 'पेड'))).toBe('✗');
    });

    it('reads Devanagari digits as digits', () => {
      expect(heardFlags(check('hi', 'कमरा ३ में', 'कमरा 3 में'))).toBe('✓✓✓');
    });
  });

  describe('Bengali', () => {
    it('matches words and forgives same-sound spellings', () => {
      const result = check('bn', 'আপনি কেমন আছেন?', 'আপনি কেমন আছেন');
      expect(result.understood).toBe(true);
      expect(heardFlags(check('bn', 'তুমি কী খাবে', 'তুমি কি খাবে'))).toBe('✓✓✓'); // কী / কি sound the same
      expect(heardFlags(check('bn', 'আমি বাংলা শিখছি', 'আমি বাঙলা শিখছি'))).toBe('✓✓✓'); // ং / ঙ
    });

    it('matches precomposed and decomposed forms of the same letter', () => {
      // য় as one code point vs য + nukta.
      expect(heardFlags(check('bn', 'সম\u09DF', 'সম\u09AF\u09BC'))).toBe('✓');
    });

    it('marks a different word', () => {
      expect(heardFlags(check('bn', 'আমি ভাত খাই', 'আমি মাছ খাই'))).toBe('✓✗✓');
    });
  });

  describe('Arabic', () => {
    it('matches vowelled text against an unvowelled transcript, and the reverse', () => {
      const vowelled = 'السَّلَامُ عَلَيْكُمْ';
      const plain = 'السلام عليكم';
      expect(check('ar', vowelled, plain).understood).toBe(true);
      expect(check('ar', plain, vowelled).understood).toBe(true);
      expect(check('ar', vowelled, plain).heard.map((h) => h.token)).toEqual(['السَّلَامُ', 'عَلَيْكُمْ']);
    });

    it('forgives alef, final ya and ta marbuta spellings, and the tatweel', () => {
      expect(heardFlags(check('ar', 'أنا في المدرسة', 'انا فى المدرسه'))).toBe('✓✓✓');
      expect(heardFlags(check('ar', 'إلى اللقاء', 'الى اللقاء'))).toBe('✓✓');
      expect(heardFlags(check('ar', 'شكرا', 'شكـــرا'))).toBe('✓');
    });

    it('lines up a prefix the recogniser wrote as a separate word', () => {
      expect(heardFlags(check('ar', 'أنا وأنت', 'انا و انت'))).toBe('✓✓');
    });

    it('marks a different word and reads Arabic-Indic digits', () => {
      expect(heardFlags(check('ar', 'أريد قهوة', 'أريد شاي'))).toBe('✓✗');
      expect(heardFlags(check('ar', 'عندي ٣ كتب', 'عندي 3 كتب'))).toBe('✓✓✓');
    });
  });

  it('handles an empty target without dividing by zero', () => {
    expect(check('es', '¿?', 'hola')).toEqual({
      understood: false,
      match: 0,
      heard: [],
      transcript: 'hola',
    });
  });
});

describe('Chinese with a pronunciation dictionary', () => {
  it('accepts any character said the same way, and nothing said differently', () => {
    const readings: ZhReadings = {
      contextual: (text) =>
        Array.from(
          text,
          (ch) =>
            ({
              谢: 'xie4',
              謝: 'xie4',
              长: 'zhang3',
              常: 'chang2',
              大: 'da4',
              会: 'hui4',
              汇: 'hui4',
            })[ch] ?? ch,
        ),
      all: (ch) => ({ 謝: ['xie4'], 常: ['chang2'], 汇: ['hui4'] })[ch] ?? [],
    };
    const check = (target: string, transcript: string) =>
      checkIntelligibility(RAW, 'zh', target, transcript, { zhReadings: readings });
    expect(heardFlags(check('谢谢', '謝謝'))).toBe('✓✓'); // Traditional spelling of the same sounds
    expect(heardFlags(check('开会', '开汇'))).toBe('✓✓');
    expect(heardFlags(check('长大', '常大'))).toBe('✗✓'); // zhǎng is not cháng
  });

  it('falls back to exact matching if the dictionary misbehaves', () => {
    const broken: ZhReadings = {
      contextual: () => ['only-one'],
      all: () => {
        throw new Error('boom');
      },
    };
    const check = (target: string, transcript: string) =>
      checkIntelligibility(RAW, 'zh', target, transcript, { zhReadings: broken });
    expect(heardFlags(check('游泳池', '游永池'))).toBe('✓✗✓');
    expect(heardFlags(check('谢谢你', '謝謝你'))).toBe('✓✓✓'); // the built-in table still applies
  });

  describe('using pinyin-pro (loaded on demand)', () => {
    beforeAll(async () => {
      await primeIntelligibility('zh');
    });

    const check = (target: string, transcript: string) =>
      checkIntelligibility(TYPICAL, 'zh', target, transcript);

    it('accepts Traditional characters from the recogniser', () => {
      expect(check('谢谢，没关系。', '謝謝沒關係').understood).toBe(true);
      expect(heardFlags(check('我们开车去学校', '我們開車去學校'))).toBe('✓✓✓✓✓✓✓');
      expect(heardFlags(check('他说话很快', '他說話很快'))).toBe('✓✓✓✓✓');
    });

    it('accepts true homophones beyond the built-in list', () => {
      expect(heardFlags(check('我喜欢音乐', '我喜欢音月'))).toBe('✓✓✓✓✓'); // yuè
      expect(heardFlags(check('游泳', '游永'))).toBe('✓✓'); // yǒng
    });

    it('still rejects a different tone or syllable', () => {
      expect(heardFlags(check('我买书', '我卖书'))).toBe('✓✗✓');
      expect(heardFlags(check('他长大了', '他常大了'))).toBe('✓✗✓✓');
      expect(heardFlags(check('马上', '妈上'))).toBe('✗✓');
    });

    it('compares only the syllable where the target is in the neutral tone', () => {
      expect(heardFlags(check('我喜欢你们', '我喜歡你們'))).toBe('✓✓✓✓✓'); // huan0 / men0 vs dictionary tones
      expect(heardFlags(check('这个', '這個'))).toBe('✓✓');
      // First syllable mā must be heard as such; the second is neutral.
      expect(heardFlags(check('妈妈', '马马'))).toBe('✗✓');
    });

    it('does nothing for other languages', async () => {
      await expect(primeIntelligibility('es')).resolves.toBeUndefined();
    });
  });
});

describe('foldForHearing', () => {
  it('folds width, case and digit scripts for every language', () => {
    expect(foldForHearing('es', 'ＨＯＬＡ')).toBe('hola');
    expect(foldForHearing('hi', '१२३')).toBe('123');
    expect(foldForHearing('bn', '৪৫')).toBe('45');
    expect(foldForHearing('ar', '٦٧ ۸۹')).toBe('67 89');
  });

  it('removes invisible characters that would break a match', () => {
    expect(foldForHearing('bn', 'র\u200D্য')).toBe(foldForHearing('bn', 'র্য'));
    expect(foldForHearing('ar', '\u200Fمرحبا\u200E')).toBe('مرحبا');
  });

  it('keeps Portuguese nasal vowels and the cedilla', () => {
    expect(foldForHearing('pt', 'Pão, coração!')).toBe('pão coração');
  });
});
