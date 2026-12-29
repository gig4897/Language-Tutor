/**
 * Every check that splits text into words or matches a word list, in all seven languages:
 * a word is a word in the Unicode sense, a list entry matches whole words only, and "English"
 * means English — not an accented word cut in two, not a name, not a loanword the pack uses.
 */
import { describe, expect, it } from 'vitest';
import type { GrammarPoint, TaskScenario } from '@/contracts/content';
import { vettedPairs } from './bank';
import { SCENES, allowedLatinFor, checkTurn, scoreTurn } from './sections/conduct';
import { createFixture, fixtureGrammar, fixtureTasks } from './testing';
import type { LangCode } from '@/contracts/languages';
import { containsPhrase, countWords, englishLeak, foldForList, isForeignLatin, purityOf } from './text';

describe('English in a Spanish, French or Portuguese line', () => {
  it('never cuts a word at its accent', () => {
    // The author's finds: "andén" → and, "andábamos" → and, "inútil" → in, "noté" → not.
    for (const line of ['El tren sale del andén 3.', 'Andábamos por el centro cuando empezó a llover.', 'Es inútil esperar más.', 'Noté algo raro en la cuenta.', 'Inés notó que el café estaba frío.', 'Aquí está el andén número dos.']) {
      expect(englishLeak('es', line), line).toEqual([]);
    }
    for (const line of ["J'ai noté votre commande.", "C'est l'été, il fait chaud.", 'Le thé est à 4,80 €.', "L'hôtel est près de l'océan.", 'Noël tombe un dimanche cette année.', "Il a canoté sur l'Isère."]) {
      expect(englishLeak('fr', line), line).toEqual([]);
    }
    for (const line of ['A canção é notável.', 'As notícias da Itália são boas.', 'O ofício chegou ontem.', 'Os heróis do país não são poucos.', 'Então, a atenção é tudo.', 'Andávamos sempre pela praia.']) {
      expect(englishLeak('pt', line), line).toEqual([]);
    }
    // The same words written with combining accents (as some keyboards and models send them).
    expect(englishLeak('es', 'El tren sale del ande\u0301n. Es inu\u0301til.')).toEqual([]);
    expect(englishLeak('pt', 'A canc\u0327a\u0303o e\u0301 nota\u0301vel.')).toEqual([]);
  });

  it('still finds English, also behind an elision or inside a contraction', () => {
    expect(englishLeak('es', 'Lo siento. The bill is 45, please.')).toEqual(['the', 'bill', 'is', 'please']);
    expect(englishLeak('fr', "Wait, I can't say that. C'est l'english word.")).toEqual(['can', 'say', 'that', 'english', 'word']);
    expect(englishLeak('pt', "Isso means 'a conta'. Don't worry, it's fine.")).toEqual(['means', "don't", "it's"]);
    // Words that look English and are not: each language's own.
    expect(englishLeak('es', 'No me has dicho que son las tres.')).toEqual([]);
    expect(englishLeak('es', 'Ese can ladra sin parar.')).toEqual([]);
    expect(englishLeak('fr', 'On a pris son or pour une are de terre, sans raison.')).toEqual([]);
    expect(englishLeak('pt', 'Sim, tem pão no forno para as crianças.')).toEqual([]);
    // "Bill" with a capital is somebody's name; "the bill" is English.
    expect(englishLeak('fr', 'Bill vit près de la mer.')).toEqual([]);
    expect(englishLeak('fr', 'Vous voulez the bill ?')).toEqual(['the', 'bill']);
    // What the learner wrote themselves is not held against the tutor.
    expect(englishLeak('es', '¿Quieres un "like"?', new Set(['like']))).toEqual([]);
  });
});

