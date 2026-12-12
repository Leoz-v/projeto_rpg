import type { Graphics } from 'pixi.js';
import type { Token } from '../../../shared/protocol';
import { type TokenMarkerPart, tokenTargetMarker } from './token-indicators';

/**
 * Mira de tokens (nota 0122): modos de clique, comportamento de seleção
 * (padrão / fixo), mira por gabarito de área, estilos de retículo e
 * indicadores (bolinhas coloridas ou retratos) para alvos de outros jogadores.
 */

export type TargetingMode = 'default' | 'alt-click' | 'always';
export type ReleaseBehavior = 'standard' | 'sticky';
export type ReticleStyle =
  | 'default'
  | 'crosshair1'
  | 'crosshair2'
  | 'bullseye1'
  | 'bullseye2'
  | 'better-target'
  | 'custom-image';
export type PipPosition = 'topleft' | 'topright' | 'bottomleft' | 'bottomright' | 'centertop' | 'centerbottom';

export interface TargetingSettings {
  mode: TargetingMode;
  releaseBehavior: ReleaseBehavior;
  templateTargeting: boolean;
  indicatorStyle: ReticleStyle;
  /** Cor em `#rrggbb`, ou vazio para cor por disposição do token. */
  indicatorColor: string;
  usePlayerColor: boolean;
  customImageUrl: string;
  customImageScale: number;
  portraitPips: boolean;
  useTokenImage: boolean;
  pipPosition: PipPosition;
  insidePips: boolean;
  pipSize: number;
  pipOffset: number;
  pipImgScale: number;
  pipOffsetX: number;
  pipOffsetY: number;
  borderThickness: number;
}

export const DEFAULT_TARGETING_SETTINGS: TargetingSettings = {
  mode: 'alt-click',
  releaseBehavior: 'standard',
  templateTargeting: true,
  indicatorStyle: 'default',
  indicatorColor: '',
  usePlayerColor: false,
  customImageUrl: '',
  customImageScale: 1,
  portraitPips: false,
  useTokenImage: false,
  pipPosition: 'topleft',
  insidePips: false,
  pipSize: 12,
  pipOffset: 16,
  pipImgScale: 1,
  pipOffsetX: 0,
  pipOffsetY: 0,
  borderThickness: 2,
};

export interface TargetPipEntry {
  playerId: string;
  displayName: string;
  color: number;
  imageSha: string | null;
}

const STORAGE_KEY = 'vtt.targetingSettings';

