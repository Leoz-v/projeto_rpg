import { useState } from 'react';
import type { VisionProfile } from 'rules-engine/vision';
import type { TableView } from '../../../shared/ipc';
import type { ExtractedPropLight, GameMap } from '../../../shared/protocol';
import type { HudAnchor, LightGizmoAnchor, MapHudEvents } from '../canvas/map-hud';
import type { LightHudTarget } from './lighting-hud-helpers';
import { LightHud } from './LightHud';
import { TokenHud } from './TokenHud';

type Hud =
  | { kind: 'token'; id: string; anchor: HudAnchor }
  | { kind: 'light'; target: LightHudTarget; anchor: HudAnchor };

/** Stable callbacks for the lifetime of the Pixi stage, shared by both renderers. */
export function useMapHud() {
  const [hud, setHud] = useState<Hud | null>(null);
  const [selectedLight, setSelectedLight] = useState<{ target: LightHudTarget; anchor: LightGizmoAnchor } | null>(null);
  const [hudEvents] = useState<MapHudEvents>(() => ({
    onOpenHud(id, anchor) {
      setSelectedLight(null);
      setHud(current => current?.kind === 'token' && current.id === id ? null : { kind: 'token', id, anchor });
    },
    onOpenLightHud(target, anchor) {
      setHud(current => current?.kind === 'light' && current.target.mapId === target.mapId &&
        current.target.kind === target.kind && current.target.id === target.id ? null : { kind: 'light', target, anchor });
    },
    onSelectLight(target, anchor) {
      setHud(null);
      setSelectedLight({ target, anchor });
    },
    onCloseHud() { setHud(null); setSelectedLight(null); },
  }));
  return { hud, hudEvents, selectedLight };
}

interface Props {
  hud: Hud;
  view: TableView;
  map: GameMap;
  maxima: Record<string, number>;
  visionProfiles?: Readonly<Record<string, VisionProfile>>;
  bakedPropLights: readonly ExtractedPropLight[];
  targetedIds: readonly string[];
  onToggleTarget: (id: string) => void;
  onOpenSheet: (id: string) => void;
  onClose: () => void;
}

export function MapHud({ hud, view, map, maxima, visionProfiles, bakedPropLights, targetedIds, onToggleTarget, onOpenSheet, onClose }: Props) {
  if (hud.kind === 'light') {
    if (view.info.role !== 'gm' || hud.target.mapId !== map.id) return null;
    return <LightHud key={hud.target.kind + hud.target.id} map={map} target={hud.target}
      bakedPropLights={bakedPropLights} anchor={hud.anchor} onClose={onClose} />;
  }
  const token = view.state.tokens[hud.id];
  if (token?.mapId !== map.id) return null;
  return <TokenHud key={token.id} view={view} token={token} visionProfile={visionProfiles?.[token.id]} maxima={maxima}
    anchor={hud.anchor} isTargeted={targetedIds.includes(token.id)} onToggleTarget={onToggleTarget}
    onOpenSheet={onOpenSheet} onClose={onClose} />;
}
