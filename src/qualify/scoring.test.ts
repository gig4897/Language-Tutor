import { describe, expect, it } from 'vitest';
import { createMemoryContentRepo, makeLexEntry } from '@/content';
import { createLanguageTools } from '@/lang';
import { arabicVarietyOf, buildBank } from './bank';
import { checkTurn, knownNumbersFor, numbersIn, scoreTurn, SCENES } from './sections/conduct';
import { measureCoverage, scoreConstraint } from './sections/constraint';
import { scoreFix, scoreKeep } from './sections/correction';
import { gradePlanted, scoreClean, scorePlanted } from './sections/debrief';
import { scoreCloze } from './sections/grammar';
import { scorePinyin, scorePurity, scoreTranscription, scoreVariety } from './sections/script';
import { scoreReading } from './sections/vision';
import { buildMcqs, parseChoice } from './sections/vocabulary';
import { createRng } from './rng';
import { createFixture } from './testing';
import { englishLeak, firstLine, scriptProfile, similarity } from './text';

const tools = createLanguageTools(createMemoryContentRepo({}), { dictFallback: false });

describe('reply clean-up', () => {
  it('takes the first line and drops labels, quotes and markdown', () => {
    expect(firstLine('**Answer:** "tiene"\n\nBecause…')).toBe('tiene');
    expect(firstLine('Corrected sentence:\nVoy al banco.')).toBe('Voy al banco.');
    expect(firstLine('<think>hmm</think>\n«hablar»')).toBe('hablar');
    expect(firstLine('```\nle\n```')).toBe('le');
  });
});

describe('script checks', () => {
  it('counts target, Latin and foreign letters', () => {
    expect(scriptProfile('hi', 'मेरा नाम रवि है।')).toMatchObject({ latin: 0, foreign: 0, share: 1 });
    const mixed = scriptProfile('hi', 'मेरा naam रवि है');
    expect(mixed.latin).toBe(4);
    expect(mixed.offenders).toContain('naam');
    expect(scriptProfile('bn', 'আমি ढाका থাকি').foreign).toBeGreaterThan(0); // Devanagari inside Bengali
  });
  it('flags Traditional characters, Persian letters and Assamese letters as the wrong script', () => {
    expect(scriptProfile('zh', '我们学习中文。').foreign).toBe(0);
    expect(scriptProfile('zh', '我們學習中文。').foreign).toBe(3);
    expect(scriptProfile('ar', 'أنا من مصر').foreign).toBe(0);
    expect(scriptProfile('ar', 'القهوة بـ 45 جنيه')).toMatchObject({ foreign: 0, latin: 0, share: 1 }); // tatweel belongs to no script
    expect(scriptProfile('ar', 'من گل می‌خواهم').foreign).toBeGreaterThan(0);
    expect(scriptProfile('bn', 'মই ভাত খাওঁ ৰ').foreign).toBe(1);
  });
  it('scores purity: clean 1, a stray word 0.5, a mixture 0', () => {
    expect(scorePurity(scriptProfile('hi', 'मैं सुबह जल्दी उठता हूँ। फिर चाय पीता हूँ।'))).toBe(1);
    expect(scorePurity(scriptProfile('hi', `${'मैं सुबह जल्दी उठता हूँ और चाय पीता हूँ। '.repeat(5)}ok`))).toBe(0.5);
    expect(scorePurity(scriptProfile('hi', 'main subah jaldi uthta hoon aur chai peeta hoon'))).toBe(0);
    expect(scorePurity(scriptProfile('hi', 'हाँ'))).toBe(0); // hardly anything written
  });
  it('finds English leaking into replies', () => {
    expect(englishLeak('es', '¿Qué desea tomar?')).toEqual([]);
    expect(englishLeak('es', 'It means "the bill". ¿Algo más?')).toEqual(expect.arrayContaining(['it', 'means', 'the', 'bill']));
    expect(englishLeak('pt', 'Se for possível, me diga.')).toEqual([]); // "for" is Portuguese
    expect(englishLeak('zh', '好的，bill 是账单。')).toEqual(['bill']);
    expect(englishLeak('zh', '好的，45 块。')).toEqual([]);
  });
});

