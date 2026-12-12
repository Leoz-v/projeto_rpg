import type { LightHudTarget } from '../components/lighting-hud-helpers';

/** Horizontal span through the target's center in map-local CSS pixels. */
export type HudAnchor = () => { x: number; y: number; width: number } | null;

export interface MapHudEvents {
  onOpenHud: (tokenId: string, anchor: HudAnchor) => void;
  onOpenLightHud: (target: LightHudTarget, anchor: HudAnchor) => void;
  onCloseHud: () => void;
}
