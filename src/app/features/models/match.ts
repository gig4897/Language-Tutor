/**
 * Finding a connected model on the board.
 *
 * The board lists provider-qualified ids ("google/gemma-4-31b-it"). A learner's connection may
 * name the same model another way: without the provider ("gemma-4-31b-it"), as their own
 * server tags it ("gemma4:31b", "gemma-4-31b-it-GGUF", "…-q4_k_m"), or with a routing suffix
 * (":free"). Those should find their row. Anything else must not: a wrong "recommended" is
 * worse than "not tested", so matching is deliberately narrow —
 *
 *   1. the same id, ignoring case and a routing suffix; or
 *   2. the same NAME once it is reduced to its parts: the provider prefix, packaging words
 *      (it, instruct, gguf, latest …), quantisation tags and trailing dates are dropped, and
 *      what is left — family, version, size, in order — must be equal, part for part.
 *      A size the id does not spell out may come from the board's `paramsB`.
 *
 * A fine-tune, another size, a "preview" or a bare family name ("gemma4") is no match.
 *
 * The board may hold the same model more than once: as its provider serves it and as someone
 * ran it at home ("google/gemma-3-4b-it" and "gemma3:4b"), or run in another way ("reasoning
 * off"). The board says so itself: a row's `sameAs` names the row it is another run of, and its
 * `variant` says how it was run. Those rows are one model here. For a language, the result on
 * the current paper is the one quoted — the learner's own id first, a plain row before a
 * variant — and when it comes from a variant the line says how that was run.
 *
 * A board written before those fields existed marks a variant in the id instead
 * ("…#reasoning-off") and leaves the link to be found by name; both are still read.
 */
import type { BoardModel, LangCode, ModelBoard } from '@/contracts';
import { STANDING_TEXT, viewCell } from './standing';
import type { CellView, Standing } from './standing';

/** Routing and pricing suffixes that do not change which model answers. */
const ROUTING_SUFFIX = /:(free|nitro|floor|extended|online)$/;
/** Words about packaging, not about which model it is. */
const PACKAGING = new Set(['it', 'instruct', 'chat', 'latest', 'gguf', 'ggml', 'mlx', 'awq', 'gptq', 'exl', 'qat', 'hf', 'safetensors']);
/** Quantisation and precision tags: q4_k_m, iq4_xs, q8_0, fp16, f16, bf16, 4bit, int8. */
const QUANTISATION = /(^|[-_.:@ ])(i?q\d+(?:_[a-z0-9]+)*|fp\d+|f\d{2}|bf16|\d+-?bit|int[48])(?=$|[-_.:@ ])/g;
/** A date stamp at the end: -2026-11-05 or -20261105. */
const DATE_SUFFIX = /[-_.:@](\d{4}-\d{2}-\d{2}|\d{8})$/;

interface Parts {
  /** Family and version words, in order, sizes and packaging left out. */
  words: string[];
  /** Sizes spelled out in the id, in billions of parameters ("31b" → 31). */
  sizes: number[];
}

const stripRouting = (id: string): string => id.trim().toLowerCase().replace(ROUTING_SUFFIX, '');
/** A board id without a run variant written into it: "google/gemma-4-31b-it#reasoning-off" → "google/gemma-4-31b-it". */
const baseOf = (id: string): string => stripRouting(id.split('#')[0] ?? id);
/** How a variant row was run, in words: "reasoning off". Null for a plain row. */
export const variantOf = (model: Pick<BoardModel, 'id' | 'variant'>): string | null => {
  const said = model.variant?.trim();
  if (said) return said;
  // An older board: the variant is only in the id.
  const tag = model.id.split('#')[1];
  return tag ? tag.replace(/[-_]+/g, ' ').trim() || null : null;
};

/** Reduce a model id to the parts that say which model it is. */
export function modelParts(id: string): Parts {
  let name = stripRouting(id);
  // The provider or publisher comes before the last slash: "google/", "lmstudio-community/", "models/".
  name = name.slice(name.lastIndexOf('/') + 1);
  name = name.replace(DATE_SUFFIX, '');
  // Cloudflare's tag for the same weights served faster ("llama-3.3-70b-instruct-fp8-fast").
  // Only this pair: "fast" on its own can name another model.
  name = name.replace(/-fp8-fast$/, '');
  // Removing one tag can expose another ("-q4_k_m-gguf"), so repeat until nothing changes.
  for (let previous = ''; previous !== name; ) {
    previous = name;
    name = name.replace(QUANTISATION, '$1');
  }
  const words: string[] = [];
  const sizes: number[] = [];
  // A size ("31b", "0.8b"), a run of letters, or a run of digits — separators fall away.
  for (const token of name.match(/\d+(?:\.\d+)?b(?![a-z])|[a-z]+|\d+/g) ?? []) {
    if (/^\d+(?:\.\d+)?b$/.test(token)) sizes.push(Number.parseFloat(token));
    else if (!PACKAGING.has(token)) words.push(token);
  }
  return { words, sizes };
}

const sameList = <T>(a: readonly T[], b: readonly T[]): boolean => a.length === b.length && a.every((value, index) => value === b[index]);

