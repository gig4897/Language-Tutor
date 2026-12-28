import type { SlangEntry } from '@/contracts';
import { ProvenanceNote, Tag } from '@/ui';
import { oneSourcePerHost } from '../../sources';
import { OFFENSIVENESS_LABEL, regionLabel } from '../words/model';

/**
 * A vetted slang entry: who says it, where, how rude it is, and when it was last checked.
 * Slang is only ever shown from the dated, sourced pack — so the provenance line is not optional.
 * (Its register tag sits with the word's other tags, and its example with the other examples.)
 */
export function SlangNote({ entry }: { entry: SlangEntry }) {
  const rude = entry.offensiveness >= 2 || entry.register === 'vulgar';
  const facts: Array<[label: string, value: string]> = [['Where', entry.regions.map(regionLabel).join(', ')]];
  if (entry.literal) facts.push(['Literally', entry.literal]);
  if (entry.firstSeen) facts.push(['Around since', entry.firstSeen]);
  if (entry.origin) facts.push(['Where it comes from', entry.origin]);
  return (
    <section aria-label="How people really use it" className="rounded-lg bg-sunken p-4 desk:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="eyebrow">How people really use it</p>
        <Tag tone={rude ? 'correction' : 'outline'} srPrefix="How rude">
          {OFFENSIVENESS_LABEL[entry.offensiveness]}
        </Tag>
      </div>
      <p className="mt-3 text-base text-ink">{entry.usage}</p>
      {rude ? <p className="mt-2 text-sm font-medium text-terra-ink">Good to recognise when you hear it. Not one to say yourself.</p> : null}
      <dl className="mt-4 flex flex-col gap-2.5 text-sm">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-subtle">{label}</dt>
            <dd className="text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      <ProvenanceNote className="mt-4" asOf={entry.asOf} sources={oneSourcePerHost(entry.sources)} />
    </section>
  );
}
