/**
 * Steps cut out of a goal sentence.
 *
 * This is a fallback. A task variation that changes the goal should bring its own
 * `successCriteria`; when it does not, the goal tracker, the judge and the debrief still need
 * steps, and the only place to get them is the goal itself. A goal is written as what to get
 * done ("Buy the right tickets for the four of you and find out the total"), so where it is a
 * list of things the learner does, those are the steps.
 *
 * It must never invent a step that is not one. A step is shown to the learner and ticked by a
 * judge, so every one has to be a clause the learner does, in full:
 *
 *   • it opens with something to do ("Find out …", "Politely decline …"), or with a fronted
 *     condition and then something to do ("If you accept, find out …");
 *   • it has at least three words — "Pay", "Rent", "Giving reasons" are not steps;
 *   • it never starts or stops inside a number ("55,000", "4:15"), a bracket or a quotation.
 *
 * Whatever does not open like that belongs to the step before it ("…, with reasons",
 * "…, what it costs and how to get there"). And when a goal cannot be cut cleanly into two to
 * four such steps, the whole goal is the one step: a coarse check is better than a wrong one.
 *
 * The cutting is by rule, not by understanding, so it is deliberately cautious: a verb it does
 * not know is not a new step, a word that is as often a noun as a verb ("order", "address",
 * "pay") only counts as one when what follows reads like its object, and "to accept, refuse or
 * negotiate" is one thing to decide, not three things to do.
 */

/** Words that open something to do, and are hardly ever anything else in that position. */
const VERBS = new Set(
  `accept acknowledge adapt add adjust admit advise agree amend announce apologise apologize apply
  argue arrange arrive ask assure attend avoid be become begin borrow bring build buy cancel carry
  catch choose clarify collect come commit compare complain concede conclude confirm congratulate
  consider convey convince cope decide decline defend deliver describe dictate disagree discover
  discuss divide do don't eat enrol enroll ensure establish explain explore extend fetch fill find
  finish follow forget forgive get give go greet handle have hear hold identify imagine inform
  insist interpret interrupt introduce invite join justify keep know lay learn leave lend let
  listen lose make manage meet move negotiate notify obtain overcome pack persuade pick postpone
  prepare print propose prove put raise reach react read realise realize reassure rebook rebuild
  recommend recover refer refuse register reject remember remind remove renew repeat replace
  reschedule resolve respond retell revise rework save say see sell send settle solve speak spell
  spend stay steer strike suggest summarise summarize take talk teach tell thank translate try
  uncover understand verify wait warn weigh win wish withdraw write`.split(/\s+/),
);

/**
 * Words that are as often a noun or an adjective ("your name and address", "hours and pay",
 * "secure parking"). In the middle of a goal they open a step only when what follows reads
 * like their object.
 */
const NOUN_OR_VERB = new Set(
  `address advance answer bargain book call calm challenge change check clean clear close comment
  complete compliment contact contest cook correct count cut deal design direct draw drink drop
  email end exchange file fit fix guess guide hand help interview judge list look mention
  message name note notice offer open order own pass pay phone place plan point practice practise
  present promise question queue rank rate record rent repair reply report request reserve return
  review risk secure set share show sign slow sort start state stop study sum supply support swap
  taste test text tip top transfer travel turn update use visit walk watch welcome work`.split(/\s+/),
);

/** What can follow a verb as the start of its object or complement. */
const COMPLEMENT = new Set(
  `a an the this that these those some any each every all both another no enough more less half
  my your his her its our their me you him them us it yourself himself herself themselves
  one two three four five six seven eight nine ten
  what which who whom whose when where why how whether if
  something someone somebody anything anyone everything everyone nothing
  out up down back off away over to not`.split(/\s+/),
);

/** Words that front a condition or a circumstance: "Without being rude, …", "If you accept, …". */
const LEAD_IN = new Set(
  `after although as at before besides by despite during for from if in instead once on over since
  though through throughout unless until upon when whenever while with within without`.split(/\s+/),
);

/** Words that go in front of the verb without changing what the clause is. */
const BEFORE_VERB = new Set(
  `also always either finally first just never next now only still together`.split(/\s+/),
);

