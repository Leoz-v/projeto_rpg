import { describe, expect, it } from 'vitest';
import { RenderOnDemand, SAFETY_REDRAW_MS } from './render-on-demand';

describe('RenderOnDemand', () => {
  it('draws the first frame and then rests while nothing changes', () => {
    const frames = new RenderOnDemand();
    expect(frames.take(0, false)).toBe(true);
    expect(frames.take(16, false)).toBe(false);
  });

  it('draws once per request, however many changes came before the frame', () => {
    const frames = new RenderOnDemand();
    frames.take(0, false);
    frames.request();
    frames.request();
    expect(frames.take(16, false)).toBe(true);
    expect(frames.take(32, false)).toBe(false);
  });

  it('draws every frame while something is animating', () => {
    const frames = new RenderOnDemand();
    frames.take(0, false);
    expect(frames.take(16, true)).toBe(true);
    expect(frames.take(32, true)).toBe(true);
    expect(frames.take(48, false)).toBe(false);
  });

  it('redraws from time to time in case a change went unannounced', () => {
    const frames = new RenderOnDemand();
    frames.take(0, false);
    expect(frames.take(SAFETY_REDRAW_MS - 1, false)).toBe(false);
    expect(frames.take(SAFETY_REDRAW_MS, false)).toBe(true);
    expect(frames.take(SAFETY_REDRAW_MS + 16, false)).toBe(false);
  });
});
