/** Small text helpers: HTML stripping for Commons metadata and accent-insensitive matching. */

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…',
  eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', laquo: '«', raquo: '»', copy: '©',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

/** Plain text from a fragment of HTML: tags and hidden blocks removed, whitespace collapsed. */
export function stripHtml(html: string | undefined | null): string {
  if (!html) return '';
  const text = html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*style="[^"]*display:\s*none[^"]*"[^>]*>[\s\S]*?<\/[a-z]+>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(text).replace(/\s+/g, ' ').trim();
}

/** A one-line author credit from the Commons "Artist" field. */
export function cleanAuthor(html: string | undefined | null): string {
  let s = stripHtml(html)
    // "No machine-readable author provided. Jean assumed (based on copyright claims)." → "Jean"
    .replace(/^No machine-readable author provided\.\s*(.+?)\s+assumed\s*\(based on copyright claims\)\.?$/i, '$1')
    .replace(/\s*\((talk|discussion|Diskussion|d)\)\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length > 120) s = `${s.slice(0, 117).trimEnd()}…`;
  return s;
}

/** The year or day a Commons date field names ("Taken on 4 May 2019" → "2019"). */
export function cleanDate(raw: string): string {
  const s = stripHtml(raw);
  return /\d{4}-\d{2}-\d{2}/.exec(s)?.[0] ?? /\b(1[89]|20)\d{2}\b/.exec(s)?.[0] ?? '';
}

export const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Lower-case, accents removed, punctuation turned into single spaces. */
export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** True when `term` occurs in `text` as whole words, ignoring case and accents. */
export function mentions(text: string, term: string): boolean {
  const t = fold(term);
  if (t.length < 3) return false;
  return ` ${fold(text)} `.includes(` ${t} `);
}

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** "File:" + the name, spaces rather than underscores, as the API reports titles. */
export function normaliseTitle(title: string): string {
  let t = title.trim();
  try {
    if (/%[0-9a-f]{2}/i.test(t)) t = decodeURIComponent(t);
  } catch {
    /* not URL-encoded after all */
  }
  t = t.replace(/^https?:\/\/commons\.wikimedia\.org\/wiki\//i, '').replace(/_/g, ' ');
  t = t.replace(/^(file|image):\s*/i, '');
  return `File:${t.charAt(0).toUpperCase()}${t.slice(1)}`;
}

export const commonsPageUrl = (title: string) =>
  `https://commons.wikimedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_')).replace(/%3A/g, ':').replace(/%2C/g, ',').replace(/%28/g, '(').replace(/%29/g, ')')}`;
