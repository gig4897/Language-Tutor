import { describe, expect, it } from 'vitest';
import { Packs } from './packs';
import {
  Annotator,
  countTokens,
  findSpans,
  mergeSpan,
  project,
  scriptShare,
  tokenOffsets,
} from './text';
import { fakeContent, fakeEngine, fakeTools, makeItem, makeState } from './testing/fakes';
import { AR_LEXICON, ES_LEXICON, ES_PACKS, HI_LEXICON, ZH_LEXICON } from './testing/fixtures';
import { splitSentences } from './util';

function annotator(lexicon = ES_LEXICON, packs = ES_PACKS, tools = fakeTools(lexicon)) {
  return new Annotator(
    tools,
    fakeEngine({ knownB: 0.9 }),
    new Packs(fakeContent({ ...packs, lexicon })),
    () => 0,
  );
}

describe('countTokens', () => {
  it('counts words for spaced scripts and characters for Chinese', () => {
    expect(countTokens('es', '¡Hola! ¿Cómo estás hoy?')).toBe(4);
    expect(countTokens('fr', "J'aime l'eau.")).toBe(2);
    expect(countTokens('zh', '我喜欢喝茶。')).toBe(5);
    expect(countTokens('hi', 'मैं चाय पीता हूँ।')).toBe(4);
    expect(countTokens('es', '')).toBe(0);
  });
});

describe('splitSentences', () => {
  it('keeps every character and handles the seven languages’ terminators', () => {
    const text = '¿Qué quieres? Son 3.50 pesos. Gracias';
    const parts = splitSentences(text);
    expect(parts).toHaveLength(3);
    expect(parts.join('')).toBe(text);
    expect(splitSentences('我喜欢茶。你呢？')).toEqual(['我喜欢茶。', '你呢？']);
    expect(splitSentences('मैं चाय पीता हूँ। तुम?')).toHaveLength(2);
  });
});

describe('project / findSpans', () => {
  it('matches case-insensitively with word boundaries in Latin scripts', () => {
    expect(findSpans('es', 'La Sobremesa es larga; sobremesas no.', ['sobremesa'])).toEqual([
      { start: 3, end: 12, index: 0 },
    ]);
  });
  it('ignores Arabic vowel marks and unifies alif forms', () => {
    const text = 'هٰذَا بَيْتٌ كَبِيرٌ';
    const spans = findSpans('ar', text, ['بيت']);
    expect(spans).toHaveLength(1);
    expect(project('ar', text.slice(spans[0]!.start, spans[0]!.end)).norm).toBe('بيت');
  });
  it('prefers the longest term and never overlaps', () => {
    const spans = findSpans('es', 'el Día de Muertos', ['Día', 'Día de Muertos']);
    expect(spans).toHaveLength(1);
    expect(spans[0]!.index).toBe(1);
  });
});

describe('tokenOffsets / mergeSpan', () => {
  it('locates tokens whether or not whitespace tokens exist, and merges a span', async () => {
    const a = annotator();
    const tokens = await a.tokens('es', 'Yo estoy en casa.', makeState('es'));
    const offsets = tokenOffsets('Yo estoy en casa.', tokens);
    expect(offsets[tokens.findIndex((t) => t.surface === 'estoy')]).toBe(3);
    const from = tokens.findIndex((t) => t.surface === 'en');
    const to = tokens.findIndex((t) => t.surface === 'casa');
    const merged = mergeSpan(tokens, from, to, { itemIds: ['x'] });
    expect(merged[from]!.surface).toBe('en casa');
    expect(merged).toHaveLength(tokens.length - (to - from));
  });
});