const VALID_MODES = new Set<TargetingMode>(['default', 'alt-click', 'always']);
const VALID_RELEASE = new Set<ReleaseBehavior>(['standard', 'sticky']);
const VALID_STYLES = new Set<ReticleStyle>([
  'default',
  'crosshair1',
  'crosshair2',
  'bullseye1',
  'bullseye2',
  'better-target',
  'custom-image',
]);
const VALID_PIP_POSITIONS = new Set<PipPosition>([
  'topleft',
  'topright',
  'bottomleft',
  'bottomright',
  'centertop',
  'centerbottom',
]);

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function loadTargetingSettings(): TargetingSettings {
  try {
    if (typeof window === 'undefined') return { ...DEFAULT_TARGETING_SETTINGS };
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TARGETING_SETTINGS };
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return { ...DEFAULT_TARGETING_SETTINGS };
    const rec = parsed as Record<string, unknown>;
    return {
      mode: VALID_MODES.has(rec.mode as TargetingMode) ? (rec.mode as TargetingMode) : DEFAULT_TARGETING_SETTINGS.mode,
      releaseBehavior: VALID_RELEASE.has(rec.releaseBehavior as ReleaseBehavior)
        ? (rec.releaseBehavior as ReleaseBehavior)
        : DEFAULT_TARGETING_SETTINGS.releaseBehavior,
      templateTargeting:
        typeof rec.templateTargeting === 'boolean' ? rec.templateTargeting : DEFAULT_TARGETING_SETTINGS.templateTargeting,
      indicatorStyle: VALID_STYLES.has(rec.indicatorStyle as ReticleStyle)
        ? (rec.indicatorStyle as ReticleStyle)
        : DEFAULT_TARGETING_SETTINGS.indicatorStyle,
      indicatorColor: typeof rec.indicatorColor === 'string' ? rec.indicatorColor : DEFAULT_TARGETING_SETTINGS.indicatorColor,
      usePlayerColor: typeof rec.usePlayerColor === 'boolean' ? rec.usePlayerColor : DEFAULT_TARGETING_SETTINGS.usePlayerColor,
      customImageUrl: typeof rec.customImageUrl === 'string' ? rec.customImageUrl : DEFAULT_TARGETING_SETTINGS.customImageUrl,
      customImageScale: clampNumber(rec.customImageScale, DEFAULT_TARGETING_SETTINGS.customImageScale, 0.1, 3),
      portraitPips: typeof rec.portraitPips === 'boolean' ? rec.portraitPips : DEFAULT_TARGETING_SETTINGS.portraitPips,
      useTokenImage: typeof rec.useTokenImage === 'boolean' ? rec.useTokenImage : DEFAULT_TARGETING_SETTINGS.useTokenImage,
      pipPosition: VALID_PIP_POSITIONS.has(rec.pipPosition as PipPosition)
        ? (rec.pipPosition as PipPosition)
        : DEFAULT_TARGETING_SETTINGS.pipPosition,
      insidePips: typeof rec.insidePips === 'boolean' ? rec.insidePips : DEFAULT_TARGETING_SETTINGS.insidePips,
      pipSize: clampNumber(rec.pipSize, DEFAULT_TARGETING_SETTINGS.pipSize, 4, 40),
      pipOffset: clampNumber(rec.pipOffset, DEFAULT_TARGETING_SETTINGS.pipOffset, 4, 60),
      pipImgScale: clampNumber(rec.pipImgScale, DEFAULT_TARGETING_SETTINGS.pipImgScale, 0.25, 3),
      pipOffsetX: clampNumber(rec.pipOffsetX, DEFAULT_TARGETING_SETTINGS.pipOffsetX, -50, 50),
      pipOffsetY: clampNumber(rec.pipOffsetY, DEFAULT_TARGETING_SETTINGS.pipOffsetY, -50, 50),
      borderThickness: clampNumber(rec.borderThickness, DEFAULT_TARGETING_SETTINGS.borderThickness, 0, 10),
    };
  } catch {
    return { ...DEFAULT_TARGETING_SETTINGS };
  }
}

export function saveTargetingSettings(settings: TargetingSettings): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Armazenamento indisponível ou cheio: ignora silenciosamente.
  }
}

/** Decide se um clique esquerdo no token deve mirar em vez de selecionar/arrastar. */
export function shouldTargetOnLeftClick(input: {
  mode: TargetingMode;
  isGm: boolean;
  isOwner: boolean;
  altHeld: boolean;
}): boolean {
  switch (input.mode) {
    case 'default':
      return false;
    case 'alt-click':
      return input.altHeld;
    case 'always':
      return (!input.isGm && !input.isOwner) || ((input.isOwner || input.isGm) && input.altHeld);
  }
}

/** Decide se mirar um novo token deve soltar os alvos anteriores. */
export function shouldReleaseOthers(releaseBehavior: ReleaseBehavior, shiftHeld: boolean): boolean {
  const defaultRelease = releaseBehavior === 'standard';
  return shiftHeld ? !defaultRelease : defaultRelease;
}

/** Calcula a próxima lista de alvos após mirar/desmirar um token. */
export function computeNextTargets(
  currentIds: readonly string[],
  tokenId: string,
  releaseBehavior: ReleaseBehavior,
  shiftHeld: boolean,
): string[] {
  const isTargeted = currentIds.includes(tokenId);
  const release = shouldReleaseOthers(releaseBehavior, shiftHeld);
  if (isTargeted) {
    return release ? [] : currentIds.filter((id) => id !== tokenId);
  }
  return release ? [tokenId] : [...currentIds, tokenId];
}

/** Calcula a próxima lista de alvos após `Alt+Clique` em um gabarito de área. */
export function computeTemplateTargets(
  currentIds: readonly string[],
  templateTokenIds: readonly string[],
  releaseBehavior: ReleaseBehavior,
  shiftHeld: boolean,
): string[] {
  const release = shouldReleaseOthers(releaseBehavior, shiftHeld);
  const next = new Set<string>(release ? [] : currentIds);
  for (const id of templateTokenIds) {
    if (next.has(id)) next.delete(id);
    else next.add(id);
  }
  return [...next];
}

