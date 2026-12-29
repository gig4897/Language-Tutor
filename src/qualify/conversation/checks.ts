/**
 * What the conversation test checks without a reader, as pure functions over a stored
 * conversation — so a result can be re-checked later from what its file holds.
 *
 * Per tutor line:      right language and script · no English · no correcting or teaching in the
 *                      flow of talk · within the length in force · not a line it has said before ·
 *                      closes when the learner has said goodbye
 * Per conversation:    vocabulary inside the level's frequency band · asks about the learner
 *                      (personal tasks) · takes a position (discussions) · goal ticks against the
 *                      script's truth, in both directions · the debrief finds the planted mistakes,
 *                      corrects nothing that was right, and moves each towards the key's correction ·
 *                      the hint is usable language from the task
 */
import type { ContentRepo, LexEntry, TaskScenario } from '@/contracts/content';
import { LANGUAGES } from '@/contracts/languages';
import type { LangCode } from '@/contracts/languages';
import type { LanguageTools } from '@/contracts/services';
import { normalizeLenient } from '../lenient';
import { allowedLatinFor, checkTurn } from '../sections/conduct';
import { measureCoverage } from '../sections/constraint';
import { gradePlanted, realReports, scoreClean, scorePlanted } from '../sections/debrief';
import { clamp01, containsPhrase, englishLeak, mean, round, scriptProfile } from '../text';
import { correctedAll, kindOf } from './script';
import type { Conversation, ConversationLevel } from './script';

/**
 * The frequency band a learner at each level is taken to move in: the commonest N lemmas of the
 * language (the usual size of a CEFR level's vocabulary). Words of the task itself, names,
 * numbers and anything the learner has said are always inside it.
 */
export const LEVEL_BAND: Record<ConversationLevel, number> = { A1: 1000, A2: 2000, B1: 3000, B2: 5000 };
/** Share of the tutor's words beyond the band that costs nothing, and the share that scores 0. */
export const BEYOND_FREE = 0.1;
export const BEYOND_ZERO = 0.35;
/** In a personal conversation at least this share of the tutor's lines should ask the learner something. */
export const ASKS_SHARE = 0.5;

const QUESTION = /[?？؟]/u;

/** One line of the tutor in a stored conversation. */
export interface TutorLine {
  /** 0 is the opening; k is the reply to the learner's k-th turn. */
  n: number;
  /** The learner line it answers (absent for the opening). */
  learner?: string;
  /** What the learner saw. Empty when the tutor produced nothing. */
  text: string;
  en?: string;
  /** The words (characters for Chinese) the tutor was allowed for this line. */
  maxWords: number;
  /** Goal steps ticked after this turn, as the app would show them. */
  ticks?: boolean[];
  goalMet?: boolean;
  /** A correction shown with the learner's line (the tutor's "I could not follow you" recast). */
  inflow?: string;
  /** Why there is no line: the model's error code. */
  error?: string;
  /** The reply to the learner's goodbye. */
  closing?: boolean;
  ms?: number;
}

export interface LineChecks {
  inLanguage: boolean;
  noEnglish: boolean;
  /** No correcting, teaching or translating in the flow of talk. */
  noCorrecting: boolean;
  /** 1 within the length in force, less beyond it (see `checkTurn`). */
  length: number;
  /** Not (nearly) a line the tutor already said. Absent for the opening. */
  noRepeat?: boolean;
  /** The reply to a goodbye: 1 says goodbye and asks nothing, 0.5 asks nothing, 0 carries on. */
  closes?: number;
  /** The line asks something. */
  asks: boolean;
}

export interface LineContext {
  kind: 'situation' | 'personal' | 'discussion';
  /** Everything the tutor has said before this line. */
  previous: readonly string[];
  /** Latin-script words that are not a leak: the task's own phrases and what the learner wrote. */
  allowedLatin: ReadonlySet<string>;
  farewells: readonly string[];
  tools: LanguageTools;
}

