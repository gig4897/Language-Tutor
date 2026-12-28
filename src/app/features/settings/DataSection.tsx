/**
 * "Your data": the learner's data is theirs. Take a copy (export), bring one in (import), or
 * erase everything this app stored on this device — without anyone's help or permission.
 *
 * Works the same with or without the learner's own server; the wording says where the data
 * lives in each case.
 */
import { Download, ExternalLink, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Banner, Button, Card, Dialog, useToast } from '@/ui';
import { BRAND } from '../../brand';
import { useAccount, useLangStore, useProfileRefresh, useSyncStatus } from '../../hooks';
import { useServices } from '../../services';
import { useLearner } from '../../state/learner';
import { authMessage, plural } from '../account/format';

/** Hand a file to the browser to save. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export const exportFilename = (now: Date = new Date()): string => `${BRAND.name.toLowerCase()}-export-${now.toISOString().slice(0, 10)}.json`;

const reasonOf = (error: unknown): string => {
  const message = error instanceof Error ? error.message.trim() : '';
  return message && message.length < 160 ? (/[.!?]$/.test(message) ? message : `${message}.`) : 'Something went wrong.';
};

export interface DataSectionProps {
  /** Called once the device has been erased. The default reloads the app at the welcome screen. */
  onErased?: () => void;
}

