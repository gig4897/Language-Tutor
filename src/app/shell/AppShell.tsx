import { ChevronDown, Languages, Settings } from 'lucide-react';
import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { Avatar, Banner, cn, langAttrs, Spinner, Tag, ThreadMark } from '@/ui';
import { BRAND } from '../brand';
import { USING_SAMPLE_SERVICES } from '../composition';
import { useAccount, useActiveLang, useOnline } from '../hooks';
import { useServer } from '../services';
import { InstallCoach } from '../pwa/InstallCoach';
import { LanguageSheet } from './LanguageSheet';
import { NAV_ITEMS } from './nav';

/**
 * The frame around the four destinations: a bottom tab bar on phones, a side rail from 900 px.
 * Settings live behind one quiet entry: a gear when the app keeps everything on this device
 * (the public, app-only site has no accounts), the learner's avatar when it is served by their
 * own server and so has household accounts. Everything else is the screen itself.
 */
export function AppShell() {
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const lastPath = useRef(location.pathname);
  const online = useOnline();
  const [langOpen, setLangOpen] = useState(false);
  const { lang, info, setLang } = useActiveLang();
  const account = useAccount();
  const server = useServer();

  // On navigation, start at the top and move focus to the new screen so keyboard and
  // screen-reader users are not left on the tab they pressed.
  useEffect(() => {
    if (lastPath.current === location.pathname) return; // first render, or a re-run of this effect
    lastPath.current = location.pathname;
    window.scrollTo(0, 0);
    mainRef.current?.focus({ preventScroll: true });
  }, [location.pathname]);

  // Who the settings entry is for depends on how the app is served. The public app has no
  // accounts at all (everything is on this device); a learner's own server adds household ones.
  const where = server.sync
    ? account
      ? { title: account.name ?? account.email, note: 'Account & settings', label: `Account and settings — signed in to this server as ${account.email}` }
      : { title: 'Account & settings', note: 'Not signed in', label: 'Account and settings — not signed in to this server' }
    : { title: 'Settings', note: 'On this device', label: 'Settings — everything is kept on this device' };
  const settingsIcon = server.sync ? (
    <Avatar name={account?.name} email={account?.email} />
  ) : (
    <span aria-hidden="true" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-sunken text-muted">
      <Settings className="size-5" strokeWidth={1.75} />
    </span>
  );

  const languageButton = (className?: string) => (
    <button
      type="button"
      onClick={() => setLangOpen(true)}
      aria-haspopup="dialog"
      className={cn('inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-surface ps-3.5 pe-2.5 text-start hover:border-line-strong', className)}
    >
      <span className="sr-only">Learning </span>
      <span className="tl !text-base !leading-none font-medium whitespace-nowrap" {...langAttrs(lang)}>
        {info.endonym}
      </span>
      <span className="sr-only"> — change language</span>
      <ChevronDown className="size-4 text-muted" aria-hidden="true" />
    </button>
  );

  return (
    <div className="min-h-dvh desk:ps-(--rail-w)">
      <a
        href="#main"
        className="sr-only-focusable fixed start-3 top-3 z-50 rounded-full bg-primary px-4 py-2.5 font-semibold text-on-primary"
        onClick={(event) => {
          event.preventDefault();
          mainRef.current?.focus();
        }}
      >
        Skip to content
      </a>

      {/* Side rail — compact (icons over labels) from 900 px, full width with labels from 1180 px */}
      <div className="fixed inset-y-0 start-0 z-30 hidden w-(--rail-w) flex-col border-e border-line bg-paper px-2 pt-6 pb-5 desk:flex wide:px-4 wide:pt-8 wide:pb-6">
        <Link to="/learn" aria-label={`${BRAND.name} — home`} className="mb-7 flex items-center justify-center gap-3 rounded-lg py-1 wide:mb-9 wide:justify-start wide:px-2">
          <ThreadMark size={2.25} />
          <span className="display hidden text-2xl text-ink wide:block">{BRAND.name}</span>
        </Link>
        <nav aria-label="Primary" className="flex flex-col gap-1">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn(
                  'group flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-2xl text-xs transition-colors duration-150',
                  'wide:min-h-12 wide:flex-row wide:justify-start wide:gap-3.5 wide:rounded-full wide:px-4 wide:text-base',
                  isActive ? 'font-semibold text-primary-ink wide:bg-primary-soft' : 'font-medium text-muted hover:text-ink wide:hover:bg-sunken',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={cn(
                      'inline-flex h-8 w-14 items-center justify-center rounded-full transition-colors duration-150 wide:h-auto wide:w-auto wide:bg-transparent',
                      isActive ? 'bg-primary-soft' : 'group-hover:bg-sunken wide:group-hover:bg-transparent',
                    )}
                  >
                    <Icon className="size-5.5 shrink-0" aria-hidden="true" strokeWidth={isActive ? 2.1 : 1.9} />
                  </span>
                  {label}
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto flex flex-col items-center gap-3 wide:items-stretch">
          {USING_SAMPLE_SERVICES ? (
            <p className="hidden px-2 text-xs text-subtle wide:block">
              <Tag tone="outline">Preview</Tag> <span className="ms-1">sample data</span>
            </p>
          ) : null}
          <div className="hidden wide:block">{languageButton('w-full justify-between')}</div>
          <button
            type="button"
            onClick={() => setLangOpen(true)}
            aria-haspopup="dialog"
            aria-label={`Learning ${info.name} — change language`}
            className="inline-flex size-11 items-center justify-center rounded-full border border-line bg-surface text-muted hover:border-line-strong hover:text-ink wide:hidden"
          >
            <Languages className="size-5" aria-hidden="true" />
          </button>
          <NavLink
            to="/settings"
            aria-label={where.label}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-full transition-colors duration-150 wide:min-h-14 wide:py-1.5 wide:ps-1.5 wide:pe-4',
                isActive ? 'bg-primary-soft' : 'hover:bg-sunken',
              )
            }
          >
            {settingsIcon}
            <span className="hidden min-w-0 wide:block">
              <span className="block truncate text-sm font-semibold text-ink">{where.title}</span>
              <span className="block truncate text-xs text-muted">{where.note}</span>
            </span>
          </NavLink>
        </div>
      </div>

      {/* Top bar — phones */}
      <header className="pt-safe px-safe desk:hidden">
        <div className="flex h-15 items-center gap-3 px-(--page-gutter)">
          <Link to="/learn" aria-label={`${BRAND.name} — home`} className="-ms-1.5 shrink-0 rounded-lg p-1.5">
            <ThreadMark size={2} />
          </Link>
          {languageButton('shrink-0')}
          <span className="flex-1" />
          <NavLink to="/settings" aria-label={where.label} className="-me-1 inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-sunken">
            {server.sync ? <Avatar name={account?.name} email={account?.email} size="sm" /> : <Settings className="size-5.5 text-muted" strokeWidth={1.75} aria-hidden="true" />}
          </NavLink>
        </div>
      </header>

      {online ? null : (
        <div className="mx-auto max-w-[68rem] px-(--page-gutter) pt-2 desk:px-8 desk:pt-6 wide:px-10">
          <Banner tone="offline" live>
            You’re offline. Reviews, script practice and the dictionary still work; the rest picks up when you’re back.
          </Banner>
        </div>
      )}

      <main id="main" ref={mainRef} tabIndex={-1} className="focus:outline-none">
        <Suspense fallback={<ScreenLoading />}>
          <Outlet />
        </Suspense>
      </main>

      {/* Tab bar — phones */}
      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-[color-mix(in_oklab,var(--paper)_92%,transparent)] pb-safe px-safe backdrop-blur-md desk:hidden"
      >
        <ul className="mx-auto flex h-(--tabbar-h) max-w-md items-stretch">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <li key={to} className="flex-1">
              <NavLink to={to} className="group flex h-full flex-col items-center justify-center gap-0.5 rounded-lg">
                {({ isActive }) => (
                  <>
                    <span
                      className={cn(
                        'inline-flex h-7.5 w-14 items-center justify-center rounded-full transition-colors duration-150',
                        isActive ? 'bg-primary-soft text-primary-ink' : 'text-muted group-hover:text-ink',
                      )}
                    >
                      <Icon className="size-5.5" aria-hidden="true" strokeWidth={isActive ? 2.2 : 1.8} />
                    </span>
                    <span className={cn('text-[length:calc(0.8125rem*min(1,1.2/var(--text-scale,1)))] leading-tight', isActive ? 'font-semibold text-ink' : 'font-medium text-muted')}>{label}</span>
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <LanguageSheet
        open={langOpen}
        onClose={() => setLangOpen(false)}
        value={lang}
        onChange={(next) => {
          setLang(next);
          setLangOpen(false);
        }}
      />
      <InstallCoach />
    </div>
  );
}

export function ScreenLoading() {
  return (
    <div className="flex min-h-[50dvh] items-center justify-center text-primary">
      <Spinner size="lg" label="Loading" />
    </div>
  );
}
