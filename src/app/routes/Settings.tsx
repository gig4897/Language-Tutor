/**
 * /settings — by design only: language, model connection, the learner's data (with the
 * account, when the app is served by their own server) and accessibility. There are no
 * learning settings — the method is fixed (docs/PLAN.md). Do not add any.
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
          <button type="button" onClick={() => setLangOpen(true)} aria-haspopup="dialog" className="flex min-h-18 w-full items-center gap-4 rounded-xl px-5 py-3 text-start hover:bg-sunken">
            <span className="min-w-0 flex-1">
              <span className="tl tl-sm block !leading-snug font-medium" {...langAttrs(lang)}>
                {info.endonym}
              </span>
              <span className="block text-sm text-muted">
                {info.name} · {info.variety}
              </span>
            </span>
            <span className="text-sm font-semibold text-primary-ink">Change</span>
            <ChevronRight className="size-5 text-muted" aria-hidden="true" />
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
      </Section>

      {server.sync ? (
        <Section title="Account" description="Sign in to this server and your progress follows you from one device to the next.">
          <AccountSection />
          <h3 className="mt-8 text-lg text-ink">Your data</h3>
          <div className="mt-3">
            <DataSection />
          </div>
        </Section>
      ) : (
        <Section title="Your data">
          <DataSection />
          <AllDevicesExplainer />
        </Section>
      )}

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
