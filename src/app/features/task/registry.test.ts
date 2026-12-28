import { describe, expect, it } from 'vitest';
import { registry } from '../stream/registry';
import CheckpointActivity from '../checkpoint/checkpoint';
import { CheckpointActivity as NamedCheckpoint } from '../checkpoint';
import FeedbackActivity from './feedback';
import { FeedbackActivity as NamedFeedback, TaskActivity as NamedTask } from './index';
import TaskActivity from './task';

/** The seam with the stream: it loads these renderers lazily, by kind. */
describe('the stream finds the task, feedback and checkpoint renderers', () => {
  it('registers a loader for each kind that resolves to the default export', async () => {
    expect((await registry.task?.())?.default).toBe(TaskActivity);
    expect((await registry.feedback?.())?.default).toBe(FeedbackActivity);
    expect((await registry.checkpoint?.())?.default).toBe(CheckpointActivity);
  });

  it('exports the same components by name from each directory index', () => {
    expect(NamedTask).toBe(TaskActivity);
    expect(NamedFeedback).toBe(FeedbackActivity);
    expect(NamedCheckpoint).toBe(CheckpointActivity);
  });
});
