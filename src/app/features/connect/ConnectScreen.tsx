/**
 * /connect — the "any LLM" front door. Saved connections first (which one is in use, how it
 * did on the check for the language being learned), then the ways to add one.
 */
import { ArrowRight, Lock, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import type { ModelConnection } from '@/contracts';
import { Banner, Button, buttonClasses, Skeleton } from '@/ui';
import { useActiveLang, useModelConnections } from '../../hooks';
import { useServices } from '../../services';
import { Page, Section } from '../../shell/Page';
import { AddConnection } from './AddConnection';
import { cancelCheck, startCheck, useCheckStore } from './check-store';
import { ConnectionCard } from './ConnectionCard';
import { fitnessOf } from './fitness';
import { runModelCheck } from './quick-check';
import type { ModelCheck } from './quick-check';

export interface ConnectState {
  /** Arrived from the welcome flow: offer the way on to learning. */
  from?: 'welcome';
  /** A connection that has just been made (OpenRouter sign-in): check it for the active language. */
  justConnected?: string;
}

export interface ConnectScreenProps {
  /** The per-language model check. Tests pass a fake; the app uses the qualification exam. */
  runCheck?: ModelCheck;
}

export function ConnectScreen({ runCheck = runModelCheck }: ConnectScreenProps) {
  const { models, content, tools, server } = useServices();
  const { lang, info, hasChosen } = useActiveLang();
  const { connections, active, loading } = useModelConnections();
  const checks = useCheckStore((state) => state.checks);
  const location = useLocation();
  const arrival = (location.state ?? {}) as ConnectState;
  const fromWelcome = arrival.from === 'welcome';
  const [adding, setAdding] = useState(false);
  const [justSaved, setJustSaved] = useState<string | null>(arrival.justConnected ?? null);
  const autoChecked = useRef<string | null>(null);

  const check = (connection: ModelConnection) => {
    if (!hasChosen) return; // no language yet, so nothing to check it against
    void startCheck({ models, content, tools, run: runCheck, connection, lang });
  };

  // A connection that was just made is checked for the language being learned, once.
  useEffect(() => {
    if (!justSaved || !active || active.id !== justSaved || autoChecked.current === justSaved) return;
    autoChecked.current = justSaved;
    if (!fitnessOf(active, lang)) check(active);
    // `check` only reads values already listed here.
  }, [justSaved, active, lang]);

  const onSaved = (connection: ModelConnection) => {
    setAdding(false);
    setJustSaved(connection.id);
  };

  const hasConnections = connections.length > 0;

  return (
    <Page
      title="Connect a model"
      width="reading"
      lead="The tutor is a model you bring: a cloud provider you have an account with, or one running on your own computer."
    >
      {loading ? (
        <div aria-busy="true">
          <span className="sr-only" role="status">
            Loading your connections
          </span>
          <Skeleton variant="block" className="h-28" />
        </div>
      ) : (
        <>
          {justSaved && active?.id === justSaved ? (
            <Banner
              tone="success"
              live
              className="mb-6"
              title="Connected"
              action={
                <Link to="/learn" className={buttonClasses({ size: 'sm' })}>
                  {fromWelcome ? 'Start learning' : 'Back to learning'}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              }
            >
              {active.label} is now your tutor. Stories, conversations, feedback and the camera will use it.
            </Banner>
          ) : null}

          {hasConnections ? (
            <Section title="Your models" description={connections.length > 1 ? 'One is in use at a time. Switch whenever you like.' : undefined}>
              <ul className="flex flex-col gap-4">
                {connections.map((connection) => {
                  const running = checks[connection.id];
                  return (
                    <li key={connection.id}>
                      <ConnectionCard
                        connection={connection}
                        active={active?.id === connection.id}
                        lang={lang}
                        check={running && running.lang === lang ? running.state : null}
                        board={hasChosen}
                        onRunCheck={() => check(connection)}
                        onCancelCheck={() => cancelCheck(connection.id)}
                        onModelChanged={(updated) => {
                          if (active?.id === updated.id) check(updated);
                        }}
                      />
                    </li>
                  );
                })}
              </ul>
              {hasChosen ? null : <p className="mt-3 text-sm text-muted">Once you have chosen a language, each model is checked for how well it handles it.</p>}
              {adding ? null : (
                <Button className="mt-5" variant="secondary" leading={<Plus className="size-5" />} onClick={() => setAdding(true)}>
                  Connect another model
                </Button>
              )}
            </Section>
          ) : (
            <p className="mb-5 text-muted">
              Without a model, reviews, script and sound practice, the dictionary and your progress all work. A model adds stories written for your level, conversations, feedback on what you say and write, and the camera.
              {fromWelcome ? (
                <>
                  {' '}
                  <Link to="/learn" className="font-semibold text-primary-ink underline underline-offset-4">
                    Not now — start learning
                  </Link>
                </>
              ) : null}
            </p>
          )}

          {!hasConnections || adding ? (
            <Section title={hasConnections ? 'Connect another model' : 'Choose how to connect'} className={hasConnections ? undefined : '!mt-0'}>
              <p className="mb-4 text-sm text-muted">
                Not sure which model?{' '}
                <Link to={hasChosen ? `/models?lang=${lang}` : '/models'} className="font-semibold text-primary-ink underline underline-offset-4">
                  See the models we recommend{hasChosen ? ` for ${info.name}` : ''}
                </Link>
              </p>
              <AddConnection onSaved={onSaved} returnTo={fromWelcome ? '/learn' : undefined} />
              {adding ? (
                <Button className="mt-4" variant="ghost" onClick={() => setAdding(false)}>
                  Cancel
                </Button>
              ) : null}
            </Section>
          ) : null}

          <div className="mt-8 flex items-start gap-3 rounded-lg border border-line p-4 text-sm text-muted">
            <Lock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p>
              <span className="font-semibold text-ink">Keys stay on this device.</span> They are stored encrypted here, never synced and never sent to this project{server.relays?.includes('cloudflare')
                ? `, with one exception: Cloudflare accepts no requests from web pages, so with Workers AI your token and what you send pass through ${server.available ? 'your server' : 'this site'}, which keeps no copy of either`
                : ''}. What you write, say or photograph goes only to the model you connected
              {server.model ? ' (by way of your own server, when you use its model)' : ''} — unless you choose your browser’s own speech service, which sends your audio, or the tutor’s words, to the browser’s maker.{' '}
              {server.sync ? 'Your learning history, including the mistakes it logs, is stored on this server as well as on this device. ' : ''}
              Learning {info.name} with a model costs whatever your provider charges; a model on your own computer costs nothing.
            </p>
          </div>
        </>
      )}
    </Page>
  );
}