function sameModel(candidate: Parts, model: BoardModel): boolean {
  const listed = modelParts(baseOf(model.id));
  if (candidate.words.length === 0 || !sameList(candidate.words, listed.words)) return false;
  if (sameList(candidate.sizes, listed.sizes)) return true;
  // The board's id names no size but the board knows it ("phi-4", 14.7 B) and the learner's tag
  // spells it out, rounded as tags are ("phi4:14b"): within half a billion, or 6 %.
  if (listed.sizes.length > 0 || candidate.sizes.length !== 1 || model.paramsB === undefined) return false;
  return Math.abs(candidate.sizes[0]! - model.paramsB) <= Math.max(0.5, model.paramsB * 0.06);
}

/**
 * Every board row that is this model: the same id (ignoring a run variant), or the same name
 * reduced to its parts. The learner's own id comes first, then plain rows before variants.
 * Empty when there is no sure match.
 */
export function findBoardModels(board: Pick<ModelBoard, 'models'>, modelId: string | null | undefined): BoardModel[] {
  const wanted = stripRouting(modelId ?? '');
  if (!wanted) return [];
  const parts = modelParts(wanted);
  const named = board.models.filter((model) => baseOf(model.id) === wanted || sameModel(parts, model));
  // Rows that agree on the name must also agree on what they are: one family, or it is a guess.
  if (new Set(named.map((model) => model.family.toLowerCase())).size > 1) return [];
  const rows = withLinkedRows(board.models, named);
  const rank = (model: BoardModel): number => (baseOf(model.id) === wanted ? 0 : 2) + (variantOf(model) || model.sameAs ? 1 : 0);
  return [...rows].sort((a, b) => rank(a) - rank(b));
}

/**
 * Add the rows the board itself says are the same model (`sameAs`, followed in both directions
 * until nothing new turns up), keeping the board's order.
 */
function withLinkedRows(all: readonly BoardModel[], found: readonly BoardModel[]): BoardModel[] {
  const ids = new Set(found.map((model) => model.id));
  for (let grew = ids.size > 0; grew; ) {
    grew = false;
    for (const model of all) {
      const linked = model.sameAs !== undefined && (ids.has(model.id) !== ids.has(model.sameAs)) && all.some((other) => other.id === model.sameAs);
      if (!linked) continue;
      ids.add(model.id);
      ids.add(model.sameAs!);
      grew = true;
    }
  }
  return all.filter((model) => ids.has(model.id));
}

/** The board's row for a model id as a connection names it (its plainest), or null when there is no sure match. */
export function findBoardModel(board: Pick<ModelBoard, 'models'>, modelId: string | null | undefined): BoardModel | null {
  return findBoardModels(board, modelId)[0] ?? null;
}

/* ───────────────────────────── what the board says, in one line ───────────────────────────── */

export type BoardWord =
  /** The model is on the board and sat this language. */
  | { kind: 'result'; model: BoardModel; view: CellView; standing: Standing }
  /** On the board, but it did not sit this language. */
  | { kind: 'no-language'; model: BoardModel }
  /** Not on the board (or no sure match): not tested. */
  | { kind: 'not-tested' };

export function boardWord(board: ModelBoard, modelId: string | null | undefined, lang: LangCode): BoardWord {
  const rows = findBoardModels(board, modelId);
  const first = rows[0];
  if (!first) return { kind: 'not-tested' };
  // The same model may be on the board more than once. Quote the result on the current paper
  // if any row has one for this language; an older result only when that is all there is.
  const views = rows.flatMap((model) => {
    const view = viewCell(model, lang, board.thresholds);
    return view ? [{ model, view }] : [];
  });
  const chosen = views.find((entry) => !entry.view.stale) ?? views[0];
  return chosen ? { kind: 'result', model: chosen.model, view: chosen.view, standing: chosen.view.standing } : { kind: 'no-language', model: first };
}

/** The line shown where a model is picked or connected. `language` is the language's name. */
export function boardSentence(word: BoardWord, language: string): string {
  if (word.kind === 'not-tested') return `Not tested: this model is not in our results for ${language}, or for any language.`;
  if (word.kind === 'no-language') return `Not tested for ${language}: ${word.model.name} is in our results, but did not sit the ${language} exam.`;
  const { standing, view } = word;
  // Said when the result quoted is of the model run a particular way, or is an old one.
  const variant = variantOf(word.model);
  const how = variant ? ` That is with ${variant}.` : '';
  const old = view.stale ? ' That result is from an earlier paper or an unfinished run.' : '';
  switch (standing) {
    case 'recommended':
      return `Recommended for ${language} in our results.${how}`;
    case 'provisional':
      return `Provisionally recommended for ${language}: it meets everything tested so far, and the conversation test is still to come.${how}`;
    case 'beginners':
      return `Fit for beginners only in ${language}, in our results.${how}${old}`;
    case 'fit':
      return `Fit on the ${language} exam in our results, but not recommended at every level.${how}${old}`;
    case 'usable':
      return `Usable for ${language} in our results; expect mistakes.${how}${old}`;
    case 'poor':
      return `Not recommended for ${language} in our results. You can still use it.${how}${old}`;
  }
}

/** The board's standing as the in-app check would put it, to tell when the two disagree. */
export function asVerdict(standing: Standing): 'good' | 'marginal' | 'poor' {
  return standing === 'usable' ? 'marginal' : standing === 'poor' ? 'poor' : 'good';
}

export { STANDING_TEXT };
