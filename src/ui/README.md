# Design system — guide for screen builders

Everything visual in the app comes from here. Screens are assembled from these pieces; they do
not invent new colours, type sizes or controls. Open **`/__gallery`** while you work: it shows
every component in every state, with live theme / contrast / text-size / language switches.

```
src/ui/        the design system (pure presentation; no services)        import from '@/ui'
src/app/       shell, routes, services seam, PWA                         your screens live here
```

## 1. The idea

Calm, warm, editorial — a well-made book and a good notebook, not a game. **No mascots,
confetti, XP, hearts, flames, streak-loss or leaderboards** (product rule 12). One clear action
per screen. Generous space. Copy is plain, warm and short: no exclamation marks, no guilt.

The motif is **one continuous thread**: the mark, the fluency chart, the line that runs through
the learning stream. Use it sparingly. Never add a "lesson complete" wall — finished activities
fold into a line and the next one follows.

**Target-language text is the hero.** It is larger than the interface around it, set in a font
for its script, and always carries the right `lang` and `dir`.

## 2. Mount a screen

1. Create `src/app/routes/<Name>.tsx` with a **default export**.
2. Wrap its content in `<Page title="…">` (`src/app/shell/Page.tsx`). `Page` sets the `<h1>`,
   the document title, the phone/desktop padding and the room for the tab bar.
3. Add one line to `src/app/router.tsx` (inside the `AppShell` group for the four destinations
   and their sub-screens; beside it for full-screen flows). Routes are code-split automatically.

```tsx
import { Button, StreamCard, Stream, TargetText } from '@/ui';
import { useServices } from '../services';
import { useActiveLang, useSpeak } from '../hooks';
import { Page } from '../shell/Page';

export default function Example() {
  const { engine, tutor } = useServices();          // contract interfaces only
  const { lang, info } = useActiveLang();
  return (
    <Page title="Learn" hideTitle aside={<Summary />} asideOnPhone="hidden">
      <Stream>…</Stream>
    </Page>
  );
}
```

`Page` props: `title`, `hideTitle`, `hideTitleOnPhone`, `eyebrow`, `lead`, `hideLeadOnPhone`, `actions`, `aside`
(second column from 900 px), `asideOnPhone` (`below` | `above` | `hidden`), `width="reading"`
(narrow single column for forms and settings). `Section` groups content under an `<h2>`.

**Services**: `useServices()` returns `{ engine, tutor, content, tools, events, sync, auth,
models, speech }` — the contract interfaces. Never import another team's module. Ready-made
hooks in `src/app/hooks.ts`: `useActiveLang()`, `useAccount()`, `useSyncStatus()`,
`useModelConnections()`, `useSpeechStatus(lang)`, `useSpeak()`, `useOnline()`.
In tests wrap with `<ServicesProvider services={createSampleServices()}>` (from `src/app/sample/services`; it is not
re-exported by `services.tsx`, so the sample stays out of the main bundle).

Layout: mobile-first (360–430 px). Tab bar on phones; a compact rail from 900 px (`desk:`),
a labelled rail and wider columns from 1180 px (`wide:`). Put the primary action where the thumb
is: last in a `StreamCard`'s `actions`, or in a bar pinned above the tab bar. Respect safe areas
with `pt-safe`, `pb-safe`, `px-safe` or `var(--safe-bottom)`.

## 3. Tokens — use these names, nothing else

Tailwind's default palette is removed. Colours are semantic and switch with the theme.

