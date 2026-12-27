/**
 * /learn — PLACEHOLDER. Shows the intended layout of the continuous stream with sample data.
 * The real screen (wave 2) asks the engine for one plan at a time, has the tutor realise it,
 * renders it in a StreamCard and records the outcome with the engine's `record` helpers.
 */
import { ArrowRight, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { sampleFluency, SAMPLE_SENTENCES, SAMPLE_STRANDS, SAMPLE_WEEK } from '@/ui/sample/data';
import { AudioButton, Button, buttonClasses, Card, cn, FluencySpark, LevelBadge, StrandBalance, Stream, StreamCard, TargetText, useToast } from '@/ui';
import { useActiveLang, useModelConnections, useSpeak } from '../hooks';
import { nudgeInstall } from '../pwa/install';
import { Page } from '../shell/Page';

const OPTIONS = ['A coffee with milk', 'A glass of water', 'Two teas'];

export default function Learn() {
  const { lang, info } = useActiveLang();
  const { connected, loading } = useModelConnections();
  const { toast } = useToast();
  const speak = useSpeak();
  const [choice, setChoice] = useState<number | null>(null);
  const fluency = sampleFluency();
  const sentences = SAMPLE_SENTENCES[lang];
  const romanization = info.romanization === 'none' ? 'off' : 'shown';

  return (
    <Page title="Learn" hideTitle aside={<LearnAside />} asideOnPhone="hidden">
      {/* Phones: the score in one quiet line, so the activity starts near the top. */}
      <Link
        to="/progress"
        aria-label={`Fluency ${Math.round(fluency.score)}, level ${fluency.cefr}. See your progress`}
        className="mb-5 flex min-h-14 items-center gap-3 rounded-xl border border-line bg-surface px-4 py-2 desk:hidden"
      >
        <span className="numeral text-3xl text-ink">{Math.round(fluency.score)}</span>
        <LevelBadge level={fluency.cefr} size="sm" />
        <FluencySpark history={fluency.history} width={96} height={30} className="ms-auto" />
        <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden="true" />
      </Link>

      <h2 className="display mb-4 text-2xl text-ink desk:mb-7 desk:text-4xl">Pick up the thread</h2>

      <Stream label="Today">
        <StreamCard state="done" kind="Review" summary="12 words, 10 recalled first time" minutes={3} />
        <StreamCard state="done" kind="Sounds" summary="Telling apart r and rr" minutes={2} />
        <StreamCard
          kind="Story"
          reason="Balancing listening and reading"
          strand="input"
          minutes={4}
          title="At the counter"
          actions={
            <>
              <Button variant="ghost" onClick={() => toast({ title: 'Saved for later', description: 'It will come back when it fits.', tone: 'info' })}>
                Not now
              </Button>
              <Button
                trailing={<ArrowRight className="size-5" />}
                disabled={choice === null}
                onClick={() => {
                  toast({ title: 'Understood', description: 'One new word joins your reviews.', tone: 'success' });
                  nudgeInstall();
                }}
              >
                Continue
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-5">
            {sentences.map((sentence, i) => {
              const key = `s${i}`;
              return (
                <div key={key} className={cn('flex items-start gap-2', info.dir === 'rtl' && 'flex-row-reverse')}>
                  <AudioButton
                    size="sm"
                    variant="ghost"
                    className="mt-1 -ms-2 rtl:-me-2"
                    label="Play this sentence"
                    state={speak.stateOf(key)}
                    onPlay={() => speak.speak(sentence.text, lang, key)}
                    onStop={speak.stop}
                  />
                  <TargetText
                    className="flex-1"
                    sentence={sentence}
                    lang={lang}
                    romanization={romanization}
                    translation="reveal"
                    speakingCharIndex={speak.activeKey === key ? speak.charIndex : null}
                    onAddWord={(token) => toast({ title: `${token.surface} added to your words`, tone: 'new' })}
                    onSpeakToken={(token) => speak.speak(token.surface, lang, `w-${token.surface}`)}
                  />
                </div>
              );
            })}
          </div>

          <div className="mt-7 border-t border-line pt-5">
            <p id="q1" className="mb-3 font-medium text-ink">
              What is being asked for?
            </p>
            <div role="radiogroup" aria-labelledby="q1" className="flex flex-col gap-2">
              {OPTIONS.map((option, i) => (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={choice === i}
                  onClick={() => setChoice(i)}
                  className={cn(
                    'flex min-h-12 items-center gap-3 rounded-lg border px-4 text-start transition-[background-color,border-color] duration-150 ease-soft',
                    choice === i ? 'border-primary bg-primary-soft text-ink' : 'border-line bg-surface hover:border-line-strong',
                  )}
                >
                  <span aria-hidden="true" className={cn('inline-flex size-5 shrink-0 items-center justify-center rounded-full border-2', choice === i ? 'border-primary' : 'border-line-strong')}>
                    {choice === i ? <span className="size-2.5 rounded-full bg-primary" /> : null}
                  </span>
                  {option}
                </button>
              ))}
            </div>
          </div>
        </StreamCard>

        {!loading && !connected ? (
          <StreamCard state="upcoming" kind="Conversation" reason="Your turn to speak next">
            <p className="text-muted">Conversation needs a model you connect. Reviews, script practice and the dictionary carry on without one.</p>
            <Link to="/connect" className={cn(buttonClasses({ size: 'sm', variant: 'tonal' }), 'mt-3')}>
              Connect a model
            </Link>
          </StreamCard>
        ) : (
          <StreamCard state="upcoming" kind="Conversation" reason="Your turn to speak next" />
        )}
      </Stream>
    </Page>
  );
}

function LearnAside() {
  const fluency = sampleFluency();
  const week = SAMPLE_WEEK;
  const remaining = Math.max(0, week.goalDays - week.daysThisWeek);
  return (
    <div className="flex flex-col gap-4">
      <Card as="section" aria-label="Your fluency" padding="sm" className="desk:p-5">
        <div className="flex items-center gap-4">
          <div className="min-w-0 flex-1">
            <p className="eyebrow">Fluency</p>
            <p className="mt-1 flex items-baseline gap-2.5">
              <span className="numeral text-4xl text-ink">{Math.round(fluency.score)}</span>
              <LevelBadge level={fluency.cefr} size="sm" />
            </p>
          </div>
          <FluencySpark history={fluency.history} width={92} height={40} />
        </div>
        <Link to="/progress" className="tap-area mt-3 inline-flex items-center gap-1 text-sm font-semibold text-primary-ink hover:underline">
          See how it has grown <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </Card>

      <Card as="section" aria-label="This week" padding="sm" className="hidden desk:block desk:p-5">
        <p className="eyebrow">This week</p>
        <p className="mt-1.5 text-ink">
          <span className="font-semibold">{week.daysThisWeek} days</span> so far.{' '}
          <span className="text-muted">{remaining > 0 ? `${remaining} more reaches the ${week.goalDays} you aimed for.` : 'That is what you aimed for.'}</span>
        </p>
        <div className="mt-5 border-t border-line pt-4">
          <p className="eyebrow mb-3">Balance</p>
          <StrandBalance balance={SAMPLE_STRANDS} variant="compact" />
        </div>
      </Card>
    </div>
  );
}
