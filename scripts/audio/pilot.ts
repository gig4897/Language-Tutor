/**
 * The pilot: a few hard isolated words and one phrase per language, in each candidate model, to
 * choose the model and settings on evidence before any bulk run. At most PILOT_CAP characters.
 *
 *   NODE_USE_ENV_PROXY=1 pnpm exec tsx scripts/audio/pilot.ts --models eleven_v3,eleven_multilingual_v2 [--langs zh,hi] [--voices 0,1,2] [--tag bare]
 *                        [--stability 0.75] [--prev "…"] [--next "…"] [--suffix "."] [--dry]
 *
 * Every clip is kept under .cache/audio/pilot/ with its transcript and measurements, and the
 * table printed at the end is what README.md's "What the pilot showed" was written from.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { audioKey } from '../../src/contracts/dict-key';
import { LANG_CODES, type LangCode } from '../../src/contracts/languages';
import { AUDIO_CONFIG, CACHE_DIR, CHARACTER_CAP, CONCURRENCY, LEDGER_FILE, PILOT_CAP } from './lib/config';
import { pool, STT_LANGUAGE, synthesize, transcribe, withRetries } from './lib/elevenlabs';
import { countCharacters, Ledger } from './lib/ledger';
import { measureFile } from './lib/media';

const PILOT: Record<LangCode, { words: string[]; phrase: string; egyPhrase?: string }> = {
  zh: { words: ['麻', '马', '四', '是', '两'], phrase: '谢谢你。' },
  hi: { words: ['दाल', 'डाल', 'है', 'हैं'], phrase: 'आप कैसे हैं?' },
  es: { words: ['pero', 'perro', 'no', 'come'], phrase: '¿Cómo estás?' },
  ar: { words: ['كَلْب', 'قَلْب', 'تِين', 'طِين'], phrase: 'أَيْنَ المَحَطَّةُ؟' },
  fr: { words: ['tu', 'tout', 'vent', 'vin'], phrase: 'Bonjour !' },
  bn: { words: ['কাল', 'খাল', 'দান', 'ডান'], phrase: 'আমি যাব।' },
  pt: { words: ['pau', 'pão', 'avó', 'avô'], phrase: 'Eu moro aqui.' },
};

/** Models that cannot speak a language at all (ElevenLabs model list, 2026-12-28). */
const UNSUPPORTED: Record<string, LangCode[]> = {
  eleven_multilingual_v2: ['bn'],
  eleven_flash_v2_5: ['bn'],
  eleven_turbo_v2_5: ['bn'],
};

function arg(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

interface Row {
  model: string;
  lang: LangCode;
  voice: number;
  tag: string;
  text: string;
  sent: string;
  file: string;
  credits: number;
  transcript: string;
  sttLang: string | null;
  durationMs: number;
  leadMs: number;
  trailMs: number;
  speechMs: number;
  firstWordStart: number | null;
}

async function main(): Promise<void> {
  const models = (arg('models') ?? 'eleven_v3').split(',');
  const langs = (arg('langs')?.split(',') ?? [...LANG_CODES]) as LangCode[];
  const voices = (arg('voices') ?? '0').split(',').map(Number);
  const tag = arg('tag') ?? 'bare';
  const stability = Number(arg('stability') ?? AUDIO_CONFIG.zh.settings.stability);
  const prev = arg('prev');
  const next = arg('next');
  const suffix = arg('suffix') ?? '';
  const only = arg('only'); // 'words' | 'phrase'
  const dry = process.argv.includes('--dry');
  const sttModel = arg('stt') ?? 'scribe_v2';

  const ledger = new Ledger(LEDGER_FILE, { cap: CHARACTER_CAP, purposeCaps: { pilot: PILOT_CAP } });
  const dir = join(CACHE_DIR, 'pilot');
  const resultsFile = join(dir, 'results.json');
  const results: Row[] = existsSync(resultsFile) ? (JSON.parse(readFileSync(resultsFile, 'utf8')) as Row[]) : [];

  const jobs: Array<{ model: string; lang: LangCode; voice: number; text: string }> = [];
  for (const model of models)
    for (const lang of langs) {
      if (UNSUPPORTED[model]?.includes(lang)) continue;
      const set = PILOT[lang];
      const custom = arg('texts')?.split('|');
      const texts = custom ?? (only === 'words' ? set.words : only === 'phrase' ? [set.phrase] : [...set.words, set.phrase]);
      for (const voice of voices) for (const text of texts) jobs.push({ model, lang, voice, text });
    }
  const total = jobs.reduce((n, j) => n + countCharacters(j.text + suffix), 0);
  console.log(`${jobs.length} clips, ${total} characters; pilot spent so far ${ledger.snapshot.byPurpose.pilot ?? 0}/${PILOT_CAP}`);
  if (dry) return;

  await pool(jobs, CONCURRENCY, async (job) => {
    const config = AUDIO_CONFIG[job.lang];
    const voice = config.voices[job.voice];
    if (!voice) return;
    const sent = job.text + suffix;
    const out = join(dir, job.model, job.lang, tag);
    mkdirSync(out, { recursive: true });
    const file = join(out, `${audioKey(job.text)}-${job.voice}.mp3`);
    let credits = 0;
    if (!existsSync(file)) {
      const result = await withRetries(() => {
        ledger.spend({ purpose: 'pilot', lang: job.lang, voice: voice.id, model: job.model, characters: countCharacters(sent), ref: `pilot:${tag}:${audioKey(job.text)}` });
        return synthesize(fetch, {
          voiceId: voice.id,
          model: job.model,
          text: sent,
          languageCode: job.model === 'eleven_multilingual_v2' ? null : config.languageCode,
          settings: { ...config.settings, stability },
          seed: 11,
          ...(prev ? { previousText: prev } : {}),
          ...(next ? { nextText: next } : {}),
        });
      });
      writeFileSync(file, result.audio);
      credits = result.credits;
      ledger.charged(credits);
    }
    const audio = readFileSync(file);
    const heard = await withRetries(() => transcribe(fetch, audio, { model: sttModel, languageCode: STT_LANGUAGE[job.lang] }));
    ledger.transcribed(heard.seconds, Math.max(1, Math.ceil(heard.seconds * 0.7)));
    const m = await measureFile(file);
    const row: Row = {
      model: job.model, lang: job.lang, voice: job.voice, tag, text: job.text, sent, file, credits,
      transcript: heard.text, sttLang: heard.languageCode, durationMs: m.durationMs, leadMs: m.leadMs,
      trailMs: m.trailMs, speechMs: m.speechMs, firstWordStart: heard.words[0]?.start ?? null,
    };
    const at = results.findIndex((r) => r.file === file);
    if (at >= 0) results[at] = { ...row, credits: credits || (results[at] as Row).credits };
    else results.push(row);
  });

  mkdirSync(dir, { recursive: true });
  writeFileSync(resultsFile, JSON.stringify(results, null, 1));
  for (const r of results.filter((r) => models.includes(r.model) && r.tag === tag && langs.includes(r.lang) && voices.includes(r.voice)))
    console.log([r.model.replace('eleven_', ''), r.lang, `v${r.voice}`, JSON.stringify(r.text), '→', JSON.stringify(r.transcript), `${r.speechMs}ms`, `lead ${r.leadMs}`, `trail ${r.trailMs}`, `cr ${r.credits}`].join('  '));
  const s = ledger.snapshot;
  console.log(`ledger: ${s.characters}/${s.cap} characters, ${s.credits} speech credits, ~${s.sttCredits} stt credits`);
}

await main();
