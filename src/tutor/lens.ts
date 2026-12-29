/**
 * Camera captures (rule 13): the vision model reads text or names the object; everything
 * else — lemmas, glosses, article or measure word, "do I already know this?" — is resolved
 * locally against the lexicon and dictionary so captures can enter the learner model.
 */
import { LANGUAGES, ModelError } from '@/contracts';
import type { LangCode, LearnerState, LensResult, LexEntry, Sentence, Text } from '@/contracts';
import { ask, capFor } from './ctx';
import type { Ctx } from './ctx';
import { bOfDict, lexId } from './packs';
import type { LexIndex } from './packs';
import { lensObjectPrompt, lensTextPrompt } from './prompts/lens';
import { varietyOf, wantsRom } from './prompts/shared';
import { normKey } from './text';
import { clamp, cleanLine, uniqBy } from './util';

export const MAX_LENS_LINES = 12;
export const MAX_LENS_CANDIDATES = 12;

const VISION_HINT =
  'Connect a model that can see images — for example GPT-4o, Claude, Gemini, or a local vision model such as Llama 3.2 Vision or Qwen2.5-VL — and the camera will work.';

export interface LensInput {
  mode: 'text' | 'object';
  imageDataUrl: string;
  lang: LangCode;
  state: LearnerState;
  /** Cancels the request: the model call is aborted and the promise rejects with code 'aborted'. */
  signal?: AbortSignal;
}

type Candidate = LensResult['candidates'][number];

export async function lens(ctx: Ctx, input: LensInput): Promise<LensResult> {
  const model = ctx.model;
  if (!model)
    throw new ModelError(
      'unsupported',
      'No model is connected, so there is nothing to read the picture with.',
      VISION_HINT,
    );
  if (!model.capabilities.vision) {
    // A check that got no answer is not a "no": say that it is not known, not that it cannot.
    if (model.capabilities.uncertain?.includes('vision'))
      throw new ModelError(
        'unsupported',
        `It is not known yet whether ${model.label} can read images.`,
        'The check for images got no answer when this model was tested. Test the connection again, then try the camera.',
      );
    throw new ModelError('unsupported', `${model.label} cannot read images.`, VISION_HINT);
  }
  const { lang, state, signal } = input;
  const cancelled = () => {
    if (signal?.aborted) throw new ModelError('aborted', 'The camera request was cancelled.');
  };
  cancelled();
  const lex = await ctx.packs.lexicon(lang);
  const rom = wantsRom(lang);

  if (input.mode === 'text') {
    const out = await ask(model, {
      id: lensTextPrompt.id,
      messages: lensTextPrompt.build(lang, input.imageDataUrl, rom),
      schema: lensTextPrompt.schema(rom),
      temperature: 0,
      maxTokens: capFor(lang, 1200),
      signal,
    });
    cancelled();
    const lines: Sentence[] = [];
    for (const line of out.lines.slice(0, MAX_LENS_LINES)) {
      const text = cleanLine(line.text ?? '');
      if (text)
        lines.push(
          await ctx.annotator.sentence(lang, text, state, {
            en: line.en,
            rom: line.rom,
            romIsGuess: true,
          }),
        );
    }
    cancelled();
    return {
      mode: 'text',
      lines,
      candidates: candidatesFromLines(lang, lex, lines),
      via: 'vision-model',
    };
  }

  const cefr = state.fluency.cefr === 'pre-A1' ? 'A1' : state.fluency.cefr;
  const variety = varietyOf(lang, 'reading');
  const out = await ask(model, {
    id: lensObjectPrompt.id,
    messages: lensObjectPrompt.build(lang, input.imageDataUrl, rom, cefr, variety),
    schema: lensObjectPrompt.schema(rom),
    temperature: 0,
    maxTokens: capFor(lang, 500),
    signal,
  });
  cancelled();
  const name = cleanLine(out.name ?? '');
  if (!name)
    throw new ModelError(
      'bad-output',
      'The model could not tell what is in the picture.',
      'Try again with the object centred and well lit.',
    );

  const resolved = await resolveWord(ctx, lang, state, lex, name, out.en);
  // What the thing in the picture is, as the model that saw it put it: "baguette (bread)".
  // The word list's first sense may be another meaning of the word altogether ("stick, rod");
  // its entry travels with the candidate and is shown as secondary.
  const label: Text = {
    text: name,
    en: cleanLine(out.en ?? '') || resolved.entry?.glosses[0] || resolved.gloss || name,
  };
  // The language tools first; then the lexicon's authored reading; a model's only for hi/bn.
  const labelRom =
    (await ctx.annotator.romanize(lang, name)) ??
    (lang === 'ar' ? undefined : (resolved.entry?.rom ?? (out.rom?.trim() || undefined)));
  if (labelRom) label.rom = labelRom;
  if (variety) label.variety = variety;

  const example = await ctx.annotator.sentence(lang, cleanLine(out.example ?? '') || name, state, {
    en: out.example_en,
    variety,
  });
  const alternatives: Text[] = [];
  for (const other of (out.others ?? []).slice(0, 3)) {
    const text = cleanLine(other.name ?? '');
    if (!text || normKey(lang, text) === normKey(lang, name) || !other.en?.trim()) continue;
    const alt: Text = { text, en: other.en.trim() };
    const altRom = await ctx.annotator.romanize(lang, text);
    if (altRom) alt.rom = altRom;
    alternatives.push(alt);
  }

  const object: NonNullable<LensResult['object']> = {
    label,
    example,
    confidence:
      typeof out.confidence === 'number' && Number.isFinite(out.confidence)
        ? clamp(out.confidence > 1 ? out.confidence / 100 : out.confidence, 0, 1)
        : 0.5,
    alternatives,
  };
  const withArticle = articleForm(lang, name, cleanLine(out.with_article ?? ''), resolved.entry);
  if (withArticle) object.withArticle = withArticle;
  cancelled();

  const candidate: Candidate = {
    itemId: resolved.itemId,
    text: label,
    entry: resolved.entry,
    alreadyKnown: resolved.known,
  };
  return { mode: 'object', object, candidates: [candidate], via: 'vision-model' };
}

