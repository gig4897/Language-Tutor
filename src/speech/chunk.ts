/**
 * Splits text into pieces short enough to speak in one go.
 *
 * Chrome silently stops network voices after about 15 seconds and never fires `end`, so long
 * utterances are spoken sentence by sentence. Text that already fits is never split, and breaks
 * fall on the most natural boundary available: sentence end, then clause, then word, and only
 * as a last resort inside a run of characters (Chinese with no punctuation).
 */

export interface TextChunk {
  text: string;
  /** Offset of the chunk in the original string (UTF-16 units, like boundary events). */
  start: number;
}

/** Closing quotes/brackets that may trail a sentence terminator. */
const CLOSERS = `"'”’»）)\\]」』`;
/** A sentence ends at Latin/Arabic terminators followed by a space, at CJK/Indic ones anywhere, and at line breaks. */
const SENTENCE_END = new RegExp(
  `(?:[.!?…؟]+[${CLOSERS}]*(?=\\s)|[。！？।॥]+[${CLOSERS}]*|\\n+)\\s*`,
  'gu',
);
const CLAUSE_END = /(?:[,;:،؛—–](?=\s)|[，、；：])\s*/gu;
const WORD_END = /\s+/gu;

function splitAfter(text: string, boundary: RegExp): string[] {
  const parts: string[] = [];
  let last = 0;
  boundary.lastIndex = 0;
  for (let m = boundary.exec(text); m; m = boundary.exec(text)) {
    const end = m.index + m[0].length;
    if (m[0].length === 0) {
      boundary.lastIndex += 1;
      continue;
    }
    if (end > last) parts.push(text.slice(last, end));
    last = end;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/** Characters, keeping combining marks (and surrogate pairs) attached to their base. */
function clusters(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    return Array.from(segmenter.segment(text), (s) => s.segment);
  }
  const out: string[] = [];
  for (const ch of text) {
    if (out.length > 0 && /\p{M}/u.test(ch)) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}

const LEVELS: Array<(text: string) => string[]> = [
  (t) => splitAfter(t, SENTENCE_END),
  (t) => splitAfter(t, CLAUSE_END),
  (t) => splitAfter(t, WORD_END),
  clusters,
];

function pack(text: string, offset: number, maxLen: number, level: number): TextChunk[] {
  if (text.length <= maxLen || level >= LEVELS.length) return [{ text, start: offset }];
  const parts = LEVELS[level]!(text);
  if (parts.length <= 1) return pack(text, offset, maxLen, level + 1);

  const out: TextChunk[] = [];
  let current = '';
  let currentStart = offset;
  let position = offset;
  const flush = () => {
    if (current) out.push({ text: current, start: currentStart });
    current = '';
  };
  for (const part of parts) {
    if (current && current.length + part.length > maxLen) flush();
    if (part.length > maxLen) {
      flush();
      out.push(...pack(part, position, maxLen, level + 1));
    } else {
      if (!current) currentStart = position;
      current += part;
    }
    position += part.length;
  }
  flush();
  return out;
}

export function chunkText(text: string, maxLen: number): TextChunk[] {
  const limit = Math.max(1, Math.floor(maxLen));
  const out: TextChunk[] = [];
  for (const chunk of pack(text, 0, limit, 0)) {
    const lead = chunk.text.length - chunk.text.trimStart().length;
    const trimmed = chunk.text.trim();
    if (trimmed) out.push({ text: trimmed, start: chunk.start + lead });
  }
  return out;
}
