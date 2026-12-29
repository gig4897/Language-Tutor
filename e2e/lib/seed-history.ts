/**
 * Builds an export file for a learner with a history worth looking at: four weeks of steady
 * study, then six weeks away. Run with tsx:
 *
 *   pnpm exec tsx e2e/lib/seed-history.ts <out.json> [lang] [away|right]
 *
 *   away   (default) nothing since: today is the 43rd day without a measurement.
 *   right  the same, plus a session today with right answers: every overdue word that comes
 *          up recalled at the first try, the text understood.
 *
 * (The session with WRONG answers is not seeded: flow G plays it in the app itself.)
 *
 * Every event comes from the engine's own `record.*` helpers (and `placementEvents`), with real
 * item ids from the language's lexicon pack, stamped in the past. The spec imports the file
 * through the app's own Import, so the events reach the device's store the way a learner's
 * backup would — nothing is written behind the app's back.
 *
 * The last line printed is a JSON summary of what the ENGINE says about this log, including
 * the exact score at the end of the last study day and today, for the spec to hold the app to.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ActivityPlan, LangCode, LearnEvent, LexEntry, NewEvent } from '../../src/contracts';
import { createEngine, record } from '../../src/engine';

const out = process.argv[2];
const lang = (process.argv[3] ?? 'fr') as LangCode;
const variant = process.argv[4] ?? 'away';
if (!out || !['away', 'right'].includes(variant)) throw new Error('usage: tsx e2e/lib/seed-history.ts <out.json> [lang] [away|right]');

const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const STUDY_DAYS = 28;
const AWAY_DAYS = 42; // six weeks
/** Day numbers count from the first study day; today is the day after the six weeks. */
const TODAY = STUDY_DAYS + AWAY_DAYS;

const lexicon = JSON.parse(readFileSync(path.resolve(`public/packs/${lang}/lexicon.json`), 'utf8')) as LexEntry[] | { entries: LexEntry[] };
const words: LexEntry[] = (Array.isArray(lexicon) ? lexicon : lexicon.entries).slice(0, 400);

// Past days are stamped at noon in the machine's own zone; today's session a quarter of an hour ago.
const now = Date.now();
const noon = new Date(now);
noon.setHours(12, 0, 0, 0);
const sittingAt = (day: number): number => (day === TODAY ? now - 15 * MINUTE : noon.getTime() - (TODAY - day) * DAY);

const engine = createEngine();
const events: LearnEvent[] = [];
const device = 'seeded-history';
const append = (list: NewEvent[], at: number) => {
  list.forEach((event, i) => events.push({ ...event, id: randomUUID(), ts: event.ts ?? at + i, device, v: 1 } as LearnEvent));
};
const stateAt = (at: number) => engine.reduce(lang, events, words, at);

let seed = 20261228;
const random = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

let planCount = 0;
const plan = (kind: ActivityPlan['kind'], level: number, estMinutes: number): ActivityPlan => ({
  id: `seed-${kind}-${++planCount}`,
  kind,
  strand: kind === 'review' ? 'language' : kind === 'story' ? 'input' : kind === 'speedread' ? 'fluency' : 'output',
  lang,
  reason: 'Seeded history',
  estMinutes,
  level,
  reviewItemIds: [],
  newItemIds: [],
  constraints: { coverage: [0.95, 0.98], maxNewItems: 0, lengthTokens: 60, romanization: 'off', metaLanguage: 'en' },
  seed: {},
  needsModel: false,
  skills: ['reading', 'writing'],
});

// The profile, and a placement at A1 so there is a score from the first day.
append(
  [...record.setActiveLang(lang), ...record.setReason('To travel and get by on my own'), ...record.setInterests(['food', 'travel']), ...record.setWeeklyGoalDays(5), ...engine.placementEvents({ lang, selfReport: 'A1' })],
  sittingAt(0) - 5 * MINUTE,
);