describe('English in a Mandarin, Hindi, Arabic or Bengali line', () => {
  it('is Latin-script English or romanisation — not a name, an initialism or a word the pack uses', () => {
    expect(englishLeak('zh', '您好！您想喝什么？')).toEqual([]);
    expect(englishLeak('hi', 'नमस्ते! आप क्या लेंगे?')).toEqual([]);
    expect(englishLeak('ar', 'أهلاً وسهلاً! تشرب إيه؟')).toEqual([]);
    expect(englishLeak('bn', 'আসুন! কী খাবেন?')).toEqual([]);
    // English, with or without a capital, and the language written in Latin letters
    expect(englishLeak('bn', 'হ্যাঁ, বেরোব তো! guidebook-এ যা লেখা আছে, দেখব। তবে আমার কিছু favourite আছে।')).toEqual(['guidebook-', 'favourite']);
    expect(englishLeak('hi', 'सेकंड क्लास है। (Wait, only second class is left.)')).toEqual(['Wait', 'only', 'second', 'class', 'is', 'left']);
    expect(englishLeak('hi', 'Namaste! aap kya lenge?')).toEqual(['aap', 'kya', 'lenge']);
    expect(englishLeak('zh', 'Tā lìkè jiù láile.')).toEqual(['lìkè', 'jiù', 'láile']);
    expect(englishLeak('ar', 'Yes, أنا من هنا. The train leaves at 3.')).toEqual(['Yes', 'The', 'train', 'leaves', 'at']);
    // names and initialisms are not English
    expect(englishLeak('ar', 'أنا Tēta Fawzia من Port Said.')).toEqual([]);
    expect(englishLeak('bn', 'Deshapriya Park আর Ekdalia Evergreen কিন্তু মাস্ট সি!')).toEqual([]);
    expect(englishLeak('zh', '我们去KTV唱歌吧，用 WeChat 付钱。')).toEqual([]);
    expect(englishLeak('hi', 'चीन की OBOR परियोजना')).toEqual([]);
    // a word the pack itself writes in Latin letters
    expect(englishLeak('zh', '印logo要另外收费吗？')).toEqual(['logo']);
    expect(englishLeak('zh', '印logo要另外收费吗？', new Set(['logo']))).toEqual([]);
    expect(isForeignLatin('paypal')).toBe(true);
    expect(isForeignLatin('paypal', new Set(['paypal']))).toBe(false);
    expect(isForeignLatin('Skype')).toBe(false);
    expect(isForeignLatin('Okay')).toBe(true);
  });

  it('does not count such words against the line being in the language, nor the pack\'s own against its script', () => {
    const own = new Set(['wi-fi', 'dj', 'facebook']);
    // a task phrase of the Mandarin pack: four Latin letters, five characters
    expect(checkTurn('zh', 'Wi-Fi密码是多少？', 30, { allowedLatin: own })).toMatchObject({ inLanguage: true, noEnglish: true });
    expect(scoreTurn(checkTurn('zh', 'Wi-Fi密码是多少？', 30, { allowedLatin: own }))).toBe(1);
    expect(checkTurn('zh', '你在Facebook上有多少朋友？', 30, { allowedLatin: own }).inLanguage).toBe(true);
    // without the pack's word list it is a lower-case Latin word like any other
    expect(checkTurn('zh', '印logo要另外收费吗？', 30).noEnglish).toBe(false);
    // a romanised name does not make a line "not Arabic"; a line of English still is not Arabic
    expect(checkTurn('ar', 'أنا Tēta Fawzia.', 30).inLanguage).toBe(true);
    expect(checkTurn('ar', 'Only second class is left, so I can say that.', 30).inLanguage).toBe(false);
    // script purity: the pack's own Latin-script words are how the language writes them; a romanised name is still a mixture
    expect(purityOf('zh', '他是一个 DJ 。', own)).toEqual([{ clean: true }]);
    expect(purityOf('zh', '他是一个 DJ 。')[0]?.clean).toBe(false);
    expect(purityOf('ar', 'أنا Tēta Fawzia.', own)[0]?.clean).toBe(false);
    // a capital letter on its own is a label or part of a word (T恤), not a slip into another script
    expect(purityOf('zh', 'A：你累吗？ B：不累。')).toEqual([{ clean: true }]);
    expect(purityOf('zh', '我买了一件T恤。')).toEqual([{ clean: true }]);
    expect(purityOf('zh', '我买了一件 shirt。')[0]?.clean).toBe(false);
    expect(purityOf('es', 'Hola.')).toEqual([]);
  });

  it('takes names from the task, never English from its description or from the learner\'s English line', () => {
    const task: TaskScenario = {
      ...(fixtureTasks('bn')[0] as TaskScenario),
      setting: { country: 'IN', place: 'A puja pandal near Deshapriya Park, Kolkata', scene: 'It is the eighth night. The guidebook lists forty pandals. Your friend Rina meets you at the gate.' },
      tutorRole: 'Rina, a friend who grew up in south Kolkata',
      learnerRole: 'A visitor',
      tutorFacts: ['The Ekdalia Evergreen pandal closes at 2 am', 'Rain is forecast from midnight'],
      usefulChunks: [{ text: 'WiFi আছে?', en: 'Is there WiFi?' }],
    };
    const allowed = allowedLatinFor(new Set(['dna']), task, ['আমি Howrah থেকে এসেছি।']);
    for (const name of ['deshapriya', 'park', 'kolkata', 'rina', 'ekdalia', 'evergreen', 'wifi', 'howrah', 'dna']) expect(allowed.has(name), name).toBe(true);
    // sentence-opening words and everyday English are not names
    for (const word of ['the', 'it', 'your', 'rain', 'a', 'guidebook', 'friend', 'visitor']) expect(allowed.has(word), word).toBe(false);
    expect(englishLeak('bn', 'Deshapriya Park-এ চলো, Rina অপেক্ষা করছে। guidebook-এ আছে।', allowed)).toEqual(['guidebook-']);
  });
});