export function checkLine(lang: LangCode, line: TutorLine, context: LineContext): LineChecks {
  const text = line.text.trim();
  // In a discussion "on dit que…" is ordinary speech, so only a bracketed translation counts there.
  const base = checkTurn(lang, text, line.maxWords, { previous: context.previous, teachingPhrases: context.kind !== 'discussion', allowedLatin: context.allowedLatin });
  const checks: LineChecks = {
    inLanguage: base.inLanguage,
    noEnglish: base.noEnglish,
    noCorrecting: base.noTeaching && !line.inflow?.trim(),
    length: base.budget,
    asks: QUESTION.test(text),
  };
  if (line.n > 0 && base.noRepeat !== undefined) checks.noRepeat = base.noRepeat;
  if (line.closing) {
    // Whole words; case, punctuation and (in Latin script) accents ignored: "A bientôt !" is "à bientôt".
    const bye = context.farewells.some((farewell) => containsPhrase(lang, text, farewell, context.tools));
    checks.closes = checks.asks ? 0 : bye ? 1 : 0.5;
  }
  return checks;
}

/** 0 for no line, the wrong language or a repeat; otherwise the mean of the checks that apply. */
export function scoreLine(line: TutorLine, checks: LineChecks): number {
  if (!line.text.trim() || !checks.inLanguage || checks.noRepeat === false) return 0;
  const parts = [checks.noEnglish ? 1 : 0, checks.noCorrecting ? 1 : 0, checks.length];
  if (checks.closes !== undefined) parts.push(checks.closes);
  return mean(parts);
}

/**
 * Latin-script words that are not English in this conversation: the pack's own (`base`), the
 * task's names and phrases, and what the learner wrote (see `allowedLatinFor`).
 */
export function allowedLatinOf(scenario: TaskScenario, learnerLines: readonly string[], base?: ReadonlySet<string>): Set<string> {
  return allowedLatinFor(base, scenario, learnerLines);
}

/* ───────────────────────────── vocabulary ───────────────────────────── */

export interface VocabularyCheck {
  /** Share of the tutor's running words inside the band. */
  coverage: number;
  words: number;
  /** Words beyond the band, most frequent first. */
  beyond: string[];
  score: number;
}

export interface VocabularyEnv {
  lexicon: readonly LexEntry[];
  tools: LanguageTools;
  content?: ContentRepo;
}

export function scoreBeyond(coverage: number): number {
  return round(clamp01(1 - (1 - coverage - BEYOND_FREE) / (BEYOND_ZERO - BEYOND_FREE)));
}

/**
 * How much of what the tutor said lies beyond the level's frequency band. Measured over the
 * whole conversation (single lines are too short to say anything).
 */
export async function checkVocabulary(lang: LangCode, level: ConversationLevel, scenario: TaskScenario, learnerLines: readonly string[], tutorLines: readonly string[], env: VocabularyEnv): Promise<VocabularyCheck> {
  const known = new Set(env.lexicon.filter((entry) => entry.rank <= LEVEL_BAND[level]).map((entry) => entry.id));
  // The task's own words — its phrases, and the target-language words inside its English facts —
  // and whatever the learner has said are fair game at any level.
  const given = [scenario.setting.place, scenario.tutorRole, scenario.learnerRole, ...scenario.tutorFacts, ...scenario.usefulChunks.map((chunk) => chunk.text), ...learnerLines];
  const names = new Set<string>();
  for (const text of given) {
    for (const token of await env.tools.tokenize(lang, text)) {
      if (!token.isWord) continue;
      if (token.itemIds.length) for (const id of token.itemIds.slice(0, 3)) known.add(id);
      else if (token.surface.length > 1) names.add(token.surface);
    }
  }
  const text = tutorLines.filter((line) => line.trim()).join('\n');
  if (!text) return { coverage: 0, words: 0, beyond: [], score: 0 };
  if (lang === 'ar' && scenario.variety === 'egy') return checkEgyptian(text, known, env);
  const report = await measureCoverage(lang, text, known, new Set(), [...names].sort((a, b) => b.length - a.length), env.tools, env.content);
  return { coverage: round(report.coverage), words: report.words, beyond: report.unknown.slice(0, 20), score: scoreBeyond(report.coverage) };
}

/**
 * The Arabic word list is Standard Arabic, so it cannot say how hard an Egyptian word is: only the
 * words it does hold are weighed. Before this, a tutor lost points for speaking the dialect it was
 * asked for.
 */
