import { describe, expect, it, vi } from 'vitest';
import type { ActivityPlan, NewEvent } from '@/contracts';
import { ModelError } from '@/contracts/model';
import { record } from '@/engine';
import { MODEL_COOLDOWN_MS, StreamController } from './controller';
import { contentFor, fakeStream, makePlan, makeState, settle } from './testing';
import type { FakeStream } from './testing';

const CAPS = { hasModel: false, canListen: true, canSpeak: false };

async function started(fake: FakeStream, caps = CAPS): Promise<StreamController> {
  const controller = new StreamController(fake.env, 'fr');
  controller.setCapabilities(caps);
  controller.attach();
  await settle();
  return controller;
}

const done = (plan: ActivityPlan, ms = 60_000): NewEvent[] => record.activityFinished({ plan, ms, completed: true });

describe('the stream controller', () => {
  it('opens the first activity at once, with truthful capabilities', async () => {
    const fake = fakeStream();
    const controller = await started(fake, { hasModel: false, canListen: true, canSpeak: false });
    const snapshot = controller.getSnapshot();
    expect(snapshot.status).toBe('active');
    expect(snapshot.current?.plan.kind).toBe('review');
    expect(snapshot.firstTime).toBe(true);
    expect(fake.planCalls[0]).toMatchObject({ hasModel: false, canListen: true, canSpeak: false });
    expect(fake.planCalls[0]?.previous).toBeUndefined();
    expect(fake.planCalls[0]?.minutesLeft).toBeUndefined();
  });

  it('records the outcome, folds the activity into the thread and waits at a natural stopping point', async () => {
    const fake = fakeStream();
    const controller = await started(fake);
    const first = controller.getSnapshot().current!;
    controller.describe('12 words, 10 recalled first time');
    controller.finish({ events: done(first.plan, 180_000), completed: true });
    await settle();

    const snapshot = controller.getSnapshot();
    expect(fake.events.log.map((event) => event.type)).toEqual(['activity.completed']);
    expect(snapshot.status).toBe('between');
    expect(snapshot.trace).toEqual([expect.objectContaining({ id: first.plan.id, label: 'Review', summary: '12 words, 10 recalled first time', minutes: 3, completed: true })]);
    expect(snapshot.upcoming?.ready).toBe(true);
    // The next plan was made from the new state, and knows what came before it.
    const last = fake.planCalls.at(-1)!;
    expect(last.previous?.id).toBe(first.plan.id);
    expect(last.state.eventCount).toBe(1);

    controller.keepGoing();
    expect(controller.getSnapshot().status).toBe('active');
    expect(controller.getSnapshot().current?.plan.id).toBe(snapshot.upcoming?.plan.id);
  });

  it('passes what an activity leaves behind to the next one', async () => {
    const fake = fakeStream();
    const controller = await started(fake);
    const first = controller.getSnapshot().current!;
    const sentences = [{ text: 'Bonjour.', en: 'Hello.', tokens: [] }];
    controller.finish({ events: done(first.plan), completed: true, carry: { sentences } });
    await settle();
    controller.keepGoing();
    expect(controller.getSnapshot().current?.carry).toEqual({ sentences });
  });

  it('hands the tutor the content an activity builds on', async () => {
    const fake = fakeStream();
    let storyId = '';
    fake.setPlanner((input, call) => {
      if (call === 1) return makePlan('speedread');
      if (call === 2) return makePlan('review');
      return makePlan('shadow', { seed: { previousActivityId: storyId } });
    });
    const controller = await started(fake);
    const first = controller.getSnapshot().current!;
    storyId = first.plan.id;
    expect(fake.realiseCalls[0]?.previous).toBeUndefined();
    controller.finish({ events: done(first.plan), completed: true });
    await settle();
    // The activity just before is passed along …
    expect(fake.realiseCalls[1]?.previous).toBe(first.content);
    controller.keepGoing();
    controller.finish({ events: done(controller.getSnapshot().current!.plan), completed: true });
    await settle();
    // … and when the plan names the activity it builds on, that one is.
    expect(fake.realiseCalls[2]?.plan.kind).toBe('shadow');
    expect(fake.realiseCalls[2]?.previous).toBe(first.content);
  });

  it('calls onDone work only once per activity', async () => {
    const fake = fakeStream();
    const controller = await started(fake);
    const first = controller.getSnapshot().current!;
    controller.finish({ events: done(first.plan), completed: true });
    controller.finish({ events: done(first.plan), completed: true });
    await settle();
    expect(fake.events.log).toHaveLength(1);
    expect(controller.getSnapshot().trace).toHaveLength(1);
  });

  describe('hiding the model’s latency', () => {
    const withModel = { hasModel: true, canListen: true, canSpeak: false };

    it('realises the next model-made activity while the learner is in the current one', async () => {
      const fake = fakeStream();
      fake.setPlanner((input, call) => makePlan(call === 1 ? 'review' : 'story'));
      const controller = await started(fake, withModel);
      const first = controller.getSnapshot().current!;
      expect(first.plan.kind).toBe('review');
      // Speculation: a plan with the current activity as `previous`, already with the tutor.
      expect(fake.planCalls).toHaveLength(2);
      expect(fake.planCalls[1]?.previous?.id).toBe(first.plan.id);
      expect(fake.realiseCalls.map((call) => call.plan.kind)).toEqual(['review', 'story']);

      controller.finish({ events: done(first.plan), completed: true });
      await settle();
      // The fresh plan is a story too: the one already written is used, not written again.
      expect(fake.realiseCalls.map((call) => call.plan.kind)).toEqual(['review', 'story']);
      const snapshot = controller.getSnapshot();
      expect(snapshot.upcoming).toMatchObject({ ready: true });
      expect(snapshot.upcoming?.plan.id).toBe(fake.realiseCalls[1]?.plan.id);
    });

    it('drops the speculative activity when the fresh plan is a different kind', async () => {
      const fake = fakeStream();
      fake.setPlanner((input, call) => makePlan(call === 1 ? 'review' : call === 2 ? 'story' : 'culture'));
      const controller = await started(fake, withModel);
      const first = controller.getSnapshot().current!;
      controller.finish({ events: done(first.plan), completed: true });
      await settle();
      expect(fake.realiseCalls.map((call) => call.plan.kind)).toEqual(['review', 'story', 'culture']);
      expect(controller.getSnapshot().upcoming?.plan.kind).toBe('culture');
    });

    it('never builds pack-only activities from stale state', async () => {
      const fake = fakeStream();
      fake.setPlanner(() => makePlan('review'));
      const controller = await started(fake, withModel);
      const first = controller.getSnapshot().current!;
      expect(fake.realiseCalls).toHaveLength(1); // speculation planned a review: nothing to pre-build
      controller.finish({ events: done(first.plan), completed: true });
      await settle();
      expect(fake.realiseCalls).toHaveLength(2);
      expect(fake.planCalls.at(-1)?.state.eventCount).toBe(1);
    });

    it('does not speculate during a live conversation', async () => {
      const fake = fakeStream();
      fake.setPlanner(() => makePlan('task'));
      await started(fake, withModel);
      expect(fake.planCalls).toHaveLength(1);
      expect(fake.realiseCalls).toHaveLength(1);
    });

    it('does not hold the learner up on opening: packs first, the model’s activity after', async () => {
      const fake = fakeStream();
      fake.autoRealise = false;
      fake.setPlanner((input) => makePlan(input.hasModel ? 'story' : 'review', { reviewItemIds: input.hasModel ? [] : ['lex:fr:chat|noun'] }));
      const controller = new StreamController(fake.env, 'fr');
      controller.setCapabilities(withModel);
      controller.attach();
      await settle();
      // The story is with the model; a review was planned without it …
      expect(fake.realiseCalls.map((call) => call.plan.kind)).toEqual(['story', 'review']);
      expect(fake.planCalls[1]).toMatchObject({ hasModel: false });
      const review = fake.realiseCalls[1]!;
      review.settle.resolve(contentFor(review.plan));
      await settle();
      // … and opens at once.
      expect(controller.getSnapshot()).toMatchObject({ status: 'active', current: { plan: { kind: 'review' } } });

      const story = fake.realiseCalls[0]!;
      story.settle.resolve(contentFor(story.plan));
      controller.finish({ events: done(review.plan), completed: true });
      await settle();
      // The story that was being written all along is what comes next — it was not asked for twice.
      expect(fake.realiseCalls.map((call) => call.plan.kind)).toEqual(['story', 'review']);
      expect(controller.getSnapshot().upcoming).toMatchObject({ ready: true, plan: { id: story.plan.id } });
    });

    it('keeps waiting for the model when the packs have nothing to offer meanwhile', async () => {
      const fake = fakeStream();
      fake.autoRealise = false;
      fake.setPlanner((input) => makePlan(input.hasModel ? 'story' : 'review')); // an empty review: nothing is due
      const controller = new StreamController(fake.env, 'fr');
      controller.setCapabilities(withModel);
      controller.attach();
      await settle();
      expect(fake.realiseCalls.map((call) => call.plan.kind)).toEqual(['story']);
      expect(controller.getSnapshot().status).toBe('starting');
      const story = fake.realiseCalls[0]!;
      story.settle.resolve(contentFor(story.plan));
      await settle();
      expect(controller.getSnapshot()).toMatchObject({ status: 'active', current: { plan: { kind: 'story' } } });
    });

    it('lets the learner practise something else while the model writes', async () => {
      const fake = fakeStream();
      fake.setPlanner((input, call) => (call === 1 ? makePlan('review', { reviewItemIds: ['lex:fr:a|det'] }) : makePlan(input.hasModel ? 'culture' : 'script')));
      const controller = await started(fake, { hasModel: false, canListen: true, canSpeak: false });
      const first = controller.getSnapshot().current!;
      controller.setCapabilities(withModel);
      fake.autoRealise = false;
      controller.finish({ events: done(first.plan), completed: true });
      await settle();
      controller.keepGoing();
      expect(controller.getSnapshot()).toMatchObject({ status: 'preparing', upcoming: { plan: { kind: 'culture' }, ready: false } });

      controller.meanwhile();
      await settle();
      const script = fake.realiseCalls.at(-1)!;
      expect(script.plan.kind).toBe('script');
      script.settle.resolve(contentFor(script.plan));
      await settle();
      expect(controller.getSnapshot()).toMatchObject({ status: 'active', current: { plan: { kind: 'script' } } });
      // The culture text is still being written, and is used when it is its turn.
      const culture = fake.realiseCalls.find((call) => call.plan.kind === 'culture')!;
      culture.settle.resolve(contentFor(culture.plan));
      const before = fake.realiseCalls.length;
      fake.autoRealise = true;
      controller.finish({ events: done(script.plan), completed: true });
      await settle();
      expect(fake.realiseCalls).toHaveLength(before);
      expect(controller.getSnapshot().upcoming).toMatchObject({ ready: true, plan: { id: culture.plan.id } });
    });

    it('shows a calm preparing state if the learner gets there before the content does', async () => {
      const fake = fakeStream();
      fake.setPlanner((input, call) => makePlan(call === 1 ? 'review' : 'story'));
      const controller = await started(fake, withModel);
      fake.autoRealise = false;
      const first = controller.getSnapshot().current!;
      // The speculative story was realised before autoRealise was switched off; force a different kind.
      fake.setPlanner(() => makePlan('culture', { reason: 'Something from Lyon' }));
      controller.finish({ events: done(first.plan), completed: true });
      await settle();
      expect(controller.getSnapshot().upcoming).toMatchObject({ ready: false });
      controller.keepGoing();
      const waiting = controller.getSnapshot();
      expect(waiting.status).toBe('preparing');
      expect(waiting.upcoming?.plan.reason).toBe('Something from Lyon'); // something to read while waiting
      const pending = fake.realiseCalls.at(-1)!;
      pending.settle.resolve(contentFor(pending.plan));
      await settle();
      expect(controller.getSnapshot().status).toBe('active');
      expect(controller.getSnapshot().current?.plan.kind).toBe('culture');
    });
  });

  describe('when realising fails', () => {
    it('falls back to an activity that needs no model and says what happened in one line', async () => {
      const fake = fakeStream();
      fake.failKinds.set('story', new ModelError('network', 'fetch failed', 'Your model server did not answer. Check that it is running.'));
      fake.setPlanner((input) => makePlan(input.hasModel ? 'story' : 'review'));
      const controller = await started(fake, { hasModel: true, canListen: true, canSpeak: true });
      const snapshot = controller.getSnapshot();
      expect(snapshot.status).toBe('active');
      expect(snapshot.current?.plan.kind).toBe('review');
      expect(snapshot.notice).toBe('The story could not be prepared just now. Your model server did not answer. Check that it is running. Here is something that needs no model instead.');
      // The fallback plan was asked for without a model, with the failed plan as `previous`.
      expect(fake.planCalls[1]).toMatchObject({ hasModel: false });
      expect(fake.planCalls[1]?.previous?.kind).toBe('story');
      // Nothing was recorded for the activity that never ran.
      expect(fake.events.log).toHaveLength(0);
    });

    it('plans without the model for a while after a model failure, then tries it again', async () => {
      const fake = fakeStream();
      fake.failKinds.set('story', new ModelError('unavailable', 'overloaded'));
      fake.setPlanner((input) => makePlan(input.hasModel ? 'story' : 'review'));
      const controller = await started(fake, { hasModel: true, canListen: true, canSpeak: true });
      const first = controller.getSnapshot().current!;
      controller.finish({ events: done(first.plan), completed: true });
      await settle();
      expect(fake.planCalls.at(-1)).toMatchObject({ hasModel: false });
      expect(controller.getSnapshot().notice).toBeNull(); // the line goes away with the activity it was about

      fake.failKinds.clear();
      fake.clock.now += MODEL_COOLDOWN_MS + 1;
      controller.keepGoing();
      const second = controller.getSnapshot().current!;
      controller.finish({ events: done(second.plan), completed: true });
      await settle();
      expect(fake.planCalls.at(-1)).toMatchObject({ hasModel: true });
      expect(controller.getSnapshot().upcoming?.plan.kind).toBe('story');
    });

    const notEnough = () => Object.assign(new Error('not enough known sentences'), { name: 'TutorError', code: 'not-enough-material', avoid: true, hint: 'Read or review a little more first.' });

    it('quietly moves on to another kind when the packs have no material for a pack-only activity', async () => {
      const fake = fakeStream();
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
      fake.failKinds.set('speedread', notEnough());
      // The engine wants fluency work unless it is told not to plan it.
      fake.setPlanner((input) => makePlan(input.avoid?.includes('speedread') ? 'script' : 'speedread'));
      const controller = await started(fake);
      const snapshot = controller.getSnapshot();
      expect(snapshot).toMatchObject({ status: 'active', current: { plan: { kind: 'script' } } });
      // The engine was asked again with the kind that failed in its avoid list — and with the learner's real state.
      expect(fake.planCalls[0]?.avoid).toBeUndefined();
      expect(fake.planCalls[1]?.avoid).toEqual(['speedread']);
      expect(fake.planCalls[1]?.state).toBe(fake.planCalls[0]?.state);
      // Nothing the learner can act on happened: no line about it, and certainly no nudge to connect a model.
      expect(snapshot.notice).toBeNull();
      expect(fake.events.log).toHaveLength(0);

      // It stays off the menu for a while: the next plan is asked for with it still avoided.
      const attempts = fake.realiseCalls.filter((call) => call.plan.kind === 'speedread').length;
      controller.finish({ events: done(snapshot.current!.plan), completed: true });
      await settle();
      expect(fake.planCalls.at(-1)?.avoid).toEqual(['speedread']);
      expect(fake.realiseCalls.filter((call) => call.plan.kind === 'speedread')).toHaveLength(attempts);
      expect(controller.getSnapshot().upcoming?.plan.kind).toBe('script');

      // … and is offered again later.
      fake.clock.now += 11 * 60_000;
      controller.keepGoing();
      controller.finish({ events: done(controller.getSnapshot().current!.plan), completed: true });
      await settle();
      // Asked without the list, the engine offers it, and it is tried once more (it fails again here).
      expect(fake.planCalls.at(-2)?.avoid).toBeUndefined();
      expect(fake.realiseCalls.filter((call) => call.plan.kind === 'speedread')).toHaveLength(attempts + 1);
      quiet.mockRestore();
    });

    it('keeps the model when the trouble was the material, not the model', async () => {
      const fake = fakeStream();
      fake.failKinds.set('shadow', notEnough());
      fake.setPlanner((input) => makePlan(input.avoid?.includes('shadow') ? (input.hasModel ? 'story' : 'review') : 'shadow'));
      const controller = await started(fake, { hasModel: true, canListen: true, canSpeak: true });
      expect(fake.planCalls[1]).toMatchObject({ hasModel: true, avoid: ['shadow'] });
      expect(controller.getSnapshot()).toMatchObject({ status: 'active', current: { plan: { kind: 'story' } }, notice: null });
    });

    it('avoids each kind that fails in turn, and stops when the engine has nothing else', async () => {
      const fake = fakeStream();
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
      fake.failKinds.set('speedread', notEnough());
      fake.failKinds.set('shadow', notEnough());
      // An engine with only two things to offer: when both are avoided it ignores the list.
      fake.setPlanner((input) => makePlan(input.avoid?.includes('speedread') && !input.avoid.includes('shadow') ? 'shadow' : 'speedread'));
      const controller = await started(fake);
      expect(fake.planCalls.map((call) => call.avoid)).toEqual([undefined, ['speedread'], ['speedread', 'shadow']]);
      expect(fake.realiseCalls.map((call) => call.plan.kind)).toEqual(['speedread', 'shadow']);
      expect(controller.getSnapshot()).toMatchObject({ status: 'blocked', blocked: { hint: 'Read or review a little more first.' } });
      quiet.mockRestore();
    });

    it('says so, and offers to try again, when nothing at all can be prepared', async () => {
      const fake = fakeStream();
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
      fake.failKinds.set('review', Object.assign(new Error('no packs'), { hint: 'Check your connection and try again.' }));
      fake.setPlanner(() => makePlan('review'));
      const controller = await started(fake);
      expect(controller.getSnapshot()).toMatchObject({ status: 'blocked', blocked: { message: 'Nothing could be prepared just now.', hint: 'Check your connection and try again.' } });

      fake.failKinds.clear();
      controller.retry();
      await settle();
      expect(controller.getSnapshot().status).toBe('active');
      quiet.mockRestore();
    });

    it('offers a kind with no renderer politely, without spending a model call on it', async () => {
      const fake = fakeStream();
      // The app has no screen for a set exam; a plan for one (from an older engine) is stepped past.
      expect(fake.renderers.has('checkpoint')).toBe(false);
      fake.setPlanner((input, call) => makePlan(call === 1 ? 'checkpoint' : 'review'));
      const controller = await started(fake);
      expect(controller.getSnapshot().current).toMatchObject({ content: null });
      expect(fake.realiseCalls).toHaveLength(0);
      // Skipping it records that it was left, so the engine moves on.
      await controller.leave('skip');
      await settle();
      expect(fake.events.log[0]).toMatchObject({ type: 'activity.completed', kind: 'checkpoint', completed: false });
      expect(controller.getSnapshot().upcoming?.plan.kind).toBe('review');
    });
  });

  describe('leaving and coming back', () => {
    it('keeps a draft of the activity after every step and clears it when the activity ends', async () => {
      const fake = fakeStream();
      const controller = await started(fake);
      const current = controller.getSnapshot().current!;
      const partial = record.activityFinished({ plan: current.plan, ms: 20_000, completed: false });
      controller.describe('3 words, 2 recalled first time');
      controller.checkpoint(partial);
      expect(fake.storage.peek('fr')?.draft).toMatchObject({ plan: { id: current.plan.id }, events: partial, summary: '3 words, 2 recalled first time · set aside' });

      controller.finish({ events: done(current.plan), completed: true });
      await settle();
      expect(fake.storage.peek('fr')?.draft).toBeNull();
    });

    it('after a reload, records what was done (completed: false) and starts clean', async () => {
      const first = fakeStream();
      const before = await started(first);
      const current = before.getSnapshot().current!;
      before.checkpoint(record.activityFinished({ plan: current.plan, ms: 42_000, completed: false }));

      // A new page: same device storage and event log, a fresh controller.
      const second = fakeStream();
      second.storage.save('fr', first.storage.peek('fr')!);
      const after = await started(second);
      expect(second.events.log).toEqual([expect.objectContaining({ type: 'activity.completed', activityId: current.plan.id, completed: false, ms: 42_000 })]);
      expect(second.storage.peek('fr')?.draft).toBeNull();
      const snapshot = after.getSnapshot();
      expect(snapshot.trace).toEqual([expect.objectContaining({ id: current.plan.id, completed: false })]);
      expect(snapshot.status).toBe('active');
      expect(snapshot.current?.plan.id).not.toBe(current.plan.id);
      expect(second.planCalls[0]?.state.eventCount).toBe(1);
    });

    it('records the last checkpoint when the stream goes off screen mid-activity', async () => {
      const fake = fakeStream();
      const controller = await started(fake);
      const current = controller.getSnapshot().current!;
      controller.checkpoint(record.activityFinished({ plan: current.plan, ms: 30_000, completed: false }));
      controller.detach();
      await settle();
      expect(fake.events.log).toEqual([expect.objectContaining({ type: 'activity.completed', completed: false })]);
      expect(controller.getSnapshot().status).toBe('between');
      controller.attach();
      expect(controller.getSnapshot().status).toBe('between'); // the learner chooses when to go on
    });

    it('keeps an untouched activity waiting when the stream goes off screen', async () => {
      const fake = fakeStream();
      const controller = await started(fake);
      const current = controller.getSnapshot().current!;
      controller.detach();
      await settle();
      expect(fake.events.log).toHaveLength(0);
      controller.attach();
      await settle();
      expect(controller.getSnapshot().status).toBe('active');
      expect(controller.getSnapshot().current?.plan.id).toBe(current.plan.id);
      expect(fake.realiseCalls).toHaveLength(1); // not built again
    });

    it('survives being mounted, unmounted and mounted again before it has started (StrictMode)', async () => {
      const fake = fakeStream();
      const controller = new StreamController(fake.env, 'fr');
      controller.setCapabilities(CAPS);
      controller.attach();
      controller.detach();
      controller.attach();
      await settle();
      expect(controller.getSnapshot().status).toBe('active');
      expect(fake.planCalls).toHaveLength(1);
    });

    it('counts the time of a renderer that reports nothing', async () => {
      const fake = fakeStream();
      const controller = await started(fake);
      const current = controller.getSnapshot().current!;
      controller.tick(30_000);
      expect(fake.storage.peek('fr')?.draft?.events).toEqual([expect.objectContaining({ type: 'activity.completed', ms: 30_000, completed: false })]);
      await controller.leave('skip');
      await settle();
      expect(fake.events.log).toEqual([expect.objectContaining({ activityId: current.plan.id, ms: 30_000, completed: false })]);
      expect(controller.getSnapshot().trace[0]).toMatchObject({ completed: false, summary: 'Set aside for now' });
    });

    it('keeps the events as a draft when they cannot be saved, and says so', async () => {
      const fake = fakeStream();
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
      const controller = await started(fake);
      const current = controller.getSnapshot().current!;
      const events = done(current.plan);
      fake.env.record = async () => {
        throw new Error('quota');
      };
      controller.finish({ events, completed: true });
      await settle();
      expect(fake.storage.peek('fr')?.draft?.events).toEqual(events);
      expect(controller.getSnapshot().notice).toMatch(/could not be saved/);
      quiet.mockRestore();
    });
  });

  describe('stopping', () => {
    it('stops for today and picks the thread up again without re-planning', async () => {
      const fake = fakeStream();
      const controller = await started(fake);
      controller.finish({ events: done(controller.getSnapshot().current!.plan), completed: true });
      await settle();
      const plans = fake.planCalls.length;
      controller.stop();
      expect(controller.getSnapshot().status).toBe('stopped');
      controller.keepGoing();
      expect(controller.getSnapshot().status).toBe('active');
      expect(fake.planCalls).toHaveLength(plans);
    });

    it('honours the time the learner sets for this sitting', async () => {
      const fake = fakeStream();
      fake.setPlanner((input) => makePlan('review', { estMinutes: input.minutesLeft !== undefined ? Math.min(3, input.minutesLeft) : 8 }));
      const controller = await started(fake);
      controller.finish({ events: done(controller.getSnapshot().current!.plan), completed: true });
      await settle();
      expect(controller.getSnapshot().upcoming?.plan.estMinutes).toBe(8);

      controller.setSitting(5);
      await settle();
      expect(fake.planCalls.at(-1)?.minutesLeft).toBe(5);
      expect(controller.getSnapshot()).toMatchObject({ sittingMinutes: 5, minutesLeft: 5, timeUp: false });
      expect(controller.getSnapshot().upcoming?.plan.estMinutes).toBe(3);

      controller.keepGoing();
      fake.clock.now += 5 * 60_000;
      controller.finish({ events: done(controller.getSnapshot().current!.plan), completed: true });
      await settle();
      expect(controller.getSnapshot()).toMatchObject({ status: 'between', timeUp: true, minutesLeft: 0 });

      controller.setSitting(null);
      expect(controller.getSnapshot()).toMatchObject({ sittingMinutes: null, minutesLeft: null, timeUp: false });
    });

    it('plans again when what the learner can do changes between activities', async () => {
      const fake = fakeStream();
      fake.setPlanner((input) => makePlan(input.hasModel ? 'story' : 'review'));
      const controller = await started(fake);
      controller.finish({ events: done(controller.getSnapshot().current!.plan), completed: true });
      await settle();
      expect(controller.getSnapshot().upcoming?.plan.kind).toBe('review');
      controller.setCapabilities({ hasModel: true, canListen: true, canSpeak: true });
      await settle();
      expect(controller.getSnapshot().upcoming?.plan.kind).toBe('story');
    });
  });

  it('rebuilds today’s thread from the event log', async () => {
    const fake = fakeStream();
    const plan = makePlan('review');
    const state = makeState();
    await fake.events.append([
      ...record.review({ state, itemId: 'lex:fr:chat|noun', prompt: 'cloze', skill: 'writing', rating: 3, ms: 4000, assisted: false, activityId: plan.id, now: fake.clock.now - 5000 }),
      ...record.review({ state, itemId: 'lex:fr:chien|noun', prompt: 'cloze', skill: 'writing', rating: 1, ms: 4000, assisted: false, activityId: plan.id, now: fake.clock.now - 4000 }),
      ...record.activityFinished({ plan, ms: 120_000, completed: true, now: fake.clock.now - 3000 }),
      // Yesterday's work is not part of today's thread.
      ...record.activityFinished({ plan: makePlan('script'), ms: 60_000, completed: true, now: fake.clock.now - 26 * 3_600_000 }),
    ]);
    const controller = await started(fake);
    expect(controller.getSnapshot().trace).toEqual([expect.objectContaining({ label: 'Review', summary: '2 words, 1 recalled first time', minutes: 2 })]);
    expect(controller.getSnapshot().firstTime).toBe(false);
  });
});

describe('what an activity builds on', () => {
  it('hands the tutor the engine’s own plan: first-time words stay in newItemIds', async () => {
    const fake = fakeStream();
    fake.setPlanner(() => makePlan('review', { reviewItemIds: ['lex:fr:a|det'], newItemIds: ['lex:fr:de|prep'] }));
    await started(fake);
    expect(fake.realiseCalls[0]?.plan).toMatchObject({ reviewItemIds: ['lex:fr:a|det'], newItemIds: ['lex:fr:de|prep'] });
  });

  it('still has the earlier activity’s content after a reload', async () => {
    const first = fakeStream();
    first.setPlanner(() => makePlan('speedread'));
    const before = await started(first);
    const story = before.getSnapshot().current!;
    before.finish({ events: done(story.plan), completed: true });
    await settle();

    // A new page: the same device storage, a fresh controller and a tutor with no memory.
    const second = fakeStream();
    second.env.storage = first.storage;
    second.setPlanner(() => makePlan('shadow', { seed: { previousActivityId: story.plan.id } }));
    await started(second);
    expect(second.realiseCalls[0]?.plan.kind).toBe('shadow');
    expect(second.realiseCalls[0]?.previous).toEqual(story.content);
  });
});
