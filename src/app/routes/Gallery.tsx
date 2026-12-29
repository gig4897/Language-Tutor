/**
 * /__gallery — every component in every state, with live theme / contrast / text-size /
 * language switches. This is the visual reference for screen builders; it is not linked from
 * the app. Add a demo here whenever you add a component to src/ui.
 */
import { ArrowRight, Check, Monitor, Moon, Plus, Search, Sun, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { CEFR_LEVELS, LANG_CODES, LANGUAGES } from '@/contracts/languages';
import type { LangCode } from '@/contracts';
import {
  A11Y_OPTIONS,
  AudioButton,
  Avatar,
  Banner,
  Button,
  Card,
  Chip,
  cn,
  Dialog,
  EmptyState,
  FitnessTag,
  FluencyChart,
  FluencySpark,
  IconButton,
  ImageFigure,
  langAttrs,
  LevelBadge,
  MicButton,
  ProgressRing,
  ProvenanceNote,
  RegisterTag,
  REGISTER_ORDER,
  SegmentedControl,
  Sheet,
  Skeleton,
  Spinner,
  StrandBalance,
  Stream,
  StreamCard,
  Switch,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Tag,
  TargetText,
  TextField,
  ThreadMark,
  Tooltip,
  useA11y,
  useToast,
  VarietyTag,
} from '@/ui';
import type { AudioState, MicState, RomanizationMode } from '@/ui';
import { SAMPLE_CULTURE, SAMPLE_IMAGE, SAMPLE_IMAGE_SRC, SAMPLE_SENTENCES, SAMPLE_SLANG, SAMPLE_STRANDS, sampleHistory, sampleSentence, sentence } from '@/ui/sample/data';
import { BRAND } from '../brand';
import { useSpeak } from '../hooks';
import { useDocumentTitle } from '../shell/Page';

const SWATCHES: Array<{ group: string; items: Array<{ name: string; bg: string; fg: string; note?: string }> }> = [
  {
    group: 'Surfaces & ink',
    items: [
      { name: 'paper', bg: 'bg-paper', fg: 'text-ink', note: 'the page' },
      { name: 'surface', bg: 'bg-surface', fg: 'text-ink', note: 'cards' },
      { name: 'raised', bg: 'bg-raised', fg: 'text-ink', note: 'sheets, popovers' },
      { name: 'sunken', bg: 'bg-sunken', fg: 'text-ink', note: 'wells' },
      { name: 'ink', bg: 'bg-ink', fg: 'text-inverse', note: 'text' },
      { name: 'muted', bg: 'bg-muted', fg: 'text-inverse', note: 'secondary text' },
      { name: 'subtle', bg: 'bg-subtle', fg: 'text-inverse', note: 'captions' },
      { name: 'line-strong', bg: 'bg-line-strong', fg: 'text-inverse', note: 'control outlines' },
    ],
  },
  {
    group: 'Primary — actions',
    items: [
      { name: 'primary', bg: 'bg-primary', fg: 'text-on-primary' },
      { name: 'primary-hover', bg: 'bg-primary-hover', fg: 'text-on-primary' },
      { name: 'primary-soft', bg: 'bg-primary-soft', fg: 'text-primary-ink', note: 'with primary-ink' },
    ],
  },
  {
    group: 'Saffron — emphasis, new',
    items: [
      { name: 'saffron', bg: 'bg-saffron', fg: 'text-on-saffron' },
      { name: 'saffron-mark', bg: 'bg-saffron-mark', fg: 'text-inverse', note: 'lines, dots' },
      { name: 'saffron-soft', bg: 'bg-saffron-soft', fg: 'text-saffron-ink', note: 'with saffron-ink' },
    ],
  },
  {
    group: 'Moss — got it',
    items: [
      { name: 'moss', bg: 'bg-moss', fg: 'text-on-moss', note: 'with on-moss' },
      { name: 'moss-soft', bg: 'bg-moss-soft', fg: 'text-moss-ink', note: 'with moss-ink' },
    ],
  },
  {
    group: 'Terracotta — corrections',
    items: [
      { name: 'terra', bg: 'bg-terra', fg: 'text-on-terra', note: 'with on-terra' },
      { name: 'terra-soft', bg: 'bg-terra-soft', fg: 'text-terra-ink', note: 'with terra-ink' },
    ],
  },
];

function Demo({ title, note, children, wide = false }: { title: string; note?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <section className={cn('min-w-0', wide && 'desk:col-span-2')}>
      <h3 className="!font-sans text-sm font-semibold tracking-normal text-ink">{title}</h3>
      {note ? <p className="mt-0.5 text-sm text-muted">{note}</p> : null}
      <div className="mt-3 rounded-xl border border-line bg-surface p-5">{children}</div>
    </section>
  );
}

function Group({ id, title, lead, children }: { id: string; title: string; lead?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-28 border-t border-line pt-10">
      <h2 className="text-3xl text-ink">{title}</h2>
      {lead ? <p className="mt-2 max-w-2xl text-muted">{lead}</p> : null}
      <div className="mt-7 grid gap-x-8 gap-y-9 desk:grid-cols-2">{children}</div>
    </section>
  );
}

const Row = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cn('flex flex-wrap items-center gap-3', className)}>{children}</div>;

