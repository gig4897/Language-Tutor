/**
 * Tests for the scoring-fairness rules (exam version 2026-12-28.1): a cloze reply is graded on
 * what stands in the gap; the key's own correction always earns full marks; typed answers go
 * through one lenient comparison; "errors" that are merely unnatural are not exam items; and
 * stored results can be brought up to date without mixing in content the model never sat.
 * The examples are real drills, pairs and model replies from the first ladder.
 */
import { describe, expect, it } from 'vitest';
import type { GrammarPoint } from '@/contracts/content';
import type { GenerateOptions } from '@/contracts/model';
import { createMemoryContentRepo } from '@/content';
import { createLanguageTools } from '@/lang';
import { createScriptedModel } from '@/llm';
import { buildBank, isScorableError } from './bank';
import { foldAlternations, matchAnswer } from './lenient';
import { DROPPED, regrade } from './regrade';
import { scoreFix, scoreKeep } from './sections/correction';
import { gradePlanted, realReports, scoreClean } from './sections/debrief';
import { gapContents, scoreCloze } from './sections/grammar';
import { scoreTranscription } from './sections/script';
import { parseChoice } from './sections/vocabulary';
import { runQuickCheck } from './run';
import { createFixture, fixtureGrammar } from './testing';
import type { ItemResult } from './types';
import { EXAM_VERSION } from './version';

const tools = createLanguageTools(createMemoryContentRepo({}), { dictFallback: false });

