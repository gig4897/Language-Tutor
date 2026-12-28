import { describe, expect, it } from 'vitest';
import { transliterateIndic, transliterateWord } from './indic';

const hi = (word: string) => transliterateWord('hi', word);

describe('Hindi fallback romanisation (the scheme of content/hi/README.md)', () => {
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

  it('deletes the word-final schwa, except where it is heard', () => {
    expect(hi('कमल')).toBe('kamal');
    expect(hi('नाम')).toBe('nām');
    expect(hi('शब्द')).toBe('śabd');
    expect(hi('धर्म')).toBe('dharm');
    expect(hi('समय')).toBe('samay');
    expect(hi('सत्य')).toBe('satya'); // consonant + y
    expect(hi('मित्र')).toBe('mitra'); // obstruent + r / l / v
    expect(hi('प्रिय')).toBe('priya'); // ‑iya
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
    expect(hi('समझा')).toBe('samjhā');
    expect(hi('औरतें')).toBe('aurtẽ');
  });

  it('keeps the schwa before or after a cluster', () => {
    expect(hi('नमस्कार')).toBe('namaskār');
    expect(hi('हिन्दुस्तान')).toBe('hindustān');
    expect(hi('अन्दर')).toBe('andar');
  });

  it('reads anusvara and chandrabindu by context', () => {
    // after a short vowel or ā, anusvara is the nasal that matches the next consonant
    expect(hi('हिंदी')).toBe('hindī');
    expect(hi('रंग')).toBe('raṅg');
    expect(hi('लंबा')).toBe('lambā');
    expect(hi('अंग्रेज़ी')).toBe('aṅgrezī');
    expect(hi('संस्कृत')).toBe('sanskŕt');
    expect(hi('शांत')).toBe('śānt');
    expect(hi('अंश')).toBe('añś');
    // after other long vowels, and for chandrabindu: a nasal vowel before a voiceless sound…
    expect(hi('पाँच')).toBe('pā̃c'.normalize('NFC'));
    expect(hi('फेंकना')).toBe('phẽknā');
    expect(hi('ऊंट')).toBe('ū̃ṭ'.normalize('NFC'));
    // …and a nasal consonant before a voiced stop
    expect(hi('नींद')).toBe('nīnd');
    expect(hi('करूँगा')).toBe('karūṅgā');
    expect(hi('चाँदी')).toBe('cāndī');
    expect(hi('महँगा')).toBe('mahaṅgā');
    // at the end of a word: a nasal vowel
    expect(hi('में')).toBe('mẽ');
    expect(hi('नहीं')).toBe('nahī̃'.normalize('NFC'));
    expect(hi('हूँ')).toBe('hū̃'.normalize('NFC'));
    expect(hi('हाँ')).toBe('hā̃'.normalize('NFC'));
    expect(hi('मैं')).toBe('ma͠i');
    expect(hi('मैंने')).toBe('ma͠ine');
    // before a dotted letter there is no nasal of its class
    expect(hi('मंज़ूर')).toBe('manzūr');
    expect(hi('सिंह')).toBe('siṅh');
  });

  it('writes ऋ as ŕ, ज्ञ as gy and visarga as ḥ', () => {
    expect(hi('कृपया')).toBe('kŕpyā');
    expect(hi('ज्ञान')).toBe('gyān');
    expect(hi('विज्ञान')).toBe('vigyān');
    expect(hi('दुःख')).toBe('duḥkh');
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
    expect(transliterateIndic('zh', '你好')).toBe('你好');
    expect(transliterateIndic('es', 'hola')).toBe('hola');
    expect(transliterateIndic('hi', '')).toBe('');
  });
});
