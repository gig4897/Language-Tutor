/**
 * Steps cut from a goal that came without its own. The rule is: clauses the learner does, in
 * full, or the whole goal — never a fragment, never half a number. Checked by example, and
 * then over every goal that the seven content packs hold.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { goalSteps, isLearnerStep } from './goal-steps';
import { playScenario } from './variation';

const ROOT = resolve(__dirname, '../../..');
const LANGS = ['zh', 'hi', 'es', 'ar', 'fr', 'bn', 'pt'] as const;

/** The goal as the one step: itself, less its full stop. */
const whole = (goal: string): string[] => [goal.replace(/[.!]+$/, '')];

describe('a goal that is a list of things to do comes apart into them', () => {
  it.each([
    [
      'Buy the right tickets for the four of you and find out the total.',
      ['Buy the right tickets for the four of you', 'Find out the total'],
    ],
    [
      'Compare the film with the book, say which you prefer and why, and persuade Élodie to read it — or not.',
      ['Compare the film with the book', 'Say which you prefer and why', 'Persuade Élodie to read it — or not'],
    ],
    [
      'Say what you think schools should do, with reasons, and find a proposal that Théo could accept.',
      ['Say what you think schools should do, with reasons', 'Find a proposal that Théo could accept'],
    ],
    [
      'Keep the conversation going: find out three things about Marta.',
      ['Keep the conversation going', 'Find out three things about Marta'],
    ],
    [
      'Try for 250; then decide, politely, whether to accept his last price or to leave.',
      ['Try for 250', 'Decide, politely, whether to accept his last price or to leave'],
    ],
    [
      'Deal with the two new claims one at a time — accept what is fair at a fair price, refuse the rest — and agree the final sum.',
      ['Deal with the two new claims one at a time', 'Accept what is fair at a fair price', 'Refuse the rest', 'Agree the final sum'],
    ],
    [
      // A word in front of the verb stays with it.
      'Get your medicine out of the bag tonight and still keep a place on the flight you need.',
      ['Get your medicine out of the bag tonight', 'Still keep a place on the flight you need'],
    ],
    [
      // What does not open with something to do belongs to the step before it.
      'Find out what the three-day tour includes, what it costs for you as a foreigner, and the departure details, and decide whether to book.',
      ['Find out what the three-day tour includes, what it costs for you as a foreigner, and the departure details', 'Decide whether to book'],
    ],
    [
      'Describe one grandparent — looks, habits, a favourite saying — and tell one thing that you learned from them; find out who brought Dadi up.',
      ['Describe one grandparent — looks, habits, a favourite saying', 'Tell one thing that you learned from them', 'Find out who brought Dadi up'],
    ],
  ])('%s', (goal, steps) => {
    expect(goalSteps(goal)).toEqual(steps);
  });
});

describe('a step is never a fragment', () => {
  it.each([
    // The four that were reported: "Rent", "Giving reasons", "Without a photograph", "000 rupees a night".
    ['Find terms for a six-month stay that you can afford — rent, deposit, advance payment — or decide to walk away.', null],
    ['Negotiate a better salary or better terms, giving reasons.', null],
    [
      'Without a photograph, find another way of supporting your case, and reach a figure you can accept.',
      ['Without a photograph, find another way of supporting your case', 'Reach a figure you can accept'],
    ],
    ['Find a way of staying two nights during the fair for about 2,000 rupees a night, knowing exactly what you get for it.', null],
    // One or two words are not a step: they stay with their neighbour.
    [
      'Order something that can be served at once, pay, and be gone within five minutes.',
      ['Order something that can be served at once, pay', 'Be gone within five minutes'],
    ],
    ['Apologise, explain what happened, and offer the guest a new date.', ['Apologise, explain what happened', 'Offer the guest a new date']],
    ['Choose something else to take away, and pay.', null],
    ['Order a coffee and a croissant.', null],
    ['Get a refund.', null],
    ['Pay.', null],
    // Three words that lean on the step before them stay with it.
    ['Talk about your week, ask about hers, and agree a second plan.', ['Talk about your week, ask about hers', 'Agree a second plan']],
    ['Describe your life in ten years as you hope it will be, and find out his.', null],
    // A list of things, not of things to do.
    ['Find out when it opens, what it costs, how to get there, whether to book, and where to eat.', null],
    ['Arrange to leave at 4:15 am: the door, something to eat, and transport to the station.', null],
    ['Give another person’s name, address and nationality, and pay.', null],
    // A word that is a noun here, though it can be a verb.
    ['Agree the hours and pay for the first month.', null],
    ['Describe your home and work in two sentences.', null],
    ['Find a hotel with breakfast, secure parking and a lift.', null],
    ['Give your name and order number and wait.', null],
    // … and is a verb when it has an object.
    ['Find out the opening hours and book a table for four.', ['Find out the opening hours', 'Book a table for four']],
    ['Explain the mix-up and name the dish you ordered.', ['Explain the mix-up', 'Name the dish you ordered']],
    // An aside between commas.
    ['Agree a price of, say, 300 rupees for the two.', null],
    // More than four things to do: the goal is the check.
    ['Greet her, order a coffee, ask the price, pay the bill, thank her warmly and say goodbye properly.', null],
  ])('%s', (goal, steps) => {
    expect(goalSteps(goal)).toEqual(steps ?? whole(goal));
  });

  it('knows a step from a fragment', () => {
    for (const step of ['Find out the total', 'Politely decline the invitation', 'Still keep a place on the flight', 'If you accept, find out what is expected', 'Without a photograph, find another way', 'Book a table for four', 'Either accept the offer or walk away'])
      expect(isLearnerStep(step), step).toBe(true);
    for (const fragment of ['Rent', 'Giving reasons', 'Without a photograph', '000 rupees a night', 'Pay', 'Hear hers', 'Address and nationality', 'Breakfast time and wi-fi', 'Luggage included in the', 'Who shops and who cooks', 'Courteously and with reasons', 'Agree a price for the', 'Order number and name'])
      expect(isLearnerStep(fragment), fragment).toBe(false);
    // A goal opens with a verb by the way goals are written, even one this list has not met.
    expect(isLearnerStep('Haggle for the scarf')).toBe(false);
    expect(isLearnerStep('Haggle for the scarf', true)).toBe(true);
    expect(isLearnerStep('Two tickets to Lyon', true)).toBe(false);
  });
});

