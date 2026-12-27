import { describe, expect, it } from 'vitest';
import { transliterateIndic, transliterateWord } from './indic';

const hi = (word: string) => transliterateWord('hi', word);
const bn = (word: string) => transliterateWord('bn', word);

describe('Hindi fallback romanisation', () => {
  it('maps letters, signs, conjuncts and nukta letters', () => {
    expect(hi('नमस्ते')).toBe('namaste');
    expect(hi('दुनिया')).toBe('duniyā');
    expect(hi('क्या')).toBe('kyā');
    expect(hi('अच्छा')).toBe('acchā');
    expect(hi('ज़रूरत')).toBe('zarūrat');
    expect(hi('लड़की')).toBe('laṛkī');
    expect(hi('फ़ोन')).toBe('fon');
    expect(hi('क्षमा')).toBe('kṣamā');
    expect(hi('स्कूल')).toBe('skūl');
  });

  it('deletes the word-final schwa, except where Hindi cannot end a word that way', () => {
    expect(hi('कमल')).toBe('kamal');
    expect(hi('नाम')).toBe('nām');
    expect(hi('शब्द')).toBe('śabd');
    expect(hi('धर्म')).toBe('dharm');
    expect(hi('गर्व')).toBe('garv');
    expect(hi('समय')).toBe('samay');
    expect(hi('मित्र')).toBe('mitra');
    expect(hi('सत्य')).toBe('satya');
    expect(hi('लग्न')).toBe('lagna');
    expect(hi('भस्म')).toBe('bhasma');
    expect(hi('क्षत्रिय')).toBe('kṣatriya');
    expect(hi('राष्ट्रीय')).toBe('rāṣṭrīya');
    expect(hi('न')).toBe('na');
  });

  it('deletes medial schwas in VC_CV, right to left', () => {
    expect(hi('करना')).toBe('karnā');
    expect(hi('सीखता')).toBe('sīkhtā');
    expect(hi('लड़का')).toBe('laṛkā');
    expect(hi('समझना')).toBe('samajhnā');
    expect(hi('जानवर')).toBe('jānvar');
    expect(hi('मतलब')).toBe('matlab');
    expect(hi('आदमी')).toBe('ādmī');
    expect(hi('पहले')).toBe('pahle');
    expect(hi('देवनागरी')).toBe('devnāgrī');
    expect(hi('नमकीन')).toBe('namkīn');
    expect(hi('उसका')).toBe('uskā');
  });

  it('keeps the schwa before or after a cluster', () => {
    expect(hi('नमस्कार')).toBe('namaskār');
    expect(hi('हिन्दुस्तान')).toBe('hindustān');
    expect(hi('अन्दर')).toBe('andar');
  });

  it('reads anusvara and chandrabindu by context', () => {
    // a short vowel + anusvara: the nasal that matches the next consonant
    expect(hi('हिंदी')).toBe('hindī');
    expect(hi('अंग्रेज़ी')).toBe('aṅgrezī');
    expect(hi('लंबा')).toBe('lambā');
    expect(hi('संस्कृत')).toBe('sanskŕt');
    expect(hi('अंत')).toBe('ant');
    // a long vowel: nasal consonant before a voiced stop, nasal vowel before a voiceless one
    expect(hi('गांधी')).toBe('gāndhī');
    expect(hi('ऊंट')).toBe('ū̃ṭ'.normalize('NFC'));
    expect(hi('पाँच')).toBe('pā̃c'.normalize('NFC'));
    expect(hi('महँगा')).toBe('mahaṅgā');
    // at the end of a word, and before h: a nasal vowel
    expect(hi('में')).toBe('mẽ');
    expect(hi('नहीं')).toBe('nahī̃'.normalize('NFC'));
    expect(hi('हूँ')).toBe('hū̃'.normalize('NFC'));
    expect(hi('माँ')).toBe('mā̃'.normalize('NFC'));
    expect(hi('मैं')).toBe('ma͠i');
    expect(hi('मुंह')).toBe('mũh');
    expect(hi('मैंने')).toBe('ma͠ine');
    expect(hi('स्वयं')).toBe('svayam');
  });

  it('writes ऋ and ज्ञ the way the packs do', () => {
    expect(hi('कृपया')).toBe('kŕpyā');
    expect(hi('ज्ञान')).toBe('jñān');
  });

  it('drops the schwa after a nasal or liquid cluster too', () => {
    expect(hi('जंगली')).toBe('jaṅglī');
    expect(hi('बंदरों')).toBe('bandrõ');
    expect(hi('कर्मचारी')).toBe('karmcārī');
    expect(hi('अस्पताल')).toBe('aspatāl');
    expect(hi('उत्तरी')).toBe('uttarī');
  });

  it('is blind to morpheme boundaries (known weakness)', () => {
    expect(hi('असफल')).toBe('asphal'); // really a-saphal
  });

  it('romanises running text and leaves other characters alone', () => {
    expect(transliterateIndic('hi', 'मेरा नाम Sam है। ३ किताबें')).toBe('merā nām Sam hai। ३ kitābẽ');
    expect(transliterateIndic('es', 'hola')).toBe('hola');
    expect(transliterateIndic('hi', '')).toBe('');
  });
});

