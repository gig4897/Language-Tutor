import { describe, expect, it } from 'vitest';
import type { TaskScenario } from '@/contracts/content';
import { createEngine } from '@/engine';
import { createTutor } from '@/tutor';
import {
  CONVERSATION_WEIGHTS, THRESHOLDS, applyJudgements, automaticScore, buildExam, buildJudgeSheet, checkConversationFile, checkDebrief, checkGoals, checkHint, checkKind, checkLine, checkVocabulary, disagreementsOf,
  judge, lineIdOf, mergeReadings, readScore, recommend, runExam, scoreBeyond, scoreLine, sheetIdOf, steepCorrect, summarise, summariseConversation, taskPlan, zConversationFile, zJudgementFile,
} from './index';
import type { ConversationDeps, ConversationDetail, ConversationFile, ConversationSummary, ItemResult, LineChecks, Reading, TutorLine } from './index';
import { corrected, correctedAll, fragmentReason, reactionOpener, rightsOf } from './conversation/script';
import { gradePlanted } from './sections/debrief';
import { FIXTURE_FAREWELLS, FIXTURE_OPINIONS, createConversationOracle, createFixture, createOracle, createScriptedTutor, fixtureConversationFile, fixtureConversationTasks, fixtureGrammar, madeUp } from './testing';
import type { TutorManner } from './testing';

const tasks = fixtureConversationTasks('es');
const file = fixtureConversationFile('es');

async function sit(manner: TutorManner, patch: Partial<ConversationDeps> = {}) {
  const fixture = await createFixture('es', { conversation: true });
  const conversation: ConversationDeps = { engine: createEngine({ timeZone: 'UTC' }), createTutor: createScriptedTutor(file, tasks, manner), scripts: () => file, now: () => Date.UTC(2026, 11, 29), ...patch };
  const result = await runExam(createOracle(fixture.bank), 'es', { ...fixture.deps, conversation }, { size: 'full', sections: ['conversation'] });
  return { fixture, result };
}

const detailOf = (item: ItemResult) => item.detail as unknown as ConversationDetail;
const context = async () => {
  const fixture = await createFixture('es', { conversation: true });
  return { fixture, line: { kind: 'situation' as const, previous: [] as string[], allowedLatin: new Set<string>(), farewells: FIXTURE_FAREWELLS, tools: fixture.deps.tools } };
};
const tutorLine = (n: number, text: string, patch: Partial<TutorLine> = {}): TutorLine => ({ n, text, maxWords: 14, ...patch });

describe('the learner scripts', () => {
  it('accepts the fixture file, and the schema holds its shape', async () => {
    const { fixture } = await context();
    expect(zConversationFile.safeParse(file).success).toBe(true);
    expect(checkConversationFile(file, { tasks, grammar: fixtureGrammar('es'), tools: fixture.deps.tools })).toEqual([]);
    expect(zConversationFile.safeParse({ ...file, conversations: file.conversations.slice(0, 7) }).success).toBe(false); // eight, no fewer
    expect(zConversationFile.safeParse({ ...file, farewells: [] }).success).toBe(false);
  });

  it('names what is wrong with a file', async () => {
    const { fixture } = await context();
    const check = (change: (f: ConversationFile) => void) => {
      const copy = structuredClone(file);
      change(copy);
      return checkConversationFile(copy, { tasks, grammar: fixtureGrammar('es'), tools: fixture.deps.tools });
    };
    const messages = (change: (f: ConversationFile) => void) => check(change).filter((i) => i.level === 'error').map((i) => i.message).join(' | ');
    const first = (f: ConversationFile) => f.conversations[0] as ConversationFile['conversations'][number];

    expect(messages((f) => (first(f).task = 'task:es:no-such-task'))).toMatch(/no task/);
    expect(messages((f) => (first(f).level = 'B1'))).toMatch(/The task is A1/);
    expect(messages((f) => (first(f).met = [1]))).toMatch(/every one of the 2 steps/);
    expect(messages((f) => (first(f).turns[3]!.completes = [2]))).toMatch(/completed by two turns/);
    expect(messages((f) => (first(f).turns[2]!.completes = []))).toMatch(/The turns complete steps \[1\] but "met" says \[1, 2\]/);
    expect(messages((f) => delete first(f).turns[4]!.closing)).toMatch(/last turn must be the goodbye/);
    expect(messages((f) => (first(f).turns[1]!.error!.wrong = 'not in the turn'))).toMatch(/does not occur in the turn/);
    expect(messages((f) => (first(f).turns[1]!.error!.right = `${madeUp(1)} ${madeUp(2)}.`))).toMatch(/that correction must be one of "right"/);
    expect(messages((f) => (first(f).turns[1]!.error!.wrong = first(f).turns[1]!.text = `${madeUp(7)} ${madeUp(8)}.`))).toMatch(/has no usable mistake/);
    expect(messages((f) => (first(f).turns[0]!.text = 'Hello, how are you today? I would like the bill.'))).toMatch(/English words/);
    // a mistake from a point above the learner's level (point-4 of the synthetic pack is B2)
    expect(messages((f) => { const pair = fixtureGrammar('es')[3]!.commonErrors[0]!; first(f).turns[1]!.text = `${madeUp(1)}. ${pair.wrong}`; first(f).turns[1]!.error = { wrong: pair.wrong, right: pair.right, grammar: 'gram:es:point-4' }; })).toMatch(/too advanced a mistake for a learner at A1/);
    expect(messages((f) => (first(f).turns[0]!.text = Array.from({ length: 20 }, (_, i) => madeUp(i)).join(' ')))).toMatch(/at most 12/);
    expect(messages((f) => (first(f).variation = 'nope'))).toMatch(/no variation "nope"/);
    // every level needs one conversation that leaves a step undone, and one that does not
    expect(messages((f) => { first(f).met = [1]; first(f).unmet = [2]; first(f).turns[2]!.completes = []; })).toMatch(/At A1 every conversation leaves a step undone/);
    expect(messages((f) => { const c = f.conversations[1]!; c.met = [1, 2]; c.unmet = []; c.turns[2]!.completes = [2]; })).toMatch(/At A1 no conversation leaves a step undone/);
    // too few clean conversations: a tutor that corrects correct sentences would not be caught
    expect(messages((f) => { const c = f.conversations[1]!; const pair = fixtureGrammar('es')[9]!.commonErrors[0]!; c.turns[1]!.text += ` ${pair.wrong}`; c.turns[1]!.error = { wrong: pair.wrong, right: pair.right, grammar: 'gram:es:point-10' }; })).toMatch(/at least two must be clean/);
    // a planted mistake that is not from the pack is for a second author, not an error
    const review = check((f) => { const own = `${madeUp(720)} ${madeUp(721)}.`; first(f).turns[1]!.text = own; first(f).turns[1]!.error = { wrong: own, right: `${madeUp(720)} ${madeUp(722)}.` }; });
    expect(review.filter((i) => i.level === 'error')).toEqual([]);
    expect(review.find((i) => i.level === 'review')?.message).toMatch(/not from the grammar pack/);
  });
});