describe('Annotator', () => {
  it('resolves forms to lemmas, glosses them and flags known / unknown locally', async () => {
    const s = await annotator().sentence('es', 'Quiero una ventana grande.', makeState('es'), {
      en: 'I want a big window.',
    });
    const byWord = Object.fromEntries(s.tokens.filter((t) => t.isWord).map((t) => [t.surface, t]));
    expect(byWord.Quiero!.itemIds[0]).toBe('lex:es:querer|verb');
    expect(byWord.Quiero!.gloss).toBe('to want');
    expect(byWord.Quiero!.known).toBe(true);
    expect(byWord.ventana!.known).toBe(false);
    expect(byWord.ventana!.gloss).toBe('window');
    expect(s.en).toBe('I want a big window.');
    expect(s.rom).toBeUndefined();
  });

  it('marks the plan’s new items and excludes them from coverage', async () => {
    const a = annotator();
    const s = await a.sentence('es', 'El mercado es grande.', makeState('es'), {
      newItemIds: new Set(['lex:es:mercado|noun']),
    });
    const mercado = s.tokens.find((t) => t.surface === 'mercado')!;
    expect(mercado.isNew).toBe(true);
    expect(a.coverage([s])).toBe(1);
    const plain = await a.sentence('es', 'El mercado es grande.', makeState('es'));
    expect(a.coverage([plain])).toBeCloseTo(0.75);
  });

  it('treats numbers, given names, dictionary names and mid-sentence capitals as known', async () => {
    const s = await annotator().sentence(
      'es',
      'Ana vive en Madrid con 3 gatos y Zzyzx.',
      makeState('es'),
      { names: ['Ana'] },
    );
    const known = (w: string) => s.tokens.find((t) => t.surface === w)!.known;
    expect(known('Ana')).toBe(true);
    expect(known('Madrid')).toBe(true);
    expect(known('3')).toBe(true);
    expect(known('Zzyzx')).toBe(true);
    expect(s.tokens.find((t) => t.surface === 'Ana')!.itemIds).toEqual([]);
  });

  it('does not excuse an unknown word just because it starts the sentence', async () => {
    const s = await annotator().sentence('es', 'Zzyzx es grande.', makeState('es'));
    expect(s.tokens[0]!.known).toBe(false);
  });

  it('looks beyond the core lexicon in the wider dictionary', async () => {
    const s = await annotator().sentence('es', 'Tengo un ordenador.', makeState('es'));
    const t = s.tokens.find((x) => x.surface === 'ordenador')!;
    expect(t.gloss).toBe('computer');
    expect(t.itemIds).toEqual(['lex:es:ordenador|noun']);
    expect(t.known).toBe(false);
  });

  it('counts a captured word the learner has since learned as known', async () => {
    const state = makeState('es', [
      makeItem('es', 'lex:es:churro|noun', {
        stage: 'known',
        source: 'lens-object',
        snapshot: { text: 'churro', en: 'churro (fried dough)' },
      }),
    ]);
    const s = await annotator().sentence('es', 'Quiero un churro.', state);
    const t = s.tokens.find((x) => x.surface === 'churro')!;
    expect(t.known).toBe(true);
    expect(t.gloss).toBe('churro (fried dough)');
  });

  it('pre-glosses multi-word pack terms as one token', async () => {
    const s = await annotator().sentence('es', '¡Qué padre está tu casa!', makeState('es'), {
      terms: [{ text: 'qué padre', en: 'how cool', itemId: 'slang:es:que-padre' }],
    });
    const term = s.tokens.find((t) => t.itemIds.includes('slang:es:que-padre'))!;
    expect(term.surface).toBe('Qué padre');
    expect(term.isNew).toBe(true);
    expect(term.gloss).toBe('how cool');
  });

  it('Chinese: segments without spaces, computes pinyin locally and keeps names whole', async () => {
    const a = annotator(ZH_LEXICON, {}, fakeTools(ZH_LEXICON));
    const s = await a.sentence('zh', '小明喜欢喝茶。', makeState('zh'), {
      en: 'Xiao Ming likes drinking tea.',
      names: ['小明'],
    });
    const words = s.tokens.filter((t) => t.isWord);
    expect(words.map((t) => t.surface)).toEqual(['小明', '喜欢', '喝', '茶']);
    expect(words[0]!.known).toBe(true);
    expect(words[0]!.itemIds).toEqual([]);
    expect(words[1]!.rom).toBe('xǐhuan');
    expect(s.rom).toContain('xǐhuan');
    expect(a.coverage([s])).toBe(1);
  });

  it('Hindi: uses the model’s romanisation only when local romanisation is unavailable', async () => {
    const none = annotator(HI_LEXICON, {}, fakeTools(HI_LEXICON));
    expect(
      (await none.sentence('hi', 'मैं चाय पीता हूँ।', makeState('hi'), { rom: 'main chai pita hun' }))
        .rom,
    ).toBe('main chai pita hun');
    const local = annotator(
      HI_LEXICON,
      {},
      fakeTools(HI_LEXICON, { romanize: () => 'maiṁ cāy pītā hūṁ' }),
    );
    expect(
      (await local.sentence('hi', 'मैं चाय पीता हूँ।', makeState('hi'), { rom: 'main chai pita hun' }))
        .rom,
    ).toBe('maiṁ cāy pītā hūṁ');
  });

  it('Arabic: resolves fully vowelled words against the unvowelled lexicon', async () => {
    const a = annotator(AR_LEXICON, {}, fakeTools(AR_LEXICON));
    const s = await a.sentence('ar', 'هٰذَا بَيْتٌ كَبِيرٌ.', makeState('ar'));
    expect(s.tokens.filter((t) => t.isWord).map((t) => t.itemIds[0])).toEqual([
      'lex:ar:هذا|pron',
      'lex:ar:بيت|noun',
      'lex:ar:كبير|adj',
    ]);
  });
});

describe('scriptShare', () => {
  it('spots a reply in the wrong script', () => {
    expect(scriptShare('zh', 'I like tea')).toBe(0);
    expect(scriptShare('zh', '我喜欢茶')).toBe(1);
    expect(scriptShare('hi', 'मैं चाय')).toBe(1);
    expect(scriptShare('es', 'Hola amigo')).toBe(1);
  });
});
