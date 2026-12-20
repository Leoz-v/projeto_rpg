import { z } from 'zod';
import type { DiceStyle } from '../../../../shared/protocol';
import { defaultFinish, type DieFinish } from './media';
import type { EffectRule } from './face-art';

function theme(name: string, body: string, ink: string, edge: string, material: DiceStyle['material'],
  finish: Partial<DieFinish>, effect: EffectRule['effect']) {
  const style: DiceStyle = { diceColor: body, labelColor: ink, outlineColor: '#10101b', edgeColor: edge, material, texture: 'none' };
  const rules: EffectRule[] = [{ when: 'maximum', effect }];
  return { name, style, finish: { ...defaultFinish, ...finish }, rules };
}

export const diceThemes = {
  spectrum: theme('Spectrum', '#16142b', '#fffaf6', '#ba9fff', 'plastic', { spectrum: true }, 'helix'),
  foundry: theme('Forja vulcânica', '#622114', '#fff4ca', '#ff9947', 'stone',
    { pattern: 'lava', coating: 'luminous', motion: 'rise', speed: 0.5 }, 'embers'),
  polar: theme('Gelo polar', '#467c9e', '#f5ffff', '#bdfbff', 'glass',
    { pattern: 'ice', coating: 'frosted', motion: 'flow', speed: 0.5 }, 'frost'),
  celestial: theme('Céu astral', '#231648', '#fcdeff', '#d19dff', 'plastic',
    { pattern: 'stars', coating: 'iridescent', motion: 'spin', speed: 0.25 }, 'vortex'),
  relic: theme('Relíquia de bronze', '#885529', '#fff5b0', '#ffcb74', 'metal',
    { pattern: 'bronze', coating: 'base' }, 'radiance'),
  grove: theme('Bosque encantado', '#164f39', '#edffc3', '#b7cf78', 'wood',
    { pattern: 'wood', coating: 'resin' }, 'sparkles'),
} as const;
export type DiceTheme = keyof typeof diceThemes;
export const ThemeSchema = z.enum(Object.keys(diceThemes) as DiceTheme[]);
