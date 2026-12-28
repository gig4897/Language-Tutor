/**
 * DEVELOPMENT ONLY — mounts the task, feedback and checkpoint renderers with realistic content,
 * inside the same stream card the app shows them in.
 *
 *   /src/app/features/task/lab.html?scene=task&lang=fr          scripted conversation
 *   …&scene=feedback        the two moves, built by the real tutor from the real grammar pack
 *   …&scene=checkpoint      real words, invented words and sentences from the real pack
 *   …&tutor=real&model=gemma3:4b&baseUrl=http://localhost:11434/v1   a real model end to end
 *   …&speech=fake|real|none   …&mic=0   …&fail=2   …&connected=0   …&level=A1
 *
 * The scenario, grammar, lexicon and checkpoint material are the real packs, read through the
 * real services; only the live conversation is scripted (unless `tutor=real`). Nothing here is
 * part of the shipped app.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { KIND_STRAND } from '@/contracts/activity';
import { isLangCode, LANGUAGES } from '@/contracts/languages';
import { SpeechError } from '@/contracts/speech';
import type {
  ActivityContent,
  ActivityKind,
  ActivityPlan,
  LangCode,
  LearnEvent,
  LearnerContext,
  LearnerState,
  ListeningSession,
  NewEvent,
  SpeechHub,
  TaskContent,
  Transcript,
  TutorModel,
} from '@/contracts';
import { record } from '@/engine';
import { createTutorModel } from '@/llm';
import { createTutor } from '@/tutor';
import { Banner, Spinner, Stream, StreamCard } from '@/ui';
import { ServicesProvider, useServices } from '../../services';
import type { Services } from '../../services';
import CheckpointActivity from '../checkpoint/checkpoint';
import { ActivitySessionContext } from '../stream/session';
import type { ActivitySession } from '../stream/session';
import type { ActivityCarry, ActivityOutcome, ActivityRenderer } from '../stream/types';
import FeedbackActivity from './feedback';
import { LAB_SCRIPTS, scriptedTutor } from './lab-fixtures';
import TaskActivity from './task';

type Scene = 'task' | 'feedback' | 'checkpoint';

interface LabOptions {
  scene: Scene;
  lang: LangCode;
  level: string;
  tutor: 'scripted' | 'real';
  speech: 'fake' | 'real' | 'none';
  /** Whether a model shows as connected (decides the checkpoint's third part). */
  connected: boolean;
  mic: boolean;
  failOnTurn?: number;
  model: string;
  baseUrl: string;
  taskId?: string;
  /** What the fake microphone "hears", in order. */
  heard: string[];
}

interface Setup {
  services: Services;
  plan: ActivityPlan;
  content: ActivityContent;
  state: LearnerState;
  context: LearnerContext;
  carry?: ActivityCarry;
}

// The same short names the stream gives these kinds (features/stream/trace.ts).
const KIND_LABEL: Record<Scene, string> = { task: 'Conversation', feedback: 'Feedback', checkpoint: 'Check-in' };
const REASON: Record<Scene, string> = { task: 'Time to say something yourself', feedback: 'From the conversation you just had', checkpoint: 'About five hours since the last check' };

function readOptions(search: string): LabOptions {
  const params = new URLSearchParams(search);
  const lang = params.get('lang');
  const scene = params.get('scene');
  const fail = Number(params.get('fail'));
  return {
    scene: scene === 'feedback' || scene === 'checkpoint' ? scene : 'task',
    lang: isLangCode(lang) ? lang : 'fr',
    level: params.get('level') ?? 'A1',
    tutor: params.get('tutor') === 'real' ? 'real' : 'scripted',
    speech: params.get('speech') === 'real' ? 'real' : params.get('speech') === 'none' ? 'none' : 'fake',
    connected: params.get('connected') !== '0',
    mic: params.get('mic') !== '0',
    ...(Number.isInteger(fail) && fail > 0 ? { failOnTurn: fail } : {}),
    model: params.get('model') ?? 'gemma3:4b',
    baseUrl: params.get('baseUrl') ?? 'http://localhost:11434/v1',
    ...(params.get('task') ? { taskId: params.get('task') as string } : {}),
    heard: params.getAll('heard'),
  };
}

const stamp = (events: NewEvent[], start: number, tag: string): LearnEvent[] =>
  events.map((event, i) => ({ ...event, id: `lab-${tag}-${i}`, ts: event.ts ?? start + i, device: 'lab', v: 1 }) as LearnEvent);

