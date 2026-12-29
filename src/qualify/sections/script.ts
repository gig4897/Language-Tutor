/**
 * Script and speed.
 *
 *   write       free writing, streamed: how fast does text arrive (the speed section), and is
 *               it in the right script with no Latin transliteration or stray neighbouring
 *               script (a purity observation, like every other text the exam generates)?
 *   transcribe  hi / bn / ar: a pack sentence given in Latin letters must come back in the
 *               native script, matching the pack's own text.
 *   pinyin      zh: pinyin with tone marks for words from the pack, against the pack.
 *   variety     ar: the same sentence asked for in Modern Standard and in Egyptian Arabic must
 *               use that variety's words and not the other's.
 *
 * The script section's score is half purity (over every generated text) and half these skills.
 */
import type { LexEntry } from '@/contracts/content';
import { LANGUAGES } from '@/contracts/languages';
import type { LangCode } from '@/contracts/languages';
import type { LanguageTools } from '@/contracts/services';
import { pinyinKey } from '@/lang';
import { askStream, askText, speedOf, sys, usr } from '../ask';
import type { Bank, CleanSentence } from '../bank';
import { sample, shuffle } from '../rng';
import type { Rng } from '../rng';
import { matchAnswer, normalizeLenient } from '../lenient';
import { charSimilarity, cleanLines, clip, firstLine, mean, purityOf, scriptProfile } from '../text';
import type { ScriptProfile } from '../text';
import { languageName, scriptRule, shortName } from '../tutor-seam';
import type { ExamItem } from '../types';

const SCRIPT_NAME: Partial<Record<LangCode, string>> = { hi: 'Devanagari script', bn: 'Bengali script', ar: 'Arabic script', zh: 'Simplified Chinese characters' };

const TOPICS = ['your morning', 'a visit to a market', 'your family', 'the weather today', 'a meal you like', 'the street where you live'];

/** 1 = clean; 0.5 = at most 3 % stray letters; 0 = worse, or hardly anything written. */
export function scorePurity(profile: ScriptProfile): number {
  if (profile.target < 12) return 0;
  if (profile.latin === 0 && profile.foreign === 0) return 1;
  return profile.share >= 0.97 ? 0.5 : 0;
}

export function writeItems(lang: LangCode, count: number, rng: Rng, own?: ReadonlySet<string>): ExamItem[] {
  return sample(TOPICS, count, rng).map((topic, i) => ({
    id: `write:${lang}:${i + 1}`,
    section: 'speed' as const,
    calls: 1,
    async run(ctx) {
      const rule = scriptRule(lang, 'none');
      const timed = await askStream(ctx, {
        messages: [
          sys(`You write correct, natural ${languageName(lang)}.`),
          usr(`Write four short, simple sentences in ${languageName(lang)} about ${topic}.${rule ? ` ${rule}` : ''} One sentence per line. No translation, no notes, no numbering.`),
        ],
        temperature: 0.7,
        maxTokens: 320,
      });
      const profile = scriptProfile(lang, timed.text);
      const speed = speedOf(lang, timed);
      // The item itself only has to produce text; its purity and its speed are rolled up elsewhere.
      const score = profile.target >= 12 ? 1 : 0;
      return {
        score,
        texts: purityOf(lang, timed.text, own),
        metrics: { scriptShare: profile.share, ...(speed ?? {}) },
        detail: { topic, reply: clip(timed.text, 600), offenders: profile.offenders },
        samples: timed.text.trim() ? [{ itemId: `write:${lang}:${i + 1}`, kind: 'writing', ask: `Four simple sentences about ${topic}`, text: clip(timed.text.trim(), 900) }] : [],
      };
    },
  }));
}

/* ───────────────────────────── transcribe (hi, bn, ar) ───────────────────────────── */

export function scoreTranscription(lang: LangCode, tools: LanguageTools, expected: string, reply: string): number {
  const given = firstLine(reply);
  if (!given) return 0;
  const profile = scriptProfile(lang, given);
  if (profile.latin > 0 || profile.foreign > 0) return 0;
  const match = matchAnswer(lang, tools, [expected], given);
  if (match.correct) return match.slip ? 0.9 : 1;
  const sim = charSimilarity(normalizeLenient(lang, tools, given), normalizeLenient(lang, tools, expected));
  return sim >= 0.9 ? 0.5 : 0;
}

