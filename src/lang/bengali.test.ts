import { describe, expect, it } from 'vitest';
import { transliterateBengaliWord } from './bengali';
import { transliterateIndic, transliterateWord } from './indic';

const bn = (word: string) => transliterateBengaliWord(word);
const verb = (word: string) => transliterateBengaliWord(word, { verb: true });

/** Word → romanisation, straight from the tables and rules of content/bn/README.md. */
function all(pairs: Record<string, string>, read: (word: string) => string = bn) {
  for (const [word, rom] of Object.entries(pairs))
    expect(`${word} ${read(word)}`).toBe(`${word} ${rom}`);
}

describe('Bengali fallback romanisation (the scheme of content/bn/README.md)', () => {
  it('writes sounds, not letters', () => {
    all({
      আমি: 'ami',
      দেশ: 'desh',
      নদী: 'nodi',
      বৈশাখ: 'boishakh',
      ছবি: 'chhobi',
      ফল: 'phôl',
      টাকা: 'ṭaka',
      বাড়ি: 'baṛi',
      সকাল: 'shôkal',
      ভাষা: 'bhasha',
      যাই: 'jai',
      মেয়ে: 'meye',
      বাংলা: 'bangla',
      সঙ্গে: 'shôngge',
      চালু: 'chalu',
    });
  });

  it('reads স as sh alone and s in clusters, শ্র as sr', () => {
    all({ সে: 'she', রাস্তা: 'rasta', স্কুল: 'skul', শ্রাবণ: 'srabon' });
  });

  it('marks nasal vowels with a tilde', () => {
    all({ চাঁদ: 'chãd', হ্যাঁ: 'hễ', পাঁচ: 'pãch', পৌঁছা: 'põuchha' });
  });

  it('leaves a silent inherent vowel out, and keeps it after a conjunct', () => {
    all({
      ঘর: 'ghôr',
      কলম: 'kôlom',
      গরম: 'gôrom',
      শহর: 'shôhor',
      যুদ্ধ: 'juddho',
      ছাত্র: 'chhatro',
      দেহ: 'deho',
      আনন্দিত: 'anondito',
      প্রিয়: 'priyo',
    });
  });

  it('writes conjuncts as they sound', () => {
    all({
      অন্য: 'onno',
      বিশ্ব: 'bissho',
      দুঃখ: 'dukkho',
      লক্ষণ: 'lokkhon',
      ক্ষমা: 'khôma',
      শিক্ষক: 'shikkhok',
      জ্ঞান: 'gên',
      ধন্যবাদ: 'dhonnobad',
      স্বামী: 'shami',
      আত্মা: 'atta',
      জন্ম: 'jônmo',
      ধর্ম: 'dhôrmo',
      সূর্য: 'shurjo',
      ব্রহ্ম: 'bromho',
      ব্যাগ: 'bêg',
    });
  });

  it('follows the ô / o rules: ô in a first syllable, o later and before i, u, ক্ষ, ya-phala and with ra-phala', () => {
    all({
      অনেক: 'ônek',
      অতিথি: 'otithi',
      বলুন: 'bolun',
      প্রথম: 'prothom',
      সুন্দর: 'shundor',
      দিবস: 'dibosh',
      অধ্যাপক: 'oddhapok',
      বয়স: 'bôyosh',
    });
  });

  it('keeps ô in a final ‑অয় only when no ô came before', () => {
    all({
      বিষয়: 'bishôy',
      বিজয়: 'bijôy',
      পরিচয়: 'porichôy',
      নিশ্চয়: 'nishchôy',
      হৃদয়: 'hridôy',
      সময়: 'shômoy',
    });
  });

  it('writes the glide: ওয়া is oa, য় between vowels is y', () => {
    all({ খাওয়া: 'khaoa', দুনিয়া: 'duniya', নিয়ে: 'niye', জায়গা: 'jayga', ওয়াইফাই: 'waiphai' });
  });

  it('knows êk and the ê words of manner, time and quantity', () => {
    all({
      এক: 'êk',
      একজন: 'êkjon',
      একটা: 'êkṭa',
      একটু: 'ekṭu',
      এখন: 'êkhon',
      কেমন: 'kêmon',
      এমন: 'êmon',
      দেখা: 'dêkha',
      লেখা: 'lekha',
    });
  });

  it('drops the vowel before a noun ending, an emphatic ই / ও, and in VC_CV before a full vowel', () => {
    all({
      নামটা: 'namṭa',
      মানুষকে: 'manushke',
      আমরা: 'amra',
      আজই: 'aji',
      আজও: 'ajo',
      দরকার: 'dôrkar',
      আপনি: 'apni',
      ভিতরে: 'bhitore',
    });
  });

  it('reads verb forms by the stem-vowel rule when told the word is one', () => {
    all(
      {
        করা: 'kôra',
        করো: 'kôro',
        করেন: 'kôren',
        করি: 'kori',
        করুন: 'korun',
        করে: 'kore',
        করছি: 'korchhi',
        করতে: 'korte',
        করলাম: 'korlam',
        করবে: 'korbe',
        করব: 'korbo',
        করল: 'korlo',
        করত: 'korto',
        করছ: 'korchho',
        করেছি: 'korechhi',
        বলল: 'bollo',
        দেখি: 'dekhi',
        দেখা: 'dêkha',
        হবে: 'hôbe',
        গেল: 'gêlo',
      },
      verb,
    );
    // Without the hint the same letters are read as a noun would be.
    expect(bn('করব')).toBe('kôrob');
  });

  it('is an approximation: lexical exceptions, loanwords and compounds are beyond it', () => {
    all({
      ছোট: 'chhoṭ', // chhoṭo
      বাস: 'bash', // bas
      একমত: 'êkmot', // êkmôt
      ফুটবল: 'phuṭobol', // phuṭbôl
    });
  });

  it('is reached through transliterateWord and transliterateIndic', () => {
    expect(transliterateWord('bn', 'বই')).toBe('boi');
    expect(transliterateWord('bn', 'করল', { verb: true })).toBe('korlo');
    expect(transliterateIndic('bn', 'আমি বাংলা শিখছি। ৩টা বই')).toBe(
      'ami bangla shikhchhi। ৩ṭa boi',
    );
    expect(bn('')).toBe('');
    expect(bn('abc')).toBe('');
  });
});