export default function Gallery() {
  useDocumentTitle('Gallery');
  const { prefs, set } = useA11y();
  const { toast } = useToast();
  const speak = useSpeak();
  const [lang, setLang] = useState<LangCode>(() => {
    const param = new URLSearchParams(window.location.search).get('lang');
    return (LANG_CODES as readonly string[]).includes(param ?? '') ? (param as LangCode) : 'zh';
  });
  const info = LANGUAGES[lang];
  const sample = sampleSentence(lang);
  const second = sampleSentence(lang, 1);

  const [sheet, setSheet] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [tab, setTab] = useState('one');
  const [segment, setSegment] = useState('week');
  const [switches, setSwitches] = useState({ a: true, b: false });
  const [chips, setChips] = useState<Record<string, boolean>>({ food: true, travel: false, music: false });
  const [text, setText] = useState('');
  const [audio, setAudio] = useState<AudioState>('idle');
  const [mic, setMic] = useState<MicState>('idle');
  const [level, setLevel] = useState(0);
  const [romMode, setRomMode] = useState<RomanizationMode>('shown');
  const history = sampleHistory();

  // Fake a microphone level while "listening".
  useEffect(() => {
    if (mic !== 'listening') return;
    let phase = 0;
    const timer = setInterval(() => {
      phase += 0.45;
      setLevel(Math.abs(Math.sin(phase)) * 0.8 + 0.1);
    }, 90);
    return () => clearInterval(timer);
  }, [mic]);
  useEffect(() => {
    if (mic !== 'processing') return;
    const timer = setTimeout(() => setMic('idle'), 1400);
    return () => clearTimeout(timer);
  }, [mic]);

  return (
    <div className="min-h-dvh pb-24">
      <header className="top-0 z-30 border-b border-line bg-[color-mix(in_oklab,var(--paper)_94%,transparent)] backdrop-blur-md desk:sticky">
        <div className="mx-auto flex max-w-[72rem] flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3">
          <a href="/learn" className="flex items-center gap-2.5 rounded-lg">
            <ThreadMark size={1.75} />
            <span className="display text-lg text-ink">{BRAND.name} gallery</span>
          </a>
          <span className="flex-1" />
          <SegmentedControl
            size="sm"
            label="Language of the samples"
            value={lang}
            onChange={setLang}
            options={LANG_CODES.map((code) => ({ value: code, label: code, ariaLabel: LANGUAGES[code].name }))}
          />
          <SegmentedControl
            size="sm"
            label="Appearance"
            value={prefs.theme}
            onChange={(value) => set('theme', value)}
            options={[
              { value: 'system', label: 'Auto', icon: <Monitor className="size-4" /> },
              { value: 'light', label: 'Light', icon: <Sun className="size-4" /> },
              { value: 'dark', label: 'Dark', icon: <Moon className="size-4" /> },
            ]}
          />
          <SegmentedControl
            size="sm"
            label="Text size"
            value={prefs.textScale}
            onChange={(value) => set('textScale', value)}
            options={A11Y_OPTIONS.textScale.map((scale) => ({ value: scale, label: `${scale}×` }))}
          />
          <Chip selected={prefs.contrast === 'high'} onClick={() => set('contrast', prefs.contrast === 'high' ? 'system' : 'high')}>
            High contrast
          </Chip>
          <Chip selected={prefs.readableSpacing} onClick={() => set('readableSpacing', !prefs.readableSpacing)}>
            Readable spacing
          </Chip>
          <Chip selected={prefs.motion === 'reduced'} onClick={() => set('motion', prefs.motion === 'reduced' ? 'system' : 'reduced')}>
            Reduce motion
          </Chip>
        </div>
      </header>

      <main className="mx-auto flex max-w-[72rem] flex-col gap-12 px-5 pt-10">
        <div>
          <p className="eyebrow">Design system</p>
          <h1 className="mt-1 text-4xl text-ink">One continuous thread</h1>
          <p className="mt-3 max-w-2xl text-lg text-muted">
            Calm, warm, editorial. Target-language text is the hero; the interface stays quiet around it. Everything on this page is exported from <code className="rounded bg-sunken px-1.5 py-0.5 text-base">@/ui</code>.
          </p>
          <nav aria-label="Sections" className="mt-5 flex flex-wrap gap-2">
            {[
              ['#foundations', 'Foundations'],
              ['#primitives', 'Primitives'],
              ['#language', 'Language'],
              ['#patterns', 'Patterns'],
            ].map(([href, label]) => (
              <a key={href} href={href} className="inline-flex min-h-9 items-center rounded-full border border-line-strong px-3.5 text-sm font-medium text-ink hover:bg-sunken">
                {label}
              </a>
            ))}
          </nav>
        </div>

        {/* ───────────────────────────── Foundations ───────────────────────────── */}
        <Group id="foundations" title="Foundations" lead="Semantic tokens only. Use the utility names shown (bg-…, text-…, border-…); there is no raw palette.">
          <Demo title="Colour" wide>
            <div className="flex flex-col gap-5">
              {SWATCHES.map((group) => (
                <div key={group.group}>
                  <p className="eyebrow mb-2">{group.group}</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {group.items.map((item) => (
                      <div key={item.name} className={cn('flex min-h-16 flex-col justify-end rounded-md border border-line p-2.5', item.bg, item.fg)}>
                        <span className="text-sm font-semibold">{item.name}</span>
                        {item.note ? <span className="text-xs opacity-90">{item.note}</span> : null}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Demo>

          <Demo title="Display type — Fraunces" note="Headings and the score numerals. Never for body copy.">
            <p className="numeral text-score text-ink">187</p>
            <p className="display mt-3 text-4xl text-ink">Pick up the thread</p>
            <p className="display mt-2 text-3xl text-ink">Pick up the thread</p>
            <p className="display mt-2 text-2xl text-ink">Pick up the thread</p>
            <p className="display mt-2 text-xl text-ink">Pick up the thread</p>
          </Demo>

          <Demo title="Interface type — system UI" note="text-lg · text-base · text-sm · text-xs, plus the eyebrow.">
            <p className="text-lg text-ink">Lead paragraph. One or two sentences under a title.</p>
            <p className="mt-2 text-base text-ink">Body. Plain, warm and short. No exclamation marks, no guilt.</p>
            <p className="mt-2 text-sm text-muted">Secondary. Hints, descriptions and supporting lines.</p>
            <p className="mt-2 text-xs text-subtle">Caption. Attribution and provenance.</p>
            <p className="eyebrow mt-3">Eyebrow · reason line</p>
          </Demo>

          <Demo title="Target-language type" note="tl-sm · tl-md · tl-lg · tl-xl. A system font per script; romanisation beneath, smaller and muted." wide>
            <div className="grid gap-6 sm:grid-cols-2">
              {LANG_CODES.map((code) => {
                const s = sampleSentence(code);
                return (
                  <div key={code}>
                    <p className="eyebrow mb-1">
                      {LANGUAGES[code].name} · {LANGUAGES[code].script}
                      {LANGUAGES[code].dir === 'rtl' ? ' · right-to-left' : ''}
                    </p>
                    <TargetText sentence={s} lang={code} romanization={LANGUAGES[code].romanization === 'none' ? 'off' : 'shown'} interactive={false} />
                  </div>
                );
              })}
            </div>
          </Demo>

          <Demo title="Shape & elevation">
            <Row className="items-end gap-4">
              {(['rounded-sm', 'rounded-md', 'rounded-lg', 'rounded-xl', 'rounded-2xl', 'rounded-full'] as const).map((radius) => (
                <div key={radius} className={cn('flex size-18 items-end justify-center border border-line-strong bg-sunken pb-1 text-xs text-muted', radius)}>
                  {radius.replace('rounded-', '')}
                </div>
              ))}
            </Row>
            <Row className="mt-6 gap-5">
              {(['shadow-sm', 'shadow-md', 'shadow-lg'] as const).map((shadow) => (
                <div key={shadow} className={cn('flex h-16 w-24 items-center justify-center rounded-lg border border-line bg-raised text-xs text-muted', shadow)}>
                  {shadow}
                </div>
              ))}
            </Row>
          </Demo>

          <Demo title="The mark" note="One thread, rising, with a saffron point where it has got to.">
            <Row className="gap-6">
              <ThreadMark size={4} />
              <ThreadMark size={2.5} />
              <ThreadMark size={3} tile={false} className="text-primary" />
              <span className="display text-3xl text-ink">{BRAND.name}</span>
            </Row>
          </Demo>
        </Group>

        {/* ───────────────────────────── Primitives ───────────────────────────── */}
        <Group id="primitives" title="Primitives" lead="Keyboard- and screen-reader-correct, 44 px targets, one focus style.">
          <Demo title="Button" note="One primary per screen.">
            <Row>
              <Button>Continue</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="tonal">Tonal</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="caution">Delete account…</Button>
            </Row>
            <Row className="mt-4">
              <Button size="lg" trailing={<ArrowRight className="size-5" />}>
                Large
              </Button>
              <Button size="sm" leading={<Plus className="size-4" />}>
                Small
              </Button>
              <Button loading>Saving</Button>
              <Button disabled>Disabled</Button>
              <Button variant="secondary" disabled>
                Disabled
              </Button>
            </Row>
          </Demo>

          <Demo title="IconButton" note="Always named; the name is also the tooltip.">
            <Row>
              <IconButton label="Search" icon={<Search className="size-5" />} />
              <IconButton label="Add" icon={<Plus className="size-5" />} variant="tonal" />
              <IconButton label="Confirm" icon={<Check className="size-5" />} variant="primary" />
              <IconButton label="Remove" icon={<Trash2 className="size-5" />} variant="secondary" />
              <IconButton label="Small" icon={<Plus className="size-4" />} size="sm" variant="tonal" />
              <IconButton label="Large" icon={<Plus className="size-6" />} size="lg" variant="primary" />
              <IconButton label="Working" icon={<Plus className="size-5" />} loading variant="tonal" />
            </Row>
          </Demo>

          <Demo title="Card">
            <div className="grid grid-cols-2 gap-3">
              <Card padding="sm">surface</Card>
              <Card padding="sm" variant="sunken">
                sunken
              </Card>
              <Card padding="sm" variant="outline">
                outline
              </Card>
              <Card padding="sm" variant="raised">
                raised
              </Card>
            </div>
          </Demo>

          <Demo title="Sheet & Dialog" note="Native <dialog>: focus is trapped and returned, Escape closes.">
            <Row>
              <Button variant="secondary" onClick={() => setSheet(true)}>
                Open a sheet
              </Button>
              <Button variant="secondary" onClick={() => setDialog(true)}>
                Open a dialog
              </Button>
            </Row>
            <Sheet
              open={sheet}
              onClose={() => setSheet(false)}
              title="A sheet"
              description="Rises from the bottom on phones; a centred panel on wide screens."
              footer={
                <>
                  <Button variant="ghost" onClick={() => setSheet(false)}>
                    Cancel
                  </Button>
                  <Button onClick={() => setSheet(false)}>Done</Button>
                </>
              }
            >
              <TargetText sentence={sample} lang={lang} romanization="on-tap" translation="reveal" onAddWord={() => {}} />
              <p className="mt-4 text-muted">Words stay tappable inside a sheet — the gloss opens above it.</p>
            </Sheet>
            <Dialog
              open={dialog}
              onClose={() => setDialog(false)}
              title="Leave this conversation?"
              description="What you have said so far is kept, and you can come back to it."
              footer={
                <>
                  <Button variant="ghost" onClick={() => setDialog(false)}>
                    Stay
                  </Button>
                  <Button onClick={() => setDialog(false)}>Leave</Button>
                </>
              }
            />
          </Demo>

          <Demo title="Tabs" note="For views of the same thing. Arrow keys move between tabs.">
            <Tabs value={tab} onValueChange={setTab}>
              <TabList label="Example tabs">
                <Tab value="one">Look up</Tab>
                <Tab value="two">My words</Tab>
                <Tab value="three" disabled>
                  Disabled
                </Tab>
              </TabList>
              <TabPanel value="one">
                <p className="text-muted">The first panel.</p>
              </TabPanel>
              <TabPanel value="two">
                <p className="text-muted">The second panel.</p>
              </TabPanel>
            </Tabs>
          </Demo>

          <Demo title="SegmentedControl" note="Two to five exclusive choices. A radio group underneath.">
            <SegmentedControl
              label="Range"
              value={segment}
              onChange={setSegment}
              options={[
                { value: 'week', label: 'Week' },
                { value: 'month', label: 'Month' },
                { value: 'all', label: 'All' },
              ]}
            />
            <div className="mt-4">
              <SegmentedControl
                label="Range, small and full width"
                size="sm"
                fullWidth
                value={segment}
                onChange={setSegment}
                options={[
                  { value: 'week', label: 'Week' },
                  { value: 'month', label: 'Month' },
                  { value: 'all', label: 'All' },
                ]}
              />
            </div>
          </Demo>

          <Demo title="TextField" wide>
            <div className="grid gap-5 sm:grid-cols-2">
              <TextField label="Email" type="email" placeholder="you@example.com" hint="Used only to sign in." />
              <TextField label="Search" hideLabel placeholder="Search the dictionary" leading={<Search className="size-5" />} />
              <TextField label="Password" type="password" defaultValue="short" error="Use at least 8 characters." />
              <TextField
                label={`Your answer in ${info.name}`}
                size="lg"
                lang={info.bcp47}
                dir="auto"
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder={sample.tokens.find((t) => t.isWord)?.surface}
                hint="Sized up for typing in the language you are learning."
              />
              <TextField label="A longer answer" multiline placeholder="Write two or three sentences." wrapperClassName="sm:col-span-2" />
            </div>
          </Demo>

          <Demo title="Switch">
            <div className="divide-y divide-line">
              <Switch label="Captions for audio" description="Shows the words of everything said aloud." checked={switches.a} onChange={(a) => setSwitches((s) => ({ ...s, a }))} />
              <Switch label="Readable spacing" checked={switches.b} onChange={(b) => setSwitches((s) => ({ ...s, b }))} />
              <Switch label="Unavailable here" checked={false} onChange={() => {}} disabled />
            </div>
          </Demo>

          <Demo title="Tag, RegisterTag, VarietyTag, FitnessTag & Chip" note="Tags are static labels. Chips can be toggled or removed.">
            <Row className="gap-2">
              <Tag>neutral</Tag>
              <Tag tone="primary">primary</Tag>
              <Tag tone="new">new</Tag>
              <Tag tone="known">got it</Tag>
              <Tag tone="correction">try again</Tag>
              <Tag tone="outline">outline</Tag>
            </Row>
            <Row className="mt-3 gap-2">
              {REGISTER_ORDER.map((register) => (
                <RegisterTag key={register} register={register} />
              ))}
            </Row>
            <Row className="mt-3 gap-2">
              <VarietyTag variety="msa" />
              <VarietyTag variety="egy" />
              <VarietyTag variety="es-MX" />
              <VarietyTag variety="fr-CA" />
            </Row>
            <Row className="mt-3 gap-2">
              <FitnessTag verdict="good" language="Spanish" />
              <FitnessTag verdict="marginal" language="Bengali" />
              <FitnessTag verdict="poor" language="Arabic" />
            </Row>
            <Row className="mt-4 gap-2">
              {Object.entries(chips).map(([key, selected]) => (
                <Chip key={key} selected={selected} onClick={() => setChips((c) => ({ ...c, [key]: !selected }))}>
                  {key}
                </Chip>
              ))}
              <Chip onRemove={() => toast({ title: 'Removed' })} removeLabel="Remove leche">
                leche
              </Chip>
            </Row>
          </Demo>

          <Demo title="Toast" note="Brief and non-blocking. Polite to screen readers.">
            <Row>
              <Button variant="secondary" size="sm" onClick={() => toast({ title: 'Saved for later', tone: 'info' })}>
                Info
              </Button>
              <Button variant="secondary" size="sm" onClick={() => toast({ title: 'Understood', description: 'One new word joins your reviews.', tone: 'success' })}>
                Got it
              </Button>
              <Button variant="secondary" size="sm" onClick={() => toast({ title: 'leche added to your words', tone: 'new', action: { label: 'Undo', onClick: () => {} } })}>
                New, with action
              </Button>
              <Button variant="secondary" size="sm" onClick={() => toast({ title: 'Nearly — check the ending', description: 'un café → una leche', tone: 'correction' })}>
                Correction
              </Button>
            </Row>
          </Demo>

          <Demo title="Banner" note="Inline messages. Terracotta informs; it never scolds." wide>
            <div className="grid gap-3 sm:grid-cols-2">
              <Banner tone="info" title="No model connected yet" action={<Button size="sm" variant="tonal">Connect a model</Button>}>
                Reviews and the dictionary work on their own.
              </Banner>
              <Banner tone="new" title="Three new words today" onDismiss={() => {}}>
                They will come back in what you read this week.
              </Banner>
              <Banner tone="success" title="You asked for what you wanted in a full sentence" />
              <Banner tone="correction" title="One thing to look at">
                <span {...langAttrs('es')}>“un leche”</span> → <strong {...langAttrs('es')}>una leche</strong>. Leche is feminine.
              </Banner>
              <Banner tone="offline">You’re offline. Reviews, script practice and the dictionary still work.</Banner>
            </div>
          </Demo>

          <Demo title="Skeleton, Spinner & ProgressRing">
            <div className="flex items-start gap-4">
              <Skeleton variant="circle" className="size-11" />
              <Skeleton lines={3} className="flex-1" />
            </div>
            <Row className="mt-6 gap-6 text-primary">
              <Spinner size="sm" />
              <Spinner />
              <Spinner size="lg" />
              <ProgressRing value={0.8} label="80% of the way to A2">
                <span className="text-sm font-semibold text-ink">80%</span>
              </ProgressRing>
              <ProgressRing value={0.35} label="35%" tone="moss" size={3} />
              <ProgressRing value={0.6} label="60%" tone="saffron" size={3} />
            </Row>
          </Demo>

          <Demo title="Avatar & Tooltip">
            <Row className="gap-4">
              <Avatar name="Ana Lima" size="lg" />
              <Avatar email="sam@example.com" />
              <Avatar size="sm" name="李 伟" />
              <Avatar />
              <Tooltip content="Shown on hover and on keyboard focus">
                <Button variant="secondary" size="sm">
                  Hover or focus me
                </Button>
              </Tooltip>
            </Row>
          </Demo>

          <Demo title="EmptyState" wide>
            <EmptyState title="No words yet" action={<Button variant="tonal">Read something</Button>}>
              Words arrive here from stories, from Lens and from anything you look up.
            </EmptyState>
          </Demo>
        </Group>

        {/* ───────────────────────────── Language components ───────────────────────────── */}
        <Group id="language" title="Language components" lead={`Samples in ${info.name}. Switch language at the top of the page.`}>
          <Demo
            title="TargetText — tap a word"
            note={
              <>
                Saffron underline: new. Dotted underline: has a note. Plain: known. One tab stop per sentence; arrows move between words.
              </>
            }
            wide
          >
            {info.romanization !== 'none' ? (
              <SegmentedControl
                className="mb-5"
                size="sm"
                label="Romanisation"
                value={romMode}
                onChange={setRomMode}
                options={[
                  { value: 'shown', label: 'Shown' },
                  { value: 'on-tap', label: 'On tap' },
                  { value: 'off', label: 'Off' },
                ]}
              />
            ) : null}
            <div className="flex flex-col gap-5">
              {SAMPLE_SENTENCES[lang].map((s, i) => {
                const key = `g${i}`;
                return (
                  <div key={key} className={cn('flex items-start gap-3', info.dir === 'rtl' && 'flex-row-reverse')}>
                    <AudioButton size="sm" variant="ghost" className="mt-1.5" state={speak.stateOf(key)} onPlay={() => speak.speak(s.text, lang, key)} onStop={speak.stop} label="Play this sentence" />
                    <TargetText
                      className="flex-1"
                      sentence={s}
                      lang={lang}
                      romanization={romMode}
                      translation="reveal"
                      speakingCharIndex={speak.activeKey === key ? speak.charIndex : null}
                      onAddWord={(token) => toast({ title: `${token.surface} added to your words`, tone: 'new' })}
                      onSpeakToken={(token) => speak.speak(token.surface, lang, `w${token.surface}`)}
                      variety={lang === 'ar' ? (i === 2 ? 'egy' : 'msa') : undefined}
                    />
                  </div>
                );
              })}
            </div>
          </Demo>

          <Demo title="TargetText — sizes">
            <div className="flex flex-col gap-3">
              {(['sm', 'md', 'lg', 'xl'] as const).map((size) => (
                <div key={size}>
                  <p className="eyebrow">{size}</p>
                  <TargetText sentence={{ ...second, tokens: second.tokens.slice(0, lang === 'zh' ? 4 : 5) }} lang={lang} size={size} romanization="off" interactive={false} />
                </div>
              ))}
            </div>
          </Demo>

          <Demo title="TargetText — the word being spoken" note="Pass speakingIndex, or the character index from the speech service.">
            <TargetText sentence={sample} lang={lang} romanization={info.romanization === 'none' ? 'off' : 'shown'} speakingIndex={sample.tokens.findIndex((t) => t.isNew)} interactive={false} />
            <div className="mt-5 border-t border-line pt-4">
              <p className="eyebrow mb-1">Centred, with its meaning shown</p>
              <TargetText sentence={sample} lang={lang} size="lg" align="center" romanization="off" translation="shown" interactive={false} />
            </div>
          </Demo>

          <Demo title="AudioButton" note="idle · loading · playing. Press the first one to cycle.">
            <Row className="gap-4">
              <AudioButton
                state={audio}
                onPlay={() => {
                  setAudio('loading');
                  setTimeout(() => setAudio('playing'), 700);
                  setTimeout(() => setAudio('idle'), 3200);
                }}
                onStop={() => setAudio('idle')}
              />
              <AudioButton state="idle" onPlay={() => {}} variant="ghost" />
              <AudioButton state="loading" onPlay={() => {}} />
              <AudioButton state="playing" onPlay={() => {}} />
              <AudioButton state="playing" onPlay={() => {}} variant="primary" size="lg" />
              <AudioButton state="idle" onPlay={() => {}} text="Listen" />
              <AudioButton state="idle" onPlay={() => {}} size="sm" variant="ghost" />
            </Row>
          </Demo>

          <Demo title="MicButton" note="idle → listening (the ring follows the voice) → processing. Typing is always one tap away." wide>
            <div className="grid gap-6 sm:grid-cols-4">
              <MicButton
                state={mic}
                level={level}
                onStart={() => setMic('listening')}
                onStop={() => setMic('processing')}
                onTypeInstead={() => {
                  setMic('idle');
                  toast({ title: 'A text field would open here' });
                }}
              />
              <MicButton state="listening" level={0.7} onStart={() => {}} onStop={() => {}} onTypeInstead={() => {}} size="md" />
              <MicButton state="processing" onStart={() => {}} onStop={() => {}} onTypeInstead={() => {}} size="md" />
              <MicButton state="idle" unavailable unavailableReason="The microphone is off in your settings." onStart={() => {}} onStop={() => {}} onTypeInstead={() => {}} />
            </div>
          </Demo>

          <Demo title="ImageFigure" note="Every image carries its caption and credit. This one is a drawn stand-in.">
            <ImageFigure image={SAMPLE_IMAGE} src={SAMPLE_IMAGE_SRC} aspect="16/9" />
          </Demo>

          <Demo title="LevelBadge & ProvenanceNote">
            <Row className="gap-2">
              <LevelBadge level="pre-A1" />
              {CEFR_LEVELS.map((level) => (
                <LevelBadge key={level} level={level} />
              ))}
            </Row>
            <Row className="mt-3 gap-2">
              <LevelBadge level="A1" progress={0.8} showName />
              <LevelBadge level="B1" size="sm" />
              <LevelBadge level="B2" size="sm" progress={0.3} />
            </Row>
            <div className="mt-5 flex flex-col gap-2 border-t border-line pt-4">
              <ProvenanceNote asOf="2026-11-18" sources={SAMPLE_SLANG.sources} />
              <ProvenanceNote asOf="2026-11" sources={['https://example.org/a', 'https://example.org/b', 'https://example.org/c']} />
              <ProvenanceNote asOf="2026-12-01" />
            </div>
          </Demo>
        </Group>

        {/* ───────────────────────────── Patterns ───────────────────────────── */}
        <Group id="patterns" title="Patterns" lead="The pieces that make the product feel like one continuous process.">
          <Demo title="FluencyChart" note="The thread, a band for how sure we are, a marker at the highest point, a guide at each level, and days without a measurement drawn flat, dotted and shaded: the estimate moves only when the learner is scored. Scrub with pointer or arrow keys." wide>
            <FluencyChart history={history} />
          </Demo>

          <Demo title="FluencyChart — first days">
            <FluencyChart history={history.slice(0, 1)} />
            <div className="mt-4">
              <FluencyChart history={history.slice(0, 9)} height={170} table={false} />
            </div>
          </Demo>

          <Demo title="FluencySpark" note="For summaries. Decorative — put the number in text beside it.">
            <div className="flex items-center gap-5">
              <span className="numeral text-4xl text-ink">180</span>
              <FluencySpark history={history} />
              <FluencySpark history={history.slice(0, 40)} width={90} height={30} />
            </div>
          </Demo>

          <Demo title="StrandBalance" note="Not a pie chart and not a score. The centre mark is that strand’s aim; here focused study is allowed more, as in the first weeks.">
            <StrandBalance balance={{ ...SAMPLE_STRANDS, target: { input: 0.2, output: 0.2, language: 0.4, fluency: 0.2 } }} />
          </Demo>

          <Demo title="StrandBalance — compact, and empty">
            <StrandBalance balance={SAMPLE_STRANDS} variant="compact" />
            <div className="mt-5 border-t border-line pt-4">
              <StrandBalance balance={{ ms: { input: 0, output: 0, language: 0, fluency: 0 }, share: { input: 0, output: 0, language: 0, fluency: 0 }, mostNeeded: 'input' }} />
            </div>
          </Demo>

          <Demo title="Stream & StreamCard" note="done · active · upcoming. The thread runs through all of them; nothing says “lesson complete”." wide>
            <Stream label="Example stream">
              <StreamCard state="done" kind="Review" summary="12 words, 10 recalled first time" minutes={3} />
              <StreamCard
                kind="Story"
                reason="Balancing listening and reading"
                strand="input"
                minutes={4}
                title="At the counter"
                actions={
                  <>
                    <Button variant="ghost">Not now</Button>
                    <Button trailing={<ArrowRight className="size-5" />}>Continue</Button>
                  </>
                }
              >
                <TargetText sentence={sample} lang={lang} romanization={info.romanization === 'none' ? 'off' : 'shown'} translation="reveal" onAddWord={() => {}} />
              </StreamCard>
              <StreamCard state="upcoming" kind="Conversation" reason="Your turn to speak next" />
            </Stream>
          </Demo>

          <Demo title="Slang, with its date and sources" note="Only from the vetted store, always dated.">
            <Row className="mb-2 gap-2">
              <RegisterTag register={SAMPLE_SLANG.register} />
              <VarietyTag variety="es-MX" />
            </Row>
            <TargetText sentence={sentence('es', SAMPLE_SLANG.meaning, ['¡', ['Qué', 'what; how'], ' ', ['padre', 'father — here: great', { state: 'new' }], '!'])} lang="es" size="lg" translation="shown" />
            <p className="mt-3 text-sm text-muted">{SAMPLE_SLANG.usage}</p>
            <ProvenanceNote className="mt-3" asOf={SAMPLE_SLANG.asOf} sources={SAMPLE_SLANG.sources} />
          </Demo>

          <Demo title="A culture note" note="Image and claim from the same country; the claim is sourced.">
            <ImageFigure image={SAMPLE_IMAGE} src={SAMPLE_IMAGE_SRC} aspect="16/9" hideCaption />
            <h4 className="display mt-4 text-xl text-ink">{SAMPLE_CULTURE.title}</h4>
            <p className="mt-1 text-ink">{SAMPLE_CULTURE.en}</p>
            <ProvenanceNote className="mt-3" asOf={SAMPLE_CULTURE.asOf} sources={SAMPLE_CULTURE.sources} />
          </Demo>

          <Demo title="A correction" note="Terracotta, with what was said, the fix, a short note and a way to try again." wide>
            <div className="rounded-lg bg-terra-soft p-4">
              <p className="eyebrow !text-terra-ink">One thing to look at</p>
              <p className="mt-2 flex flex-wrap items-baseline gap-x-3">
                <span className="tl tl-sm text-muted line-through decoration-terra" {...langAttrs('es')}>
                  Quiero un leche
                </span>
                <span aria-hidden="true" className="text-muted">
                  →
                </span>
                <span className="sr-only">should be</span>
                <strong className="tl tl-md font-medium" {...langAttrs('es')}>
                  Quiero una leche
                </strong>
              </p>
              <p className="mt-1 text-ink">Leche is feminine, so it takes “una”.</p>
              <Button className="mt-3" size="sm" variant="secondary">
                Say it again
              </Button>
            </div>
          </Demo>
        </Group>
      </main>
    </div>
  );
}