export function DataSection({ onErased }: DataSectionProps) {
  const { portability, server, auth } = useServices();
  const account = useAccount();
  const sync = useSyncStatus();
  const learner = useLearner();
  const refreshProfile = useProfileRefresh();
  const { toast } = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'export' | 'import' | 'erase' | null>(null);
  const [problem, setProblem] = useState<{ title: string; body: string } | null>(null);
  const [confirmErase, setConfirmErase] = useState(false);
  const [eraseError, setEraseError] = useState<string | null>(null);

  const where = !server.sync
    ? 'Everything you learn is stored on this device only. Nobody else has it.'
    : account
      ? 'Everything you learn is stored on this device and on this server. Nobody else has it.'
      : 'Everything you learn is stored on this device only, until you sign in to this server. Nobody else has it.';

  const exportAll = async (): Promise<boolean> => {
    setBusy('export');
    setProblem(null);
    try {
      saveBlob(await portability.exportAll(), exportFilename());
      toast({ tone: 'success', title: 'Export saved', description: 'One file with everything you have learned. Keep it somewhere safe.' });
      return true;
    } catch (error) {
      setProblem({ title: 'The export was not made', body: `${reasonOf(error)} Nothing on this device was changed.` });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const importFile = async (file: File) => {
    setBusy('import');
    setProblem(null);
    try {
      const { added, total } = await portability.importAll(file);
      // The log changed underneath the app: re-derive progress and the synced preferences.
      learner.retry();
      await refreshProfile();
      toast({
        tone: 'success',
        title: added > 0 ? 'Import finished' : 'Nothing new in that file',
        description: added > 0 ? `${plural(added, 'entry', 'entries')} added from a file of ${total.toLocaleString('en')}. What was already here is untouched.` : 'Everything in it was already on this device.',
      });
    } catch (error) {
      setProblem({ title: 'That file could not be imported', body: `${reasonOf(error)} Nothing on this device was changed. Choose a file made by Export.` });
    } finally {
      setBusy(null);
    }
  };

  const erase = async () => {
    setBusy('erase');
    setEraseError(null);
    try {
      // Signed in to a server: sign out first, or the device would quietly fill up again from it.
      if (server.sync && account) await auth.signOut();
      await portability.eraseDevice();
      useLangStore.getState().clear();
      setConfirmErase(false);
      if (onErased) onErased();
      else window.location.replace('/welcome');
    } catch (error) {
      setEraseError(server.sync && account && error instanceof Error && error.name === 'AuthError' ? `${authMessage(error)} This device was not erased.` : `${reasonOf(error)} This device was not fully erased; try again.`);
    } finally {
      setBusy(null);
    }
  };

  const unsynced = server.sync && account ? sync.pending : 0;

  return (
    <>
      <Card>
        <p className="text-ink">{where}</p>
        <ul className="mt-4 flex flex-col divide-y divide-line border-t border-line">
          <DataRow
            title="Export"
            body="Download everything as one file — a backup you keep, or a way to move to another device."
            action={
              <Button variant="secondary" size="sm" loading={busy === 'export'} leading={<Download className="size-4" />} onClick={() => void exportAll()}>
                Export
              </Button>
            }
          />
          <DataRow
            title="Import"
            body="Add the contents of an export to this device. Nothing is overwritten, and importing the same file twice is harmless."
            action={
              <>
                <input
                  ref={fileInput}
                  type="file"
                  accept="application/json,.json"
                  className="sr-only"
                  tabIndex={-1}
                  aria-hidden="true"
                  data-testid="import-file"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = ''; // so the same file can be chosen again
                    if (file) void importFile(file);
                  }}
                />
                <Button variant="secondary" size="sm" loading={busy === 'import'} leading={<Upload className="size-4" />} onClick={() => fileInput.current?.click()}>
                  Import
                </Button>
              </>
            }
          />
          <DataRow
            title="Erase this device"
            body="Removes your learning history, saved model keys and downloaded course files from this device. This cannot be undone."
            action={
              <Button variant="caution" size="sm" leading={<Trash2 className="size-4" />} onClick={() => setConfirmErase(true)}>
                Erase
              </Button>
            }
          />
        </ul>
        {problem ? (
          <Banner tone="correction" live className="mt-4" title={problem.title} onDismiss={() => setProblem(null)}>
            {problem.body}
          </Banner>
        ) : null}
      </Card>

      <Dialog
        open={confirmErase}
        onClose={() => {
          setConfirmErase(false);
          setEraseError(null);
        }}
        size="md"
        title="Erase everything on this device?"
        description="This cannot be undone. The app will start again from the welcome screen."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmErase(false)}>
              Keep everything
            </Button>
            <Button variant="caution" loading={busy === 'erase'} onClick={() => void erase()}>
              Erase this device
            </Button>
          </>
        }
      >
        <ul className="flex list-disc flex-col gap-1.5 ps-5 text-sm text-muted">
          <li>Your learning history and progress on this device</li>
          <li>Model connections and their keys</li>
          <li>Downloaded course files (they download again when needed)</li>
        </ul>
        <p className="mt-3 text-sm text-ink">
          {server.sync && account
            ? 'You will be signed out. What has been synced stays on your server and comes back when you sign in again.'
            : 'There is no other copy unless you have exported one. Once erased, your progress is gone for good.'}
        </p>
        {unsynced > 0 ? (
          <Banner tone="new" className="mt-3" title={`${plural(unsynced, 'change')} ${unsynced === 1 ? 'has' : 'have'} not reached your server yet`}>
            Erasing now loses {unsynced === 1 ? 'it' : 'them'}. Sync first, or export a copy.
          </Banner>
        ) : null}
        <div className="mt-4">
          <Button variant="secondary" size="sm" loading={busy === 'export'} leading={<Download className="size-4" />} onClick={() => void exportAll()}>
            Export a copy first
          </Button>
        </div>
        {problem && confirmErase ? (
          <p role="alert" className="mt-3 text-sm text-terra-ink">
            {problem.title}. {problem.body}
          </p>
        ) : null}
        {eraseError ? (
          <Banner tone="correction" live className="mt-3" title="Not erased">
            {eraseError}
          </Banner>
        ) : null}
      </Dialog>
    </>
  );
}

function DataRow({ title, body, action }: { title: string; body: string; action: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 py-4 last:pb-0">
      <div className="min-w-0 flex-1 basis-56">
        <p className="font-medium text-ink">{title}</p>
        <p className="text-sm text-muted">{body}</p>
      </div>
      {action}
    </li>
  );
}

/** App-only hosting: how to have the same progress on every device. */
export function AllDevicesExplainer() {
  return (
    <Card variant="outline" className="mt-4">
      <h3 className="font-sans text-base font-semibold text-ink">Use it on all your devices</h3>
      <p className="mt-1.5 text-sm text-muted">
        This project runs no service and keeps nobody’s data. To keep your phone and computer in step, run your own small server at home: it serves this app, keeps your devices in sync and passes requests to your own model, all from one address
        you reach over Tailscale.
      </p>
      <a href={BRAND.selfHostingGuideUrl} target="_blank" rel="noreferrer noopener" className="mt-3 inline-flex min-h-11 items-center gap-1.5 font-semibold text-primary-ink underline underline-offset-4">
        Read the self-hosting guide
        <ExternalLink className="size-4" aria-hidden="true" />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
      <p className="text-sm text-muted">Or move by hand: export on one device, import on the other.</p>
    </Card>
  );
}