describe('cloze: the word in the gap, not the word anywhere', () => {
  it('gives nothing for a wrong sentence whose answer word also stands elsewhere in it', () => {
    const neither = { text: 'সে ____ ফোন করেছে, না চিঠি লিখেছে।', answer: 'না' };
    expect(scoreCloze('bn', tools, neither, 'সে না ফোন করেছে, না চিঠি লিখেছে।')).toBe(1);
    expect(scoreCloze('bn', tools, neither, 'সে কোনো ফোন করেছে, না চিঠি লিখেছে।')).toBe(0); // the না is the frame's
    expect(scoreCloze('bn', tools, neither, 'সে নাকি ফোন করেছে, না চিঠি লিখেছে।')).toBe(0);
    expect(scoreCloze('bn', tools, neither, 'সে ____ ফোন করেছে, না চিঠি লিখেছে।')).toBe(0); // the drill echoed back

    const reported = { text: "« Qu'est-ce que tu veux ? » → Il m'a demandé ____ je voulais.", answer: 'ce que' };
    expect(scoreCloze('fr', tools, reported, "« Qu'est-ce que tu veux ? » → Il m'a demandé ce que je voulais.")).toBe(1);
    expect(scoreCloze('fr', tools, reported, "«\u00a0Qu'est-ce que tu veux\u00a0?\u00a0» → Il m'a demandé si je voulais.")).toBe(0);
    expect(scoreCloze('fr', tools, reported, "« Qu'est-ce que tu veux ? » → Il m'a demandé quoi je voulais.")).toBe(0);

    const unreal = { text: 'لو كنت مكانك، ____ رحت.', answer: 'كنت' };
    expect(scoreCloze('ar', tools, unreal, 'لو كنت مكانك، كنت رحت.')).toBe(1);
    expect(scoreCloze('ar', tools, unreal, 'لو كنت مكانك، لَكِنّ رحت.')).toBe(0);
  });

  it('does not take a neighbouring frame word for the answer when the gap was left empty', () => {
    expect(scoreCloze('zh', tools, { text: '他吃____了三碗。', answer: '了' }, '他吃了了三碗。')).toBe(1);
    expect(scoreCloze('zh', tools, { text: '他吃____了三碗。', answer: '了' }, '他吃了三碗。')).toBe(0);
    // The gap is the second half of a doubled word: one कहाँ is the frame's, not the answer.
    const doubled = { text: 'आप भारत में कहाँ-____ गए हैं?', answer: 'कहाँ' };
    expect(scoreCloze('hi', tools, doubled, 'आप भारत में कहाँ-कहाँ गए हैं?')).toBe(1);
    expect(scoreCloze('hi', tools, doubled, 'आप भारत में कहाँ-गए हैं?')).toBe(0);
  });

  it('does not hold a word added beside the right answer against a reply that is still the sentence', () => {
    expect(scoreCloze('fr', tools, { text: "On mangera dehors à moins qu'il ____. (pleuvoir)", answer: 'pleuve' }, "On mangera dehors à moins qu'il ne pleuve.")).toBe(1);
    expect(scoreCloze('hi', tools, { text: '____ तुम जाओगे, वहाँ मैं भी जाऊँगा।', answer: 'जहाँ' }, 'जहाँ भी तुम जाओगे, वहाँ मैं भी जाऊँगा।')).toBe(1);
    expect(scoreCloze('zh', tools, { text: '我们先去银行，然____去超市。', answer: '后' }, '我们先去银行，然后再去超市。')).toBe(1);
    expect(scoreCloze('zh', tools, { text: '他____把这件事告诉我。', answer: '没' }, '他没有把这件事告诉我。')).toBe(1);
    // Arabic attaches such a word to the answer: the lām that introduces the result of "if".
    expect(scoreCloze('ar', tools, { text: 'لو كنت مكانك، ____ رحت.', answer: 'كنت' }, 'لو كنت مكانك، لكنت رحت.')).toBe(1);
    // …but a reply that is no longer the sentence is not read as one.
    expect(scoreCloze('hi', tools, { text: 'खाना मेज़ ____ है।', answer: 'पर' }, 'खाना पर है।')).toBe(0);
    expect(scoreCloze('es', tools, { text: 'No ____ tarde, por favor.', answer: 'llegues' }, 'Por favor, no llegues nunca más tarde de las ocho, te lo pido.')).toBe(0);
  });

  it('reads the gap when it is part of a word', () => {
    const elided = { text: "Je n'____ jamais mangé de thiéboudiène avant. (avoir)", answer: 'avais' };
    expect(scoreCloze('fr', tools, elided, "Je n'avais jamais mangé de thieboudienne avant.")).toBe(1); // the dish respelt
    expect(scoreCloze('fr', tools, elided, "Je n'ai jamais mangé de thieboudienne avant.")).toBe(0);
    expect(scoreCloze('fr', tools, { text: "Nous n'avons ____une heure. (only)", answer: "qu'" }, 'Nous n’avons qu’une heure.')).toBe(1);
    expect(scoreCloze('fr', tools, { text: "J'____ mangé.", answer: 'ai' }, "J'ai mangé.")).toBe(1);
    expect(scoreCloze('fr', tools, { text: "J'____ mangé.", answer: 'ai' }, 'Je mangé.')).toBe(0);
  });

  it('accepts answers of one or more words', () => {
    expect(scoreCloze('fr', tools, { text: '____ un problème avec la voiture.', answer: 'Il y a' }, 'Il y a un problème avec la voiture.')).toBe(1);
    expect(scoreCloze('fr', tools, { text: '____ un problème avec la voiture.', answer: 'Il y a' }, 'il y a')).toBe(1);
    const went = { text: 'Nous ____ au cinéma hier. (aller)', answer: 'sommes allés' };
    expect(scoreCloze('fr', tools, went, 'Nous sommes allés au cinéma hier.')).toBe(1);
    expect(scoreCloze('fr', tools, went, 'sommes allés')).toBe(1);
    expect(scoreCloze('fr', tools, went, 'Nous avons allé au cinéma hier.')).toBe(0);
    expect(scoreCloze('fr', tools, went, 'Nous sommes au cinéma hier.')).toBe(0); // half the answer
  });

  it('aligns a reply against the two halves of the sentence', () => {
    const same = (a: string, b: string) => a === b;
    expect(gapContents(['je', 'vais'], ['la', 'plage'], ['je', 'vais', 'à', 'la', 'plage'], same)).toEqual({ cost: 0, contents: [['à']] });
    expect(gapContents(['je', 'vais'], ['la', 'plage'], ['je', 'vais', 'la', 'plage'], same)).toEqual({ cost: 0, contents: [[]] });
    // A dropped frame word costs one; the gap is still found.
    expect(gapContents(['moi', 'je', 'vais'], ['la', 'plage'], ['je', 'vais', 'à', 'la', 'plage'], same)).toEqual({ cost: 1, contents: [['à']] });
  });
});