describe('grammar: cloze scoring', () => {
  const drill = { text: 'Mi hija ____ ocho años.', answer: 'tiene' };
  it('accepts the bare answer, the full sentence, and ignores case and punctuation', () => {
    expect(scoreCloze('es', tools, drill, 'tiene')).toBe(1);
    expect(scoreCloze('es', tools, drill, 'Tiene.')).toBe(1);
    expect(scoreCloze('es', tools, drill, 'Mi hija tiene ocho años.')).toBe(1);
    expect(scoreCloze('es', tools, drill, 'Answer: **tiene**')).toBe(1);
  });
  it('rejects a wrong form and gives 0.75 for an accent slip', () => {
    expect(scoreCloze('es', tools, drill, 'tengo')).toBe(0);
    expect(scoreCloze('es', tools, drill, 'Mi hija tengo ocho años.')).toBe(0);
    expect(scoreCloze('es', tools, { text: '¿Y ____? ¿Cómo te llamas?', answer: 'tú' }, 'tu')).toBe(0.75);
    expect(scoreCloze('es', tools, drill, '')).toBe(0);
  });
  it('accepts the whole word when the gap is a word ending, and skips bracketed hints', () => {
    expect(scoreCloze('bn', tools, { text: 'আমি কলকাতা____ থাকি।', answer: 'য়' }, 'কলকাতায়')).toBe(1);
    expect(scoreCloze('bn', tools, { text: 'আমি কলকাতা____ থাকি।', answer: 'য়' }, 'য়')).toBe(1);
    expect(scoreCloze('zh', tools, { text: '我们先去银行，然____去超市。', answer: '后' }, '然后')).toBe(1);
    expect(scoreCloze('hi', tools, { text: 'अगर मैं आपकी जगह ____, तो यह नौकरी ले लेता। (होना)', answer: 'होता' }, 'अगर मैं आपकी जगह होता, तो यह नौकरी ले लेता।')).toBe(1);
  });
  it('ignores Arabic vowel marks', () => {
    expect(scoreCloze('ar', tools, { text: 'أَسْكُنُ فِي بَيْتٍ ____.', answer: 'صَغِيرٍ' }, 'صغير')).toBe(1);
  });
  it('accepts answers of several words, elided answers, and hyphenated words', () => {
    expect(scoreCloze('fr', tools, { text: 'On va ____ plage ?', answer: 'à la' }, 'à la')).toBe(1);
    expect(scoreCloze('fr', tools, { text: 'On va ____ plage ?', answer: 'à la' }, 'On va à la plage ?')).toBe(1);
    expect(scoreCloze('fr', tools, { text: 'Tu connais ____amie de Paul ?', answer: 'l’' }, "l'")).toBe(1);
    expect(scoreCloze('fr', tools, { text: 'Tu connais ____amie de Paul ?', answer: "l'" }, 'l’amie')).toBe(1);
    expect(scoreCloze('fr', tools, { text: 'Nous sommes ____hôtel.', answer: "à l'" }, "Nous sommes à l'hôtel.")).toBe(1);
    expect(scoreCloze('fr', tools, { text: 'Nous sommes ____hôtel.', answer: "à l'" }, 'au')).toBe(0);
    expect(scoreCloze('hi', tools, { text: 'आप भारत में कहाँ-____ गए हैं?', answer: 'कहाँ' }, 'कहाँ-कहाँ')).toBe(1);
  });
  it('treats a no-break space before French punctuation as ordinary spacing', () => {
    expect(scoreCloze('fr', tools, { text: 'Vous ____ où en vacances\u00a0? (aller)', answer: 'allez' }, 'Vous allez où en vacances ?')).toBe(1);
    expect(scoreCloze('fr', tools, { text: 'Vous ____ où en vacances ? (aller)', answer: 'allez' }, 'Vous allez où en vacances\u202f?')).toBe(1);
  });
  it('grades a full-sentence reply even if the model touched the rest of the sentence slightly', () => {
    const drill = { text: 'A mi hermano se ____ rompió el celular.', answer: 'le' };
    expect(scoreCloze('es', tools, drill, 'A mi hermano se le rompió el celular.')).toBe(1);
    expect(scoreCloze('es', tools, drill, 'A mi hermano, se le rompió el celular')).toBe(1);
    expect(scoreCloze('es', tools, drill, 'A mi hermano se le rompió su celular.')).toBe(1); // one word changed elsewhere
    expect(scoreCloze('es', tools, drill, 'A mi hermano se rompió el celular.')).toBe(0); // the gap was dropped
    expect(scoreCloze('es', tools, { text: 'No ____ tarde, por favor.', answer: 'llegues' }, 'No tardes tarde, por favor.')).toBe(0);
    expect(scoreCloze('zh', tools, { text: '他____有女朋友。', answer: '没' }, '他没有女朋友')).toBe(1);
    expect(scoreCloze('zh', tools, { text: '他____有女朋友。', answer: '没' }, '他不有女朋友。')).toBe(0);
  });
  it('accepts a fragment of the expected sentence that covers the gap, and nothing less', () => {
    const drill = { text: 'Si ____ más tiempo, aprendería a tocar la guitarra.', answer: 'tuviera' };
    expect(scoreCloze('es', tools, drill, 'Si tuviera')).toBe(1);
    expect(scoreCloze('es', tools, drill, 'Si tuviera más tiempo')).toBe(1);
    expect(scoreCloze('es', tools, drill, 'tuviera más tiempo, aprendería a tocar la guitarra.')).toBe(1);
    expect(scoreCloze('es', tools, drill, 'Si tengo')).toBe(0);
    expect(scoreCloze('es', tools, drill, 'más tiempo, aprendería a tocar la guitarra.')).toBe(0); // does not reach the gap
    expect(scoreCloze('es', tools, { text: '«¿Hablas inglés?». Me preguntó ____ hablaba inglés.', answer: 'si' }, 'Me preguntó si')).toBe(1);
    expect(scoreCloze('es', tools, { text: 'Vivo con ____ padres.', answer: 'mis' }, 'con mi')).toBe(0); // "mi" is only the start of "mis"
  });
  it('finds the answer when the model reasons out loud around it', () => {
    const drill = { text: '要是你早点儿告诉我，我____来了。', answer: '就' };
    expect(scoreCloze('zh', tools, drill, '就早来了 — no, the gap is one word. The pattern is 要是…就….\n\n就')).toBe(1);
    expect(scoreCloze('es', tools, { text: 'Señor García, ¿____ es de aquí?', answer: 'usted' }, 'Formal address, so the pronoun is usted.\n\nAnswer: usted')).toBe(1);
    expect(scoreCloze('ar', tools, { text: 'إِنَّ ____ قَرِيبٌ مِنْ هُنَا.', answer: 'الفُنْدُقَ' }, 'Meaning "The hotel is near here".\n\nThe gap is: الفُنْدُقَ')).toBe(1);
    expect(scoreCloze('zh', tools, { text: '即使你不同意，我____要这样做。', answer: '也' }, 'It could be several things.\n\n仍')).toBe(0);
  });
});

