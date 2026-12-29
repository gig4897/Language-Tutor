/**
 * Reads the app's `_headers` file (the format Cloudflare reads, written by the UI team in public/_headers)
 * so a self-hosted server sends the same Content-Security-Policy and caching rules as the public
 * site, from one source of truth.
 *
 *   # comment
 *   /assets/*
 *     Cache-Control: public, max-age=31536000, immutable
 */

export interface HeaderRule {
  /** A path, optionally ending in `*` to cover everything below it. */
  pattern: string;
  headers: Array<[name: string, value: string]>;
}

export function parseHeadersFile(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  let current: HeaderRule | undefined;
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trimStart().startsWith('#')) continue;
    const indented = /^\s/.test(raw);
    const line = raw.trim();
    if (!indented) {
      current = line.startsWith('/') ? { pattern: line, headers: [] } : undefined;
      if (current) rules.push(current);
      continue;
    }
    const colon = line.indexOf(':');
    if (!current || colon <= 0) continue;
    const name = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim();
    // Header names are tokens; anything else in the file is ignored rather than sent.
    if (/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(name) && value && !/[\r\n]/.test(value)) {
      current.headers.push([name, value]);
    }
  }
  return rules.filter((rule) => rule.headers.length > 0);
}

function matches(pattern: string, path: string): boolean {
  if (pattern.endsWith('*')) return path.startsWith(pattern.slice(0, -1));
  return pattern === path;
}

/** Headers for a path. Every matching rule applies; a later rule wins for the same header. */
export function headersFor(rules: HeaderRule[], path: string): Array<[string, string]> {
  const merged = new Map<string, [string, string]>();
  for (const rule of rules) {
    if (!matches(rule.pattern, path)) continue;
    for (const [name, value] of rule.headers) merged.set(name.toLowerCase(), [name, value]);
  }
  return [...merged.values()];
}
