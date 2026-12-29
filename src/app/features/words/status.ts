/**
 * Where a word stands for this learner, in the three words the app uses everywhere:
 * new · learning · known. Read from the learner model; nothing here is stored.
 */
import type { ItemSource, ItemState } from '@/contracts';
import type { TagTone } from '@/ui';
import { timeAgo, times, timeUntil } from './time';

export type WordStanding = 'known' | 'learning' | 'new' | 'likely-known' | 'none';

export interface WordStatus {
  standing: WordStanding;
  /** Short label for a tag; null when the word is not in the learner's words. */
  label: string | null;
  tone: TagTone;
}

/**
 * `estimatedKnown` is the engine's guess for a word the learner has never been tested on
 * (from their level and the word's frequency). It is shown as a guess, never as "known".
 */
export function statusOf(item: ItemState | undefined, estimatedKnown = false): WordStatus {
  if (!item) {
    return estimatedKnown ? { standing: 'likely-known', label: 'likely known', tone: 'outline' } : { standing: 'none', label: null, tone: 'neutral' };
  }
  switch (item.stage) {
    case 'known':
      return { standing: 'known', label: 'known', tone: 'known' };
    case 'learning':
    case 'lapsed':
      return { standing: 'learning', label: 'learning', tone: 'primary' };
    default:
      return { standing: 'new', label: 'new', tone: 'new' };
  }
}

const SOURCE_PHRASE: Record<ItemSource, string> = {
  frequency: 'Came up in the course',
  story: 'First met in a text',
  task: 'First needed in a task',
  error: 'From one of your own sentences',
  lookup: 'You looked it up',
  'lens-text': 'You read it with the camera',
  'lens-object': 'You named it with the camera',
  culture: 'From a culture note',
  slang: 'From the slang notes',
  script: 'From script practice',
};

export interface WordHistory {
  /** One sentence on where the word stands, e.g. "You are learning this word." */
  headline: string;
  /** Facts, most useful first: "Met 4 times", "Last seen 3 days ago", "Next review tomorrow". */
  facts: string[];
}

/** The learner's own history with a word, in plain sentences. */
export function describeHistory(item: ItemState, now: number): WordHistory {
  const facts: string[] = [];
  const origin = `${SOURCE_PHRASE[item.source] ?? 'Added'} ${timeAgo(item.introducedAt, now)}`;
  facts.push(origin);
  if (item.encounters > 0) {
    facts.push(`Met ${times(item.encounters)}${item.lastSeenAt > item.introducedAt ? `, last ${timeAgo(item.lastSeenAt, now)}` : ''}`);
  }
  if (item.recalls > 0) facts.push(`Recalled ${times(item.recalls)} without help`);
  // The engine counts the lookup that introduced a word; "since" means after that one.
  const lookedUpSince = item.lookups - (item.source === 'lookup' ? 1 : 0);
  if (lookedUpSince > 0) facts.push(`Looked up ${times(lookedUpSince)} since`);

  const reviewed = item.stability > 0;
  if (item.stage === 'known') facts.push(`Next check ${timeUntil(item.dueAt, now)}`);
  else if (reviewed) facts.push(item.dueAt <= now ? 'Due for review now' : `Next review ${timeUntil(item.dueAt, now)}`);
  else facts.push('It will come up in your next reading or review');

  const headline =
    item.stage === 'known'
      ? 'You know this word.'
      : item.stage === 'lapsed'
        ? 'This one slipped, so it is coming back.'
        : item.stage === 'learning'
          ? 'You are learning this word.'
          : 'New to you. It counts as known after you have met it about ten times and recalled it.';
  return { headline, facts };
}
