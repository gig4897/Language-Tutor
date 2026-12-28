/**
 * A hint is a nudge, not an answer (rule 11): first what you might say and how it starts, and
 * only if asked again the whole phrase. Phrases come from the task's vetted list — never from
 * the model — and every step taken is counted as help.
 */
import { Lightbulb, X } from 'lucide-react';
import type { LangCode } from '@/contracts';
import { AudioButton, Button, langAttrs, romanAttrs } from '@/ui';
import type { SpeakController } from '../../hooks';
import type { Hint } from './conversation';

export interface OpenHint {
  /** Position in the list of phrases still on offer. */
  index: number;
  /** 1: how it starts · 2: the whole phrase. */
  level: 1 | 2;
}

export interface HintPanelProps {
  lang: LangCode;
  hints: readonly Hint[];
  open: OpenHint;
  speak: SpeakController;
  canSpeak: boolean;
  onWhole: () => void;
  onAnother: () => void;
  onClose: () => void;
}

export function HintPanel({ lang, hints, open, speak, canSpeak, onWhole, onAnother, onClose }: HintPanelProps) {
  const hint = hints.length > 0 ? hints[open.index % hints.length] : undefined;
  const attrs = langAttrs(lang);
  return (
    <section aria-label="Hint" className="rounded-lg bg-saffron-soft p-3.5 hc:border hc:border-line-strong" data-testid="hint">
      <div className="flex items-center gap-2">
        <Lightbulb className="size-4 shrink-0 text-saffron-ink" aria-hidden="true" />
        <p className="eyebrow min-w-0 flex-1">Hint</p>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close the hint"
          className="tap-area -m-1 inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted hover:bg-[color-mix(in_oklab,var(--ink)_8%,transparent)]"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      {/* The words sit under the header at full width, so they stay readable at large text sizes. */}
      <div role="status" className="mt-1">
        {hint ? (
          <>
            <p className="text-sm text-ink">{open.level === 1 ? `To say “${hint.chunk.en}”, you could start with` : `One way to say “${hint.chunk.en}”`}</p>
            <p className="tl tl-md mt-1" {...attrs} data-testid="hint-text">
              {open.level === 1 ? hint.starter : hint.chunk.text}
            </p>
            {open.level === 2 && hint.chunk.rom ? (
              <p className="text-sm text-muted" {...romanAttrs(lang)}>
                {hint.chunk.rom}
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-ink">There are no more phrases for this conversation. Tap any word they say to see what it means.</p>
        )}
      </div>
      {hint ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {open.level === 1 ? (
            <Button size="sm" variant="secondary" className="max-w-full" onClick={onWhole}>
              Whole phrase
            </Button>
          ) : canSpeak ? (
            <AudioButton size="sm" variant="ghost" text="Hear it" state={speak.stateOf(`hint-${hint.chunk.text}`)} onPlay={() => speak.speak(hint.chunk.text, lang, `hint-${hint.chunk.text}`)} onStop={speak.stop} />
          ) : null}
          {hints.length > 1 ? (
            <Button size="sm" variant="ghost" className="max-w-full" onClick={onAnother}>
              Another one
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
