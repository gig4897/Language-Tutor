import { BookA, Camera, CameraOff, GalleryVerticalEnd, ImagePlus, PlugZap, RefreshCw, ScanText, Shapes } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import type { LensResult } from '@/contracts';
import { cn, SegmentedControl, Sheet, Spinner } from '@/ui';
import { useActiveLang } from '../../hooks';
import { useServices } from '../../services';
import { Page } from '../../shell/Page';
import { useLearner } from '../../state/learner';
import { fileToJpeg, frameToJpeg } from './capture';
import { LensHistory, useLensWords } from './LensHistory';
import { LensResultSheet } from './LensResultSheet';
import { createLensReader, lensProblem } from './reader';
import type { LensProblem } from './reader';
import { useCamera } from './useCamera';
import { useVisionModel } from './useVisionModel';
import { VfButton, VfIconButton, VfLink, VfMessage, ViewfinderFrame } from './Viewfinder';

type Mode = 'text' | 'object';
type Phase = 'ready' | 'reading' | 'result' | 'failed';

const PRIVACY_KEY = 'continuo.lens.privacy.v1';
/** There is no central server: the picture goes from this device to the learner's model and nowhere else (Cloudflare's by way of whatever served the app: server/cloudflare.ts). */
const PRIVACY_LINE = 'Your photo goes only to the model you connected — which can be your own server — and is never stored.';

const HINT: Record<Mode, string> = {
  text: 'Fill the frame with the words you want to read.',
  object: 'Hold one thing in the middle of the frame.',
};

function privacySeen(): boolean {
  try {
    return globalThis.localStorage?.getItem(PRIVACY_KEY) === '1';
  } catch {
    return false;
  }
}

/** How to switch the camera back on, for the browser the learner is actually using. */
function enableCameraHelp(): string {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const iOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && typeof document !== 'undefined' && 'ontouchend' in document);
  if (iOS) return 'On iPhone or iPad: in Settings, find Safari › Camera and choose Ask or Allow. If the app is on your Home Screen, close it fully and open it again.';
  if (/Android/.test(ua)) return 'On Android: tap the icon beside the address, then Permissions › Camera › Allow.';
  return 'In your browser: click the camera or lock icon beside the address, allow the camera for this site, then try again.';
}

/**
 * Lens: point the camera at words or at a thing. Two modes on one screen — Read and Name it —
 * and whatever the learner keeps joins their words (product rule 13).
 */
