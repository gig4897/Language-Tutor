import { describe, expect, it } from 'vitest';
import { getLexIndex, makeLexEntry } from '@/content';
import { analyseArabic, transliterateArabic, transliterateArabicWord } from './arabic';

const rom = transliterateArabicWord;

describe('romanising vowelled Arabic', () => {
  it('reads short and long vowels, shadda, sukun and diphthongs', () => {
    expect(rom('كِتَاب')).toBe('kitāb');
    expect(rom('كُتُب')).toBe('kutub');
    expect(rom('مُعَلِّم')).toBe('muʕallim');
    expect(rom('بَيْت')).toBe('bayt');
    expect(rom('يَوْم')).toBe('yawm');
    expect(rom('يَقُولُونَ')).toBe('yaqūlūna');
    expect(rom('قَالَ')).toBe('qāla');
    expect(rom('عَرَبِيّ')).toBe('ʕarabiyy');
  });

  it('handles hamza seats, madda, alif maqsura and ta marbuta', () => {
    expect(rom('أَكَلَ')).toBe('ʔakala');
    expect(rom('سُؤَال')).toBe('suʔāl');
    expect(rom('مَاء')).toBe('māʔ');
    expect(rom('آخَر')).toBe('ʔāḵar');
    expect(rom('إِلَى')).toBe('ʔilā');
    expect(rom('مَدْرَسَة')).toBe('madrasa');
    expect(rom('مَدْرَسَةٌ')).toBe('madrasatun');
    expect(rom('اِسْم')).toBe('ism');
  });

  it('writes the article with sun-letter assimilation, also after a proclitic', () => {
    expect(rom('الْبَيْت')).toBe('al-bayt');
    expect(rom('الشَّمْس')).toBe('aš-šams');
    expect(rom('وَالْبَيْتُ')).toBe('wa-l-baytu');
    expect(rom('اللُّغَة')).toBe('al-luḡa');
    expect(rom('السَرَطَان')).toBe('as-saraṭān'); // the shadda is often left out
    expect(rom('القَمَر')).toBe('al-qamar');
    expect(rom('اللّٰه')).toBe('allāh');
    expect(rom('ٱلْوَلَدُ')).toBe('l-waladu'); // alif waṣla: the a is elided
  });

  it('reads tanwin, wherever the fathatan sits, and the silent alif of ـوا', () => {
    expect(rom('شُكْرًا')).toBe('šukran');
    expect(rom('شُكْراً')).toBe('šukran');
    expect(rom('ذَهَبُوا')).toBe('ḏahabū');
    expect(rom('تَوَالَوْا')).toBe('tawālaw');
  });

  it('reads a final ta marbuta after ā as h, and supplies the fatha before it', () => {
    expect(rom('فَتَاة')).toBe('fatāh');
    expect(rom('جِنِّيّة')).toBe('jinniyya');
    expect(rom('قِيَان')).toBe('qiyān');
    expect(rom('قِيان')).toBe('qiyān');
  });

  it('refuses to guess when vowels are missing', () => {
    expect(rom('كتاب')).toBeUndefined();
    expect(rom('كُتب')).toBeUndefined();
    expect(rom('')).toBeUndefined();
    expect(rom('hello')).toBeUndefined();
    expect(rom('كِتاب')).toBe('kitāb'); // fatha before alif is predictable
  });

  it('romanises a vowelled sentence, or nothing if any word cannot be read', () => {
    expect(transliterateArabic('ذَهَبَ الْوَلَدُ إِلَى الْمَدْرَسَةِ.')).toBe(
      'ḏahaba al-waladu ʔilā al-madrasati.',
    );
    expect(transliterateArabic('ذَهَبَ الولد')).toBeUndefined();
  });
});

