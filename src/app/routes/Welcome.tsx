/**
 * /welcome — PLACEHOLDER for onboarding. The real flow (wave 2) continues with why the learner
 * is learning, a short placement and connecting a model. Here: the promise and the language.
 */
import { ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { LangCode } from '@/contracts';
import { Button, ThreadMark } from '@/ui';
import { BRAND } from '../brand';
import { useActiveLang, useLangStore } from '../hooks';
import { LanguageList } from '../shell/LanguageSheet';
import { useDocumentTitle } from '../shell/Page';

export default function Welcome() {
  useDocumentTitle('Welcome');
  const navigate = useNavigate();
  const chosen = useLangStore((state) => state.chosen);
  const { setLang } = useActiveLang();
  const [pick, setPick] = useState<LangCode | null>(chosen);

  return (
    <main className="mx-auto min-h-dvh w-full max-w-5xl px-6 pt-[calc(var(--safe-top)+2.5rem)] pb-[calc(var(--safe-bottom)+7rem)] desk:grid desk:grid-cols-[minmax(0,1fr)_26rem] desk:items-center desk:gap-16 desk:px-10 desk:py-16">
      <div>
        <div className="flex items-center gap-3">
          <ThreadMark size={2.5} />
          <span className="display text-2xl text-ink">{BRAND.name}</span>
        </div>
        <h1 className="mt-7 max-w-xl text-3xl text-ink desk:mt-8 desk:text-[3.5rem] desk:leading-[1.04]">{BRAND.tagline}</h1>
        <p className="mt-4 max-w-lg text-base text-muted desk:mt-5 desk:text-lg">
          No chapters to get through and no streaks to lose. Each time you open it, you get what helps most next — and an honest picture of how far you have come.
        </p>
        <svg viewBox="0 0 520 90" className="mt-8 hidden w-full max-w-lg text-thread desk:block" fill="none" aria-hidden="true">
          <path d="M4 78c60 0 70-30 130-30s60 18 120 10 70-40 130-44 80 10 124-8" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          <circle cx="508" cy="6" r="6" fill="var(--saffron)" />
        </svg>
        <ul className="mt-8 hidden max-w-lg flex-col gap-2 text-muted desk:flex">
          <li>Bring any model — a cloud key or your own server.</li>
          <li>Your progress follows you between devices.</li>
          <li>Reviews and the dictionary work offline.</li>
        </ul>
      </div>

      <section aria-labelledby="choose-heading" className="mt-8 desk:mt-0">
        <h2 id="choose-heading" className="text-xl text-ink">
          Which language?
        </h2>
        <p className="mt-1 mb-4 text-sm text-muted">You can add others later.</p>
        <LanguageList value={pick} onChange={setPick} columns={2} />
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-[color-mix(in_oklab,var(--paper)_94%,transparent)] px-6 pt-3 pb-[calc(var(--safe-bottom)+0.75rem)] backdrop-blur-md desk:static desk:mt-6 desk:border-0 desk:bg-transparent desk:p-0 desk:backdrop-blur-none">
          <Button
            size="lg"
            fullWidth
            disabled={pick === null}
            trailing={<ArrowRight className="size-5" />}
            onClick={() => {
              if (!pick) return;
              setLang(pick);
              void navigate('/learn');
            }}
          >
            Begin
          </Button>
          <p className="mt-2.5 text-center text-sm text-muted">
            Been here before?{' '}
            <Link to="/settings" className="font-semibold text-primary-ink underline underline-offset-4">
              Sign in
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