describe('a number, a bracket and a quotation are never cut open', () => {
  it.each([
    ['Get his agreement to transfer at least 55,000 of the 60,000 rupees by a named date, confirmed in a message, without damaging the relationship.', null],
    [
      'Find out the price of crab, bargain, and arrange a meal for two within 1,500 meticais.',
      ['Find out the price of crab, bargain', 'Arrange a meal for two within 1,500 meticais'],
    ],
    ['Agree a rent of 1,050 euros, and settle the deposit and the date.', ['Agree a rent of 1,050 euros', 'Settle the deposit and the date']],
    [
      'Decide quickly whether to take separate seats on the 2:00 or to arrive late, buy the tickets and find the platform.',
      ['Decide quickly whether to take separate seats on the 2:00 or to arrive late', 'Buy the tickets', 'Find the platform'],
    ],
    [
      'Find another way to reach Lisbon by 19:30 and get your train ticket refunded.',
      ['Find another way to reach Lisbon by 19:30', 'Get your train ticket refunded'],
    ],
    [
      'Find a plan that meets her real need (4,000 boxes in the shops by the 28th) within your limits, and get her to accept it.',
      ['Find a plan that meets her real need (4,000 boxes in the shops by the 28th) within your limits', 'Get her to accept it'],
    ],
    [
      'Describe a festival from your childhood (what you ate, wore and did), and find out what she misses most about hers.',
      ['Describe a festival from your childhood (what you ate, wore and did)', 'Find out what she misses most about hers'],
    ],
    [
      'Explain the reasons for the policy without hiding behind "orders from above, and find out", and offer the team one real concession.',
      ['Explain the reasons for the policy without hiding behind "orders from above, and find out"', 'Offer the team one real concession'],
    ],
  ])('%s', (goal, steps) => {
    expect(goalSteps(goal)).toEqual(steps ?? whole(goal));
  });
});

describe('a verb that carries on what went before is not a new step', () => {
  it.each([
    // One thing to decide, not three things to do.
    ['Decide whether to accept, refuse or negotiate.', null],
    [
      'Decide whether to split up, wait for a no-show or both travel tomorrow, and have the tickets changed to match.',
      ['Decide whether to split up, wait for a no-show or both travel tomorrow', 'Have the tickets changed to match'],
    ],
    ['Explain what you need to check and change before Friday.', null],
    ['Persuade him to come and bring his sister along.', null],
    // The other person does these.
    ['Get Doña Marta to take a photo, send it and open one that she receives, and to repeat the steps.', null],
    // A clause with its own subject is still running.
    [
      'Make clear what you do and do not eat, and find two things in the canteen that you can have.',
      ['Make clear what you do and do not eat', 'Find two things in the canteen that you can have'],
    ],
    [
      'Tell Mahmoud what you plan and hope to do in the next year or two, find out his plans, and give him your honest opinion.',
      ['Tell Mahmoud what you plan and hope to do in the next year or two', 'Find out his plans', 'Give him your honest opinion'],
    ],
    // … but what the learner does next is still a step.
    [
      'Explain what has happened, show who you are and get back into your room without paying.',
      ['Explain what has happened', 'Show who you are', 'Get back into your room without paying'],
    ],
    ['Buy a ticket to Abbassia and find out where to change trains.', ['Buy a ticket to Abbassia', 'Find out where to change trains']],
    [
      'Help Catherine weigh up the offer: ask what matters to her, give your opinion, and suggest a way of deciding.',
      ['Help Catherine weigh up the offer', 'Ask what matters to her', 'Give your opinion', 'Suggest a way of deciding'],
    ],
  ])('%s', (goal, steps) => {
    expect(goalSteps(goal)).toEqual(steps ?? whole(goal));
  });
});