export function LensScreen() {
  const { lang, info } = useActiveLang();
  const { tutor } = useServices();
  const learner = useLearner();
  const vision = useVisionModel();
  const lensWords = useLensWords();
  const reader = useMemo(() => createLensReader(tutor), [tutor]);

  const [mode, setMode] = useState<Mode>('text');
  const [phase, setPhase] = useState<Phase>('ready');
  const [shot, setShot] = useState<string | null>(null);
  const [result, setResult] = useState<LensResult | null>(null);
  const [problem, setProblem] = useState<LensProblem | null>(null);
  /** Set when a capture came back with "this model cannot see" — the probe was out of date. */
  const [blocked, setBlocked] = useState<LensProblem | null>(null);
  const [showPrivacy, setShowPrivacy] = useState(() => !privacySeen());
  const [historyOpen, setHistoryOpen] = useState(false);
  const request = useRef(0);
  /** Cancels the read under way: "Cancel" must free the model, not just hide the spinner. */
  const reading = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const usable = vision.status === 'ready' && !blocked;
  const camera = useCamera({ enabled: usable });

  // Another language: whatever was on screen belonged to the old one.
  const langRef = useRef(lang);
  useEffect(() => {
    if (langRef.current === lang) return;
    langRef.current = lang;
    request.current++;
    reading.current?.abort();
    reading.current = null;
    setPhase('ready');
    setShot(null);
    setResult(null);
    setProblem(null);
  }, [lang]);
  // A newly connected model gets a fresh chance.
  useEffect(() => setBlocked(null), [vision.status, vision.label]);
  // Anything in flight belongs to the screen that started it.
  useEffect(
    () => () => {
      request.current++;
      reading.current?.abort();
    },
    [],
  );

  const reset = useCallback(() => {
    request.current++;
    reading.current?.abort();
    reading.current = null;
    setPhase('ready');
    setShot(null);
    setResult(null);
    setProblem(null);
  }, []);

  const read = useCallback(
    async (image: string, as: Mode) => {
      const state = learner.state;
      if (!state) return;
      const id = ++request.current;
      reading.current?.abort();
      const controller = new AbortController();
      reading.current = controller;
      setShot(image);
      setProblem(null);
      setResult(null);
      setPhase('reading');
      try {
        globalThis.localStorage?.setItem(PRIVACY_KEY, '1');
      } catch {
        // not persisted; the line simply shows again next time
      }
      setShowPrivacy(false);
      try {
        const found = await reader({ mode: as, imageDataUrl: image, lang, state, signal: controller.signal });
        if (id !== request.current) return;
        setResult(found);
        setPhase('result');
      } catch (error) {
        if (id !== request.current) return;
        const what = lensProblem(error, as);
        if (what.kind === 'needs-vision') {
          setBlocked(what);
          reset();
        } else {
          setProblem(what);
          setPhase('failed');
        }
      } finally {
        if (reading.current === controller) reading.current = null;
      }
    },
    [learner.state, reader, lang, reset],
  );

  const capture = () => {
    const video = camera.videoRef.current;
    if (!video || camera.status !== 'live') return;
    try {
      void read(frameToJpeg(video), mode);
    } catch (error) {
      setProblem({ kind: 'failed', message: error instanceof Error ? error.message : 'The camera is not ready yet.', hint: 'Wait a moment and try again.' });
      setPhase('failed');
    }
  };

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // choosing the same photo twice should still work
    if (!file) return;
    try {
      await read(await fileToJpeg(file), mode);
    } catch (error) {
      setShot(null);
      setProblem({ kind: 'failed', message: error instanceof Error ? error.message : 'That file could not be opened as a picture.', hint: 'Choose a JPEG or PNG photo.' });
      setPhase('failed');
    }
  };

  const choosePhoto = () => fileRef.current?.click();
  const ready = learner.ready && learner.state !== null;
  const live = usable && phase === 'ready' && camera.status === 'live';

  const historyButton =
    lensWords.length > 0 ? (
      <VfIconButton
        label={`From your lens: ${lensWords.length} ${lensWords.length === 1 ? 'word' : 'words'}`}
        icon={<GalleryVerticalEnd className="size-5" />}
        badge={lensWords.length}
        onClick={() => setHistoryOpen(true)}
        className="desk:hidden"
      />
    ) : null;

  let panel: React.ReactNode = null;
  if (vision.status === 'checking' || (usable && !ready && !learner.error)) {
    panel = (
      <div className="absolute inset-0 z-20 flex items-center justify-center">
        <Spinner size="lg" label="Getting ready" />
      </div>
    );
  } else if (!usable && vision.status === 'unsure' && !blocked) {
    // The check for images got no answer last time: that is not a "no". Offer to find out.
    panel = (
      <VfMessage
        icon={<PlugZap className="size-9" strokeWidth={1.5} />}
        title="Not sure yet whether this model can see pictures"
        actions={
          <>
            {vision.testing ? (
              <VfButton onClick={vision.stopTest}>Stop the test</VfButton>
            ) : (
              <VfButton variant="solid" leading={<RefreshCw className="size-4" />} onClick={vision.retest}>
                Test it again
              </VfButton>
            )}
            <VfLink to="/connect">Open your models</VfLink>
          </>
        }
        footnote="The dictionary works without a model: look up any word and add it to yours."
      >
        {vision.testing ? (
          <p role="status">Asking {vision.label ?? 'the model'} whether it can read a picture…</p>
        ) : (
          <p>
            When {vision.label ?? 'the connected model'} was tested, the question about pictures got no answer — the model may have been busy or still loading. Test it again to find out. Everything else works meanwhile.
          </p>
        )}
      </VfMessage>
    );
  } else if (!usable) {
    const blind = vision.status === 'blind' || blocked !== null;
    panel = (
      <VfMessage
        icon={<PlugZap className="size-9" strokeWidth={1.5} />}
        title={blind ? 'This model cannot see pictures' : 'Lens needs a model that can see'}
        actions={
          <>
            <VfLink to="/connect" variant="solid">
              {blind ? 'Connect another model' : 'Connect a model'}
            </VfLink>
            <VfLink to="/dictionary" leading={<BookA className="size-4" />}>
              Open the dictionary
            </VfLink>
          </>
        }
        footnote="The dictionary works without a model: look up any word and add it to yours."
      >
        {blind ? (
          <p>
            {vision.label ? `${vision.label} only reads text.` : 'The connected model only reads text.'} To read signs and name things, connect one that accepts images — for example GPT-4o, Claude, Gemini, or a
            local vision model.
          </p>
        ) : (
          <p>Reading a sign or naming a thing is done by the model you bring. Connect one that accepts images and the camera will work.</p>
        )}
      </VfMessage>
    );
  } else if (phase === 'reading') {
    panel = (
      <div role="status" className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-viewfinder/80 px-8 text-center">
        <Spinner size="lg" label="" />
        <p className="text-lg text-on-viewfinder">{mode === 'text' ? 'Reading the words…' : 'Looking at it…'}</p>
        <p className="max-w-64 text-sm text-on-viewfinder-muted">A small or local model can take a little while.</p>
        <VfButton className="mt-2" onClick={reset}>
          Cancel
        </VfButton>
      </div>
    );
  } else if (phase === 'failed' && problem) {
    panel = (
      <div className={cn('absolute inset-0 z-20', shot && 'bg-viewfinder/90')}>
        <VfMessage
          title={problem.message}
          actions={
            <>
              {shot ? (
                <VfButton variant="solid" leading={<RefreshCw className="size-4" />} onClick={() => void read(shot, mode)}>
                  Try again
                </VfButton>
              ) : null}
              <VfButton variant={shot ? 'outline' : 'solid'} onClick={reset}>
                {shot ? 'Take another' : 'Back to the camera'}
              </VfButton>
            </>
          }
        >
          {problem.hint ? <p role="alert">{problem.hint}</p> : null}
        </VfMessage>
      </div>
    );
  } else if (phase === 'ready' && camera.status === 'idle') {
    panel = (
      <VfMessage
        icon={<Camera className="size-9" strokeWidth={1.5} />}
        title={mode === 'text' ? 'Read a sign, a menu, a label' : 'Find out what a thing is called'}
        actions={
          <>
            <VfButton variant="solid" leading={<Camera className="size-4" />} onClick={() => void camera.start()}>
              Turn on the camera
            </VfButton>
            <VfButton leading={<ImagePlus className="size-4" />} onClick={choosePhoto}>
              Choose a photo
            </VfButton>
          </>
        }
        footnote={PRIVACY_LINE}
      >
        <p>What you keep joins your words and comes back in what you read.</p>
      </VfMessage>
    );
  } else if (phase === 'ready' && camera.status === 'starting') {
    panel = (
      <div role="status" className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3">
        <Spinner size="lg" label="" />
        <p className="text-on-viewfinder-muted">Starting the camera…</p>
      </div>
    );
  } else if (phase === 'ready' && camera.status === 'denied') {
    panel = (
      <VfMessage
        icon={<CameraOff className="size-9" strokeWidth={1.5} />}
        title="The camera is switched off for this site"
        actions={
          <>
            <VfButton variant="solid" leading={<ImagePlus className="size-4" />} onClick={choosePhoto}>
              Choose a photo instead
            </VfButton>
            <VfButton onClick={() => void camera.start()}>Try the camera again</VfButton>
          </>
        }
      >
        <p>{enableCameraHelp()}</p>
      </VfMessage>
    );
  } else if (phase === 'ready' && camera.status === 'unavailable') {
    panel = (
      <VfMessage
        icon={<CameraOff className="size-9" strokeWidth={1.5} />}
        title={camera.reason === 'in-use' ? 'Another app is using the camera' : camera.reason === 'no-camera' ? 'No camera was found' : 'The camera cannot be used here'}
        actions={
          <>
            <VfButton variant="solid" leading={<ImagePlus className="size-4" />} onClick={choosePhoto}>
              Choose a photo
            </VfButton>
            {camera.reason === 'unsupported' ? null : <VfButton onClick={() => void camera.start()}>Try again</VfButton>}
          </>
        }
      >
        <p>
          {camera.reason === 'in-use'
            ? 'Close the other app or tab that has the camera open, then try again. You can also use a photo you already have.'
            : camera.reason === 'no-camera'
              ? 'You can still use a photo you already have.'
              : typeof window !== 'undefined' && window.isSecureContext === false
                ? 'Browsers only allow the camera on a secure (https) page. You can still use a photo you already have.'
                : 'This browser would not open the camera. You can still use a photo you already have.'}
        </p>
      </VfMessage>
    );
  }

  return (
    <Page
      title="Lens"
      hideTitleOnPhone
      lead="Point the camera at a sign, a menu or a thing. What you keep joins your words."
      hideLeadOnPhone
      className="max-desk:!pt-2 max-desk:!pb-[calc(var(--tabbar-h)+var(--safe-bottom)+0.75rem)]"
    >
      <div className="grid gap-6 desk:grid-cols-[minmax(0,1fr)_19rem] desk:gap-10 wide:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="flex min-w-0 flex-col gap-3 desk:gap-4">
          {usable ? (
            <SegmentedControl<Mode>
              label="What to look for"
              value={mode}
              onChange={(next) => {
                setMode(next);
                if (phase === 'failed') reset();
              }}
              fullWidth
              className="desk:max-w-sm"
              options={[
                { value: 'text', label: 'Read', icon: <ScanText className="size-4" />, ariaLabel: 'Read: translate text in view' },
                { value: 'object', label: 'Name it', icon: <Shapes className="size-4" />, ariaLabel: 'Name it: what is this called?' },
              ]}
            />
          ) : null}

          <ViewfinderFrame
            corners={live || phase !== 'ready'}
            className={cn(
              'min-h-88 desk:aspect-[4/3] desk:h-auto desk:max-h-[calc(100dvh-16rem)] desk:min-h-96 desk:w-full',
              // Phones: everything between the top bar and the tab bar (less the mode switch when it is shown).
              usable ? 'h-[calc(100dvh-var(--safe-top)-var(--safe-bottom)-var(--tabbar-h)-9rem)]' : 'h-[calc(100dvh-var(--safe-top)-var(--safe-bottom)-var(--tabbar-h)-5rem)]',
            )}
          >
            {/* Always mounted so the stream has somewhere to go; iOS needs playsInline + muted to show it inline. */}
            <video
              ref={camera.videoRef}
              playsInline
              muted
              autoPlay
              aria-label="Camera view"
              className={cn('absolute inset-0 size-full object-cover', usable && camera.status === 'live' ? 'opacity-100' : 'opacity-0')}
            />
            {shot ? <img src={shot} alt="The photo being read" className="absolute inset-0 size-full object-cover" /> : null}

            {live ? (
              <>
                {/* Inset in px, not rem: at 150 % text the hint must not be squeezed into a narrow column. */}
                <div className="pointer-events-none absolute inset-x-13 top-4 z-20 flex justify-center">
                  <p className="rounded-2xl bg-viewfinder/75 px-4 py-2 text-center text-sm font-medium text-on-viewfinder backdrop-blur-sm">{HINT[mode]}</p>
                </div>
                <div className="absolute inset-x-0 bottom-0 z-20 bg-linear-to-t from-viewfinder/85 via-viewfinder/60 to-transparent px-6 pt-12 pb-6">
                  {showPrivacy ? (
                    <p className="mx-auto mb-4 max-w-80 rounded-xl bg-viewfinder/75 px-3.5 py-2 text-center text-xs text-on-viewfinder backdrop-blur-sm">{PRIVACY_LINE}</p>
                  ) : null}
                  <div className="grid grid-cols-3 items-center px-2">
                    <VfIconButton label="Choose a photo instead" icon={<ImagePlus className="size-5" />} onClick={choosePhoto} className="justify-self-start" />
                    <button
                      type="button"
                      aria-label={mode === 'text' ? 'Take the picture and read the words' : 'Take the picture and name the thing'}
                      onClick={capture}
                      className="inline-flex size-18 items-center justify-center justify-self-center rounded-full border-4 border-on-viewfinder transition-transform duration-150 ease-soft active:scale-95"
                    >
                      <span aria-hidden="true" className="size-13 rounded-full bg-on-viewfinder" />
                    </button>
                    <div className="justify-self-end">{historyButton}</div>
                  </div>
                </div>
              </>
            ) : (
              <>
                {panel}
                {historyButton && phase === 'ready' ? <div className="absolute end-5 bottom-5 z-30">{historyButton}</div> : null}
              </>
            )}
          </ViewfinderFrame>

          <input ref={fileRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(event) => void onFile(event)} />
        </div>

        <aside className="hidden min-w-0 desk:block" aria-labelledby="lens-history-heading">
          <h2 id="lens-history-heading" className="text-xl text-ink">
            From your lens
          </h2>
          <LensHistory words={lensWords} lang={lang} className="mt-3" />
          <p className="mt-6 border-t border-line pt-4 text-sm text-muted">{PRIVACY_LINE}</p>
        </aside>
      </div>

      <Sheet open={historyOpen} onClose={() => setHistoryOpen(false)} title="From your lens" description={`Words you kept from the camera in ${info.name}.`}>
        <LensHistory words={lensWords} lang={lang} />
      </Sheet>

      <LensResultSheet
        result={phase === 'result' ? result : null}
        lang={lang}
        shot={shot}
        modelLabel={vision.label}
        onClose={reset}
        onRetake={reset}
      />
    </Page>
  );
}
