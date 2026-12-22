import { describe, expect, it } from 'vitest';
import { CombatFx, flightMs, shotEnd, staggerMs } from './combat-fx';
import type { CombatFxEvent } from './combat-fx-events';

const event: CombatFxEvent = { entryId: 'e', mapId: 'map', sourceTokenId: 'a', targetTokenId: 'b', style: 'bolt', color: 0xff0000, element: 'fire', hit: true, critical: false, index: 0, count: 1 };
const anchors: Record<string, { x: number; y: number; radius: number }> = { a: { x: 50, y: 50, radius: 50 }, b: { x: 550, y: 50, radius: 50 } };
const drawn = (fx: CombatFx) => fx.drawing;

describe('combat effect playback', () => {
  it('keeps shots short and staggers many of them within the limit', () => {
    expect(flightMs(100, 50)).toBeLessThan(flightMs(1000, 50));
    expect(flightMs(1e6, 50)).toBe(700);
    expect(staggerMs({ index: 2, count: 3 })).toBe(260);
    expect(staggerMs({ index: 39, count: 40 })).toBeLessThan(1500);
  });

  it('ends on the target on a hit and clear of it on a miss', () => {
    const from = { x: 50, y: 50 };
    const to = { x: 550, y: 50, radius: 50 };
    expect(shotEnd(from, to, { hit: true, index: 0 })).toEqual({ x: 550, y: 50 });
    const past = shotEnd(from, to, { hit: false, index: 0 });
    expect(Math.hypot(past.x - to.x, past.y - to.y)).toBeGreaterThan(to.radius);
  });

  it('draws every style and finishes by itself', () => {
    for (const style of ['slash', 'pierce', 'impact', 'arrow', 'bolt', 'dart', 'burst'] as const) {
      const fx = new CombatFx();
      fx.play([{ ...event, style, critical: true }]);
      const tick = (now: number) => { fx.tick('map', (id) => anchors[id], now); };
      tick(1000);
      tick(1150);
      expect(drawn(fx), style).toBe(true);
      tick(5000);
      expect(drawn(fx), style).toBe(false);
    }
  });

  it('draws every element, in flight and on impact', () => {
    for (const element of ['steel', 'fire', 'frost', 'storm', 'ooze', 'holy', 'shadow', 'arcane'] as const) {
      const fx = new CombatFx();
      fx.play([{ ...event, element }]);
      for (const now of [1000, 1200, 1700]) {
        fx.tick('map', (id) => anchors[id], now);
        expect(drawn(fx), element).toBe(true);
      }
      fx.tick('map', (id) => anchors[id], 5000);
      expect(drawn(fx), element).toBe(false);
      fx.destroy();
    }
  });

  it('stops at once when a token leaves sight or the map changes', () => {
    for (const lost of ['a', 'b', 'map']) {
      const fx = new CombatFx();
      fx.play([event]);
      fx.tick('map', (id) => anchors[id], 1000);
      fx.tick('map', (id) => anchors[id], 1100);
      expect(drawn(fx)).toBe(true);
      fx.tick(lost === 'map' ? 'other' : 'map', (id) => (id === lost ? undefined : anchors[id]), 1120);
      expect(drawn(fx)).toBe(false);
    }
  });
});