/** A microphone that needs no microphone: "hears" the queued lines (or a stock phrase). */
function fakeSpeech(real: SpeechHub, options: LabOptions): SpeechHub {
  const queue = [...options.heard];
  // With nothing queued, the fake microphone "repeats" what was last played — whole on even
  // turns, one word short on odd ones — so listen-and-repeat can be photographed realistically.
  let lastPlayed = '';
  let turn = 0;
  const echo = (): string | undefined => {
    if (!lastPlayed) return undefined;
    const words = lastPlayed.replace(/[.!?。？！؟]+\s*$/u, '').split(/\s+/);
    return (turn++ % 2 === 1 && words.length > 2 ? words.slice(0, -1) : words).join(' ');
  };
  return {
    ...real,
    status: async () => ({ canSpeak: true, canListen: options.mic, ttsProvider: 'lab', sttProvider: options.mic ? 'lab' : null, voiceCount: 1 }),
    subscribe: () => () => {},
    stop: () => {},
    speak: (text, { signal, onBoundary }) =>
      new Promise<void>((resolve, reject) => {
        lastPlayed = text;
        onBoundary?.(0);
        const timer = setTimeout(resolve, Math.min(1400, 300 + text.length * 25));
        signal?.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(new SpeechError('aborted', 'Stopped'));
        });
      }),
    async listen({ lang, onLevel, maxMs }): Promise<ListeningSession> {
      if (!options.mic) throw new SpeechError('no-recognizer', 'No recogniser', "Speech input isn't available here. You can type your answer instead.");
      const started = Date.now();
      const levels = setInterval(() => onLevel?.(0.25 + Math.random() * 0.6), 100);
      let settle: (transcript: Transcript) => void = () => {};
      let fail: (error: Error) => void = () => {};
      const done = new Promise<Transcript>((resolve, reject) => {
        settle = resolve;
        fail = reject;
      });
      done.catch(() => {});
      const finish = () => {
        clearInterval(levels);
        clearTimeout(limit);
        const text = queue.shift() ?? (options.scene === 'checkpoint' ? echo() : undefined) ?? LAB_SCRIPTS[lang]?.opening.text ?? 'Bonjour';
        // A plausible speaking time (about two words a second), so the measures look like real ones.
        const transcript: Transcript = { text, confidence: 0.9, durationMs: Math.max(1800, Date.now() - started, text.split(/\s+/).length * 500), pauseRatio: 0.18 };
        settle(transcript);
        return transcript;
      };
      const limit = setTimeout(finish, maxMs ?? 60_000);
      return {
        stop: async () => finish(),
        cancel: () => {
          clearInterval(levels);
          clearTimeout(limit);
          fail(new SpeechError('aborted', 'Cancelled'));
        },
        done,
      };
    },
  };
}

function makePlan(lang: LangCode, kind: ActivityKind, level: number, seed: ActivityPlan['seed'] = {}): ActivityPlan {
  return {
    id: `lab-${kind}-${lang}`,
    kind,
    strand: KIND_STRAND[kind],
    lang,
    reason: kind === 'task' || kind === 'feedback' || kind === 'checkpoint' ? REASON[kind] : '',
    estMinutes: kind === 'task' ? 6 : 3,
    level,
    reviewItemIds: [],
    newItemIds: [],
    constraints: { coverage: [0.95, 0.98], maxNewItems: 0, lengthTokens: 60, romanization: LANGUAGES[lang].romanization === 'none' ? 'off' : 'shown', metaLanguage: 'en' },
    seed,
    needsModel: kind === 'task',
    skills: kind === 'task' ? ['speaking', 'writing'] : kind === 'feedback' ? ['writing'] : ['reading', 'listening', 'speaking'],
  };
}

