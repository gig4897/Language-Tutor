import { useEffect, useState } from 'react';
import type { LangCode, PackManifest } from '@/contracts';
import { formatAsOf } from '@/ui';
import { useServices } from '../../services';

const LINK = 'underline decoration-line-strong underline-offset-2 hover:text-ink';

/**
 * Where the dictionary data comes from, with licences — read from the language's pack manifest.
 * The packs are a separately licensed dataset (CC BY-SA 4.0), so the credit travels with them.
 */
export function Attribution({ lang, className }: { lang: LangCode; className?: string }) {
  const { content } = useServices();
  const [manifest, setManifest] = useState<PackManifest | null>(null);

  useEffect(() => {
    let live = true;
    setManifest(null);
    void Promise.resolve(content.manifest?.(lang) ?? null)
      .then((value) => {
        if (live) setManifest(value);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [content, lang]);

  const sources = manifest?.sources ?? [];
  if (!manifest || sources.length === 0) return null;
  const newTab = <span className="sr-only"> (opens in a new tab)</span>;
  return (
    <details className={className}>
      <summary className="tap-area inline-flex min-h-9 cursor-pointer items-center rounded-sm text-sm text-muted underline decoration-line-strong underline-offset-4 hover:text-ink">
        Dictionary sources and licences
      </summary>
      {manifest.license ? (
        <p className="mt-3 text-sm text-muted">
          The dictionary data is shared under{' '}
          {manifest.licenseUrl ? (
            <a href={manifest.licenseUrl} target="_blank" rel="noopener noreferrer license" className={`font-medium text-ink ${LINK}`}>
              {manifest.license}
              {newTab}
            </a>
          ) : (
            <span className="font-medium text-ink">{manifest.license}</span>
          )}
          . It is built from:
        </p>
      ) : null}
      <ul className="mt-3 flex flex-col gap-3 text-sm text-muted">
        {sources.map((source) => (
          <li key={source.url}>
            <a href={source.url} target="_blank" rel="noopener noreferrer" className={`font-medium text-ink ${LINK}`}>
              {source.name}
              {newTab}
            </a>
            <span className="mt-0.5 block text-xs text-subtle">
              {source.license} · retrieved {formatAsOf(source.retrieved)}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-subtle">
        Slang notes are checked against two sources and dated.
        {manifest.attribution ? (
          <>
            {' '}
            <a href={manifest.attribution} target="_blank" rel="noopener noreferrer" className={LINK}>
              Full credits{newTab}
            </a>
          </>
        ) : null}
      </p>
    </details>
  );
}