/** Words that cannot open a goal as something to do. */
const NOT_AN_OPENING = new Set(
  `a an the this that these those some any each every all both no my your his her its our their
  you he she they we it there here one two three four five six seven eight nine ten
  what which who whom whose why how whether or nor so because to not and but then`.split(/\s+/),
);

/**
 * A step that stops on one of these has been cut in the middle of a phrase. (A preposition is
 * not in the list: "what he objects to" and "who the medicine is for" end properly.)
 */
const DANGLING = new Set(`a an the and or but than your their my our its`.split(/\s+/));

/** After these, "and <verb>" continues what went before rather than starting something new. */
const HOLDS_A_VERB = new Set(`to can cannot could should must will would may might`.split(/\s+/));
/**
 * "what you do and do not eat", "what you have and have not done", "what you cook and eat at
 * home": after a clause with its own subject, these verbs carry that clause on.
 */
const SUBJECT = new Set(`i you he she they we`.split(/\s+/));
const CARRIES_ON = new Set(`be do don't eat go have know read see spend stay`.split(/\s+/));
/** Three words that stop on one of these only mean something next to the step before: "Find out his". */
const LEANS_BACK = /^(?:his|hers|theirs|yours|ours|mine|.+['’]s)$/i;

const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;
const wordsOf = (text: string): string[] => text.match(WORD) ?? [];

type Opening = 'action' | 'lead' | 'other';

/** How a stretch of the goal opens: with something to do, with a fronted circumstance, or neither. */
function opening(text: string, opensGoal: boolean): Opening {
  const words = wordsOf(text);
  let at = 0;
  // "politely decline", "still leave", "either accept": the word in front does not change what it is.
  while (at < 2 && words[at + 1] !== undefined && isBeforeVerb(words[at]!)) at++;
  const raw = words[at];
  if (raw === undefined) return 'other';
  const word = raw.toLowerCase();
  if (VERBS.has(word)) return 'action';
  if (NOUN_OR_VERB.has(word)) return opensGoal || isComplement(words[at + 1]) ? 'action' : 'other';
  if (LEAD_IN.has(word)) return 'lead';
  // A goal is an instruction, so its first word is a verb even when it is one this list has not met.
  if (opensGoal && !NOT_AN_OPENING.has(word) && /^\p{L}/u.test(word) && !/ing$/.test(word)) return 'action';
  return 'other';
}

function isBeforeVerb(raw: string): boolean {
  const word = raw.toLowerCase();
  if (VERBS.has(word) || NOUN_OR_VERB.has(word)) return false; // "reply", "supply" end in -ly too
  return BEFORE_VERB.has(word) || (word.length > 4 && word.endsWith('ly'));
}

function isComplement(raw: string | undefined): boolean {
  if (raw === undefined) return false;
  // "the", "her", "two" — or a figure, or a name ("Help Rohan to …").
  return COMPLEMENT.has(raw.toLowerCase()) || /^[\p{N}\p{Lu}]/u.test(raw);
}

/**
 * The goal with everything that must not be cut hidden: what is inside brackets and quotation
 * marks, and the separators inside a number. Same length as the goal, so positions carry over.
 */
function mask(goal: string): string {
  // By code unit, so that a position in the mask is the same position in the goal.
  const chars = goal.split('');
  const out = chars.slice();
  const CLOSER: Record<string, string> = { '(': ')', '[': ']', '（': '）', '“': '”', '«': '»', '"': '"', '「': '」' };
  let until: string | null = null;
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]!;
    if (until !== null) {
      if (c === until) until = null;
      else if (!/\s/.test(c)) out[i] = 'x';
      continue;
    }
    if (CLOSER[c] !== undefined && chars.indexOf(CLOSER[c]!, i + 1) > i) {
      until = CLOSER[c]!;
      continue;
    }
    // "55,000", "4:15", "10–12": punctuation between two digits belongs to the number.
    if (/[,;:.—–-]/.test(c) && /\p{N}/u.test(chars[i - 1] ?? '') && /\p{N}/u.test(chars[i + 1] ?? '')) out[i] = 'x';
  }
  return out.join('');
}

