import { describe, expect, it } from 'vitest';
import type { ItemState } from '@/contracts';
import { describeHistory, statusOf } from './status';
import { timeAgo, times, timeUntil } from './time';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 27, 12);

const item = (patch: Partial<ItemState>): ItemState => ({
  itemId: 'lex:fr:pomme|noun',
  kind: 'lex',
  lang: 'fr',
  source: 'lookup',
  stage: 'introduced',
  introducedAt: NOW - 3 * DAY,
  encounters: 0,
  recalls: 0,
  lapses: 0,
  lookups: 0,
  lastSeenAt: NOW - 3 * DAY,
  stability: 0,
  difficulty: 0,
  dueAt: NOW - 3 * DAY,
  b: 2.4,
  ...patch,
});

describe('word status', () => {
  it('uses the three words the app uses everywhere', () => {
    expect(statusOf(item({ stage: 'introduced' }))).toMatchObject({ standing: 'new', label: 'new', tone: 'new' });
    expect(statusOf(item({ stage: 'learning' }))).toMatchObject({ standing: 'learning', label: 'learning' });
    expect(statusOf(item({ stage: 'lapsed' }))).toMatchObject({ standing: 'learning', label: 'learning' });
    expect(statusOf(item({ stage: 'known' }))).toMatchObject({ standing: 'known', label: 'known', tone: 'known' });
  });

  it('never calls an untested word known — an estimate is labelled as one', () => {
    expect(statusOf(undefined)).toMatchObject({ standing: 'none', label: null });
    expect(statusOf(undefined, true)).toMatchObject({ standing: 'likely-known', label: 'likely known', tone: 'outline' });
  });

  it('describes a word that was just added', () => {
    const history = describeHistory(item({ introducedAt: NOW - 30_000, lastSeenAt: NOW - 30_000, dueAt: NOW - 30_000 }), NOW);
    expect(history.facts).toEqual(['You looked it up just now', 'It will come up in your next reading or review']);
    expect(history.headline).toMatch(/^New to you/);
  });

  it('describes a word being learned: met, recalled, looked up, due', () => {
    const history = describeHistory(
      item({ stage: 'learning', source: 'lens-text', encounters: 4, recalls: 2, lookups: 1, lastSeenAt: NOW - DAY, stability: 6, dueAt: NOW + 2 * DAY }),
      NOW,
    );
    expect(history.headline).toBe('You are learning this word.');
    expect(history.facts).toEqual(['You read it with the camera 3 days ago', 'Met 4 times, last yesterday', 'Recalled twice without help', 'Looked up once since', 'Next review in 2 days']);
    expect(describeHistory(item({ stage: 'learning', stability: 3, dueAt: NOW - 1 }), NOW).facts).toContain('Due for review now');
    expect(describeHistory(item({ stage: 'known', stability: 40, dueAt: NOW + 30 * DAY }), NOW).headline).toBe('You know this word.');
  });

  it('words times plainly', () => {
    expect(timeAgo(NOW - 30_000, NOW)).toBe('just now');
    expect(timeAgo(NOW - 5 * 60_000, NOW)).toBe('5 minutes ago');
    expect(timeAgo(NOW - 3 * 3_600_000, NOW)).toBe('3 hours ago');
    expect(timeAgo(NOW - DAY, NOW)).toBe('yesterday');
    expect(timeAgo(NOW - 21 * DAY, NOW)).toBe('3 weeks ago');
    expect(timeUntil(NOW - 5, NOW)).toBe('now');
    expect(timeUntil(NOW + 20 * 60_000, NOW)).toBe('in 20 minutes');
    expect(timeUntil(NOW + DAY, NOW)).toBe('tomorrow');
    expect(timeUntil(NOW + 90 * DAY, NOW)).toBe('in 3 months');
    expect([times(1), times(2), times(7)]).toEqual(['once', 'twice', '7 times']);
  });
});