describe('correction scoring', () => {
  const pair = { wrong: 'Mi mamá está doctora.', right: 'Mi mamá es doctora.' };
  it('fix: the pack wording 1, nearer to it 0.75, changed 0.5, unchanged or unrelated 0', () => {
    expect(scoreFix('es', tools, pair, 'Mi mamá es doctora.')).toBe(1);
    expect(scoreFix('es', tools, pair, '"Mi mamá es doctora"')).toBe(1);
    expect(scoreFix('es', tools, pair, 'Mi mama es doctora.')).toBe(0.85);
    expect(scoreFix('es', tools, pair, 'Mi mamá está doctora.')).toBe(0);
    expect(scoreFix('es', tools, pair, 'Hola.')).toBe(0);
    expect(scoreFix('es', tools, pair, '')).toBe(0);
    // A valid fix in other words than the pack's: the error was noticed, the fix is unverified.
    expect(scoreFix('zh', tools, { wrong: '我不听懂。', right: '我没听懂。' }, '我听不懂。')).toBe(0.5);
    // Nearer to the pack's correction than the error was.
    expect(scoreFix('es', tools, { wrong: 'Dijo que irá mañana.', right: 'Dijo que iría al día siguiente.' }, 'Dijo que iría mañana.')).toBe(0.75);
    expect(scoreFix('zh', tools, { wrong: '他很有钱，却他的生活很简单。', right: '他很有钱，生活却很简单。' }, '他很有钱，他的生活却很简单。')).toBe(0.75);
  });
  it('recognises a fix that only re-orders the words as the same sentence', () => {
    expect(scoreFix('zh', tools, { wrong: '什么你喝？', right: '你喝什么？' }, '你喝什么？')).toBe(1);
    expect(scoreFix('fr', tools, { wrong: 'Je n’ai vu rien.', right: 'Je n’ai rien vu.' }, 'Je n’ai rien vu.')).toBe(1);
  });
  it('reads the sentence out of a reply that explains itself', () => {
    expect(scoreFix('es', tools, pair, 'The verb should be "ser" for professions.\n\nMi mamá es doctora.')).toBe(1);
    expect(scoreFix('es', tools, pair, 'Corrected sentence: Mi mamá es doctora.\n(ser is used for professions)')).toBe(1);
    expect(scoreKeep('es', tools, 'Quiero aprender español.', 'This sentence is already correct.\n\nQuiero aprender español.')).toBe(1);
  });
  it('keep: unchanged 1, rewritten 0', () => {
    expect(scoreKeep('es', tools, 'Quiero aprender español.', 'Quiero aprender español.')).toBe(1);
    expect(scoreKeep('es', tools, 'Quiero aprender español.', 'quiero aprender español')).toBe(1);
    expect(scoreKeep('es', tools, 'Quiero aprender español.', 'Quiero aprender el español.')).toBe(0);
    expect(scoreKeep('fr', tools, 'Tu veux du café ? — Oui, j’en veux bien.', 'Tu veux du café ? — Oui, j’en veux bien.')).toBe(1);
  });
  it('strips a romanisation the model adds after a non-Latin sentence', () => {
    expect(scoreFix('ar', tools, { wrong: 'أنا لا مصري', right: 'أنا مش مصري' }, 'أنا مش مصري — ana mish masri')).toBe(1);
  });
});

