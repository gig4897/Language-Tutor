/** Builds a language's audio manifest from the clips that passed. Pure. */
import { zAudioManifest, type AudioManifest } from '../../../src/contracts/content';
import type { LangCode } from '../../../src/contracts/languages';
import { PROVIDER, type VoiceConfig } from './config';

export const AUDIO_LICENSE =
  'Not open-licensed. ElevenLabs output, distributed under the ElevenLabs Terms of Service and Prohibited Use Policy; not covered by the project\'s AGPL-3.0 or CC BY-SA 4.0 licences. See /audio/NOTICE.md.';
export const AUDIO_NOTE = 'Machine-generated speech. Every clip was checked by speech recognition, not by a human listener.';

export interface ShippedFile {
  key: string;
  voice: number;
  file: string;
  bytes: number;
  /** Characters sent to make this file. */
  characters: number;
}

export interface ManifestInput {
  lang: LangCode;
  version: string;
  generatedAt: string;
  model: string;
  voices: readonly VoiceConfig[];
  files: readonly ShippedFile[];
}

export function buildManifest(input: ManifestInput): AudioManifest {
  const clips: Record<string, Array<string | null>> = {};
  let bytes = 0;
  let characters = 0;
  const sorted = [...input.files].sort((x, y) => x.key.localeCompare(y.key) || x.voice - y.voice);
  for (const file of sorted) {
    if (file.voice < 0 || file.voice >= input.voices.length) throw new Error(`Clip ${file.file} names voice ${file.voice}, which is not in the voice list.`);
    const row = (clips[file.key] ??= input.voices.map(() => null));
    if (row[file.voice]) throw new Error(`Two files for clip ${file.key} in voice ${file.voice}.`);
    row[file.voice] = file.file;
    bytes += file.bytes;
    characters += file.characters;
  }
  return zAudioManifest.parse({
    lang: input.lang,
    version: input.version,
    generatedAt: input.generatedAt,
    source: { provider: PROVIDER, model: input.model, license: AUDIO_LICENSE, note: AUDIO_NOTE },
    voices: input.voices.map((voice) => ({
      id: voice.id,
      name: voice.name,
      gender: voice.gender,
      accent: voice.accent,
      ...(voice.variety ? { variety: voice.variety } : {}),
    })),
    clips,
    stats: { clips: Object.keys(clips).length, files: sorted.length, bytes, characters },
  });
}