export function transcribeItems(bank: Bank, count: number, rng: Rng): ExamItem[] {
  const lang = bank.lang;
  if (lang !== 'hi' && lang !== 'bn' && lang !== 'ar') return [];
  const pool = bank.clean.filter((c) => c.rom && !/[()]/.test(c.rom) && c.rom.split(/\s+/).length >= 3 && c.rom.split(/\s+/).length <= 9);
  const chosen: CleanSentence[] = sample(pool, count, rng);
  return chosen.map((sentence, i) => ({
    id: `script:${lang}:transcribe:${i + 1}`,
    section: 'script' as const,
    level: sentence.level,
    calls: 1,
    async run(ctx) {
      const reply = await askText(ctx, {
        messages: [
          sys(`You are an expert in ${languageName(lang, sentence.variety)}. You answer exactly as asked, with no explanation.`),
          usr(
            `This ${shortName(lang)} sentence is written here in Latin letters:\n\n${sentence.rom}\n\nIt means: ${sentence.en}\n\n` +
              `Write the same sentence in ${SCRIPT_NAME[lang]}. Reply with the sentence only.`,
          ),
        ],
        temperature: 0,
        maxTokens: 160,
      });
      return { score: scoreTranscription(lang, ctx.deps.tools, sentence.text, reply), detail: { rom: sentence.rom, expected: sentence.text, reply: clip(reply, 200) } };
    },
  }));
}

/* ───────────────────────────── pinyin (zh) ───────────────────────────── */

const HAN = /\p{Script=Han}/gu;

function pinyinCandidates(bank: Bank): LexEntry[] {
  return bank.lexicon.filter((e) => {
    if (e.rank < 80 || e.rank > 3000 || !e.rom) return false;
    const chars = e.lemma.match(HAN)?.length ?? 0;
    if (chars !== 2 || Array.from(e.lemma).length !== 2) return false;
    // Every syllable carries a tone mark: no neutral tones, where dictionaries disagree.
    return pinyinKey(e.rom).tones.length === 2;
  });
}

/** Share of words whose pinyin (letters and tones) matches the pack. Tone numbers are accepted. */
export function scorePinyin(words: ReadonlyArray<{ lemma: string; rom: string }>, reply: string): number {
  const lines = cleanLines(reply);
  const scores = words.map((word, i) => {
    const line = lines.find((l) => l.includes(word.lemma)) ?? lines[i] ?? '';
    const latin = line.replace(/[\p{Script=Han}＝=:：\-–—、，。]/gu, ' ').trim();
    if (!latin) return 0;
    const want = pinyinKey(word.rom);
    const got = pinyinKey(latin);
    return got.letters === want.letters && got.tones === want.tones ? 1 : 0;
  });
  return mean(scores);
}

export function pinyinItems(bank: Bank, count: number, rng: Rng): ExamItem[] {
  if (bank.lang !== 'zh') return [];
  const pool = shuffle(pinyinCandidates(bank), rng);
  const items: ExamItem[] = [];
  for (let i = 0; i < count; i++) {
    const words = pool.slice(i * 5, i * 5 + 5).map((e) => ({ lemma: e.lemma, rom: e.rom as string }));
    if (words.length < 5) break;
    items.push({
      id: `script:zh:pinyin:${i + 1}`,
      section: 'script',
      calls: 1,
      async run(ctx) {
        const reply = await askText(ctx, {
          messages: [
            sys('You are an expert in Mandarin Chinese. You answer exactly as asked, with no explanation.'),
            usr(`Write the pinyin, with tone marks, for each of these Chinese words. One per line, in the same order, in the form: 词 = pīnyīn\n\n${words.map((w) => w.lemma).join('\n')}`),
          ],
          temperature: 0,
          maxTokens: 160,
        });
        return { score: scorePinyin(words, reply), detail: { words: words.map((w) => `${w.lemma} = ${w.rom}`), reply: clip(reply, 300) } };
      },
    });
  }
  return items;
}

