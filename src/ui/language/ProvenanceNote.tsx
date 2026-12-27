import { cn } from '../cn';

export interface ProvenanceNoteProps {
  /** YYYY-MM-DD or YYYY-MM — when the claim was last verified. */
  asOf: string;
  /** Source URLs. Shown by host name; all open in a new tab. */
  sources?: string[];
  className?: string;
}

/** "Nov 2026" from "2026-11-03" / "2026-11". Returns the input unchanged if it is not a date. */
export function formatAsOf(asOf: string): string {
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(asOf);
  if (!match) return asOf;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
  return new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date);
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

const MAX_SHOWN = 2;

/**
 * The dated source line under every slang entry and cultural claim: "As of Nov 2026 · rae.es".
 * Slang and culture are only ever taught from the vetted store, and this line says so.
 */
export function ProvenanceNote({ asOf, sources = [], className }: ProvenanceNoteProps) {
  const shown = sources.slice(0, MAX_SHOWN);
  const more = sources.length - shown.length;
  return (
    <p className={cn('text-xs text-subtle', className)}>
      As of <time dateTime={asOf}>{formatAsOf(asOf)}</time>
      {shown.length > 0 ? ' · ' : null}
      {shown.map((url, i) => (
        <span key={url}>
          {i > 0 ? ', ' : null}
          <a href={url} target="_blank" rel="noopener noreferrer" className="tap-area underline decoration-line-strong underline-offset-2 hover:text-ink">
            {hostOf(url)}
            <span className="sr-only"> (source, opens in a new tab)</span>
          </a>
        </span>
      ))}
      {more > 0 ? ` and ${more} more` : null}
    </p>
  );
}
