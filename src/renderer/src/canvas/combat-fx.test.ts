import { describe, expect, it } from 'vitest';
import { Text } from 'pixi.js';
import { CombatFx, flightMs, shotEnd, staggerMs, verdictOf, wordingOf } from './combat-fx';
import type { AreaFxEvent, HpFxEvent, TokenFxEvent } from './combat-fx-events';
import { AREA_MS, fillingOf, outline } from './fx-area';

const event: TokenFxEvent = { entryId: 'e', mapId: 'map', sourceTokenId: 'a', targetTokenId: 'b', style: 'bolt', color: 0xff0000, element: 'fire', hit: true, critical: false, index: 0, count: 1 };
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
    for (const element of ['steel', 'fire', 'frost', 'storm', 'sonic', 'ooze', 'holy', 'shadow', 'arcane'] as const) {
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

describe('area playback', () => {
  const circle = { shape: 'circle', center: { x: 5, y: 5 }, radius: 20 } as const;
  const shapes = [
    circle,
    { shape: 'cone', origin: { x: 1, y: 5 }, angle: 0.4, length: 30 },
    { shape: 'line', origin: { x: 1, y: 5 }, angle: 0.4, length: 60, width: 5 },
    { shape: 'square', corner: { x: 3, y: 3 }, size: 15 },
    { shape: 'emanation', around: { x: 5, y: 5, size: 'medium' }, radius: 10 },
  ] as const;
  const area: AreaFxEvent = { entryId: 'e', mapId: 'map', style: 'area', shape: circle, arrival: 'none', witnessIds: [], color: 0xff0000, element: 'fire', index: 0, count: 1 };

  it('fills each shape up to its exact edge, in map units', () => {
    const widest = (points: readonly { x: number; y: number }[]) => Math.max(...points.map((p) => Math.hypot(p.x - 500, p.y - 500)));
    expect(widest(outline(circle))).toBeCloseTo(400);
    expect(widest(fillingOf(circle).spots.map((spot) => spot.to))).toBeLessThan(400);
    expect(Math.max(...outline(shapes[3]).map((p) => p.x))).toBeCloseTo(600);
    // Half a cell of the creature plus two cells around it.
    expect(Math.max(...outline(shapes[4]).map((p) => p.x))).toBeCloseTo(800);
  });

  it('draws every shape and element and finishes by itself', () => {
    for (const shape of shapes) {
      for (const element of ['steel', 'fire', 'frost', 'storm', 'sonic', 'ooze', 'holy', 'shadow', 'arcane'] as const) {
        const fx = new CombatFx();
        fx.play([{ ...area, shape, element, arrival: 'fall' }]);
        for (const now of [1000, 1100, 1500]) fx.tick('map', () => undefined, now);
        expect(drawn(fx), shape.shape + element).toBe(true);
        fx.tick('map', () => undefined, 1000 + AREA_MS * 2);
        expect(drawn(fx), shape.shape + element).toBe(false);
      }
    }
  });

  it('lies on the ground of a tilted view, and shows nothing behind its camera', () => {
    const at = (lens?: Parameters<CombatFx['tick']>[3]) => {
      const fx = new CombatFx();
      fx.play([area]);
      for (const now of [1000, 1300]) fx.tick('map', () => undefined, now, lens);
      return fx;
    };
    const flat = at().view.getBounds();
    const tilted = at((x, y, rise) => ({ x: x / 2, y: y / 4 - rise / 2, scale: 0.5 })).view.getBounds();
    // Slanted strokes turn a little under the tilt, so the edges are not exact.
    expect(Math.abs(tilted.width / (flat.width / 2) - 1)).toBeLessThan(0.05);
    expect(tilted.height).toBeLessThan(flat.height / 2);
    expect(drawn(at(() => undefined))).toBe(false);
  });

  it('waits for the shot to arrive and stops when the map changes', () => {
    const fx = new CombatFx();
    fx.play([{ ...area, arrival: 'shot', sourceTokenId: 'a' }]);
    fx.tick('map', (id) => anchors[id], 1000);
    fx.tick('map', (id) => anchors[id], 1000 + AREA_MS);
    expect(drawn(fx)).toBe(true);
    fx.tick('other', (id) => anchors[id], 1010 + AREA_MS);
    expect(drawn(fx)).toBe(false);
  });
});

describe('words over the token', () => {
  const hp: HpFxEvent = { entryId: 'e', mapId: 'map', style: 'hp', targetTokenId: 'b', change: 'damage', amount: 12, color: 0xff0000, element: 'steel', index: 0, count: 1 };
  const words = (fx: CombatFx) => fx.labels.children.filter((child): child is Text => child instanceof Text && child.visible);

  it('names misses, criticals and hit points', () => {
    expect(verdictOf({ ...event, hit: false })?.text).toBe('Errou');
    expect(verdictOf({ ...event, critical: true })?.text).toBe('Crítico!');
    expect(verdictOf(event)).toBeUndefined();
    expect(wordingOf(hp)?.text).toBe('\u221212');
    expect(wordingOf({ ...hp, amount: 0 })?.text).toBe('Sem dano');
    expect(wordingOf({ ...hp, change: 'healing', amount: 8 })?.text).toBe('+8');
    expect(wordingOf({ ...hp, change: 'temporary', amount: 5 })?.text).toBe('+5 temp.');
    const unseen: HpFxEvent = { ...hp, change: 'healing' };
    delete unseen.amount;
    expect(wordingOf(unseen)).toBeUndefined();
  });

  it('waits for the shot to arrive before saying it missed', () => {
    const fx = new CombatFx();
    fx.play([{ ...event, hit: false }]);
    const tick = (now: number) => { fx.tick('map', (id) => anchors[id], now); };
    tick(1000);
    tick(1000 + flightMs(500, 50) - 20);
    expect(words(fx)).toHaveLength(0);
    tick(1000 + flightMs(500, 50) + 60);
    expect(words(fx).map((label) => label.text)).toEqual(['Errou']);
    tick(4000);
    expect(drawn(fx)).toBe(false);
  });

  it('stacks numbers on the same token without covering any', () => {
    const fx = new CombatFx();
    fx.play([0, 1, 2].map((index) => ({ ...hp, amount: index + 1, index, count: 3 })));
    for (let now = 1000; now <= 1500; now += 20) fx.tick('map', (id) => anchors[id], now);
    const heights = words(fx).map((label) => label.y);
    expect(heights).toHaveLength(3);
    expect((heights[0] ?? 0) - (heights[1] ?? 0)).toBeGreaterThan(30);
    expect((heights[1] ?? 0) - (heights[2] ?? 0)).toBeGreaterThan(30);
  });
});

describe('sound cues', () => {
  const heard = (events: Parameters<CombatFx['play']>[0], until: number) => {
    const cues: string[] = [];
    const fx = new CombatFx((cue) => { cues.push([cue.moment, cue.weapon ?? cue.element].join(' ')); });
    fx.play(events);
    for (let now = 1000; now <= 1000 + until; now += 16) fx.tick('map', (id) => anchors[id], now);
    return cues;
  };
  const flight = flightMs(500, 50);

  it('sounds once when it leaves and once when it lands', () => {
    expect(heard([event], flight - 30)).toEqual(['launch fire']);
    expect(heard([event], 3000)).toEqual(['launch fire', 'hit fire']);
    expect(heard([{ ...event, hit: false }], 3000)).toEqual(['launch fire']);
  });

  it('tells weapons apart and gives areas their own', () => {
    const steel = { ...event, element: 'steel' } as const;
    expect(heard([{ ...steel, style: 'slash' }], 3000)).toEqual(['swing blade', 'hit blade']);
    expect(heard([{ ...steel, style: 'impact' }], 3000)).toEqual(['swing club', 'hit club']);
    expect(heard([{ ...steel, style: 'arrow' }], 3000)).toEqual(['launch arrow', 'hit arrow']);
    expect(heard([{ entryId: 'e', mapId: 'map', style: 'area', shape: { shape: 'circle', center: { x: 5, y: 1 }, radius: 10 }, arrival: 'none', witnessIds: [], color: 1, element: 'frost', index: 0, count: 1 }], 3000)).toEqual(['area frost']);
  });

  it('is silent for words alone and for damage that already landed', () => {
    const hp = { entryId: 'e', mapId: 'map', style: 'hp', targetTokenId: 'b', amount: 3, color: 1, element: 'holy', index: 0, count: 1 } as const;
    expect(heard([{ ...event, style: 'words', critical: true }, { ...hp, change: 'damage' }, { ...hp, change: 'healing', plain: true }], 3000)).toEqual([]);
    expect(heard([{ ...hp, change: 'healing' }], 3000)).toEqual(['heal holy']);
  });
});