const PLAYER_PALETTE = [
  0xff9829, // âmbar
  0x4ea8de, // azul celeste
  0x52b788, // verde esmeralda
  0xf72585, // magenta
  0xb5179e, // roxo
  0xfca311, // dourado
  0x00b4d8, // ciano
  0xff5a5f, // coral
] as const;

/** Cor determinística por jogador para indicadores e retículo. */
export function playerColorHex(playerId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < playerId.length; i++) {
    hash ^= playerId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return PLAYER_PALETTE[Math.abs(hash) % PLAYER_PALETTE.length] ?? 0xff9829;
}

/** Converte `#rrggbb` em número 24 bits, ou `null` se inválido. */
export function parseHexColor(hex: string): number | null {
  const trimmed = hex.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(trimmed)) return null;
  return Number.parseInt(trimmed.slice(1), 16);
}

const DISPOSITION_COLORS = {
  controlled: 0xff9829,
  party: 0x4ea8de,
  hostile: 0xe74c3c,
} as const;

/** Resolve a cor do retículo de mira do jogador atual para um token. */
export function resolveReticleColor(
  settings: TargetingSettings,
  token: Pick<Token, 'ownerIds' | 'characterId'>,
  viewerPlayerId: string,
  isGm: boolean,
): number {
  if (settings.usePlayerColor) return playerColorHex(viewerPlayerId);
  const custom = parseHexColor(settings.indicatorColor);
  if (custom !== null) return custom;
  if (!isGm && token.ownerIds.includes(viewerPlayerId)) return DISPOSITION_COLORS.controlled;
  if (token.ownerIds.length > 0 || token.characterId !== null) return DISPOSITION_COLORS.party;
  return DISPOSITION_COLORS.hostile;
}

/** Calcula o deslocamento base para a fileira de indicadores (pips) sobre o token. */
export function computePipOrigin(
  width: number,
  height: number,
  count: number,
  settings: Pick<TargetingSettings, 'pipPosition' | 'pipSize' | 'pipOffset' | 'insidePips'>,
): { x: number; y: number } {
  const r = settings.pipSize;
  const step = settings.pipOffset;
  const totalHeight = r * 2;
  const totalWidth = count > 0 ? r * 2 + step * (count - 1) : 0;
  const inset = settings.insidePips ? r : 0;

  switch (settings.pipPosition) {
    case 'topleft':
      return { x: inset, y: inset };
    case 'topright':
      return { x: width - totalWidth + inset, y: inset };
    case 'bottomleft':
      return { x: inset, y: height - totalHeight + inset };
    case 'bottomright':
      return { x: width - totalWidth + inset, y: height - totalHeight + inset };
    case 'centertop':
      return { x: (width - totalWidth) / 2 + inset, y: inset };
    case 'centerbottom':
      return { x: (width - totalWidth) / 2 + inset, y: height - totalHeight + inset };
  }
}

/** Desenha as marcas compartilhadas com o mapa 3D. */
export function drawTokenMarker(g: Graphics, side: number, parts: readonly TokenMarkerPart[]): void {
  const pixel = (value: number): number => (value + 0.5) * side;
  for (const part of parts) {
    if (part.kind === 'circle') {
      g.circle(pixel(part.x), pixel(part.y), part.radius * side);
      if (part.fill !== undefined) g.fill(part.fill);
    } else {
      g.moveTo(pixel(part.x), pixel(part.y)).lineTo(pixel(part.toX), pixel(part.toY));
    }
    g.stroke({ color: part.color, width: part.width * side, cap: 'round' });
  }
}

/**
 * Desenha o retículo de mira em coordenadas locais do token (`0..side` × `0..side`),
 * usando a API nativa do PixiJS v8.
 */
