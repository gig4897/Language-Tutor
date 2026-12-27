import { lazy, Suspense, useEffect, useState } from 'react';
import { RouterProvider } from 'react-router/dom';
import { A11yProvider, bootA11y, ToastProvider } from '@/ui';
import { createServices } from './composition';
import { createAppRouter, Splash } from './router';
import { ServicesProvider } from './services';
import type { Services } from './services';

// Apply saved accessibility settings before the first paint.
bootA11y();

const router = createAppRouter();

// Built once per page load, however many times React mounts the root (StrictMode mounts twice in dev).
let servicesPromise: Promise<Services> | null = null;
const loadServices = () => (servicesPromise ??= Promise.resolve().then(() => createServices()));

// Service-worker registration and the "new version" prompt load after the app is on screen.
const UpdatePrompt = lazy(() => import('./pwa/UpdatePrompt'));

/** The application root: accessibility, toasts, services, then the router. */
export function App() {
  const [services, setServices] = useState<Services | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    loadServices()
      .then((created) => {
        if (live) setServices(created);
      })
      .catch((error: unknown) => {
        console.error(error);
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, []);

  return (
    <A11yProvider>
      <ToastProvider>
        {services ? (
          <ServicesProvider services={services}>
            <RouterProvider router={router} />
          </ServicesProvider>
        ) : failed ? (
          <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-3 px-6 text-center">
            <h1 className="text-2xl text-ink">The app could not start</h1>
            <p className="text-muted">Your data on this device is untouched. Reload to try again.</p>
            <button type="button" className="mt-2 min-h-11 rounded-full bg-primary px-5 font-semibold text-on-primary" onClick={() => window.location.reload()}>
              Reload
            </button>
          </main>
        ) : (
          <Splash />
        )}
        <Suspense fallback={null}>
          <UpdatePrompt />
        </Suspense>
      </ToastProvider>
    </A11yProvider>
  );
}
