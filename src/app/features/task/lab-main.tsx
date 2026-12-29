/**
 * DEVELOPMENT ONLY — entry for lab.html: the app's providers and shell around <TaskLab />, so
 * the renderers are seen exactly as they sit in the Learn screen. Served by the dev server at
 * /src/app/features/task/lab.html; never part of the production build.
 */
import { StrictMode, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { sampleFluency } from '@/ui/sample/data';
import { A11yProvider, bootA11y, Card, FluencySpark, LevelBadge, Spinner, ToastProvider } from '@/ui';
import { createServices } from '../../composition';
import { useLangStore } from '../../hooks';
import { ServicesProvider } from '../../services';
import type { Services } from '../../services';
import { AppShell } from '../../shell/AppShell';
import { Page } from '../../shell/Page';
import '../../styles.css';
import TaskLab from './lab';

bootA11y();

function LabAside() {
  const fluency = sampleFluency();
  return (
    <Card as="section" aria-label="Your fluency" padding="sm" className="desk:p-5">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className="eyebrow">Fluency</p>
          <p className="mt-1 flex items-baseline gap-2.5">
            <span className="numeral text-4xl text-ink">{Math.round(fluency.score)}</span>
            <LevelBadge level={fluency.cefr} size="sm" />
          </p>
        </div>
        <FluencySpark history={fluency.history} width={92} height={40} />
      </div>
    </Card>
  );
}

function LabScreen() {
  return (
    <Page title="Learn" hideTitle aside={<LabAside />} asideOnPhone="hidden">
      <Suspense fallback={<Spinner label="Loading the lab" />}>
        <TaskLab />
      </Suspense>
    </Page>
  );
}

const params = new URLSearchParams(window.location.search);
const lang = params.get('lang');
if (lang) useLangStore.getState().choose(lang as never);

const router = createMemoryRouter([{ path: '/', Component: AppShell, children: [{ path: 'learn', Component: LabScreen }] }], { initialEntries: ['/learn'] });

let servicesPromise: Promise<Services> | null = null;

function Lab() {
  const [services, setServices] = useState<Services | null>(null);
  useEffect(() => {
    let live = true;
    void (servicesPromise ??= createServices()).then((created) => {
      if (live) setServices(created);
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
            {params.get('shell') === '0' ? (
              <div className="mx-auto max-w-2xl p-5">
                <Suspense fallback={null}>
                  <TaskLab />
                </Suspense>
              </div>
            ) : (
              <RouterProvider router={router} />
            )}
          </ServicesProvider>
        ) : (
          <div className="p-6">
            <Spinner label="Starting" />
          </div>
        )}
      </ToastProvider>
    </A11yProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Lab />
  </StrictMode>,
);