interface Break {
  /** Where the text before the break ends. */
  end: number;
  /** Where the text after it starts, past the separator and any "and" / "then" / "but". */
  start: number;
  /** The punctuation at the break; null for a bare "and" / "then" / "but". */
  mark: string | null;
  /** The joining word, if there is one. */
  joiner: string | null;
}

const BREAK = /\s*([,;:—]|(?<=\s)[–-](?=\s))\s*(?:(and then|and|then|but)\s+)?|\s+(and then|and|then|but)\s+/giu;

function breaksIn(masked: string): Break[] {
  const found: Break[] = [];
  for (const match of masked.matchAll(BREAK)) {
    const end = match.index;
    const start = end + match[0].length;
    if (end === 0 || start >= masked.length) continue;
    found.push({ end, start, mark: match[1] ?? null, joiner: (match[2] ?? match[3] ?? null)?.toLowerCase() ?? null });
  }
  return found;
}

const tidy = (text: string): string => {
  const t = text
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:—–-]+/, '')
    .replace(/[\s.!;,:—–-]+$/, '');
  return t ? t[0]!.toUpperCase() + t.slice(1) : t;
};

/**
 * Is this a step: a clause the learner does, in full? `opensGoal` is for the stretch a goal
 * starts with, whose first word is a verb by the way goals are written.
 */
export function isLearnerStep(step: string, opensGoal = false): boolean {
  const text = step.replace(/\s+/g, ' ').trim();
  const words = wordsOf(text);
  if (words.length < 3) return false;
  if (/^\p{N}/u.test(text)) return false;
  if (DANGLING.has(words[words.length - 1]!.toLowerCase())) return false;
  const how = opening(text, opensGoal);
  if (how === 'action') return true;
  if (how !== 'lead') return false;
  // "If you accept, find out what is expected": the fronted part, then something to do.
  const masked = mask(text);
  return breaksIn(masked).some((b) => (b.mark === ',' || b.mark === ':') && opening(text.slice(b.start), false) === 'action');
}

/**
 * The checks for a goal that came without its own: two to four clauses the learner does, cut
 * from the goal — or, when it does not come apart cleanly, the goal itself as the one check.
 */
