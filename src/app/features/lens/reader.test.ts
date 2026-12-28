import { describe, expect, it, vi } from 'vitest';
import type { LearnerState, LensResult } from '@/contracts';
import { ModelError } from '@/contracts/model';
import { createLensReader, lensProblem, viaLine } from './reader';

describe('lens reader', () => {
  it('is one function from an image to a LensResult, backed by the tutor', async () => {
    const result: LensResult = { mode: 'text', lines: [], candidates: [], via: 'vision-model' };
    const lens = vi.fn(async () => result);
    const read = createLensReader({ lens });
    const request = { mode: 'text' as const, imageDataUrl: 'data:image/jpeg;base64,AAAA', lang: 'fr' as const, state: {} as LearnerState };
    expect(await read(request)).toBe(result);
    expect(lens).toHaveBeenCalledWith(request);
  });

  it('tells "no model that can see" apart from an ordinary failure', () => {
    const blind = lensProblem(new ModelError('unsupported', 'Tiny cannot read images.', 'Connect a model that can see images.'), 'text');
    expect(blind).toEqual({ kind: 'needs-vision', message: 'Tiny cannot read images.', hint: 'Connect a model that can see images.' });

    const offline = lensProblem(new ModelError('network', 'The model could not be reached.', 'Check that your server is running.'), 'text');
    expect(offline).toEqual({ kind: 'failed', message: 'The model could not be reached.', hint: 'Check that your server is running.' });
  });

  it('words unreadable output for the mode, with a next step', () => {
    expect(lensProblem(new ModelError('bad-output', 'Invalid JSON'), 'text')).toMatchObject({ kind: 'failed', message: 'The model could not read that picture.', hint: expect.stringContaining('filling the frame') });
    expect(lensProblem(new ModelError('bad-output', 'x', 'Try again with the object centred and well lit.'), 'object')).toMatchObject({
      message: 'The model could not tell what that is.',
      hint: 'Try again with the object centred and well lit.',
    });
    expect(lensProblem(new TypeError('boom'), 'object')).toMatchObject({ kind: 'failed', hint: expect.stringContaining('still here') });
  });

  it('says who read the picture and that it can be wrong', () => {
    expect(viaLine({ via: 'vision-model', mode: 'text' }, 'gemma3:4b')).toBe('Read by your connected model (gemma3:4b). It can make mistakes.');
    expect(viaLine({ via: 'vision-model', mode: 'object' }, null)).toBe('Named by your connected model. It can make mistakes.');
    expect(viaLine({ via: 'ocr-fallback', mode: 'text' }, 'x')).toBe('Read on this device, without a model. It can make mistakes.');
  });
});