describe('a condition in front stays with the clause it belongs to', () => {
  it.each([
    [
      'In five minutes: make the essential apology, put the credit right today, and arrange a proper talk for when she is back.',
      ['In five minutes: make the essential apology', 'Put the credit right today', 'Arrange a proper talk for when she is back'],
    ],
    [
      'Decide between staying, travelling and accepting her invitation; if you accept, find out what is expected of a guest at New Year.',
      ['Decide between staying, travelling and accepting her invitation', 'If you accept, find out what is expected of a guest at New Year'],
    ],
    [
      'As the manager, explain why the company wants people back, listen to Amr, and offer him an arrangement he accepts.',
      ['As the manager, explain why the company wants people back', 'Listen to Amr', 'Offer him an arrangement he accepts'],
    ],
    ['After proper greetings, accept the invitation — or decline politely, with a reason.', null],
    ['In the time it takes to finish a drink, bring him to a decision that he can defend to his parents tonight.', null],
    ['Either get a repair date after all, or accept the rent cut with at least two further conditions.', null],
  ])('%s', (goal, steps) => {
    expect(goalSteps(goal)).toEqual(steps ?? whole(goal));
  });
});

describe('an empty or odd goal', () => {
  it('comes back as it is', () => {
    expect(goalSteps('')).toEqual(['']);
    expect(goalSteps('   ')).toEqual(['   ']);
    expect(goalSteps('没事')).toEqual(['没事']);
    expect(goalSteps('Two tickets to Lyon, and find the platform.')).toEqual(['Two tickets to Lyon, and find the platform']);
  });
});

/* ───────────────────────── over every goal in the packs ───────────────────────── */

interface AuthoredTask {
  id: string;
  goal: string;
  variations?: Array<{ id: string; goal?: string; successCriteria?: string[] }>;
}

/** Read as plain JSON: the files are being written to, and this test is about goals only. */
function tasksOf(lang: string): AuthoredTask[] {
  return JSON.parse(readFileSync(resolve(ROOT, `content/${lang}/tasks.json`), 'utf8')) as AuthoredTask[];
}

const words = (text: string): string[] => text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? [];

/** Words that a clause the learner does never opens with (said here, apart from the cutter's own lists). */
const NEVER_OPENS = new Set(
  `a an the some any your my his her their its our one two three four five six both each every no not
  why how what when where whether who whom whose which or so but and then to too also especially
  including using giving knowing having being`.split(/\s+/),
);
/** Words that a clause never stops on. */
const NEVER_ENDS = new Set(`a an the and or but than your their my our its`.split(/\s+/));
/** What may lie between two steps in the goal: punctuation and a joining word, nothing else. */
const BETWEEN = /^[\s,;:—–-]*(?:(?:and then|and|then|but)\s+)?$/i;

