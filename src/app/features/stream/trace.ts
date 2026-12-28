/**
 * The thread's memory of today: one line per finished activity.
 *
 * A line is derived from the events the activity produced, so it reads the same on every
 * device ("12 words, 10 recalled first time"). A renderer can give a more specific line through
 * the activity session (`describe`); that text is kept on this device only.
 */
import type { ActivityKind, LangCode, LearnEvent, NewEvent } from '@/contracts';
import { LANGUAGES } from '@/contracts/languages';

export interface TraceLine {
  /** The activity (plan) id. */
  id: string;
  kind: string;
  /** What kind of thing it was, in the learner's words: "Review", "Story". */
  label: string;
  /** The specific result. */
  summary: string;
  minutes: number;
  completed: boolean;
  ts: number;
}

const LABELS: Record<ActivityKind, string> = {
  review: 'Review',
  script: 'Script',
  perception: 'Sounds',
  story: 'Story',
  culture: 'Culture',
  task: 'Conversation',
  feedback: 'Feedback',
  retell: 'Retell',
  shadow: 'Shadowing',
  speedread: 'Speed read',
  checkpoint: 'Check-in',
};

/** The short name of an activity kind. Latin-script languages practise spelling, not a script. */
export function kindLabel(kind: string, lang: LangCode): string {
  if (kind === 'script' && !LANGUAGES[lang].scriptBootstrap) return 'Spelling';
  return LABELS[kind as ActivityKind] ?? 'Practice';
}

/** One sentence on what the activity asks of the learner, shown before it starts. */
export function kindBlurb(kind: string, lang: LangCode): string {
  switch (kind as ActivityKind) {
    case 'review':
      return 'Recall words and phrases inside sentences.';
    case 'script':
      return LANGUAGES[lang].scriptBootstrap ? 'Meet a few symbols, then read, hear and write them.' : 'How the spelling maps to the sounds.';
    case 'perception':
      return 'Listen and tell two close sounds apart.';
    case 'story':
      return 'A short text to listen to and read, pitched to what you know.';
    case 'culture':
      return 'Something true about the places where the language is spoken.';
    case 'task':
      return 'A conversation with something real to get done.';
    case 'feedback':
      return 'A second go at a few things from your conversation.';
    case 'retell':
      return 'Say it again in your own words, a little faster each time.';
    case 'shadow':
      return 'Listen, then say each sentence yourself.';
    case 'speedread':
      return 'Easy reading against the clock. Nothing new in it.';
    case 'checkpoint':
      return 'Three minutes that keep your score honest.';
    default:
      return '';
  }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

type AnyEvent = NewEvent | LearnEvent;

/** The result of one activity in a few words, from the events it produced. */
export function summarise(kind: string, events: readonly AnyEvent[], completed: boolean): string {
  const reviews = events.filter((e) => e.type === 'item.review');
  const first = reviews.filter((e) => e.type === 'item.review' && e.rating >= 3 && !e.assisted).length;
  const introduced = events.filter((e) => e.type === 'item.introduced');
  let text = '';

  switch (kind as ActivityKind) {
    case 'review': {
      if (reviews.length > 0) {
        const words = reviews.every((e) => e.type === 'item.review' && e.itemId.startsWith('lex:'));
        text = `${plural(reviews.length, words ? 'word' : 'item', words ? 'words' : 'items')}, ${first} recalled first time`;
      }
      break;
    }
    case 'script': {
      const fresh = introduced.length;
      if (reviews.length > 0) text = `${fresh > 0 ? `${fresh} new, ` : ''}${first} of ${reviews.length} right`;
      break;
    }
    case 'perception': {
      const review = reviews[0];
      if (review?.type === 'item.review') text = review.rating >= 3 ? 'You heard the difference clearly' : review.rating === 2 ? 'Mostly heard the difference' : 'Still a hard pair to hear';
      break;
    }
    case 'story':
    case 'culture': {
      const answers = events.filter((e) => e.type === 'ability.evidence');
      const right = answers.filter((e) => e.type === 'ability.evidence' && e.score >= 0.5).length;
      const lookups = events.filter((e) => (e.type === 'item.encounter' && e.lookedUp) || (e.type === 'item.introduced' && e.source === 'lookup')).length;
      const fresh = introduced.filter((e) => e.type === 'item.introduced' && e.source !== 'lookup').length;
      const parts: string[] = [];
      if (answers.length > 0) parts.push(`${right} of ${answers.length} understood`);
      if (fresh > 0) parts.push(plural(fresh, 'new word', 'new words'));
      if (lookups > 0) parts.push(`${plural(lookups, 'word', 'words')} looked up`);
      text = parts.join(', ');
      break;
    }
    case 'task': {
      const done = events.find((e) => e.type === 'activity.completed');
      if (done?.type === 'activity.completed' && done.goalMet !== undefined) text = done.goalMet ? 'You got it done' : 'Not quite there yet';
      break;
    }
    case 'feedback': {
      if (reviews.length > 0) text = `${plural(reviews.length, 'thing', 'things')} retried, ${first} fixed unaided`;
      break;
    }
    case 'checkpoint': {
      if (events.some((e) => e.type === 'checkpoint.completed')) text = 'Your score has fresh evidence';
      break;
    }
    default:
      break;
  }

  if (!completed) return text ? `${text} · set aside` : 'Set aside for now';
  return text || FALLBACK[kind as ActivityKind] || 'Done';
}

const FALLBACK: Partial<Record<ActivityKind, string>> = {
  review: 'Nothing was due',
  script: 'Practised',
  perception: 'Practised',
  story: 'Read through',
  culture: 'Read through',
  task: 'Finished',
  feedback: 'Looked over',
  retell: 'Retold',
  shadow: 'Repeated aloud',
  speedread: 'Read through',
  checkpoint: 'Done',
};

/** Whole minutes for the thread; anything under a minute still shows as one. */
export function minutesOf(ms: number): number {
  return Math.max(1, Math.round(ms / 60_000));
}

/** Local calendar day, YYYY-MM-DD. */
export function dayOf(ts: number): string {
  const date = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Today's lines from the event log. `summaries` holds the more specific text a renderer gave
 * on this device, by activity id.
 */
export function traceFromLog(log: readonly LearnEvent[], lang: LangCode, now: number, summaries: Readonly<Record<string, string>> = {}): TraceLine[] {
  const today = dayOf(now);
  const byActivity = new Map<string, LearnEvent[]>();
  for (const event of log) {
    if (event.lang !== lang || dayOf(event.ts) !== today) continue;
    const id = 'activityId' in event ? event.activityId : undefined;
    if (!id) continue;
    const list = byActivity.get(id);
    if (list) list.push(event);
    else byActivity.set(id, [event]);
  }
  const lines: TraceLine[] = [];
  for (const [id, events] of byActivity) {
    const done = events.find((e) => e.type === 'activity.completed');
    if (!done || done.type !== 'activity.completed') continue;
    lines.push({
      id,
      kind: done.kind,
      label: kindLabel(done.kind, lang),
      summary: summaries[id] ?? summarise(done.kind, events, done.completed),
      minutes: minutesOf(done.ms),
      completed: done.completed,
      ts: done.ts,
    });
  }
  return lines.sort((a, b) => a.ts - b.ts);
}