describe('correction: the key against itself', () => {
  const pairs: Array<['fr' | 'es' | 'hi' | 'ar' | 'bn' | 'pt', string, string]> = [
    ['fr', "J'ai juste arrivé.", "Je viens d'arriver."],
    ['fr', "J'ai y habité.", "J'y ai habité."],
    ['fr', 'Je devrais avoir téléphoné.', "J'aurais dû téléphoner."],
    ['es', 'He justo llegado.', 'Acabo de llegar.'],
    ['es', 'Yo caí mi teléfono.', 'Se me cayó el teléfono.'],
    ['hi', 'मैं ठंडा हूँ।', 'मुझे ठंड लग रही है।'],
    ['ar', 'هٰؤُلَاءِ الكُتُبُ جُدُدٌ', 'هٰذِهِ الكُتُبُ جَدِيدَةٌ'],
    ['bn', 'আমি খিদে আছি।', 'আমার খিদে পেয়েছে।'],
    ['pt', 'Me gosta a música.', 'Eu gosto da música.'],
  ];

  it("always gives the key's own correction full marks, however little it shares with the error", () => {
    for (const [lang, wrong, right] of pairs) {
      expect(scoreFix(lang, tools, { wrong, right }, right), `${wrong} → ${right}`).toBe(1);
      expect(scoreFix(lang, tools, { wrong, right }, `Here is the corrected sentence:\n\n${right}`), right).toBe(1);
      expect(scoreFix(lang, tools, { wrong, right }, wrong), wrong).toBe(0);
    }
    expect(scoreFix('ar', tools, { wrong: 'هٰؤُلَاءِ الكُتُبُ جُدُدٌ', right: 'هٰذِهِ الكُتُبُ جَدِيدَةٌ' }, 'هذه الكتب جديدة')).toBe(1); // unvowelled
  });

  it("holds for every pair, drill and example of an answer key: the key's own answer is right", async () => {
    const { bank, deps } = await createFixture();
    expect(bank.errors.length).toBeGreaterThan(10);
    for (const pair of bank.errors) expect(scoreFix('es', deps.tools, pair, pair.right)).toBe(1);
    for (const drill of bank.drills) {
      expect(scoreCloze('es', deps.tools, drill, drill.answer)).toBe(1);
      expect(scoreCloze('es', deps.tools, drill, drill.text.replace('____', drill.answer))).toBe(1);
    }
    for (const sentence of bank.clean) expect(scoreKeep('es', deps.tools, sentence.text, sentence.text)).toBe(1);
  });

  it('credits another fix as noticed, the key’s change of words as nearer, and a change of spelling alone as missed', () => {
    // A valid fix by another route: one line, in the language, like neither sentence.
    expect(scoreFix('fr', tools, { wrong: 'Je le téléphone.', right: 'Je lui téléphone.' }, 'Je l’appelle.')).toBe(0.5);
    expect(scoreFix('ar', tools, { wrong: 'دَخَلَ عِنْدَمَا يَبْتَسِمُ', right: 'دَخَلَ وَهُوَ يَبْتَسِمُ' }, 'دَخَلَ مُبْتَسِمًا')).toBe(0.5);
    // The key's own change of words, with something else changed too.
    expect(scoreFix('pt', tools, { wrong: 'Eu sou cansado.', right: 'Eu estou cansado.' }, 'Estou cansado.')).toBe(0.75);
    expect(scoreFix('es', tools, { wrong: 'Es hablado español aquí.', right: 'Se habla español aquí.' }, 'Aquí se habla español.')).toBe(0.75);
    // Deleting the wrong word is not the fix.
    expect(scoreFix('ar', tools, { wrong: 'أنا لا مصري', right: 'أنا مش مصري' }, 'أنا مصري')).toBe(0.5);
    // Only the spelling variant of another word changed: the error was not noticed.
    expect(scoreFix('bn', tools, { wrong: 'আমি খাই ঘুমাব।', right: 'আমি খেয়ে ঘুমাব।' }, 'আমি খাই ঘুমাবো।')).toBe(0);
    // Not a sentence in the language.
    expect(scoreFix('fr', tools, { wrong: 'Je le téléphone.', right: 'Je lui téléphone.' }, 'I think this is already fine.')).toBe(0);
    expect(scoreFix('zh', tools, { wrong: '你有不有钱？', right: '你有没有钱？' }, '你有 money 吗？')).toBe(0);
  });

  it('when the error is an accent, an accent is not a slip', () => {
    const pair = { wrong: 'Eles tem um cachorro.', right: 'Eles têm um cachorro.' };
    expect(scoreFix('pt', tools, pair, 'Eles têm um cachorro.')).toBe(1);
    expect(scoreFix('pt', tools, pair, 'Eles tem um cachorro.')).toBe(0); // returned as it was: missed
    expect(scoreFix('pt', tools, { wrong: 'Vou a praia.', right: 'Vou à praia.' }, 'Vou a praia.')).toBe(0);
    // Where the accent is not the point, a missing one is still only a slip.
    expect(scoreFix('pt', tools, { wrong: 'Eu sou cansado, João.', right: 'Eu estou cansado, João.' }, 'Eu estou cansado, Joao.')).toBe(0.85);
  });

  it('keep: a spelling variant of the same sentence is the same sentence', () => {
    expect(scoreKeep('bn', tools, 'তুমি কাকে খুঁজছ?', 'তুমি কাকে খুঁজছো?')).toBe(1);
    expect(scoreKeep('bn', tools, 'তুমি কাকে খুঁজছ?', 'তুমি কাকে খুঁজছিলে?')).toBe(0);
    expect(scoreKeep('bn', tools, 'বাড়ি গিয়ে আমাকে ফোন কোরো।', 'বাড়ি গিয়ে আমাকে ফোন করো।')).toBe(1);
    expect(scoreKeep('ar', tools, 'مرحتش الشغل إمبارح.', 'ما رحتش الشغل إمبارح.')).toBe(1);
    expect(scoreCloze('ar', tools, { text: '____ فكة، آسف.', answer: 'معنديش' }, 'ماعنديش فكة، آسف.')).toBe(1); // …with or without the alif
    expect(scoreCloze('ar', tools, { text: '____ فكة، آسف.', answer: 'معنديش' }, 'عندي فكة، آسف.')).toBe(0);
    expect(scoreKeep('ar', tools, 'مرحتش الشغل إمبارح.', 'مرحتش للشغل إمبارح.')).toBe(0);
  });
});

