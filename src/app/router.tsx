import { RefreshCw } from 'lucide-react';
import { createBrowserRouter, Navigate, useRouteError } from 'react-router';
import type { RouteObject } from 'react-router';
import type { ComponentType } from 'react';
import { Button, EmptyState, Spinner, ThreadMark } from '@/ui';
import { useLangStore } from './hooks';
import { AppShell } from './shell/AppShell';

/**
 * Routes. Every screen is its own chunk, loaded when first visited.
 *
 * To mount a screen: export a default component from src/app/routes/<Name>.tsx, wrap its
 * content in <Page title="…"> (see shell/Page.tsx), and add one line below. Screens that
 * belong to the four destinations go inside the AppShell group; full-screen flows (welcome,
 * the sign-in callback) go beside it.
 */
const screen = (load: () => Promise<{ default: ComponentType }>) => async () => ({ Component: (await load()).default });

/** "/" — first-time visitors start at the welcome; everyone else goes straight to learning. */
function Start() {
  const chosen = useLangStore((state) => state.chosen);
  return <Navigate to={chosen ? '/learn' : '/welcome'} replace />;
}

export function Splash() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 text-primary">
      <ThreadMark size={3.5} />
      <Spinner label="Loading" />
    </div>
  );
}

function RouteError() {
  const error = useRouteError();
  if (import.meta.env.DEV) console.error(error);
  return (
    <main className="flex min-h-dvh items-center justify-center">
      <EmptyState
        title="Something went wrong on this screen"
        action={
          <Button leading={<RefreshCw className="size-4" />} onClick={() => window.location.reload()}>
            Reload
          </Button>
        }
      >
        Your progress is saved. Reloading usually fixes it.
      </EmptyState>
    </main>
  );
}

export const routes: RouteObject[] = [
  {
    path: '/',
    HydrateFallback: Splash,
    ErrorBoundary: RouteError,
    children: [
      { index: true, Component: Start },
      {
        Component: AppShell,
        children: [
          { path: 'learn', lazy: screen(() => import('./routes/Learn')) },
          { path: 'lens', lazy: screen(() => import('./routes/Lens')) },
          { path: 'dictionary', lazy: screen(() => import('./routes/Dictionary')) },
          { path: 'progress', lazy: screen(() => import('./routes/Progress')) },
          { path: 'settings', lazy: screen(() => import('./routes/Settings')) },
          { path: 'connect', lazy: screen(() => import('./routes/Connect')) },
        ],
      },
      { path: 'connect/callback', lazy: screen(() => import('./routes/ConnectCallback')) },
      { path: 'welcome', lazy: screen(() => import('./routes/Welcome')) },
      // Public: needs no language, no model and no server (the results are a static file).
      { path: 'models', lazy: screen(() => import('./routes/Models')) },
      { path: '__gallery', lazy: screen(() => import('./routes/Gallery')) },
      { path: '*', lazy: screen(() => import('./routes/NotFound')) },
    ],
  },
];

/** The browser router. Created once, outside React (see App.tsx). */
export function createAppRouter() {
  return createBrowserRouter(routes);
}
