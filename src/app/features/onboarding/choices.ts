/** The tappable starters of the "why" question and the interests offered at onboarding. */

/** A starter fills in the reason; the learner can edit it or write their own. */
export const REASON_STARTERS: Array<{ label: string; reason: (language: string) => string }> = [
  { label: 'Travel', reason: (language) => `To travel and get by in ${language} on my own` },
  { label: 'Family', reason: (language) => `To talk with family in ${language}` },
  { label: 'A partner or friends', reason: (language) => `To talk with my partner and friends in ${language}` },
  { label: 'Work or study', reason: (language) => `To use ${language} at work or in my studies` },
  { label: 'Moving abroad', reason: (language) => `To build a life in a place where ${language} is spoken` },
  { label: 'Films, music, books', reason: (language) => `To enjoy films, music and books in ${language}` },
  { label: 'For the joy of it', reason: (language) => `Because I have always wanted to speak ${language}` },
];

/** Topic tags stored on the profile (`record.setInterests`); they steer stories and conversations. */
export const INTERESTS: Array<{ tag: string; label: string }> = [
  { tag: 'food', label: 'Food and cooking' },
  { tag: 'travel', label: 'Travel' },
  { tag: 'music', label: 'Music' },
  { tag: 'film', label: 'Film and TV' },
  { tag: 'sport', label: 'Sport' },
  { tag: 'books', label: 'Books' },
  { tag: 'history', label: 'History' },
  { tag: 'nature', label: 'Nature' },
  { tag: 'technology', label: 'Technology' },
  { tag: 'art', label: 'Art and design' },
  { tag: 'family', label: 'Family life' },
  { tag: 'work', label: 'Work' },
];

export const GOAL_DAYS = [3, 4, 5, 6, 7] as const;
export const DEFAULT_GOAL_DAYS = 5;

export type StartingPoint = 'new' | 'some';

/**
 * What "I know some" means to the engine before the probe refines it: working towards A1, the
 * most cautious level above "new". The probe's answers move it from there.
 */
export const SOME_SELF_REPORT = 'A1';