describe('attached particles', () => {
  const index = getLexIndex('ar', [
    makeLexEntry('ar', 'بَيْت', 'noun', 200, 'house', { rom: 'bayt' }),
    makeLexEntry('ar', 'مَدْرَسَة', 'noun', 400, 'school', { rom: 'madrasa' }),
    makeLexEntry('ar', 'كَبِير', 'adj', 150, 'big', { rom: 'kabīr' }),
    makeLexEntry('ar', 'كِتَاب', 'noun', 300, 'book', { rom: 'kitāb' }),
    makeLexEntry('ar', 'ذَهَبَ', 'verb', 180, 'to go', { rom: 'ḏahaba', forms: ['يذهب'] }),
    makeLexEntry('ar', 'بِنْت', 'noun', 500, 'girl', { rom: 'bint' }),
    makeLexEntry('ar', 'اِبْن', 'noun', 450, 'son', { rom: 'ibn', forms: ['بن'] }),
  ]);
  const lemma = (key: string) => analyseArabic(key, index)?.hits.map((hit) => hit.entry.lemma);

  it('strips conjunctions, prepositions and the article', () => {
    expect(lemma('البيت')).toEqual(['بَيْت']);
    expect(lemma('والبيت')).toEqual(['بَيْت']);
    expect(lemma('بالبيت')).toEqual(['بَيْت']);
    expect(lemma('للبيت')).toEqual(['بَيْت']);
    expect(lemma('وللمدرسة')).toEqual(['مَدْرَسَة']);
    expect(lemma('فكتاب')).toEqual(['كِتَاب']);
    expect(analyseArabic('وبالبيت', index)?.prefixRom).toBe('wa-bi-l-');
    expect(analyseArabic('للبيت', index)?.prefixRom).toBe('li-l-');
    expect(analyseArabic('البيت', index)?.prefixRom).toBe('al-');
  });

  it('strips pronoun suffixes, reopening ta marbuta', () => {
    expect(lemma('كتابه')).toEqual(['كِتَاب']);
    expect(lemma('بيتنا')).toEqual(['بَيْت']);
    expect(lemma('مدرستهم')).toEqual(['مَدْرَسَة']);
    expect(lemma('ومدرستها')).toEqual(['مَدْرَسَة']);
    expect(analyseArabic('كتابه', index)?.suffixed).toBe(true);
  });

  it('prefers the accusative alif to a doubtful ka- prefix', () => {
    const idx = getLexIndex('ar', [
      makeLexEntry('ar', 'كِتَاب', 'noun', 300, 'book', { rom: 'kitāb', forms: ['كتب'] }),
      makeLexEntry('ar', 'تَبَّ', 'verb', 4000, 'to perish', { rom: 'tabba', forms: ['تبا'] }),
      makeLexEntry('ar', 'بَيْت', 'noun', 200, 'house', { rom: 'bayt' }),
    ]);
    expect(analyseArabic('كتبا', idx)?.hits.map((hit) => hit.entry.rom)).toEqual(['kitāb']);
    expect(analyseArabic('بيتا', idx)?.hits.map((hit) => hit.entry.rom)).toEqual(['bayt']);
    expect(analyseArabic('وبيتا', idx)?.hits.map((hit) => hit.entry.rom)).toEqual(['bayt']);
    expect(analyseArabic('كبيت', idx)?.hits.map((hit) => hit.entry.rom)).toEqual(['bayt']); // ka- still works when nothing else does
  });

  it('strips regular feminine and plural endings', () => {
    expect(lemma('كبيرة')).toEqual(['كَبِير']);
    expect(lemma('الكبيرة')).toEqual(['كَبِير']);
    expect(lemma('كبيرون')).toEqual(['كَبِير']);
  });

  it('allows the future marker only before an imperfect verb', () => {
    expect(lemma('سيذهب')).toEqual(['ذَهَبَ']);
    expect(lemma('سكتاب')).toBeUndefined();
  });

  it('never invents a stem', () => {
    expect(lemma('والقمر')).toBeUndefined();
    expect(lemma('فيل')).toBeUndefined();
    expect(lemma('لب')).toBeUndefined();
  });
});
