import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { candidateStems, stripAffixes } from './lib/affix';
import { cleanCedictGlosses, parseCedictLine, pinyinWord, syllableToMarks, transcriptionToPinyin } from './lib/cedict';
import { rangeHeader } from './lib/download';
import { buildEmojiTable, emojiFor } from './lib/emoji';
import { glossStems, looseStems } from './lib/evidence';
import { romanizeByWords, segmentChinese, selectExamples, tokenize } from './lib/examples';
import { countText, parseWordList, splitCompound } from './lib/freq';
import { isCoreName } from './lib/names';
import { arabicRom, authoredRomMap, bengaliRomFromIpa, bengaliRomFromWiktionary, hindiRom, makeRomanizer } from './lib/romanize';
import { chinesePos, primaryEntry } from './lib/zh';

describe('frequency lists', () => {
  it('normalises, merges and filters tokens', () => {
    const t = parseWordList(['Casa 10', 'casa 5', 'the 99', '♪ 3', 'año 7', 'bad line', "j' 4"], 'es', /^[a-zà-ÿ']+$/);
    expect(t.total).toBe(128);
    expect(t.counts.get('casa')).toBe(15);
    expect(t.counts.get('año')).toBe(7);
    expect(t.counts.has('♪')).toBe(false);
  });

  it('drops foreign-script noise from a Chinese list', () => {
    const t = parseWordList(['的 100', 'you 50', '我们 20', '１２３ 5'], 'zh', /^[\u3400-\u4dbf\u4e00-\u9fff]+$/);
    expect([...t.counts.keys()]).toEqual(['的', '我们']);
  });

  it('counts raw Hindi text without digits or danda', () => {
    const t = countText(['मैं घर जा रहा हूँ। मैं 2 बजे आऊँगा।'], 'hi', /^[\u0900-\u0963\u0971-\u097f]+$/);
    expect(t.counts.get('मैं')).toBe(2);
    expect(t.counts.has('।')).toBe(false);
    expect(t.total).toBe(8);
  });

  it('splits hyphenated tokens into known parts', () => {
    const known = (k: string) => ['avez', 'vous', 'a', 'il'].includes(k);
    expect(splitCompound('avez-vous', known)).toEqual(['avez', 'vous']);
    expect(splitCompound('a-t-il', known)).toEqual(['a', 'il']);
    expect(splitCompound('casa', known)).toBeUndefined();
  });
});

describe('affix stripping', () => {
  it('finds Arabic stems under clitics, longest first', () => {
    expect(candidateStems('ar', 'وبالكتاب')).toContain('كتاب');
    expect(candidateStems('ar', 'سيارتي')).toContain('سيارة'); // tāʾ marbūṭa restored
    expect(stripAffixes('ar', 'للكتاب', (k) => k === 'كتاب')).toEqual(['كتاب']);
    expect(stripAffixes('ar', 'كتاب', () => false)).toBeUndefined();
  });

  it('prefers the stem that is the more frequent word', () => {
    const freq = (k: string) => (k === 'يمكن' ? 900 : k === 'يمكنن' ? 1 : 0);
    expect(stripAffixes('ar', 'يمكنني', (k) => freq(k) > 0, freq)).toEqual(['يمكن']);
  });

  it('strips Bengali case and definiteness endings', () => {
    expect(stripAffixes('bn', 'বাড়ির', (k) => k === 'বাড়ি')).toEqual(['বাড়ি']);
    expect(stripAffixes('bn', 'বইগুলো', (k) => k === 'বই')).toEqual(['বই']);
  });
});

describe('CC-CEDICT', () => {
  it('converts numbered pinyin to tone marks', () => {
    expect(syllableToMarks('hao3')).toBe('hǎo');
    expect(syllableToMarks('lu:4')).toBe('lǜ');
    expect(syllableToMarks('ma5')).toBe('ma');
    expect(pinyinWord('ping2 guo3')).toBe('píngguǒ');
    expect(pinyinWord("xi1 an1")).toBe("xī'ān");
    expect(pinyinWord('yi1 dian3 r5')).toBe('yīdiǎnr');
    expect(pinyinWord('Bei3 jing1')).toBe('Běijīng');
  });

  it('parses a line into glosses, measure words and flags', () => {
    const book = parseCedictLine('書 书 [shu1] /book/letter/document/CL:本[ben3],冊|册[ce4],部[bu4]/to write/')!;
    expect(book).toMatchObject({ trad: '書', simp: '书', pinyin: 'shū', isName: false, isPointer: false });
    expect(book.glosses.slice(0, 3)).toEqual(['book', 'letter', 'document']);
    expect(book.classifiers).toEqual(['本', '册', '部']);
    expect(parseCedictLine('王 王 [Wang2] /surname Wang/')!.isName).toBe(true);
    expect(parseCedictLine('裏 里 [li3] /variant of 裡|里[li3]/')!.isPointer).toBe(true);
    expect(parseCedictLine('# comment')).toBeUndefined();
  });

  it('keeps a definition that is only a bracketed description', () => {
    expect(cleanCedictGlosses(['(question particle for "yes-no" questions)']).glosses).toEqual(['question particle for yes-no']);
  });

  it('turns a Tatoeba transcription into a sentence', () => {
    expect(transcriptionToPinyin('ta1men5 hen3 kuai4 jiu4 liao2 qi3lai2 le5 .')).toBe('Tāmen hěn kuài jiù liáo qǐlái le.');
    expect(transcriptionToPinyin('yi1 ge5 yue4 1500 .')).toBe('Yī ge yuè 1500.');
    expect(transcriptionToPinyin('O2! 2012 nian2')).toBe('Ó! 2012 nián');
  });

  it('chooses part of speech and the everyday reading', () => {
    expect(chinesePos('我', ['I'], undefined)).toBe('pron');
    expect(chinesePos('吃', ['to eat'], undefined)).toBe('verb');
    expect(chinesePos('苹果', ['apple'], ['noun', 'name'])).toBe('noun');
    expect(chinesePos('不仅仅', ['not only'], undefined)).toBe('adv');
    const tell = parseCedictLine('告訴 告诉 [gao4 su5] /to tell/to inform/')!;
    const sue = parseCedictLine('告訴 告诉 [gao4 su4] /to press charges/')!;
    expect(primaryEntry('告诉', [sue, tell])).toBe(tell);
    const le = parseCedictLine('了 了 [le5] /(completed action marker)/')!;
    const liao = parseCedictLine('了 了 [liao3] /to finish/')!;
    expect(primaryEntry('了', [liao, le])).toBe(le);
  });
});

describe('examples', () => {
  const known = (k: string) => ['我', '喜欢', '苹果', '吃', "j'", 'ai', 'avez', 'vous'].includes(k);

  it('tokenises by language', () => {
    expect(tokenize('fr', "J'ai faim, avez-vous du pain ?", known)).toEqual(["j'", 'ai', 'faim', 'avez', 'vous', 'du', 'pain']);
    expect(segmentChinese('我喜欢吃苹果。', known)).toEqual(['我', '喜欢', '吃', '苹果']);
  });

  it('prefers short sentences made of words no rarer than the target', () => {
    const rank = new Map([['el', 1], ['gato', 900], ['come', 300], ['pescado', 2500], ['es', 2], ['bonito', 800]]);
    const lemma = new Map([...rank.keys()].map((k, i) => [k, i]));
    const ranks = [...rank.values()];
    const chosen = selectExamples(
      [
        { id: 1, text: 'El gato come pescado.', en: 'The cat eats fish.' },
        { id: 2, text: 'El gato es bonito.', en: 'The cat is pretty.' },
        { id: 3, text: 'Gato.', en: 'Cat.' },
      ],
      { lang: 'es', known: (k) => rank.has(k), lemmaOf: (k) => lemma.get(k), rankOf: (l) => ranks[l], perLemma: 1 },
    );
    expect(chosen.get(lemma.get('gato')!)![0]!.id).toBe(2); // no word rarer than "gato"
    expect(chosen.get(lemma.get('pescado')!)![0]!.id).toBe(1);
  });

  it('attaches an ambiguous form only to the reading the translation supports', () => {
    const suivre = glossStems(['to follow']);
    const etre = glossStems(['to be']);
    const chosen = selectExamples(
      [{ id: 1, text: 'Suis le chien !', en: 'Follow the dog.' }, { id: 2, text: 'Je suis ici.', en: "I'm here." }],
      {
        lang: 'fr', known: () => true, lemmaOf: (k) => (k === 'suis' ? 0 : 2), rankOf: (l) => l + 1,
        attach: (key, en) =>
          key === 'suis' ? [etre, suivre].flatMap((g, lemma) => ([...g].some((s) => looseStems(en).has(s)) ? [{ lemma, via: 'translation' as const }] : [])) : [],
      },
    );
    expect(chosen.get(0)!.map((x) => x.id)).toEqual([2]); // être
    expect(chosen.get(1)!.map((x) => x.id)).toEqual([1]); // suivre
  });

  it('romanises word by word only when every word is known', () => {
    const rom = new Map([['मैं', 'ma͠i'], ['घर', 'ghar']]);
    expect(romanizeByWords('hi', 'मैं घर।', (k) => rom.get(k))).toBe('ma͠i ghar.');
    expect(romanizeByWords('hi', 'मैं स्कूल।', (k) => rom.get(k))).toBeUndefined();
  });
});

describe('emoji', () => {
  const emojiTest = [
    '# group: Smileys & Emotion', '# subgroup: face-smiling', '1F600 ; fully-qualified # 😀 E1.0 grinning face',
    '# group: Animals & Nature', '# subgroup: animal-mammal', '1F415 ; fully-qualified # 🐕 E0.7 dog', '1F987 ; fully-qualified # 🦇 E3.0 bat',
    '# group: Travel & Places', '# subgroup: transport-ground', '1F697 ; fully-qualified # 🚗 E0.6 automobile',
    '# group: Flags', '# subgroup: flag', '1F3C1 ; fully-qualified # 🏁 E0.6 chequered flag',
  ].join('\n');
  const table = buildEmojiTable({ '🐕': { tts: ['dog'] }, '🚗': { tts: ['automobile'] }, '🦇': { tts: ['bat'] } }, emojiTest);

  it('maps exact names and reviewed synonyms, for nouns only', () => {
    expect(emojiFor(table, 'noun', 'dog')).toBe('🐕');
    expect(emojiFor(table, 'noun', 'car, automobile')).toBe('🚗');
    expect(emojiFor(table, 'verb', 'dog')).toBeUndefined();
  });

  it('leaves it out when in doubt', () => {
    expect(emojiFor(table, 'noun', 'bat')).toBeUndefined(); // animal or sports gear
    expect(emojiFor(table, 'noun', 'dog', 'dog (constellation)')).toBeUndefined(); // qualified sense
    expect(emojiFor(table, 'noun', 'grinning face')).toBeUndefined(); // smileys never
    expect(emojiFor(table, 'noun', 'freedom')).toBeUndefined();
  });
});

describe('core names', () => {
  it('keeps countries, languages, cities and the calendar; drops people', () => {
    for (const g of ['Japan', 'the Hindi language', 'Modern Standard Hindi', 'Beijing, capital of China', 'New York', 'Monday', 'March']) {
      expect(isCoreName(g)).toBe(true);
    }
    for (const g of ['John', 'a female given name', 'Sandhya', undefined]) expect(isCoreName(g)).toBe(false);
  });
});

describe('romanisation', () => {
  it('converts Arabic to the authored scheme', () => {
    expect(arabicRom('ʔana')).toBe('ana');
    expect(arabicRom('šayʔ')).toBe('shayʾ');
    expect(arabicRom('ḏālika')).toBe('dhālika');
    expect(arabicRom('al-ʔāna')).toBe('al-āna');
    expect(arabicRom('ʕarabiyy')).toBe('ʿarabī');
    expect(arabicRom('ʔaḵaḏa')).toBe('akhadha');
    expect(arabicRom('madhab')).toBe('mad-hab'); // d + h stays two sounds
  });

  it('converts Bengali from IPA by sound', () => {
    expect(bengaliRomFromIpa('/kɔɾa/')).toBe('kôra');
    expect(bengaliRomFromIpa('/d͡ʒonːo/')).toBe('jonno');
    expect(bengaliRomFromIpa('/mɔd̪ʱːe/')).toBe('môddhe');
    expect(bengaliRomFromIpa('/kʰao̯a/')).toBe('khaoa');
    expect(bengaliRomFromIpa('/ʃomɔe̯/')).toBe('shomôy');
    expect(bengaliRomFromIpa('/pãt͡ʃ/')).toBe('pãch');
    expect(bengaliRomFromIpa('/ʈaka/')).toBe('ṭaka');
    expect(bengaliRomFromIpa('/a ~ b/')).toBeUndefined();
  });

  it('converts Bengali from Wiktionary letters when there is no IPA', () => {
    expect(bengaliRomFromWiktionary('śe')).toBe('she');
    expect(bengaliRomFromWiktionary('kichu')).toBe('kichhu');
    expect(bengaliRomFromWiktionary('caōẇa')).toBe('chaoa');
    expect(bengaliRomFromWiktionary('kotha')).toBe('kôtha');
    expect(bengaliRomFromWiktionary('kori')).toBe('kori'); // i in the next syllable closes the vowel
    expect(bengaliRomFromWiktionary('niẏe')).toBe('niye');
    expect(bengaliRomFromWiktionary('ami bhalō')).toBe('ami bhalo');
  });

  it('leaves Hindi as Wiktionary has it, except ज्ञ', () => {
    expect(hindiRom('jñān')).toBe('gyān');
    expect(hindiRom('laṛkā')).toBe('laṛkā');
  });

  it('prefers the authored rendering of a word', () => {
    const dir = mkdtempSync(join(tmpdir(), 'packs-rom-'));
    const bn = join(dir, 'bn');
    mkdirSync(bn);
    writeFileSync(join(bn, 'chunks.json'), JSON.stringify([{ text: 'আমি ভালো আছি।', rom: 'Ami bhalo achhi.', en: 'I am well.' }, { text: 'এক', rom: 'êk', en: 'one' }]));
    writeFileSync(join(bn, 'broken.json'), '{ not json');
    const map = authoredRomMap('bn', dir);
    expect(map.get('ভালো')).toBe('bhalo');
    expect(map.get('আমি')).toBe('ami');
    const r = makeRomanizer('bn', dir);
    expect(r.lemma('এক', 'ek', '/ek/')).toBe('êk'); // authored wins over both converters
    expect(r.lemma('বই', 'boi', undefined)).toBe('boi');
    expect(readFileSync(join(bn, 'chunks.json'), 'utf8')).toContain('achhi');
  });
});

describe('downloads', () => {
  it('builds Range headers for resuming and for slices', () => {
    expect(rangeHeader(undefined, 0)).toBeUndefined();
    expect(rangeHeader(undefined, 1024)).toBe('bytes=1024-');
    expect(rangeHeader({ start: 1000, length: 500 }, 0)).toBe('bytes=1000-1499');
    expect(rangeHeader({ start: 1000, length: 500 }, 200)).toBe('bytes=1200-1499');
    expect(rangeHeader({ start: 1000, length: 500 }, 500)).toBeUndefined();
  });
});
