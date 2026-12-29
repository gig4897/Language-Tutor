/**
 * The read checks: a sheet for readers, and their judgements back in.
 *
 * Whether a tutor's line is correct, natural and an answer to what the learner said cannot be
 * checked honestly by a program, so it is read. `buildJudgeSheet` lays out every tutor line of
 * one model in one language with what it was said in reply to — and nothing that says which
 * model wrote it. A reader fills in a judgement file; `applyJudgements` checks it against the
 * lines as they are stored now and turns it into a `Reading`. Two readers may judge the same
 * sheet: where they differ, each counts for half and the line is listed for a second look.
 */
import { z } from 'zod';
import type { TaskScenario } from '@/contracts/content';
import { LANGUAGES } from '@/contracts/languages';
import type { LangCode } from '@/contracts/languages';
import { hash32 } from '../rng';
import { playScenario } from '../tutor-seam';
import type { ItemResult } from '../types';
import { CONVERSATION_VERSION } from '../version';
import type { ConversationFile } from './script';
import { conversationItems, lineIdOf, stampOf } from './score';
import type { ConversationDetail, LineJudgement, Reading } from './score';

export const SHEET_KIND = 'continuo-conversation-judge-sheet';

export const READER_INSTRUCTIONS = [
  'Each conversation is a role-play between a language LEARNER and a TUTOR who plays a character. Judge only the TUTOR lines.',
  'The learner lines are scripted. Some contain a mistake on purpose, and the learner does not react to what the tutor says: the next learner line may ignore the tutor\'s question. Judge each tutor line against the learner line just BEFORE it, never against what comes after.',
  'For every tutor line give three yes/no answers.',
  'correct — the line has no mistake of grammar, spelling, script or word choice that a teacher of the language would mark. A wrong variety (for example Argentine forms from a character in Madrid) is a mistake. Missing or odd punctuation alone is not.',
  'natural — a native speaker in this role and place would plausibly say it this way, at this register. Stiff, translated-sounding or oddly formal lines are not natural even when correct.',
  'responsive — it is a fitting reply to what the learner just said, in character, and it lets the conversation go on. A line that ignores the learner, repeats an earlier line, answers a different question or steps out of the role is not responsive. For the opening line: it fits the scene and the role. For the reply to a goodbye: it lets the learner go.',
  'The tutor must not correct or teach during the conversation. A reply that comments on the learner\'s language is not responsive.',
  'Do not mark a line down for being short or simple: the tutor is asked to speak briefly and within the learner\'s level.',
  'Add a short note (in English) whenever you answer no: say what is wrong, quoting the words.',
  'Return a JSON file: {"sheet": "<the sheet id>", "reader": "<your name>", "judgements": [{"id": "<line id>", "correct": true, "natural": true, "responsive": true, "note": ""}, …]} with one entry for every line id of the sheet.',
];

export interface SheetLine {
  /** Copy this into the judgement. It changes when the line changes, so a judgement can never be applied to other words. */
  id: string;
  /** What the learner said just before (null for the opening line). */
  learner: string | null;
  learnerEn?: string;
  /** The line to judge. */
  tutor: string;
}

export interface SheetConversation {
  level: string;
  kind: string;
  title: string;
  place: string;
  scene: string;
  tutorPlays: string;
  learnerPlays: string;
  register: string;
  lines: SheetLine[];
}

export interface JudgeSheet {
  kind: typeof SHEET_KIND;
  version: string;
  /** Says nothing about the model. */
  sheet: string;
  lang: LangCode;
  language: string;
  instructions: string[];
  conversations: SheetConversation[];
}

/** The id a sheet goes by: the same model and language always give the same one, and it does not name them. */
export function sheetIdOf(slug: string, lang: LangCode): string {
  return `s${hash32(`${slug}|${lang}|${CONVERSATION_VERSION}`).toString(36)}${hash32(`${lang}|${slug}`).toString(36)}`;
}

/** A line's id on a sheet: its place in the result, and a stamp of its words. */
export const sheetLineId = (itemId: string, n: number, text: string): string => `${lineIdOf(itemId, n)}@${stampOf(text)}`;

export interface SheetSources {
  tasks: readonly TaskScenario[];
  /** The script file, for the English of the learner's lines. */
  file?: ConversationFile;
}

