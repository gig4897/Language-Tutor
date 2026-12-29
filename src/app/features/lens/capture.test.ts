import { describe, expect, it } from 'vitest';
import { fitWithin, LENS_MAX_EDGE, visibleRegion } from './capture';

describe('lens capture geometry', () => {
  it('shrinks a photo so its long edge is 1280 px, keeping its shape', () => {
    expect(LENS_MAX_EDGE).toBe(1280);
    expect(fitWithin(4032, 3024)).toEqual({ width: 1280, height: 960 });
    expect(fitWithin(3024, 4032)).toEqual({ width: 960, height: 1280 });
    expect(fitWithin(1920, 1080)).toEqual({ width: 1280, height: 720 });
  });

  it('never enlarges a small picture', () => {
    expect(fitWithin(640, 480)).toEqual({ width: 640, height: 480 });
    expect(fitWithin(0, 0)).toEqual({ width: 0, height: 0 });
  });

  it('sends the part of the frame the learner can actually see (object-fit: cover)', () => {
    // A landscape frame in a portrait viewfinder: the sides are cut off.
    const portrait = visibleRegion({ width: 1920, height: 1080 }, { width: 350, height: 640 });
    expect(portrait.height).toBe(1080);
    expect(portrait.width).toBeCloseTo(1080 * (350 / 640), 5);
    expect(portrait.x).toBeCloseTo((1920 - portrait.width) / 2, 5);
    expect(portrait.y).toBe(0);
    // A portrait frame in a landscape viewfinder: top and bottom are cut off.
    const landscape = visibleRegion({ width: 1080, height: 1920 }, { width: 800, height: 600 });
    expect(landscape.width).toBe(1080);
    expect(landscape.height).toBeCloseTo(1080 * (600 / 800), 5);
    expect(landscape.y).toBeCloseTo((1920 - landscape.height) / 2, 5);
    // Same shape: the whole frame.
    expect(visibleRegion({ width: 1280, height: 720 }, { width: 640, height: 360 })).toEqual({ x: 0, y: 0, width: 1280, height: 720 });
  });

  it('falls back to the whole frame when the box has no size yet', () => {
    expect(visibleRegion({ width: 1280, height: 720 }, { width: 0, height: 0 })).toEqual({ x: 0, y: 0, width: 1280, height: 720 });
    expect(visibleRegion({ width: 0, height: 0 }, { width: 300, height: 300 })).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });
});
