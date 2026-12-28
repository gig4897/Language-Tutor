/**
 * The plan every script works from: the content at `CONTENT_COMMIT`, planned with the knowledge
 * of what is already recorded (the take cache, and the published manifests for a checkout that
 * has no cache), and with the closed categories closed. Also the plan of the round before, and
 * the difference between the two.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LangCode } from '../../../src/contracts/languages';
import { AUDIO_CONFIG, CACHE_DIR, NO_NEW_RECORDING, OUT_DIR } from './config';
import { loadAuthored, readerAt, RECORDED_COMMIT } from './content';
import { planDelta, type LanguageDelta } from './delta';
import { planLanguage, type AuthoredAudioInput, type LanguagePlan } from './plan';

const CLIP_FILE = /^([0-9a-z]+)-(\d+)\.mp3$/;

/** Clip key → voices that have a recording: takes in the cache, and files a manifest lists. */
export function recordedVoices(lang: LangCode, options: { cacheDir?: string; outDir?: string } = {}): Map<string, number[]> {
  const voices = new Map<string, Set<number>>();
  const note = (key: string, voice: number) => voices.set(key, (voices.get(key) ?? new Set<number>()).add(voice));
  const takes = join(options.cacheDir ?? CACHE_DIR, 'clips', lang);
  if (existsSync(takes))
    for (const name of readdirSync(takes)) {
      const match = CLIP_FILE.exec(name);
      if (match) note(match[1] as string, Number(match[2]));
    }
  const manifest = join(options.outDir ?? OUT_DIR, lang, 'manifest.json');
  if (existsSync(manifest)) {
    const { clips } = JSON.parse(readFileSync(manifest, 'utf8')) as { clips?: Record<string, Array<string | null>> };
    for (const [key, files] of Object.entries(clips ?? {})) files.forEach((file, voice) => file && note(key, voice));
  }
  return new Map([...voices].map(([key, set]) => [key, [...set].sort((x, y) => x - y)]));
}

export interface Planned {
  input: AuthoredAudioInput;
  plan: LanguagePlan;
}

/** The plan for the content at `CONTENT_COMMIT`. */
export function currentPlan(lang: LangCode, options: { cacheDir?: string; outDir?: string } = {}): Planned {
  const recorded = recordedVoices(lang, options);
  const input = loadAuthored(lang);
  return { input, plan: planLanguage(lang, input, AUDIO_CONFIG[lang].voices, { recorded: (key) => recorded.get(key), noNew: NO_NEW_RECORDING }) };
}

/** The plan the round before was recorded from (the content at `RECORDED_COMMIT`), as it was planned then. */
export function recordedPlan(lang: LangCode): Planned {
  const input = loadAuthored(lang, readerAt(RECORDED_COMMIT));
  return { input, plan: planLanguage(lang, input, AUDIO_CONFIG[lang].voices) };
}

/** What this round adds to, and takes away from, the round before. */
export function currentDelta(lang: LangCode, options: { cacheDir?: string; outDir?: string } = {}): LanguageDelta & { plan: LanguagePlan } {
  const now = currentPlan(lang, options);
  return { ...planDelta(recordedPlan(lang), now, NO_NEW_RECORDING), plan: now.plan };
}