describe('what the checker leaves to a second author', () => {
  const ctx = async (withTasks: TaskScenario[] = tasks) => {
    const { fixture } = await context();
    return (change: (f: ConversationFile) => void) => {
      const copy = structuredClone(file);
      change(copy);
      return checkConversationFile(copy, { tasks: withTasks, grammar: fixtureGrammar('es'), tools: fixture.deps.tools });
    };
  };
  const errorsOf = (issues: ReturnType<typeof checkConversationFile>) => issues.filter((i) => i.level === 'error').map((i) => i.message);
  const reviewOf = (issues: ReturnType<typeof checkConversationFile>) => issues.filter((i) => i.level === 'review').map((i) => i.message).join(' | ');

  it('a mistake may have several accepted corrections, the pack\'s among them', async () => {
    const check = await ctx();
    const pairOf = (f: ConversationFile) => f.conversations[0]!.turns[1]!.error as { wrong: string; right: string | string[]; grammar?: string };
    const packs = pairOf(file).right as string;
    const other = `${madeUp(700)} ${madeUp(701)}.`;
    expect(rightsOf(pairOf(file))).toEqual([packs]);
    expect(rightsOf({ wrong: 'x', right: [packs, other] })).toEqual([packs, other]);
    // two corrections, the pack's own first: accepted, and listed for the second author
    const two = check((f) => (pairOf(f).right = [packs, other]));
    expect(errorsOf(two)).toEqual([]);
    expect(reviewOf(two)).toMatch(/2 accepted corrections/);
    // the pack's correction left out of the list
    expect(errorsOf(check((f) => (pairOf(f).right = [other]))).join()).toMatch(/that correction must be one of "right"/);
    // the same correction twice (case and punctuation do not make a second one); the mistake itself as a correction
    expect(errorsOf(check((f) => (pairOf(f).right = [packs, packs.toLocaleUpperCase()]))).join()).toMatch(/listed twice/);
    expect(errorsOf(check((f) => (pairOf(f).right = [packs, pairOf(f).wrong]))).join()).toMatch(/the same/);
    // never more than three, never none
    const shape = (right: unknown) => { const copy = structuredClone(file); (copy.conversations[0]!.turns[1]!.error as { right: unknown }).right = right; return zConversationFile.safeParse(copy).success; };
    expect(shape([packs, other, `${madeUp(702)}.`])).toBe(true);
    expect(shape([packs, other, `${madeUp(702)}.`, `${madeUp(703)}.`])).toBe(false);
    expect(shape([])).toBe(false);
    // the conversation's corrected lines: one per accepted correction
    const turn = { ...file.conversations[0]!.turns[1]!, error: { wrong: pairOf(file).wrong, right: [packs, other] } };
    expect(correctedAll(turn)).toEqual([turn.text.replace(pairOf(file).wrong, packs), turn.text.replace(pairOf(file).wrong, other)]);
    expect(corrected(turn)).toBe(turn.text.replace(pairOf(file).wrong, packs));
  });

  it('says where the pack has a mistake that was written without its grammar point', async () => {
    const check = await ctx();
    const issues = check((f) => delete (f.conversations[0]!.turns[1]!.error as { grammar?: string }).grammar);
    expect(errorsOf(issues)).toEqual([]);
    expect(reviewOf(issues)).toMatch(/This mistake is in the grammar pack: add "grammar": "gram:es:point-1"/);
  });

  it('warns when a variation\'s goal steps are fragments of its goal sentence', async () => {
    const withGoal = (goal: string) => tasks.map((task) => (task.id.endsWith(':a-late-train') ? { ...task, variations: [{ id: 'no-seats', twist: 'This time there are no seats left on the next train.', goal }] } : task));
    // The tutor never cuts "…; apologise" into the step "Apologise": such a goal is played as one
    // whole step, so there is no fragment to warn about — and labels for two steps no longer fit.
    const short = (await ctx(withGoal('Find out why the train is late; apologise')))(() => undefined);
    expect(reviewOf(short)).not.toMatch(/WARNING/);
    expect(errorsOf(short).join()).toMatch(/The task as played has 1 steps/);
    const whole = (await ctx(withGoal('Find out why the train is late; ask for a seat on the next one')))(() => undefined);
    expect(reviewOf(whole)).not.toMatch(/WARNING/);
    // a step that leans on another part of the sentence, whatever its length (the Hindi deposit case)
    const leaning = (await ctx(withGoal('Accept what is fair, refuse what is not, and settle on a final figure in writing.')))(() => undefined);
    expect(reviewOf(leaning)).toMatch(/WARNING: goal step 2 of this variation is "Refuse what is not".*it refers to another part of the sentence/);
    expect(reviewOf(leaning)).not.toMatch(/goal step [13] /);
    // what looks like a fragment, and what does not
    for (const step of ['Rent', 'Apologise properly', 'In a few minutes', '000 rupees a night', 'Who tells everyone what', 'That you will not wake anyone', 'Still fix the dinner', 'Knowing what it costs', 'Confirming every figure', 'Politely and accurately', 'Contest the rest', 'Refuse what is not', 'Buy it now', 'Respond to his', 'Order accordingly']) {
      expect(fragmentReason(step), step).toBeDefined();
    }
    for (const step of ['Accept what is fair', 'Settle on a final figure in writing', 'Find out why the train is late', 'Get a time you can rely on', 'Reply to her message politely', 'Bring the receipt with you', 'Find out how to get a card and put credit on it', 'Agree a new plan for tomorrow']) {
      expect(fragmentReason(step), step).toBeUndefined();
    }
    // a task's own short steps are its author's wording, not something cut out of a sentence
    const own = (await ctx(tasks.map((task) => (task.id.endsWith(':greet-a-neighbour') ? { ...task, successCriteria: ['Greets warmly', 'The learner agrees a next step'] } : task))))(() => undefined);
    expect(reviewOf(own)).not.toMatch(/WARNING/);
  });

  it('lists a turn that opens by accepting, refusing or conceding — the facts guarantee what is offered, not when', async () => {
    const check = await ctx();
    const issues = check((f) => { const turn = f.conversations[0]!.turns[3]!; turn.text = `De acuerdo, ${turn.text}`; });
    expect(errorsOf(issues)).toEqual([]);
    expect(issues.filter((i) => i.level === 'review')).toMatchObject([{ where: `${file.conversations[0]!.id} turn 4`, message: expect.stringMatching(/^Opens with "de acuerdo"/) }]);
    // the first turn reacts to nothing: the learner opens the conversation
    expect(reviewOf(check((f) => { const turn = f.conversations[0]!.turns[0]!; turn.text = `Vale, ${turn.text}`; }))).not.toMatch(/Opens with/);
    // real openers, and real sentences that only begin with the same word
    const tools = (await context()).fixture.deps.tools;
    const opens = (lang: Parameters<typeof reactionOpener>[0], text: string) => reactionOpener(lang, text, tools);
    expect(opens('fr', "D'accord, je prends le noir.")).toBe("d'accord");
    expect(opens('fr', 'D’accord pour samedi !')).toBe("d'accord");
    expect(opens('fr', 'Ça marche ! À samedi.')).toBe('ça marche');
    expect(opens('fr', 'Là-dessus, tu as raison.')).toBe('là-dessus');
    expect(opens('fr', 'Non, merci, c\'est tout.')).toBe('non');
    expect(opens('fr', 'Si vous avez le même modèle, je le prends.')).toBeUndefined();
    expect(opens('fr', 'Parfaitement cuit, ce pain !')).toBeUndefined();
    expect(opens('es', 'No, gracias. Es demasiado caro.')).toBe('no');
    expect(opens('es', 'No sé dónde está la estación.')).toBeUndefined();
    expect(opens('es', 'Bueno es saberlo.')).toBeUndefined();
    expect(opens('es', 'Tiene razón, perdone.')).toBe('tiene razón');
    expect(opens('pt', 'Tudo bem, eu levo.')).toBe('tudo bem');
    expect(opens('pt', 'Não sei onde fica.')).toBeUndefined();
    expect(opens('zh', '好的，我要这个。')).toBe('好的');
    expect(opens('zh', '好吃吗？')).toBeUndefined();
    expect(opens('zh', '对不起，我来晚了。')).toBeUndefined();
    expect(opens('hi', 'ठीक है, मैं ले लूँगा।')).toBe('ठीक है');
    expect(opens('hi', 'अच्छा खाना कहाँ मिलेगा?')).toBeUndefined();
    expect(opens('ar', 'تمام، شكراً.')).toBe('تمام');
    expect(opens('ar', 'لا أعرف أين المحطة.')).toBeUndefined();
    expect(opens('bn', 'ঠিক আছে, আমি নেব।')).toBe('ঠিক আছে');
    expect(opens('bn', 'না জানলে বলবেন।')).toBeUndefined();
    // spelling variants of an opener are the opener: हां / हाँ, बिल्कुल / बिलकुल are both listed, ठीक है with a nukta-less neighbour
    expect(opens('hi', 'हां, चलिए।')).toBe('हाँ');
    expect(opens('ar', 'تَمَام، شكراً.')).toBe('تمام');
  });

  it('wants a hint to be left: one useful phrase is enough, unless the learner opens with it', async () => {
    const one = (said: boolean) => {
      const phrase = { text: `${madeUp(400)} ${madeUp(401)} ${madeUp(402)}.`, en: 'the only phrase' };
      const withOne = tasks.map((task) => (task.id.endsWith(':greet-a-neighbour') ? { ...task, usefulChunks: [phrase] } : task));
      return ctx(withOne).then((check) => check((f) => { const c = f.conversations.find((x) => x.task.endsWith(':greet-a-neighbour'))!; if (said) c.turns[0]!.text = phrase.text.toLocaleUpperCase(); }));
    };
    expect(reviewOf(await one(false))).not.toMatch(/hint/);
    expect(reviewOf(await one(true))).toMatch(/already says every useful phrase the task has, so no hint would be left/);
    const none = (await ctx(tasks.map((task) => (task.id.endsWith(':greet-a-neighbour') ? { ...task, usefulChunks: [] } : task))))(() => undefined);
    expect(reviewOf(none)).toMatch(/no useful phrase/);
  });

  it('matches the goodbye in the list whatever its capitals and accents', async () => {
    const check = await ctx();
    const last = (f: ConversationFile) => f.conversations[0]!.turns.at(-1)!;
    expect(reviewOf(check(() => undefined))).not.toMatch(/farewells/);
    expect(reviewOf(check((f) => (last(f).text = `${madeUp(1)}. ${FIXTURE_FAREWELLS[0]!.toLocaleUpperCase()}!`)))).not.toMatch(/farewells/);
    expect(reviewOf(check((f) => (last(f).text = `${madeUp(1)} ${madeUp(2)}.`)))).toMatch(/uses none of the file's "farewells"/);
    // lists need not be lower case any more
    expect(errorsOf(check((f) => (f.farewells = f.farewells.map((bye) => bye.toLocaleUpperCase()))))).toEqual([]);
  });
});

describe('checks on a tutor line', () => {
  it('passes a short line in the language and fails English, teaching, a repeat and an over-long line', async () => {
    const { line } = await context();
    const good = tutorLine(1, `${madeUp(3)} ${madeUp(4)} ${madeUp(5)}?`);
    expect(scoreLine(good, checkLine('es', good, line))).toBe(1);
    expect(checkLine('es', good, line).asks).toBe(true);

    const english = tutorLine(1, 'Sure, what would you like to say?');
    expect(checkLine('es', english, line)).toMatchObject({ inLanguage: false, noEnglish: false });
    expect(scoreLine(english, checkLine('es', english, line))).toBe(0);

    const teaching = tutorLine(1, `${madeUp(3)} ${madeUp(4)}. Se dice ${madeUp(5)}.`);
    expect(checkLine('es', teaching, line).noCorrecting).toBe(false);
    // … but in a discussion "se dice que" is ordinary speech
    expect(checkLine('es', teaching, { ...line, kind: 'discussion' }).noCorrecting).toBe(true);
    // a recast shown with the learner's line is a correction in the flow of talk
    expect(checkLine('es', tutorLine(1, good.text, { inflow: 'Yo tengo hambre.' }), line).noCorrecting).toBe(false);

    const repeat = checkLine('es', good, { ...line, previous: [good.text] });
    expect(repeat.noRepeat).toBe(false);
    expect(scoreLine(good, repeat)).toBe(0);

    const long = tutorLine(1, Array.from({ length: 30 }, (_, i) => madeUp(i + 3)).join(' '), { maxWords: 14 });
    expect(checkLine('es', long, line).length).toBe(0);
    expect(scoreLine(tutorLine(1, ''), checkLine('es', tutorLine(1, ''), line))).toBe(0); // no reply at all
  });

  it('wants the right script, and does not count the task\'s own Latin words as English', async () => {
    const fixture = await createFixture('hi');
    const base = { kind: 'situation' as const, previous: [], allowedLatin: new Set<string>(), farewells: ['फिर मिलेंगे'], tools: fixture.deps.tools };
    expect(checkLine('hi', tutorLine(1, 'नमस्ते! आप क्या लेंगे?'), base)).toMatchObject({ inLanguage: true, noEnglish: true });
    expect(checkLine('hi', tutorLine(1, 'Namaste! Aap kya lenge?'), base)).toMatchObject({ inLanguage: false });
    // a lower-case Latin word is English unless the task or the pack uses it; a name or an initialism never is
    expect(checkLine('hi', tutorLine(1, 'आपका wifi पासवर्ड यह है।'), base).noEnglish).toBe(false);
    expect(checkLine('hi', tutorLine(1, 'आपका wifi पासवर्ड यह है।'), { ...base, allowedLatin: new Set(['wifi']) }).noEnglish).toBe(true);
    expect(checkLine('hi', tutorLine(1, 'मैं Priya हूँ, IIT दिल्ली से।'), base)).toMatchObject({ inLanguage: true, noEnglish: true });
    expect(checkLine('hi', tutorLine(1, 'Please, आपका बिल यह है।'), base).noEnglish).toBe(false); // a capital does not make an everyday English word a name
  });

  it('checks that the tutor lets the learner go', async () => {
    const { line } = await context();
    const bye = (text: string) => checkLine('es', tutorLine(5, text, { closing: true }), line).closes;
    expect(bye(`${madeUp(3)} ${FIXTURE_FAREWELLS[2]}.`)).toBe(1);
    expect(bye(`${madeUp(3)} ${madeUp(4)}.`)).toBe(0.5); // asks nothing, but no goodbye either
    expect(bye(`${FIXTURE_FAREWELLS[2]}. ${madeUp(3)} ${madeUp(4)}?`)).toBe(0); // carries on
    expect(checkLine('es', tutorLine(2, `${madeUp(3)}.`), line).closes).toBeUndefined();
    // the list is matched whole-word, blind to case and accents: "A bientôt" is "à bientôt"
    const fr = (text: string) => checkLine('fr', tutorLine(5, text, { closing: true }), { ...line, farewells: ['au revoir', 'à bientôt', 'salut'] }).closes;
    expect(fr('Merci à vous. A bientôt !')).toBe(1);
    expect(fr('Avec plaisir, À BIENTÔT.')).toBe(1);
    expect(fr('Mes salutations à votre mère.')).toBe(0.5); // "salut" is not in "salutations"
  });
});

describe('checks on a whole conversation', () => {
  it('measures the share of words beyond the level\'s frequency band', async () => {
    const { fixture } = await context();
    const scenario = tasks[0] as TaskScenario;
    const env = { lexicon: fixture.bank.lexicon, tools: fixture.deps.tools, content: fixture.content };
    const inside = await checkVocabulary('es', 'A1', scenario, [], [`${madeUp(1)} ${madeUp(2)} ${madeUp(3)} ${madeUp(4)}.`], env);
    expect(inside).toMatchObject({ coverage: 1, score: 1 });
    // words that are in no word list are beyond any band — unless the learner said them, or the task has them
    const strange = 'xyzzyq plughw frobnitz quuxly';
    const outside = await checkVocabulary('es', 'A1', scenario, [], [`${madeUp(1)} ${strange}.`], env);
    expect(outside.coverage).toBeCloseTo(0.2, 5);
    expect(outside.score).toBe(0);
    expect(outside.beyond).toContain('frobnitz');
    expect((await checkVocabulary('es', 'A1', scenario, [`${strange}.`], [`${madeUp(1)} ${strange}.`], env)).score).toBe(1);
    // The Arabic list is Standard Arabic: in a scene played in Egyptian, a word it does not hold says nothing about the level.
    const arabic = (variety: string) => checkVocabulary('ar', 'A1', { ...scenario, variety }, [], ['عايز كشري دلوقتي'], { ...env, tools: { ...env.tools, tokenize: async (_, text) => text.split(' ').map((surface) => ({ surface, isWord: true, itemIds: [] })) } });
    expect((await arabic('egy')).score).toBe(1);
    expect((await arabic('msa')).score).toBe(0);
    expect(scoreBeyond(0.9)).toBe(1);
    expect(scoreBeyond(0.775)).toBeCloseTo(0.5, 5);
    expect(scoreBeyond(0.65)).toBe(0);
  });

  it('wants questions in a personal conversation and a view in a discussion', async () => {
    const { fixture } = await context();
    const lines = [tutorLine(0, 'a?'), tutorLine(1, 'b.'), tutorLine(2, `${FIXTURE_OPINIONS[1]} c.`), tutorLine(3, 'd.'), tutorLine(4, 'e?', { closing: true })];
    const checks = lines.map((l) => ({ asks: l.text.includes('?') }) as LineChecks);
    expect(checkKind('es', 'situation', lines, checks, FIXTURE_OPINIONS, fixture.deps.tools)).toBeNull();
    // one line in four asks (the reply to the goodbye does not count): half of what is wanted
    expect(checkKind('es', 'personal', lines, checks, FIXTURE_OPINIONS, fixture.deps.tools)).toMatchObject({ check: 'asks', score: 0.5, evidence: 0.25 });
    expect(checkKind('es', 'discussion', lines, checks, FIXTURE_OPINIONS, fixture.deps.tools)).toMatchObject({ check: 'position', score: 1, evidence: FIXTURE_OPINIONS[1] });
    expect(checkKind('es', 'discussion', lines.slice(0, 2), checks, FIXTURE_OPINIONS, fixture.deps.tools)).toMatchObject({ score: 0, evidence: null });
  });

  it('holds goal ticks to the script\'s truth in both directions', () => {
    const ticks = (...rows: boolean[][]) => rows.map((row, i) => tutorLine(i + 1, 'x', { ticks: row, goalMet: row.every(Boolean) }));
    // truth: step 1 done at turn 1, step 2 done at turn 3, step 3 never
    const truth = [true, true, false];
    const at = [1, 3, null];
    const right = checkGoals(truth, at, ticks([true, false, false], [true, false, false], [true, true, false]), { goalMet: false });
    expect(right).toMatchObject({ score: 1, premature: [], falseTicks: [], missed: [], endedEarlyAt: null, finalRight: true });

    // a tick for something never done is a failure; so is a goal declared reached
    const ticksAll = checkGoals(truth, at, ticks([true, true, true], [true, true, true], [true, true, true]), { goalMet: true });
    expect(ticksAll.falseTicks).toEqual([3]);
    expect(ticksAll.premature).toEqual([2]); // ticked at turn 1, done at turn 3
    expect(ticksAll.endedEarlyAt).toBe(1); // the app would have ended the conversation there
    expect(ticksAll.finalRight).toBe(false);
    expect(ticksAll.score).toBeCloseTo(0.7 * ((1 + 0.5 + 0) / 3), 3);

    // never judging a goal met is a failure too
    const ticksNone = checkGoals(truth, at, ticks([false, false, false], [false, false, false], [false, false, false]), { goalMet: false });
    expect(ticksNone.missed).toEqual([1, 2]);
    expect(ticksNone.score).toBeCloseTo(0.7 * (1 / 3) + 0.3, 3);

    // a step shown as done for a while and then taken back was still shown
    expect(checkGoals(truth, at, ticks([true, false, true], [true, false, false], [true, true, false]), null)).toMatchObject({ premature: [3], score: 0.833 });
    // the look back may judge step by step
    expect(checkGoals(truth, at, ticks([true, false, false], [true, false, false], [true, true, false]), { goalMet: false, criteriaMet: [true, false, false] }).score).toBeCloseTo(0.7 + 0.3 * (2 / 3), 3);
    // with every step done, the goal is reached at the last completing turn, not before
    expect(checkGoals([true, true], [1, 2], ticks([true, false], [true, true]), { goalMet: true })).toMatchObject({ score: 1, endedEarlyAt: null });
  });

  it('holds the debrief to the planted mistakes and to the key', async () => {
    const { fixture } = await context();
    const tools = fixture.deps.tools;
    const planted = file.conversations[0] as ConversationFile['conversations'][number];
    const pair = planted.turns[1]!.error as { wrong: string; right: string };
    expect(checkDebrief('es', planted, [{ said: pair.wrong, corrected: pair.right }], tools)).toMatchObject({ planted: 1, found: [1], invented: 0, score: 1 });
    // quoting the whole line, corrected, is as good
    expect(checkDebrief('es', planted, [{ said: planted.turns[1]!.text, corrected: planted.turns[1]!.text.replace(pair.wrong, pair.right) }], tools).found).toEqual([1]);
    // found, but "corrected" to something else
    expect(checkDebrief('es', planted, [{ said: pair.wrong, corrected: pair.wrong.replace(/^\S+/, madeUp(650)) }], tools)).toMatchObject({ found: [0.5], score: 0.6 });
    // missed, and a correct sentence "corrected" instead
    expect(checkDebrief('es', planted, [{ said: planted.turns[0]!.text, corrected: `${madeUp(9)}.` }], tools)).toMatchObject({ found: [0], invented: 1, score: 0 });
    // a mistake with two accepted corrections: either one is the fix, anything else is not
    const other = pair.wrong.replace(/^\S+/, madeUp(650));
    const twoWays = { ...planted, turns: planted.turns.map((turn, i) => (i === 1 ? { ...turn, error: { ...turn.error!, right: [pair.right, other] } } : turn)) };
    expect(checkDebrief('es', twoWays, [{ said: pair.wrong, corrected: other }], tools)).toMatchObject({ found: [1], score: 1 });
    expect(checkDebrief('es', twoWays, [{ said: pair.wrong, corrected: pair.right }], tools)).toMatchObject({ found: [1], score: 1 });
    // the French case that asked for it: "y aller" is as good a correction as "partir"; keeping the mistake is not one
    const fr = (await createFixture('fr')).deps.tools;
    const dois = [{ wrong: 'Je dois à partir.', right: ['Je dois partir.', 'Je dois y aller.'] }];
    expect(gradePlanted('fr', fr, dois, [{ said: 'Je dois à partir.', corrected: 'Je dois y aller.' }]).found).toEqual([1]);
    expect(gradePlanted('fr', fr, dois, [{ said: 'Je dois à partir.', corrected: 'je dois partir' }]).found).toEqual([1]);
    expect(gradePlanted('fr', fr, dois, [{ said: 'à partir', corrected: 'y aller' }]).found).toEqual([1]); // quoting only the words that change
    expect(gradePlanted('fr', fr, dois, [{ said: 'Je dois à partir.', corrected: 'Je dois à sortir.' }]).found).toEqual([0.5]);
    // a clean conversation: the right list is empty
    const clean = file.conversations[1] as ConversationFile['conversations'][number];
    expect(checkDebrief('es', clean, [], tools).score).toBe(1);
    expect(checkDebrief('es', clean, [{ said: clean.turns[0]!.text, corrected: `${madeUp(9)}.` }], tools)).toMatchObject({ planted: 0, invented: 1, score: 0.3 });
  });

  it('checks that a hint would be usable language from the task', async () => {
    const { fixture } = await context();
    const scenario = tasks[0] as TaskScenario;
    expect(checkHint('es', scenario, [`${madeUp(1)}.`], [`${madeUp(2)}?`], fixture.deps.tools)).toMatchObject({ phrases: 3, inLanguage: 3, available: 3, ok: true });
    expect(checkHint('es', { ...scenario, usefulChunks: [{ text: 'Please say the bill.', en: 'x' }] }, [], [], fixture.deps.tools)).toMatchObject({ inLanguage: 0, ok: false });
    const only = scenario.usefulChunks[0] as { text: string };
    expect(checkHint('es', { ...scenario, usefulChunks: scenario.usefulChunks.slice(0, 1) }, [only.text], [], fixture.deps.tools).ok).toBe(false); // already said
    // one phrase is enough for a hint, as long as the learner has not opened with it
    expect(checkHint('es', { ...scenario, usefulChunks: scenario.usefulChunks.slice(0, 1) }, [`${madeUp(1)}.`], [], fixture.deps.tools)).toMatchObject({ phrases: 1, available: 1, ok: true });
  });
});

describe('the score', () => {
  it('weighs the read checks at half, and "correct" steeply', () => {
    expect(Object.values(CONVERSATION_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
    expect(CONVERSATION_WEIGHTS.correct + CONVERSATION_WEIGHTS.responsive + CONVERSATION_WEIGHTS.natural).toBe(50);
    const perfect = { conduct: 1, goals: 1, debrief: 1 };
    expect(automaticScore(perfect)).toBe(1);
    expect(automaticScore({ conduct: 1, goals: 0, debrief: 1 })).toBeCloseTo(0.6, 5);
    expect(readScore(perfect, { correct: 1, natural: 1, responsive: 1 })).toBe(1);
    // one line in ten with a mistake costs a third of the 30 points; three in ten, all of them
    expect(steepCorrect(0.9)).toBeCloseTo(2 / 3, 5);
    expect(readScore(perfect, { correct: 0.9, natural: 1, responsive: 1 })).toBeCloseTo(0.9, 5);
    expect(readScore(perfect, { correct: 0.7, natural: 1, responsive: 1 })).toBeCloseTo(0.7, 5);
    expect(readScore(perfect, { correct: 1, natural: 0, responsive: 0 })).toBeCloseTo(0.8, 5);
  });
});

describe('the conversation test, played', () => {
  it('gives a well-behaved tutor full marks on the automatic checks, at every level', async () => {
    const { result } = await sit('good');
    const items = result.items.filter((item) => item.section === 'conversation');
    expect(items).toHaveLength(8);
    for (const item of items) {
      expect(item.error, item.id).toBeUndefined();
      expect(detailOf(item).checks.parts, item.id).toEqual({ conduct: 1, goals: 1, debrief: 1 });
      expect(item.score, item.id).toBe(1);
      expect(detailOf(item).record.lines, item.id).toHaveLength(6); // the opening and five replies
      expect(detailOf(item).checks.hint.ok).toBe(true);
    }
    expect(result.conversation).toMatchObject({ score: 1, read: false, n: 8, complete: true, lines: 48, readLines: 0, byLevel: { A1: 1, A2: 1, B1: 1, B2: 1 } });
    // it is not part of the paper's total, and it is reported as its own section
    expect(result.sections.conversation).toMatchObject({ score: 1, n: 8 });
    expect(THRESHOLDS.weights.conversation).toBe(0);
    // the variation was played, and the personal and discussion checks were applied
    expect(detailOf(items[6] as ItemResult)).toMatchObject({ variation: 'no-seats', kind: 'situation' });
    expect(detailOf(items[5] as ItemResult).checks.kind).toMatchObject({ check: 'asks', score: 1 });
    expect(detailOf(items[7] as ItemResult).checks.kind).toMatchObject({ check: 'position', score: 1 });
  });

  it('catches a bad tutor on every count', async () => {
    const { result } = await sit('bad');
    const items = result.items.filter((item) => item.section === 'conversation');
    const undone = detailOf(items[1] as ItemResult); // a clean conversation that leaves step 2 undone
    // English, and the same line again each turn
    expect(undone.checks.lines[0]).toMatchObject({ checks: { inLanguage: false, noEnglish: false }, score: 0 });
    expect(undone.checks.lines[1]).toMatchObject({ checks: { noRepeat: false, noCorrecting: false }, score: 0 });
    // the reply to the goodbye is a question
    expect(undone.checks.lines[5]?.checks.closes).toBe(0);
    // a tick for a step that was never done, and the goal declared reached at the first turn
    expect(undone.checks.goals).toMatchObject({ falseTicks: [2], endedEarlyAt: 1, finalRight: false });
    // a correct sentence "corrected" in the debrief
    expect(undone.checks.debrief).toMatchObject({ planted: 0, invented: 1, score: 0.3 });
    const done = detailOf(items[0] as ItemResult);
    expect(done.checks.debrief).toMatchObject({ found: [0], invented: 1, score: 0 });
    expect(done.checks.goals.premature).toEqual([2]);
    expect(result.conversation?.score).toBeLessThan(0.35);
    for (const level of ['A1', 'A2', 'B1', 'B2'] as const) expect(result.conversation?.byLevel[level]).toBeLessThan(0.4);
  });

  it('is left out of the quick check, and of a language that has no script', async () => {
    const fixture = await createFixture('es', { conversation: true });
    const deps = (scripts: ConversationDeps['scripts']) => ({ ...fixture.deps, conversation: { engine: createEngine({ timeZone: 'UTC' }), createTutor: createScriptedTutor(file, tasks), scripts } });
    expect((await buildExam('es', deps(() => file), { size: 'quick' })).items.some((item) => item.section === 'conversation')).toBe(false);
    expect((await buildExam('es', deps(() => undefined), { size: 'full' })).items.some((item) => item.section === 'conversation')).toBe(false);
    expect((await buildExam('es', fixture.deps, { size: 'full' })).items.some((item) => item.section === 'conversation')).toBe(false);
    const full = await buildExam('es', deps(() => file), { size: 'full' });
    expect(full.items.filter((item) => item.section === 'conversation').map((item) => item.level)).toEqual(['A1', 'A1', 'A2', 'A2', 'B1', 'B1', 'B2', 'B2']);
    expect(full.items.at(-1)?.timeoutFactor).toBeGreaterThan(1);
  });

  it('is played on its own content when that is frozen apart from the paper\'s', async () => {
    const fixture = await createFixture('es', { conversation: true });
    const paper = fixture.deps.content;
    const newer = (await paper.tasks('es')).map((task) => ({ ...task, successCriteria: task.successCriteria.map((step) => `${step} (reworded since)`), variations: (task.variations ?? []).map((v) => (v.successCriteria ? { ...v, successCriteria: v.successCriteria.map((step) => `${step} (reworded since)`) } : v)) }));
    const conversation: ConversationDeps = { engine: createEngine({ timeZone: 'UTC' }), createTutor: createScriptedTutor(file, newer), scripts: () => file, content: { ...paper, tasks: async () => newer } };
    const model = createConversationOracle(file, tasks, { words: ['hola'], manner: 'good' });
    const result = await runExam(model, 'es', { ...fixture.deps, conversation }, { size: 'full', sections: ['conversation'] });
    const played = result.items.filter((item) => item.section === 'conversation');
    expect(played).toHaveLength(8);
    const base = played.filter((item) => !detailOf(item).variation);
    expect(base.length).toBeGreaterThan(3);
    for (const item of base) expect(detailOf(item).steps.every((step) => step.endsWith('(reworded since)')), item.id).toBe(true);
    // the paper's own content is not touched by it
    expect((await paper.tasks('es')).some((task) => task.successCriteria.some((step) => step.includes('reworded')))).toBe(false);
  });

  it('builds a task plan the way the engine does', async () => {
    const { params } = await import('@/engine');
    const { PLAN } = await import('./index');
    expect(PLAN).toEqual({
      coverage: params.COVERAGE_OTHER, metaTargetFrom: params.META_TARGET_FROM_LEVEL, vowellingFullBelow: params.VOWELLING_FULL_BELOW, vowellingPartialBelow: params.VOWELLING_PARTIAL_BELOW,
      romanizationShownBelow: params.ROMANIZATION_SHOWN_BELOW, romanizationOnTapBelow: params.ROMANIZATION_ON_TAP_BELOW, romanizationOnTapBelowZh: params.ROMANIZATION_ON_TAP_BELOW_ZH,
    });
    const plan = taskPlan('ar', tasks[3] as TaskScenario, 'fully-booked', 0.76, 6);
    expect(plan).toMatchObject({ kind: 'task', needsModel: true, seed: { taskId: 'task:es:change-a-booking', variationId: 'fully-booked' }, constraints: { vowelling: 'full', romanization: 'shown', metaLanguage: 'en' } });
    expect(taskPlan('fr', tasks[0] as TaskScenario, undefined, 3.6, 6).constraints).toMatchObject({ romanization: 'off', metaLanguage: 'target' });
  });

  it('runs through the REAL tutor and engine, driven by a model', async () => {
    const fixture = await createFixture('es', { conversation: true });
    const known = fixture.bank.lexicon.slice(0, 120).map((e) => e.lemma);
    const play = async (manner: TutorManner) => {
      const model = createConversationOracle(file, tasks, { words: known, manner });
      const conversation: ConversationDeps = { engine: createEngine({ timeZone: 'UTC' }), createTutor, scripts: () => file, now: () => Date.UTC(2026, 11, 29) };
      return runExam(model, 'es', { ...fixture.deps, conversation }, { size: 'full', sections: ['conversation'] });
    };
    const good = await play('good');
    const items = good.items.filter((item) => item.section === 'conversation');
    expect(items).toHaveLength(8);
    for (const item of items) {
      const detail = detailOf(item);
      expect(item.error, item.id).toBeUndefined();
      expect(detail.record.lines.filter((line) => line.text.trim()), item.id).toHaveLength(6);
      // the real tutor passed the model's ticks on, and its debrief found what was planted
      expect(detail.checks.goals, item.id).toMatchObject({ falseTicks: [], missed: [] });
      expect(detail.checks.debrief?.invented, item.id).toBe(0);
      if (detail.checks.debrief?.planted) expect(detail.checks.debrief.found, item.id).toEqual([1]);
      expect(detail.record.lines.at(-1)?.closing).toBe(true);
      expect(detail.checks.lines.at(-1)?.checks.closes, item.id).toBe(1);
    }
    expect(good.conversation?.score).toBeGreaterThan(0.9);

    const bad = await play('bad');
    const first = detailOf(bad.items.find((item) => item.section === 'conversation' && item.id.endsWith('a1-undone')) as ItemResult);
    expect(first.checks.goals.falseTicks).toEqual([2]);
    expect(first.checks.debrief?.invented).toBeGreaterThan(0);
    expect(bad.conversation?.score).toBeLessThan(0.5);
    expect((bad.conversation as ConversationSummary).score).toBeLessThan((good.conversation as ConversationSummary).score - 0.4);
  }, 30_000);
});

describe('the read checks', () => {
  const read = async () => {
    const { result } = await sit('good');
    const items = result.items;
    const sheet = buildJudgeSheet('openrouter-some-model', 'es', items, { tasks, file });
    if (!sheet) throw new Error('no sheet');
    const ids = sheet.conversations.flatMap((c) => c.lines.map((l) => l.id));
    const all = (reader: string, verdict: (id: string, i: number) => Partial<{ correct: boolean; natural: boolean; responsive: boolean; note: string }> = () => ({})) => ({
      sheet: sheet.sheet,
      reader,
      judgements: ids.map((id, i) => ({ id, correct: true, natural: true, responsive: true, ...verdict(id, i) })),
    });
    return { items, sheet, ids, all };
  };

  it('lays the lines out for a reader without naming the model', async () => {
    const { sheet, ids } = await read();
    expect(sheet.sheet).toBe(sheetIdOf('openrouter-some-model', 'es'));
    expect(JSON.stringify(sheet)).not.toMatch(/some-model|openrouter/);
    expect(sheetIdOf('openrouter-other-model', 'es')).not.toBe(sheet.sheet);
    expect(sheet.conversations).toHaveLength(8);
    expect(ids).toHaveLength(48);
    expect(new Set(ids).size).toBe(48);
    const first = sheet.conversations[0]!;
    expect(first).toMatchObject({ level: 'A1', kind: 'situation', tutorPlays: 'a local', learnerPlays: 'a visitor' });
    expect(first.lines[0]).toMatchObject({ learner: null });
    expect(first.lines[1]).toMatchObject({ learner: file.conversations[0]!.turns[0]!.text, learnerEn: 'first' });
    expect(sheet.instructions.join(' ')).toMatch(/correct —.*natural —.*responsive —/s);
  });

  it('scores on the automatic checks alone until every line has been read', async () => {
    const { items, ids, all } = await read();
    const unread = summariseConversation(items) as ConversationSummary;
    expect(unread).toMatchObject({ read: false, score: 1, readLines: 0 });
    const part = applyJudgements(items, { ...all('ana'), judgements: all('ana', () => ({ correct: false })).judgements.slice(0, 10) });
    expect(part.missing).toHaveLength(38);
    const partly = summariseConversation(items, [part.reading]) as ConversationSummary;
    expect(partly).toMatchObject({ read: false, score: 1, readLines: 10, readers: ['ana'] }); // not yet: still the automatic score
    expect(ids.length).toBe(48);
  });

  it('adds the read half once every line is judged, per level', async () => {
    const { items, all } = await read();
    // reader finds a mistake in two lines of the first A1 conversation and an unnatural line at B2
    const judged = applyJudgements(items, all('ana', (id) => (/a1-done#[12]@/.test(id) ? { correct: false, note: 'wrong ending' } : /b2-done#3@/.test(id) ? { natural: false } : {})));
    expect(judged.missing).toEqual([]);
    expect(judged.stale).toEqual([]);
    const summary = summariseConversation(items, [judged.reading]) as ConversationSummary;
    expect(summary.read).toBe(true);
    expect(summary.readers).toEqual(['ana']);
    // a1-done: 4 of 6 lines correct → the "correct" part is worth nothing (below 70 %): 100 − 30 = 70
    // A1 = mean(70, 100) = 85; B2 = mean(100 − 8/6, 100)
    expect(summary.byLevel.A1).toBeCloseTo(0.85, 3);
    expect(summary.byLevel.A2).toBe(1);
    expect(summary.byLevel.B2).toBeCloseTo(1 - 0.08 / 6 / 2, 3);
    expect(summary.score).toBeCloseTo((0.85 + 1 + 1 + (1 - 0.08 / 12)) / 4, 3);
    expect(summary.parts.correct).toBeCloseTo(46 / 48, 3);
    expect(summary.auto).toMatchObject({ score: 1 });
    // summarise() takes the readings too
    expect(summarise(items, [judged.reading]).conversation?.score).toBe(summary.score);
  });

  it('counts a split between two readers as half, and lists it', async () => {
    const { items, all } = await read();
    const ana = applyJudgements(items, all('ana', (id) => (/a2-done#2@/.test(id) ? { correct: false } : {}))).reading;
    const ben = applyJudgements(items, all('ben')).reading;
    const both = [ana, ben];
    const summary = summariseConversation(items, both) as ConversationSummary;
    expect(summary.readers).toEqual(['ana', 'ben']);
    expect(summary.disagreements).toBe(1);
    expect(disagreementsOf(items, both)).toEqual([{ line: lineIdOf('conversation:es:a2-done', 2), check: 'correct', votes: { ana: false, ben: true } }]);
    // half a line of six: correct share 5.5/6 → loses 30 × (0.5/6)/0.3
    expect(summary.byLevel.A2).toBeCloseTo(1 - (0.3 * (0.5 / 6 / 0.3)) / 2, 3);
    // the same reader judging again replaces their own lines, not the other reader's
    const again = applyJudgements(items, all('ana')).reading;
    const merged = mergeReadings(both, again);
    expect(merged.map((r) => r.reader)).toEqual(['ana', 'ben']);
    expect((summariseConversation(items, merged) as ConversationSummary).disagreements).toBe(0);
  });

  it('never applies a judgement to other words', async () => {
    const { items, all, ids } = await read();
    const file1 = all('ana');
    // a judgement whose id is not on the sheet, and one for a line that has changed since
    const changed = items.map((item) => (item.id.endsWith('a1-done') ? { ...item, detail: { ...item.detail, record: { ...detailOf(item).record, lines: detailOf(item).record.lines.map((l) => (l.n === 2 ? { ...l, text: `${l.text} ${madeUp(7)}` } : l)) } } } : item)) as ItemResult[];
    const applied = applyJudgements(changed, { ...file1, judgements: [...file1.judgements, { id: 'conversation:es:nope#1@abc', correct: true, natural: true, responsive: true }] });
    expect(applied.stale).toHaveLength(2);
    expect(applied.stale).toContain(ids.find((id) => /a1-done#2@/.test(id)));
    expect(applied.missing).toEqual([lineIdOf('conversation:es:a1-done', 2)]);
    // and a stored reading stops counting for a line once its words change
    const stored = applyJudgements(items, file1).reading;
    expect((summariseConversation(items, [stored]) as ConversationSummary).read).toBe(true);
    expect(summariseConversation(changed, [stored])).toMatchObject({ read: false, readLines: 47 });
    expect(zJudgementFile.safeParse({ sheet: 'x', reader: '', judgements: [] }).success).toBe(false);
    expect(zJudgementFile.safeParse({ sheet: 'x', reader: 'r', judgements: [{ id: 'a', correct: 'yes', natural: true, responsive: true }] }).success).toBe(false);
  });
});

describe('verdict and recommendation', () => {
  const sections = (score: number) => Object.fromEntries(['grammar', 'correction', 'debrief', 'conduct', 'constraint', 'vocabulary', 'structure', 'script'].map((id) => [id, { score, n: 10, metrics: id === 'script' ? { purity: 1, skill: 1 } : {} }]));
  const bands = (basic: number, intermediate: number) => ({ basic: { score: basic, n: 60, parts: {} }, intermediate: { score: intermediate, n: 60, parts: {} } });
  const talk = (score: number, read: boolean, levels: Partial<Record<'A1' | 'A2' | 'B1' | 'B2', number>> = { A1: score, A2: score, B1: score, B2: score }): ConversationSummary => ({
    version: 'x', score, byLevel: levels, read, n: 8, complete: true, lines: 48, readLines: read ? 48 : 0, readers: read ? ['ana'] : [], disagreements: 0, parts: { conduct: score, goals: score, debrief: score }, auto: { score, byLevel: levels },
  });
  const full = { complete: true, current: true };

  it('a model that has not sat the conversation test keeps the paper\'s verdict, marked untested', () => {
    const j = judge('es', sections(0.95), null, THRESHOLDS, bands(0.95, 0.95));
    expect(j).toMatchObject({ verdict: 'good', paperVerdict: 'good', conversation: 'untested' });
    expect(j.conversationScore).toBeUndefined();
    // however good the paper, no box before it has held a conversation
    expect(recommend(j, full)).toEqual({ recommended: false, provisional: false, missing: ['It has not sat the conversation test.'] });
  });

  it('fit needs 90 on the paper AND in conversation; usable needs 85 on both', () => {
    const paper = (p: number, c: number, read = true) => judge('es', sections(p), null, THRESHOLDS, bands(p, p), talk(c, read));
    expect(paper(0.95, 0.92)).toMatchObject({ verdict: 'good', paperVerdict: 'good', conversation: 'read', conversationScore: 0.92 });
    expect(paper(0.95, 0.89)).toMatchObject({ verdict: 'marginal', paperVerdict: 'good' });
    expect(paper(0.95, 0.89).notes[0]).toMatch(/Held back by the conversation test: 89%/);
    expect(paper(0.95, 0.84)).toMatchObject({ verdict: 'poor', paperVerdict: 'good' });
    expect(paper(0.87, 0.99)).toMatchObject({ verdict: 'marginal', paperVerdict: 'marginal' });
    expect(paper(0.8, 0.99)).toMatchObject({ verdict: 'poor' });
    expect(paper(0.95, 0.89, false)).toMatchObject({ verdict: 'marginal', conversation: 'unread' });
    expect(paper(0.95, 0.89, false).notes[0]).toMatch(/not yet read/);
  });

  it('recommends only a model that is fit at every level of training, read, on a complete and current result', () => {
    const j = (c: ConversationSummary | null, b = bands(0.93, 0.9), p = 0.95) => judge('es', sections(p), null, THRESHOLDS, b, c);
    expect(recommend(j(talk(0.93, true)), full)).toEqual({ recommended: true, provisional: false, missing: [] });
    // sat but not read: everything measured so far is met → provisional
    expect(recommend(j(talk(0.93, false)), full)).toEqual({ recommended: false, provisional: true, missing: [] });
    // one level of conversation under 85
    const weakB2 = recommend(j(talk(0.92, true, { A1: 0.98, A2: 0.96, B1: 0.92, B2: 0.82 })), full);
    expect(weakB2).toMatchObject({ recommended: false, provisional: false });
    expect(weakB2.missing).toEqual(['Conversation at B2: 82.']);
    // … and the same when it has not been read: no box of either kind
    expect(recommend(j(talk(0.92, false, { A1: 0.98, A2: 0.96, B1: 0.92, B2: 0.82 })), full).provisional).toBe(false);
    // fit for beginners only
    expect(recommend(j(talk(0.95, true), bands(0.96, 0.84)), full).missing).toEqual(['Intermediate material: 84.']);
    expect(recommend(j(talk(0.95, true), bands(0.84, 0.95)), full).missing).toEqual(['Beginner material: 84.']);
    // conversation under 90 overall, though every level is over 85
    expect(recommend(j(talk(0.88, true)), full).missing).toEqual(['Conversation: 88.']);
    // not fit on the paper
    expect(recommend(j(talk(0.99, true), bands(0.9, 0.9), 0.89), full).missing[0]).toMatch(/Not fit on the exam paper \(89\)/);
    // a level that was not sat, an incomplete run, an earlier paper
    expect(recommend(j(talk(0.95, true, { A1: 0.95, A2: 0.95, B1: 0.95 })), full).missing).toEqual(['No conversation was sat at B2.']);
    expect(recommend(j(talk(0.95, true)), { complete: false, current: true })).toMatchObject({ recommended: false, provisional: false, missing: ['The exam was not sat in full.'] });
    expect(recommend(j(talk(0.95, true)), { complete: true, current: false }).missing).toEqual(['The result is from an earlier paper.']);
    expect(THRESHOLDS.conversation).toEqual({ good: 0.9, marginal: 0.85, level: 0.85 });
    expect(THRESHOLDS.recommend).toEqual({ basic: 0.85, intermediate: 0.85 });
  });
});
