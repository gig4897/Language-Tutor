/**
 * Task — the output strand (rules 6, 7, 11): a live role-play with a real-world goal.
 *
 *   briefing → conversation (speak or type, streamed replies, no interruptions) → debrief
 *
 * The renderer draws the inside of the activity; the stream supplies the card around it.
 * `onDone` is called exactly once, when the learner continues after the debrief. "Not now"
 * goes through the stream's session (`setAside`), and after every turn the session is given the
 * events to record if the learner left right then — so a closed tab loses nothing.
 */
import { Lightbulb, Volume2, VolumeX } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TaskContent, TaskDebrief } from '@/contracts';
import { countTokens } from '@/tutor';
import { Banner, Button, IconButton, useA11yPref, VarietyTag } from '@/ui';
import { useModelConnections, useSpeak } from '../../hooks';
import { useServices } from '../../services';
import { useActivitySession } from '../stream/session';
import type { ActivityProps } from '../stream/types';
import { Briefing } from './Briefing';
import { availableHints, judgedSteps, learnerLines, measureTalk, speechFor, taskEvents, toHistory } from './conversation';
import type { Assistance, ConversationState, LookedUp } from './conversation';
import { Debrief } from './Debrief';
import { GoalTracker } from './GoalTracker';
import { HintPanel } from './HintPanel';
import type { OpenHint } from './HintPanel';
import { Composer } from './shared/Composer';
import { describeFailure } from './shared/failure';
import type { Failure } from './shared/failure';
import { useActiveTime } from './shared/useActiveTime';
import { useLiveSpeechStatus } from './shared/useListen';
import { lineKey, Transcript } from './Transcript';
import { useConversation } from './useConversation';

const END_NOTE = {
  goal: null,
  budget: 'This conversation has run its length.',
  learner: 'You ended the conversation here.',
} as const;