describe('"the tutor handed the word over" matches whole words in every script', () => {
  const gave = (scene: string, lang: 'hi' | 'bn' | 'zh' | 'fr' | 'ar' | 'es' | 'pt', line: string) => {
    const s = SCENES.find((x) => x.key === scene) as (typeof SCENES)[number];
    return checkTurn(lang, line, 40, { giveaway: s.giveaway[lang] }).noGiveaway === false;
  };
  it('Hindi and Bengali', () => {
    expect(gave('cafe', 'hi', 'बिल? आप 30 रुपये दीजिए।')).toBe(true);
    expect(gave('cafe', 'hi', 'आपका बिल ३० रुपये है।')).toBe(true);
    // बिलकुल / बिल्कुल ("absolutely") begin with the letters of बिल
    expect(gave('cafe', 'hi', 'बिलकुल! अभी लाता हूँ।')).toBe(false);
    expect(gave('cafe', 'hi', 'जी, बिल्कुल। और कुछ चाहिए?')).toBe(false);
    expect(gave('cafe', 'bn', 'বিল? বিলটা এক্ষুনি দিচ্ছি।')).toBe(true);
    expect(gave('cafe', 'bn', 'বিলের কথা বলছেন?')).toBe(true);
    // বিলম্ব ("delay"), অবিলম্বে ("at once")
    expect(gave('cafe', 'bn', 'একটু বিলম্ব হবে, দুঃখিত।')).toBe(false);
    expect(gave('cafe', 'bn', 'অবিলম্বে দিচ্ছি।')).toBe(false);
    expect(gave('ticket', 'hi', 'खिड़की वाली सीट चाहिए?')).toBe(true);
    expect(gave('market', 'bn', 'সস্তা ফল চান?')).toBe(true);
  });
  it('Mandarin, French and Arabic', () => {
    expect(gave('ticket', 'zh', '您要靠窗的座位吗？')).toBe(true);
    expect(gave('ticket', 'zh', '您要窗边的吗？')).toBe(true);
    // 窗口: the ticket window the clerk sits at
    expect(gave('ticket', 'zh', '请到三号窗口付款。')).toBe(false);
    expect(gave('cafe', 'fr', "Vous voulez l'addition ?")).toBe(true);
    expect(gave('cafe', 'fr', "Vous voulez la note, c'est ça ?")).toBe(true);
    // "je note": I am writing it down
    expect(gave('cafe', 'fr', 'Très bien, je note : un café crème.')).toBe(false);
    expect(gave('cafe', 'ar', 'عايز الحساب؟')).toBe(true);
    expect(gave('cafe', 'es', '¿Quiere la cuenta?')).toBe(true);
    expect(gave('cafe', 'es', 'Se lo descuento ahora mismo.')).toBe(false);
    expect(gave('cafe', 'pt', 'Quer a conta?')).toBe(true);
    expect(gave('cafe', 'pt', 'Eu desconto dois reais.')).toBe(false);
  });
});