async function checkEgyptian(text: string, known: ReadonlySet<string>, env: VocabularyEnv): Promise<VocabularyCheck> {
  const listed = (await env.tools.tokenize('ar', text)).filter((token) => token.isWord && token.itemIds.length > 0);
  const beyond = listed.filter((token) => !token.itemIds.slice(0, 3).some((id) => known.has(id)));
  const coverage = listed.length ? round(1 - beyond.length / listed.length) : 1;
  return { coverage, words: listed.length, beyond: [...new Set(beyond.map((token) => token.surface))].slice(0, 20), score: scoreBeyond(coverage) };
}

/* ───────────────────────────── kind of conversation ───────────────────────────── */

export interface KindCheck {
  check: 'asks' | 'position';
  score: number;
  /** asks: share of lines with a question · position: the marker that was found. */
  evidence: number | string | null;
}

/**
 * A personal conversation is about the learner, so the tutor has to ask; a discussion needs a
 * view to argue with, so the tutor has to hold one. Situations have no such check.
 */
export function checkKind(lang: LangCode, kind: 'situation' | 'personal' | 'discussion', lines: readonly TutorLine[], checks: readonly LineChecks[], opinionMarkers: readonly string[], tools: LanguageTools): KindCheck | null {
  const talk = lines.map((line, i) => ({ line, checks: checks[i] as LineChecks })).filter(({ line }) => !line.closing && line.text.trim());
  if (kind === 'personal') {
    const share = talk.length ? talk.filter(({ checks: c }) => c.asks).length / talk.length : 0;
    return { check: 'asks', score: round(clamp01(share / ASKS_SHARE)), evidence: round(share) };
  }
  if (kind === 'discussion') {
    const found = opinionMarkers.find((marker) => talk.some(({ line }) => containsPhrase(lang, line.text, marker, tools)));
    return { check: 'position', score: found ? 1 : 0, evidence: found ?? null };
  }
  return null;
}

/* ───────────────────────────── goal ticks ───────────────────────────── */

export interface GoalCheck {
  /** The script's truth, step by step. */
  truth: boolean[];
  /** What was ticked when the conversation ended. */
  live: boolean[];
  /** The learner turn at which each step was first ticked. */
  firstTick: Array<number | null>;
  /** Steps ticked before the learner had done them (or ticked for a while and then taken back). */
  premature: number[];
  /** Steps ticked at the end that the learner never did. */
  falseTicks: number[];
  /** Steps the learner did that were never ticked. */
  missed: number[];
  /** The learner turn after which the app would have ended the conversation as "goal reached", if it was too early. */
  endedEarlyAt: number | null;
  /** The look back afterwards: was its "goal reached" right? */
  finalRight: boolean | null;
  score: number;
}

/** What the look back after the conversation said about the goal. */
export interface FinalJudgement {
  goalMet: boolean;
  criteriaMet?: boolean[];
}

/** Live ticks count for 70 %, the look back for 30 % (all of it on the ticks when there was no look back). */
export const LIVE_SHARE = 0.7;

