/**
 * About and privacy: where the learner's data is (and is not), the licence and source, the app
 * version, and — one tap away — the data sources, their licences and the image credits.
 */
import { ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { ImageAsset, PackManifest } from '@/contracts';
import { Card, Sheet, Skeleton } from '@/ui';
import { version as APP_VERSION } from '../../../../package.json';
import { BRAND } from '../../brand';
import { useActiveLang } from '../../hooks';
import { useServices } from '../../services';
import { Section } from '../../shell/Page';
import { VendorSpeechSettings } from '../speech-consent/VendorSpeechSettings';

const linkClass = 'tap-area inline-flex items-center gap-1 font-semibold text-primary-ink underline underline-offset-4';

function External({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className={linkClass}>
      {children}
      <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

export function AboutPrivacy() {
  const { server } = useServices();
  const [open, setOpen] = useState(false);

  return (
    <Section title="About and privacy">
      <Card variant="outline">
        <ul className="flex list-disc flex-col gap-2 ps-5 text-sm text-muted marker:text-subtle">
          <li>
            <span className="text-ink">No analytics and no central server.</span> The project that makes this app holds none of your data.
          </li>
          <li>
            <span className="text-ink">Your progress lives on this device</span>
            {server.sync
              ? ' and, once you sign in, on the server this app is served from, which you or someone in your household runs. That is your whole learning history, including the mistakes it logs.'
              : ' — and on your own server, if you set one up: your learning history, including the mistakes it logs, is then stored on that server too.'}
          </li>
          <li>
            <span className="text-ink">Your model key is stored encrypted on this device</span> and is never synced.
          </li>
          <li>
            <span className="text-ink">What you send to the tutor</span> — text, audio and photos — goes only to the model you connected, unless you choose your browser’s own speech service, which sends your audio (or the tutor’s
            words) to the browser’s maker.
          </li>
          {server.relays?.includes('cloudflare') ? (
            <li>
              <span className="text-ink">With Cloudflare Workers AI</span>, requests pass through {server.available ? 'your server' : 'this site'} on the way, because Cloudflare does not accept them from a web page. It keeps no copy of
              them or of your token.
            </li>
          ) : null}
          <li>
            <span className="text-ink">The course was drafted and cross-checked by AI</span>, not reviewed by human experts. It is plain text in the repository, so anyone can correct it.
          </li>
        </ul>
        <VendorSpeechSettings />
        <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-4 text-sm text-muted">
          <span>
            {BRAND.name} {APP_VERSION}
            {server.available && server.version ? ` · server ${server.version}` : ''}
          </span>
          <span>Licence: {BRAND.license}</span>
          <External href={BRAND.repoUrl}>Source code</External>
          <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className="inline-flex min-h-11 items-center font-semibold text-primary-ink underline underline-offset-4">
            Sources and licences
          </button>
          <Link to="/models" className="inline-flex min-h-11 items-center font-semibold text-primary-ink underline underline-offset-4">
            Model results
          </Link>
        </p>
      </Card>
      <SourcesSheet open={open} onClose={() => setOpen(false)} />
    </Section>
  );
}

function SourcesSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { content } = useServices();
  const { lang, info } = useActiveLang();
  const [manifest, setManifest] = useState<PackManifest | null | undefined>(undefined);
  const [images, setImages] = useState<ImageAsset[] | undefined>(undefined);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setManifest(undefined);
    setImages(undefined);
    void Promise.resolve(content.manifest?.(lang) ?? null)
      .catch(() => null)
      .then((value) => {
        if (live) setManifest(value);
      });
    void content
      .images(lang)
      .catch(() => [] as ImageAsset[])
      .then((value) => {
        if (live) setImages(value);
      });
    return () => {
      live = false;
    };
  }, [open, content, lang]);

  return (
    <Sheet open={open} onClose={onClose} size="lg" title="Sources and licences" description={`What the ${info.name} course is built from, and the terms it is shared under.`}>
      <div className="flex flex-col gap-6 text-sm">
        <section aria-labelledby="licences-heading">
          <h3 id="licences-heading" className="font-sans text-base font-semibold text-ink">
            Licences
          </h3>
          <ul className="mt-2 flex list-disc flex-col gap-1.5 ps-5 text-muted">
            <li>
              The app’s code: {BRAND.license}. <External href={BRAND.repoUrl}>Source code</External>
            </li>
            <li>Course content and the word and dictionary data: CC BY-SA 4.0, a dataset licensed separately from the code.</li>
            <li>Images: each has its own licence and author, listed below.</li>
          </ul>
        </section>

        <section aria-labelledby="sources-heading">
          <h3 id="sources-heading" className="font-sans text-base font-semibold text-ink">
            {info.name}: words, dictionary and example sentences
          </h3>
          {manifest === undefined ? (
            <Skeleton lines={3} className="mt-3" />
          ) : manifest && manifest.sources.length > 0 ? (
            <>
              <ul className="mt-2 flex flex-col gap-3">
                {manifest.sources.map((source) => (
                  <li key={source.url}>
                    <External href={source.url}>{source.name}</External>
                    <span className="block text-muted">
                      {source.license} · retrieved {source.retrieved}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-subtle">
                {manifest.lexicon.entries.toLocaleString('en')} course words · {manifest.dict.entries.toLocaleString('en')} dictionary entries · built {manifest.generatedAt.slice(0, 10)}
              </p>
            </>
          ) : (
            <p className="mt-2 text-muted">The source list for this language could not be loaded just now.</p>
          )}
          <p className="mt-3">
            <a href="/packs/ATTRIBUTION.md" target="_blank" rel="noreferrer" className={linkClass}>
              Full attribution for every language
            </a>
          </p>
        </section>

        <section aria-labelledby="images-heading">
          <h3 id="images-heading" className="font-sans text-base font-semibold text-ink">
            Image credits
          </h3>
          {images === undefined ? (
            <Skeleton lines={2} className="mt-3" />
          ) : images.length > 0 ? (
            <ul className="mt-2 flex flex-col gap-2.5">
              {images.map((image) => (
                <li key={image.id}>
                  <External href={image.sourceUrl}>{image.caption}</External>
                  <span className="block text-muted">
                    {image.author} · {image.license} · checked {image.verifiedAt}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-muted">No photographs are included for {info.name} yet. When they are, each one is listed here with its author, licence and source.</p>
          )}
          <p className="mt-3">
            <a href="/media/CREDITS.md" target="_blank" rel="noreferrer" className={linkClass}>
              Image credits for every language
            </a>
          </p>
        </section>

        <p className="text-muted">
          Found a mistake in the course? Corrections are welcome. <External href={BRAND.repoUrl}>Open the repository</External>
        </p>
      </div>
    </Sheet>
  );
}
