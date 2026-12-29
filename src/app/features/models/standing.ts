/**
 * Reading the board: what a cell means in words, which box it gets, and the lists the page is
 * made of. Pure — it arranges what the board says and adds nothing to it.
 *
 * The owner's rule is the board's own: a recommendation is marked by a box, and everything
 * else stays visible. So nothing here drops a result; it only names and orders them.
 */
import { BOARD_LEVELS } from '@/contracts';
import type { BoardCell, BoardModel, LangCode, ModelBoard } from '@/contracts';
import { LANG_CODES, LANGUAGES } from '@/contracts/languages';

/** Short names for column heads ("Mandarin Chinese" does not fit seven to a row). */
const SHORT_NAME: Partial<Record<LangCode, string>> = { zh: 'Mandarin' };
export const languageName = (lang: LangCode): string => SHORT_NAME[lang] ?? LANGUAGES[lang].name;

/**
 * Where a model stands in one language:
 *   recommended  fit at every level, conversation included (solid box)
 *   provisional  meets everything tested so far; the conversation test is still to come (dashed box)
 *   beginners    fit overall, but not on intermediate material — as the board itself says
 *   fit          fit on the exam, but something keeps it from a recommendation (its notes say what)
 *   usable       expect mistakes
 *   poor         not recommended
 */
export type Standing = 'recommended' | 'provisional' | 'beginners' | 'fit' | 'usable' | 'poor';
export type Box = 'solid' | 'dashed' | null;

/**
 * "Fit for beginners only" is a judgement the board makes (its rules say where the bars are for
 * each level) and states in `beginnersOnly`. It is never worked out here from the sub-scores: a
 * second opinion on the page would only disagree with the first. A board written before the
 * field existed says it in the cell's notes instead, and is read there.
 */
const saysBeginnersOnly = (cell: BoardCell): boolean =>
  cell.beginnersOnly !== undefined ? cell.beginnersOnly : (cell.notes ?? []).some((note) => /beginners? only/i.test(note));

export function standingOf(cell: BoardCell, _thresholds?: ModelBoard['thresholds']): Standing {
  // An old or unfinished result is never a recommendation, whatever its flags say.
  if (!cell.stale) {
    if (cell.recommended) return 'recommended';
    if (cell.provisional) return 'provisional';
  }
  if (cell.verdict !== 'poor' && saysBeginnersOnly(cell)) return 'beginners';
  return cell.verdict === 'good' ? 'fit' : cell.verdict === 'marginal' ? 'usable' : 'poor';
}

export const boxOf = (standing: Standing): Box => (standing === 'recommended' ? 'solid' : standing === 'provisional' ? 'dashed' : null);

/** The verdict in words: `short` for a table cell, `long` for a sentence. Never colour alone. */
export const STANDING_TEXT: Record<Standing, { short: string; long: string }> = {
  recommended: { short: 'Recommended', long: 'recommended' },
  provisional: { short: 'Provisional', long: 'provisionally recommended' },
  beginners: { short: 'Beginners only', long: 'fit for beginners only' },
  fit: { short: 'Fit on the exam', long: 'fit on the exam, but not recommended' },
  usable: { short: 'Usable', long: 'usable, expect mistakes' },
  poor: { short: 'Not recommended', long: 'not recommended' },
};

export interface CellView {
  cell: BoardCell;
  standing: Standing;
  box: Box;
  /** From an earlier paper or an unfinished run: shown, never recommended. */
  stale: boolean;
}

/** A model's result in one language, or null if it did not sit that language. */
export function viewCell(model: BoardModel, lang: LangCode, thresholds: ModelBoard['thresholds']): CellView | null {
  const cell = model.results[lang];
  if (!cell) return null;
  const standing = standingOf(cell, thresholds);
  return { cell, standing, box: boxOf(standing), stale: cell.stale === true };
}

/**
 * The box round a whole row: solid for a model recommended in every one of the seven
 * languages, dashed for one that is recommended or provisional in all seven but not yet
 * solidly in each.
 */
export function rowBox(model: BoardModel, thresholds: ModelBoard['thresholds']): Box {
  const views = LANG_CODES.map((lang) => viewCell(model, lang, thresholds));
  if (views.some((view) => !view || !view.box)) return null;
  return model.recommendedAll && views.every((view) => view?.box === 'solid') ? 'solid' : 'dashed';
}