| Utility (`bg-` / `text-` / `border-`) | Use for |
| --- | --- |
| `paper` · `surface` · `raised` · `sunken` | the page · cards · sheets and popovers · wells and quiet fills |
| `ink` · `muted` · `subtle` · `inverse` | text · secondary text and romanisation · captions · text on `ink` |
| `line` · `line-strong` | hairlines (decorative) · control outlines (3:1) |
| `primary` · `primary-hover` · `on-primary` · `primary-soft` · `primary-ink` | actions. Solid fill takes `on-primary`; the soft tint takes `primary-ink` |
| `saffron` · `on-saffron` · `saffron-soft` · `saffron-ink` · `saffron-mark` | emphasis and **new** items. `saffron-mark` for lines/dots that carry meaning |
| `moss` · `on-moss` · `moss-soft` · `moss-ink` | **got it** |
| `terra` · `on-terra` · `terra-soft` · `terra-ink` | **corrections** — informative, never punitive. There is no alarm red |
| `thread` | the chart / stream thread colour |
| `viewfinder` · `on-viewfinder` · `on-viewfinder-muted` | the camera frame (dark in every theme) |
| `focus` | focus ring (applied globally; do not restyle focus) |

Rule of thumb: **soft background + matching `-ink` text**, or **solid fill + matching `on-`
text**. Never put `saffron` / `moss` / `terra` text straight on paper — use the `-ink` shade.
State is never colour alone: pair it with an icon, a word or a shape.

- **Type** — `text-xs` 13 · `text-sm` 14 · `text-base` 16 · `text-lg` 18 · `text-xl` 22 ·
  `text-2xl` 28 · `text-3xl` 36 · `text-4xl` 48 · `text-score` 76 (all rem, so they follow the
  text-size setting). Headings and `.display` use Fraunces; `.numeral` for score numerals;
  `.eyebrow` for small caps labels. Interface text is the system UI font.
- **Target-language text** — `class="tl tl-sm|tl-md|tl-lg|tl-xl"` plus `{...langAttrs(lang)}`.
  Prefer `<TargetText>`; use the classes only for single words (a headword, a list row).
- **Radius** — `rounded-sm` 8 · `-md` 12 · `-lg` 16 · `-xl` 24 (cards, sheets) · `-2xl` 32 ·
  `-full` (buttons, chips).
- **Elevation** — `shadow-sm` (cards) · `shadow-md` (raised) · `shadow-lg` (sheets, popovers).
- **Motion** — `duration-150/200`, `ease-soft` (arriving), `ease-move` (travelling); CSS vars
  `--dur-fast|base|slow`. Reduced motion is handled globally: CSS animations/transitions are
  cut, and `motion` components are told to stand down by `A11yProvider`. For JS-driven motion
  check `useResolvedA11y().motion`. Variants: `motion-ok:` / `motion-off:`.
- **Layout vars** — `--tap` (44 px), `--page-gutter`, `--tabbar-h`, `--rail-w`, `--safe-*`.
- **Variants** — `desk:` ≥ 900 px · `wide:` ≥ 1180 px · `dark:` · `hc:` (high contrast) · `rtl:`.

Do not hard-code hex values or px font sizes in screens.

## 4. Components (all from `@/ui`)

**Primitives** — `Button` (`primary | secondary | tonal | ghost | caution`, sizes, `loading`,
`leading`/`trailing`), `buttonClasses()` (to style a `<Link>`), `IconButton` (needs `label`),
`Card`, `Sheet` / `Dialog` (native `<dialog>`), `Tabs` + `TabList` + `Tab` + `TabPanel`,
`SegmentedControl`, `TextField`, `Switch`, `Chip`, `Tag`, `RegisterTag`, `VarietyTag`,
`FitnessTag` (model check verdict per language),
`ToastProvider` / `useToast()`, `Skeleton`, `ProgressRing`, `Spinner`, `EmptyState`, `Avatar`,
`Tooltip`, `Banner`.

**Language** — `TargetText`, `AudioButton`, `MicButton`, `ImageFigure`, `ProvenanceNote`,
`LevelBadge`, `FluencyChart`, `FluencySpark`, `StrandBalance`, `Stream` + `StreamCard`,
`ThreadMark`; helpers `langAttrs`, `romanAttrs`, `hasRomanization`, `tokenIndexAtChar`.

