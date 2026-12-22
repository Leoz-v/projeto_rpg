import type { LightHudTarget } from '../components/lighting-hud-helpers';

/** Horizontal span through the target's center in map-local CSS pixels. */
export type HudAnchor = () => { x: number; y: number; width: number } | null;

export type LightAxis = 'x' | 'y' | 'elevationFeet';
export interface LightGizmoPosition {
  x: number;
  y: number;
  /** Screen displacement per cell (or per foot for height). */
  axes: Partial<Record<LightAxis, { x: number; y: number }>>;
}
export type LightGizmoAnchor = () => LightGizmoPosition | null;

export interface MapHudEvents {
  onSelectLight?: (target: LightHudTarget, anchor: LightGizmoAnchor) => void;
  onOpenHud: (tokenId: string, anchor: HudAnchor) => void;
  onOpenLightHud: (target: LightHudTarget, anchor: HudAnchor) => void;
  onCloseHud: () => void;
}