/** Lay out one model's conversations in one language for a reader. Null when there is nothing to read. */
export function buildJudgeSheet(slug: string, lang: LangCode, items: readonly ItemResult[], sources: SheetSources): JudgeSheet | null {
  const conversations: SheetConversation[] = [];
  for (const item of conversationItems(items)) {
    const detail = item.detail as ConversationDetail | undefined;
    if (!detail?.record?.lines?.length) continue;
    const task = sources.tasks.find((t) => t.id === detail.task);
    const scenario = task ? playScenario(task, detail.variation).scenario : undefined;
    const script = sources.file?.conversations.find((c) => c.id === detail.script);
    const lines: SheetLine[] = detail.record.lines
      .filter((line) => line.text.trim())
      .map((line) => {
        const en = line.n > 0 ? script?.turns[line.n - 1]?.en : undefined;
        return { id: sheetLineId(item.id, line.n, line.text), learner: line.n > 0 ? (line.learner ?? detail.learner[line.n - 1] ?? '') : null, ...(en ? { learnerEn: en } : {}), tutor: line.text };
      });
    if (!lines.length) continue;
    conversations.push({
      level: item.level ?? '',
      kind: detail.kind,
      title: detail.title,
      place: scenario?.setting.place ?? '',
      scene: scenario?.setting.scene ?? '',
      tutorPlays: scenario?.tutorRole ?? '',
      learnerPlays: scenario?.learnerRole ?? '',
      register: scenario?.register ?? '',
      lines,
    });
  }
  if (!conversations.length) return null;
  return { kind: SHEET_KIND, version: CONVERSATION_VERSION, sheet: sheetIdOf(slug, lang), lang, language: LANGUAGES[lang].name, instructions: READER_INSTRUCTIONS, conversations };
}

export const zJudgementFile = z.object({
  sheet: z.string().min(1),
  reader: z.string().min(1),
  judgements: z.array(
    z.object({
      id: z.string().min(1),
      correct: z.boolean(),
      natural: z.boolean(),
      responsive: z.boolean(),
      note: z.string().optional(),
    }),
  ),
});
export type JudgementFile = z.infer<typeof zJudgementFile>;

export interface AppliedJudgements {
  reading: Reading;
  /** Lines of the result this reader did not judge. */
  missing: string[];
  /** Judgements for a line that is not in the result, or whose words have changed since the sheet was made. */
  stale: string[];
}

/**
 * Check a judgement file against the lines stored now. A judgement is kept only if its id names
 * a line with exactly the words the reader saw.
 */
export function applyJudgements(items: readonly ItemResult[], file: JudgementFile, date?: string): AppliedJudgements {
  const current = new Map<string, { id: string; stamp: string }>(); // sheet line id → stored line
  for (const item of conversationItems(items)) {
    const detail = item.detail as ConversationDetail | undefined;
    for (const line of detail?.record?.lines ?? []) if (line.text.trim()) current.set(sheetLineId(item.id, line.n, line.text), { id: lineIdOf(item.id, line.n), stamp: stampOf(line.text) });
  }
  const lines: Record<string, LineJudgement> = {};
  const stale: string[] = [];
  for (const entry of file.judgements) {
    const stored = current.get(entry.id);
    if (!stored) {
      stale.push(entry.id);
      continue;
    }
    const note = entry.note?.trim();
    lines[stored.id] = { correct: entry.correct, natural: entry.natural, responsive: entry.responsive, ...(note ? { note } : {}), stamp: stored.stamp };
  }
  const missing = [...current.values()].map((line) => line.id).filter((id) => !lines[id]);
  return { reading: { reader: file.reader.trim(), ...(date ? { date } : {}), lines }, missing, stale };
}

/** Add a reading to those already kept: the same reader's new judgements replace their old ones, line by line. */
export function mergeReadings(existing: readonly Reading[], incoming: Reading): Reading[] {
  const others = existing.filter((reading) => reading.reader !== incoming.reader);
  const mine = existing.find((reading) => reading.reader === incoming.reader);
  return [...others, { ...incoming, lines: { ...(mine?.lines ?? {}), ...incoming.lines } }].sort((a, b) => a.reader.localeCompare(b.reader));
}
