import { describe, expect, it } from 'vitest';
import type { LearnerState, NewEvent, TaskDebrief, TaskTurnResult } from '@/contracts';
import { createEngine } from '@/engine';
import { alreadyUsed, availableHints, conversationReducer, historyBefore, learnerLines, measureTalk, openLine, sameLine, speechFor, starterOf, startConversation, taskEvents, toHistory, wasAssisted } from './conversation';
import type { ConversationAction, ConversationState } from './conversation';
import { CAFE, makePlan, sentenceOf, taskContent } from './testing';

const content = taskContent();
const reply = (text: string, met: boolean[], extra: Partial<TaskTurnResult> = {}): TaskTurnResult => ({ reply: sentenceOf(text), criteriaMet: met, goalMet: met.every(Boolean), ...extra });
const run = (actions: ConversationAction[], from: ConversationState = startConversation(content)) => actions.reduce(conversationReducer, from);
const send = (text: string, via: 'spoke' | 'typed' = 'typed'): ConversationAction => ({ type: 'send', text, via, hinted: false, ...(via === 'spoke' ? { speech: { durationMs: 3000, pauseRatio: 0.2 } } : {}) });
const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const count = (text: string) => text.split(/\s+/).filter(Boolean).length;

describe('conversation reducer', () => {
  it('opens with the tutor’s line and nothing met', () => {
    const state = startConversation(content);
    expect(state.lines).toHaveLength(1);
    expect(state.lines[0]).toMatchObject({ who: 'tutor', text: 'Bonjour ! Vous désirez ?' });
    expect(state.criteriaMet).toEqual([false, false, false]);
    expect(state.ended).toBeNull();
  });

  it('streams a reply, then settles it with the goal steps it confirmed', () => {
    let state = run([send('Bonjour'), { type: 'delta', text: 'Bon' }, { type: 'delta', text: 'jour !' }]);
    expect(state.pendingId).toBe(1);
    expect(state.streamed).toBe('Bonjour !');
    state = run([{ type: 'reply', result: reply('Bonjour ! Et avec ça ?', [true, false, false]), maxTurns: 6 }], state);
    expect(state.pendingId).toBeNull();
    expect(state.streamed).toBe('');
    expect(state.lines.map((line) => line.who)).toEqual(['tutor', 'learner', 'tutor']);
    expect(learnerLines(state)[0]).toMatchObject({ status: 'answered', via: 'typed' });
    expect(state.lines[2]).toMatchObject({ who: 'tutor', newlyMet: [0] });
    expect(state.criteriaMet).toEqual([true, false, false]);
    expect(state.ended).toBeNull();
  });

  it('ends when the goal is met, and when the turn budget is spent', () => {
    const goal = run([send('Bonjour'), { type: 'reply', result: reply('Merci !', [true, true, true]), maxTurns: 6 }]);
    expect(goal.ended).toBe('goal');
    const budget = run([send('un'), { type: 'reply', result: reply('Oui ?', [false, false, false]), maxTurns: 2 }, send('deux'), { type: 'reply', result: reply('Pardon ?', [false, false, false]), maxTurns: 2 }]);
    expect(budget.ended).toBe('budget');
    // Nothing more can be sent once it has ended.
    expect(run([send('trois')], budget)).toBe(budget);
  });

  it('keeps the learner’s words when a turn fails, and can retry or hand them back', () => {
    const failed = run([send('Je voudrais un café'), { type: 'delta', text: 'Tr' }, { type: 'fail', failure: { code: 'network', title: 'Your model could not be reached', message: 'Check the address.' } }]);
    expect(failed.lines).toHaveLength(2);
    expect(openLine(failed)).toMatchObject({ text: 'Je voudrais un café', status: 'failed' });
    expect(failed.failure).toMatchObject({ lineId: 1, code: 'network' });
    expect(failed.streamed).toBe('');
    // A second message cannot be sent on top of an unanswered one.
    expect(run([send('autre')], failed)).toBe(failed);

    const retried = run([{ type: 'retry' }], failed);
    expect(retried.pendingId).toBe(1);
    expect(retried.failure).toBeNull();
    expect(retried.lines).toHaveLength(2);
    const answered = run([{ type: 'reply', result: reply('Très bien.', [true, false, false]), maxTurns: 6 }], retried);
    expect(answered.lines.map((line) => line.text)).toEqual(['Bonjour ! Vous désirez ?', 'Je voudrais un café', 'Très bien.']);

    const withdrawn = run([{ type: 'withdraw' }], failed);
    expect(withdrawn.lines).toHaveLength(1);
    expect(withdrawn.failure).toBeNull();
  });

  it('attaches the single in-flow recast to the line it belongs to', () => {
    const state = run([send('Avez croissant vous'), { type: 'reply', result: reply('Désolé.', [false, false, false], { inflow: { recast: 'Vous avez des croissants ?' } }), maxTurns: 6 }]);
    expect(learnerLines(state)[0]?.recast).toEqual({ recast: 'Vous avez des croissants ?' });
  });

  it('gives the tutor the history before the line being answered', () => {
    const state = run([send('Bonjour'), { type: 'reply', result: reply('Oui ?', [true, false, false]), maxTurns: 6 }, send('Un café')]);
    expect(historyBefore(state, 3)).toEqual([
      { role: 'assistant', content: 'Bonjour ! Vous désirez ?' },
      { role: 'user', content: 'Bonjour' },
      { role: 'assistant', content: 'Oui ?' },
    ]);
    expect(toHistory(state.lines)).toHaveLength(4);
  });

  it('can be ended early with a reply still on its way, keeping what was said', () => {
    const state = run([send('Bonjour'), { type: 'end', by: 'learner' }]);
    expect(state.ended).toBe('learner');
    expect(state.pendingId).toBeNull();
    expect(learnerLines(state)).toHaveLength(1);
  });
});