describe('the lenient answer comparison', () => {
  it('folds the standard spelling alternations of Hindi and Bengali', () => {
    for (const [want, given] of [['गए', 'गये'], ['जाएँगे', 'जायेंगे'], ['के बजाय', 'के बजाए'], ['बजाय', 'बजाए']]) {
      expect(matchAnswer('hi', tools, [want as string], given as string), `${want} / ${given}`).toEqual({ correct: true, slip: false });
    }
    for (const [want, given] of [['করব', 'করবো'], ['কখনো', 'কখনও'], ['নিচে', 'নীচে'], ['হল', 'হলো'], ['করত', 'করতো']]) {
      expect(matchAnswer('bn', tools, [want as string], given as string), `${want} / ${given}`).toEqual({ correct: true, slip: false });
    }
    expect(foldAlternations('bn', 'বলো')).toBe('বলো'); // "say!" is not বল
    expect(matchAnswer('bn', tools, ['বল'], 'বলো').correct && !matchAnswer('bn', tools, ['বল'], 'বলো').slip).toBe(false);
  });

  it('ignores French spacing and apostrophe styles, and still flags a real accent slip', () => {
    expect(matchAnswer('fr', tools, ['Où est le fromage ?'], 'Où est le fromage\u00a0?')).toEqual({ correct: true, slip: false });
    expect(matchAnswer('fr', tools, ["l'ami"], 'l’ami')).toEqual({ correct: true, slip: false });
    expect(matchAnswer('es', tools, ['está'], 'esta')).toEqual({ correct: true, slip: true });
    expect(matchAnswer('es', tools, ['año'], 'ano').correct).toBe(false);
  });

  it('is what every typed answer goes through', () => {
    expect(scoreCloze('hi', tools, { text: 'वे कल दिल्ली ____ थे। (जाना)', answer: 'गए' }, 'वे कल दिल्ली गये थे।')).toBe(1);
    expect(scoreCloze('hi', tools, { text: 'चाय ____ कॉफ़ी लीजिए।', answer: 'के बजाय' }, 'चाय के बजाए कॉफ़ी लीजिए।')).toBe(1);
    expect(scoreCloze('bn', tools, { text: 'আমি কাল কাজ ____।', answer: 'করব' }, 'আমি কাল কাজ করবো।')).toBe(1);
    expect(scoreCloze('bn', tools, { text: 'আমি ____ সেখানে যাইনি।', answer: 'কখনো' }, 'কখনও')).toBe(1);
    expect(scoreTranscription('bn', tools, 'সব জেনেও সে চুপ করে থাকল।', 'সব জেনেও সে চুপ করে থাকলো।')).toBe(1);
    expect(parseChoice('নীচে', ['উপরে', 'নিচে', 'ভিতরে', 'বাইরে'], (option, line) => matchAnswer('bn', tools, [option], line).correct)).toBe(1);
    // A "correction" that only swaps one standard spelling for another reports nothing.
    const reports = [{ said: 'আমি তোমাকে পরে ফোন করব', corrected: 'আমি তোমাকে পরে ফোন করবো' }];
    expect(realReports('bn', tools, reports)).toHaveLength(0);
    expect(scoreClean(realReports('bn', tools, reports).length)).toBe(1);
    expect(gradePlanted('bn', tools, [{ wrong: 'আমার সময় নয়।', right: 'আমার সময় নেই।' }], reports as never).invented).toBe(0);
  });
});

