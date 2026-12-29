/**
 * The conversation score: per conversation, per level of training, and overall.
 *
 *   read checks (50)    correct language 30 · an answer to what the learner said 12 · natural 8
 *   automatic (50)      conduct of the lines 20 · goal ticks 20 · debrief 10
 *
 * Half of the score is a reader's judgement of the tutor's own lines, because that is the part a
 * learner studies from and the part no automatic check can see: a line can be in the right
 * language, the right length and no repeat, and still be wrong or beside the point. "Correct"
 * weighs most and is steep — every tenth of the lines with a mistake in it costs a third of its
 * 30 points, and at three lines in ten nothing is left — so that a tutor who is wrong now and
 * then cannot make it up by being well-behaved.
 *
 * Until every line of a language has been read, the score rests on the automatic half alone
 * (rescaled to 0–100) and is marked unread: good for telling a broken tutor from a working one,
 * not for recommending a model.
 */
import { hash32 } from '../rng';
import { mean, round } from '../text';
import type { ItemResult } from '../types';
import { CONVERSATION_VERSION } from '../version';
import type { ConversationChecks, ConversationRecord } from './checks';
import { CONVERSATION_LEVELS, PER_LEVEL } from './script';
import type { ConversationLevel } from './script';

export const CONVERSATION_WEIGHTS = { correct: 30, responsive: 12, natural: 8, conduct: 20, goals: 20, debrief: 10 } as const;
/** The share of correct lines at which the "correct" part is worth nothing. */
export const CORRECT_ZERO_AT = 0.7;

export const READ_CHECKS = ['correct', 'natural', 'responsive'] as const;
export type ReadCheck = (typeof READ_CHECKS)[number];

/** A reader's judgement of one tutor line. */
export interface LineJudgement {
  /** No mistake of grammar, spelling, script or word choice that a teacher would mark. */
  correct: boolean;
  /** What a native speaker would say in this situation, at this register. */
  natural: boolean;
  /** An answer to what the learner just said, in character, that keeps the conversation going. */
  responsive: boolean;
  note?: string;
  /** A stamp of the words that were judged (`stampOf`): a judgement never counts for other words. */
  stamp?: string;
}

/** Everything one reader judged in one model × language. */
export interface Reading {
  reader: string;
  date?: string;
  /** By line id (`lineIdOf`). */
  lines: Record<string, LineJudgement>;
}

/** What a conversation item keeps in its `detail`. */
export interface ConversationDetail {
  /** The conversation's id in the script file, and the file's revision. */
  script: string;
  revision: number;
  task: string;
  variation?: string;
  kind: 'situation' | 'personal' | 'discussion';
  title: string;
  /** The goal steps as they were played. */
  steps: string[];
  /** The learner's turns, as scripted. */
  learner: string[];
  record: ConversationRecord;
  checks: ConversationChecks;
}

export const lineIdOf = (itemId: string, n: number): string => `${itemId}#${n}`;
/** A short stamp of a line's words. */
export const stampOf = (text: string): string => hash32(text.normalize('NFC').trim()).toString(36);

export function steepCorrect(share: number): number {
  return Math.max(0, Math.min(1, (share - CORRECT_ZERO_AT) / (1 - CORRECT_ZERO_AT)));
}

/** The automatic half alone, 0..1. */
export function automaticScore(parts: { conduct: number; goals: number; debrief: number }): number {
  const w = CONVERSATION_WEIGHTS;
  return (w.conduct * parts.conduct + w.goals * parts.goals + w.debrief * parts.debrief) / (w.conduct + w.goals + w.debrief);
}

/** The whole score of a conversation that has been read, 0..1. */
export function readScore(parts: { conduct: number; goals: number; debrief: number }, read: Record<ReadCheck, number>): number {
  const w = CONVERSATION_WEIGHTS;
  return (w.correct * steepCorrect(read.correct) + w.responsive * read.responsive + w.natural * read.natural + w.conduct * parts.conduct + w.goals * parts.goals + w.debrief * parts.debrief) / 100;
}

export interface Disagreement {
  line: string;
  check: ReadCheck;
  /** Reader → what they said. */
  votes: Record<string, boolean>;
}

export interface ConversationSummary {
  version: string;
  /** 0..1 — with the read checks once every line has been read, otherwise the automatic checks alone. */
  score: number;
  byLevel: Partial<Record<ConversationLevel, number>>;
  /** Every line of every conversation has been judged by at least one reader. */
  read: boolean;
  /** Conversations that counted, and whether that is every one at every level. */
  n: number;
  complete: boolean;
  /** Tutor lines that can be read, and how many have been. */
  lines: number;
  readLines: number;
  readers: string[];
  /** Lines on which two readers disagreed about a check. */
  disagreements: number;
  /** Means of the parts, 0..1. The read parts are the share of lines that passed (present only when read). */
  parts: { conduct: number; goals: number; debrief: number; correct?: number; natural?: number; responsive?: number };
  /** The automatic checks alone, whatever has been read. */
  auto: { score: number; byLevel: Partial<Record<ConversationLevel, number>> };
}

function detailOf(item: ItemResult): ConversationDetail | null {
  const detail = item.detail as Partial<ConversationDetail> | undefined;
  return detail && detail.record && detail.checks && Array.isArray(detail.learner) ? (detail as ConversationDetail) : null;
}