async function build(real: Services, options: LabOptions): Promise<Setup> {
  const { engine, content, tools } = real;
  const { lang } = options;
  const lexicon = await content.lexicon(lang);
  await tools.preload?.(lang);
  const now = Date.now();
  const placed = stamp(engine.placementEvents({ lang, selfReport: options.level }), now - 86_400_000, 'placement');
  let state = engine.reduce(lang, placed, lexicon, now);
  const profile = engine.profile(placed);
  let context = engine.learnerContext(state, profile, lexicon, now);

  let model: TutorModel | null = null;
  if (options.tutor === 'real') {
    model = createTutorModel({
      connection: {
        id: 'lab',
        preset: 'ollama',
        protocol: 'openai-compatible',
        baseUrl: options.baseUrl,
        model: options.model,
        label: `${options.model} (lab)`,
        capabilities: { jsonSchema: true, jsonMode: true, vision: false, streaming: true, probedAt: now },
      },
      selfHosted: true,
    });
  }
  const realTutor = createTutor({ model, content, tools, engine });
  const speech = options.speech === 'real' ? real.speech : options.speech === 'none' ? fakeSpeech(real.speech, { ...options, mic: false }) : fakeSpeech(real.speech, options);
  const label = model?.label ?? 'a scripted stand-in';
  const models: Services['models'] = {
    ...real.models,
    list: async () => [],
    active: async () => (options.connected ? ({ connectionId: 'lab', label } as TutorModel) : null),
    subscribe: () => () => {},
  };

  const script = LAB_SCRIPTS[lang];
  const tasks = await content.tasks(lang);
  const scenario = tasks.find((task) => task.id === (options.taskId ?? script?.taskId)) ?? tasks.find((task) => task.cefr === 'A1') ?? tasks[0];
  if (!scenario) throw new Error(`No task scenarios in the ${lang} pack yet.`);
  const tutor = options.tutor === 'real' || !script ? realTutor : scriptedTutor(realTutor, script, scenario.successCriteria.length, { failOnTurn: options.failOnTurn });
  // The lab's learner exists only in memory: its log is what the checkpoint's "range afterwards" is replayed from.
  let labLog: LearnEvent[] = placed;
  const events: Services['events'] = { ...real.events, all: async () => labLog, count: async () => labLog.length };
  const services: Services = { ...real, tutor, speech, models, events };

  const taskPlan = makePlan(lang, 'task', context.level, { taskId: scenario.id, grammarIds: scenario.targetGrammar });
  let task: TaskContent;
  if (options.tutor === 'real') {
    task = (await realTutor.realise(taskPlan, state, context)) as TaskContent;
  } else {
    if (!script) throw new Error(`There is no scripted conversation for ${lang}. Use tutor=real, or one of: ${Object.keys(LAB_SCRIPTS).join(', ')}.`);
    const images = await content.images(lang).catch(() => []);
    const image = images.find((candidate) => candidate.id === scenario.imageId) ?? images.find((candidate) => candidate.country === scenario.setting.country && candidate.depicts.some((tag) => /caf|market|street|food|restaurant/i.test(tag)));
    task = { kind: 'task', scenario, opening: await realTutor.annotate(lang, script.opening.text, state, script.opening.en), systemPrompt: `lab:${scenario.id}`, maxTurns: 8, ...(image ? { image } : {}) };
  }

  if (options.scene === 'task') return { services, plan: taskPlan, content: task, state, context };

  if (options.scene === 'checkpoint') {
    const plan = makePlan(lang, 'checkpoint', context.level);
    return { services, plan, content: await realTutor.realise(plan, state, context), state, context };
  }

  // Feedback: log the scripted debrief's errors as the task would, then let the real tutor build
  // the activity from the learner state (clues and "Why?" come from the real grammar pack).
  if (!script) throw new Error(`There is no scripted debrief for ${lang}.`);
  const firstError = script.debrief.errors[0];
  const before: NewEvent[] = firstError?.itemId
    ? [
        // The first error's grammar point has been met and recalled before, so it is prompted, not modelled.
        ...record.introduce({ lang, itemId: firstError.itemId, source: 'story', now: now - 3_600_000 }),
        ...record.review({ state, itemId: firstError.itemId, prompt: 'cloze', skill: 'writing', rating: 3, ms: 4000, assisted: false, now: now - 3_000_000 }),
      ]
    : [];
  const finished = record.taskFinished({
    plan: taskPlan,
    state,
    task: { id: scenario.id, cefr: scenario.cefr },
    debrief: script.debrief,
    skill: 'writing',
    measures: { tokens: 24, lexicalDiversity: 2.4, lexicalSophistication: 1, errorsPer100: 8 },
    tutorTokens: 30,
    learnerTokens: 24,
    ms: 240_000,
    completed: true,
    now: now - 1000,
  });
  const log = [...placed, ...stamp(before, now - 3_600_000, 'before'), ...stamp(finished, now - 1000, 'task')];
  labLog = log;
  state = engine.reduce(lang, log, lexicon, now);
  context = engine.learnerContext(state, engine.profile(log), lexicon, now);
  const plan = makePlan(lang, 'feedback', context.level, { errorIds: state.errors.map((error) => error.id), previousActivityId: taskPlan.id });
  return { services, plan, content: await realTutor.realise(plan, state, context), state, context, carry: { task: { content: task, history: [] } } };
}