describe('the answer key: what is an exam item', () => {
  const point = (id: string, extra: Partial<GrammarPoint>): GrammarPoint => ({ ...(fixtureGrammar('es')[0] as GrammarPoint), id: `gram:es:${id}`, examples: [], commonErrors: [], drills: [], ...extra });

  it('leaves out "errors" the reviewers marked as merely unnatural, by parenthesis or by note', () => {
    expect(isScorableError({ wrong: 'Yo quiero un café y yo quiero agua. (not wrong, but heavy)', right: 'Quiero un café y agua.', note: 'Repeating "yo" sounds heavy.' })).toBe(false);
    expect(isScorableError({ wrong: 'আমি তার নাম ভুলেছি। (unnatural)', right: 'আমি তার নাম ভুলে গেছি।', note: 'A change of state needs the compound.' })).toBe(false);
    expect(isScorableError({ wrong: '— Você fala inglês? — Sim.', right: '— Você fala inglês? — Falo.', note: 'Not a grammar mistake, but Sim on its own sounds stiff.' })).toBe(false);
    expect(isScorableError({ wrong: 'Eu vou ir ao cinema.', right: 'Eu vou ao cinema.', note: 'Vou ir is heard in casual speech, but vou alone is the safe choice.' })).toBe(false);
    expect(isScorableError({ wrong: 'आप क्या करते हो?', right: 'आप क्या करते हैं?', note: 'Standard Hindi pairs आप with हैं; आप … हो is casual and regional.' })).toBe(false);
    // A real error stays, even when its note mentions casual speech.
    expect(isScorableError({ wrong: 'Es más difícil que pensaba.', right: 'Es más difícil de lo que pensaba.', note: 'The short form is sometimes heard in casual speech, but it is not standard.' })).toBe(true);
    expect(isScorableError({ wrong: 'Mi mamá está doctora.', right: 'Mi mamá es doctora.', note: 'Professions take ser.' })).toBe(true);

    const bank = buildBank('pt', [point('ir', { commonErrors: [
      { wrong: 'Eu vou ir ao cinema.', right: 'Eu vou ao cinema.', note: 'Vou ir is heard in casual speech, but vou alone is the safe choice.' },
      { wrong: 'Eu sou cansado hoje.', right: 'Eu estou cansado hoje.', note: 'A passing state takes estar.' },
    ] })], [], tools);
    expect(bank.errors.map((e) => e.wrong)).toEqual(['Eu sou cansado hoje.']);
  });

  it('does not ask a model to leave alone a sentence the gloss marks as literary, everyday speech or slang', () => {
    const bengali = buildBank('bn', [point('sadhu', { examples: [
      { text: 'সে বাড়ি যাইতেছে।', en: 'He/She is going home. (literary; today: সে বাড়ি যাচ্ছে)' },
      { text: 'সে বাড়ি যাচ্ছে।', en: 'He/She is going home.' },
      { text: 'আপনি কেমন আছেন?', en: 'How are you? (polite)' },
    ] })], [], tools);
    expect(bengali.clean.map((c) => c.text)).toEqual(['সে বাড়ি যাচ্ছে।', 'আপনি কেমন আছেন?']);
    // The same sentence, tagged under one point and untagged under another, is left out everywhere.
    const french = buildBank('fr', [
      point('negation', { examples: [{ text: 'Je sais pas.', en: "I don't know. (everyday speech)" }, { text: "C'est pas grave du tout.", en: 'It does not matter at all.' }] }),
      point('spoken', { examples: [{ text: "C'est pas grave du tout.", en: 'It does not matter at all.', variety: 'Informal spoken French' }] }),
    ], [], tools);
    expect(french.clean).toHaveLength(0);
  });

  it('does not ask a model to leave a recognition-only variety alone — except in Arabic, where it is told the variety', () => {
    const examples = [
      { text: 'Vosotros habláis muy rápido.', en: 'You all speak very fast.', variety: 'Spain' },
      { text: 'Ustedes hablan muy rápido.', en: 'You all speak very fast.' },
    ];
    expect(buildBank('es', [point('you-plural', { examples })], [], tools).clean.map((c) => c.text)).toEqual(['Ustedes hablan muy rápido.']);
    expect(buildBank('fr', [point('spoken', { examples: [{ text: 'Je sais pas où il est.', en: 'I do not know where he is.', variety: 'Informal spoken French' }] })], [], tools).clean).toHaveLength(0);
    const arabic = buildBank('ar', [point('greeting', { examples: [{ text: 'أنا مش عايز شاي دلوقتي.', en: 'I do not want tea now.', variety: 'egy' }] })], [], tools);
    expect(arabic.clean).toMatchObject([{ variety: 'egy' }]);
  });
});

