import { describe, expect, it } from 'vitest';
import { hasRenderer, registry } from '../stream/registry';
import FeedbackActivity from './feedback';
import { FeedbackActivity as NamedFeedback, TaskActivity as NamedTask } from './index';
import TaskActivity from './task';

/** The seam with the stream: it loads these renderers lazily, by kind. */
describe('the stream finds the task and feedback renderers', () => {
  it('registers a loader for each kind that resolves to the default export', async () => {
    expect((await registry.task?.())?.default).toBe(TaskActivity);
    expect((await registry.feedback?.())?.default).toBe(FeedbackActivity);
  });

  it('exports the same components by name from the directory index', () => {
    expect(NamedTask).toBe(TaskActivity);
    expect(NamedFeedback).toBe(FeedbackActivity);
  });

  it('has no screen for a set exam: the score comes from the activities themselves', () => {
    expect(registry.checkpoint).toBeUndefined();
    expect(hasRenderer('checkpoint')).toBe(false);
  });
});