describe('Bengali fallback romanisation', () => {
  it('maps letters in the style the packs use, with the inherent vowel as o', () => {
    expect(bn('আমি')).toBe('ami');
    expect(bn('তুমি')).toBe('tumi');
    expect(bn('বই')).toBe('boi');
    expect(bn('বাড়ি')).toBe('baṛi');
    expect(bn('হয়')).toBe('hoẏ');
    expect(bn('মেয়ে')).toBe('meẏe');
    expect(bn('কিন্তু')).toBe('kintu');
    expect(bn('বন্ধু')).toBe('bondhu');
    expect(bn('ছেলে')).toBe('chele');
    expect(bn('চালু')).toBe('calu');
    expect(bn('শিশু')).toBe('śiśu');
    expect(bn('বোন')).toBe('bōn');
    expect(bn('খাওয়া')).toBe('khaōẇa');
  });

  it('reads স as ś alone and s in clusters', () => {
    expect(bn('সে')).toBe('śe');
    expect(bn('সুস্থ')).toBe('śustho');
    expect(bn('স্কুল')).toBe('skul');
  });

  it('drops the final inherent vowel after one consonant and keeps it after a conjunct, h, ‑it and ‑iẏ', () => {
    expect(bn('নাম')).toBe('nam');
    expect(bn('কলম')).toBe('kolom');
    expect(bn('দেশ')).toBe('deś');
    expect(bn('গল্প')).toBe('golpo');
    expect(bn('সত্য')).toBe('śotto');
    expect(bn('দেহ')).toBe('deho');
    expect(bn('আনন্দিত')).toBe('anondito');
    expect(bn('জনপ্রিয়')).toBe('jonopriẏo');
  });

  it('drops medial inherent vowels in VC_CV', () => {
    expect(bn('আমরা')).toBe('amra');
    expect(bn('করছি')).toBe('korchi');
    expect(bn('বলতে')).toBe('bolte');
    expect(bn('কেমন')).toBe('kemon');
    expect(bn('নমস্কার')).toBe('nomoskar');
  });

  it('applies anusvara, phala gemination and the fused conjuncts', () => {
    expect(bn('বাংলা')).toBe('baṅla');
    expect(bn('ধন্যবাদ')).toBe('dhonnobad');
    expect(bn('বিশ্ব')).toBe('biśśo');
    expect(bn('ক্ষমা')).toBe('khoma');
    expect(bn('লক্ষ্মী')).toBe('lokkhi');
    expect(bn('ধর্ম')).toBe('dhormo');
    expect(bn('সূর্য')).toBe('śurjo');
  });

  it('cannot know lexical exceptions (known weakness)', () => {
    expect(bn('ছোট')).toBe('chōṭ'); // really chōṭo
    expect(bn('ঘোষণা')).toBe('ghōśna'); // really ghōśona
  });
});
