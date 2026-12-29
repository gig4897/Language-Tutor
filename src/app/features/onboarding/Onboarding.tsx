/**
 * /welcome — onboarding in under a minute, with no account:
 *
 *   1. choose a language (with the variety that is taught)
 *   2. why are you learning it, a few interests, and a forgiving days-per-week goal
 *   3. where are you starting — brand new, or a short placement
 *   4. bring a model, or not now
 *
 * then straight into the first activity. Everything the learner says here is written to the
 * event log through the engine's `record` helpers, so it follows them like the rest.
 */
import { ArrowLeft, ArrowRight, Check, CircleCheck, Sparkles, Sprout } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { record } from '@/engine';
import type { ProbeAnswer } from '@/engine';
import { LANGUAGES } from '@/contracts/languages';
import type { LangCode, NewEvent } from '@/contracts';
import { Banner, Button, Chip, cn, IconButton, SegmentedControl, Spinner, TextField, ThreadMark, useToast } from '@/ui';
import { BRAND } from '../../brand';
import { useActiveLang, useLangStore, useModelConnections, useProfileRefresh } from '../../hooks';
import { useServices } from '../../services';
import { LanguageList } from '../../shell/LanguageSheet';
import { useDocumentTitle } from '../../shell/Page';
import { useLearner } from '../../state/learner';
import { SignInSheet } from '../account/SignInSheet';
import type { ConnectState } from '../connect/ConnectScreen';
import { DEFAULT_GOAL_DAYS, GOAL_DAYS, INTERESTS, REASON_STARTERS, SOME_SELF_REPORT } from './choices';
import type { StartingPoint } from './choices';
import { PlacementProbe } from './PlacementProbe';

type Step = 'language' | 'you' | 'start' | 'probe' | 'saving' | 'model';
const STEP_NUMBER: Record<Step, number> = { language: 1, you: 2, start: 3, probe: 3, saving: 3, model: 4 };
const STEPS = 4;

interface Draft {
  lang: LangCode | null;
  reason: string;
  interests: string[];
  goalDays: number;
  start: StartingPoint | null;
}

