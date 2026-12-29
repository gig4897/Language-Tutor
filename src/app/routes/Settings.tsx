/**
 * /settings — by design only: language, model connection, the learner's data, the account (when
 * the app is served by their own server), accessibility, and about/privacy. There are no
 * learning settings — the method is fixed (docs/PLAN.md). Do not add any.
 *
 * Heading outline (h2): Language · Model · Your data · Account (own server only) ·
 * Accessibility · About and privacy. Tests pin it; keep sub-headings at h3.
 */
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { buttonClasses, Card, FitnessTag, langAttrs, Tag } from '@/ui';
import { USING_SAMPLE_SERVICES } from '../composition';
import { AccountSection } from '../features/account/AccountSection';
import { useFitness } from '../features/connect/fitness';
import { A11ySettings } from '../features/settings/A11ySettings';
import { AboutPrivacy } from '../features/settings/AboutPrivacy';
import { AllDevicesExplainer, DataSection } from '../features/settings/DataSection';
import { useActiveLang, useModelConnections } from '../hooks';
import { useServer } from '../services';
import { LanguageSheet } from '../shell/LanguageSheet';
import { Page, Section } from '../shell/Page';

export default function Settings() {
  const { lang, info, setLang } = useActiveLang();
  const server = useServer();
  const model = useModelConnections();
  const fitness = useFitness(model.active, lang);
  const [langOpen, setLangOpen] = useState(false);

  return (
    <Page title="Settings" width="reading">
      <Section title="Language">
        <Card padding="none">
          <button type="button" onClick={() => setLangOpen(true)} aria-haspopup="dialog" className="flex min-h-18 w-full flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-5 py-3 text-start hover:bg-sunken">
            <span className="min-w-0 flex-1 basis-48">
              <span className="tl tl-sm block text-left !leading-snug font-medium" {...langAttrs(lang)}>
                {info.endonym}
              </span>
              <span className="block text-sm text-muted">
                {info.name} · {info.variety}
              </span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-2 text-sm font-semibold text-primary-ink">
              Change
              <ChevronRight className="size-5 text-muted" aria-hidden="true" />
            </span>
          </button>
        </Card>
        <p className="mt-3 text-sm text-muted">{info.varietyNote}</p>
      </Section>

      <Section title="Model" description="The tutor is a model you choose. Its key is stored on this device only and is never synced.">
        <Card className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="font-medium break-words text-ink">{model.connected ? model.label : 'No model connected'}</p>
            <p className="text-sm text-muted">{model.connected ? 'Used for stories, conversation, feedback and the camera.' : 'Reviews, script practice and the dictionary work without one.'}</p>
            {model.connected && fitness ? <FitnessTag className="mt-2" verdict={fitness.verdict} language={info.name} /> : null}
          </div>
          <Link to="/connect" className={buttonClasses({ variant: model.connected ? 'secondary' : 'primary', size: 'md' })}>
            {model.connected ? 'Manage' : 'Connect a model'}
          </Link>
        </Card>
        <p className="mt-3 text-sm text-muted">
          Which models teach {info.name} well?{' '}
          <Link to={`/models?lang=${lang}`} className="font-semibold text-primary-ink underline underline-offset-4">
            See the models we recommend
          </Link>
        </p>
      </Section>

      <Section title="Your data">
        <DataSection />
        {server.sync ? null : <AllDevicesExplainer />}
      </Section>

      {/* Accounts exist only when the app is served by the learner's own server. */}
      {server.sync ? (
        <Section title="Account" description="Sign in to this server and your progress follows you from one device to the next.">
          <AccountSection />
        </Section>
      ) : null}

      <Section title="Accessibility" description="These apply everywhere, straight away.">
        <A11ySettings />
      </Section>

      <AboutPrivacy />

      {USING_SAMPLE_SERVICES ? (
        <p className="mt-8 text-sm text-subtle">
          <Tag tone="outline">Preview</Tag> <span className="ms-1.5">This build runs on sample data. Nothing you do here is saved.</span>
        </p>
      ) : null}

      <LanguageSheet
        open={langOpen}
        onClose={() => setLangOpen(false)}
        value={lang}
        onChange={(next) => {
          setLang(next);
          setLangOpen(false);
        }}
      />
    </Page>
  );
}