/** Everything that must hold of the steps cut from a goal. Returns what is wrong, or null. */
function wrongWith(goal: string, steps: string[]): string | null {
  const text = goal.replace(/\s+/g, ' ').trim();
  if (steps.length < 1 || steps.length > 4) return `${steps.length} steps`;
  if (steps.length === 1) return steps[0] === text.replace(/[.!]+$/, '').trim() ? null : `a single step that is not the goal: “${steps[0]}”`;

  let from = 0;
  for (const [i, step] of steps.entries()) {
    const said = words(step);
    if (said.length < 3) return `shorter than three words: “${step}”`;
    if (!isLearnerStep(step, i === 0)) return `not a clause the learner does: “${step}”`;
    const opens = said[0]!.toLowerCase();
    if (/^\p{N}/u.test(step)) return `opens with a figure: “${step}”`;
    // (A word in -ing is a participle, not something to do — "bring" and "ring" aside.)
    if (i > 0 && (NEVER_OPENS.has(opens) || (/ing$/.test(opens) && !/^(?:b?ring|sing)$/.test(opens)))) return `opens with “${opens}”: “${step}”`;
    if (NEVER_ENDS.has(said[said.length - 1]!.toLowerCase())) return `stops in mid-phrase: “${step}”`;
    for (const [open, close] of [['(', ')'], ['“', '”'], ['«', '»']] as const)
      if (step.split(open).length !== step.split(close).length) return `cut inside ${open}${close}: “${step}”`;

    // Nothing invented, nothing dropped: the step is a stretch of the goal, in order, and only
    // punctuation and a joining word lie between it and the one before.
    const at = text.toLowerCase().indexOf(step.toLowerCase(), from);
    if (at < 0) return `not the goal's own words, in order: “${step}”`;
    const gap = text.slice(from, at);
    if (i === 0 ? gap !== '' : !BETWEEN.test(gap)) return `words lost before “${step}”: “${gap}”`;
    // A cut never falls inside a number: "55,000", "4:15".
    if (/\p{N}$/u.test(text.slice(0, at).replace(/[,.:]$/, '')) && /^\p{N}/u.test(step) && /[,.:]$/.test(text.slice(0, at))) return `a number cut open before “${step}”`;
    from = at + step.length;
  }
  if (!/^[\s.!;,:—–-]*$/.test(text.slice(from))) return `words lost at the end: “${text.slice(from)}”`;
  for (const number of text.match(/\p{N}+(?:[,.:]\p{N}+)+/gu) ?? [])
    if (!steps.some((step) => step.includes(number))) return `the number ${number} is not whole in any step`;
  return null;
}

describe('every goal in the seven packs', () => {
  it('the check itself catches what it is for', () => {
    const goal = 'Find a room for about 2,000 rupees a night, giving reasons, and pay the rent.';
    expect(wrongWith(goal, ['Find a room for about 2', '000 rupees a night', 'Pay the rent'])).toMatch(/shorter|figure|clause|number/);
    expect(wrongWith(goal, ['Find a room for about 2,000 rupees a night', 'Giving reasons', 'Pay the rent'])).toMatch(/shorter than three words/);
    expect(wrongWith(goal, ['Find a room for about 2,000 rupees a night', 'Giving reasons at length', 'Pay the rent'])).toMatch(/not a clause|not the goal/);
    expect(wrongWith(goal, ['Find a room for about 2,000 rupees a night, giving reasons', 'Pay the rent'])).toBeNull();
    expect(wrongWith(goal, ['Find a room', 'Pay the rent'])).toMatch(/words lost/);
    expect(wrongWith(goal, [goal.slice(0, -1)])).toBeNull();
    expect(wrongWith(goal, ['Find a room'])).toMatch(/single step that is not the goal/);
  });

  it('is cut into clauses the learner does, or left whole: no fragment, no number split', () => {
    const failures: string[] = [];
    let goals = 0;
    let cut = 0;
    for (const lang of LANGS) {
      for (const task of tasksOf(lang)) {
        // The fallback is for a variation's goal; the task's own goal is the same kind of sentence.
        const all = [{ where: task.id, goal: task.goal }, ...(task.variations ?? []).flatMap((v) => (v.goal ? [{ where: `${task.id}#${v.id}`, goal: v.goal }] : []))];
        for (const { where, goal } of all) {
          const steps = goalSteps(goal);
          const wrong = wrongWith(goal, steps);
          if (wrong) failures.push(`${where}: ${wrong}\n    ${goal}`);
          goals++;
          if (steps.length > 1) cut++;
        }
      }
    }
    expect(failures.slice(0, 20), `${failures.length} of ${goals} goals`).toEqual([]);
    // Every pack was read, and the fallback still earns its keep where it runs.
    expect(goals).toBeGreaterThan(1500);
    expect(cut).toBeGreaterThan(goals / 3);
  });

  it('a variation played without steps of its own gets steps that hold to the same rule; authored steps are left alone', () => {
    const failures: string[] = [];
    let fallback = 0;
    let authored = 0;
    for (const lang of LANGS) {
      for (const task of tasksOf(lang)) {
        for (const variation of task.variations ?? []) {
          const where = `${task.id}#${variation.id}`;
          const played = playScenario(task as never, variation.id).scenario;
          if (variation.successCriteria) {
            authored++;
            if (played.successCriteria !== variation.successCriteria) failures.push(`${where}: authored steps were changed`);
          } else if (variation.goal?.trim()) {
            fallback++;
            const wrong = wrongWith(variation.goal, played.successCriteria);
            if (wrong) failures.push(`${where}: ${wrong}`);
          } else if (played.successCriteria !== (task as { successCriteria?: string[] }).successCriteria) {
            failures.push(`${where}: the task's own steps were not kept`);
          }
        }
      }
    }
    expect(failures.slice(0, 20)).toEqual([]);
    expect(fallback + authored).toBeGreaterThan(1500);
  });
});
