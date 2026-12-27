/** Fold account-level events into the profile. Last write (by replay order) wins per key. */
import { CEFR_LEVELS, isLangCode, type Cefr } from '@/contracts/languages';
import {
  DEFAULT_A11Y,
  type A11yPrefs,
  type LearnEvent,
  type Profile,
  type ProfileSetEvent,
} from '@/contracts/learner';
import { DEFAULT_WEEKLY_GOAL_DAYS, WEEKLY_GOAL_MAX, WEEKLY_GOAL_MIN } from './params';

const A11Y_CHOICES: { [K in keyof A11yPrefs]: ReadonlyArray<A11yPrefs[K]> } = {
  textScale: [1, 1.15, 1.3, 1.5],
  motion: ['system', 'reduced'],
  contrast: ['system', 'high'],
  theme: ['system', 'light', 'dark'],
  readableSpacing: [true, false],
  speechRate: [0.75, 0.9, 1],
  alwaysRomanize: [true, false],
  noMic: [true, false],
  noAudio: [true, false],
  captions: [true, false],
};

/** Merge an untrusted value over the defaults, keeping only valid choices. */
export function sanitizeA11y(value: unknown, base: A11yPrefs = DEFAULT_A11Y): A11yPrefs {
  const out: A11yPrefs = { ...base };
  if (!value || typeof value !== 'object') return out;
  const input = value as Record<string, unknown>;
  for (const key of Object.keys(A11Y_CHOICES) as Array<keyof A11yPrefs>) {
    const candidate = input[key];
    if ((A11Y_CHOICES[key] as readonly unknown[]).includes(candidate)) {
      (out as unknown as Record<string, unknown>)[key] = candidate;
    }
  }
  return out;
}

export function isStartedLevel(value: unknown): value is 'new' | Cefr {
  return (
    value === 'new' ||
    (typeof value === 'string' && (CEFR_LEVELS as readonly string[]).includes(value))
  );
}

export function emptyProfile(): Profile {
  return {
    activeLang: null,
    reason: '',
    interests: [],
    weeklyGoalDays: DEFAULT_WEEKLY_GOAL_DAYS,
    startedLevel: {},
    a11y: { ...DEFAULT_A11Y },
  };
}

export function reduceProfile(events: LearnEvent[]): Profile {
  const sets: ProfileSetEvent[] = [];
  const seen = new Set<string>();
  for (const event of events) {
    if (!event || event.type !== 'profile.set' || event.v !== 1 || !Number.isFinite(event.ts))
      continue;
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    sets.push(event);
  }
  sets.sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const profile = emptyProfile();
  for (const event of sets) {
    const value = event.value;
    switch (event.key) {
      case 'activeLang':
        if (isLangCode(value)) profile.activeLang = value;
        else if (value === null) profile.activeLang = null;
        break;
      case 'reason':
        if (typeof value === 'string') profile.reason = value.trim();
        break;
      case 'interests':
        if (Array.isArray(value)) {
          const tags = value
            .filter((tag): tag is string => typeof tag === 'string')
            .map((tag) => tag.trim())
            .filter(Boolean);
          profile.interests = [...new Set(tags)];
        }
        break;
      case 'weeklyGoalDays':
        if (typeof value === 'number' && Number.isFinite(value)) {
          profile.weeklyGoalDays = Math.min(
            WEEKLY_GOAL_MAX,
            Math.max(WEEKLY_GOAL_MIN, Math.round(value)),
          );
        }
        break;
      case 'startedLevel':
        if (event.lang && isLangCode(event.lang) && isStartedLevel(value))
          profile.startedLevel[event.lang] = value;
        break;
      case 'a11y':
        // Each write carries the full preferences object; unknown or invalid fields fall back.
        profile.a11y = sanitizeA11y(value, profile.a11y);
        break;
      default:
        break;
    }
  }
  return profile;
}
