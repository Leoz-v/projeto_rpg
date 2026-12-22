import { type Container, Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { type MapEffect, MapEffectSchema } from '../../../shared/map-effect';
import { CombatFx, cuesOf, type FxAnchor, lengthMs } from './combat-fx';
import type { CombatFxEvent } from './combat-fx-events';
import { EFFECT_PRESETS, STAGE, stageEvents, type StageScene } from './effect-presets';
import { recordingOf } from './fx-recordings';

const anchors: Record<string, FxAnchor> = { source: STAGE.source, target: STAGE.target };
const SCENES: readonly StageScene[] = ['token', 'sphere', 'cone', 'line', 'cylinder', 'cube'];

/** Everything an effect draws, frame by frame, as numbers. */
function drawing(events: readonly CombatFxEvent[]): string[] {
  const fx = new CombatFx();
  fx.play(events);
  const marks: string[] = [];
  const read = (node: Container): void => {
    if (!node.visible) return;
    if (node instanceof Graphics) {
      for (const { data } of node.context.instructions) {
        const { style, path } = data as { style?: { color: number; alpha: number }; path?: { instructions: unknown } };
        marks.push(JSON.stringify([style?.color, style?.alpha, path?.instructions]));
      }
    } else if (node.children.length === 0) {
      marks.push([node.x, node.y, node.width, node.height, node.rotation, node.tint, node.alpha].join());
    } else for (const child of node.children) read(child);
  };
  for (let now = 1000; now <= 2800; now += 150) {
    fx.tick('studio', (id) => anchors[id], now);
    read(fx.view);
  }
  fx.destroy();
  return marks;
}

const withoutDesign = (events: readonly CombatFxEvent[]): CombatFxEvent[] => events.map((event) => {
  const plain = { ...event };
  delete plain.design;
  return plain;
});

describe('effect studio presets', () => {
  it('are valid designs and look exactly like the effects of the table', () => {
    for (const { id, scene, effect } of EFFECT_PRESETS) {
      expect(MapEffectSchema.safeParse(effect).success, id).toBe(true);
      const events = stageEvents(effect, scene);
      expect(drawing(events), id).toEqual(drawing(withoutDesign(events)));
    }
  });

  it('sound like the effects of the table', () => {
    const partsOf = (event: CombatFxEvent) => Object.values(cuesOf(event)).map((cue) => {
      const plain = { ...cue };
      delete plain.sound;
      // What is strong is either drawn into the sound or laid over it.
      delete plain.strong;
      return recordingOf(cue)?.parts ?? [{ clip: plain, gain: 1 }];
    });
    for (const { id, scene, effect } of EFFECT_PRESETS) {
      const [event] = stageEvents(effect, scene);
      const [plain] = withoutDesign(event ? [event] : []);
      if (!event || !plain) throw new Error('Missing event');
      expect(partsOf(event).length, id).toBe(partsOf(plain).length);
      expect(JSON.stringify(partsOf(event).map((parts) => parts[0]?.clip)), id).toBe(JSON.stringify(partsOf(plain).map((parts) => parts[0]?.clip)));
    }
  });
});

describe('designs', () => {
  const [base] = EFFECT_PRESETS.filter((preset) => preset.id === 'area-fire').map((preset) => preset.effect);
  if (!base) throw new Error('Missing preset');
  const extremes: Partial<MapEffect>[] = [
    { size: 0.5, speed: 0.5, glow: 0, particles: 0, smoke: 0, trail: 0, weight: 0 }, { size: 2, speed: 2, glow: 2, particles: 2, smoke: 2, trail: 2, weight: 2 },
    { colors: { main: '#00ff00', core: '#ffffff', spark: '#0000ff', smoke: null } },
  ];

  it('draw in every scene at both ends of every control, and finish on time', () => {
    for (const scene of SCENES) {
      for (const motion of ['projectile', 'missiles', 'arrow_shot', 'blade', 'thrust', 'blow', 'impact_only'] as const) {
        for (const extreme of extremes) {
          const effect = { ...base, motion, ...extreme };
          expect(MapEffectSchema.safeParse(effect).success).toBe(true);
          const events = stageEvents(effect, scene);
          const fx = new CombatFx();
          fx.play(events);
          fx.tick('studio', (id) => anchors[id], 0);
          const end = Math.max(...events.map((event) => lengthMs(event, STAGE.source, STAGE.target)));
          fx.tick('studio', (id) => anchors[id], end * 0.6);
          expect(fx.drawing, scene + motion).toBe(true);
          fx.tick('studio', (id) => anchors[id], end + 1);
          expect(fx.drawing, scene + motion).toBe(false);
        }
      }
    }
  });

  it('change only the pace with speed', () => {
    const at = (speed: number, now: number) => {
      const fx = new CombatFx();
      fx.play(stageEvents({ ...base, speed }, 'cone'));
      fx.tick('studio', (id) => anchors[id], 0);
      fx.tick('studio', (id) => anchors[id], now);
      const { x, y, width, height } = fx.view.getBounds();
      return [x, y, width, height].map(Math.round);
    };
    expect(at(2, 200)).toEqual(at(1, 400));
  });

  it('play an imported sound, by its hash and nothing else', () => {
    const sound = { source: 'asset:' + 'a'.repeat(64), volume: 1, pitch: 1, bass: 1, echo: 1 };
    expect(MapEffectSchema.safeParse({ ...base, sounds: { leave: null, land: sound } }).success).toBe(true);
    expect(recordingOf({ moment: 'hit', element: 'fire', sound })?.parts[0]?.clip).toBe(sound.source);
    for (const source of ['asset:short', 'asset:../../x', 'file:../x']) expect(MapEffectSchema.safeParse({ ...base, sounds: { leave: null, land: { ...sound, source } } }).success).toBe(false);
  });

  it('refuse anything that is not appearance', () => {
    for (const broken of [{ size: 9 }, { colors: { ...base.colors, main: 'red' } }, { script: 'x' }, { sounds: { leave: null, land: { source: 'https://a.b/c.mp3', volume: 1, pitch: 1, bass: 1, echo: 1 } } }]) {
      expect(MapEffectSchema.safeParse({ ...base, ...broken }).success).toBe(false);
    }
  });
});
