import type { LightPreset, MapEnvironment, TimeOfDay, VisionProfile } from 'rules-engine/vision';
import type { AmbientLight, LightAttachment, NewMapLightSource } from '../../../shared/protocol';

/**
 * Tipos e auxiliares puros para os controles de iluminação, paredes/portas e visão na mesa (nota 0081).
 */

export type WallTool = 'none' | 'wall' | 'door' | 'window' | 'terrain_wall' | 'erase';

export const ENVIRONMENT_LABELS: Record<MapEnvironment, string> = {
  exterior: 'Exterior',
  interior: 'Interior',
};

export const TIME_OF_DAY_LABELS: Record<TimeOfDay, string> = {
  day: 'Dia',
  dawn: 'Amanhecer',
  dusk: 'Entardecer',
  twilight: 'Crepúsculo',
  night: 'Noite',
};

export const AMBIENT_OVERRIDE_LABELS: Record<'auto' | AmbientLight, string> = {
  auto: 'Automática',
  bright: 'Luz clara',
  dim: 'Penumbra',
  darkness: 'Escuridão',
};

/** Arredonda uma coordenada em células para o meio-tile mais próximo (`0.5`), dentro do mapa. */
export function snapWallCoord(cellCoord: number, maxCells: number): number {
  const snapped = Math.round(cellCoord * 2) / 2;
  return Math.max(0, Math.min(maxCells, snapped));
}

/** Constrói um `NewMapLightSource` a partir de uma predefinição SRD de equipamento ou magia. */
export function buildLightInputFromPreset(
  preset: LightPreset,
  attach: LightAttachment,
  spellLink?: { characterId: string; spellId: string },
): NewMapLightSource {
  return {
    name: preset.name,
    kind: preset.kind,
    enabled: true,
    brightFeet: preset.brightFeet,
    dimFeet: preset.dimFeet,
    darknessFeet: preset.darknessFeet,
    spellLevel: preset.spellLevel,
    angleDeg: preset.angleDeg,
    directionDeg: 0,
    color: preset.color,
    flicker: preset.flicker,
    layer: 'surface',
    elevationFeet: 5,
    attach,
    ...(spellLink ? { spell: spellLink } : {}),
  };
}

export interface CustomLightOptions {
  readonly name: string;
  readonly color: string;
  readonly brightFeet: number;
  readonly dimFeet: number;
  readonly flicker: boolean;
}

export const LIGHT_COLOR_SWATCHES: readonly { readonly label: string; readonly hex: string }[] = [
  { label: 'Tocha', hex: '#ff9442' },
  { label: 'Quente', hex: '#ffd28a' },
  { label: 'Branca', hex: '#fff8e8' },
  { label: 'Gelo', hex: '#6ec6ff' },
  { label: 'Arcana', hex: '#b76eff' },
  { label: 'Esmeralda', hex: '#4dff9e' },
  { label: 'Carmesim', hex: '#ff3d4e' },
];

/** Constrói um `NewMapLightSource` personalizado (luz livre sem objeto ou presa a token). */
export function buildCustomLightInput(options: CustomLightOptions, attach: LightAttachment): NewMapLightSource {
  const color = /^#[0-9a-fA-F]{6}$/.test(options.color.trim()) ? options.color.trim().toLowerCase() : '#ff9442';
  const brightFeet = Math.max(0, Math.min(300, Math.round(options.brightFeet)));
  const dimFeet = Math.max(0, Math.min(300, Math.round(options.dimFeet)));
  return {
    name: options.name.trim().slice(0, 80) || 'Luz',
    kind: 'light',
    enabled: true,
    brightFeet,
    dimFeet,
    darknessFeet: 0,
    spellLevel: null,
    angleDeg: 360,
    directionDeg: 0,
    color,
    flicker: options.flicker,
    layer: 'surface',
    elevationFeet: 5,
    attach,
  };
}

/** Resume o `VisionProfile` calculado pela ficha em linhas legíveis em pt-BR. */
export function formatVisionSummary(profile: VisionProfile): string[] {
  if (profile.blinded) {
    const out = ['Cego (sentidos visuais desativados)'];
    if (profile.blindsightFeet > 0) out.push(`Percepção às Cegas: ${profile.blindsightFeet} ft`);
    if (profile.tremorsenseFeet > 0) out.push(`Sentido Sísmico: ${profile.tremorsenseFeet} ft`);
    return out;
  }
  const lines: string[] = [
    profile.normalRangeFeet === null
      ? 'Visão normal: ilimitada (na luz)'
      : `Visão normal: ${profile.normalRangeFeet} ft`,
  ];
  if (profile.darkvisionFeet > 0) {
    lines.push(`Visão no Escuro: ${profile.darkvisionFeet} ft (P&B na escuridão)`);
  }
  if (profile.magicalDarknessVisionFeet > 0) {
    lines.push(`Escuridão mágica: ${profile.magicalDarknessVisionFeet} ft`);
  }
  if (profile.blindsightFeet > 0) {
    lines.push(`Percepção às Cegas: ${profile.blindsightFeet} ft`);
  }
  if (profile.tremorsenseFeet > 0) {
    lines.push(`Sentido Sísmico: ${profile.tremorsenseFeet} ft`);
  }
  if (profile.truesightFeet > 0) {
    lines.push(`Visão Verdadeira: ${profile.truesightFeet} ft`);
  }
  return lines;
}
