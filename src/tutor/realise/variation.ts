/**
 * A task as it is played this time.
 *
 * A scenario can be replayed in authored variations: a twist on the scene, facts for the
 * character that replace or add to the task's own, sometimes another goal. Everything
 * downstream (the briefing, the system prompt, the goal tracker, the debrief, a retell) works
 * from ONE merged scenario, so the variation is applied here and nowhere else.
 *
 *   twist            → added to the scene, and kept on its own for the briefing ("This time: …")
 *   tutorFacts       → lead the task's own facts (in the prompt the earlier fact wins); when the
 *                      twist puts a different person in the character's place, the facts about
 *                      the original person are dropped and the role is the new person's name
 *   goal             → replaces the task's
 *   successCriteria  → replace the task's; a variation that changes the goal without giving its
 *                      own gets its steps from the new goal, never from the old one
 *   usefulChunks     → replace the task's
 */
import type { TaskScenario, TaskVariation } from '@/contracts';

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
  const replaced = replacement(base, variation);
  const scenario: TaskScenario = {
    ...base,
    setting: { ...base.setting, scene: `${sentence(base.setting.scene)} ${twist}`.trim() },
    tutorFacts: mergeFacts(base, variation, replaced),
    goal: variation.goal?.trim() || base.goal,
    successCriteria:
      variation.successCriteria ??
      (variation.goal?.trim() ? goalSteps(variation.goal) : base.successCriteria),
    usefulChunks: variation.usefulChunks ?? base.usefulChunks,
  };
  if (replaced) scenario.tutorRole = replaced.name;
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

function mergeFacts(
  base: TaskScenario,
  variation: TaskVariation,
  replaced: { name: string; was: string } | null,
): string[] {
  const own = (variation.tutorFacts ?? []).map((f) => f.trim()).filter(Boolean);
  const kept = replaced
    ? // Facts about the person who is not there this time would only be said by mistake.
      base.tutorFacts.filter(
        (fact) => !mentions(fact, replaced.was) && !/^(?:He|She|They|His|Her|Their)\b/.test(fact),
      )
    : base.tutorFacts;
  const seen = new Set<string>();
  return [...own, ...kept].filter((fact) => {
    const key = fact.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** A fragment that opens like this adds to the step before it; it is not a step of its own. */
const NOT_A_STEP =
  /^(?:a|an|the|some|any|your|my|his|her|their|its|our|one|two|three|four|five|six|both|each|every|no|not|why|how|what|when|where|whether|if|so|or|but|with|without|in|on|at|for|to|by|from|using|including|before|after|as|while|because|even|too|also|especially)\b/i;

/**
 * The checks for a goal that came without its own. A goal is written as what to get done
 * ("Buy the right tickets for the four of you and find out the total"), so its parts are the
 * steps. When it does not come apart cleanly, the goal itself is the one check.
 */
export function goalSteps(goal: string): string[] {
  const whole = goal.replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '');
  if (!whole) return [goal];
  const lead = (part: string) => part.trim().replace(/^(?:and|then)\s+/i, '').trim();
  const tidy = (part: string) => {
    const t = part.replace(/[.;,:]+$/, '').trim();
    return t ? t[0]!.toUpperCase() + t.slice(1) : t;
  };

  // A list of things to do: "A, B, and C" / "A; B" / "A: B".
  const parts: string[] = [];
  for (const raw of whole.split(/\s*[;,:]\s*/)) {
    const fragment = lead(raw);
    if (!fragment) continue;
    if (parts.length > 0 && NOT_A_STEP.test(fragment)) parts[parts.length - 1] += `, ${fragment}`;
    else parts.push(fragment);
  }
  if (parts.length >= 2 && parts.length <= 4) return parts.map(tidy);
  if (parts.length > 4) return [tidy(whole)];

  // Two things joined by "and", when both read as something to do.
  const at = whole.search(/\s+and\s+/i);
  if (at > 0 && !/[;,:]/.test(whole)) {
    const pair = [whole.slice(0, at), lead(whole.slice(at))];
    if (pair.every((p) => p.split(/\s+/).length >= 3) && !NOT_A_STEP.test(pair[1]!))
      return pair.map(tidy);
  }
  return [tidy(whole)];
}
