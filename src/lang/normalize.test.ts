import { describe, expect, it } from 'vitest';
import type { LangCode } from '@/contracts/languages';
import { compareAnswer, normalizeAnswer, typoTolerance } from './normalize';

const RIGHT = { correct: true, close: false, accentOnly: false };
const SLIP = { correct: true, close: false, accentOnly: true };
const CLOSE = { correct: false, close: true, accentOnly: false };
const TONES = { correct: false, close: true, accentOnly: true };
const WRONG = { correct: false, close: false, accentOnly: false };

type Row = [expected: string[], given: string, verdict: typeof RIGHT];
function matrix(lang: LangCode, rows: Row[]) {
  for (const [expected, given, verdict] of rows) {
    it(`${lang}: ${JSON.stringify(expected)} ← ${JSON.stringify(given)}`, () => {
      expect(compareAnswer(lang, expected, given)).toEqual(verdict);
    });
  }
}

describe('normalizeAnswer', () => {
  it('lower-cases, trims and drops punctuation but keeps accents (es/fr/pt)', () => {
    expect(normalizeAnswer('es', '  ¿Cómo   ESTÁS?  ')).toBe('cómo estás');
    expect(normalizeAnswer('pt', 'NÃO, obrigado!')).toBe('não obrigado');
    expect(normalizeAnswer('fr', '« Peut-être… »')).toBe('peut être');
  });

  it('unifies apostrophes and ligatures in French', () => {
    expect(normalizeAnswer('fr', 'L’Homme')).toBe("l'homme");
    expect(normalizeAnswer('fr', 'Cœur')).toBe('coeur');
    expect(normalizeAnswer('fr', "'oui'")).toBe('oui');
  });

  it('removes spaces between Han characters and narrows full-width forms', () => {
    expect(normalizeAnswer('zh', '你 好， 世界！')).toBe('你好世界');
    expect(normalizeAnswer('zh', 'ＡＢＣ　１２３')).toBe('abc 123');
    expect(normalizeAnswer('zh', 'Nǐ  Hǎo')).toBe('nǐ hǎo');
  });

  it('strips Arabic vowel marks and tatweel and unifies alif', () => {
    expect(normalizeAnswer('ar', 'أَهْلًا وَسَهْلًا!')).toBe('اهلا وسهلا');
    expect(normalizeAnswer('ar', 'مـــرحبا')).toBe('مرحبا');
    expect(normalizeAnswer('ar', 'إِلَى آخِرِهِ')).toBe('الى اخره');
  });

  it('unifies Hindi nasal spellings, final ये/यी, joiners and nukta encodings', () => {
    expect(normalizeAnswer('hi', 'हिन्दी')).toBe(normalizeAnswer('hi', 'हिंदी'));
    expect(normalizeAnswer('hi', 'हूँ')).toBe(normalizeAnswer('hi', 'हूं'));
    expect(normalizeAnswer('hi', 'गये।')).toBe('गए');
    expect(normalizeAnswer('hi', 'ये')).toBe('ये');
    expect(normalizeAnswer('hi', 'क्\u200Dष')).toBe('क्ष');
    expect(normalizeAnswer('hi', '\u095B')).toBe(normalizeAnswer('hi', 'ज\u093C'));
    expect(normalizeAnswer('hi', 'ज़रूरत')).not.toBe(normalizeAnswer('hi', 'जरूरत'));
  });

  it('unifies Bengali encodings and ঙ / ং spellings', () => {
    expect(normalizeAnswer('bn', '\u09DF')).toBe(normalizeAnswer('bn', '\u09AF\u09BC'));
    expect(normalizeAnswer('bn', 'রঙ')).toBe(normalizeAnswer('bn', 'রং'));
    expect(normalizeAnswer('bn', 'বাঙলা')).toBe(normalizeAnswer('bn', 'বাংলা'));
    expect(normalizeAnswer('bn', 'বাঙালি')).toBe('বাঙালি');
    expect(normalizeAnswer('bn', 'কর\u200Cছি।')).toBe('করছি');
  });

  it('maps every digit system to ASCII and survives odd input', () => {
    expect(normalizeAnswer('hi', '३ ٣ ৩')).toBe('3 3 3');
    expect(normalizeAnswer('es', '😀 ¡¡¡')).toBe('');
    expect(normalizeAnswer('es', undefined as unknown as string)).toBe('');
  });
});