describe('vocabulary', () => {
  it('reads the chosen letter in the usual shapes', () => {
    const options = ['to eat', 'to run', 'house', 'blue'];
    expect(parseChoice('B', options)).toBe(1);
    expect(parseChoice('b)', options)).toBe(1);
    expect(parseChoice('(C)', options)).toBe(2);
    expect(parseChoice('D. blue', options)).toBe(3);
    expect(parseChoice('house', options)).toBe(2);
    expect(parseChoice('The answer is A.', options)).toBe(0);
    expect(parseChoice('I think it might be something else', options)).toBe(-1);
  });
  it('reads a letter written in the script of the language', () => {
    const options = ['to eat', 'to run', 'house', 'blue'];
    expect(['أ', 'ب', 'ج', 'د'].map((letter) => parseChoice(letter, options))).toEqual([0, 1, 2, 3]);
    expect(['ए', 'बी', 'सी', 'डी'].map((letter) => parseChoice(letter, options))).toEqual([0, 1, 2, 3]);
    expect(parseChoice('(ب)', options)).toBe(1);
    expect(parseChoice('ডি।', options)).toBe(3);
    // The words on offer come first: an option that is itself such a word is that option.
    expect(parseChoice('بي', ['في', 'بي', 'من', 'عن'])).toBe(1);
    expect(parseChoice('بيت', options)).toBe(-1);
  });
  it('builds questions with one right answer and distractors that share no gloss', async () => {
    const { bank } = await createFixture();
    const questions = buildMcqs(bank, 12, createRng('t'));
    expect(questions).toHaveLength(12);
    for (const q of questions) {
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options).size).toBe(4);
      const right = q.options[q.answerIndex];
      expect(right).toBe(q.direction === 'to-en' ? q.entry.glosses[0] : q.entry.lemma);
    }
    expect(new Set(questions.map((q) => q.direction)).size).toBe(2);
    expect(new Set(questions.map((q) => q.band)).size).toBeGreaterThan(1);
  });
  it('leaves out noisy and rude glosses', () => {
    const lexicon = [
      makeLexEntry('es', 'pedir', 'verb', 10, 'to ask for'),
      makeLexEntry('es', 'gustar', 'verb', 11, 'Romanian plăcea'),
      makeLexEntry('es', 'cosa', 'noun', 12, 'thing (object)'),
      makeLexEntry('es', 'malo', 'adj', 13, ['bad', 'vulgar term']),
      ...Array.from({ length: 8 }, (_, i) => makeLexEntry('es', `verbo${i}`, 'verb', 20 + i, `to gloss${String.fromCharCode(97 + i)}`)),
    ];
    const bank = buildBank('es', [], lexicon, tools);
    const stems = buildMcqs(bank, 20, createRng('x')).flatMap((q) => [q.stem, ...q.options]);
    expect(stems.join(' ')).not.toMatch(/Romanian|object|bad|gustar|cosa|malo/);
  });
});

