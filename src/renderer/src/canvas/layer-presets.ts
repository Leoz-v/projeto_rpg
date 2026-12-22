import type { EffectLayer, MapEffect } from '../../../shared/map-effect';
import { type EffectPreset, mixSound } from './effect-presets';

const BASE: EffectLayer = {
  kind: 'glow', name: '', place: 'target', moment: 'land', delay: 0, duration: 700, matter: 'arcane', color: '#b48cff', blend: 'light', opacity: 0.9,
  fade: 'quick', from: 0.4, to: 1.2, grain: 1, count: 12, spin: 0, rise: 0, sound: null,
};
/** What each kind needs to look right from the first moment. */
const KIND: Record<EffectLayer['kind'], Partial<EffectLayer>> = {
  glow: { from: 0.6, to: 1.6 },
  ring: { from: 0.2, to: 1.6 },
  smoke: { blend: 'solid', color: '#8a8494', from: 0.3, to: 1.4, duration: 1100, fade: 'smooth', opacity: 0.85, count: 8, rise: 0.4 },
  particles: { from: 0.2, to: 2, count: 20, grain: 1.4 },
  rays: { from: 0.4, to: 2, count: 9, spin: 0.1, fade: 'smooth' },
  lightning: { from: 0.8, to: 1.6, count: 6 },
  sigil: { from: 1.3, to: 1.5, count: 6, spin: 0.15, fade: 'hold', duration: 1200 },
};
export const newLayer = (kind: EffectLayer['kind'], change: Partial<EffectLayer> = {}): EffectLayer => ({ ...BASE, ...KIND[kind], ...change, kind });

const base = (matter: MapEffect['matter'], main: string, core: string, spark: string, motion: MapEffect['motion'], leave: string | null, land: string): MapEffect => ({
  motion, matter, colors: { main, core, spark, smoke: null }, size: 1, speed: 1, glow: 1, particles: 1, smoke: 1, trail: 1, weight: 1,
  sounds: { leave: leave === null ? null : mixSound(leave), land: mixSound(land) },
});

/** Examples made of layers, to take apart and learn from. */
export const LAYERED_PRESETS: readonly EffectPreset[] = [
  {
    id: 'layers-ritual', label: 'Ritual arcano', group: 'Com camadas', scene: 'token',
    effect: {
      ...base('arcane', '#b48cff', '#ffffff', '#e0d0ff', 'projectile', 'launch:arcane', 'hit:arcane'),
      advanced: { main: true, layers: [
        newLayer('sigil', { name: 'Círculo de quem lança', place: 'source', moment: 'leave', duration: 900, from: 1.2, to: 1.5 }),
        newLayer('particles', { name: 'Energia reunida', place: 'source', moment: 'leave', duration: 450, from: 2.2, to: 0.3, count: 14 }),
        newLayer('sigil', { name: 'Marca no alvo', duration: 1300, from: 0.8, to: 1.7, spin: -0.2, count: 8 }),
        newLayer('ring', { name: 'Onda', delay: 80, to: 2.2 }),
      ] },
    },
  },
  {
    id: 'layers-pillar', label: 'Julgamento celestial', group: 'Com camadas', scene: 'token',
    effect: {
      ...base('holy', '#ffe27a', '#ffffff', '#fff2b8', 'impact_only', null, 'hit:holy'),
      advanced: { main: false, layers: [
        newLayer('sigil', { name: 'Selo', color: '#ffe27a', from: 1.6, to: 1.4, duration: 1500, count: 8, spin: 0.1 }),
        newLayer('rays', { name: 'Raios', color: '#ffe27a', delay: 200, duration: 1100, to: 2.6, count: 12 }),
        newLayer('glow', { name: 'Clarão', color: '#fff2b8', delay: 250, duration: 800, from: 0.6, to: 1.5 }),
        newLayer('particles', { name: 'Fagulhas que sobem', matter: 'holy', color: '#ffe27a', delay: 300, duration: 1400, from: 0.5, to: 1.1, rise: 1.8, count: 20 }),
      ] },
    },
  },
  {
    id: 'layers-storm', label: 'Tempestade sombria', group: 'Com camadas', scene: 'sphere',
    effect: {
      ...base('shadow', '#8d5bb8', '#b878f0', '#a468dc', 'impact_only', null, 'area:shadow'),
      advanced: { main: true, layers: [
        newLayer('smoke', { name: 'Nuvem', color: '#241433', from: 0.4, to: 1, duration: 1900, count: 24, grain: 0.7, spin: 0.05, opacity: 0.8, rise: 0 }),
        newLayer('lightning', { name: 'Descargas', color: '#b878f0', delay: 200, duration: 900, from: 0.7, to: 0.95, count: 7, sound: mixSound('hit:storm', { volume: 0.6 }) }),
        newLayer('ring', { name: 'Borda', color: '#a468dc', from: 1, to: 1, duration: 1600, fade: 'hold', opacity: 0.6, grain: 0.4 }),
      ] },
    },
  },
];
