import { RefreshCw } from 'lucide-react';
import { useEffect } from 'react';
import { Button, useToast } from '@/ui';
import { acknowledgeOfflineReady, applyUpdate, dismissUpdate, registerServiceWorker, useSwStore } from './register';

/**
 * Registers the service worker and looks after its lifecycle:
 *   • says once, quietly, when the app is ready to work offline;
 *   • when a new version has been downloaded, offers to switch to it — never reloads on its own.
 */
export default function UpdatePrompt() {
  const { toast } = useToast();
  const needRefresh = useSwStore((state) => state.needRefresh);
  const offlineReady = useSwStore((state) => state.offlineReady);

  useEffect(() => {
    void registerServiceWorker();
  }, []);

  useEffect(() => {
    if (!offlineReady) return;
    toast({ title: 'Ready to work offline', description: 'Reviews and the dictionary are available without a connection.', tone: 'success' });
    acknowledgeOfflineReady();
  }, [offlineReady, toast]);

  if (!needRefresh) return null;
  return (
    <div
      role="alertdialog"
      aria-label="Update available"
      aria-describedby="update-desc"
      className="ui-toast fixed inset-x-3 top-[calc(var(--safe-top)+0.75rem)] z-50 mx-auto flex max-w-md flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-raised p-3.5 ps-4 shadow-lg hc:border-line-strong"
    >
      <RefreshCw className="size-5 shrink-0 text-primary-ink" aria-hidden="true" />
      <p id="update-desc" className="min-w-40 flex-1 text-sm text-ink">
        <span className="font-semibold">A new version is ready.</span> Updating takes a moment.
      </p>
      <span className="ms-auto flex gap-2">
        <Button size="sm" variant="ghost" onClick={dismissUpdate}>
          Later
        </Button>
        <Button size="sm" onClick={applyUpdate}>
          Update
        </Button>
      </span>
    </div>
  );
}
