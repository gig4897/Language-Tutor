/**
 * The model board the website shows (public/models/board.json): a summary of the published
 * results, with the recommendation worked out for every model × language.
 *
 * It is generated next to docs/models/README.md from the same result files and checked against
 * the contract (`zModelBoard`) before it is written. Nothing is left out of it: every model that
 * has a result is listed, and the recommendation is a mark on a cell, never a filter.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { LANG_CODES } from '../../src/contracts/languages';
import type { LangCode } from '../../src/contracts/languages';
import { BOARD_LEVELS, MODEL_BOARD_PATH, zModelBoard } from '../../src/contracts/model-board';
import type { BoardCell, BoardModel, ModelBoard } from '../../src/contracts/model-board';
import { EXAM_VERSION, LIVE_PROMPTS_EDITION, NOT_SAT, THRESHOLDS, judge, recommend } from '../../src/qualify';
import type { ConversationSummary, Judgement, Recommendation, Thresholds } from '../../src/qualify';
import { ROOT } from './lib';
import { metaOf } from './models';
import type { LangResult, ModelResultFile } from './report';

/** Where the board is written: the app serves `public/` at the site root. */
export const BOARD_FILE = join(ROOT, 'public', MODEL_BOARD_PATH.replace(/^\//, ''));

/** Whole points, rounded DOWN, as on the page: a score never shows as a cut-off it did not reach. */
const points = (x: number): number => Math.max(0, Math.min(100, Math.floor(x * 100 + 1e-6)));
const cut = (x: number) => Math.round(x * 100);

/** What it takes to run an open model yourself, in plain words (4-bit quantised weights). */
export function hardwareFor(paramsB: number | undefined): string | undefined {
  if (!paramsB) return undefined;
  if (paramsB <= 1.5) return 'Almost any computer: 4 GB of memory';
  if (paramsB <= 5) return '8 GB of memory; no graphics card needed';
  if (paramsB <= 9.5) return '16 GB of memory, or a graphics card with 8 GB';
  if (paramsB <= 16) return 'A graphics card with 12 GB, or 24 GB of memory';
  if (paramsB <= 36) return 'A graphics card with 24 GB, or a Mac with 32–48 GB';
  if (paramsB <= 80) return 'Two 24 GB graphics cards, or a Mac with 64 GB';
  if (paramsB <= 130) return 'A workstation: 80 GB or more of graphics memory, or a Mac with 96–128 GB';
  return 'A server with several large graphics cards';
}

export const BOARD_RULES: string[] = [
  `Fit means ${cut(THRESHOLDS.good.overall)} or more out of 100 on the exam paper and, once a model has sat it, ${cut(THRESHOLDS.conversation.good)} or more in the conversation test. Usable means ${cut(THRESHOLDS.marginal.overall)} or more on both.`,
  `We recommend a model for a language only if it is fit at every level of training: ${cut(THRESHOLDS.recommend.basic)} or more on beginner (A1–A2) material, ${cut(THRESHOLDS.recommend.intermediate)} or more on intermediate (B1–B2) material, and ${cut(THRESHOLDS.conversation.level)} or more in conversation at each of ${BOARD_LEVELS.join(', ')}.`,
  'The conversation test is eight whole conversations per language through the app\'s own tutor, with a scripted learner. A recommendation needs every tutor line of them to have been read for correct, natural language that answers the learner.',
  'So far that reading has been done by an AI reader that was not told which model wrote the lines. No native speaker has checked it yet.',
  'A recommendation also needs a complete result on the current exam paper. Results from an earlier paper, or from the short check, are shown but never recommended.',
  'A dashed box means the model has passed every automatic check, the conversation test included, and its conversations have still to be read. A model that has not sat the conversation test has no box, however well it did on paper.',
  'Every result is shown and any model can be used. The boxes are our advice, not a limit.',
];

/**
 * The conversation test of a result, if it still counts: it says how a model plays the tutor under
 * the instructions the app gives it today, so one sat under an earlier edition is set aside.
 */
export const talkOf = (result: LangResult | undefined): ConversationSummary | null =>
  result?.conversation && (result.livePrompts ?? 1) === LIVE_PROMPTS_EDITION ? result.conversation : null;

const SET_ASIDE = "Its conversations were played with an earlier version of the tutor's instructions, so they are not counted.";

export interface CellView {
  judgement: Judgement;
  recommendation: Recommendation;
  /** The result is the full exam on the current paper, sat to the end. */
  complete: boolean;
  current: boolean;
}

/**
 * Judge one stored result and work out its recommendation. `current` is false for results that
 * come from an archive (an earlier paper); `thresholds` lets the page re-judge an archive as it
 * was published.
 */
export function viewOf(lang: LangCode, result: LangResult | undefined, options: { current?: boolean; thresholds?: Thresholds } = {}): CellView | null {
  if (!result || result.error || !Object.keys(result.sections).length) return null;
  const judgement = judge(lang, result.sections, result.speed, options.thresholds ?? THRESHOLDS, result.bands, talkOf(result));
  const current = (options.current ?? true) && result.examVersion === EXAM_VERSION;
  const complete = result.size === 'full';
  return { judgement, recommendation: recommend(judgement, { complete, current }, options.thresholds ?? THRESHOLDS), complete, current };
}

function lostAnswers(result: LangResult): number {
  return result.items.filter((item) => item.error && !item.skipped).length;
}

function cellOf(lang: LangCode, result: LangResult | undefined, current: boolean): BoardCell | null {
  const view = viewOf(lang, result, { current });
  if (!view || !result) return null;
  const { judgement, recommendation } = view;
  const stale = !view.current || !view.complete;
  const notes: string[] = [];
  if (stale) notes.push(!view.current ? 'From an earlier exam paper; not tested again on the current one.' : 'From the short check, not the full exam.');
  if (judgement.beginnersOnly) notes.push(`Fit for beginners only: ${points(judgement.intermediate ?? 0)} on intermediate (B1–B2) material.`);
  if (judgement.conversation !== 'untested' && judgement.verdict !== judgement.paperVerdict) notes.push(`Held back by the conversation test (${points(judgement.conversationScore ?? 0)}).`);
  const setAside = !stale && !!result.conversation && !talkOf(result);
  if (setAside) notes.push(SET_ASIDE);
  // Why a fit model has no box: the first thing that stands in the way.
  if (!stale && judgement.paperVerdict === 'good' && !recommendation.recommended && !recommendation.provisional) {
    for (const reason of recommendation.missing) if (!(setAside && reason === NOT_SAT) && !notes.some((note) => note.startsWith('Fit for beginners only') && reason.startsWith('Intermediate')) && notes.length < 3) notes.push(reason);
  }
  if (!stale && judgement.conversation === 'unread' && recommendation.provisional) notes.push('Conversation test sat; its lines have not been read yet.');
  const lost = lostAnswers(result);
  if (lost >= 3 && notes.length < 3) notes.push(`${lost} answers were lost to failed or timed-out requests and scored 0.`);
  const cell: BoardCell = {
    score: points(judgement.score),
    verdict: judgement.verdict,
    ...(judgement.basic !== undefined ? { basic: points(judgement.basic) } : {}),
    ...(judgement.intermediate !== undefined ? { intermediate: points(judgement.intermediate) } : {}),
    ...(judgement.conversation !== 'untested'
      ? {
          conversation: {
            score: points(judgement.conversationScore ?? 0),
            byLevel: Object.fromEntries(BOARD_LEVELS.flatMap((level) => (judgement.conversationByLevel?.[level] !== undefined ? [[level, points(judgement.conversationByLevel[level] as number)]] : []))),
            read: judgement.conversation === 'read',
          },
        }
      : {}),
    recommended: !stale && recommendation.recommended,
    ...(!stale && recommendation.provisional ? { provisional: true } : {}),
    ...(notes.length ? { notes: notes.slice(0, 3) } : {}),
    ...(stale ? { stale: true } : {}),
  };
  return cell;
}

/** The id a model goes by on the board: what you type to connect it, plus the variant when the same model was run two ways. */
export function boardIdOf(file: ModelResultFile): string {
  return `${file.model}${file.variant ? `#${file.variant.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : ''}`;
}

function modelOf(file: ModelResultFile, current: boolean): BoardModel | null {
  const meta = metaOf(file.model);
  const local = file.endpoint === 'local' || file.selfHosted === true;
  // The local rows of the first ladder were 4-bit builds on a CPU; of anyone else's server we only know that it is theirs.
  const ours = file.endpoint === 'local' && !current;
  const results: BoardModel['results'] = {};
  for (const lang of LANG_CODES) {
    const cell = cellOf(lang, file.languages[lang], current);
    if (cell) results[lang] = cell;
  }
  if (!Object.keys(results).length) return null;
  // A model we know nothing about that runs on someone's own machine has open weights by definition.
  const open = meta ? meta.open : local;
  const notes = [meta?.note, file.variant ? `run with ${file.variant}` : undefined, ours ? '4-bit quantised, on a CPU' : local ? 'run on a server of one\'s own' : undefined].filter(Boolean);
  const hardware = open ? hardwareFor(meta?.paramsB) : undefined;
  return {
    id: boardIdOf(file),
    name: `${meta?.name ?? file.model}${file.variant ? ` (${file.variant})` : ''}${ours ? ' (local, 4-bit)' : local ? ' (self-hosted)' : ''}`,
    family: meta?.family ?? (file.model.includes('/') ? (file.model.split('/')[0] as string) : file.model.split(/[:\-_]/)[0] || file.model),
    open,
    ...(meta?.paramsB ? { paramsB: meta.paramsB } : {}),
    ...(hardware ? { hardware } : {}),
    ...(notes.length ? { note: notes.join('; ') } : {}),
    results,
    recommendedAll: LANG_CODES.every((lang) => results[lang]?.recommended === true),
  };
}

function order(a: BoardModel, b: BoardModel): number {
  const rank = (m: BoardModel) => (m.open ? 0 : 1);
  return rank(a) - rank(b) || (a.paramsB ?? 1e6) - (b.paramsB ?? 1e6) || a.name.localeCompare(b.name);
}

/**
 * Build the board. `files` are the current results; `archived` are results of earlier papers
 * for models that have none now (shown as stale, never recommended).
 */
export function buildBoard(files: readonly ModelResultFile[], archived: readonly ModelResultFile[] = [], generatedAt: Date = new Date()): ModelBoard {
  const now = files.map((file) => modelOf(file, true)).filter((m): m is BoardModel => !!m);
  const have = new Set(files.map((file) => file.slug));
  const before = archived.filter((file) => !have.has(file.slug)).map((file) => modelOf(file, false)).filter((m): m is BoardModel => !!m);
  const models = [...now.sort(order), ...before.sort(order)];
  const sat = now.some((model) => Object.values(model.results).some((cell) => cell?.conversation));
  const board: ModelBoard = {
    examVersion: EXAM_VERSION,
    generatedAt: generatedAt.toISOString(),
    thresholds: { fit: cut(THRESHOLDS.good.overall), usable: cut(THRESHOLDS.marginal.overall) },
    rules: BOARD_RULES,
    ...(sat ? {} : { conversationPending: true }),
    models,
  };
  // The website reads this file as it is: never write one the contract would refuse.
  return zModelBoard.parse(board);
}

export function writeBoard(files: readonly ModelResultFile[], archived: readonly ModelResultFile[] = [], path: string = BOARD_FILE): ModelBoard {
  const board = buildBoard(files, archived);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(board, null, 1)}\n`);
  return board;
}
