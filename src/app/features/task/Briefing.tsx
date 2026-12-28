/**
 * Before the conversation: where you are, who you are, who you are talking to, and what has to
 * get done. The useful phrases are there but folded away — the learner tries first (rule 11).
 */
import { ArrowRight, ChevronDown, MapPin } from 'lucide-react';
import { useId, useState } from 'react';
import type { LangCode, TaskContent } from '@/contracts';
import { AudioButton, Button, cn, ImageFigure, langAttrs, romanAttrs, VarietyTag } from '@/ui';
import type { SpeakController } from '../../hooks';
import { GoalTracker } from './GoalTracker';
import { ActionRow } from './shared/ActionRow';

export interface BriefingProps {
  lang: LangCode;
  content: TaskContent;
  speak: SpeakController;
  canSpeak: boolean;
  /** The microphone can be used — changes one line of copy, nothing else. */
  canListen: boolean;
  onOpenPhrases: () => void;
  onStart: () => void;
  onSkip: () => void;
}

/**
 * A task that comes round again is played with a twist. The scenario's scene already ends with
 * it (that is what the tutor character is told), so it is taken off here and said once, plainly.
 */
export function sceneAndTwist(content: Pick<TaskContent, 'scenario' | 'twist'>): { scene: string; twist: string | null } {
  const scene = content.scenario.setting.scene.trim();
  const twist = content.twist?.trim() || null;
  if (!twist) return { scene, twist: null };
  return { scene: scene.endsWith(twist) ? scene.slice(0, -twist.length).trim() : scene, twist };
}

export function Briefing({ lang, content, speak, canSpeak, canListen, onOpenPhrases, onStart, onSkip }: BriefingProps) {
  const { scenario, image } = content;
  const phrasesId = useId();
  const headingId = useId();
  const [open, setOpen] = useState(false);
  const attrs = langAttrs(lang);
  const { scene, twist } = sceneAndTwist(content);

  return (
    <div aria-labelledby={headingId} role="group" className="flex flex-col gap-5">
      {image ? <ImageFigure image={image} aspect="16/9" priority /> : null}

      <div>
        {/* The photo's caption often names the same place: say it once. */}
        {image && image.caption.trim().toLowerCase() === scenario.setting.place.trim().toLowerCase() ? null : (
          <p className="mb-1.5 flex items-start gap-1.5 text-sm text-muted">
            <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{scenario.setting.place}</span>
          </p>
        )}
        <h3 id={headingId} className="display text-2xl text-ink">
          {scenario.title}
        </h3>
        <p className="mt-2 text-base text-ink">{scene}</p>
        {twist ? (
          <p data-testid="task-twist" className="mt-3 rounded-lg bg-saffron-soft p-3 text-base text-ink">
            <span className="font-medium">This time: </span>
            {twist}
          </p>
        ) : null}
      </div>

      <dl className="grid gap-x-6 gap-y-3 desk:grid-cols-2">
        <div>
          <dt className="eyebrow">You are</dt>
          <dd className="mt-1 text-base text-ink">{scenario.learnerRole}</dd>
        </div>
        <div>
          <dt className="eyebrow">You are talking to</dt>
          <dd className="mt-1 flex flex-wrap items-center gap-2 text-base text-ink">
            {scenario.tutorRole}
            {scenario.variety ? <VarietyTag variety={scenario.variety} /> : null}
          </dd>
        </div>
      </dl>

      <GoalTracker goal={scenario.goal} criteria={scenario.successCriteria} met={[]} />

      {scenario.usefulChunks.length > 0 ? (
        <div>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={phrasesId}
            onClick={() => {
              if (!open) onOpenPhrases();
              setOpen((value) => !value);
            }}
            className="group flex min-h-11 w-full items-start gap-2 rounded-md py-1.5 text-start text-sm"
          >
            <ChevronDown className={cn('mt-0.5 size-4 shrink-0 text-primary-ink transition-transform duration-150', open && 'rotate-180')} aria-hidden="true" />
            <span className="min-w-0">
              <span className="block font-semibold text-primary-ink group-hover:underline">Useful phrases</span>
              <span className="block text-muted">Have a go without them first if you can.</span>
            </span>
          </button>
          {open ? (
            <ul id={phrasesId} className="mt-1 flex flex-col divide-y divide-line border-y border-line">
              {scenario.usefulChunks.map((chunk) => {
                const key = `phrase-${chunk.text}`;
                return (
                  <li key={chunk.text} className="flex items-center gap-2 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="tl tl-sm" {...attrs}>
                        {chunk.text}
                      </p>
                      {chunk.rom ? (
                        <p className="text-sm text-muted" {...romanAttrs(lang)}>
                          {chunk.rom}
                        </p>
                      ) : null}
                      <p className="text-sm text-muted">{chunk.en}</p>
                    </div>
                    {canSpeak ? <AudioButton size="sm" variant="ghost" label={`Hear “${chunk.en}”`} state={speak.stateOf(key)} onPlay={() => speak.speak(chunk.text, lang, key)} onStop={speak.stop} /> : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div id={phrasesId} hidden />
          )}
        </div>
      ) : null}

      <ActionRow note={canListen ? 'Speak or type — whichever suits you now.' : 'You will type your side of the conversation.'}>
        <Button variant="ghost" onClick={onSkip}>
          Not now
        </Button>
        <Button trailing={<ArrowRight className="size-5" />} onClick={onStart}>
          Start
        </Button>
      </ActionRow>
    </div>
  );
}
