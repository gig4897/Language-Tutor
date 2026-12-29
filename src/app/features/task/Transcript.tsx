/**
 * The conversation so far. The tutor's lines are set as target-language text (tappable for a
 * gloss, playable); the learner's sit opposite in a soft block. Nothing is corrected here — the
 * only exception is the single recast the tutor returns when it could not follow what was meant.
 */
import { CircleAlert, PencilLine } from 'lucide-react';
import type { LangCode, TextToken } from '@/contracts';
import { AudioButton, Button, cn, langAttrs, TargetText } from '@/ui';
import type { RomanizationMode } from '@/ui';
import type { SpeakController } from '../../hooks';
import type { ConversationState, LearnerLine, TutorLine } from './conversation';
import { StepMark } from './GoalTracker';
import { useSlow } from './shared/useSlow';

export const lineKey = (id: number): string => `line-${id}`;

/** How long to wait for the first words of a reply before saying that the model is slow. */
export const SLOW_REPLY_MS = 8000;
/** How long a streamed line may sit unfinished before saying what the tutor is still doing. */
export const QUIET_STREAM_MS = 5000;

export interface TranscriptProps {
  lang: LangCode;
  conversation: ConversationState;
  criteria: readonly string[];
  romanization: RomanizationMode;
  /** Who the learner is talking to, for screen readers ("The waiter said: …"). */
  tutorName: string;
  speak: SpeakController;
  /** The device (or provider) can speak this language. */
  canSpeak: boolean;
  onLookup: (token: TextToken) => void;
  onRevealMeaning: () => void;
  onCancel: () => void;
  /** The reply is complete on screen and the learner's turn is open again (the tutor is still settling the turn). */
  replyComplete?: boolean;
  /** A message the learner has sent that goes out as soon as the turn before it is settled. */
  queued?: string | null;
}

export function Transcript({ lang, conversation, criteria, romanization, tutorName, speak, canSpeak, onLookup, onRevealMeaning, onCancel, replyComplete = false, queued = null }: TranscriptProps) {
  const attrs = langAttrs(lang);
  const rtl = attrs.dir === 'rtl';
  const live = conversation.ended === null;
  // A small or busy model can take a long time to start replying: say so, rather than leave three dots.
  const slow = useSlow(conversation.pendingId !== null && conversation.streamed === '', SLOW_REPLY_MS);
  // The line can be complete while the tutor is still working out which goal steps it settled.
  // (Only said when the tutor gives no sign that the line is complete; when it does, the learner's turn simply opens.)
  const settling = useSlow(conversation.pendingId !== null && conversation.streamed !== '' && !replyComplete, QUIET_STREAM_MS, conversation.streamed.length);
  let firstTutor = true;
  // Only the newest line offers its English: that is the one the learner has to answer.
  const newest = conversation.lines.reduce<number | null>((id, line) => (line.who === 'tutor' ? line.id : id), null);

  return (
    <ol aria-label="Conversation" aria-live="polite" aria-relevant="additions" className="flex flex-col gap-4">
      {conversation.lines.map((line) => {
        if (line.who === 'tutor') {
          const first = firstTutor;
          firstTutor = false;
          return <TutorRow key={line.id} line={line} first={first} newest={line.id === newest} lang={lang} rtl={rtl} criteria={criteria} romanization={romanization} tutorName={tutorName} speak={speak} canSpeak={canSpeak} onLookup={onLookup} onRevealMeaning={onRevealMeaning} />;
        }
        return <LearnerRow key={line.id} line={line} lang={lang} unanswered={live && conversation.failure?.lineId === line.id} />;
      })}

      {conversation.pendingId !== null ? (
        <li className="flex items-start gap-3" data-testid="reply-arriving">
          <div className="min-w-0 flex-1" aria-hidden="true">
            {conversation.streamed ? (
              <p className={cn('tl tl-md', rtl && 'text-right')} {...attrs}>
                {conversation.streamed}
              </p>
            ) : (
              <span className="inline-flex h-9 items-center gap-1.5 px-1">
                <span className="size-2 animate-pulse rounded-full bg-subtle" />
                <span className="size-2 animate-pulse rounded-full bg-subtle [animation-delay:160ms]" />
                <span className="size-2 animate-pulse rounded-full bg-subtle [animation-delay:320ms]" />
              </span>
            )}
          </div>
          <span role="status" className={slow || settling ? 'min-w-0 flex-[2] text-sm text-muted' : 'sr-only'}>
            {replyComplete
              ? 'That is their reply. It is your turn.'
              : slow
                ? 'Your model is taking its time. You can wait, or stop and send it again.'
                : settling
                  ? 'Working out where that leaves the conversation. You can start writing your reply.'
                  : 'The reply is on its way'}
          </span>
          {replyComplete ? null : (
            <Button variant="ghost" size="sm" onClick={onCancel} className="shrink-0">
              Stop
            </Button>
          )}
        </li>
      ) : null}

      {queued ? (
        <li className="flex flex-col items-end gap-1.5" data-who="learner" data-status="queued">
          <div className="max-w-[90%] rounded-lg bg-primary-soft px-4 py-2">
            <span className="sr-only">You said: </span>
            <p className="tl tl-sm" {...attrs}>
              {queued}
            </p>
          </div>
          <p className="flex items-center gap-2 text-xs text-muted">
            <span role="status">Sending in a moment</span>
            <button type="button" className="tap-area font-medium text-primary-ink underline underline-offset-2" onClick={onCancel}>
              Take it back
            </button>
          </p>
        </li>
      ) : null}
    </ol>
  );
}

