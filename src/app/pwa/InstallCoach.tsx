import { Share, SquarePlus, X } from 'lucide-react';
import { useEffect } from 'react';
import { Button, Sheet, ThreadMark } from '@/ui';
import { BRAND } from '../brand';
import { acceptInstall, closeInstallGuide, dismissInstall, initInstall, nudgeInstall, useInstallStore } from './install';

/** How long someone must have been here, this visit, before we would mention installing. */
const SETTLE_MS = 45_000;

/**
 * A small, dismissible card offering to install the app — shown only at a considerate moment
 * (see ./install.ts). On iOS it opens a three-step guide instead of a prompt.
 */
export function InstallCoach() {
  const { visible, guideOpen, platform } = useInstallStore();

  useEffect(() => {
    initInstall();
    const timer = setTimeout(() => nudgeInstall(), SETTLE_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <>
      {visible ? (
        <div
          role="region"
          aria-label={`Install ${BRAND.name}`}
          className="ui-toast fixed inset-x-3 bottom-[calc(var(--tabbar-h)+var(--safe-bottom)+0.75rem)] z-40 mx-auto flex max-w-md items-start gap-3 rounded-xl border border-line bg-raised p-4 shadow-lg desk:inset-x-auto desk:start-[calc(var(--rail-w)+1.5rem)] desk:bottom-6 desk:mx-0"
        >
          <ThreadMark size={2.5} />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-ink">Keep {BRAND.name} on your home screen</p>
            <p className="mt-0.5 text-sm text-muted">It opens full screen, and reviews work without a connection.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void acceptInstall()}>
                {platform === 'ios' ? 'Show me how' : 'Install'}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => dismissInstall()}>
                Not now
              </Button>
            </div>
          </div>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => dismissInstall()}
            className="tap-area -m-1 inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted hover:bg-sunken hover:text-ink"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <Sheet
        open={guideOpen}
        onClose={closeInstallGuide}
        title="Add to your Home Screen"
        description="Three taps in Safari. Nothing is downloaded from a store."
        footer={
          <Button variant="secondary" onClick={() => dismissInstall()}>
            Done
          </Button>
        }
      >
        <ol className="flex flex-col gap-4">
          <InstallStep n={1} icon={<Share className="size-5" aria-hidden="true" />}>
            Tap <strong>Share</strong> in the browser’s toolbar.
          </InstallStep>
          <InstallStep n={2} icon={<SquarePlus className="size-5" aria-hidden="true" />}>
            Scroll down and choose <strong>Add to Home Screen</strong>.
          </InstallStep>
          <InstallStep n={3} icon={<ThreadMark size={1.25} />}>
            Tap <strong>Add</strong>. {BRAND.name} appears with your other apps.
          </InstallStep>
        </ol>
      </Sheet>
    </>
  );
}

function InstallStep({ n, icon, children }: { n: number; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-4">
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-bold text-primary-ink">{n}</span>
      <span className="min-w-0 flex-1 text-ink">{children}</span>
      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-md bg-sunken text-muted">{icon}</span>
    </li>
  );
}
