import { describe, expect, it } from 'vitest';
import { chunkText } from './chunk';

/** Every chunk must be found at its reported offset in the original text. */
function expectOffsets(text: string, maxLen: number) {
  const chunks = chunkText(text, maxLen);
  for (const chunk of chunks) {
    expect(text.slice(chunk.start, chunk.start + chunk.text.length)).toBe(chunk.text);
    expect(chunk.text.length).toBeLessThanOrEqual(maxLen);
    expect(chunk.text).toBe(chunk.text.trim());
  }
  return chunks.map((c) => c.text);
}

describe('chunkText', () => {
  it('never splits text that already fits', () => {
    expect(chunkText('Hola. ¿Cómo estás? Bien.', 100)).toEqual([
      { text: 'Hola. ¿Cómo estás? Bien.', start: 0 },
    ]);
    expect(chunkText('El Sr. García llegó a las 3.30 p. m.', 100)).toHaveLength(1);
  });

  it('returns nothing for empty or blank text', () => {
    expect(chunkText('', 50)).toEqual([]);
    expect(chunkText('   \n ', 50)).toEqual([]);
  });

  it('splits long text on sentence ends and packs sentences together', () => {
    const text = 'Uno dos tres. Cuatro cinco. Seis siete ocho nueve. Diez.';
    expect(expectOffsets(text, 30)).toEqual([
      'Uno dos tres. Cuatro cinco.',
      'Seis siete ocho nueve. Diez.',
    ]);
  });

  it('keeps the offsets needed to report word boundaries', () => {
    const text = 'Primera frase aquí.  Segunda frase allá.';
    const chunks = chunkText(text, 22);
    expect(chunks).toEqual([
      { text: 'Primera frase aquí.', start: 0 },
      { text: 'Segunda frase allá.', start: 21 },
    ]);
  });

  it('splits Chinese on its own punctuation, with no spaces needed', () => {
    const text = '你好，很高兴认识你。今天天气很好！我们去公园吧？好的。';
    expect(expectOffsets(text, 12)).toEqual([
      '你好，很高兴认识你。',
      '今天天气很好！',
      '我们去公园吧？好的。',
    ]);
  });

  it('splits Hindi and Bengali on the danda', () => {
    const hindi = 'आपसे मिलकर खुशी हुई। आज मौसम बहुत अच्छा है। चलिए चलते हैं।';
    expect(expectOffsets(hindi, 25)).toEqual([
      'आपसे मिलकर खुशी हुई।',
      'आज मौसम बहुत अच्छा है।',
      'चलिए चलते हैं।',
    ]);
    const bengali = 'আজ আবহাওয়া খুব সুন্দর। চলো বাইরে যাই।';
    expect(expectOffsets(bengali, 24)).toEqual(['আজ আবহাওয়া খুব সুন্দর।', 'চলো বাইরে যাই।']);
  });

  it('splits Arabic on its question mark and comma', () => {
    const text = 'كيف حالك اليوم؟ أنا بخير، شكرا لك. وأنت؟';
    expect(expectOffsets(text, 20)).toEqual(['كيف حالك اليوم؟', 'أنا بخير، شكرا لك.', 'وأنت؟']);
  });

  it('falls back to clauses, then words, for a sentence that is too long', () => {
    const text =
      'Primero fuimos al mercado, luego compramos frutas frescas; después volvimos a casa caminando despacio';
    const pieces = expectOffsets(text, 40);
    expect(pieces).toEqual([
      'Primero fuimos al mercado,',
      'luego compramos frutas frescas;',
      'después volvimos a casa caminando',
      'despacio',
    ]);
  });

  it('breaks unpunctuated Chinese by characters as a last resort', () => {
    const text = '今天天气很好我们一起去公园散步吧';
    const pieces = expectOffsets(text, 6);
    expect(pieces.join('')).toBe(text);
    expect(pieces.every((p) => p.length <= 6)).toBe(true);
  });

  it('does not separate a combining mark from its letter', () => {
    const text = 'कककककककककक'.replace(/क/g, 'कि'); // ten "कि" syllables, no spaces
    const pieces = expectOffsets(text, 5);
    expect(pieces.join('')).toBe(text);
    for (const piece of pieces) expect(piece.startsWith('ि')).toBe(false);
  });

  it('does not treat a decimal point or an abbreviation as a sentence end when splitting', () => {
    const text = 'Cuesta 3.50 pesos en total. Es barato para lo que es.';
    expect(expectOffsets(text, 30)).toEqual([
      'Cuesta 3.50 pesos en total.',
      'Es barato para lo que es.',
    ]);
  });
});