describe('typoTolerance', () => {
  it('scales with length and is zero for short answers', () => {
    expect([1, 4, 5, 9, 10, 19, 20, 80].map(typoTolerance)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
  });
});

describe('compareAnswer', () => {
  matrix('es', [
    [['canción'], 'Canción.', RIGHT],
    [['canción'], 'cancion', SLIP],
    [['canción'], 'cancoin', CLOSE],
    [['canción'], 'cancn', WRONG],
    [['sí'], 'si', SLIP],
    [['año'], 'ano', WRONG], // ñ is a letter, and three letters is too short for a typo
    [['mañana'], 'manana', CLOSE],
    [['pingüino'], 'pinguino', SLIP],
    [['el'], 'al', WRONG],
    [['casa', 'hogar'], 'HOGAR', RIGHT],
    [['¿Cómo estás?'], 'como estas', SLIP],
    [['por favor'], 'porfavor', CLOSE],
    [['comer'], '', WRONG],
    [[], 'comer', WRONG],
  ]);

  matrix('fr', [
    [["l'homme"], 'L’homme', RIGHT],
    [['cœur'], 'coeur', RIGHT],
    [['français'], 'francais', SLIP],
    [['être'], 'etre', SLIP],
    [['peut-être'], 'peut être', RIGHT],
    [['peut-être'], 'peut etre', SLIP],
    [["aujourd'hui"], 'aujourdhui', CLOSE],
    [['bonjour'], 'bonjuor', CLOSE],
    [['chat'], 'chta', WRONG],
  ]);

  matrix('pt', [
    [['não'], 'nao', SLIP],
    [['coração'], 'Coracao', SLIP],
    [['obrigado'], 'obrigada', CLOSE],
    [['você'], 'voce', SLIP],
    [['bom dia'], 'Bom dia!', RIGHT],
  ]);

  matrix('zh', [
    [['你好'], '你好', RIGHT],
    [['你好'], '你 好！', RIGHT],
    [['你好'], '您好', WRONG], // one wrong character is a different word
    [['我喜欢吃苹果'], '我喜欢吃平果', WRONG],
    [['苹果', 'píng guǒ'], 'ping2guo3', RIGHT],
    [['苹果', 'píng guǒ'], 'píngguǒ', RIGHT],
    [['苹果', 'píng guǒ'], 'pingguo', TONES],
    [['苹果', 'píng guǒ'], 'ping1 guo3', TONES],
    [['苹果', 'píng guǒ'], 'pingugo', CLOSE],
    [['苹果', 'píng guǒ'], 'xiangjiao', WRONG],
    [['苹果'], 'ping2guo3', WRONG], // no reading known and none supplied
  ]);

  it('zh: uses supplied readings for short character answers only', () => {
    const readings = (han: string) =>
      han === '你好' ? ['nǐ hǎo'] : han === '我喜欢吃苹果' ? ['wǒ xǐ huan chī píng guǒ'] : [];
    expect(compareAnswer('zh', ['你好'], 'ni3 hao3', { readings })).toEqual(RIGHT);
    expect(compareAnswer('zh', ['你好'], 'nǐhǎo', { readings })).toEqual(RIGHT);
    expect(compareAnswer('zh', ['你好'], 'ni hao', { readings })).toEqual(TONES);
    expect(compareAnswer('zh', ['你好'], 'ni2 hao3', { readings })).toEqual(TONES);
    expect(compareAnswer('zh', ['你好'], 'nihoa', { readings })).toEqual(CLOSE);
    expect(
      compareAnswer('zh', ['我喜欢吃苹果'], 'wo3 xi3huan chi1 ping2guo3', { readings }),
    ).toEqual(WRONG);
  });

  matrix('ar', [
    [['كِتَاب'], 'كتاب', RIGHT],
    [['كتاب'], 'كِتَابٌ', RIGHT],
    [['أَكَلَ'], 'اكل', RIGHT],
    [['إلى'], 'الى', RIGHT],
    [['إلى'], 'الي', SLIP],
    [['مَرْحَبًا'], 'مرحبا', RIGHT],
    [['مدرسة'], 'مدرسه', CLOSE],
    [['بيت'], 'بنت', WRONG],
    [['كتاب', 'kitāb'], 'kitab', SLIP],
  ]);

  matrix('hi', [
    [['हिंदी'], 'हिन्दी', RIGHT],
    [['हूँ'], 'हूं', RIGHT],
    [['गए'], 'गये', RIGHT],
    [['ज़रूरत'], 'जरूरत', SLIP],
    [['लड़का'], 'लडका', SLIP],
    [['नमस्ते'], 'नमसते', CLOSE],
    [['पानी'], 'पनी', WRONG],
    [['नमस्ते', 'namaste'], 'Namaste!', RIGHT],
    [['लड़का', 'laṛkā'], 'larka', SLIP],
  ]);

  matrix('bn', [
    [['বাড়ি'], 'বাডি', SLIP],
    [['চাঁদ'], 'চাদ', SLIP],
    [['রং'], 'রঙ', RIGHT],
    [['হয়'], 'হ\u09DF', RIGHT],
    [['ধন্যবাদ'], 'ধন্যবদ', CLOSE],
    [['জল'], 'জাল', WRONG],
  ]);

  it('returns a fresh object each time', () => {
    const a = compareAnswer('es', ['a'], 'a');
    a.correct = false;
    expect(compareAnswer('es', ['a'], 'a').correct).toBe(true);
  });
});