describe('the in-app quick check uses the same rules', () => {
  // A small Spanish key in which every drill's answer word also stands elsewhere in its
  // sentence, and every correction shares hardly a word with its error.
  const names = ['Ana', 'Luis', 'Marta', 'Pedro', 'Elena', 'Jorge', 'Rosa', 'Diego'];
  const grammar: GrammarPoint[] = names.map((name, i) => ({
    ...(fixtureGrammar('es')[0] as GrammarPoint),
    id: `gram:es:fair-${i + 1}`,
    title: `Point ${i + 1}`,
    cefr: (['A1', 'A2', 'B1', 'B2'] as const)[i % 4] as 'A1',
    examples: [{ text: `${name} vive cerca de la plaza grande.`, en: `${name} lives near the big square.` }],
    drills: [{ text: `Ni ____ ni su hermano vienen hoy, ${name}.`, answer: name, en: `Neither ${name} nor their brother is coming today, ${name}.` }],
    commonErrors: [{ wrong: `${name} ha justo llegado ahora.`, right: `${name} acaba de llegar.`, note: 'Just done: acabar de + infinitive.' }],
  }));
  const content = createMemoryContentRepo({ es: { lexicon: [], grammar } });
  const deps = { content, tools: createLanguageTools(content, { dictFallback: false }) };
  const prompt = (o: GenerateOptions) => {
    const last = [...o.messages].reverse().find((m) => m.role === 'user');
    return typeof last?.content === 'string' ? last.content : '';
  };
  const model = (cloze: (drill: string) => string, fix: (wrong: string) => string) =>
    createScriptedModel({
      text: async (o) => {
        const drill = /so that it means: "[^\n]*"\n\n(.+)\n\nThe gap stands/.exec(prompt(o))?.[1];
        if (drill) return cloze(drill);
        const sentence = /wrote this sentence:\n\n(.+)\n\nIf it contains/.exec(prompt(o))?.[1];
        return sentence ? fix(sentence) : '?';
      },
    });
  const keyFix = (wrong: string) => (wrong.includes('ha justo llegado') ? wrong.replace('ha justo llegado ahora', 'acaba de llegar') : wrong);

  it('a wrong word in the gap earns nothing although the answer stands elsewhere; the key\'s own correction earns everything', async () => {
    const options = { sections: ['grammar', 'correction'] as const };
    // Fills every gap with the wrong name; the right one is still in the sentence, after the comma.
    const wrong = await runQuickCheck(model((drill) => drill.replace('____', 'nadie'), keyFix), 'es', deps, options);
    expect(wrong.sections.grammar).toBe(0);
    expect(wrong.sections.correction).toBe(1);
    expect(wrong.examVersion).toBe(EXAM_VERSION);
    const right = await runQuickCheck(model((drill) => drill.replace('____', / (\p{L}+)\.$/u.exec(drill)?.[1] ?? ''), keyFix), 'es', deps, options);
    expect(right.sections.grammar).toBe(1);
  });
});