/** Words from the lines that can be glossed, unknown ones first, most frequent first. */
function candidatesFromLines(
  lang: LangCode,
  lex: LexIndex,
  lines: readonly Sentence[],
): Candidate[] {
  const found: Array<Candidate & { rank: number }> = [];
  for (const line of lines) {
    for (const token of line.tokens) {
      if (!token.isWord || !token.gloss || !token.itemIds.length) continue; // names, numbers and unresolved words are not items
      const itemId = token.itemIds[0] as string;
      const entry = lex.byId.get(itemId) ?? null;
      const text: Text = {
        text: entry?.lemma ?? lemmaOfId(itemId) ?? token.surface,
        en: entry?.glosses[0] ?? token.gloss,
      };
      const rom = entry?.rom ?? token.rom;
      if (rom) text.rom = rom;
      found.push({
        itemId,
        text,
        entry,
        alreadyKnown: token.known,
        rank: entry?.rank ?? Number.MAX_SAFE_INTEGER,
      });
    }
  }
  return uniqBy(found, (c) => c.itemId)
    .sort((a, b) => Number(a.alreadyKnown) - Number(b.alreadyKnown) || a.rank - b.rank)
    .slice(0, MAX_LENS_CANDIDATES)
    .map(({ rank: _rank, ...candidate }) => candidate);
}

/** The lemma inside a lexical id: "lex:es:ordenador|noun" → "ordenador". */
function lemmaOfId(itemId: string): string | undefined {
  return /^lex:[a-z]{2}:(.+)\|[a-z]+$/.exec(itemId)?.[1];
}

/** Resolve a single word against the lexicon, then the wider dictionary. */
async function resolveWord(
  ctx: Ctx,
  lang: LangCode,
  state: LearnerState,
  lex: LexIndex,
  word: string,
  en?: string,
): Promise<{ itemId: string; entry: LexEntry | null; known: boolean; gloss?: string }> {
  const hits = lex.byForm.get(normKey(lang, word)) ?? [];
  const entry = hits.find((e) => e.pos === 'noun') ?? hits[0] ?? null;
  if (entry)
    return { itemId: entry.id, entry, known: ctx.annotator.isKnownItem(state, entry.id, lex) };
  const found =
    (await ctx.packs.lookup(lang, word)).find((d) => d.pos === 'noun') ??
    (await ctx.packs.lookup(lang, word))[0];
  if (found) {
    const itemId = lexId(lang, found.formOf ?? found.headword, found.pos);
    const b = state.items.get(itemId)?.b ?? bOfDict(found);
    return {
      itemId,
      entry: lex.byId.get(itemId) ?? null,
      known: ctx.engine.isKnown(state, itemId, b, ctx.now()),
      gloss: found.glosses[0],
    };
  }
  const itemId = lexId(lang, word, 'noun');
  return {
    itemId,
    entry: null,
    known: state.items.has(itemId) && ctx.annotator.isKnownItem(state, itemId, lex),
    gloss: en?.trim() || undefined,
  };
}

/** The form to learn the noun in: the model's, if it really contains the word; else built from the lexicon. */
function articleForm(
  lang: LangCode,
  name: string,
  fromModel: string,
  entry: LexEntry | null,
): string | undefined {
  if (
    fromModel &&
    normKey(lang, fromModel) !== normKey(lang, name) &&
    normKey(lang, fromModel).includes(normKey(lang, name))
  )
    return fromModel;
  if (!entry) return undefined;
  if (lang === 'zh' && entry.classifier) return `一${entry.classifier}${name}`;
  if (LANGUAGES[lang].script !== 'latin' || !entry.gender) return undefined;
  const vowel = /^[aeiouhàâéèêëîïôûùáíóúãõ]/i.test(name);
  const articles: Record<string, Record<string, string>> = {
    es: { m: 'el ', f: 'la ' },
    pt: { m: 'o ', f: 'a ' },
    fr: { m: vowel ? "l'" : 'le ', f: vowel ? "l'" : 'la ' },
  };
  const article = articles[lang]?.[entry.gender];
  return article ? `${article}${name}` : undefined;
}
