/** /connect/callback — where a provider sign-in (OAuth PKCE) returns to. */
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Banner, buttonClasses, Spinner, ThreadMark } from '@/ui';
import { modelFailure } from '../features/account/format';
import { RETURN_KEY } from '../features/connect/AddConnection';
import type { ConnectState } from '../features/connect/ConnectScreen';
import { useModelHub } from '../services';
import { useDocumentTitle } from '../shell/Page';

export default function ConnectCallback() {
  useDocumentTitle('Finishing sign-in');
  const hub = useModelHub();
  const navigate = useNavigate();
  const started = useRef(false);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (started.current) return; // the code in the URL can be exchanged only once
    started.current = true;
    hub
      .completeOAuth(window.location.href)
      .then((connection) => {
        if (!connection) {
          setFailed('The sign-in was cancelled or has expired.');
          return;
        }
        // Back to the connect screen, which shows the new connection and checks it for the
        // language being learned. It remembers whether this began in the welcome flow.
        let from: ConnectState['from'];
        try {
          from = sessionStorage.getItem(RETURN_KEY) === '/learn' ? 'welcome' : undefined;
          sessionStorage.removeItem(RETURN_KEY);
        } catch {
          from = undefined;
        }
        const state: ConnectState = { justConnected: connection.id, from };
        void navigate('/connect', { replace: true, state });
      })
      .catch((error: unknown) => setFailed(modelFailure(error).hint));
  }, [hub, navigate]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-5 px-6 text-center">
      <ThreadMark size={3} />
      {failed ? (
        <>
          <Banner tone="correction" title="The model was not connected" className="text-start">
            {failed} Nothing was saved. You can try again.
          </Banner>
          <Link to="/connect" replace className={buttonClasses()}>
            Back to connecting a model
          </Link>
        </>
      ) : (
        <>
          <Spinner size="lg" label="" className="text-primary" />
          <p role="status" className="text-lg text-ink">
            Finishing sign-in…
          </p>
        </>
      )}
    </main>
  );
}
