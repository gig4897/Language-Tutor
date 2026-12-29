/**
 * One saved connection: what it is, whether it is the model in use, how it did on the check
 * for the language being learned, and the few things that can be done to it.
 */
import { useId, useState } from 'react';
import type { ConnectionTest, LangCode, ModelConnection } from '@/contracts';
import { Button, Card, Chip, Dialog, Tag, TextField } from '@/ui';
import { modelFailure } from '../account/format';
import { useServices } from '../../services';
import { BoardLine } from '../models/BoardLine';
import { clearCheck } from './check-store';
import { useFitness } from './fitness';
import { FitnessPanel } from './FitnessPanel';
import type { CheckState } from './FitnessPanel';
import { probeConnection, stepText, useProbeRun, wasStopped } from './probe-run';
import { CapabilityList, TestResult } from './TestResult';

function whereItRuns(connection: ModelConnection, presetName: string | undefined): string {
  let host = connection.baseUrl;
  try {
    host = new URL(connection.baseUrl).host;
  } catch {
    // show the address as it was typed
  }
  if (connection.baseUrl.endsWith('/api/model/v1') && typeof window !== 'undefined' && connection.baseUrl.startsWith(window.location.origin)) return 'Your own server';
  if (connection.reach === 'loopback') return `On this computer (${host})`;
  if (connection.reach === 'private') return `Your own server (${host})`;
  return presetName && connection.preset !== 'custom' ? presetName.replace(/\s*\(.*\)$/, '') : host;
}

export interface ConnectionCardProps {
  connection: ModelConnection;
  active: boolean;
  lang: LangCode;
  check: CheckState | null;
  onRunCheck: () => void;
  onCancelCheck: () => void;
  /** The model was changed and re-tested: the check for this language should be run afresh. */
  onModelChanged: (connection: ModelConnection) => void;
  /**
   * Say what the published results say about this model for `lang` (default: yes). Off while
   * no language has been chosen: there is nothing to look it up for.
   */
  board?: boolean;
}

