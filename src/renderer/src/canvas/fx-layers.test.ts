import { type Container, Sprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { type EffectLayer, LAYER_KINDS, MAX_EFFECT_LAYERS, type MapEffect, MapEffectSchema } from '../../../shared/map-effect';
import { CombatFx, type FxAnchor, timingOf } from './combat-fx';
import type { CombatFxEvent } from './combat-fx-events';
import { designOf, STAGE, stageEvents, type StageScene } from './effect-presets';
import { areaPlace } from './fx-layers';
import type { FxCue } from './fx-sound';
import { LAYERED_PRESETS, newLayer } from './layer-presets';

const anchors: Record<string, FxAnchor> = { source: STAGE.source, target: STAGE.target };
const base = designOf('arcane', 0xb48cff, 'projectile', null, 'hit:arcane');
const layered = (layers: EffectLayer[], change: Partial<MapEffect> = {}, main = false): MapEffect => ({ ...base, ...change, advanced: { main, layers } });
const timing = (effect: MapEffect, scene: StageScene = 'token') => {
  const [event] = stageEvents(effect, scene);
  if (!event) throw new Error('Missing event');
  return timingOf(event, STAGE.source, STAGE.target);
};

function player(events: readonly CombatFxEvent[], sounds: FxCue[] = []) {
  const fx = new CombatFx((cue) => { sounds.push(cue); }, () => false);
  fx.play(events);
  fx.tick('studio', (id) => anchors[id], 0);
  return { fx, at: (now: number) => { fx.tick('studio', (id) => anchors[id], now); return fx.drawing; } };
}
const sprites = (node: Container): Sprite[] => (!node.visible ? [] : node instanceof Sprite ? [node] : node.children.flatMap(sprites));
const shown = (node: Container): number => sprites(node).length;

describe('effect layers (note 0291)', () => {
  it('ship as valid examples that draw and end on time', () => {
    for (const { id, scene, effect } of LAYERED_PRESETS) {
      expect(MapEffectSchema.safeParse(effect).success, id).toBe(true);
      const { land, end } = timing(effect, scene);
      const { at } = player(stageEvents(effect, scene));
      expect(at(land + 350), id).toBe(true);
      expect(at(end + 1), id).toBe(false);
    }
  });

  it('draw every kind in every scene, at both ends of every control', () => {
    const extremes: Partial<EffectLayer>[] = [
      {}, { blend: 'solid', from: 4, to: 0, count: 40, grain: 3, spin: 2, rise: 3, opacity: 1, fade: 'hold' }, { from: 0.1, to: 0.1, count: 1, grain: 0.2, spin: -2, fade: 'smooth' },
    ];
    for (const scene of ['token', 'sphere', 'cone', 'line', 'cylinder', 'cube'] as const) {
      for (const kind of LAYER_KINDS) {
        for (const extreme of extremes) {
          const effect = layered([newLayer(kind, { ...extreme, duration: 1000 })]);
          expect(MapEffectSchema.safeParse(effect).success).toBe(true);
          const { land, end } = timing(effect, scene);
          const { fx, at } = player(stageEvents(effect, scene));
          expect(at(land - 20), scene + kind).toBe(false);
          expect(at(land + 400), scene + kind).toBe(true);
          const { width, height, x, y } = fx.view.getBounds();
          expect([width, height, x, y].every(Number.isFinite), scene + kind).toBe(true);
          expect(at(end + 1), scene + kind).toBe(false);
        }
      }
    }
  });

  it('follow the clock: leaving, flying and landing, at the speed of the effect', () => {
    const at = (layer: Partial<EffectLayer>, now: number) => {
      const { fx, at: go } = player(stageEvents(layered([newLayer('glow', { duration: 200, fade: 'hold', ...layer })]), 'token'));
      return go(now) ? Math.round(sprites(fx.view)[0]?.x ?? 0) : undefined;
    };
    expect(at({ place: 'source', moment: 'leave' }, 100)).toBe(STAGE.source.x);
    expect(at({ place: 'target', moment: 'leave', delay: 300 }, 100)).toBeUndefined();
    const { land } = timing(layered([]));
    const flying = at({ place: 'path', moment: 'leave', duration: 4000 }, land / 2) ?? 0;
    expect(flying).toBeGreaterThan(STAGE.source.x + 100);
    expect(flying).toBeLessThan(STAGE.target.x - 100);
    expect(at({ place: 'target' }, land + 100)).toBe(STAGE.target.x);

    const slow = timing(layered([newLayer('ring', { delay: 1000, duration: 2000 })]));
    const fast = timing(layered([newLayer('ring', { delay: 1000, duration: 2000 })], { speed: 2 }));
    expect(slow.end).toBe(slow.land + 3000);
    expect(fast.end).toBeCloseTo(slow.end / 2);
  });

  it('keep the main effect unless it is hidden, and never land on a miss', () => {
    const at = 100;
    const drawn = (main: boolean) => player(stageEvents(layered([], {}, main), 'token')).at(at);
    expect(drawn(true)).toBe(true);
    expect(drawn(false)).toBe(false);
    const effect = layered([newLayer('glow', { sound: { source: 'mix:hit:fire', volume: 1, pitch: 1, bass: 1, echo: 1 } })]);
    const [event] = stageEvents(effect, 'token');
    if (event?.style === 'area' || !event) throw new Error('Missing event');
    const sounds: FxCue[] = [];
    const { fx, at: go } = player([{ ...event, hit: false }], sounds);
    go(timing(effect).land + 100);
    expect(shown(fx.view)).toBe(0);
    expect(sounds).toEqual([]);
  });

  it('sound once each, when they start', () => {
    const sound = (source: string) => ({ source, volume: 1, pitch: 1, bass: 1, echo: 1 });
    const sounds: FxCue[] = [];
    const effect = layered([newLayer('glow', { moment: 'leave', delay: 50, sound: sound('mix:launch:fire') }), newLayer('ring', { delay: 200, sound: sound('mix:hit:frost') })], { sounds: { leave: null, land: null } });
    const { land } = timing(effect);
    const { at } = player(stageEvents(effect, 'token'), sounds);
    const heard = () => sounds.map((cue) => cue.sound?.source);
    at(40);
    expect(heard()).toEqual([]);
    at(60);
    at(70);
    expect(heard()).toEqual(['mix:launch:fire']);
    at(land + 190);
    expect(heard()).toHaveLength(1);
    at(land + 210);
    at(land + 220);
    expect(heard()).toEqual(['mix:launch:fire', 'mix:hit:frost']);
  });

  it('share the pieces when many effects play at once', () => {
    const effect = layered([newLayer('glow', { duration: 3000, fade: 'hold' }), newLayer('smoke', { count: 40, duration: 3000, fade: 'hold' })], { motion: 'impact_only' });
    const [event] = stageEvents(effect, 'token');
    if (!event) throw new Error('Missing event');
    const pieces = (count: number) => {
      const { fx, at } = player(Array.from({ length: count }, (_, index) => ({ ...event, index, count })));
      at(2000);
      return shown(fx.view);
    };
    expect(pieces(24)).toBeLessThan(pieces(1) * 9);
  });

  it('stay inside the area they cover', () => {
    const [cone] = stageEvents(base, 'cone');
    if (cone?.style !== 'area') throw new Error('Missing area');
    const { x, y, radius } = areaPlace(cone.shape);
    expect(radius).toBeGreaterThan(100);
    expect(x).toBeGreaterThan(250 + radius);
    expect(Math.round(y)).toBe(350);
  });

  it('are limited in number, time and pieces', () => {
    const many = (count: number, pieces: number) => MapEffectSchema.safeParse(layered(Array.from({ length: count }, () => newLayer('particles', { count: pieces })))).success;
    expect(many(MAX_EFFECT_LAYERS, 20)).toBe(true);
    expect(many(MAX_EFFECT_LAYERS + 1, 1)).toBe(false);
    expect(many(MAX_EFFECT_LAYERS, 40)).toBe(false);
    expect(MapEffectSchema.safeParse(layered([newLayer('glow', { duration: 60_000 })])).success).toBe(false);
  });
});