export function Onboarding() {
  const navigate = useNavigate();
  const { setLang, hasChosen } = useActiveLang();
  const { engine, server, events: eventStore } = useServices();
  const [step, setStep] = useState<Step>('language');
  /** True when the chosen language already has a history on this device: it is not placed again. */
  const [hasHistory, setHasHistory] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => ({ lang: useLangStore.getState().chosen, reason: '', interests: [], goalDays: DEFAULT_GOAL_DAYS, start: null }));
  const [events, setEvents] = useState<NewEvent[] | null>(null);
  const [placed, setPlaced] = useState<'probe' | 'near-beginning' | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstStep = useRef(true);
  const patch = (change: Partial<Draft>) => setDraft((current) => ({ ...current, ...change }));

  // Someone who has answered these questions before (signed in, or adding a language) sees
  // their own answers again rather than an empty form.
  useEffect(() => {
    let live = true;
    void eventStore
      .all(null)
      .then((log) => {
        if (!live) return;
        const known = engine.profile([...log]);
        const answered = log.some((event) => event.type === 'profile.set' && event.key === 'weeklyGoalDays');
        setDraft((current) => ({
          ...current,
          reason: current.reason || known.reason,
          interests: current.interests.length > 0 ? current.interests : known.interests,
          goalDays: answered ? known.weeklyGoalDays : current.goalDays,
        }));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [eventStore, engine]);

  const info = draft.lang ? LANGUAGES[draft.lang] : null;
  useDocumentTitle(step === 'language' ? 'Welcome' : step === 'you' ? 'About you' : step === 'model' ? 'Bring a tutor' : 'Where you are starting');

  // Each step is a new screen: start at its top, with focus on its heading.
  useEffect(() => {
    if (firstStep.current) {
      firstStep.current = false;
      return;
    }
    window.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, [step]);

  /** Everything is known: choose the language for real and write the answers to the log. */
  const commit = (probe: ProbeAnswer[] | null) => {
    if (!draft.lang) return;
    const lang = draft.lang;
    const toWrite: NewEvent[] = [];
    if (draft.reason.trim()) toWrite.push(...record.setReason(draft.reason));
    if (draft.interests.length > 0) toWrite.push(...record.setInterests(draft.interests));
    toWrite.push(...record.setWeeklyGoalDays(draft.goalDays));
    // A language that already has a history keeps its own evidence; placing it again would only blur it.
    if (!hasHistory) toWrite.push(...engine.placementEvents(probe && probe.length > 0 ? { lang, selfReport: SOME_SELF_REPORT, probe } : { lang, selfReport: 'new' }));
    setLang(lang);
    setEvents(toWrite);
    setStep('saving');
  };

  const back: Partial<Record<Step, Step>> = { you: 'language', start: 'you', probe: 'start' };
  const previous = back[step];

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col px-6 pt-[calc(var(--safe-top)+1.25rem)] pb-[calc(var(--safe-bottom)+12rem)] desk:px-10 desk:pt-10 desk:pb-16">
      <header className="flex min-h-11 items-center gap-3">
        {previous ? (
          <IconButton label="Back" tooltip={false} icon={<ArrowLeft className="size-5 rtl:rotate-180" />} className="-ms-2.5" onClick={() => setStep(previous)} />
        ) : (
          <ThreadMark size={2.25} />
        )}
        <span className={cn('display text-xl text-ink', previous && 'sr-only')}>{BRAND.name}</span>
        <div className="ms-auto flex items-center gap-4">
          {/* The public page of model results. Offered before anything has been answered — in
              the header, so that all seven languages still fit on a phone's first screen. */}
          {step === 'language' ? (
            <Link to="/models" className="inline-flex min-h-11 items-center text-sm font-semibold whitespace-nowrap text-primary-ink underline underline-offset-4">
              Model results
            </Link>
          ) : null}
          <StepDots current={STEP_NUMBER[step]} />
        </div>
      </header>

      {step === 'language' ? (
        <LanguageStep
          headingRef={headingRef}
          value={draft.lang}
          onChange={(lang) => patch({ lang })}
          onNext={() => {
            const lang = draft.lang;
            setStep('you');
            if (!lang) return;
            void eventStore
              .all(lang)
              .then((log) => setHasHistory(log.some((event) => event.lang === lang)))
              .catch(() => setHasHistory(false));
          }}
          returning={
            server.sync ? (
              <ReturningSignIn onArrived={() => void navigate('/learn', { replace: true })} hasChosen={hasChosen} />
            ) : (
              <ReturningImport onArrived={() => void navigate('/learn', { replace: true })} />
            )
          }
        />
      ) : null}

      {step === 'you' && info ? (
        <AboutYouStep
          headingRef={headingRef}
          language={info.name}
          reason={draft.reason}
          interests={draft.interests}
          goalDays={draft.goalDays}
          onChange={patch}
          onNext={() => {
            if (hasHistory) commit(null);
            else setStep('start');
          }}
        />
      ) : null}

      {step === 'start' && info ? (
        <StartStep
          headingRef={headingRef}
          language={info.name}
          value={draft.start}
          onChange={(start) => patch({ start })}
          onNext={() => {
            if (draft.start === 'some') setStep('probe');
            else commit(null);
          }}
        />
      ) : null}

      {step === 'probe' && draft.lang && info ? (
        <StepFrame>
          <h1 ref={headingRef} tabIndex={-1} className="text-3xl text-ink focus:outline-none desk:text-4xl">
            Let’s find your starting point
          </h1>
          <p className="mt-2 text-muted">A dozen {info.name} words at most. This is not a test and there is nothing to get wrong — it only decides where to begin, and it keeps adjusting once you start.</p>
          <div className="mt-6">
            <PlacementProbe
              lang={draft.lang}
              selfReport={SOME_SELF_REPORT}
              onDone={({ answers, nearBeginning }) => {
                setPlaced(nearBeginning || answers.length === 0 ? 'near-beginning' : 'probe');
                // Knowing none of the easiest words is the same as starting fresh.
                commit(nearBeginning ? null : answers);
              }}
            />
          </div>
        </StepFrame>
      ) : null}

      {step === 'saving' && events ? <SaveAnswers events={events} onSaved={() => setStep('model')} /> : null}

      {step === 'model' && info ? <ModelStep headingRef={headingRef} language={info.name} placed={placed} /> : null}
    </main>
  );
}

/* ───────────────────────────── frame pieces ───────────────────────────── */

function StepDots({ current }: { current: number }) {
  return (
    <div className="flex shrink-0 items-center gap-1.5" role="img" aria-label={`Step ${current} of ${STEPS}`}>
      {Array.from({ length: STEPS }, (_, index) => (
        <span key={index} className={cn('h-1.5 rounded-full transition-[width,background-color] duration-200 ease-soft', index + 1 === current ? 'w-6 bg-thread' : index + 1 < current ? 'w-1.5 bg-thread' : 'w-1.5 bg-line-strong')} />
      ))}
    </div>
  );
}

/** One narrow, calm column for the question steps. */
function StepFrame({ children }: { children: ReactNode }) {
  return <div className="mx-auto mt-8 w-full max-w-xl desk:mt-14">{children}</div>;
}

/** The primary action: pinned above the bottom edge on phones, in the flow from 900 px. */
function ActionBar({ children, note }: { children: ReactNode; note?: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-[color-mix(in_oklab,var(--paper)_94%,transparent)] px-6 pt-3 pb-[calc(var(--safe-bottom)+0.75rem)] backdrop-blur-md desk:static desk:mt-8 desk:border-0 desk:bg-transparent desk:p-0 desk:backdrop-blur-none">
      <div className="mx-auto flex w-full max-w-xl flex-col gap-2.5 desk:mx-0">{children}</div>
      {note ? <div className="mx-auto mt-2.5 w-full max-w-xl text-center text-sm text-muted desk:mx-0 desk:text-start">{note}</div> : null}
    </div>
  );
}

type HeadingRef = React.RefObject<HTMLHeadingElement | null>;

/* ───────────────────────────── 1 · language ───────────────────────────── */

function LanguageStep({ headingRef, value, onChange, onNext, returning }: { headingRef: HeadingRef; value: LangCode | null; onChange: (lang: LangCode) => void; onNext: () => void; returning: ReactNode }) {
  const info = value ? LANGUAGES[value] : null;
  return (
    <div className="mt-6 desk:mt-0 desk:grid desk:flex-1 desk:grid-cols-[minmax(0,1fr)_26rem] desk:items-center desk:gap-16">
      <div>
        <h1 ref={headingRef} tabIndex={-1} className="max-w-xl text-3xl text-ink focus:outline-none desk:text-[3.5rem] desk:leading-[1.04]">
          {BRAND.tagline}
        </h1>
        <p className="mt-3 max-w-lg text-base text-muted desk:mt-5 desk:text-lg">
          No chapters to get through and no streaks to lose<span className="hidden desk:inline">. Each time you open it, you get what helps most next</span> — and an honest picture of how far you have come.
        </p>
        <svg viewBox="0 0 520 90" className="mt-8 hidden w-full max-w-lg text-thread desk:block" fill="none" aria-hidden="true">
          <path d="M4 78c60 0 70-30 130-30s60 18 120 10 70-40 130-44 80 10 124-8" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          <circle cx="508" cy="6" r="6" fill="var(--saffron)" />
        </svg>
        <ul className="mt-8 hidden max-w-lg flex-col gap-2 text-muted desk:flex">
          <li>Bring any model — a cloud key or your own computer.</li>
          <li>Your progress is yours: on this device, or on a server you run.</li>
          <li>Reviews and the dictionary work offline, and without a model.</li>
        </ul>
      </div>

      <section aria-labelledby="choose-heading" className="mt-7 desk:mt-0">
        <h2 id="choose-heading" className="text-xl text-ink">
          Which language?
        </h2>
        <p className="mt-1 mb-4 text-sm text-muted">You can add others later.</p>
        <LanguageList value={value} onChange={onChange} columns={2} />
        <ActionBar note={returning}>
          <div aria-live="polite">
            {info ? (
              <p className="text-sm text-muted">
                <span className="font-semibold text-ink">About this course{info.varietyNote.startsWith(info.variety) ? ':' : `: ${info.variety}.`}</span> {info.varietyNote}
              </p>
            ) : null}
          </div>
          <Button size="lg" fullWidth disabled={value === null} trailing={<ArrowRight className="size-5 rtl:rotate-180" />} onClick={onNext}>
            {info ? `Begin with ${info.name.replace(' Chinese', '')}` : 'Begin'}
          </Button>
        </ActionBar>
      </section>
    </div>
  );
}

/** Own-server hosting: someone who already has an account signs in and skips the questions. */
function ReturningSignIn({ onArrived, hasChosen }: { onArrived: () => void; hasChosen: boolean }) {
  const [open, setOpen] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const { toast } = useToast();

  // Once signed in, the language arrives with the rest of the account. When it does, go on.
  useEffect(() => {
    if (signedIn && hasChosen) onArrived();
  }, [signedIn, hasChosen, onArrived]);

  return (
    <>
      Been here before?{' '}
      <button type="button" onClick={() => setOpen(true)} className="tap-area font-semibold text-primary-ink underline underline-offset-4">
        Sign in
      </button>
      <SignInSheet
        open={open}
        mode="signin"
        onClose={() => setOpen(false)}
        onSignedIn={({ mode }) => {
          setSignedIn(true);
          if (mode === 'signup') toast({ tone: 'info', title: 'Choose a language to begin', description: 'Your answers here are saved to your new account.' });
        }}
      />
      {signedIn && !hasChosen ? (
        <span className="mt-1 block" role="status">
          Signed in. If you have learned here before, your language appears in a moment; otherwise choose one above.
        </span>
      ) : null}
    </>
  );
}

/** App-only hosting: someone moving from another device brings their export with them. */
function ReturningImport({ onArrived }: { onArrived: () => void }) {
  const { portability } = useServices();
  const refreshProfile = useProfileRefresh();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const importFile = async (file: File) => {
    setBusy(true);
    setMessage(null);
    try {
      await portability.importAll(file);
      await refreshProfile();
      if (useLangStore.getState().chosen) onArrived();
      else setMessage('Imported. Choose a language above to carry on.');
    } catch (error) {
      const reason = error instanceof Error && error.message.length < 160 ? error.message.replace(/\.$/, '') : 'That file could not be read';
      setMessage(`${reason}. Nothing was changed — choose a file made by Export in Settings.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      Moving from another device?{' '}
      <button type="button" onClick={() => input.current?.click()} aria-disabled={busy || undefined} className="font-semibold text-primary-ink underline underline-offset-4">
        {busy ? 'Importing…' : 'Import your data'}
      </button>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="welcome-import"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file && !busy) void importFile(file);
        }}
      />
      {message ? (
        <span className="mt-1 block" role="status">
          {message}
        </span>
      ) : null}
    </>
  );
}

/* ───────────────────────────── 2 · about you ───────────────────────────── */

function AboutYouStep({
  headingRef,
  language,
  reason,
  interests,
  goalDays,
  onChange,
  onNext,
}: {
  headingRef: HeadingRef;
  language: string;
  reason: string;
  interests: string[];
  goalDays: number;
  onChange: (change: Partial<Draft>) => void;
  onNext: () => void;
}) {
  const starters = REASON_STARTERS.map((starter) => ({ label: starter.label, text: starter.reason(language) }));
  const toggle = (tag: string) => onChange({ interests: interests.includes(tag) ? interests.filter((item) => item !== tag) : [...interests, tag] });
  return (
    <StepFrame>
      <h1 ref={headingRef} tabIndex={-1} className="text-3xl text-ink focus:outline-none desk:text-4xl">
        Why are you learning {language}?
      </h1>
      <p className="mt-2 text-muted">Picture yourself using it. Your stories and conversations will lean towards that.</p>

      <TextField
        wrapperClassName="mt-5"
        label={`Why ${language}`}
        hideLabel
        multiline
        rows={2}
        maxLength={280}
        className="!resize-none"
        placeholder="In your own words — or tap a starter below"
        value={reason}
        onChange={(event) => onChange({ reason: event.target.value })}
      />
      <div role="group" aria-label="Starters" className="mt-3 flex flex-wrap gap-2">
        {starters.map((starter) => (
          <Chip key={starter.label} selected={reason === starter.text} onClick={() => onChange({ reason: reason === starter.text ? '' : starter.text })}>
            {starter.label}
          </Chip>
        ))}
      </div>

      <h2 className="mt-9 text-xl text-ink">What are you into?</h2>
      <p className="mt-1 text-sm text-muted">Pick a few, or none. They steer the topics.</p>
      <div role="group" aria-label="Interests" className="mt-3 flex flex-wrap gap-2">
        {INTERESTS.map((interest) => (
          <Chip key={interest.tag} selected={interests.includes(interest.tag)} onClick={() => toggle(interest.tag)}>
            {interest.label}
          </Chip>
        ))}
      </div>

      <h2 className="mt-9 text-xl text-ink">How many days a week feels right?</h2>
      <p className="mt-1 text-sm text-muted">A gentle aim, not a streak. Miss a day and nothing is lost.</p>
      <SegmentedControl
        className="mt-3"
        label="Days a week"
        fullWidth
        value={goalDays}
        onChange={(value) => onChange({ goalDays: value })}
        options={GOAL_DAYS.map((days) => ({ value: days, label: String(days), ariaLabel: `${days} days a week` }))}
      />

      <ActionBar>
        <Button size="lg" fullWidth trailing={<ArrowRight className="size-5 rtl:rotate-180" />} onClick={onNext}>
          Continue
        </Button>
      </ActionBar>
    </StepFrame>
  );
}

/* ───────────────────────────── 3 · starting point ───────────────────────────── */

function StartStep({ headingRef, language, value, onChange, onNext }: { headingRef: HeadingRef; language: string; value: StartingPoint | null; onChange: (value: StartingPoint) => void; onNext: () => void }) {
  const options: Array<{ id: StartingPoint; title: string; body: string; icon: ReactNode }> = [
    { id: 'new', title: 'Brand new', body: `I am starting ${language} from the beginning.`, icon: <Sprout className="size-5" /> },
    { id: 'some', title: 'I know some', body: 'Place me with a few words — a dozen at most, about half a minute.', icon: <Sparkles className="size-5" /> },
  ];
  return (
    <StepFrame>
      <h1 ref={headingRef} tabIndex={-1} className="text-3xl text-ink focus:outline-none desk:text-4xl">
        Where are you starting?
      </h1>
      <p className="mt-2 text-muted">Either answer is a good place to begin. It only decides what you see first.</p>
      <div role="radiogroup" aria-label="Where you are starting" className="mt-6 flex flex-col gap-3">
        {options.map((option) => {
          const selected = value === option.id;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(option.id)}
              className={cn(
                'flex min-h-20 items-center gap-4 rounded-xl border px-4 py-4 text-start transition-[background-color,border-color] duration-150 ease-soft',
                selected ? 'border-primary bg-primary-soft' : 'border-line bg-surface hover:border-line-strong',
              )}
            >
              <span aria-hidden="true" className={cn('inline-flex size-11 shrink-0 items-center justify-center rounded-full', selected ? 'bg-primary text-on-primary' : 'bg-sunken text-muted')}>
                {option.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-lg font-semibold text-ink">{option.title}</span>
                <span className="block text-sm text-muted">{option.body}</span>
              </span>
              <span aria-hidden="true" className={cn('inline-flex size-6 shrink-0 items-center justify-center rounded-full border', selected ? 'border-primary bg-primary text-on-primary' : 'border-line-strong text-transparent')}>
                <Check className="size-4" strokeWidth={3} />
              </span>
            </button>
          );
        })}
      </div>
      <ActionBar>
        <Button size="lg" fullWidth disabled={value === null} trailing={<ArrowRight className="size-5 rtl:rotate-180" />} onClick={onNext}>
          {value === 'some' ? 'Place me' : 'Continue'}
        </Button>
      </ActionBar>
    </StepFrame>
  );
}

/* ───────────────────────────── saving the answers ───────────────────────────── */

/**
 * Mounted once the language has been chosen for real, so the learner store is already loading
 * that language. Writes the onboarding answers to the log, then moves on.
 */
function SaveAnswers({ events, onSaved }: { events: NewEvent[]; onSaved: () => void }) {
  const learner = useLearner();
  const started = useRef(false);
  const [failed, setFailed] = useState(false);
  const save = () => {
    setFailed(false);
    learner
      .record(events)
      .then(onSaved)
      .catch(() => setFailed(true));
  };
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    save();
    // Runs once: the events to write are fixed when this mounts.
  }, []);

  return (
    <StepFrame>
      {failed ? (
        <Banner
          tone="correction"
          live
          title="Your answers could not be saved on this device"
          action={
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={save}>
                Try again
              </Button>
              <Button size="sm" variant="ghost" onClick={onSaved}>
                Carry on without them
              </Button>
            </div>
          }
        >
          The browser would not store them — private browsing or a full disk can cause this. You can carry on, but the app will start you from the beginning.
        </Banner>
      ) : (
        <div className="flex min-h-48 items-center justify-center text-primary">
          <Spinner size="lg" label="Setting things up" />
        </div>
      )}
    </StepFrame>
  );
}

/* ───────────────────────────── 4 · model ───────────────────────────── */

function ModelStep({ headingRef, language, placed }: { headingRef: HeadingRef; language: string; placed: 'probe' | 'near-beginning' | null }) {
  const navigate = useNavigate();
  const model = useModelConnections();
  const toConnect: ConnectState = { from: 'welcome' };
  return (
    <StepFrame>
      <h1 ref={headingRef} tabIndex={-1} className="text-3xl text-ink focus:outline-none desk:text-4xl">
        {model.connected ? 'Your tutor is ready' : 'Bring a tutor — or start without one'}
      </h1>
      {placed ? (
        <p className="mt-3 flex items-start gap-2 text-moss-ink" role="status">
          <CircleCheck className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <span>
            {placed === 'probe'
              ? 'You are placed. The first activities will meet you where you are, and the estimate keeps adjusting.'
              : 'You will start near the beginning. If that turns out too easy, the app notices quickly and moves on.'}
          </span>
        </p>
      ) : null}
      {model.connected ? (
        <p className="mt-3 text-muted">
          <span className="font-semibold text-ink">{model.label}</span> is connected and will write your {language} stories, hold conversations and give feedback.
        </p>
      ) : (
        <p className="mt-3 text-muted">The tutor is an AI model you connect yourself — a provider you have an account with, or one on your own computer. You can do it now or any time later, in Settings.</p>
      )}

      <dl className="mt-5 divide-y divide-line rounded-xl border border-line bg-surface">
        <div className="px-4 py-3.5">
          <dt className="font-semibold text-ink">Without a model</dt>
          <dd className="mt-0.5 text-sm text-muted">Reviews, script and sound practice, the dictionary and your progress.</dd>
        </div>
        <div className="px-4 py-3.5">
          <dt className="font-semibold text-ink">A model adds</dt>
          <dd className="mt-0.5 text-sm text-muted">Stories written for your level, conversations, feedback on what you say and write, and the camera.</dd>
        </div>
      </dl>

      <ActionBar>
        {model.connected ? (
          <Button size="lg" fullWidth trailing={<ArrowRight className="size-5 rtl:rotate-180" />} onClick={() => void navigate('/learn', { replace: true })}>
            Start learning
          </Button>
        ) : (
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button size="lg" fullWidth onClick={() => void navigate('/connect', { replace: true, state: toConnect })}>
              Connect a model
            </Button>
            <Button size="lg" variant="ghost" fullWidth onClick={() => void navigate('/learn', { replace: true })}>
              Not now
            </Button>
          </div>
        )}
      </ActionBar>
    </StepFrame>
  );
}