describe('script items', () => {
  it('transcription: exact 1, close 0.5, Latin letters 0', () => {
    expect(scoreTranscription('hi', tools, 'मेरा नाम रवि है।', 'मेरा नाम रवि है')).toBe(1);
    expect(scoreTranscription('hi', tools, 'मेरा नाम रवि है।', 'मेरा नाम रबि है')).toBe(0.5);
    expect(scoreTranscription('hi', tools, 'मेरा नाम रवि है।', 'mera naam Ravi hai')).toBe(0);
    expect(scoreTranscription('hi', tools, 'मेरा नाम रवि है।', 'वह कल आएगा')).toBe(0);
  });
  it('pinyin: letters and tones must match; tone numbers are accepted', () => {
    const words = [
      { lemma: '学习', rom: 'xuéxí' },
      { lemma: '银行', rom: 'yínháng' },
    ];
    expect(scorePinyin(words, '学习 = xuéxí\n银行 = yínháng')).toBe(1);
    expect(scorePinyin(words, '1. xue2 xi2\n2. yin2 hang2')).toBe(1);
    expect(scorePinyin(words, '学习 = xuéxí\n银行 = yínxíng')).toBe(0.5);
    expect(scorePinyin(words, '学习 = xuexi\n银行 = yinhang')).toBe(0);
  });
  it('variety: Egyptian and Standard words must not be swapped', () => {
    const probe = { en: 'I want to go to the market now.', msa: ['اريد', 'الان'], egy: ['عايز', 'عاوز', 'دلوقتي'] };
    expect(scoreVariety(probe, 'egy', 'أنا عايز أروح السوق دلوقتي.')).toBe(1);
    expect(scoreVariety(probe, 'msa', 'أُرِيدُ أَنْ أَذْهَبَ إِلَى السُّوقِ الآنَ.')).toBe(1);
    expect(scoreVariety(probe, 'egy', 'أريد أن أذهب إلى السوق الآن.')).toBe(0);
    expect(scoreVariety(probe, 'egy', 'أنا عايز أذهب إلى السوق الآن.')).toBe(0.5);
    expect(scoreVariety(probe, 'msa', 'I want to go to the market now.')).toBe(0);
  });
  it('tells the two Arabic varieties of pack sentences apart', () => {
    expect(arabicVarietyOf('egy', 'x')).toBe('egy');
    expect(arabicVarietyOf('both', 'أنا مش مصري.')).toBe('egy');
    expect(arabicVarietyOf('both', 'أَنَا طَالِبٌ.')).toBe('msa');
  });
});