**Accessibility** — `useA11y()`, `useA11yPref(key)`, `useResolvedA11y()`, `A11Y_OPTIONS`.

### TargetText

```tsx
<TargetText
  sentence={sentence}                        // contracts: Sentence with TextToken[]
  lang={lang}
  romanization={plan.constraints.romanization}   // 'shown' | 'on-tap' | 'off'
  translation="reveal"                       // 'hidden' (default) | 'reveal' | 'shown'
  onLookup={(token) => …}                    // a gloss was opened → record the lookup
  onAddWord={(token) => …}                   // "Add to my words"
  isSaved={(token) => …}
  onSpeakToken={(token) => …}
  speakingCharIndex={speak.charIndex}        // highlights the word being spoken
/>
```

- Words are buttons: tap → gloss popover (romanisation, meaning, "Add to my words"). One tab
  stop per sentence; arrow keys move between words; Escape closes and returns focus.
- Token states come from the token: `isNew` (saffron underline) · unknown with a gloss (dotted
  underline) · `known` (plain).
- Romanisation sits beneath each word. The setting "Always show romanisation" overrides the
  mode; `tokenRomanization` fades it word by word. Spanish, French and Portuguese never show it.
- **Never show a translation before the learner has tried** — keep `translation` at `hidden`
  or `reveal` until then, and treat `onRevealTranslation` / `onLookup` as assistance.
- Arabic is right-to-left inside the left-to-right interface; the component handles it. If you
  render target text yourself, spread `langAttrs(lang)` on the element — every time.

### Audio and microphone

`AudioButton` and `MicButton` are presentational. Wire audio with `useSpeak()`:

```tsx
const speak = useSpeak();
<AudioButton state={speak.stateOf('s1')} onPlay={() => speak.speak(text, lang, 's1')} onStop={speak.stop} />
```

`MicButton` always shows "Type instead" — speech never gates progress. Its stop button is
named "Stop"; pass `stopLabel` only where stopping really does more. Pass `unavailable` when
`useA11yPref('noMic')` is on or `useSpeechStatus(lang)?.canListen` is false. When
`useA11yPref('noAudio')` is on, show the text instead of requiring listening; when `captions` is
on, show the words of everything spoken.

### Stream

```tsx
<Stream>
  <StreamCard state="done" kind="Review" summary="12 words, 10 recalled first time" minutes={3} />
  <StreamCard kind="Story" strand="input" reason={plan.reason} minutes={plan.estMinutes} title="…"
              actions={<><Button variant="ghost">Not now</Button><Button>Continue</Button></>}>
    …one activity…
  </StreamCard>
  <StreamCard state="upcoming" />   {/* being prepared */}
</Stream>
```

### Fluency, strands, images, provenance

- `FluencyChart history={state.fluency.history} peak={state.fluency.peak}` — the hero. Pass the whole
  history and choose the days with `range={{ from, to }}`. The estimate moves only on days the learner
  was scored (`measured`); every other day carries the last value forward and is drawn that way — flat,
  lighter and dotted, shaded when three or more days run together. It marks the all-time high and draws
  its own key. The line falls as well as rises: never celebrate a rise or hide a dip, and never describe
  an unmeasured stretch as a loss. It already provides the text
  summary, a keyboard/touch scrubber and a table. Put the number beside it with
  `class="numeral text-score"`. The score is never tied to time-on-app; do not imply it is.
- `StrandBalance balance={state.strands}` (centre mark = `balance.target` for that strand; `variant="compact"` for summaries) — a balance,
  not a score; nothing turns red.
- `ImageFigure image={asset}` — every image shows its caption and credit. Only attach an image
  to content from the same country.
- `ProvenanceNote asOf sources` — required under every slang entry and cultural claim.
- `RegisterTag` / `VarietyTag` — label anything that is not neutral standard speech; every
  Arabic item carries its variety.

### Installing and updating (PWA)

