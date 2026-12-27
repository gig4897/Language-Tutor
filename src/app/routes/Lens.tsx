/**
 * /lens — PLACEHOLDER. Layout of the camera screen with a sample result.
 * The real screen (wave 2) opens the camera, sends a frame to `tutor.lens()` and records the
 * capture so the words join the learner model (product rule 13).
 */
import { Camera, ImagePlus, ScanText, Shapes } from 'lucide-react';
import { useState } from 'react';
import { sampleSentence } from '@/ui/sample/data';
import { Banner, Button, Card, IconButton, SegmentedControl, Tag, TargetText, useToast } from '@/ui';
import type { Sentence } from '@/contracts';
import { useActiveLang } from '../hooks';
import { Page } from '../shell/Page';

type Mode = 'text' | 'object';

export default function Lens() {
  const { lang, info } = useActiveLang();
  const { toast } = useToast();
  const [mode, setMode] = useState<Mode>('text');
  const example = sampleSentence(lang);
  const word = example.tokens.find((token) => token.isNew) ?? example.tokens.find((token) => token.isWord)!;
  const wordSentence: Sentence = { text: word.surface, rom: word.rom, en: word.gloss ?? '', tokens: [word] };
  const romanization = info.romanization === 'none' ? 'off' : 'shown';

  return (
    <Page title="Lens" lead="Point the camera at a sign, a menu or a thing. What you capture joins your words." hideLeadOnPhone>
      <div className="grid gap-6 desk:grid-cols-[minmax(0,1fr)_22rem] desk:gap-10">
        <div>
          <SegmentedControl<Mode>
            label="What to look for"
            value={mode}
            onChange={setMode}
            fullWidth
            options={[
              { value: 'text', label: 'Read text', icon: <ScanText className="size-4" /> },
              { value: 'object', label: 'Name a thing', icon: <Shapes className="size-4" /> },
            ]}
          />

          <div className="relative mt-4 flex h-[min(50dvh,26rem)] flex-col items-center justify-center overflow-hidden rounded-2xl bg-viewfinder px-8 text-center text-on-viewfinder desk:h-auto desk:aspect-[4/3]">
            {/* viewfinder corners */}
            {(['start-5 top-5 border-s-2 border-t-2 rounded-ss-xl', 'end-5 top-5 border-e-2 border-t-2 rounded-se-xl', 'start-5 bottom-5 border-s-2 border-b-2 rounded-es-xl', 'end-5 bottom-5 border-e-2 border-b-2 rounded-ee-xl'] as const).map(
              (corner) => (
                <span key={corner} aria-hidden="true" className={`absolute size-9 border-on-viewfinder/70 ${corner}`} />
              ),
            )}
            <Camera className="mb-3 size-9 opacity-70" aria-hidden="true" strokeWidth={1.5} />
            <p className="max-w-64 text-base">
              {mode === 'text' ? 'Fill the frame with the words you want to read.' : 'Hold one thing in the middle of the frame.'}
            </p>
            <p className="mt-1 text-sm text-on-viewfinder-muted">The picture is sent only to the model you connected.</p>
          </div>

          <div className="mt-4 flex items-center justify-center gap-8">
            <IconButton label="Choose a photo instead" icon={<ImagePlus className="size-5" />} variant="secondary" />
            <button
              type="button"
              aria-label={mode === 'text' ? 'Capture and read the text' : 'Capture and name the thing'}
              onClick={() => toast({ title: 'This is a preview', description: 'The camera arrives with the Lens screen.', tone: 'info' })}
              className="inline-flex size-18 items-center justify-center rounded-full border-4 border-primary bg-paper transition-transform duration-150 ease-soft active:scale-95"
            >
              <span aria-hidden="true" className="size-13 rounded-full bg-primary" />
            </button>
            <span className="size-11" aria-hidden="true" />
          </div>
        </div>

        <div className="flex flex-col gap-4">
          <Card as="section" aria-label="Last capture">
            <div className="flex items-center justify-between gap-3">
              <p className="eyebrow">Last capture</p>
              <Tag tone="outline">sample</Tag>
            </div>
            <TargetText className="mt-3" sentence={wordSentence} lang={lang} size="xl" romanization={romanization} interactive={false} />
            <p className="mt-1 text-lg text-muted">{word.gloss}</p>
            <div className="mt-5 border-t border-line pt-4">
              <p className="eyebrow mb-2">In a sentence</p>
              <TargetText sentence={example} lang={lang} size="sm" romanization="on-tap" translation="shown" />
            </div>
            <Button className="mt-5" fullWidth variant="tonal" onClick={() => toast({ title: `${word.surface} added to your words`, tone: 'new' })}>
              Add to my words
            </Button>
          </Card>
          <Banner tone="info">Naming things needs a connected model that can see images. Without one, Lens still reads printed text.</Banner>
        </div>
      </div>
    </Page>
  );
}