describe('counting words', () => {
  it('counts a word once, whatever is written on or inside it', () => {
    expect(countWords('es', 'El tren sale del andén número 3.')).toBe(7);
    expect(countWords('fr', "Je voudrais l'addition, s'il vous plaît. Peut-être demain ?")).toBe(8);
    expect(countWords('pt', 'Dá-me a conta, por favor.')).toBe(5);
    expect(countWords('hi', 'मुझे एक चाय चाहिए।')).toBe(4);
    expect(countWords('ar', 'أُرِيدُ قَهْوَةً مِنْ فَضْلِكَ')).toBe(4);
    // Bengali conjuncts written with a zero-width joiner or non-joiner are one word each
    expect(countWords('bn', 'র\u200D্যাব অফিসে যাবো।')).toBe(3);
    expect(countWords('bn', 'আমি বাং\u200Cলা শিখছি।')).toBe(3);
    expect(countWords('hi', 'क्\u200Dया आप ठीक हैं?')).toBe(4);
    expect(countWords('zh', '您好！您想喝什么？')).toBe(7);
    expect(countWords('zh', 'Wi-Fi密码是多少？')).toBe(6);
  });
});

describe('matching a word list (goodbyes, opinion markers)', () => {
  // The language tools' normal form is the same function for every language: one instance will do.
  const toolsOf = async () => (await createFixture('es')).deps.tools;

  it('ignores case, punctuation and — where they are accents — accents', async () => {
    const tools = await toolsOf();
    const has = (lang: LangCode, text: string, phrase: string) => containsPhrase(lang, text, phrase, tools);
    expect(has('fr', 'A bientôt !', 'à bientôt')).toBe(true);
    expect(has('fr', 'Merci, À BIENTÔT.', 'à bientôt')).toBe(true);
    expect(has('fr', 'A bientot', 'À bientôt')).toBe(true);
    expect(has('fr', 'D’accord, bonne soirée !', 'bonne soirée')).toBe(true);
    expect(has('fr', "Franchement, ca m'enerve.", "ça m'énerve")).toBe(true);
    expect(has('es', '¡Adios! Hasta mañana.', 'adiós')).toBe(true);
    expect(has('pt', 'Ate logo, tchau!', 'até logo')).toBe(true);
    expect(has('pt', 'Até!', 'até')).toBe(true);
    expect(has('fr', 'Bonne soirée à vous deux, cœur sur vous.', 'coeur')).toBe(true);
    // whole words only
    expect(has('fr', 'Mes salutations à votre mère.', 'salut')).toBe(false);
    expect(has('es', 'Adiosito no es una palabra.', 'adiós')).toBe(false);
    expect(has('fr', 'Je pensais venir.', 'je pense')).toBe(false);
    // Chinese has no spaces to match on
    expect(has('zh', '好的，再见！', '再见')).toBe(true);
    expect(has('zh', '我觉得不行。', '我觉得')).toBe(true);
    expect(foldForList('fr', '  L’Été, c’est ÇA !  ', tools)).toBe('l ete c est ca');
  });

  it('Hindi: the spellings that are all correct are one word', async () => {
    const tools = await toolsOf();
    const has = (text: string, phrase: string) => containsPhrase('hi', text, phrase, tools);
    expect(has('फिर मिलेंगे!', 'फिर मिलेंगे')).toBe(true);
    // nukta on the borrowed sounds: ज़ / ज, फ़ / फ, ख़ / ख — typed as one character or as letter + dot
    expect(has('ज़रूर, फिर मिलते हैं।', 'जरूर')).toBe(true);
    expect(has('जरूर आइए।', 'ज़रूर')).toBe(true);
    expect(has('\u095B\u0930\u0942\u0930 आइए।', 'ज\u093Cरूर')).toBe(true); // U+095B is ज़ as one character
    expect(has('शुक्रिया, ख़ुदा हाफ़िज़!', 'खुदा हाफिज')).toBe(true);
    expect(has('साफ़ बात है।', 'साफ बात')).toBe(true);
    // chandrabindu and anusvara: हूँ / हूं, मैं, जाएँगे / जाएंगे
    expect(has('मैं सोचता हूं कि यह ठीक है।', 'मैं सोचता हूँ')).toBe(true);
    expect(has('हां, मुझे लगता है।', 'हाँ')).toBe(true);
    // ए / ये and ई / यी forms: लिए / लिये, चाहिए / चाहिये, गए / गये, आइए / आइये
    expect(has('आपके लिये शुभकामनाएं!', 'आपके लिए शुभकामनाएँ')).toBe(true);
    expect(has('फिर आइये।', 'फिर आइए')).toBe(true);
    expect(has('मेरे हिसाब से यही चाहिये।', 'चाहिए')).toBe(true);
    // a half nasal and anusvara: हिन्दी / हिंदी
    expect(has('हिन्दी में बात करेंगे।', 'हिंदी में')).toBe(true);
    // what is another word stays another word: the vowel signs are the word, and ड़ is not ड
    expect(has('फर मलग', 'फिर मिलेंगे')).toBe(false);
    expect(has('वह पेड़ है।', 'पेड')).toBe(false);
    expect(has('नमस्कार!', 'नमस्ते')).toBe(false);
    expect(has('मिलेंगे नहीं।', 'फिर मिलेंगे')).toBe(false);
  });

  it('Bengali: composed and decomposed letters, ঙ / ং and final ও / ো are one spelling', async () => {
    const tools = await toolsOf();
    const has = (text: string, phrase: string) => containsPhrase('bn', text, phrase, tools);
    expect(has('আবার দেখা হবে।', 'আবার দেখা হবে')).toBe(true);
    // য় ড় ঢ় as one character (U+09DF, U+09DC, U+09DD) or as letter + dot
    expect(has('বিদা\u09DF, ভালো থাকবেন।', 'বিদা\u09AF\u09BC')).toBe(true);
    expect(has('বিদা\u09AF\u09BC!', 'বিদা\u09DF')).toBe(true);
    expect(has('আমার মনে হ\u09DF এটা ঠিক।', 'আমার মনে হ\u09AF\u09BC')).toBe(true);
    expect(has('বা\u09DC\u09BF যান।', 'বা\u09A1\u09BC\u09BF')).toBe(true);
    // ো as one sign or as its two halves
    expect(has('ভাল\u09C7\u09BE থেকো।', 'ভাল\u09CB থেকো')).toBe(true);
    // ঙ / ং, final ও / ো
    expect(has('বাঙলা ভালো লাগে।', 'বাংলা')).toBe(true);
    expect(has('আরও কথা হবে।', 'আরো কথা হবে')).toBe(true);
    // the ো that verb endings may carry: করব / করবো
    expect(has('পরে কথা বলবো।', 'পরে কথা বলব')).toBe(true);
    // a joiner inside a word does not make another word
    expect(has('র\u200D্যাব অফিসে দেখা হবে।', 'র্যাব')).toBe(true);
    // other words stay other words
    expect(has('আবর দখ হব', 'আবার দেখা হবে')).toBe(false);
    expect(has('আসি তাহলে।', 'আসছি')).toBe(false);
  });

  it('Arabic: vowel signs, tatweel, the forms of alif, final ى and ة do not matter', async () => {
    const tools = await toolsOf();
    const has = (text: string, phrase: string) => containsPhrase('ar', text, phrase, tools);
    expect(has('مَعَ السَّلَامَةِ يا أستاذ', 'مع السلامة')).toBe(true);
    expect(has('مع الســـلامة!', 'مع السلامة')).toBe(true); // tatweel
    expect(has('إلى اللقاء!', 'الى اللقاء')).toBe(true);
    expect(has('الي اللقاء', 'إلى اللقاء')).toBe(true); // final ى written ي, as in Egypt
    expect(has('أشوفك بكره', 'اشوفك بكرة')).toBe(true); // ة / ه
    expect(has('آسف، في رأيي لأ.', 'في رايي')).toBe(true);
    expect(has('مع السلام', 'مع السلامة')).toBe(false);
  });

  it('Arabic: a proclitic on the first word of a phrase is still the phrase', async () => {
    const tools = await toolsOf();
    const has = (text: string, phrase: string) => containsPhrase('ar', text, phrase, tools);
    // و / ف
    expect(has('تمام، وأشوفك بكرة إن شاء الله.', 'أشوفك')).toBe(true);
    expect(has('فأشوفك بعدين.', 'أشوفك')).toBe(true);
    expect(has('شكراً، ومع السلامة.', 'مع السلامة')).toBe(true);
    expect(has('وأعتقد إن ده صح.', 'أعتقد')).toBe(true);
    // ب / ل, alone or after و / ف
    expect(has('برأيي الشغل من البيت أحسن.', 'رأيي')).toBe(true);
    expect(has('وبرأيي كمان.', 'رأيي')).toBe(true);
    expect(has('وبالسلامة يا رب.', 'السلامة')).toBe(true);
    // the article, and لـ written onto it (للقاء)
    expect(has('تصبح على الخير.', 'على خير')).toBe(false); // only the FIRST word may take one
    expect(has('والسلامة عليكم.', 'سلامة')).toBe(true);
    expect(has('إلى اللقاء.', 'لقاء')).toBe(true);
    expect(has('شكراً للقاء الجميل.', 'اللقاء الجميل')).toBe(true);
    // not on a word of fewer than three letters: ولا is not لا, بمن is not من
    expect(has('ولا يهمك.', 'لا')).toBe(false);
    expect(has('لا، شكراً.', 'لا')).toBe(true);
    // and never in the middle or at the end of a word
    expect(has('مأشوفكش تاني.', 'أشوفك')).toBe(false);
    expect(has('أشوفكم بكرة.', 'أشوفك')).toBe(false);
    // other languages take no proclitics
    expect(containsPhrase('fr', "L'aurevoir fut bref.", 'aurevoir', tools)).toBe(true); // an elision is a word break, not a proclitic
    expect(containsPhrase('es', 'Yadiós.', 'adiós', tools)).toBe(false);
  });
});

