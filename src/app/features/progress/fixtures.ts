/**
 * A plausible event log for one language, for tests and screenshots of the progress screen:
 * a few months of study with two stretches away (after which the learner really is a little
 * rustier, and their answers show it), words on their way to being known, a few lookups and
 * camera captures, and some conversation tasks achieved.
 *
 * Test material only — nothing in the app imports this. Events are written out directly (as
 * the engine's own testkit does) because a fixture needs exact control over dates.
 */
import type { Engine, LangCode, LexEntry, NewEvent, Skill, Strand } from '@/contracts';

const DAY = 86_400_000;
const HOUR = 3_600_000;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SampleLogOptions {
  lang: LangCode;
  engine: Pick<Engine, 'placementEvents'>;
  lexicon: ReadonlyArray<LexEntry>;
  /** Ids of task scenarios to mark as achieved (from `content.tasks(lang)`). */
  taskIds?: string[];
  /** "Today". The log ends `idleDays` before it. */
  now: number;
  /** Length of the history in days. */
  days?: number;
  /** Stretches without study, as [first, last] day numbers counted from the start. */
  away?: Array<[number, number]>;
  /** Days without study at the very end (time away right now). */
  idleDays?: number;
  seed?: number;
}

const ACTIVITIES: Array<{ kind: string; strand: Strand; minutes: number }> = [
  { kind: 'review', strand: 'language', minutes: 5 },
  { kind: 'story', strand: 'input', minutes: 7 },
  { kind: 'task', strand: 'output', minutes: 8 },
  { kind: 'shadow', strand: 'fluency', minutes: 5 },
  { kind: 'perception', strand: 'language', minutes: 3 },
];

export function buildSampleLog(options: SampleLogOptions): NewEvent[] {
  const { lang, lexicon, now } = options;
  const days = options.days ?? 130;
  const idle = options.idleDays ?? 0;
  const away = options.away ?? [
    [38, 57],
    [92, 99],
  ];
  const rng = mulberry32(options.seed ?? 7);
  const start = Math.floor(now / DAY) * DAY - (days - 1 + idle) * DAY;
  const events: NewEvent[] = [];
  const at = (day: number, hour: number, minute = 0) => start + day * DAY + hour * HOUR + minute * 60_000;
  const isAway = (day: number) => away.some(([from, to]) => day >= from && day <= to);
  const words = lexicon.filter((entry) => ['noun', 'verb', 'adj', 'adv'].includes(entry.pos)).slice(0, 220);
  const introduced: Array<{ id: string; day: number; reviews: number }> = [];
  const tasks = [...(options.taskIds ?? [])];

  events.push(...options.engine.placementEvents({ lang, selfReport: 'new' }).map((event) => ({ ...event, ts: at(0, 8) })));

  let truth = 0.35; // the learner's real ability, on the engine's scale
  let studied = 0;
  for (let day = 0; day < days; day++) {
    if (isAway(day) || (day > 0 && rng() < 0.22)) {
      // The learner really does forget a little each day away. The engine never assumes it:
      // the score stands still until they come back, and falls only if their answers say so.
      truth = Math.max(0.2, truth - 0.004);
      continue;
    }
    studied += 1;
    truth += 0.012 + rng() * 0.006;
    let minute = 0;
    const hour = 8 + Math.floor(rng() * 10);
    const stamp = () => at(day, hour, minute++);

    // New words, then the reviews that are due.
    for (let i = 0; i < 3 && introduced.length < words.length; i++) {
      const word = words[introduced.length]!;
      introduced.push({ id: word.id, day, reviews: 0 });
      events.push({ type: 'item.introduced', lang, itemId: word.id, source: 'story', ts: stamp() });
    }
    for (const item of introduced) {
      const gaps = [1, 3, 7, 14, 30, 60];
      const due = item.day + gaps.slice(0, item.reviews + 1).reduce((sum, gap) => sum + gap, 0);
      if (day === item.day) continue;
      events.push({ type: 'item.encounter', lang, itemId: item.id, mode: rng() < 0.5 ? 'read' : 'listen', lookedUp: false, ts: stamp() });
      if (day >= due && item.reviews < gaps.length) {
        const ok = rng() < 0.9;
        events.push({ type: 'item.review', lang, itemId: item.id, prompt: 'cloze', skill: 'writing', rating: ok ? 3 : 1, ms: 4000, assisted: false, ts: stamp() });
        if (ok) item.reviews += 1;
      }
    }

    // Evidence of ability: comprehension questions and task outcomes at about the learner's level.
    const observe = (skill: Skill, origin: 'comprehension' | 'task', weight: number) => {
      const b = Math.max(0.2, truth + (rng() - 0.5) * 0.6);
      const p = 1 / (1 + Math.exp(-1.7 * (truth - (skill === 'speaking' || skill === 'writing' ? 0.25 : 0) - b)));
      events.push({ type: 'ability.evidence', lang, skill, b, score: rng() < 0.3 + 0.7 * p ? 1 : 0, weight, origin, ts: stamp() });
    };
    for (let i = 0; i < 3; i++) observe('reading', 'comprehension', 0.5);
    for (let i = 0; i < 2; i++) observe('listening', 'comprehension', 0.5);
    observe('speaking', 'task', 0.5);
    if (studied % 3 === 0) observe('writing', 'task', 0.5);

    // Time on each kind of practice, and now and then a conversation task brought off.
    for (const activity of ACTIVITIES) {
      if (activity.kind === 'perception' && studied > 25) continue;
      const taskId = activity.kind === 'task' && studied % 9 === 4 ? tasks.shift() : undefined;
      events.push({
        type: 'activity.completed',
        lang,
        activityId: `fx-${day}-${activity.kind}`,
        kind: activity.kind,
        strand: activity.strand,
        ms: Math.round(activity.minutes * 60_000 * (0.7 + rng() * 0.6)),
        completed: true,
        ...(taskId ? { taskId, goalMet: true } : {}),
        ts: stamp(),
      });
    }

    // Now and then: a word looked up, or caught with the camera.
    if (studied % 11 === 5) {
      const word = lexicon[900 + studied * 7];
      if (word) events.push({ type: 'item.introduced', lang, itemId: word.id, source: 'lookup', ts: stamp() });
    }
    if (studied % 17 === 8) {
      const word = lexicon[1500 + studied * 5];
      if (word) events.push({ type: 'item.introduced', lang, itemId: word.id, source: 'lens-object', snapshot: { text: word.lemma, rom: word.rom, en: word.glosses[0] ?? '' }, ts: stamp() });
    }
  }
  return events;
}