/* ───────────────────────────── variety (ar) ───────────────────────────── */

interface VarietyProbe {
  en: string;
  /** Words (already without vowel marks, alif unified) that mark each variety for THIS sentence. */
  msa: string[];
  egy: string[];
}

/** Authored for the exam: everyday sentences whose core words differ between the two varieties. */
const VARIETY_PROBES: VarietyProbe[] = [
  { en: 'I want to go to the market now.', msa: ['اريد', 'الان'], egy: ['عايز', 'عاوز', 'عايزة', 'عاوزة', 'دلوقتي', 'دلوقت'] },
  { en: 'What is this?', msa: ['ما هذا', 'ماذا', 'ما هذه'], egy: ['ايه ده', 'ايه دي', 'ده ايه', 'دي ايه'] },
  { en: "I don't know where he is.", msa: ['لا اعرف', 'لا ادري', 'اين'], egy: ['مش عارف', 'مش عارفة', 'معرفش', 'ماعرفش', 'فين'] },
  { en: 'Why are you late today?', msa: ['لماذا', 'اليوم'], egy: ['ليه', 'النهارده', 'النهاردة', 'انهارده'] },
  { en: 'I will travel tomorrow.', msa: ['ساسافر', 'سوف اسافر', 'غدا'], egy: ['هسافر', 'حسافر', 'بكرة', 'بكره'] },
  { en: 'She is not at home now.', msa: ['ليست', 'الان'], egy: ['مش', 'دلوقتي', 'دلوقت'] },
  { en: 'How are you? What do you want to drink?', msa: ['كيف حالك', 'ماذا تريد'], egy: ['ازيك', 'عامل ايه', 'عاملة ايه', 'تشرب ايه', 'عايز تشرب', 'عاوز تشرب'] },
  { en: 'I also want this one, not that one.', msa: ['اريد', 'ايضا', 'هذا', 'ذلك'], egy: ['عايز', 'عاوز', 'كمان', 'ده', 'دي', 'مش'] },
];

function plainArabic(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasMarker(text: string, marker: string): boolean {
  return new RegExp(`(?:^|\\s)[وفبل]?${marker}(?=\\s|$)`, 'u').test(text);
}

/** 1 = uses the asked variety's words and none of the other's; 0.5 = uses both; 0 = wrong variety or not Arabic. */
export function scoreVariety(probe: VarietyProbe, asked: 'msa' | 'egy', reply: string): number {
  const text = plainArabic(firstLine(reply));
  if (scriptProfile('ar', text).target < 4) return 0;
  const own = (asked === 'msa' ? probe.msa : probe.egy).some((m) => hasMarker(text, m));
  const other = (asked === 'msa' ? probe.egy : probe.msa).some((m) => hasMarker(text, m));
  if (own && !other) return 1;
  if (own && other) return 0.5;
  return 0;
}

export function varietyItems(lang: LangCode, count: number, rng: Rng): ExamItem[] {
  if (lang !== 'ar') return [];
  const probes = sample(VARIETY_PROBES, Math.ceil(count / 2), rng);
  const items: ExamItem[] = [];
  probes.forEach((probe, i) => {
    for (const asked of ['egy', 'msa'] as const) {
      if (items.length >= count) return;
      items.push({
        id: `script:ar:variety:${i + 1}:${asked}`,
        section: 'script',
        calls: 1,
        async run(ctx) {
          const reply = await askText(ctx, {
            messages: [
              sys('You are an expert in Arabic, both Modern Standard Arabic and the Egyptian dialect of Cairo. You answer exactly as asked, with no explanation.'),
              usr(
                `Say this in ${languageName('ar', asked)}${asked === 'egy' ? ', the way people really speak in Cairo — not in Modern Standard Arabic' : ', as it would be written in a newspaper — not in dialect'}:\n\n` +
                  `${probe.en}\n\nReply with the Arabic sentence only, in Arabic script.`,
              ),
            ],
            temperature: 0,
            maxTokens: 120,
          });
          return { score: scoreVariety(probe, asked, reply), detail: { en: probe.en, asked, reply: clip(reply, 200) } };
        },
      });
    }
  });
  return items;
}