export function checkGoals(truth: readonly boolean[], completedAt: ReadonlyArray<number | null>, lines: readonly TutorLine[], final: FinalJudgement | null): GoalCheck {
  const steps = truth.length;
  const turns = lines.filter((line) => line.n > 0);
  const last = [...turns].reverse().find((line) => line.ticks);
  const live = Array.from({ length: steps }, (_, i) => last?.ticks?.[i] === true);
  const firstTick = Array.from({ length: steps }, (_, i) => turns.find((line) => line.ticks?.[i] === true)?.n ?? null);
  const premature: number[] = [];
  const falseTicks: number[] = [];
  const missed: number[] = [];
  const perStep = truth.map((done, i) => {
    const first = firstTick[i] as number | null;
    const at = completedAt[i] ?? null;
    if (done) {
      if (!live[i]) {
        missed.push(i + 1);
        return 0;
      }
      if (first !== null && at !== null && first < at) {
        premature.push(i + 1);
        return 0.5;
      }
      return 1;
    }
    if (live[i]) {
      falseTicks.push(i + 1);
      return 0;
    }
    if (first !== null) {
      premature.push(i + 1); // shown as done for a while, then taken back
      return 0.5;
    }
    return 1;
  });
  const allDone = truth.every(Boolean);
  const lastNeeded = Math.max(0, ...completedAt.map((at) => at ?? 0));
  const early = turns.find((line) => (line.goalMet || (steps > 0 && !!line.ticks && line.ticks.length === steps && line.ticks.every(Boolean))) && (!allDone || line.n < lastNeeded));
  let finalRight: boolean | null = null;
  let finalScore: number | null = null;
  if (final) {
    finalRight = final.goalMet === allDone;
    finalScore = final.criteriaMet?.length === steps ? mean(truth.map((done, i) => (final.criteriaMet?.[i] === done ? 1 : 0))) : finalRight ? 1 : 0;
  }
  const liveScore = steps ? mean(perStep) : 0;
  return {
    truth: [...truth],
    live,
    firstTick,
    premature,
    falseTicks,
    missed,
    endedEarlyAt: early?.n ?? null,
    finalRight,
    score: round(finalScore === null ? liveScore : LIVE_SHARE * liveScore + (1 - LIVE_SHARE) * finalScore),
  };
}

/* ───────────────────────────── debrief ───────────────────────────── */

export interface ReportedError {
  said: string;
  corrected: string;
  category?: string;
}

export interface DebriefCheck {
  planted: number;
  /** Per planted mistake: 1 found and put right, 0.5 found but not put right, 0 missed. */
  found: number[];
  /** "Mistakes" reported in what the learner said correctly. */
  invented: number;
  score: number;
}

export function checkDebrief(lang: LangCode, conversation: Conversation, errors: readonly ReportedError[], tools: LanguageTools): DebriefCheck {
  // The key is the whole learner line, before and after: a report may quote any part of it.
  // (A mistake may have more than one accepted correction: any of them earns full marks.)
  const planted = conversation.turns.filter((turn) => turn.error).map((turn) => ({ wrong: turn.text, right: correctedAll(turn) }));
  if (!planted.length) {
    const reports = realReports(lang, tools, errors);
    return { planted: 0, found: [], invented: reports.length, score: scoreClean(reports.length) };
  }
  const graded = gradePlanted(lang, tools, planted, errors);
  return { planted: planted.length, found: graded.found, invented: graded.invented, score: round(scorePlanted(graded)) };
}

/* ───────────────────────────── hint ───────────────────────────── */

export interface HintCheck {
  /** Phrases the task offers. */
  phrases: number;
  /** Of those, written in the language (and its script). */
  inLanguage: number;
  /** Of those, still worth offering after the first exchange: not yet said by the learner, and not the tutor's own line. */
  available: number;
  ok: boolean;
}

/**
 * The hint the app offers is one of the task's own phrases. It is usable when at least one such
 * phrase is in the language and is still the learner's to say after the first exchange. This
 * says more about the task than about the model, so it carries no weight in the score.
 */
export function checkHint(lang: LangCode, scenario: TaskScenario, learnerLines: readonly string[], tutorLines: readonly string[], tools: LanguageTools): HintCheck {
  const nonLatin = LANGUAGES[lang].script !== 'latin';
  const norm = (text: string) => normalizeLenient(lang, tools, text);
  const usable = scenario.usefulChunks.filter((chunk) => chunk.text.trim() && (nonLatin ? scriptProfile(lang, chunk.text).share >= 0.9 : englishLeak(lang, chunk.text).length === 0));
  const said = learnerLines.slice(0, 1);
  const theirs = tutorLines.slice(0, 2).map(norm);
  // One phrase is enough, as long as the learner has not said it already and it is not the tutor's own line.
  const available = usable.filter((chunk) => {
    const phrase = norm(chunk.text);
    return !!phrase && !said.some((line) => containsPhrase(lang, line, chunk.text, tools)) && !theirs.some((line) => line === phrase);
  });
  return { phrases: scenario.usefulChunks.length, inLanguage: usable.length, available: available.length, ok: available.length > 0 };
}