let met = 0;
/** One sitting: what is due, some new words, and a short text with two questions. */
function studyDay(day: number, { newWords, recall, understood }: { newWords: number; recall: number; understood: number }) {
  let at = sittingAt(day);
  const before = stateAt(at);
  const review = plan('review', before.fluency.score / 100, 8);

  // Everything that is due comes up, as the scheduler would have it.
  const due = [...before.items.values()].filter((item) => item.dueAt <= at && item.kind === 'lex').slice(0, 60);
  for (const item of due) {
    const correct = random() < recall;
    append(record.review({ state: before, itemId: item.itemId, prompt: 'cloze', skill: 'writing', rating: record.grade({ correct }), ms: 6000, assisted: false, activityId: review.id, now: at }), at);
    at += 2000;
  }
  // Then a few new words: met (shown), and recalled once a little later.
  for (let i = 0; i < newWords && met < words.length; i++) {
    const entry = words[met++]!;
    append(record.review({ state: before, itemId: entry.id, prompt: 'recognize', skill: 'reading', rating: record.grade({ correct: true, assisted: true }), ms: 4000, assisted: true, activityId: review.id, source: 'frequency', now: at }), at);
    at += 1500;
    append(record.review({ state: stateAt(at), itemId: entry.id, prompt: 'cloze', skill: 'writing', rating: record.grade({ correct: true }), ms: 7000, assisted: false, activityId: review.id, now: at }), at);
    at += 2000;
  }
  append(record.activityFinished({ plan: review, ms: 9 * MINUTE, completed: true, now: at }), at);

  // And a short text with two questions: evidence for the score.
  at += MINUTE;
  const state = stateAt(at);
  const story = plan('story', state.fluency.score / 100, 5);
  const level = Math.max(0.6, state.fluency.score / 100);
  append(
    record.storyFinished({
      plan: story,
      state,
      sentences: [],
      answers: [
        { skill: 'reading', b: level, correct: random() < understood },
        { skill: 'listening', b: level, correct: random() < understood },
      ],
      mode: 'read',
      ms: 6 * MINUTE,
      completed: true,
      lexicon: words,
      now: at,
    }),
    at,
  );
}

for (let day = 0; day < STUDY_DAYS; day++) {
  if (day % 7 === 6 && day !== STUDY_DAYS - 1) continue; // a day off a week, like most people
  // New words for three weeks; the last week only goes over them, so that by the time the
  // learner leaves, each has been recalled at least once after a real gap.
  studyDay(day, { newWords: day < 21 ? 8 : 0, recall: 0.92, understood: 0.75 });
}
const lastStudyAt = Math.max(...events.map((event) => event.ts));
/** What the engine said at the end of the last study day: the number the six weeks must not touch. */
const left = stateAt(lastStudyAt + MINUTE);

// Six weeks with nothing at all. Then, for `right`, a session today with right answers: every
// overdue word that comes up is recalled at the first try, and the text is understood.
if (variant === 'right') studyDay(TODAY, { newWords: 0, recall: 1, understood: 1 });

events.sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1));
const final = stateAt(now);
writeFileSync(out, JSON.stringify({ format: 'continuo-export', version: 1, exportedAt: new Date(now).toISOString(), events }));

const history = final.fluency.history;
const gap = history.slice(STUDY_DAYS, STUDY_DAYS + AWAY_DAYS);
const today = history[history.length - 1]!;
console.log(
  JSON.stringify({
    variant,
    events: events.length,
    days: history.length,
    studiedDays: history.filter((point) => (point.studyMs ?? 0) > 0).length,
    measuredDays: history.filter((point) => point.measured).length,
    /** Exact, not rounded: the engine's own numbers. */
    scoreWhenLeft: left.fluency.score,
    scoreNow: final.fluency.score,
    bandWhenLeft: [left.fluency.lo, left.fluency.hi],
    bandNow: [final.fluency.lo, final.fluency.hi],
    /** Every one of the 42 days away carries the score from the last study day, to the last digit. */
    gapDays: gap.length,
    gapFlat: gap.every((point) => point.score === left.fluency.score && point.measured === false),
    todayMeasured: today.measured === true,
    wordsHeld: final.engine.lexical.words,
    wordsLapsed: final.engine.lexical.lapsed,
    dueNow: [...final.items.values()].filter((item) => item.dueAt <= now).length,
    wordsTracked: final.items.size,
  }),
);