The shell already handles the service worker, the "new version" prompt, the offline banner and
the install coach. One thing is yours: call `nudgeInstall()` (`src/app/pwa/install`) at a
natural pause — after an activity is finished, never during one. It decides for itself whether
this is a considerate moment (not on a first visit, not within a month of "Not now", not once
installed). `/api/` is never cached; `/packs/` and `/media/` are, with size limits.

## 5. Accessibility is not optional

- Targets ≥ 44 px (`min-h-11`), or `tap-area` on smaller controls. Visible focus everywhere.
- Every control has a name; icons are `aria-hidden`; state changes are announced (`role="status"`).
- Settings come from `A11yPrefs` and apply app-wide through `<html>` attributes: text size
  1–1.5× (root font size — so size things in rem), theme, contrast, motion, readable spacing.
  Check your screen at 150 % on a 390 px phone and in high contrast before calling it done.
- Readable spacing never letter-spaces Arabic, Devanagari or Bengali (it would break the joins).
- Settings stay as they are: language, model, your data, account (only when a server
  offers sync), accessibility, about and privacy. No learning settings.

### Contrast (WCAG 2.2, computed by `styles/contrast.test.ts` from `tokens.css`)

| Pair | Light | Dark | HC light | HC dark |
| --- | --- | --- | --- | --- |
| ink on paper | 16.1 | 15.8 | 21.0 | 21.0 |
| ink on surface | 16.9 | 14.5 | 21.0 | 19.8 |
| muted on paper / surface | 6.9 / 7.3 | 9.0 / 8.3 | 14.1 | 15.4 / 14.5 |
| subtle on paper / sunken | 5.2 / 4.7 | 6.6 / 7.0 | 11.3 / 9.9 | 12.8 |
| on-primary on primary | 7.5 | 8.9 | 11.9 | 14.3 |
| primary-ink on paper / primary-soft | 8.1 / 7.2 | 10.4 / 7.7 | 11.9 / 10.2 | 15.2 / 10.9 |
| saffron-ink on paper / saffron-soft | 6.4 / 5.8 | 10.7 / 8.0 | 10.1 / 9.0 | 14.6 / 10.4 |
| moss-ink on paper / moss-soft | 6.9 / 6.2 | 10.5 / 8.0 | 10.7 / 9.3 | 14.9 / 10.8 |
| terra-ink on paper / terra-soft | 6.4 / 5.5 | 8.9 / 7.2 | 9.4 / 8.0 | 12.6 / 9.6 |
| on-saffron on saffron | 8.0 | 9.4 | 9.7 | 13.9 |
| on-moss on moss · on-terra on terra | 4.6 · 4.6 | 8.9 · 7.1 | 7.4 · 7.6 | 13.8 · 11.7 |
| line-strong on paper (control outline) | 3.4 | 4.2 | 21.0 | 21.0 |
| saffron-mark on paper (graphic) | 3.8 | 10.0 | 6.2 | 13.9 |
| chart thread / peak on surface (graphic) | 4.5 / 3.5 | 5.9 / 5.9 | 6.4 / 6.2 | 10.9 / 13.1 |

Text meets AA (4.5:1) everywhere and AAA (7:1) in both high-contrast sets; graphics and control
outlines meet 3:1. The chart colours also pass the dataviz palette checks (lightness band,
chroma floor, colour-vision separation) in light and dark.

## 6. Files

```
styles/tokens.css      colour sets, fonts, layout vars          styles/theme.css   Tailwind @theme mapping
styles/base.css        elements, focus, motion, spacing modes   styles/components.css   .tl, sheet, stream, chart
primitives/  language/  a11y/  brand/                           sample/data.ts     typed sample data
```

Adding a component: build it in `primitives/` or `language/`, export it from that folder's
`index.ts`, add a demo to `src/app/routes/Gallery.tsx`, and a test next to it.

Keep `zod` out of the first chunk: import runtime values from the specific contract file
(`@/contracts/languages`, `@/contracts/learner`), and use `import type` from `@/contracts`.