export function goalSteps(goal: string): string[] {
  const text = goal.replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '').trim();
  if (!text) return [goal];
  const whole = [tidy(text) || text];

  const masked = mask(text);
  const breaks = breaksIn(masked);
  if (breaks.length === 0) return whole;
  // The mask only says where a cut may fall; what a piece says is always read from the goal.
  const piece = (b: number): string => text.slice(breaks[b]!.start, breaks[b + 1]?.end ?? text.length);
  const opens = (b: number): Opening => opening(piece(b), false);

  const first = opening(text.slice(0, breaks[0]!.end), true);
  if (first === 'other') return whole;

  // Where the goal is cut. A fronted circumstance ("Without being rude, …") waits for the
  // clause it belongs to and is never cut from it.
  const cuts: number[] = [];
  let waiting = first === 'lead';
  let segmentStart = 0;
  for (let b = 0; b < breaks.length; b++) {
    const at = breaks[b]!;
    const how = opens(b);
    if (waiting) {
      // "Without being rude, give him …": the comma (or colon) hands over to the clause.
      if (how === 'action' && at.mark !== null) waiting = false;
      continue;
    }
    if (how === 'action') {
      // A single word between two commas ("…, pay, …", "…, say, …") is not a step to cut out.
      if (at.mark === ',' && at.joiner === null && wordsOf(piece(b)).length < 2) continue;
      if (continuesAVerb(text.slice(segmentStart, at.end), at, piece(b))) continue;
      cuts.push(b);
      segmentStart = at.start;
      continue;
    }
    // "…; if you accept, find out …" / "…, and if she refuses, ask for …": a new clause that
    // opens with its condition. After a plain comma the same words trail the clause before
    // ("…, with reasons, and …"), so only a stronger break or a joining word starts one.
    const next = breaks[b + 1];
    const strong = at.joiner !== null || (at.mark !== null && at.mark !== ',');
    if (how === 'lead' && strong && next && (next.mark === ',' || next.mark === ':') && next.joiner === null && opens(b + 1) === 'action') {
      cuts.push(b);
      segmentStart = at.start;
      b++; // its clause comes with it
    }
  }
  if (waiting) return whole;

  // "Get her to take a photo, send it, and to repeat the steps": a list item that opens with
  // "to" shows that the verbs before it, back to the "to <verb>" it continues, are hers and
  // not the learner's.
  for (let b = 0; b < breaks.length; b++) {
    const at = breaks[b]!;
    if (!/^to\s/i.test(piece(b)) || (at.mark !== ',' && at.joiner === null)) continue;
    let since = -1;
    for (const match of text.slice(0, at.end).matchAll(/\sto\s+([\p{L}'’-]+)/giu)) {
      const verb = match[1]!.toLowerCase();
      if (VERBS.has(verb) || NOUN_OR_VERB.has(verb)) since = match.index;
    }
    if (since < 0) continue;
    for (let c = cuts.length - 1; c >= 0; c--) {
      const cut = cuts[c]!;
      if (cut < b && breaks[cut]!.start > since) cuts.splice(c, 1);
    }
  }
  if (cuts.length === 0) return whole;

  // The stretches between the cuts, as written.
  let ranges: Array<{ from: number; to: number }> = [];
  let from = 0;
  for (const b of cuts) {
    ranges.push({ from, to: breaks[b]!.end });
    from = breaks[b]!.start;
  }
  ranges.push({ from, to: text.length });

  // A stretch too short to be a step, or one that only means something next to the one before
  // it ("… and find out his"), joins its neighbour, with the words between them.
  const short = (r: { from: number; to: number }, i: number) => {
    const words = wordsOf(text.slice(r.from, r.to));
    return words.length < 3 || (i > 0 && words.length === 3 && LEANS_BACK.test(words[2]!));
  };
  for (let i = ranges.findIndex(short); i >= 0 && ranges.length > 1; i = ranges.findIndex(short)) {
    const [a, b] = i > 0 ? [i - 1, i] : [0, 1];
    ranges = [...ranges.slice(0, a), { from: ranges[a]!.from, to: ranges[b]!.to }, ...ranges.slice(b + 1)];
  }
  if (ranges.length < 2 || ranges.length > 4) return whole;

  const steps = ranges.map((r) => tidy(text.slice(r.from, r.to)));
  // Anything that still does not read as a step means the goal did not come apart cleanly.
  return steps.every((step, i) => isLearnerStep(step, i === 0)) ? steps : whole;
}

/**
 * "Decide whether to accept, refuse or negotiate" and "what you need to check and change" are
 * one thing each: the verb after the break carries on the one before it.
 */
function continuesAVerb(before: string, at: Break, after: string): boolean {
  const words = wordsOf(before).map((w) => w.toLowerCase());
  if (at.mark === null) {
    // "… need to check and change …", "… so that you can pay and leave" — but a ticket "to
    // Abbassia" or a word "to her" holds no verb.
    const tail = wordsOf(before).slice(-3);
    if (tail.some((w, i) => HOLDS_A_VERB.has(w.toLowerCase()) && !(w.toLowerCase() === 'to' && isComplement(tail[i + 1])))) return true;
    // "… what you do and do not eat …".
    const [verb, next] = wordsOf(after).map((w) => w.toLowerCase());
    return words.slice(-3, -1).some((w) => SUBJECT.has(w)) && (CARRIES_ON.has(verb ?? '') || next === 'not');
  }
  if (at.mark === ',' && at.joiner === null) {
    // "… to accept, refuse or negotiate" — but not "… what matters to her, give your opinion".
    const last = wordsOf(before).pop() ?? '';
    if (words[words.length - 2] === 'to' && !isComplement(last) && wordsOf(after).length <= 3) return true;
    // "Decide whether to split up, wait for a no-show or travel tomorrow": the choices run on
    // until the "or" that closes them.
    const whether = before.toLowerCase().lastIndexOf('whether to ');
    return whether >= 0 && !/\sor\s/i.test(before.slice(whether));
  }
  return false;
}
