/**
 * Builds an export file for a learner with a history worth looking at: four weeks of steady
 * study, six weeks away, then three days back. Run with tsx:
 *
 *   pnpm exec tsx e2e/lib/seed-history.ts <out.json> [lang]
 *
 * Every event comes from the engine's own `record.*` helpers (and `placementEvents`), with real
 * item ids from the language's lexicon pack, stamped in the past. The spec imports the file
 * through the app's own Import, so the events reach the device's store the way a learner's
 * backup would — nothing is written behind the app's back.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ActivityPlan, LangCode, LearnEvent, LexEntry, NewEvent } from '../../src/contracts';
import { createEngine, record } from '../../src/engine';

const out = process.argv[2];
const lang = (process.argv[3] ?? 'fr') as LangCode;
if (!out) throw new Error('usage: tsx e2e/lib/seed-history.ts <out.json> [lang]');

const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const STUDY_DAYS = 28;
const AWAY_DAYS = 42; // six weeks
const BACK_DAYS = 3;

const lexicon = (JSON.parse(readFileSync(path.resolve(`public/packs/${lang}/lexicon.json`), 'utf8')) as LexEntry[] | { entries: LexEntry[] });
const words: LexEntry[] = (Array.isArray(lexicon) ? lexicon : lexicon.entries).slice(0, 400);

// Days are counted back from "today at 18:00" in the machine's own zone, so the last study day is today.
const today = new Date();
today.setHours(18, 0, 0, 0);
const end = today.getTime();
const start = end - (STUDY_DAYS + AWAY_DAYS + BACK_DAYS - 1) * DAY;

const engine = createEngine();
const events: LearnEvent[] = [];
const device = 'seeded-history';
const append = (list: NewEvent[], at: number) => {
  list.forEach((event, i) => events.push({ ...event, id: randomUUID(), ts: event.ts ?? at + i, device, v: 1 } as LearnEvent));
};
const stateAt = (now: number) => engine.reduce(lang, events, words, now);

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
  start - 5 * MINUTE,
);

let met = 0;
function studyDay(day: number, { newWords, recall }: { newWords: number; recall: number }) {
  let at = start + day * DAY;
  const before = stateAt(at);
  const review = plan('review', before.fluency.score / 100, 8);

  // Everything that is due comes up, as the scheduler would have it.
  const due = [...before.items.values()].filter((item) => item.dueAt <= at && item.kind === 'lex').slice(0, 60);
  for (const item of due) {
    const correct = random() < recall;
    append(record.review({ state: before, itemId: item.itemId, prompt: 'cloze', skill: 'writing', rating: record.grade({ correct }), ms: 6000, assisted: false, activityId: review.id, now: at }), at);
    at += 8000;
  }
  // Then a few new words: met (shown), and recalled once a little later.
  for (let i = 0; i < newWords && met < words.length; i++) {
    const entry = words[met++]!;
    append(record.review({ state: before, itemId: entry.id, prompt: 'recognize', skill: 'reading', rating: record.grade({ correct: true, assisted: true }), ms: 4000, assisted: true, activityId: review.id, source: 'frequency', now: at }), at);
    at += 5000;
    const now = stateAt(at);
    append(record.review({ state: now, itemId: entry.id, prompt: 'cloze', skill: 'writing', rating: record.grade({ correct: true }), ms: 7000, assisted: false, activityId: review.id, now: at }), at);
    at += 8000;
  }
  append(record.activityFinished({ plan: review, ms: 9 * MINUTE, completed: true, now: at }), at);

  // And a short text with two questions, read and mostly understood: evidence for the score.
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
        { skill: 'reading', b: level, correct: random() < recall },
        { skill: 'listening', b: level, correct: random() < recall },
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
  if (day % 7 === 6) continue; // a day off a week, like most people
  studyDay(day, { newWords: 8, recall: 0.92 });
}
// Six weeks with nothing at all.
for (let day = STUDY_DAYS + AWAY_DAYS; day < STUDY_DAYS + AWAY_DAYS + BACK_DAYS; day++) {
  // Back, and rusty: a good part of what is overdue does not come at the first try.
  studyDay(day, { newWords: 0, recall: 0.6 });
}

events.sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1));
const final = stateAt(end + 30 * MINUTE);
writeFileSync(out, JSON.stringify({ format: 'continuo-export', version: 1, exportedAt: new Date(end).toISOString(), events }));

const history = final.fluency.history;
const lastBefore = history[STUDY_DAYS - 1];
const lowest = history.slice(STUDY_DAYS, STUDY_DAYS + AWAY_DAYS).reduce((low, point) => (point.score < low.score ? point : low));
console.log(
  JSON.stringify({
    events: events.length,
    days: history.length,
    studiedDays: history.filter((point) => (point.studyMs ?? 0) > 0).length,
    scoreBeforeGap: Math.round(lastBefore?.score ?? 0),
    lowestInGap: Math.round(lowest.score),
    scoreNow: Math.round(final.fluency.score),
    peak: Math.round(final.fluency.peak?.score ?? 0),
    wordsTracked: final.items.size,
  }),
);