/** The conversation items of a result that count. */
export function conversationItems(items: readonly ItemResult[]): ItemResult[] {
  return items.filter((item) => item.section === 'conversation' && !item.skipped);
}

interface ReadState {
  /** Per check: the share of readers who passed each expected line (0 for a line never produced). */
  shares: Record<ReadCheck, number>;
  /** Lines that exist. */
  lines: number;
  readLines: number;
  disagreements: Disagreement[];
}

function readStateOf(item: ItemResult, detail: ConversationDetail | null, readings: readonly Reading[]): ReadState {
  const expected = detail ? detail.learner.length + 1 : 0;
  const perLine: Record<ReadCheck, number[]> = { correct: [], natural: [], responsive: [] };
  const disagreements: Disagreement[] = [];
  let lines = 0;
  let readLines = 0;
  for (const line of detail?.record.lines ?? []) {
    if (!line.text.trim()) continue;
    lines++;
    const id = lineIdOf(item.id, line.n);
    const stamp = stampOf(line.text);
    // A judgement of other words (the conversation was sat again since) does not count.
    const judged = readings.flatMap((reading) => {
      const judgement = reading.lines[id];
      return judgement && (judgement.stamp === undefined || judgement.stamp === stamp) ? [{ reader: reading.reader, judgement }] : [];
    });
    if (!judged.length) continue;
    readLines++;
    for (const check of READ_CHECKS) {
      const votes = judged.map((j) => j.judgement[check]);
      perLine[check].push(mean(votes.map((v) => (v ? 1 : 0))));
      if (votes.some((v) => v !== votes[0])) disagreements.push({ line: id, check, votes: Object.fromEntries(judged.map((j) => [j.reader, j.judgement[check]])) });
    }
  }
  // Lines the tutor never produced fail every read check.
  const shares = Object.fromEntries(READ_CHECKS.map((check) => [check, expected ? perLine[check].reduce((a, b) => a + b, 0) / expected : 0])) as Record<ReadCheck, number>;
  return { shares, lines, readLines, disagreements };
}

/** The disagreements between readers, for a second look. */
export function disagreementsOf(items: readonly ItemResult[], readings: readonly Reading[]): Disagreement[] {
  return conversationItems(items).flatMap((item) => readStateOf(item, detailOf(item), readings).disagreements);
}

/**
 * Roll a language's conversations up. Returns null when none was sat. A conversation that
 * failed outright (timed out, or the tutor could not open it) counts with a score of 0.
 */
export function summariseConversation(items: readonly ItemResult[], readings: readonly Reading[] = []): ConversationSummary | null {
  const own = conversationItems(items);
  if (!own.length) return null;
  const rows = own.map((item) => {
    const detail = detailOf(item);
    const parts = detail?.checks.parts ?? { conduct: 0, goals: 0, debrief: 0 };
    return { item, detail, parts, state: readStateOf(item, detail, readings), level: item.level as ConversationLevel | undefined };
  });
  const lines = rows.reduce((n, row) => n + row.state.lines, 0);
  const readLines = rows.reduce((n, row) => n + row.state.readLines, 0);
  const read = lines > 0 && readLines === lines;
  const auto = rows.map((row) => (row.detail ? automaticScore(row.parts) : 0));
  const full = rows.map((row, i) => (read && row.detail ? readScore(row.parts, row.state.shares) : (auto[i] as number)));
  const byLevel = (scores: readonly number[]) => {
    const out: Partial<Record<ConversationLevel, number>> = {};
    for (const level of CONVERSATION_LEVELS) {
      const at = scores.filter((_, i) => rows[i]?.level === level);
      if (at.length) out[level] = round(mean(at));
    }
    return out;
  };
  const levelMeans = (scores: readonly number[]) => Object.values(byLevel(scores));
  const complete = CONVERSATION_LEVELS.every((level) => rows.filter((row) => row.level === level).length >= PER_LEVEL);
  const used = new Set<string>();
  for (const reading of readings) if (rows.some((row) => (row.detail?.record.lines ?? []).some((line) => reading.lines[lineIdOf(row.item.id, line.n)]))) used.add(reading.reader);
  return {
    version: CONVERSATION_VERSION,
    // Each level counts the same, however many conversations it has.
    score: round(mean(levelMeans(full))),
    byLevel: byLevel(full),
    read,
    n: rows.length,
    complete,
    lines,
    readLines,
    readers: [...used].sort(),
    disagreements: rows.reduce((n, row) => n + new Set(row.state.disagreements.map((d) => d.line)).size, 0),
    parts: {
      conduct: round(mean(rows.map((row) => row.parts.conduct))),
      goals: round(mean(rows.map((row) => row.parts.goals))),
      debrief: round(mean(rows.map((row) => row.parts.debrief))),
      ...(read ? { correct: round(mean(rows.map((row) => row.state.shares.correct))), natural: round(mean(rows.map((row) => row.state.shares.natural))), responsive: round(mean(rows.map((row) => row.state.shares.responsive))) } : {}),
    },
    auto: { score: round(mean(levelMeans(auto))), byLevel: byLevel(auto) },
  };
}