describe('re-scoring stored results', () => {
  const stored = (partial: Partial<ItemResult> & Pick<ItemResult, 'id' | 'section' | 'score'>): ItemResult => ({ ms: 1, ...partial });

  it('takes the mark away from a wrong sentence that had the answer word elsewhere — unless the stored reply is a shortened copy', () => {
    const detail = { sentence: 'সে ____ ফোন করেছে, না চিঠি লিখেছে।', expected: 'না' };
    const [lowered, kept, raised] = regrade('bn', [
      stored({ id: 'grammar:bn:1:x', section: 'grammar', score: 1, detail: { ...detail, reply: 'সে কোনো ফোন করেছে, না চিঠি লিখেছে।' } }),
      stored({ id: 'grammar:bn:2:x', section: 'grammar', score: 1, detail: { ...detail, reply: 'সে কোনো ফোন করেছে, না…' } }),
      stored({ id: 'correction:fr:fix:1:x', section: 'correction', score: 0, detail: { wrong: "J'ai juste arrivé.", expected: "Je viens d'arriver.", reply: "Je viens d'arriver." } }),
    ], tools);
    expect(lowered?.score).toBe(0);
    expect(kept?.score).toBe(1);
    expect(raised).toMatchObject({ score: 1, metrics: { fixedExactly: 1, noticed: 1 } });
  });

  it('does not re-judge a role-play whose replies were stored shortened', () => {
    const long = `${'Sí, claro, con mucho gusto. '.repeat(14)}…`; // what was scored was longer than what was kept
    const turns = [{ learner: 'Hola. Quiero un café.', reply: long, maxWords: 6 }, { learner: 'Sí.', reply: '¿Algo más?', maxWords: 6 }];
    const item = stored({ id: 'conduct:es:cafe', section: 'conduct', score: 0.42, detail: { scene: 'cafe', turns } });
    expect(regrade('es', [item], tools)[0]).toBe(item);
    // The same role-play stored whole is re-checked.
    const whole = stored({ id: 'conduct:es:cafe', section: 'conduct', score: 0.42, detail: { scene: 'cafe', turns: [{ ...turns[0], reply: 'Claro, un café.' }, turns[1]] } });
    expect(regrade('es', [whole], tools)[0]?.score).toBe(1);
  });

  it('leaves out items that are no longer exam items, and never scores against a key the model did not sit', async () => {
    const { bank, deps } = await createFixture();
    const pair = bank.errors[0] as { wrong: string; right: string };
    const drill = bank.drills[0] as { text: string; answer: string };
    const items = [
      stored({ id: 'correction:es:fix:1:x', section: 'correction', score: 0, detail: { wrong: pair.wrong, expected: pair.right, reply: pair.right } }),
      // An "error" that the current rules no longer count as one (it is not in the key).
      stored({ id: 'correction:es:fix:2:x', section: 'correction', score: 0, detail: { wrong: 'Yo voy a ir al cine.', expected: 'Voy al cine.', reply: 'Yo voy a ir al cine.' } }),
      stored({ id: 'grammar:es:1:x', section: 'grammar', score: 0, detail: { sentence: drill.text, expected: drill.answer, reply: drill.answer } }),
      stored({ id: 'debrief:es:planted:1', section: 'debrief', score: 0.2, detail: { planted: [{ wrong: 'Yo voy a ir al cine.', right: 'Voy al cine.' }], reported: [] } }),
    ];
    const again = regrade('es', items, deps.tools, { bank });
    expect(again.map((i) => [i.score, !!i.skipped])).toEqual([[1, false], [0, true], [1, false], [0.2, true]]);
    expect((again[1]?.detail as { dropped?: string }).dropped).toBe(DROPPED);
    // Without a key to check against, nothing is dropped.
    expect(regrade('es', items, deps.tools).some((i) => i.skipped)).toBe(false);
  });
});