describe('hints', () => {
  it('gives a start, not the phrase', () => {
    expect(starterOf('fr', "Je voudrais un café, s'il vous plaît.")).toBe('Je voudrais\u00a0…');
    expect(starterOf('fr', "L'addition, s'il vous plaît.")).toBe("L'addition, s'il\u00a0…");
    // A single word is never handed over whole.
    expect(starterOf('fr', 'Bonjour !')).toBe('Bo…');
    expect(starterOf('fr', 'Merci')).toBe('Me…');
    expect(starterOf('zh', '一共多少钱？')).toBe('一共…');
    expect(starterOf('ar', 'الحساب كام؟')).toBe('الحساب\u00a0…');
  });

  it('leaves out phrases the learner has already used', () => {
    expect(alreadyUsed(normalize, 'Bonjour !', ['bonjour, un café'])).toBe(true);
    expect(alreadyUsed(normalize, "Je voudrais un café, s'il vous plaît.", ["je voudrais un café s'il vous plait"])).toBe(true);
    expect(alreadyUsed(normalize, "L'addition, s'il vous plaît.", ['Bonjour'])).toBe(false);
    // …and phrases that turned out to be the other person's lines. A greeting inside a longer
    // line of theirs does not count: the learner still has to greet back.
    expect(availableHints('fr', CAFE.usefulChunks, [], normalize, ['Bonjour ! Vous désirez ?', "L'addition, s'il vous plaît ?"]).map((hint) => hint.chunk.en)).toEqual(['Hello!', "I'd like a coffee, please."]);
    expect(sameLine(normalize, 'هنا ولا تيك أواي؟', ['أهلاً! عايز إيه؟', 'هنا ولا تيك أواي؟'])).toBe(true);
    expect(sameLine(normalize, 'Bonjour !', ['Bonjour ! Vous désirez ?'])).toBe(false);
    const hints = availableHints('fr', CAFE.usefulChunks, ['Bonjour'], normalize);
    expect(hints.map((hint) => hint.chunk.en)).toEqual(["I'd like a coffee, please.", 'The bill, please.']);
    expect(hints[0]?.starter).toBe('Je voudrais\u00a0…');
  });
});

