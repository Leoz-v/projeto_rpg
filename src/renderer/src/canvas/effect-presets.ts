import type { AreaTemplate as AreaShape } from 'rules-engine/areas';
import type { EffectMatter, EffectScene, EffectSound, MapEffect } from '../../../shared/map-effect';
import { type AreaFxEvent, LOOKS, MOTIONS, type TokenFxEvent } from './combat-fx-events';
import { hex, MATTER } from './fx-elements';

export type StageScene = EffectScene;
export interface EffectPreset { id: string; label: string; group: string; scene: StageScene; effect: MapEffect }

const css = (color: number): string => '#' + color.toString(16).padStart(6, '0');
export const mixSound = (name: string, change: Partial<EffectSound> = {}): EffectSound => ({ source: `mix:${name}`, volume: 1, pitch: 1, bass: 1, echo: 1, ...change });

/** The app's own look for a matter, written down as a design. */
export function designOf(matter: EffectMatter, color: number, motion: MapEffect['motion'], leave: string | null, land: string): MapEffect {
  const { core, spark, smoke } = MATTER[matter];
  return {
    motion, matter,
    colors: { main: css(color), core: css(core), spark: css(spark), smoke: smoke === undefined ? null : css(smoke) },
    size: 1, speed: 1, glow: 1, particles: 1, smoke: 1, trail: 1, weight: 1,
    sounds: { leave: leave === null ? null : mixSound(leave), land: mixSound(land) },
  };
}

const MAGIC: readonly (readonly [string, string, keyof typeof LOOKS])[] = [
  ['fire', 'Fogo', 'fire'], ['frost', 'Gelo', 'cold'], ['storm', 'Raio', 'lightning'], ['sonic', 'Trovejante', 'thunder'], ['acid', 'Ácido', 'acid'],
  ['poison', 'Veneno', 'poison'], ['holy', 'Radiante', 'radiant'], ['shadow', 'Necrótico', 'necrotic'], ['arcane', 'Energia', 'force'], ['psychic', 'Psíquico', 'psychic'],
];
const steel = LOOKS.slashing.color;

/** Every effect the app ships, as a starting point. */
export const EFFECT_PRESETS: readonly EffectPreset[] = [
  { id: 'sword', label: 'Espada', group: 'Armas', scene: 'token', effect: designOf('steel', steel, 'blade', 'swing:blade', 'hit:blade') },
  { id: 'spear', label: 'Lança', group: 'Armas', scene: 'token', effect: designOf('steel', steel, 'thrust', 'swing:point', 'hit:point') },
  { id: 'hammer', label: 'Martelo', group: 'Armas', scene: 'token', effect: designOf('steel', steel, 'blow', 'swing:club', 'hit:club') },
  { id: 'arrow', label: 'Flecha', group: 'Armas', scene: 'token', effect: designOf('steel', steel, 'arrow_shot', 'launch:arrow', 'hit:arrow') },
  { id: 'missiles', label: 'Mísseis Mágicos', group: 'Projéteis', scene: 'token', effect: designOf('arcane', LOOKS.force.color, 'missiles', 'launch:arcane', 'hit:arcane') },
  ...MAGIC.map(([id, label, type]): EffectPreset => {
    const { element, color } = LOOKS[type];
    return { id: `bolt-${id}`, label: `Projétil: ${label}`, group: 'Projéteis', scene: 'token', effect: designOf(element, color, 'projectile', `launch:${element}`, `hit:${element}`) };
  }),
  ...MAGIC.map(([id, label, type]): EffectPreset => {
    const { element, color } = LOOKS[type];
    return { id: `area-${id}`, label: id === 'fire' ? 'Bola de Fogo' : `Explosão: ${label}`, group: 'Áreas', scene: 'sphere', effect: designOf(element, color, 'projectile', `launch:${element}`, `area:${element}`) };
  }),
];

/** The studio's stage, in map units: who acts on the left, the target on the right. */
export const STAGE = { width: 1200, height: 700, source: { x: 200, y: 350, radius: 50 }, target: { x: 850, y: 350, radius: 50 }, near: { x: 640, y: 350, radius: 50 } } as const;
const CELL = 100;

const SHAPES: Record<Exclude<StageScene, 'token'>, AreaShape> = {
  sphere: { shape: 'circle', center: { x: STAGE.target.x / CELL, y: STAGE.target.y / CELL }, radius: 15 },
  cylinder: { shape: 'circle', center: { x: STAGE.target.x / CELL, y: STAGE.target.y / CELL }, radius: 15 },
  cone: { shape: 'cone', origin: { x: 2.5, y: 3.5 }, angle: 0, length: 40 },
  line: { shape: 'line', origin: { x: 2.5, y: 3.5 }, angle: 0, length: 45, width: 5 },
  cube: { shape: 'square', corner: { x: 7, y: 2 }, size: 15 },
};

/** A blow is struck from close by; everything else crosses the stage. */
export const isMelee = ({ motion }: MapEffect): boolean => motion === 'blade' || motion === 'thrust' || motion === 'blow';

export function stageEvents(effect: MapEffect, scene: StageScene): (TokenFxEvent | AreaFxEvent)[] {
  const base = { entryId: 'studio', mapId: 'studio', color: hex(effect.colors.main), element: effect.matter, design: effect };
  if (scene === 'token') {
    const count = effect.motion === 'missiles' ? 3 : 1;
    return Array.from({ length: count }, (_, index) => ({ ...base, sourceTokenId: 'source', targetTokenId: 'target', style: MOTIONS[effect.motion], hit: true, critical: false, index, count }));
  }
  const flies = effect.motion === 'projectile' || effect.motion === 'missiles' || effect.motion === 'arrow_shot';
  // The same choice the table makes from the spell's area.
  const round = scene === 'sphere' || scene === 'cylinder';
  const arrival = round && flies ? 'shot' : scene === 'cylinder' && effect.motion !== 'impact_only' ? 'fall' : 'none';
  return [{ ...base, style: 'area', shape: SHAPES[scene], arrival, witnessIds: [], index: 0, count: 1, ...(arrival === 'shot' || effect.advanced ? { sourceTokenId: 'source' } : {}) }];
}