export function ConnectionCard({ connection, active, lang, check, onRunCheck, onCancelCheck, onModelChanged, board = true }: ConnectionCardProps) {
  const { models: hub } = useServices();
  const fitness = useFitness(connection, lang);
  const headingId = useId();
  const listId = useId();
  const [busy, setBusy] = useState<'use' | 'test' | 'model' | 'remove' | null>(null);
  const [test, setTest] = useState<ConnectionTest | null>(null);
  const [editing, setEditing] = useState(false);
  const [model, setModel] = useState(connection.model);
  const [listed, setListed] = useState<string[] | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const probe = useProbeRun();

  const presetName = hub.presets().find((preset) => preset.id === connection.preset)?.name;

  const act = async (kind: NonNullable<typeof busy>, run: () => Promise<void>) => {
    setBusy(kind);
    setProblem(null);
    try {
      await run();
    } catch (error) {
      setProblem(modelFailure(error).hint);
    } finally {
      setBusy(null);
    }
  };

  const retest = () =>
    act('test', async () => {
      setTest(null);
      const outcome = await probe.start((run) => probeConnection(hub, connection.id, run));
      if (outcome.models?.length) setListed(outcome.models);
      // Stopped by the learner: what was known before still stands.
      if (!wasStopped(outcome)) setTest(outcome);
    });

  const openEditor = () => {
    setEditing(true);
    setModel(connection.model);
    if (listed === null) {
      // The list needs the stored key, which only the hub can use — so ask it to look.
      void hub
        .probe(connection.id)
        .then((outcome) => setListed(outcome.models ?? []))
        .catch(() => setListed([]));
    }
  };

  const changeModel = () =>
    act('model', async () => {
      const next = model.trim();
      if (!next || next === connection.model) {
        setEditing(false);
        return;
      }
      const label = connection.label.endsWith(' on this server') ? `${next} on this server` : '';
      // (The hub drops the old model's check results along with the change.)
      const updated = await hub.update(connection.id, { model: next, label });
      setEditing(false);
      const outcome = await probe.start((run) => probeConnection(hub, connection.id, run));
      if (wasStopped(outcome)) return;
      setTest(outcome);
      if (outcome.ok) onModelChanged(updated);
    });

  const remove = () =>
    act('remove', async () => {
      clearCheck(connection.id);
      await hub.remove(connection.id);
      setConfirmRemove(false);
    });

  return (
    <Card as="article" aria-labelledby={headingId} className={active ? '!border-primary' : undefined}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-56">
          <h3 id={headingId} className="font-sans text-base font-semibold break-words text-ink">
            {connection.label}
          </h3>
          <p className="mt-0.5 text-sm break-words text-muted">
            {whereItRuns(connection, presetName)} · {connection.hasKey ? 'key stored on this device' : 'no key needed'}
          </p>
        </div>
        {active ? <Tag tone="primary">In use</Tag> : null}
      </div>

      {/* The project's published results for this model — beside the learner's own check below, never instead of it. */}
      {board && !editing ? <BoardLine className="mt-3" model={connection.model} lang={lang} fitness={fitness} /> : null}

      {editing ? (
        <form
          className="mt-4 flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy) void changeModel();
          }}
        >
          <TextField
            label="Model"
            list={listId}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={model}
            onChange={(event) => setModel(event.target.value)}
            hint={listed === null ? 'Looking up the models this connection can use…' : listed.length > 0 ? `${listed.length} available. Choose one or type its name.` : 'Type the model’s name exactly as the provider writes it.'}
          />
          <datalist id={listId}>
            {(listed ?? []).map((id) => (
              <option key={id} value={id} />
            ))}
          </datalist>
          {listed && listed.length > 1 && listed.length <= 14 ? (
            <div role="group" aria-label="Available models" className="flex flex-wrap gap-2">
              {listed.map((id) => (
                <Chip key={id} selected={model === id} onClick={() => setModel(id)}>
                  {id}
                </Chip>
              ))}
            </div>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" size="sm" loading={busy === 'model'}>
              Use this model
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {probe.running ? (
        <div className="mt-4 flex items-start gap-3 rounded-lg bg-sunken p-3">
          <p className="min-w-0 flex-1 text-sm text-muted" role="status">
            {stepText(probe.step)}
          </p>
          <Button variant="ghost" size="sm" onClick={probe.stop}>
            Stop
          </Button>
        </div>
      ) : test ? (
        <TestResult result={test} className="mt-4" />
      ) : !editing && connection.capabilities ? (
        <CapabilityList capabilities={connection.capabilities} className="mt-3 flex flex-col gap-1.5" />
      ) : null}

      {active ? (
        <div className="mt-4">
          <FitnessPanel lang={lang} fitness={fitness} check={check} onRun={check?.status === 'running' ? undefined : onRunCheck} onCancel={onCancelCheck} />
        </div>
      ) : fitness ? (
        <div className="mt-4">
          <FitnessPanel lang={lang} fitness={fitness} check={null} />
        </div>
      ) : null}

      {problem ? (
        <p role="alert" className="mt-3 text-sm text-terra-ink">
          {problem}
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-x-2 gap-y-2 border-t border-line pt-3">
        {active ? null : (
          <Button size="sm" variant="tonal" loading={busy === 'use'} onClick={() => void act('use', () => hub.setActive(connection.id))}>
            Use this model
          </Button>
        )}
        {editing ? null : (
          <Button size="sm" variant="ghost" onClick={openEditor}>
            Change model
          </Button>
        )}
        <Button size="sm" variant="ghost" loading={busy === 'test'} onClick={() => void retest()}>
          Test again
        </Button>
        <Button size="sm" variant="ghost" className="ms-auto" onClick={() => setConfirmRemove(true)}>
          Remove
        </Button>
      </div>

      <Dialog
        open={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        title="Remove this connection?"
        description={
          connection.hasKey
            ? `“${connection.label}” and its key are erased from this device. The key itself still works with the provider until you revoke it there.`
            : `“${connection.label}” is removed from this device. Your model server is not touched.`
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmRemove(false)}>
              Keep it
            </Button>
            <Button variant="caution" loading={busy === 'remove'} onClick={() => void remove()}>
              Remove
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">Nothing you have learned is affected. Reviews, script practice and the dictionary keep working without a model.</p>
      </Dialog>
    </Card>
  );
}
