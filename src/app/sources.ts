/**
 * Sources as the provenance line shows them. The line names each source by its host, so two
 * pages of the same site would read "en.wikipedia.org, en.wikipedia.org": one link per host is
 * kept (the first), in the order given. Anything that is not a URL is kept as it is.
 */
export function oneSourcePerHost(sources: readonly string[] | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const source of sources ?? []) {
    let host: string;
    try {
      host = new URL(source).hostname.replace(/^www\./, '').toLowerCase();
    } catch {
      host = source.trim().toLowerCase();
    }
    if (!host || seen.has(host)) continue;
    seen.add(host);
    out.push(source);
  }
  return out;
}