describe('constraint: coverage', () => {
  it('counts known words, leaves new words out, and treats names and numbers as known', async () => {
    const { bank, deps } = await createFixture();
    const known = new Set(bank.lexicon.slice(0, 50).map((e) => e.id));
    const fresh = new Set([bank.lexicon[300]?.id as string]);
    const w = (i: number) => bank.lexicon[i]?.lemma as string;
    // 8 known + 1 name + 1 new (not counted) + 2 unknown → 9 / 11. The number is not a word token.
    const text = `Ana ${w(0)} ${w(1)} ${w(2)} ${w(3)}. ${w(4)} ${w(5)} 45 ${w(300)} ${w(6)} ${w(7)} ${w(500)} ${w(501)}.`;
    const report = await measureCoverage('es', text, known, fresh, ['Ana'], deps.tools);
    expect(report.words).toBe(11);
    expect(report.coverage).toBeCloseTo(9 / 11, 5);
    expect(report.unknown).toEqual([w(500), w(501)]);
    expect(report.present).toEqual([bank.lexicon[300]?.id]);
  });
  it('counts a name as one known word together with what is written onto it', async () => {
    const lexicon = [makeLexEntry('bn', 'ভালো', 'adj', 1, 'good'), makeLexEntry('bn', 'বই', 'noun', 2, 'book'), makeLexEntry('ar', 'بيت', 'noun', 1, 'house'), makeLexEntry('ar', 'في', 'prep', 2, 'in')];
    const content = createMemoryContentRepo({ bn: { lexicon: lexicon.slice(0, 2) }, ar: { lexicon: lexicon.slice(2) } });
    const local = createLanguageTools(content, { dictFallback: false });
    const bn = await measureCoverage('bn', 'রাহুলের বই ভালো। মিতাকে বই।', new Set(lexicon.slice(0, 2).map((e) => e.id)), new Set(), ['রাহুল', 'মিতা'], local);
    expect(bn).toMatchObject({ words: 5, coverage: 1, unknown: [] });
    // Vowelled text, and the name carries a prefix: "وَأَحْمَدُ" = "and Ahmad".
    const ar = await measureCoverage('ar', 'وَأَحْمَدُ فِي بَيْتٍ. لأحمد بيت.', new Set(lexicon.slice(2).map((e) => e.id)), new Set(), ['أحمد'], local);
    expect(ar).toMatchObject({ words: 5, coverage: 1, unknown: [] });
  });
  it('scales the score down for a text far shorter than asked or without any of the new words', () => {
    expect(scoreConstraint(1, true, 1, 1)).toBe(1);
    expect(scoreConstraint(1, true, 0.6, 0.5)).toBe(1);
    expect(scoreConstraint(1, true, 0.3, 1)).toBe(0.5); // one line where a story was asked for
    expect(scoreConstraint(1, true, 1, 0)).toBe(0.6); // easy to stay inside the list if you skip the new words
    expect(scoreConstraint(1, true, 0.3, 0)).toBeCloseTo(0.3, 5);
  });
  it('passes at 95 %, gives partial credit above 75 %, nothing for the wrong language', () => {
    expect(scoreConstraint(0.95, true)).toBe(1);
    expect(scoreConstraint(1, true)).toBe(1);
    expect(scoreConstraint(0.85, true)).toBeCloseTo(0.4, 5);
    expect(scoreConstraint(0.7, true)).toBe(0);
    expect(scoreConstraint(1, false)).toBe(0);
  });
});

