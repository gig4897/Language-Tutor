import { describe, expect, it } from 'vitest';
import { getLexIndex, makeLexEntry } from '@/content';
import {
  analyseArabic,
  guessParticles,
  hasHarakat,
  particlesFit,
  startsWithWasl,
  transliterateArabic,
  transliterateArabicWord,
} from './arabic';

const rom = transliterateArabicWord;

describe('romanising vowelled Arabic (the scheme of content/ar/README.md)', () => {
  it('reads short and long vowels, shadda, sukun and diphthongs', () => {
    expect(rom('كِتَاب')).toBe('kitāb');
    expect(rom('كُتُب')).toBe('kutub');
    expect(rom('مُعَلِّم')).toBe('muʿallim');
    expect(rom('بَيْت')).toBe('bayt');
    expect(rom('يَوْم')).toBe('yawm');
    expect(rom('يَقُولُونَ')).toBe('yaqūlūna');
    expect(rom('قَالَ')).toBe('qāla');
    expect(rom('عَرَبِيّ')).toBe('ʿarabiyy');
  });

  it('writes th dh kh sh gh as digraphs, with a hyphen where two letters would read as one', () => {
    expect(rom('ثَلَاثَة')).toBe('thalātha');
    expect(rom('ذَهَبَ')).toBe('dhahaba');
    expect(rom('خُبْز')).toBe('khubz');
    expect(rom('غُرْفَة')).toBe('ghurfa');
    expect(rom('أَدْهَشَ')).toBe('ad-hasha'); // d + h, not dh
    expect(rom('هٰذَا')).toBe('hādhā');
    expect(rom('ذٰلِكَ')).toBe('dhālika');
  });

  it('handles hamza seats (silent at the start of a word), madda, alif maqsura and ta marbuta', () => {
    expect(rom('أَكَلَ')).toBe('akala');
    expect(rom('إِلَى')).toBe('ilā');
    expect(rom('آخَر')).toBe('ākhar');
    expect(rom('سُؤَال')).toBe('suʾāl');
    expect(rom('مَاء')).toBe('māʾ');
    expect(rom('شَيْء')).toBe('shayʾ');
    expect(rom('قِرَاءَة')).toBe('qirāʾa');
    expect(rom('مَدْرَسَة')).toBe('madrasa');
    expect(rom('مَدْرَسَةٌ')).toBe('madrasatun');
    expect(rom('اِسْم')).toBe('ism');
    expect(rom('أَنَا')).toBe('ana');
  });

  it('writes the article with sun-letter assimilation, also after a particle', () => {
    expect(rom('الْبَيْت')).toBe('al-bayt');
    expect(rom('الشَّمْس')).toBe('ash-shams');
    expect(rom('وَالْبَيْتُ')).toBe('wa-l-baytu');
    expect(rom('بِالْبَيْتِ')).toBe('bi-l-bayti');
    expect(rom('اللُّغَة')).toBe('al-lugha');
    expect(rom('السَرَطَان')).toBe('as-saraṭān'); // the shadda is often left out
    expect(rom('القَمَر')).toBe('al-qamar');
    expect(rom('اللّٰه')).toBe('allāh');
    expect(rom('الَّذِي')).toBe('alladhī');
    expect(rom('ٱلْوَلَدُ')).toBe('l-waladu'); // alif waṣla: the a is elided
  });

  it('hyphenates the particles it is told about', () => {
    expect(rom('فَذَهَبَ', { particles: 1 })).toBe('fa-dhahaba');
    expect(rom('سَيَذْهَبُ', { particles: 1 })).toBe('sa-yadhhabu');
    expect(rom('لِأَنَّ', { particles: 1 })).toBe('li-anna'); // a hamza after the hyphen is silent too
    expect(rom('وَبِالْبَيْتِ', { particles: 2, article: true })).toBe('wa-bi-l-bayti');
    expect(rom('فَذَهَبَ')).toBe('fadhahaba'); // …and cannot tell them from the letters alone
  });

  it('guesses particles only where they are near certain, and checks a split against the vowels', () => {
    expect(guessParticles('وَذَهَبَ', false)).toBe(1); // wa- in running text
    expect(guessParticles('وَذَهَبَ', true)).toBe(0); // …but not in a word cited alone
    expect(guessParticles('كَانَتْ', false)).toBe(0);
    expect(particlesFit('وَالْبَيْتُ', 1)).toBe(true);
    expect(particlesFit('سَاعَدَ', 1)).toBe(false); // sā-, not sa-
    expect(startsWithWasl('اسْمُكَ')).toBe(true);
    expect(startsWithWasl('الْبَيْت')).toBe(false);
  });

  it('reads tanwin, wherever the fathatan sits, and the silent alif of ـوا', () => {
    expect(rom('شُكْرًا')).toBe('shukran');
    expect(rom('شُكْراً')).toBe('shukran');
    expect(rom('ذَهَبُوا')).toBe('dhahabū');
    expect(rom('تَوَالَوْا')).toBe('tawālaw');
  });

  it('reads a final ta marbuta after ā as h, and supplies the fatha before it', () => {
    expect(rom('فَتَاة')).toBe('fatāh');
    expect(rom('جِنِّيّة')).toBe('jinniyya');
    expect(rom('قِيَان')).toBe('qiyān');
    expect(rom('قِيان')).toBe('qiyān');
  });

  it('drops case endings in pausal form, but not pronouns or the adverbial ‑an', () => {
    const pausal = (word: string) => rom(word, { pausal: true });
    expect(pausal('الْبَيْتُ')).toBe('al-bayt');
    expect(pausal('كِتَابٌ')).toBe('kitāb');
    expect(pausal('الْمَدْرَسَةِ')).toBe('al-madrasa');
    expect(pausal('مَدْرَسَةٌ')).toBe('madrasa');
    expect(pausal('طَوِيلَةً')).toBe('ṭawīla');
    expect(pausal('عَرَبِيٌّ')).toBe('ʿarabī');
    expect(pausal('مُعَلِّمُونَ')).toBe('muʿallimūn');
    expect(pausal('شُكْرًا')).toBe('shukran');
    expect(pausal('كِتَابَكَ')).toBe('kitābaka');
    expect(pausal('بَيْتِهِ')).toBe('baytihi');
  });

  it('refuses to guess when vowels are missing', () => {
    expect(rom('كتاب')).toBeUndefined();
    expect(rom('كُتب')).toBeUndefined();
    expect(rom('')).toBeUndefined();
    expect(rom('hello')).toBeUndefined();
    expect(rom('كِتاب')).toBe('kitāb'); // fatha before alif is predictable
    expect(hasHarakat('كتاب')).toBe(false);
    expect(hasHarakat('كِتاب')).toBe(true);
  });

  it('reads a vowelled text word by word, or nothing if any word cannot be read', () => {
    // Each word as if it stood alone: the rules between words (fī l-bayt, pausal endings) need
    // the sentence and the lexicon, and are applied by the language tools' `romanize`.
    expect(transliterateArabic('ذَهَبَ الْوَلَدُ إِلَى الْمَدْرَسَةِ.')).toBe(
      'dhahaba al-waladu ilā al-madrasati.',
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
    makeLexEntry('ar', 'ذَهَبَ', 'verb', 180, 'to go', { rom: 'dhahaba', forms: ['يذهب'] }),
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