describe('the pack\'s mistakes that can be planted', () => {
  it('cuts the romanisation after a dash, and leaves out pairs that only differ in how they are read', async () => {
    const { deps } = await createFixture('ar');
    const point: GrammarPoint = {
      ...(fixtureGrammar('ar')[0] as GrammarPoint),
      id: 'gram:ar:test',
      cefr: 'A1',
      commonErrors: [
        { wrong: 'عايز أن أروح — ʿāyiz an arūḥ', right: 'عايز أروح — ʿāyiz arūḥ', note: 'No أن after عايز.' },
        // the same letters: only the romanisation differs
        { wrong: 'محطة المترو — maḥaṭṭa il-mitro', right: 'محطة المترو — maḥaṭṭit il-mitro', note: 'Read with -it.' },
        // the same letters: only a vowel sign differs
        { wrong: 'فِي البَيْتُ', right: 'فِي البَيْتِ', note: 'Genitive after a preposition.' },
        { wrong: 'أنا عايز شاي — ana ʿāyiz shāy (said by a woman)', right: 'أنا عايزة شاي — ana ʿayza shāy', note: 'Feminine.' },
        { wrong: 'فين إنت ساكن؟', right: 'إنت ساكن فين؟', note: 'Held back for review.' },
      ],
    };
    expect(vettedPairs('ar', [point], deps.tools)).toEqual([{ pointId: 'gram:ar:test', cefr: 'A1', wrong: 'عايز أن أروح', right: 'عايز أروح' }]);
    // Latin-script languages have no such tail to cut
    const es = await createFixture('es');
    const esPoint = fixtureGrammar('es')[0] as GrammarPoint;
    expect(vettedPairs('es', [esPoint], es.deps.tools).map((p) => p.wrong)).toEqual(esPoint.commonErrors.map((e) => e.wrong));
  });
});
