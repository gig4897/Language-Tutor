/**
 * Wiring check: the tutor brain against the REAL engine and language tools (no model, no network).
 *
 *   pnpm exec tsx src/tutor/live/wiring.ts
 *
 * Not a unit test — it imports other teams' modules and is meant to be run by hand after they
 * change, to see that plans realise end to end. Content is the small in-memory Spanish fixture.
 */
import type { ActivityContent, ActivityKind, LearnEvent, NewEvent } from '@/contracts';
import { createEngine } from '@/engine';
import { createLanguageTools } from '@/lang';
import { createTutor } from '../index';
import { FakeModel, fakeContent, makePlan } from '../testing/fakes';
import { ES_LEXICON, ES_PACKS } from '../testing/fixtures';

const say = (line = '') =>
  (
    globalThis as unknown as { process: { stdout: { write(t: string): void } } }
  ).process.stdout.write(`${line}\n`);

function stamp(events: NewEvent[], start: number): LearnEvent[] {
  return events.map(
    (e, i) =>
      ({
        ...e,
        id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
        ts: e.ts ?? start + i,
        device: 'wiring',
        v: 1,
      }) as LearnEvent,
  );
}

function brief(content: ActivityContent): string {
  switch (content.kind) {
    case 'story':
    case 'culture':
    case 'speedread':
      return `${content.sentences.length} sentences, coverage ${content.coverage}, ${content.questions.length} questions · ${content.sentences.map((s) => s.tokens.map((t) => (!t.isWord ? t.surface : t.isNew ? `[+${t.surface}]` : t.known ? t.surface : `[?${t.surface}]`)).join('')).join(' ')}`;
    case 'review':
      return content.prompts
        .map(
          (p) =>
            `${p.prompt}:${p.gapTokenIndex !== undefined ? p.sentence.tokens[p.gapTokenIndex]?.surface : p.sentence.text}`,
        )
        .join(' | ');
    case 'script':
      return `${content.units.length} units, ${content.prompts.length} prompts`;
    case 'perception':
      return `${content.trials.length} trials`;
    case 'checkpoint':
      return `${content.vocab.length} vocab (${content.vocab.filter((v) => !v.real).length} pseudo), ${content.imitation.length} imitation`;
    case 'retell':
    case 'shadow':
      return `${content.sentences.length} sentences, rounds ${content.rounds.join('/')}`;
    case 'feedback':
      return `${content.items.length} items`;
    case 'task':
      return content.opening.text;
  }
}

async function main(): Promise<void> {
  const now = Date.UTC(2026, 11, 27);
  const content = fakeContent(ES_PACKS);
  const engine = createEngine({ timeZone: 'UTC' });
  const tools = createLanguageTools(content, { dictFallback: true });
  const events = stamp(engine.placementEvents({ lang: 'es', selfReport: 'A2' }), now - 1000);
  const state = engine.reduce('es', events, ES_LEXICON, now);
  const profile = engine.profile(events);
  const context = engine.learnerContext(state, profile, ES_LEXICON);
  say(
    `learner  ${context.cefrLabel} (level ${context.level.toFixed(2)}), knownTopRank ${context.knownTopRank}; engine knows ${ES_LEXICON.filter((e) => engine.isKnown(state, e.id, e.b, now)).length}/${ES_LEXICON.length} fixture words`,
  );

  const raw = await tools.tokenize('es', '¿Cuánto cuesta el café? Quiero dos.');
  say(
    `tokens   ${raw.map((t) => (t.isWord ? `${t.surface}→${t.itemIds[0] ?? '∅'}` : JSON.stringify(t.surface))).join(' ')}`,
  );

  const tutor = createTutor({ model: null, content, tools, engine }, { now: () => now });
  const kinds: ActivityKind[] = [
    'review',
    'perception',
    'checkpoint',
    'shadow',
    'speedread',
    'story',
    'culture',
    'retell',
  ];
  for (const kind of kinds) {
    const plan = makePlan('es', kind, {
      level: context.level,
      reviewItemIds: [
        'lex:es:querer|verb',
        'lex:es:café|noun',
        'gram:es:ser-vs-estar',
        'chunk:es:buenos-dias',
      ],
      seed:
        kind === 'culture'
          ? { cultureId: 'cult:es:sobremesa' }
          : kind === 'perception'
            ? { soundId: 'sound:es:r-vs-rr' }
            : {},
    });
    try {
      say(`${kind.padEnd(11)}${brief(await tutor.realise(plan, state, context))}`);
    } catch (error) {
      say(`${kind.padEnd(11)}FAILED ${(error as Error).name}: ${(error as Error).message}`);
    }
  }

  // The engine's own plan, realised with a scripted model, to check the two halves meet.
  const model = new FakeModel().object('text', {
    title: 'El café',
    title_en: 'The coffee',
    lines: [
      { text: 'Ana quiere un café con leche.', en: 'Ana wants a coffee with milk.' },
      { text: 'El café está en la mesa.', en: 'The coffee is on the table.' },
    ],
  });
  const plan = await engine.nextActivity({
    state,
    profile,
    content,
    now,
    hasModel: false,
    canListen: true,
    canSpeak: true,
  });
  say(
    `engine plan → ${plan.kind} (${plan.reason}); romanization ${plan.constraints.romanization}; coverage ${plan.constraints.coverage.join('–')}`,
  );
  const withModel = createTutor({ model, content, tools, engine }, { now: () => now });
  say(`realised   ${brief(await withModel.realise(plan, state, context))}`);
  say(
    `story      ${brief(await withModel.realise(makePlan('es', 'story', { level: context.level }), state, context))}`,
  );
}

main().catch((error) => {
  say(`wiring check failed: ${(error as Error).stack ?? error}`);
  (globalThis as unknown as { process: { exit(code: number): never } }).process.exit(1);
});
