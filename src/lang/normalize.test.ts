import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GrammarPoint, ScriptUnit } from '@/contracts/content';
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
  });

  it('unifies the Hindi spellings that are all standard', () => {
    // ये / यी for ए / ई after a vowel, anywhere in the word
    expect(normalizeAnswer('hi', 'जायेंगे')).toBe(normalizeAnswer('hi', 'जाएँगे'));
    expect(normalizeAnswer('hi', 'चाहिये')).toBe(normalizeAnswer('hi', 'चाहिए'));
    expect(normalizeAnswer('hi', 'खायीं')).toBe(normalizeAnswer('hi', 'खाईं'));
    expect(normalizeAnswer('hi', 'गयी')).toBe(normalizeAnswer('hi', 'गई'));
    // a long ī or a glide before a vowel ending
    expect(normalizeAnswer('hi', 'पीओगे')).toBe(normalizeAnswer('hi', 'पियोगे'));
    expect(normalizeAnswer('hi', 'पिओगे')).toBe(normalizeAnswer('hi', 'पियोगे'));
    // the dot of borrowed sounds is optional; the dot of ड़ / ढ़ is not
    expect(normalizeAnswer('hi', 'ज़रूरत')).toBe(normalizeAnswer('hi', 'जरूरत'));
    expect(normalizeAnswer('hi', 'फ़ोन')).toBe(normalizeAnswer('hi', 'फोन'));
    expect(normalizeAnswer('hi', 'लड़का')).not.toBe(normalizeAnswer('hi', 'लडका'));
    // …and none of this turns one word into another
    expect(normalizeAnswer('hi', 'ये')).not.toBe(normalizeAnswer('hi', 'ए'));
  });

  it('ignores the dotted circle that carries a sign, and compares a lone sign or dotted letter as written', () => {
    expect(normalizeAnswer('hi', '◌ा')).toBe('ा');
    expect(normalizeAnswer('bn', '◌া')).toBe('া');
    expect(normalizeAnswer('hi', '◌ँ')).toBe('ँ'); // not folded into ं
    expect(normalizeAnswer('hi', '◌ं')).toBe('ं');
    expect(normalizeAnswer('hi', 'ज़')).toBe('ज़'); // not folded into ज
    expect(normalizeAnswer('hi', 'क◌ा')).toBe('का');
  });

  it('treats no-break and narrow no-break spaces as spaces', () => {
    expect(normalizeAnswer('fr', 'Tu viens\u00A0? Oui\u202F!')).toBe('tu viens oui');
    expect(normalizeAnswer('fr', 'à\u00A0la')).toBe('à la');
    expect(normalizeAnswer('fr', 'il\u202Fy\u00A0a')).toBe('il y a');
    expect(normalizeAnswer('fr', '\u00A0sommes \u00A0 allés\u202F')).toBe('sommes allés');
  });

  it('unifies Bengali encodings and ঙ / ং spellings', () => {
    expect(normalizeAnswer('bn', '\u09DF')).toBe(normalizeAnswer('bn', '\u09AF\u09BC'));
    expect(normalizeAnswer('bn', 'রঙ')).toBe(normalizeAnswer('bn', 'রং'));
    expect(normalizeAnswer('bn', 'বাঙলা')).toBe(normalizeAnswer('bn', 'বাংলা'));
    expect(normalizeAnswer('bn', 'বাঙালি')).toBe('বাঙালি');
    expect(normalizeAnswer('bn', 'কর\u200Cছি।')).toBe('করছি');
    expect(normalizeAnswer('bn', 'কখনও')).toBe(normalizeAnswer('bn', 'কখনো'));
    expect(normalizeAnswer('bn', 'আরও')).toBe(normalizeAnswer('bn', 'আরো'));
    expect(normalizeAnswer('bn', 'নও')).toBe('নও'); // the whole ending, not an added ও
    expect(normalizeAnswer('bn', 'দাও')).toBe('দাও');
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
    [['ज़रूरत'], 'जरूरत', RIGHT], // the dot of a borrowed sound is optional in standard Hindi
    [['लड़का'], 'लडका', SLIP], // …the dot of ड़ is not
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

  describe('real drills', () => {
    const root = resolve(__dirname, '../..');
    const grammar = (lang: LangCode) =>
      JSON.parse(
        readFileSync(resolve(root, `content/${lang}/grammar.json`), 'utf8'),
      ) as GrammarPoint[];
    const points: Partial<Record<LangCode, GrammarPoint[]>> = {};
    /** The drill of a grammar point with this answer — it must exist in the authored content. */
    function drill(lang: LangCode, point: string, answer: string) {
      const all = (points[lang] ??= grammar(lang));
      const found = all
        .find((p) => p.id === `gram:${lang}:${point}`)
        ?.drills.find((d) => d.answer === answer);
      if (!found)
        throw new Error(`content/${lang}/grammar.json has no drill "${answer}" in ${point}`);
      return found;
    }
    /** `[point, answer, typed, verdict]`: the learner types `typed` into that drill's gap. */
    type Case = [point: string, answer: string, typed: string, verdict: typeof RIGHT];
    function drills(lang: LangCode, cases: Case[]) {
      for (const [point, answer, typed, verdict] of cases) {
        it(`${lang} ${point}: ${JSON.stringify(answer)} ← ${JSON.stringify(typed)}`, () => {
          const d = drill(lang, point, answer);
          expect(compareAnswer(lang, [d.answer], typed)).toEqual(verdict);
        });
      }
    }

    // French: elided answers (l', qu'), either apostrophe, any kind of space, several words.
    drills('fr', [
      ['definite-articles', "l'", 'l’', RIGHT],
      ['definite-articles', "l'", "L'", RIGHT],
      ['definite-articles', "l'", "l' ", RIGHT],
      ['definite-articles', "l'", 'le', WRONG],
      ['negation-ne-pas', "n'", 'n’', RIGHT],
      ['negation-ne-pas', "n'", 'ne', WRONG],
      ['question-words', "Qu'", 'qu’', RIGHT],
      ['contractions-a-de', 'à la', 'à la', RIGHT],
      ['contractions-a-de', 'à la', 'à\u00A0la', RIGHT],
      ['contractions-a-de', 'à la', 'À  la', RIGHT],
      ['contractions-a-de', 'à la', 'a la', SLIP],
      ['contractions-a-de', 'à la', 'au', WRONG],
      ['contractions-a-de', "à l'", 'à l’', RIGHT],
      ['contractions-a-de', "à l'", 'à\u202Fl\u02BC', RIGHT],
      ['partitive-articles', "de l'", 'de l’', RIGHT],
      ['partitive-articles', 'de la', 'de\u00A0la', RIGHT],
      ['ce-qui-ce-que', "ce qu'", 'ce qu’', RIGHT],
      ['c-est-vs-il-est', "C'est", 'c’est', RIGHT],
      ['c-est-vs-il-est', 'Il est', 'il\u00A0est', RIGHT],
      ['depuis-pendant-il-y-a', 'il y a', 'Il y a', RIGHT],
      ['depuis-pendant-il-y-a', 'il y a', 'il\u202Fy\u00A0a', RIGHT],
      ['depuis-pendant-il-y-a', 'il y a', 'il y à', SLIP],
      ['imparfait-vs-passe-compose', 'sommes allés', 'sommes allés', RIGHT],
      ['imparfait-vs-passe-compose', 'sommes allés', 'Sommes\u00A0 allés', RIGHT],
      ['imparfait-vs-passe-compose', 'sommes allés', 'sommes alles', SLIP],
      ['imparfait-vs-passe-compose', 'sommes allés', 'sommes allé', CLOSE],
      ['imparfait-vs-passe-compose', 'sommes allés', 'allés', WRONG],
      ['imparfait-vs-passe-compose', 'a frappé', 'a  frappé', RIGHT],
    ]);

    it('fr: a whole sentence matches whatever space stands before ? ! : ;', () => {
      const d = drill('fr', 'definite-articles', "l'");
      expect(d.text).toMatch(/\u00A0\?$/); // the authored text has a no-break space there
      const sentence = d.text.replace(/_+/, d.answer); // "Tu connais l'amie de Paul ?"
      for (const space of ['\u00A0', '\u202F', ' ', '']) {
        const typed = sentence.replace(/\u00A0\?$/, `${space}?`).replace("'", '’');
        expect(compareAnswer('fr', [sentence], typed)).toEqual(RIGHT);
        expect(normalizeAnswer('fr', typed)).toBe("tu connais l'amie de paul");
      }
    });

    // Hindi: spellings that are all standard are the same answer; the everyday ‑के for the
    // conjunctive ‑कर is close; a different word is still wrong.
    drills('hi', [
      ['future', 'जाएँगे', 'जायेंगे', RIGHT],
      ['future', 'जाएँगे', 'जाएंगे', RIGHT],
      ['future', 'पियोगे', 'पीओगे', RIGHT],
      ['future', 'पियोगे', 'पिओगे', RIGHT],
      ['future', 'करूँगी', 'करूंगी', RIGHT],
      ['ko-chahie', 'चाहिए', 'चाहिये', RIGHT],
      ['compound-postpositions', 'लिए', 'लिये', RIGHT],
      ['imperatives', 'दीजिए', 'दीजिये', RIGHT],
      ['imperatives', 'बैठिए', 'बैठिये', RIGHT],
      ['noun-gender', 'नई', 'नयी', RIGHT],
      ['perfective-intransitive', 'आई', 'आयी', RIGHT],
      ['ergative-ne', 'खाईं', 'खायीं', RIGHT],
      ['ergative-ne', 'ख़रीदे', 'खरीदे', RIGHT],
      ['oblique-nouns', 'बग़ीचे', 'बगीचे', RIGHT],
      ['noun-plurals', 'मेज़ें', 'मेजें', RIGHT],
      ['noun-plurals', 'गाड़ियाँ', 'गाड़ियां', RIGHT],
      ['noun-plurals', 'गाड़ियाँ', 'गाडियाँ', SLIP],
      ['hona-present', 'हूँ', 'हूं', RIGHT],
      ['kar-conjunctive', 'खाकर', 'खाके', CLOSE],
      ['kar-conjunctive', 'खाकर', 'खा कर', RIGHT],
      ['kar-conjunctive', 'खाकर', 'खा के', CLOSE],
      ['kar-conjunctive', 'पहुँचकर', 'पहुंचके', CLOSE],
      ['kar-conjunctive', 'लेकर', 'लेके', CLOSE],
      ['kar-conjunctive', 'करके', 'कर के', RIGHT],
      ['kar-conjunctive', 'खाकर', 'खाना', WRONG],
      ['conjunct-verbs', 'कर', 'के', WRONG], // साफ़ कर दीजिए: not a conjunctive, and के is another word
      ['ka-ke-ki', 'के', 'कर', WRONG],
      ['yah-vah', 'ये', 'ए', WRONG],
    ]);

    it('hi: a sign taught with a dotted-circle carrier is matched with or without it', () => {
      const units = JSON.parse(
        readFileSync(resolve(root, 'content/hi/script.json'), 'utf8'),
      ) as ScriptUnit[];
      const carried = units.filter((unit) => unit.symbol.includes('\u25CC'));
      expect(carried.length).toBeGreaterThan(10);
      for (const unit of carried) {
        const bare = unit.symbol.replace(/\u25CC/g, '');
        expect(compareAnswer('hi', [unit.symbol], bare)).toEqual(RIGHT);
        expect(compareAnswer('hi', [bare], unit.symbol)).toEqual(RIGHT);
        expect(normalizeAnswer('hi', unit.symbol)).toBe(bare.normalize('NFC'));
      }
      // …and the signs stay distinct from each other, as do the dotted letters from the plain ones.
      const symbol = (id: string) =>
        units.find((unit) => unit.id === `script:hi:${id}`)?.symbol ?? '';
      expect(compareAnswer('hi', [symbol('chandrabindu')], symbol('anusvara'))).toEqual(WRONG);
      expect(compareAnswer('hi', [symbol('chandrabindu')], 'ं')).toEqual(WRONG);
      expect(compareAnswer('hi', [symbol('sign-i')], symbol('sign-ii'))).toEqual(WRONG);
      expect(compareAnswer('hi', [symbol('za')], 'ज')).toEqual(WRONG);
      expect(compareAnswer('hi', [symbol('za')], 'ज़')).toEqual(RIGHT);
      expect(compareAnswer('hi', [symbol('rra')], 'ड')).toEqual(WRONG);
    });

    // Bengali: the final ো that standard spelling leaves off verb endings is accepted either
    // way (and flagged, since the drills teach the standard spelling); real ো endings are kept.
    drills('bn', [
      ['future-tense', 'করব', 'করবো', SLIP],
      ['future-tense', 'যাব', 'যাবো', SLIP],
      ['ability-para', 'পারব', 'পারবো', SLIP],
      ['present-progressive', 'করছ', 'করছো', SLIP],
      ['past-of-be-chhilo', 'ছিল', 'ছিলো', SLIP],
      ['past-progressive-and-perfect', 'বলছিল', 'বলছিলো', SLIP],
      ['comparison', 'মতো', 'মত', SLIP],
      ['future-tense', 'করব', 'করবে', WRONG], // another person of the verb
      ['suggestions-lets', 'চলো', 'চল', WRONG], // familiar vs intimate imperative
      ['verb-stem-vowel-shift', 'শোনো', 'শোন', WRONG],
      ['plural-gulo-ra', 'গুলো', 'গুল', WRONG],
      ['emphatic-particles-i-o-to', 'তো', 'ত', WRONG],
      ['negative-copula-noy', 'নও', 'নো', WRONG],
    ]);
  });

  matrix('bn', [
    [['হলো'], 'হল', SLIP],
    [['হল'], 'হলো', SLIP],
    [['করল'], 'করলো', SLIP],
    [['গেল'], 'গেলো', SLIP],
    [['করত'], 'করতো', SLIP],
    [['ভালো'], 'ভাল', SLIP],
    [['কখনো'], 'কখনও', RIGHT],
    [['বলো'], 'বল', WRONG],
    [['কালো'], 'কাল', WRONG],
    [['করো'], 'কর', WRONG],
    [['ড়'], 'ড', WRONG], // a lone letter is a script answer
  ]);

  it('returns a fresh object each time', () => {
    const a = compareAnswer('es', ['a'], 'a');
    a.correct = false;
    expect(compareAnswer('es', ['a'], 'a').correct).toBe(true);
  });
});
