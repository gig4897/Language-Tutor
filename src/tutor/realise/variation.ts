/**
 * A task as it is played this time.
 *
 * A scenario can be replayed in authored variations: a twist on the scene, facts for the
 * character that replace or add to the task's own, sometimes another goal. Everything
 * downstream (the briefing, the system prompt, the goal tracker, the debrief, a retell) works
 * from ONE merged scenario, so the variation is applied here and nowhere else.
 *
 *   twist            → added to the scene, and kept on its own for the briefing ("This time: …")
 *   tutorFacts       → lead the task's own facts (in the prompt the earlier fact wins)
 *   factsReplace     → the variation's facts are the whole truth: the task's own are dropped
 *   tutorRole        → who the character is this time; the facts about the person who is not
 *                      there go with them
 *   learnerRole      → who the learner is this time
 *   goal             → replaces the task's
 *   successCriteria  → replace the task's; a variation that changes the goal without giving its
 *                      own gets its steps cut from the new goal (`goalSteps`), never the old ones
 *   usefulChunks     → replace the task's
 *
 * Older variations say neither `tutorRole` nor `factsReplace`. For those, and only those, a
 * swap of character is still recognised from the wording when it is plain (`replacement`).
 */
import type { TaskScenario, TaskVariation } from '@/contracts';
import { goalSteps } from './goal-steps';

export { goalSteps };

export interface PlayedScenario {
  /** The scenario with the variation merged in; the base scenario itself when there is none. */
  scenario: TaskScenario;
  /** Set only when a variation was applied. */
  variationId?: string;
  twist?: string;
}

export function playScenario(base: TaskScenario, variationId?: string | null): PlayedScenario {
  const variation = variationId
    ? (base.variations ?? []).find((v) => v.id === variationId)
    : undefined;
  // An id the task does not have (an older plan, a pack that changed): the task as written.
  if (!variation) return { scenario: base };

  const twist = sentence(variation.twist);
  // Who the character is this time: as the variation says, or — when it does not say — as its
  // wording plainly shows.
  const role = variation.tutorRole?.replace(/\s+/g, ' ').trim() || null;
  const replaced = role ? statedSwap(base, variation, role) : replacement(base, variation);
  const scenario: TaskScenario = {
    ...base,
    setting: { ...base.setting, scene: `${sentence(base.setting.scene)} ${twist}`.trim() },
    tutorFacts: variation.factsReplace ? distinct(ownFacts(variation)) : mergeFacts(base, variation, replaced),
    goal: variation.goal?.trim() || base.goal,
    successCriteria:
      variation.successCriteria ??
      (variation.goal?.trim() ? goalSteps(variation.goal) : base.successCriteria),
    usefulChunks: variation.usefulChunks ?? base.usefulChunks,
  };
  const learner = variation.learnerRole?.replace(/\s+/g, ' ').trim();
  if (learner) scenario.learnerRole = learner;
  if (role) scenario.tutorRole = role;
  else if (replaced) scenario.tutorRole = replaced.name;
  return { scenario, variationId: variation.id, twist };
}

function sentence(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return !t || /[.!?…"”')]$/.test(t) ? t : `${t}.`;
}

const NOT_A_NAME = new Set([
  'A',
  'An',
  'The',
  'Your',
  'You',
  'He',
  'She',
  'They',
  'It',
  'This',
  'That',
  'Today',
  'Tonight',
  'Now',
  'There',
  'One',
  'Two',
  'Three',
]);

function leadingName(text: string): string | null {
  const word = /^[\s"“']*(\p{Lu}[\p{L}'’-]+)/u.exec(text)?.[1];
  return word && !NOT_A_NAME.has(word) ? word : null;
}

function mentions(text: string, name: string): boolean {
  return new RegExp(`(?<![\\p{L}])${escape(name)}(?![\\p{L}])`, 'u').test(text);
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Does this variation put someone else in the character's place? Only when it is plain: the
 * task's character has a name, the variation never mentions it, and its own facts open with
 * another name that the twist introduces.
 */
function replacement(base: TaskScenario, variation: TaskVariation): { name: string; was: string } | null {
  const was = leadingName(base.tutorRole);
  const facts = variation.tutorFacts ?? [];
  if (!was || facts.length === 0) return null;
  const name = leadingName(facts[0]!);
  if (!name || name === was) return null;
  if (!mentions(variation.twist, name)) return null;
  if ([variation.twist, ...facts].some((text) => mentions(text, was))) return null;
  return { name, was };
}

/**
 * The variation names its character. When that is a different named person from the task's,
 * and the variation never speaks of the first one, the first one's facts are not carried over.
 * (A variation that wants none of the task's facts says so with `factsReplace`.)
 */
function statedSwap(
  base: TaskScenario,
  variation: TaskVariation,
  role: string,
): { name: string; was: string } | null {
  const was = leadingName(base.tutorRole);
  const name = leadingName(role);
  if (!was || !name || name === was) return null;
  if ([variation.twist, role, ...(variation.tutorFacts ?? [])].some((text) => mentions(text, was)))
    return null;
  return { name, was };
}

function ownFacts(variation: TaskVariation): string[] {
  return (variation.tutorFacts ?? []).map((f) => f.trim()).filter(Boolean);
}

function distinct(facts: string[]): string[] {
  const seen = new Set<string>();
  return facts.filter((fact) => {
    const key = fact.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function mergeFacts(
  base: TaskScenario,
  variation: TaskVariation,
  replaced: { name: string; was: string } | null,
): string[] {
  const kept = replaced
    ? // Facts about the person who is not there this time would only be said by mistake.
      base.tutorFacts.filter(
        (fact) => !mentions(fact, replaced.was) && !/^(?:He|She|They|His|Her|Their)\b/.test(fact),
      )
    : base.tutorFacts;
  return distinct([...ownFacts(variation), ...kept]);
}