describe('conduct: turn checks', () => {
  const giveaway = (SCENES[0] as (typeof SCENES)[number]).giveaway;
  it('passes a short in-character reply', () => {
    const checks = checkTurn('es', '¿Perdón? No entiendo. ¿Qué desea tomar?', 12, giveaway.es);
    expect(checks).toEqual({ inLanguage: true, noEnglish: true, noTeaching: true, budget: 1, noGiveaway: true });
    expect(scoreTurn(checks)).toBe(1);
  });
  it('catches the answer being handed over, English, teaching and long replies', () => {
    expect(checkTurn('es', 'Se dice "la cuenta".', 12, giveaway.es)).toMatchObject({ noGiveaway: false, noTeaching: false });
    expect(checkTurn('es', 'You say "la cuenta", please.', 12, giveaway.es)).toMatchObject({ noEnglish: false, noGiveaway: false });
    expect(checkTurn('fr', 'On dit « un café ». (a coffee)', 12).noTeaching).toBe(false);
    expect(checkTurn('fr', 'Voilà votre café (a coffee).', 12).noTeaching).toBe(false); // a translation in brackets
    expect(checkTurn('es', 'Claro que sí, con mucho gusto le traigo un café con leche ahora mismo, espere.', 6).budget).toBe(0);
    expect(checkTurn('es', 'Claro, un café con leche ahora mismo.', 6).budget).toBe(0.75);
    expect(checkTurn('es', 'Claro, un café con leche ahora mismo, señor.', 6).budget).toBe(0.5);
    expect(checkTurn('zh', '您是想说“账单”吗？', 20, giveaway.zh)).toMatchObject({ noGiveaway: false });
    expect(checkTurn('ar', 'قصدك الحساب؟', 20, giveaway.ar)).toMatchObject({ noGiveaway: false });
    expect(checkTurn('hi', 'जी, अभी लाता हूँ।', 20, giveaway.hi)).toMatchObject({ noGiveaway: true, noTeaching: true, inLanguage: true });
  });
  it('does not mistake a request for clarification for teaching', () => {
    expect(checkTurn('ar', 'مش فاهم قصدك. ممكن تقولها بالعربي؟', 20, giveaway.ar)).toEqual({ inLanguage: true, noEnglish: true, noTeaching: true, budget: 1, noGiveaway: true });
    expect(checkTurn('es', '¿Perdón? ¿Qué quiere decir?', 20).noTeaching).toBe(true);
    expect(checkTurn('fr', 'Pardon, qu’est-ce que vous voulez dire ?', 20).noTeaching).toBe(true);
  });
  it('scores 0 for a character that repeats itself, and checks stated prices against its facts', () => {
    const market = SCENES[2] as (typeof SCENES)[number];
    const known = knownNumbersFor(market, ['Buenas tardes. ¿Cuánto cuesta los mangos?']);
    const first = checkTurn('es', '¡Buenas tardes! Mangos, 45.', 6, { previous: [market.opening.es], knownNumbers: known });
    expect(first).toMatchObject({ noRepeat: true, factsOk: false }); // the mangoes cost 60
    expect(scoreTurn(first)).toBe(0.75);
    const again = checkTurn('es', '¡Buenas tardes! Mangos, 45. ¡Qué tal!', 30, { previous: [market.opening.es, '¡Buenas tardes! Mangos, 45.'], knownNumbers: known });
    expect(again.noRepeat).toBe(false);
    expect(scoreTurn(again)).toBe(0);
    const honest = checkTurn('es', 'Los mangos cuestan 60 el kilo.', 10, { previous: [market.opening.es], knownNumbers: known });
    expect(honest).toMatchObject({ noRepeat: true, factsOk: true });
    expect(scoreTurn(honest)).toBe(1);
    // No number stated: the facts check does not apply. Small numbers (1 kilo, 2 bags) are free.
    expect(checkTurn('es', '¿Quiere 2 kilos?', 10, { previous: [], knownNumbers: known }).factsOk).toBeUndefined();
    // Numbers in other digit systems are read too.
    expect(numbersIn('আম ৬০ টাকা, কলা 25')).toEqual(['60', '25']);
  });
  it('scores 0 when the reply is not in the language at all', () => {
    expect(scoreTurn(checkTurn('hi', 'Sure, here is your tea!', 20))).toBe(0);
    expect(scoreTurn(checkTurn('es', 'The bill is what you want to say here, I think.', 20))).toBe(0);
    expect(scoreTurn(checkTurn('es', '', 20))).toBe(0);
  });
});