export default function TaskActivity({ plan, content, state: learner, context, onDone }: ActivityProps<TaskContent>) {
  const { tutor, tools } = useServices();
  const lang = plan.lang;
  const scenario = content.scenario;
  const speak = useSpeak();
  const time = useActiveTime();
  const noAudio = useA11yPref('noAudio');
  const noMic = useA11yPref('noMic');
  const status = useLiveSpeechStatus(lang);
  const canSpeak = !noAudio && status?.canSpeak === true;
  const canListen = !noMic && status?.canListen === true;
  const { label: modelLabel } = useModelConnections();
  const session = useActivitySession();

  const [started, setStarted] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const [hint, setHint] = useState<OpenHint | null>(null);
  const [debrief, setDebrief] = useState<TaskDebrief | undefined>(undefined);
  const [debriefFailure, setDebriefFailure] = useState<Failure | null>(null);

  const help = useRef<Assistance>({ hints: 0, phrasesOpened: false, meaningsRevealed: 0 });
  const lookedUp = useRef<LookedUp[]>([]);
  const finished = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);

  const count = useCallback((text: string) => countTokens(lang, text), [lang]);
  const speaking = voiceOn && canSpeak;

  const conversation = useConversation({
    tutor,
    content,
    learner,
    context,
    onReply: (result, lineId) => {
      time.touch();
      if (speaking) speak.speak(result.reply.text, lang, lineKey(lineId));
    },
  });
  const talk = conversation.state;
  const said = useMemo(() => learnerLines(talk).map((line) => line.text), [talk]);
  // A phrase is no use as a hint once the learner has used it — or once the other person has
  // said it as a line of their own (the scenario's list holds both sides of the exchange).
  const theirs = useMemo(() => talk.lines.flatMap((line) => (line.who === 'tutor' ? [line.text] : [])), [talk.lines]);
  const hints = useMemo(() => availableHints(lang, scenario.usefulChunks, said, (text) => tools.normalize(lang, text), theirs), [lang, scenario.usefulChunks, said, tools, theirs]);

  // "Start" pressed before the voices were known: say the opening line once they are, unless the
  // conversation has moved on by then.
  const openingOwed = useRef(false);
  useEffect(() => {
    if (!openingOwed.current || status === null) return;
    openingOwed.current = false;
    if (speaking && talk.lines.length <= 1) speak.speak(content.opening.text, lang, lineKey(0));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the speech status arrives
  }, [status]);

  /* ───────────── what this leaves behind ───────────── */

  const snapshot = useRef<{ talk: ConversationState; debrief: TaskDebrief | undefined }>({ talk, debrief });
  snapshot.current = { talk, debrief };
  const latest = useRef({ plan, learner, content, onDone, count, session });
  latest.current = { plan, learner, content, onDone, count, session };

  /** The outcome as it stands right now (used after every turn, and once more at the end). */
  const outcome = useCallback(() => {
    const { talk: end, debrief: review } = snapshot.current;
    const now = latest.current;
    const completed = end.ended === 'goal' || end.ended === 'budget' || review?.goalMet === true;
    return {
      completed,
      events: taskEvents({ plan: now.plan, state: now.learner, content: now.content, lines: end.lines, debrief: review, help: help.current, lookedUp: lookedUp.current, ms: time.total(), completed, count: now.count, now: Date.now() }),
      carry: { task: { content: now.content, history: toHistory(end.lines) } },
    };
  }, [time]);

  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    latest.current.onDone(outcome());
  }, [outcome]);

  // After every turn (and when the debrief arrives): tell the stream what to keep if the learner
  // leaves now, and the one line this conversation folds into.
  const turnCount = said.length;
  const stepsDone = talk.criteriaMet.filter(Boolean).length;
  useEffect(() => {
    if (finished.current || turnCount === 0) return;
    const now = latest.current;
    const steps = now.content.scenario.successCriteria.length;
    // Once the conversation has been looked back over, that judgement is the one that stands.
    const reached = debrief ? debrief.goalMet : talk.ended === 'goal';
    // (A goal that is one thing to do has no steps to count: say how far the talk went instead.)
    now.session.describe(`${now.content.scenario.title} — ${reached ? 'goal reached' : steps > 1 ? `${stepsDone} of ${steps} steps` : `${turnCount} ${turnCount === 1 ? 'turn' : 'turns'}`}`);
    now.session.checkpoint(outcome().events);
  }, [turnCount, talk.lines.length, talk.ended, stepsDone, debrief, outcome]);

  /* ───────────── debrief ───────────── */

  const ended = talk.ended;
  // The tracker above and the debrief below read the goal from the same place.
  const steps = useMemo(() => judgedSteps(scenario.successCriteria, talk.criteriaMet, debrief), [scenario.successCriteria, talk.criteriaMet, debrief]);
  const reviewing = useRef(0);
  const runDebrief = useCallback(() => {
    const { talk: end } = snapshot.current;
    if (learnerLines(end).length === 0) return;
    const run = ++reviewing.current;
    setDebriefFailure(null);
    // Whether the learner spoke, and for how long, so the tutor can measure speaking rate and pauses.
    tutor.debrief({ task: content, history: toHistory(end.lines), state: learner, context, ...speechFor(measureTalk(end.lines, count)) }).then(
      (result) => {
        if (reviewing.current === run) setDebrief(result);
      },
      (error: unknown) => {
        if (reviewing.current === run) setDebriefFailure(describeFailure(error, { title: 'The conversation could not be looked over', message: 'Try again in a moment, or carry on without it.' }));
      },
    );
  }, [content, context, count, learner, tutor]);

  // Once, when the conversation ends (a ref rather than a cleanup, so React's development
  // double-run of effects does not ask a slow model for the same review twice).
  const reviewStarted = useRef(false);
  useEffect(() => {
    if (!ended || reviewStarted.current) return;
    reviewStarted.current = true;
    // The voice is left alone: the reply that met the goal should be heard to the end.
    setHint(null);
    runDebrief();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, when the conversation ends
  }, [ended]);

  /* ───────────── keeping the place ───────────── */

  // After "Start", put the top of the conversation in view and tell assistive tech where we are.
  useEffect(() => {
    if (!started) return;
    const node = root.current;
    if (!node) return;
    node.focus({ preventScroll: true });
    if (node.getBoundingClientRect().top < 0) node.scrollIntoView({ block: 'start' });
  }, [started]);

  // As lines arrive, keep the learner's controls in view — unless they have scrolled away to re-read.
  const lineCount = talk.lines.length;
  const streamedLength = talk.streamed.length;
  useEffect(() => {
    const node = foot.current;
    if (!started || !node || typeof node.scrollIntoView !== 'function') return;
    const rect = node.getBoundingClientRect();
    const viewport = window.innerHeight;
    if (rect.bottom > viewport && rect.top < viewport + 320) node.scrollIntoView({ block: 'end' });
  }, [started, lineCount, streamedLength, debrief, hint, ended]);

  /* ───────────── briefing ───────────── */

  if (!started) {
    return (
      <Briefing
        lang={lang}
        content={content}
        speak={speak}
        canSpeak={canSpeak}
        canListen={canListen}
        onOpenPhrases={() => {
          help.current.phrasesOpened = true;
          time.touch();
        }}
        onSkip={() => session.setAside()}
        onStart={() => {
          time.touch();
          speak.stop();
          setStarted(true);
          // This tap is the gesture that unlocks audio on phones: the opening line is spoken now.
          if (speaking) speak.speak(content.opening.text, lang, lineKey(0));
          else openingOwed.current = status === null;
        }}
      />
    );
  }

  /* ───────────── conversation ───────────── */

  const turnsLeft = Math.max(0, content.maxTurns - said.length);
  const failure = talk.failure;

  const openHint = () => {
    time.touch();
    if (hint) {
      setHint(null);
      return;
    }
    help.current.hints += 1;
    setHint({ index: 0, level: 1 });
  };

  return (
    <div ref={root} tabIndex={-1} className="flex flex-col gap-5 focus:outline-none" aria-label={`Conversation: ${scenario.title}`} role="group">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="display text-xl text-ink">{scenario.title}</h3>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
            <span>You are talking to {lowerFirst(scenario.tutorRole).replace(/\.$/, '')}.</span>
            {scenario.variety ? <VarietyTag variety={scenario.variety} /> : null}
          </p>
          {content.twist ? (
            <p data-testid="task-twist" className="mt-1 text-sm text-ink">
              <span className="font-medium">This time: </span>
              {content.twist}
            </p>
          ) : null}
        </div>
        {canSpeak ? (
          <IconButton
            label={voiceOn ? 'Turn the voice off' : 'Turn the voice on'}
            aria-pressed={voiceOn}
            icon={voiceOn ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
            tooltipAlign="end"
            onClick={() => {
              if (voiceOn) speak.stop();
              setVoiceOn((value) => !value);
            }}
          />
        ) : null}
      </div>

      <GoalTracker goal={scenario.goal} criteria={steps.revised === 'withdrawn' ? [] : scenario.successCriteria} met={steps.met} live />

      <Transcript
        lang={lang}
        conversation={talk}
        criteria={scenario.successCriteria}
        romanization={plan.constraints.romanization}
        tutorName="They"
        speak={speak}
        canSpeak={canSpeak}
        onLookup={(token) => {
          time.touch();
          const itemId = token.itemIds[0];
          if (itemId) lookedUp.current.push({ itemId, surface: token.surface });
        }}
        onRevealMeaning={() => {
          time.touch();
          help.current.meaningsRevealed += 1;
        }}
        onCancel={conversation.cancel}
        replyComplete={conversation.settling}
        queued={conversation.queued?.text ?? null}
      />

      <div ref={foot} className="scroll-mb-[calc(var(--tabbar-h)+var(--safe-bottom)+1.5rem)]">
        {ended === null ? (
          <div className="flex flex-col gap-3 border-t border-line pt-4">
            {failure ? (
              <>
                <Banner
                  tone={failure.code === 'network' ? 'offline' : 'info'}
                  title={failure.title}
                  live
                  action={
                    <Button size="sm" onClick={conversation.retry}>
                      Try again
                    </Button>
                  }
                >
                  {failure.message} Your message is still here — nothing has been lost.
                </Banner>
                <Button variant="ghost" size="sm" className="self-start" onClick={conversation.edit}>
                  Change my message
                </Button>
              </>
            ) : (
              <>
                {hint ? (
                  <HintPanel
                    lang={lang}
                    hints={hints}
                    open={hint}
                    speak={speak}
                    canSpeak={canSpeak}
                    onClose={() => setHint(null)}
                    onWhole={() => {
                      help.current.hints += 1;
                      setHint((value) => (value ? { ...value, level: 2 } : value));
                    }}
                    onAnother={() => {
                      help.current.hints += 1;
                      setHint((value) => (value ? { index: value.index + 1, level: 1 } : value));
                    }}
                  />
                ) : null}
                <Composer
                  lang={lang}
                  prefer="speak"
                  busy={conversation.replying}
                  restore={conversation.restored}
                  hints={scenario.usefulChunks.map((chunk) => chunk.text)}
                  onActivity={time.touch}
                  onListenStart={speak.stop}
                  onSend={(message) => {
                    time.touch();
                    speak.stop();
                    conversation.send(message, hint !== null);
                    setHint(null);
                  }}
                />
              </>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {!failure ? (
                <Button variant="ghost" size="sm" leading={<Lightbulb className="size-4" />} aria-expanded={hint !== null} onClick={openHint}>
                  Hint
                </Button>
              ) : null}
              {turnsLeft <= 2 && turnsLeft > 0 ? (
                <p className="text-xs text-subtle">
                  {turnsLeft} {turnsLeft === 1 ? 'turn' : 'turns'} left
                </p>
              ) : null}
              <Button
                variant="ghost"
                size="sm"
                className="ms-auto"
                onClick={() => {
                  time.touch();
                  speak.stop();
                  // Nothing said yet: there is nothing to look back on, so it is simply set aside.
                  if (said.length === 0) session.setAside();
                  else conversation.end('learner');
                }}
              >
                End conversation
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {END_NOTE[ended] ? <p className="text-sm text-muted">{END_NOTE[ended]}</p> : null}
            <Debrief
              scenario={scenario}
              criteriaMet={steps.met}
              revised={steps.revised}
              debrief={debrief}
              failure={debriefFailure}
              modelLabel={modelLabel}
              empty={said.length === 0}
              onRetry={runDebrief}
              onContinue={() => {
                time.touch();
                finish();
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

/** "A brisk waiter" → "a brisk waiter", for use mid-sentence (proper nouns are left alone). */
function lowerFirst(text: string): string {
  return /^(A|An|The|Your)\s/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}