/** The sub-scores of a cell, in the order they are read out. */
export function subScores(cell: BoardCell): Array<{ label: string; value: number }> {
  const out: Array<{ label: string; value: number }> = [];
  if (cell.basic !== undefined) out.push({ label: 'Beginner', value: cell.basic });
  if (cell.intermediate !== undefined) out.push({ label: 'Intermediate', value: cell.intermediate });
  if (cell.conversation) {
    out.push({ label: 'Conversation', value: cell.conversation.score });
    for (const level of BOARD_LEVELS) {
      const value = cell.conversation.byLevel[level];
      if (value !== undefined) out.push({ label: `Conversation at ${level}`, value });
    }
  }
  return out;
}

/* ───────────────────────────── what we recommend ───────────────────────────── */

export interface Pick {
  model: BoardModel;
  view: CellView;
}

const bySize = (a: BoardModel, b: BoardModel): number => (a.paramsB ?? Infinity) - (b.paramsB ?? Infinity) || a.name.localeCompare(b.name);
const byName = (a: BoardModel, b: BoardModel): number => a.name.localeCompare(b.name);

/**
 * The boxed models for one language: open ones smallest first (the smallest is the easiest to
 * run), then cloud ones by name.
 */
export function picksFor(board: ModelBoard, lang: LangCode): { open: Pick[]; cloud: Pick[] } {
  const picks = board.models.flatMap((model): Pick[] => {
    const view = viewCell(model, lang, board.thresholds);
    return view?.box ? [{ model, view }] : [];
  });
  return {
    open: picks.filter((pick) => pick.model.open).sort((a, b) => bySize(a.model, b.model)),
    cloud: picks.filter((pick) => !pick.model.open).sort((a, b) => byName(a.model, b.model)),
  };
}

/** The models boxed in every language, with the box their row gets; open ones first, by size. */
export function picksEverywhere(board: ModelBoard): Array<{ model: BoardModel; box: Exclude<Box, null> }> {
  return board.models
    .flatMap((model) => {
      const box = rowBox(model, board.thresholds);
      return box ? [{ model, box }] : [];
    })
    .sort((a, b) => Number(b.model.open) - Number(a.model.open) || bySize(a.model, b.model));
}

/** How the recommendations stand as a whole — it decides the one sentence said about them. */
export function recommendationState(board: ModelBoard): 'none' | 'provisional' | 'mixed' | 'settled' {
  let solid = 0;
  let dashed = 0;
  for (const model of board.models) {
    for (const lang of LANG_CODES) {
      const box = viewCell(model, lang, board.thresholds)?.box;
      if (box === 'solid') solid += 1;
      else if (box === 'dashed') dashed += 1;
    }
  }
  if (solid === 0 && dashed === 0) return 'none';
  if (solid === 0) return 'provisional';
  return dashed > 0 ? 'mixed' : 'settled';
}

/* ───────────────────────────── all results: filter and order ───────────────────────────── */

export type KindFilter = 'all' | 'open' | 'cloud';
export type SortBy = 'size' | 'name';

export interface BoardFilter {
  kind: KindFilter;
  /** One language, or every language. */
  lang: LangCode | 'all';
  /** Only models with a box (solid or dashed) — in the chosen language, or in any. */
  boxedOnly: boolean;
  sort: SortBy;
}

/** The rows to show. Filtering only ever follows what the reader asked for: nothing is hidden by default. */
export function filterModels(board: ModelBoard, filter: BoardFilter): BoardModel[] {
  const langs: readonly LangCode[] = filter.lang === 'all' ? LANG_CODES : [filter.lang];
  const rows = board.models.filter((model) => {
    if (filter.kind === 'open' && !model.open) return false;
    if (filter.kind === 'cloud' && model.open) return false;
    if (filter.boxedOnly && !langs.some((lang) => viewCell(model, lang, board.thresholds)?.box)) return false;
    return true;
  });
  // By size: open models from the smallest up, then cloud models (which have no size) by name.
  return rows.sort(filter.sort === 'name' ? byName : (a, b) => Number(b.open) - Number(a.open) || bySize(a, b));
}

/** "31B" for an open model with a known size. */
export const sizeLabel = (model: BoardModel): string | null => (model.paramsB !== undefined ? `${Number.isInteger(model.paramsB) ? model.paramsB : model.paramsB.toFixed(1)}B` : null);