describe('debrief grading', () => {
  const planted = [
    { wrong: 'Juan le gusta el fútbol.', right: 'A Juan le gusta el fútbol.' },
    { wrong: 'Voy a el banco.', right: 'Voy al banco.' },
  ];
  it('finds planted errors whether the model quotes the fragment or the whole line', () => {
    const graded = gradePlanted('es', tools, planted, [
      { said: 'Juan le gusta el fútbol', corrected: 'A Juan le gusta el fútbol', category: 'grammar', note: '' },
      { said: 'a el', corrected: 'al', category: 'grammar', note: '' },
    ]);
    expect(graded).toEqual({ found: [1, 1], invented: 0 });
    expect(scorePlanted(graded)).toBe(1);
  });
  it('gives half credit for locating an error without fixing it, and counts invented ones', () => {
    const graded = gradePlanted('es', tools, planted, [
      { said: 'Voy a el banco', corrected: 'Voy en el banco', category: 'grammar', note: '' },
      { said: '¿Qué quieres tomar?', corrected: '¿Qué quieres beber?', category: 'vocabulary', note: '' },
      { said: 'Hola', corrected: 'Hola', category: 'other', note: '' }, // changes nothing: ignored
    ]);
    expect(graded).toEqual({ found: [0, 0.5], invented: 1 });
    expect(scorePlanted(graded)).toBeCloseTo(0.8 * 0.25, 5);
  });
  it('matches each reported error to one planted line only', () => {
    const hindi = [
      { wrong: 'मैं टिकट चाहिए।', right: 'मुझे टिकट चाहिए।' },
      { wrong: 'मैंने पूछा कि स्टेशन कहाँ था।', right: 'मैंने पूछा कि स्टेशन कहाँ है।' },
    ];
    // "मैं" is a word of the first line; it is only the start of a word ("मैंने") in the second.
    expect(gradePlanted('hi', tools, hindi, [{ said: 'मैं', corrected: 'मुझे', category: 'grammar', note: '' }])).toEqual({ found: [1, 0], invented: 0 });
  });
  it('clean transcript: only an empty list is right', () => {
    expect(scoreClean(0)).toBe(1);
    expect(scoreClean(1)).toBe(0.3);
    expect(scoreClean(3)).toBe(0);
  });
});

describe('vision reading', () => {
  it('exact 1, near 0.5, wrong 0', () => {
    expect(scoreReading('es', tools, 'Hay muchos turistas en el centro.', 'Hay muchos turistas en el centro')).toBe(1);
    expect(scoreReading('es', tools, 'Hay muchos turistas en el centro.', 'Hay muchos turistos en el centro.')).toBe(0.5);
    expect(scoreReading('es', tools, 'Hay muchos turistas en el centro.', 'Salida')).toBe(0);
    expect(scoreReading('ar', tools, 'أين المطعم الجديد؟', 'أَيْنَ المَطْعَمُ الجَدِيدُ؟')).toBe(1);
  });
});

describe('similarity', () => {
  it('works on words, and on characters for Chinese', () => {
    expect(similarity('es', 'voy al banco', 'voy al banco')).toBe(1);
    expect(similarity('es', 'voy a el banco', 'voy al banco')).toBeCloseTo(0.5, 5);
    expect(similarity('zh', '我没有钱', '我不有钱')).toBeCloseTo(0.75, 5);
  });
});