function TutorRow({
  line,
  first,
  newest,
  lang,
  rtl,
  criteria,
  romanization,
  tutorName,
  speak,
  canSpeak,
  onLookup,
  onRevealMeaning,
}: {
  line: TutorLine;
  first: boolean;
  newest: boolean;
  lang: LangCode;
  rtl: boolean;
  criteria: readonly string[];
  romanization: RomanizationMode;
  tutorName: string;
  speak: SpeakController;
  canSpeak: boolean;
  onLookup: (token: TextToken) => void;
  onRevealMeaning: () => void;
}) {
  const key = lineKey(line.id);
  return (
    <>
      <li className={cn('flex items-start gap-1.5', rtl && 'flex-row-reverse')} data-who="tutor">
        {canSpeak ? (
          <AudioButton size="sm" variant="ghost" className={cn('mt-0.5', rtl ? '-me-2' : '-ms-2')} label="Play this line" state={speak.stateOf(key)} onPlay={() => speak.speak(line.text, lang, key)} onStop={speak.stop} />
        ) : null}
        <div className="min-w-0 flex-1">
          <span className="sr-only">{tutorName} said: </span>
          <TargetText
            sentence={line.sentence}
            lang={lang}
            size="md"
            romanization={romanization}
            tokenRomanization={(token) => token.romanization}
            translation={newest && line.sentence.en ? 'reveal' : 'hidden'}
            onRevealTranslation={onRevealMeaning}
            onLookup={onLookup}
            onSpeakToken={canSpeak ? (token) => speak.speak(token.surface, lang, `${key}-${token.surface}`) : undefined}
            speakingCharIndex={speak.activeKey === key ? speak.charIndex : null}
            // The variety is named once, on the first line, not on every reply.
            variety={first ? line.sentence.variety : undefined}
          />
        </div>
      </li>
      {line.newlyMet.map((index) => (
        <li key={`${line.id}-met-${index}`} className="flex items-center gap-2 text-sm text-moss-ink" data-testid="step-met">
          <StepMark met />
          <span>
            <span className="sr-only">{criteria.length === 1 ? 'Done: ' : 'Step done: '}</span>
            {criteria[index]}
          </span>
        </li>
      ))}
    </>
  );
}

function LearnerRow({ line, lang, unanswered }: { line: LearnerLine; lang: LangCode; unanswered: boolean }) {
  const attrs = langAttrs(lang);
  return (
    <li className="flex flex-col items-end gap-1.5" data-who="learner" data-status={line.status}>
      <div className="max-w-[90%] rounded-lg bg-primary-soft px-4 py-2">
        <span className="sr-only">You said: </span>
        <p className="tl tl-sm" {...attrs}>
          {line.text}
        </p>
      </div>
      {unanswered ? (
        <p className="flex items-center gap-1.5 text-xs text-terra-ink">
          <CircleAlert className="size-3.5" aria-hidden="true" />
          Not answered yet
        </p>
      ) : null}
      {line.recast ? (
        <p className="flex max-w-[90%] items-start gap-2 text-sm text-muted" data-testid="recast">
          <PencilLine className="mt-0.5 size-4 shrink-0 text-terra-ink" aria-hidden="true" />
          <span>
            They were not sure what you meant. Perhaps:{' '}
            <span className="tl tl-sm text-ink" {...attrs}>
              {line.recast.recast}
            </span>
            {line.recast.note ? <span className="block">{line.recast.note}</span> : null}
          </span>
        </p>
      ) : null}
    </li>
  );
}
