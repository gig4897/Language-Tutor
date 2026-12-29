/**
 * The accessibility controls — the only settings in the app besides language, model and
 * data. They apply everywhere at once, are kept on this device so the app opens the right way,
 * and are written to the learner's profile so they follow them to their other devices when
 * those are kept in step by their own server (profile-sync.ts).
 */
import { Monitor, Moon, Sun } from 'lucide-react';
import type { ReactNode } from 'react';
import { A11Y_OPTIONS, Card, SegmentedControl, Switch, useA11y } from '@/ui';

/** Full width on phones (so four options fit at 150 % text), compact beside the label from 640 px. */
const SEGMENTS = 'sm:w-auto [&>button]:px-0 sm:[&>button]:px-3.5';

export function A11ySettings() {
  const { prefs, set } = useA11y();
  return (
    <Card className="flex flex-col divide-y divide-line [&>*]:py-4 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
      <SettingRow label="Text size" hint="Scales all text and controls.">
        <SegmentedControl
          fullWidth
          className={SEGMENTS}
          label="Text size"
          value={prefs.textScale}
          onChange={(value) => set('textScale', value)}
          options={A11Y_OPTIONS.textScale.map((scale) => ({ value: scale, label: `${Math.round(scale * 100)}%`, ariaLabel: `${Math.round(scale * 100)} percent` }))}
        />
      </SettingRow>
      <SettingRow label="Appearance">
        <SegmentedControl
          fullWidth
          className={`${SEGMENTS} max-sm:[&_svg]:hidden`}
          label="Appearance"
          value={prefs.theme}
          onChange={(value) => set('theme', value)}
          options={[
            { value: 'system', label: 'Auto', icon: <Monitor className="size-4" />, ariaLabel: 'Follow this device' },
            { value: 'light', label: 'Light', icon: <Sun className="size-4" /> },
            { value: 'dark', label: 'Dark', icon: <Moon className="size-4" /> },
          ]}
        />
      </SettingRow>
      <Switch
        label="Higher contrast"
        description="Stronger text and outlines. When off, this follows your device."
        checked={prefs.contrast === 'high'}
        onChange={(on) => set('contrast', on ? 'high' : 'system')}
      />
      <Switch
        label="Reduce motion"
        description="Turns off movement and transitions. When off, this follows your device."
        checked={prefs.motion === 'reduced'}
        onChange={(on) => set('motion', on ? 'reduced' : 'system')}
      />
      <Switch label="Readable spacing" description="More room between letters, words and lines." checked={prefs.readableSpacing} onChange={(on) => set('readableSpacing', on)} />
      <SettingRow label="Speech speed" hint="How fast the tutor’s voice speaks.">
        <SegmentedControl
          fullWidth
          className={SEGMENTS}
          label="Speech speed"
          value={prefs.speechRate}
          onChange={(value) => set('speechRate', value)}
          options={[
            { value: 0.75, label: 'Slower' },
            { value: 0.9, label: 'Slow' },
            { value: 1, label: 'Natural' },
          ]}
        />
      </SettingRow>
      <Switch
        label="Always show romanisation"
        description="Keeps pinyin or transliteration under every word instead of fading it out as you learn."
        checked={prefs.alwaysRomanize}
        onChange={(on) => set('alwaysRomanize', on)}
      />
      <Switch label="Captions for audio" description="Shows the words of everything the tutor says aloud." checked={prefs.captions} onChange={(on) => set('captions', on)} />
      <Switch label="Type instead of speaking" description="Never asks for the microphone. Speaking tasks accept typing." checked={prefs.noMic} onChange={(on) => set('noMic', on)} />
      <Switch label="Read instead of listening" description="Never requires audio. Listening tasks show their text." checked={prefs.noAudio} onChange={(on) => set('noAudio', on)} />
    </Card>
  );
}

function SettingRow({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5">
      <div className="min-w-0">
        <p className="font-medium text-ink">{label}</p>
        {hint ? <p className="text-sm text-muted">{hint}</p> : null}
      </div>
      {children}
    </div>
  );
}