describe('what a task leaves behind', () => {
  const engine = createEngine({ timeZone: 'UTC' });
  const state: LearnerState = engine.reduce('fr', [], [], Date.UTC(2026, 11, 27));
  const plan = makePlan('task', 'fr');
  const debrief: TaskDebrief = {
    goalMet: true,
    level: 1.3,
    confidence: 0.7,
    wentWell: 'You asked for the bill.',
    errors: [{ said: 'Vous avez croissants', corrected: 'Vous avez des croissants ?', note: 'The plural article des cannot be dropped.', category: 'grammar', itemId: 'gram:fr:indefinite-articles', skill: 'writing' }],
    measures: { tokens: 9, lexicalDiversity: 2, lexicalSophistication: 1, errorsPer100: 11 },
  };
  const talk = run([send('Bonjour je voudrais un café'), { type: 'reply', result: reply('Très bien.', [true, true, false]), maxTurns: 6 }, send("L'addition s'il vous plaît"), { type: 'reply', result: reply('Merci !', [true, true, true]), maxTurns: 6 }]);
  const noHelp = { hints: 0, phrasesOpened: false, meaningsRevealed: 0 };
  const types = (events: NewEvent[]) => events.map((event) => event.type);

  it('records errors, the graded production, the goal and the activity through record.taskFinished', () => {
    const events = taskEvents({ plan, state, content, lines: talk.lines, debrief, help: noHelp, lookedUp: [], ms: 120_000, completed: true, count, now: 1000 });
    expect(types(events)).toEqual(['item.introduced', 'error.logged', 'production.scored', 'ability.evidence', 'ability.evidence', 'activity.completed']);
    const done = events.at(-1);
    expect(done).toMatchObject({ type: 'activity.completed', kind: 'task', completed: true, goalMet: true, taskId: CAFE.id, tutorTokens: 9, learnerTokens: 9, ms: 120_000 });
    const scored = events.find((event) => event.type === 'production.scored');
    expect(scored).toMatchObject({ skill: 'writing', level: 1.3, measures: debrief.measures });
    expect(events.filter((event) => event.type === 'ability.evidence').map((event) => (event.type === 'ability.evidence' ? [event.skill, event.origin, event.score] : null))).toEqual([
      ['writing', 'task', 1],
      ['reading', 'task', 1],
    ]);
  });

  it('does not count the goal as unassisted evidence when help was used', () => {
    for (const help of [{ ...noHelp, hints: 1 }, { ...noHelp, phrasesOpened: true }, { ...noHelp, meaningsRevealed: 2 }]) {
      expect(wasAssisted(help)).toBe(true);
      const events = taskEvents({ plan, state, content, lines: talk.lines, debrief, help, lookedUp: [], ms: 1, completed: true, count });
      expect(types(events)).toEqual(['item.introduced', 'error.logged', 'production.scored', 'activity.completed']);
    }
    expect(wasAssisted(noHelp)).toBe(false);
  });

  it('tells the tutor about speaking time only when every turn was spoken', () => {
    const spoken = run([send('Bonjour je voudrais un café', 'spoke'), { type: 'reply', result: reply('Merci !', [true, true, true]), maxTurns: 6 }]);
    const measured = measureTalk(spoken.lines, count);
    expect(measured).toMatchObject({ skill: 'speaking', spokenTokens: 5, spokenMs: 3000, pauseRatio: 0.2 });
    expect(speechFor(measured)).toEqual({ spoken: true, timing: { durationMs: 3000, pauseRatio: 0.2 } });

    // Mostly spoken, one line typed: still "speaking", but no rate is claimed.
    const mixed = run([send('Bonjour je voudrais un café', 'spoke'), { type: 'reply', result: reply('Oui ?', [true, false, false]), maxTurns: 6 }, send('Merci'), { type: 'reply', result: reply('Merci !', [true, true, true]), maxTurns: 6 }]);
    expect(speechFor(measureTalk(mixed.lines, count))).toEqual({ spoken: true });
    expect(speechFor(measureTalk(talk.lines, count))).toEqual({ spoken: false });
  });

  it('records a spoken task as speaking (and listening), with the tutor’s measures as they are', () => {
    const spoken = run([send('Bonjour je voudrais un café', 'spoke'), { type: 'reply', result: reply('Merci !', [true, true, true]), maxTurns: 6 }]);
    const measures = { ...debrief.measures, wordsPerMinute: 100, pauseRatio: 0.2 };
    const events = taskEvents({ plan, state, content, lines: spoken.lines, debrief: { ...debrief, measures }, help: noHelp, lookedUp: [], ms: 1, completed: true, count });
    expect(events.find((event) => event.type === 'production.scored')).toMatchObject({ skill: 'speaking', measures });
    expect(events.filter((event) => event.type === 'ability.evidence').map((event) => (event.type === 'ability.evidence' ? event.skill : ''))).toEqual(['speaking', 'listening']);
  });

  it('records looked-up words once each, and an unfinished task without a verdict', () => {
    const events = taskEvents({
      plan,
      state,
      content,
      lines: talk.lines.slice(0, 2),
      help: noHelp,
      lookedUp: [
        { itemId: 'lex:fr:désirer|verb', surface: 'désirez' },
        { itemId: 'lex:fr:désirer|verb', surface: 'désirez' },
      ],
      ms: 5000,
      completed: false,
      count,
    });
    expect(types(events)).toEqual(['activity.completed', 'item.introduced']);
    expect(events[0]).toMatchObject({ completed: false, taskId: CAFE.id });
    expect(events[0] && 'goalMet' in events[0] ? events[0].goalMet : undefined).toBeUndefined();
    expect(events[1]).toMatchObject({ itemId: 'lex:fr:désirer|verb', source: 'lookup' });
  });
});