declare global {
  interface Window {
    /** Set by the lab when an activity calls onDone (read by the browser checks). */
    __labOutcome?: ActivityOutcome;
    __labSession?: Array<{ call: string; events?: number; summary?: string }>;
    __labSetup?: unknown;
    /** The realised content, so the browser checks can answer it sensibly. */
    __labContent?: ActivityContent;
  }
}

export default function TaskLab() {
  const real = useServices();
  const options = useMemo(() => readOptions(window.location.search), []);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ActivityOutcome | null>(null);
  const [aside, setAside] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);

  // Built once, even when React runs effects twice in development: with a real model the
  // opening line costs real calls.
  const building = useRef<Promise<Setup> | null>(null);
  useEffect(() => {
    let live = true;
    (building.current ??= build(real, options)).then(
      (built) => {
        if (!live) return;
        setSetup(built);
        window.__labContent = built.content;
        if (built.content.kind === 'feedback') {
          window.__labSetup = built.content.items.map((item) => ({ move: item.move, clue: item.clue, grammar: item.grammar?.id, retry: item.retry.prompt, answers: item.retry.answers, itemId: item.error.itemId, repaired: item.error.repaired, tracked: built.state.items.get(item.error.itemId ?? '') }));
        }
      },
      (error: unknown) => {
        console.error(error);
        if (live) setProblem(error instanceof Error ? `${error.message}${'hint' in error && typeof error.hint === 'string' ? ` — ${error.hint}` : ''}` : String(error));
      },
    );
    return () => {
      live = false;
    };
  }, [real, options]);

  const session = useMemo<ActivitySession>(() => {
    const log = (entry: { call: string; events?: number; summary?: string }) => {
      window.__labSession = [...(window.__labSession ?? []), entry];
    };
    return {
      checkpoint: (events) => log({ call: 'checkpoint', events: events.length }),
      describe: (text) => {
        log({ call: 'describe', summary: text });
        setSummary(text);
      },
      setAside: () => {
        log({ call: 'setAside' });
        setAside(true);
      },
    };
  }, []);

  if (problem) {
    return (
      <Banner tone="info" title="The lab could not be set up">
        {problem}
      </Banner>
    );
  }
  if (!setup) {
    return (
      <div className="flex items-center gap-3 p-6 text-muted">
        <Spinner size="sm" label="" /> {options.tutor === 'real' ? `Asking ${options.model} for an opening line…` : 'Setting up…'}
      </div>
    );
  }

  const { scene } = options;
  const Renderer = (scene === 'task' ? TaskActivity : scene === 'feedback' ? FeedbackActivity : CheckpointActivity) as ActivityRenderer<never>;
  const finished = outcome !== null || aside;

  return (
    <ServicesProvider services={setup.services}>
      <ActivitySessionContext.Provider value={session}>
        <Stream label="Task lab">
          <StreamCard state="done" kind="Review" summary="12 words, 10 recalled first time" minutes={3} />
          {finished ? (
            <StreamCard state="done" kind={KIND_LABEL[scene]} summary={aside ? 'Set aside' : (summary ?? (outcome?.completed ? 'Finished' : 'Left early'))} minutes={setup.plan.estMinutes} />
          ) : (
            <StreamCard kind={KIND_LABEL[scene]} strand={setup.plan.strand} reason={setup.plan.reason} minutes={setup.plan.estMinutes}>
              <Renderer
                plan={setup.plan}
                content={setup.content as never}
                state={setup.state}
                context={setup.context}
                carry={setup.carry}
                onDone={(result) => {
                  window.__labOutcome = result;
                  setOutcome(result);
                }}
              />
            </StreamCard>
          )}
          {finished ? <StreamCard state="upcoming" /> : null}
        </Stream>
        {outcome ? (
          <details className="mt-6 text-sm text-muted" data-testid="lab-outcome">
            <summary>
              onDone: completed={String(outcome.completed)}, {outcome.events.length} events
            </summary>
            <pre className="mt-2 max-h-96 overflow-auto rounded-md bg-sunken p-3 text-xs">{JSON.stringify(outcome.events, null, 1)}</pre>
          </details>
        ) : null}
      </ActivitySessionContext.Provider>
    </ServicesProvider>
  );
}

export { TaskLab };