export function drawTargetReticle(
  g: Graphics,
  side: number,
  style: Exclude<ReticleStyle, 'custom-image'>,
  fillColor: number,
): void {
  g.clear();
  const half = side / 2;
  const scale = side / 100;
  const outline = 0x000000;

  switch (style) {
    case 'default':
      drawTokenMarker(g, side, tokenTargetMarker(fillColor));
      break;
    case 'crosshair1': {
      const rw = 8 * scale;
      const rh = 26 * scale;
      const r = half;
      g.circle(half, half, r)
        .stroke({ width: 9 * scale, color: outline })
        .circle(half, half, r)
        .stroke({ width: 5 * scale, color: fillColor });
      g.rect(half - rw / 2, -rh / 2, rw, rh)
        .rect(side - rh / 2, half - rw / 2, rh, rw)
        .rect(half - rw / 2, side - rh / 2, rw, rh)
        .rect(-rh / 2, half - rw / 2, rh, rw)
        .fill({ color: fillColor, alpha: 1 })
        .stroke({ width: 2 * scale, color: outline });
      break;
    }
    case 'crosshair2': {
      const rw = 8 * scale;
      const rh = 42 * scale;
      g.circle(half, half, 4 * scale)
        .fill({ color: fillColor, alpha: 1 })
        .stroke({ width: 2.5 * scale, color: outline });
      g.rect(half - rw / 2, -rh / 2, rw, rh)
        .rect(side - rh / 2, half - rw / 2, rh, rw)
        .rect(half - rw / 2, side - rh / 2, rw, rh)
        .rect(-rh / 2, half - rw / 2, rh, rw)
        .fill({ color: fillColor, alpha: 1 })
        .stroke({ width: 2 * scale, color: outline });
      break;
    }
    case 'bullseye1': {
      const outerR = half;
      const innerR = Math.max(6 * scale, half - 32 * scale);
      g.circle(half, half, outerR)
        .stroke({ width: 7 * scale, color: outline })
        .circle(half, half, outerR)
        .stroke({ width: 4 * scale, color: fillColor })
        .circle(half, half, innerR)
        .stroke({ width: 7 * scale, color: outline })
        .circle(half, half, innerR)
        .stroke({ width: 4 * scale, color: fillColor });
      break;
    }
    case 'bullseye2': {
      const outerR = half;
      const innerR = Math.max(8 * scale, half - 22 * scale);
      g.circle(half, half, outerR)
        .stroke({ width: 7 * scale, color: outline })
        .circle(half, half, outerR)
        .stroke({ width: 4 * scale, color: fillColor })
        .circle(half, half, innerR)
        .stroke({ width: 7 * scale, color: outline })
        .circle(half, half, innerR)
        .stroke({ width: 4 * scale, color: fillColor })
        .circle(half, half, 5 * scale)
        .fill({ color: fillColor, alpha: 1 })
        .stroke({ width: 2.5 * scale, color: outline });
      break;
    }
    case 'better-target': {
      const pad = side / 8;
      const strokeW = side / 16;
      const ringR = half - pad - strokeW / 2;
      const crossLen = half - pad * 1.5;
      const cornerR = strokeW / 2;
      g.circle(half, half, ringR)
        .stroke({ width: strokeW + 2 * scale, color: outline })
        .circle(half, half, ringR)
        .stroke({ width: strokeW, color: fillColor });
      g.roundRect(half - strokeW / 2, half - strokeW - pad / 2 - crossLen, strokeW, crossLen, cornerR)
        .roundRect(half - strokeW / 2, half + pad * 1.5 - strokeW, strokeW, crossLen, cornerR)
        .roundRect(half - strokeW - pad / 2 - crossLen, half - strokeW / 2, crossLen, strokeW, cornerR)
        .roundRect(half + pad * 1.5 - strokeW, half - strokeW / 2, crossLen, strokeW, cornerR)
        .fill({ color: fillColor, alpha: 1 })
        .stroke({ width: Math.max(1.5, 1.5 * scale), color: outline });
      break;
    }
  }
}

/** Constrói uma assinatura estável das opções visuais que afetam o desenho do alvo. */
export function targetingVisualSignature(settings: TargetingSettings): string {
  return [
    settings.indicatorStyle,
    settings.indicatorColor,
    settings.usePlayerColor,
    settings.customImageUrl,
    settings.customImageScale,
    settings.portraitPips,
    settings.pipPosition,
    settings.insidePips,
    settings.pipSize,
    settings.pipOffset,
    settings.pipImgScale,
    settings.pipOffsetX,
    settings.pipOffsetY,
    settings.borderThickness,
  ].join('|');
}