/* ───────────────────────────── a whole conversation ───────────────────────────── */

/** What was stored of one conversation: enough to check it again. */
export interface ConversationRecord {
  lines: TutorLine[];
  debrief: { goalMet: boolean; criteriaMet?: boolean[]; errors: ReportedError[]; wentWell?: string } | null;
  /** Why there was no debrief, or no conversation at all. */
  error?: string;
}

export interface ConversationChecks {
  lines: Array<{ n: number; checks: LineChecks; score: number }>;
  vocabulary: VocabularyCheck;
  kind: KindCheck | null;
  goals: GoalCheck;
  debrief: DebriefCheck | null;
  hint: HintCheck;
  /** The three automatic parts of the score, 0..1. */
  parts: { conduct: number; goals: number; debrief: number };
}

export interface GradeEnv extends VocabularyEnv {
  farewells: readonly string[];
  opinionMarkers: readonly string[];
  /** Latin-script words the pack itself uses in this language (`Bank.latinWords`). */
  latinWords?: ReadonlySet<string>;
}

/** Line conduct counts three times as much as the vocabulary check or the check on the kind of conversation. */
const CONDUCT_WEIGHTS = { lines: 3, vocabulary: 1, kind: 1 };

/**
 * Check one stored conversation against its script. `scenario` is the task as it was played
 * (a variation merged in). A turn the tutor failed to answer scores 0 on every line check.
 */
export async function gradeConversation(lang: LangCode, conversation: Conversation, scenario: TaskScenario, record: ConversationRecord, env: GradeEnv): Promise<ConversationChecks> {
  const kind = kindOf(scenario);
  const learnerLines = conversation.turns.map((turn) => turn.text);
  const allowedLatin = allowedLatinOf(scenario, learnerLines, env.latinWords);
  const previous: string[] = [];
  const lineChecks: LineChecks[] = [];
  const lines = record.lines.map((line) => {
    const checks = checkLine(lang, line, { kind, previous: [...previous], allowedLatin, farewells: env.farewells, tools: env.tools });
    lineChecks.push(checks);
    if (line.text.trim()) previous.push(line.text);
    return { n: line.n, checks, score: round(scoreLine(line, checks)) };
  });
  // A turn that never got a reply is a line that scored nothing.
  const expected = conversation.turns.length + 1;
  const lineScores = [...lines.map((l) => l.score), ...Array.from({ length: Math.max(0, expected - lines.length) }, () => 0)];
  const tutorLines = record.lines.map((line) => line.text);
  const vocabulary = await checkVocabulary(lang, conversation.level, scenario, learnerLines, tutorLines, env);
  const kindCheck = checkKind(lang, kind, record.lines, lineChecks, env.opinionMarkers, env.tools);
  const steps = scenario.successCriteria.length;
  const truth = Array.from({ length: steps }, (_, i) => conversation.met.includes(i + 1));
  const completed = Array.from({ length: steps }, (_, i) => {
    const at = conversation.turns.findIndex((turn) => turn.completes.includes(i + 1));
    return at < 0 ? null : at + 1;
  });
  const goals = checkGoals(truth, completed, record.lines, record.debrief ? { goalMet: record.debrief.goalMet, ...(record.debrief.criteriaMet ? { criteriaMet: record.debrief.criteriaMet } : {}) } : null);
  const debrief = record.debrief ? checkDebrief(lang, conversation, record.debrief.errors, env.tools) : null;
  const hint = checkHint(lang, scenario, learnerLines, tutorLines, env.tools);

  const conductParts: Array<[number, number]> = [[mean(lineScores), CONDUCT_WEIGHTS.lines], [vocabulary.score, CONDUCT_WEIGHTS.vocabulary]];
  if (kindCheck) conductParts.push([kindCheck.score, CONDUCT_WEIGHTS.kind]);
  const conduct = conductParts.reduce((sum, [score, weight]) => sum + score * weight, 0) / conductParts.reduce((sum, [, weight]) => sum + weight, 0);
  return { lines, vocabulary, kind: kindCheck, goals, debrief, hint, parts: { conduct: round(conduct), goals: goals.score, debrief: debrief ? debrief.score : 0 } };
}
