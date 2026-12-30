import { useMeasurements } from '../store/measurements';
import { Icon } from './Icon';
import { ScenePins } from './ScenePins';
import { MapToolbar } from './MapToolbar';
import { MapLightGizmo } from './MapLightGizmo';
import { useMapToolPanel } from './useMapToolPanel';
import { type DragEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { MAX_ZOOM, MIN_ZOOM } from '../canvas/geometry';
import { placeArea } from 'rules-engine/areas';
import type { VisionProfile } from 'rules-engine/vision';
import type { TableView } from '../../../shared/ipc';
import { extractPropLightsFrom3dMapDocument, type ExtractedPropLight, type GameMap, type WallKind, wallIsDoor, WORLD_UNITS_PER_CELL } from '../../../shared/protocol';
import { conditionLabels, spellEffectLabels, timedEffectLabels, tokenConditions } from '../canvas/conditions';
import { type CombatFxEvent, numbersOnly } from '../canvas/combat-fx-events';
import type { FogTool } from '../canvas/fog-render';
import { isTokenDead, tokenHealth } from '../canvas/health';
import { LoadingNotice } from './LoadingNotice';
import { type BackgroundStatus, MapStage, type MapStageHandle, type RenderedMapBackground } from '../canvas/MapStage';
import { DEFAULT_RULER_OPTIONS, type RulerOptions } from '../canvas/ruler';
import { playerColorHex, type TargetingSettings, type TargetPipEntry } from '../canvas/targeting';
import { render3dMapTo2dCanvas } from '../canvas3d/render/mapConversion';
import { sendIntent } from '../store/table';
import { cancelAreaPlacement, completeTeleportDraft, getAreaPlacement, startAreaPlacement, useAreaPlacement, type AreaPlacementRequest } from '../store/area-placement';
import type { Area } from 'rules-engine/schemas';
import { ActiveEffectsHud } from './ActiveEffectsHud';
import { FogHudControls } from './FogHudControls';
import { LightingHudControls } from './LightingHudControls';
import { useLightPlacement } from './use-light-placement';
import { useTokenVisionPreview } from './use-token-vision-preview';
import { MapHud, useMapHud } from './MapHud';
import type { WallTool } from './lighting-hud-helpers';
import { dropTokenOnMap, getActiveMapDrag, hasMapDrag, mapDragLabel, readMapDrag } from './map-drag';
import { Map3DView } from './Map3DView';
import { MapPings, pingHandler } from './MapPings';
import { useMapEffects } from '../store/map-effects';
import { MapEffectsMenu } from './MapEffectsMenu';
import { recordFx, useCombatFx } from './use-combat-fx';
import { useEffectTokens } from './use-effect-tokens';
import { useTeleportMist } from './use-teleport-mist';
import { RouteControls } from './RouteControls';
import { RulerOptionsBar } from './RulerControls';
import { TargetHudControls } from './TargetHudControls';
import { WallHudControls } from './WallHudControls';

/**
 * O mapa ativo: liga o `MapStage` (PixiJS 2D) ou o `Map3DView` (PixiJS 3D) ao
 * estado da mesa. Qualquer mapa (2D ou 3D) pode ser aberto em qualquer um dos
 * dois visualizadores: mapas 2D viram um plano texturizado no 3D, e mapas 3D
 * são renderizados pela câmera de topo em uma imagem 2D com resolução por tile.
 */

export type MapViewerMode = '2d' | '3d';

interface Props {
  view: TableView;
  viewerMode: MapViewerMode;
  onViewerModeChange: (mode: MapViewerMode) => void;
  highlightId?: string | null | undefined;
  selectedIds: readonly string[];
  targetedIds: readonly string[];
  targetingSettings: TargetingSettings;
  onTargetingSettings: (next: TargetingSettings) => void;
  fogTool: FogTool;
  onFogTool: (tool: FogTool) => void;
  onSelect: (tokenIds: string[]) => void;
  onToggleTarget: (tokenId: string) => void;
  onTargetToken: (tokenId: string, shiftKey: boolean) => void;
  onTargetTemplate: (tokenIds: string[], shiftKey: boolean) => void;
  onClearTargets: () => void;
  onOpenSheet: (tokenId: string) => void;
  /** O palco pronto (2D ou 3D; `null` ao sair), para o painel do mestre saber o centro da tela. */
  onStage: (stage: MapStageHandle | null) => void;
  /** Abre o editor 3D exclusivo do mestre para o mapa informado. */
  onEdit3dMap?: (map: GameMap) => void;
}

/** PV máximos das fichas dos personagens (calculados no processo main), atualizados quando algum personagem ou o homebrew muda. */
function useHpMaxima({ characters, content }: TableView['state']): Record<string, number> {
  const [maxima, setMaxima] = useState<Record<string, number>>({});
  useEffect(() => {
    let current = true;
    void window.vtt.characterHpMaxima().then((r) => {
      if (current && r.ok) setMaxima(r.value);
    });
    return () => {
      current = false;
    };
  }, [characters, content]);
  return maxima;
}

/** Perfis de visão derivados pelo processo main (ficha, monstro e condições), atualizados com o que entra na conta: tokens, personagens, mapas (alcance da visão) e homebrew. */
function useTokenVisionProfiles({ tokens, characters, maps, content }: TableView['state']): Record<string, VisionProfile> {
  const [profiles, setProfiles] = useState<Record<string, VisionProfile>>({});
  useEffect(() => {
    let current = true;
    void window.vtt.tokenVisionProfiles().then((r) => {
      if (current && r.ok) setProfiles(r.value);
    });
    return () => {
      current = false;
    };
  }, [tokens, characters, maps, content]);
  return profiles;
}

const bakedPropLightsCache = new Map<string, ExtractedPropLight[]>();

/** Extrai e guarda em cache as tochas/braseiros embutidos em um mapa 3D pelo SHA-256 imutável. */
function useBaked3dPropLights(scene3dHash: string | null): readonly ExtractedPropLight[] {
  const [result, setResult] = useState<{ key: string; lights: ExtractedPropLight[] } | null>(null);
  useEffect(() => {
    if (scene3dHash === null) return;
    const cached = bakedPropLightsCache.get(scene3dHash);
    if (cached) return;
    let cancelled = false;
    void fetch(`vtt-asset://${scene3dHash}`)
      .then((res) => (res.ok ? (res.json() as Promise<unknown>) : undefined))
      .then((doc) => {
        if (cancelled || doc === undefined) return;
        const extracted = extractPropLightsFrom3dMapDocument(doc);
        bakedPropLightsCache.set(scene3dHash, extracted);
        setResult({ key: scene3dHash, lights: extracted });
      })
      .catch(() => {
        if (!cancelled) bakedPropLightsCache.set(scene3dHash, []);
      });
    return () => {
      cancelled = true;
    };
  }, [scene3dHash]);

  if (scene3dHash === null) return [];
  const cached = bakedPropLightsCache.get(scene3dHash);
  if (cached) return cached;
  return result?.key === scene3dHash ? result.lights : [];
}

interface Map2DProps {
  showGmLightIcons: boolean;
  toggleGmLightIcons: () => void;
  view: TableView;
  maxima: Record<string, number>;
  visionProfiles: Record<string, VisionProfile>;
  highlightId?: string | null | undefined;
  selectedIds: readonly string[];
  targetedIds: readonly string[];
  targetingSettings: TargetingSettings;
  onTargetingSettings: (next: TargetingSettings) => void;
  fogTool: FogTool;
  onFogTool: (tool: FogTool) => void;
  onSelect: (tokenIds: string[]) => void;
  onToggleTarget: (tokenId: string) => void;
  onTargetToken: (tokenId: string, shiftKey: boolean) => void;
  onTargetTemplate: (tokenIds: string[], shiftKey: boolean) => void;
  onClearTargets: () => void;
  onOpenSheet: (tokenId: string) => void;
  onStage: (stage: MapStageHandle | null) => void;
  onViewerModeChange: (mode: MapViewerMode) => void;
  onEdit3dMap?: ((map: GameMap) => void) | undefined;
}

function Map2DView({ showGmLightIcons, toggleGmLightIcons, view, maxima, visionProfiles, highlightId, selectedIds, targetedIds, targetingSettings, onTargetingSettings, fogTool, onFogTool, onSelect, onToggleTarget, onTargetToken, onTargetTemplate, onClearTargets, onOpenSheet, onStage, onViewerModeChange, onEdit3dMap }: Map2DProps) {
  const host = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<MapStage | null>(null);
  const [background, setBackground] = useState<BackgroundStatus>('ready');
  const pendingTeleport=useRef<AreaPlacementRequest|null>(null);
  const [error, setError] = useState<string | null>(null);
  const { length: preferredLengthUnit } = useMeasurements();
  const [rulerOptions, setRulerOptions] = useState<RulerOptions>(() => ({ ...DEFAULT_RULER_OPTIONS, unit: preferredLengthUnit }));
  const [syncedLengthUnit, setSyncedLengthUnit] = useState(preferredLengthUnit);
  if (syncedLengthUnit !== preferredLengthUnit) {
    setSyncedLengthUnit(preferredLengthUnit);
    if (rulerOptions.unit !== preferredLengthUnit) setRulerOptions({ ...rulerOptions, unit: preferredLengthUnit });
  }
  const [wallTool, setWallTool] = useState<WallTool>('none');
  const [wallHeightFeet, setWallHeightFeet] = useState<number | undefined>();
  const [convertWallKind, setConvertWallKind] = useState<WallKind>('wall');
  const [previewTokenVision, setPreviewTokenVision] = useState(true);
  const { hud, hudEvents, selectedLight } = useMapHud();
  useEffect(() => { if (!showGmLightIcons) hudEvents.onCloseHud(); }, [showGmLightIcons, hudEvents]);
  useEffect(() => hudEvents.onCloseHud, [view.state.activeMapId, hudEvents]);
  const [dropHoverLabel, setDropHoverLabel] = useState<string | null>(null);
  const [renderResult, setRenderResult] = useState<
    { key: string; bg: RenderedMapBackground } | { key: string; error: string } | null
  >(null);

  const { state, info } = view;
  const isGm = info.role === 'gm';
  const activeMapWalls = state.activeMapId !== null ? (state.maps[state.activeMapId]?.walls ?? []) : [];

  // O palco é criado uma vez; os callbacks leem sempre a versão atual.
  const latest = useRef({ onSelect, onStage, onOpenSheet, onToggleTarget, onTargetToken, onTargetTemplate, wallHeightFeet, convertWallKind, activeMapWalls });
  useLayoutEffect(() => {
    latest.current = { onSelect, onStage, onOpenSheet, onToggleTarget, onTargetToken, onTargetTemplate, wallHeightFeet, convertWallKind, activeMapWalls };
  });

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let cancelled = false;
    let created: MapStage | undefined;
    void MapStage.create(element, {
      onBackground: setBackground,
      onSelect: (ids) => {
        latest.current.onSelect(ids);
      },
      onMove: (tokenId, to, mode) => {
        void sendIntent({ kind: 'token.move', data: { tokenId, to, mode } }).then((refused) => {
          setError(refused);
          if (refused) created?.revert(tokenId);
        });
      },
      onRotate: (tokenId, rotation) => {
        void sendIntent({ kind: 'token.update', data: { tokenId, rotation } }).then((refused) => {
          setError(refused);
          if (refused) created?.revert(tokenId);
        });
      },
      onOpenSheet: (tokenId) => {
        latest.current.onOpenSheet(tokenId);
      },
      ...hudEvents,
      onToggleTarget: (tokenId) => {
        latest.current.onToggleTarget(tokenId);
      },
      onTargetToken: (tokenId, shiftKey) => {
        latest.current.onTargetToken(tokenId, shiftKey);
      },
      onTargetTemplate: (tokenIds, shiftKey) => {
        latest.current.onTargetTemplate(tokenIds, shiftKey);
      },
      onFogPaint: (mapId, mode, cells) => {
        void sendIntent({ kind: 'fog.manual.paint', data: { mapId, mode, cells } }).then(setError);
      },
      onFogRect: (mapId, mode, from, to) => {
        void sendIntent({ kind: 'fog.manual.rect', data: { mapId, mode, from, to } }).then(setError);
      },
      onDoorToggle: (mapId, wallId) => {
        void sendIntent({ kind: 'door.toggle', data: { mapId, wallId } }).then(setError);
      },
      onLightToggle: (mapId, lightId) => {
        void sendIntent({ kind: 'light.toggle', data: { mapId, lightId } }).then(setError);
      },
      onPropLightToggle: (mapId, propLightId, nextState) => {
        void sendIntent({ kind: 'map_prop_light.set', data: { mapId, propLightId, state: nextState } }).then(setError);
      },
      onWallAdd: (mapId, wall) => {
        const heightFeet = latest.current.wallHeightFeet;
        const finiteWall = (wall.kind === 'wall' || wall.kind === 'terrain_wall') && heightFeet !== undefined && heightFeet > 0;
        void sendIntent({ kind: 'wall.add', data: { mapId, walls: [finiteWall ? { ...wall, heightFeet } : wall] } }).then(setError);
      },
      onWallHeight: (mapId, wallId) => {
        const heightFeet = latest.current.wallHeightFeet;
        if (heightFeet === undefined) {
          setError('Informe a altura antes de clicar na parede');
          return;
        }
        void sendIntent({ kind: 'wall.update', data: { mapId, wallId, heightFeet: heightFeet === 0 ? null : heightFeet } }).then(setError);
      },
      onWallConvert: (mapId, wallId) => {
        const nextKind = latest.current.convertWallKind;
        const current = latest.current.activeMapWalls.find((w) => w.id === wallId);
        if (current && current.kind === nextKind) return;
        const clearDoorFlags = !wallIsDoor({ kind: nextKind }) && (current?.open || current?.locked);
        void sendIntent({
          kind: 'wall.update',
          data: {
            mapId,
            wallId,
            kind: nextKind,
            ...(clearDoorFlags ? { open: false, locked: false } : {}),
          },
        }).then(setError);
      },
      onWallFlip: (mapId, wallId) => {
        const current = latest.current.activeMapWalls.find((w) => w.id === wallId);
        if (!current || current.kind !== 'one_way') return;
        void sendIntent({
          kind: 'wall.update',
          data: {
            mapId,
            wallId,
            x1: current.x2,
            y1: current.y2,
            x2: current.x1,
            y2: current.y1,
          },
        }).then(setError);
      },
      onWallRemove: (mapId, wallIds) => {
        void sendIntent({ kind: 'wall.remove', data: { mapId, wallIds } }).then(setError);
      },
    }).then((s) => {
      // Desmontou antes de o PixiJS terminar de iniciar (StrictMode faz isso no desenvolvimento).
      if (cancelled) {
        s.destroy();
        return;
      }
      created = s;
      setStage(s);
      latest.current.onStage(s);
    });
    return () => {
      cancelled = true;
      created?.destroy();
      latest.current.onStage(null);
    };
  }, [hudEvents]);

  const map = state.activeMapId !== null ? (state.maps[state.activeMapId] ?? null) : null;
  const placing = useAreaPlacement();
  const teleportPlacement = placing?.teleport;
  const tools = useMapToolPanel(
    isGm ? fogTool : 'none', onFogTool, useCallback((next) => {
      if (next === 'lighting' || next === 'route' || next === 'pins') cancelAreaPlacement();
      if (next === 'route') setError(null);
      setWallTool('none');
    }, []),
  );
  const { active, panelProps } = tools;
  const rulerActive = active === 'ruler';
  const routeActive = active === 'route';
  const lightingHudOpen = active === 'lighting';
  const stageWallTool = isGm && active === 'walls' ? wallTool : 'none';
  const lightPlacement = useLightPlacement(
    host, map, isGm && lightingHudOpen && !placing,
    (x, y) => stage?.clientToWorld(x, y) ?? null,
  );
  const primarySelectedId = selectedIds[selectedIds.length - 1] ?? null;
  const selectedToken = primarySelectedId !== null ? (state.tokens[primarySelectedId] ?? null) : null;
  const routeToken = selectedIds.length === 1 && selectedToken && selectedToken.mapId === map?.id
    && (isGm || selectedToken.ownerIds.includes(info.playerId)) ? selectedToken : null;
  const effectTokens = useEffectTokens();
  const { activeId: previewId, preview, playerId: previewPlayerId, renderedMap } = useTokenVisionPreview(state, map, isGm && previewTokenVision && !teleportPlacement ? primarySelectedId : null);
  const scene3dHash = map?.scene3d ?? null;
  const mapName = map?.name ?? '';
  const bakedPropLights = useBaked3dPropLights(scene3dHash);

  // Mapa 3D aberto no visualizador 2D: renderiza a câmera de topo em uma imagem 2D.
  useEffect(() => {
    if (scene3dHash === null) return;
    let cancelled = false;
    void render3dMapTo2dCanvas(scene3dHash, mapName)
      .then((res) => {
        if (cancelled) return;
        setRenderResult({ key: scene3dHash, bg: { key: scene3dHash, source: res.canvas, cellPx: res.cellPx, movementSurface: res.movementSurface } });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setRenderResult({
          key: scene3dHash,
          error: err instanceof Error ? err.message : 'Não foi possível renderizar o mapa 3D em 2D',
        });
      });
    return () => {
      cancelled = true;
    };
  }, [scene3dHash, mapName]);

  const activeRenderedBg =
    scene3dHash !== null && renderResult?.key === scene3dHash && 'bg' in renderResult ? renderResult.bg : null;
  const renderError =
    scene3dHash !== null && renderResult?.key === scene3dHash && 'error' in renderResult ? renderResult.error : null;
  const rendering3d = scene3dHash !== null && renderResult?.key !== scene3dHash;
  const visibleError = error ?? renderError;

  // Gabaritos de área no mapa (nota 0099): a geometria do motor, a partir do ponto e de quem conjura.
  const footprint = (tokenId: string | undefined) => {
    const token = tokenId !== undefined ? state.tokens[tokenId] : undefined;
    return token ? { x: token.position.x / WORLD_UNITS_PER_CELL, y: token.position.y / WORLD_UNITS_PER_CELL, size: token.size } : undefined;
  };
  const mapTemplates = useMemo(() => Object.values(state.templates).filter((t) => t.mapId === map?.id), [state.templates, map?.id]);
  const templateShapes = useMemo(
    () =>
      mapTemplates.map((t) => {
        const from = t.fromTokenId !== undefined ? state.tokens[t.fromTokenId] : undefined;
        return placeArea(t.area, { at: t.at, ...(from ? { from: { x: from.position.x / WORLD_UNITS_PER_CELL, y: from.position.y / WORLD_UNITS_PER_CELL, size: from.size } } : {}) });
      }),
    [mapTemplates, state.tokens],
  );
  const templateTargets = useMemo(
    () =>
      mapTemplates.map((t, index) => {
        const shape = templateShapes[index];
        return shape ? { shape, targetTokenIds: t.targets } : null;
      }).filter((x): x is { shape: (typeof templateShapes)[number]; targetTokenIds: string[] } => x !== null),
    [mapTemplates, templateShapes],
  );
  const otherTargets = useMemo(() => {
    const byToken: Record<string, TargetPipEntry[]> = {};
    const allTokens = Object.values(state.tokens);
    const allChars = Object.values(state.characters);
    for (const [playerId, ids] of Object.entries(state.targets)) {
      if (playerId === info.playerId) continue;
      const player = state.players[playerId];
      if (!player) continue;
      const ownedChar = allChars.find((c) => c.ownerId === playerId);
      const ownedToken = allTokens.find((t) => t.ownerIds.includes(playerId) && t.image !== null);
      const imageSha = targetingSettings.useTokenImage
        ? (ownedToken?.image ?? ownedChar?.portrait ?? null)
        : (ownedChar?.portrait ?? ownedToken?.image ?? null);
      const entry: TargetPipEntry = {
        playerId,
        displayName: player.displayName,
        color: playerColorHex(playerId),
        imageSha,
      };
      for (const tokenId of ids) {
        const list = byToken[tokenId] ?? (byToken[tokenId] = []);
        list.push(entry);
      }
    }
    return byToken;
  }, [state.targets, state.players, state.tokens, state.characters, info.playerId, targetingSettings.useTokenImage]);
  useEffect(() => {
    if (teleportPlacement && map?.id !== teleportPlacement.mapId) {
      cancelAreaPlacement();
      stage?.setAreaPlacement(null);
      return;
    }
    if (!stage) return;
    if (!placing || !map) {
      stage.setAreaPlacement(null);
      return;
    }
    const from = footprint(placing.fromTokenId);
    stage.setAreaPlacement({
      area: placing.area,
      ...(from ? { from } : {}),
      ...(teleportPlacement ? { teleport: teleportPlacement, onBlocked:setError } : {}),
      onPlace: (at) => {
        if (teleportPlacement) {
          if(getAreaPlacement()!==placing||pendingTeleport.current)return;
          const destination={x:at.x*WORLD_UNITS_PER_CELL,y:at.y*WORLD_UNITS_PER_CELL};
          if(completeTeleportDraft(placing,destination)){setError(null);return;}
          pendingTeleport.current=placing;
          setError(null);
          void sendIntent({
            kind: 'spell.effect',
            data: {
              entryId: teleportPlacement.entryId,
              part: teleportPlacement.part,
              targetTokenIds: [teleportPlacement.tokenId],
              destination,
            },
          }).then(refused=>{
            if(getAreaPlacement()!==placing)return;
            if(refused)setError(refused);
            else cancelAreaPlacement();
          }).catch(()=>{if(getAreaPlacement()===placing)setError('Não foi possível resolver o teleporte');})
            .finally(()=>{if(pendingTeleport.current===placing)pendingTeleport.current=null;});
          return;
        }
        if (placing.place) {
          placing.place(at);
          return;
        }
        cancelAreaPlacement();
        void sendIntent({
          kind: 'template.place',
          data: { mapId: map.id, at, ...(placing.areaIndex !== undefined ? { areaIndex: placing.areaIndex } : {}), ...(placing.fromTokenId !== undefined ? { fromTokenId: placing.fromTokenId } : {}), ...(placing.source ? { source: placing.source } : { area: placing.area, label: placing.label }) },
        }).then(setError);
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a posição de quem conjura vale no início do posicionamento
  }, [stage, placing, map, teleportPlacement]);

  useEffect(() => {
    const previewToken = previewId === null ? undefined : state.tokens[previewId];
    stage?.setScene({
      effectTokens: effectTokens(state.tokens, previewId, preview?.tokens),
      map: renderedMap,
      showGmLightIcons,
      ...(renderedMap && !state.combat && previewId === null && !lightPlacement.pending && !routeActive && !rendering3d
        ? { onMapPing: pingHandler(renderedMap, setError) } : {}),
      templates: templateShapes,
      // As armadilhas escondidas (nota 0128): o estado do jogador chega sempre sem elas.
      traps: isGm && previewId === null ? (map?.traps ?? []).map((t) => ({ shape: { shape: 'square' as const, corner: { x: t.x, y: t.y }, size: t.size }, armed: t.armed })) : [],
      templateTargets,
      renderedBackground: activeRenderedBg,
      tokens: previewId === null ? Object.values(state.tokens) : preview?.tokens ?? (previewToken ? [previewToken] : []),
      canDrag: (token) => isGm || token.ownerIds.includes(info.playerId),
      selectedIds,
      targetedIds,
      targeting: targetingSettings,
      otherTargets,
      activeId: highlightId ?? (state.combat && !state.combat.preparing && !state.combat.hiddenTurn ? (state.combat.combatants[state.combat.turn]?.tokenId ?? null) : null),
      conditions: (token) => [...conditionLabels(tokenConditions(token, state.characters)), ...spellEffectLabels(token, state.characters), ...timedEffectLabels(token, { combat: state.combat, tokens: state.tokens })],
      health: (token) => tokenHealth(token, state.characters, maxima),
      isDead: (token) => isTokenDead(token, state.characters),
      viewer: { role: info.role, playerId: info.playerId, previewTokenId: previewId },
      ...(previewPlayerId ? { fogViewer: { role: 'player' as const, playerId: previewPlayerId } } : {}),
      fogTool: isGm && !teleportPlacement ? fogTool : 'none',
      wallTool: teleportPlacement ? 'none' : stageWallTool,
      visionProfiles,
      characters: state.characters,
      bakedPropLights,
      keyboardMovementBlocked: lightPlacement.pending !== null || routeActive,
      selectingRouteToken: routeActive && !routeToken,
    });
  }, [showGmLightIcons, effectTokens, stage, templateShapes, templateTargets, map, activeRenderedBg, state.tokens, state.characters, state.combat, maxima, visionProfiles, bakedPropLights, info.role, info.playerId, isGm, highlightId, selectedIds, targetedIds, targetingSettings, otherTargets, primarySelectedId, previewTokenVision, previewId, preview, previewPlayerId, renderedMap, fogTool, stageWallTool, lightPlacement.pending, teleportPlacement, rendering3d, routeActive, routeToken]);

  const { mode: effectsMode } = useMapEffects();
  useTeleportMist(view,stage!==null&&effectsMode==='full',events=>{recordFx(host.current,stage?.playTeleportMist(events).map(()=>({style:'teleport'})));});
  const playCombatFx = useCallback((events: readonly CombatFxEvent[]) => { recordFx(host.current, stage?.playCombatFx(effectsMode === 'numbers' ? numbersOnly(events) : events)); }, [stage, effectsMode]);
  useCombatFx(view, effectsMode !== 'off' && stage !== null, effectsMode === 'full', playCombatFx);

  useEffect(() => {
    if (!stage || !rulerActive || teleportPlacement || fogTool !== 'none' || wallTool !== 'none' || !map?.id) return;
    stage.setRulerMode(true);
    return () => { stage.setRulerMode(false); };
  }, [stage, rulerActive, fogTool, wallTool, map?.id, teleportPlacement]);

  useEffect(() => {
    if (rulerActive) stage?.setRulerOptions(rulerOptions);
  }, [stage, rulerOptions, rulerActive]);

  const cancelTools = useCallback(() => {
    cancelAreaPlacement();
    setWallTool('none');
    hudEvents.onCloseHud();
  }, [hudEvents]);

  const handleDragOver = (e: DragEvent<HTMLElement>): void => {
    if (!isGm || !map || !hasMapDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const active = getActiveMapDrag();
    const label = active ? mapDragLabel(active) : 'Token';
    if (dropHoverLabel !== label) setDropHoverLabel(label);
  };

  const handleDragLeave = (e: DragEvent<HTMLElement>): void => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setDropHoverLabel(null);
    }
  };

  const handleDrop = (e: DragEvent<HTMLElement>): void => {
    setDropHoverLabel(null);
    if (!isGm || !map || !hasMapDrag(e.dataTransfer)) return;
    e.preventDefault();
    const payload = readMapDrag(e.dataTransfer);
    if (!payload) return;
    const worldCenter = stage?.clientToWorld(e.clientX, e.clientY) ?? stage?.viewCenter() ?? { x: 0, y: 0 };
    void dropTokenOnMap(payload, worldCenter, map, state, !e.shiftKey).then(setError);
  };

  return (
    <section
      className={dropHoverLabel !== null ? 'map map-drop-active' : 'map'}
      aria-label={map ? `Mapa 2D: ${map.name}` : 'Mapa'}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div ref={host} className={lightPlacement.pending ? 'map-canvas light-placement' : 'map-canvas'} />
      {map && stage && !rendering3d && previewId === null && !state.combat && (
        <MapPings key={'pings:' + map.id} mapId={map.id} stage={stage} players={state.players} />
      )}
      {map && stage && <MapZoom stage={stage} />}
      {dropHoverLabel !== null && (
        <p className="map-drop-hint" role="status">
          Solte para colocar <strong>{dropHoverLabel}</strong> no mapa
        </p>
      )}
      {map && (placing || mapTemplates.length > 0 || isGm) && (
        <div className="map-areas" role="status">
          {isGm && !placing && !lightPlacement.pending && <FreeArea fromTokenId={selectedIds.length === 1 ? selectedIds[0] : undefined} />}
          {placing && (
            <p>
              Posicionando <strong>{placing.label}</strong>: {teleportPlacement ? 'clique no destino; verde: válido, vermelho: bloqueado, amarelo: Host confirma. Arraste com botão direito para navegar' : 'clique no mapa'} (Esc cancela){' '}
              <button type="button" className="link" onClick={cancelAreaPlacement}>
                Cancelar
              </button>
            </p>
          )}
          {mapTemplates.map((t) => (
            <p key={t.id}>
              {t.label}{t.areaIndex !== undefined ? " · Área " + String(t.areaIndex + 1) : ""} · {t.targets.length} na área{t.lifetime?.remainingSeconds !== undefined ? ` · ${t.lifetime.remainingSeconds >= 60 ? `${Math.floor(t.lifetime.remainingSeconds / 60)} min ${t.lifetime.remainingSeconds % 60} s` : `${t.lifetime.remainingSeconds} s`} restantes` : t.lasting ? ' · dura' : ''}{' '}
              {(isGm || t.authorId === info.playerId) && (
                <button type="button" className="link" onClick={() => void sendIntent({ kind: 'template.remove', data: { templateId: t.id } }).then(setError)}>
                  Tirar
                </button>
              )}
            </p>
          ))}
        </div>
      )}
      {map && (
        <>
          <MapToolbar
            tools={tools}
            isGm={isGm}
            lightIcons={{ visible: showGmLightIcons, toggle: toggleGmLightIcons }}
            targetCount={targetedIds.length}
            onClearTargets={onClearTargets}
            onViewerModeChange={onViewerModeChange}
            onEdit={onEdit3dMap && map.scene3d !== null ? () => { onEdit3dMap(map); } : undefined}
            onEscape={cancelTools}
          />
          {stage && !placing && <ScenePins key={'pins:' + map.id} map={map} isGm={isGm && previewId === null} tools={tools}
            project={point => stage.projectPin(point)} pick={(x, y) => stage.clientToWorld(x, y)} />}
          {active && active !== 'pins' && !(lightingHudOpen && placing) && (
            <div key={active} className="map-tool-panel" {...panelProps}>
              {active === 'targets' && (
                <TargetHudControls
                  settings={targetingSettings}
                  targetCount={targetedIds.length}
                  isGm={isGm}
                  onChange={onTargetingSettings}
                  onClearTargets={onClearTargets}
                />
              )}
              {routeActive && (
                stage && routeToken && !placing ? (
                  <RouteControls
                    key={`${map.id}:${routeToken.id}:${routeToken.position.x}:${routeToken.position.y}:${routeToken.size}`}
                    stage={stage} map={map} token={routeToken} role={info.role}
                    surface={activeRenderedBg?.movementSurface} unit={rulerOptions.unit}
                    onClose={() => { tools.toggle('route'); }} onError={setError}
                  />
                ) : (
                  <div className="ruler-popover" role="status">
                    {placing ? 'Conclua ou cancele o posicionamento da área.' : 'Selecione um token que você controla.'}
                  </div>
                )
              )}
              {rulerActive && <RulerOptionsBar options={rulerOptions} onChange={setRulerOptions} />}
              {lightingHudOpen && (
                <LightingHudControls
                  map={map}
                  isGm={isGm}
                  playerId={info.playerId}
                  selectedToken={selectedToken}
                  tokens={Object.values(state.tokens)}
                  characters={state.characters}
                  bakedPropLights={bakedPropLights}
                  pendingPlacement={lightPlacement.pending}
                  onStartPlacement={lightPlacement.start}
                  onCancelPlacement={lightPlacement.cancel}
                  onError={setError}
                />
              )}
              {isGm && active === 'walls' && (
                <WallHudControls
                  map={map}
                  wallTool={wallTool}
                  wallHeightFeet={wallHeightFeet}
                  convertWallKind={convertWallKind}
                  onWallHeightFeet={setWallHeightFeet}
                  onConvertWallKind={setConvertWallKind}
                  onWallTool={(tool) => {
                    onFogTool('none');
                    setWallTool(tool);
                  }}
                  onError={setError}
                />
              )}
              {isGm && active === 'fog' && (
                <FogHudControls
                  map={map}
                  fogTool={fogTool}
                  onFogTool={onFogTool}
                  selectedToken={selectedToken}
                  previewTokenVision={previewTokenVision}
                  onPreviewTokenVision={setPreviewTokenVision}
                  onError={setError}
                />
              )}
            </div>
          )}
          {isGm && showGmLightIcons && previewId === null && !placing && !lightPlacement.pending && fogTool === 'none' && stageWallTool === 'none' && selectedLight && <MapLightGizmo
            key={selectedLight.target.kind + selectedLight.target.id} selection={selectedLight} map={map} bakedPropLights={bakedPropLights}
            tokens={state.tokens} onError={setError} />}
          {hud && <MapHud hud={hud} map={map} view={view} maxima={maxima} visionProfiles={visionProfiles}
            bakedPropLights={bakedPropLights} targetedIds={targetedIds} onToggleTarget={onToggleTarget}
            onOpenSheet={onOpenSheet} onClose={hudEvents.onCloseHud} />}
          <ActiveEffectsHud view={view} selectedIds={selectedIds} />
        </>
      )}
      {rendering3d && <LoadingNotice className="map-loading" label="Renderizando vista 2D do mapa 3D…" asset={map?.scene3d} />}
      {background === 'loading' && <LoadingNotice className="map-loading" label="Carregando a imagem do mapa…" asset={map?.background} />}
      {background === 'failed' && (
        <p className="map-loading map-failed" role="alert">
          Não foi possível carregar a imagem do mapa.
          <button type="button" className="secondary" onClick={() => { stage?.retryBackground(); }}>Tentar de novo</button>
        </p>
      )}
      {visibleError && (
        <p className="map-error error" role="alert">
          {visibleError}
        </p>
      )}
    </section>
  );
}

export function MapView({ view, viewerMode, onViewerModeChange, highlightId, selectedIds, targetedIds, targetingSettings, onTargetingSettings, fogTool, onFogTool, onSelect, onToggleTarget, onTargetToken, onTargetTemplate, onClearTargets, onOpenSheet, onStage, onEdit3dMap }: Props) {
  const { state, info } = view;
  const map = state.activeMapId !== null ? (state.maps[state.activeMapId] ?? null) : null;
  const [showGmLightIcons, setShowGmLightIcons] = useState(true);
  const toggleGmLightIcons = () => { setShowGmLightIcons(value => !value); };
  const maxima = useHpMaxima(state);
  const visionProfiles = useTokenVisionProfiles(state);
  const bakedPropLights = useBaked3dPropLights(map?.scene3d ?? null);
  if (map !== null && viewerMode === '3d') {
    return (
      <Map3DView
        showGmLightIcons={showGmLightIcons} toggleGmLightIcons={toggleGmLightIcons}
        view={view}
        map={map}
        maxima={maxima}
        visionProfiles={visionProfiles}
        bakedPropLights={bakedPropLights}
        highlightId={highlightId} selectedIds={selectedIds}
        targetedIds={targetedIds}
        targetingSettings={targetingSettings}
        onTargetingSettings={onTargetingSettings}
        fogTool={info.role === 'gm' ? fogTool : 'none'}
        onFogTool={onFogTool}
        onSelect={onSelect}
        onToggleTarget={onToggleTarget}
        onTargetToken={onTargetToken}
        onClearTargets={onClearTargets}
        onOpenSheet={onOpenSheet}
        onStage={onStage}
        isGm={info.role === 'gm'}
        onViewerModeChange={onViewerModeChange}
        onEditMap={onEdit3dMap}
      />
    );
  }
  return (
    <Map2DView
      showGmLightIcons={showGmLightIcons} toggleGmLightIcons={toggleGmLightIcons}
      view={view}
      maxima={maxima}
      visionProfiles={visionProfiles}
      highlightId={highlightId} selectedIds={selectedIds}
      targetedIds={targetedIds}
      targetingSettings={targetingSettings}
      onTargetingSettings={onTargetingSettings}
      fogTool={fogTool}
      onFogTool={onFogTool}
      onSelect={onSelect}
      onToggleTarget={onToggleTarget}
      onTargetToken={onTargetToken}
      onTargetTemplate={onTargetTemplate}
      onClearTargets={onClearTargets}
      onOpenSheet={onOpenSheet}
      onStage={onStage}
      onViewerModeChange={onViewerModeChange}
      onEdit3dMap={onEdit3dMap}
    />
  );
}

function MapZoom({ stage }: { stage: MapStage }) {
  const zoom = useSyncExternalStore(stage.watchZoom, stage.zoomLevel);
  return (
    <div className="map-zoom">
      <MapEffectsMenu />
      <div role="group" aria-label="Zoom do mapa">
      <button type="button" title="Afastar" aria-label="Afastar" disabled={zoom <= MIN_ZOOM} onClick={() => { stage.zoomFromCenter(0.8); }}>
        <Icon name="minus" />
      </button>
      <output>{Math.round(zoom * 100)}%</output>
      <button type="button" title="Aproximar" aria-label="Aproximar" disabled={zoom >= MAX_ZOOM} onClick={() => { stage.zoomFromCenter(1.25); }}>
        <Icon name="plus" />
      </button>
      <button type="button" title="Enquadrar mapa" aria-label="Enquadrar mapa" onClick={() => { stage.frameMap(); }}>
        <Icon name="fit" />
      </button>
      </div>
    </div>
  );
}

/**
 * Área livre do mestre (nota 0102): um gabarito que dura, para os efeitos de
 * cena (escuridão, fumaça, terreno difícil). O Cone, a Linha e a Emanação
 * partem do token selecionado.
 */
function FreeArea({ fromTokenId }: { fromTokenId: string | undefined }) {
  const [shape, setShape] = useState<'sphere' | 'cube' | 'emanation' | 'cone' | 'line'>('sphere');
  const [feet, setFeet] = useState(20);
  const needsFrom = shape === 'cone' || shape === 'line' || shape === 'emanation';
  const area = (): Area =>
    shape === 'sphere'
      ? { shape, radius: feet }
      : shape === 'cube'
        ? { shape, size: feet, origin: 'point' }
        : shape === 'emanation'
          ? { shape, radius: feet }
          : shape === 'cone'
            ? { shape, length: feet }
            : { shape, length: feet, width: 5 };
  return (
    <details className="area-picker">
      <summary><Icon name="area" /> Área livre</summary>
      <div className="row">
        <select aria-label="Forma da área" value={shape} onChange={(e) => { setShape(e.target.value as typeof shape); }}>
          <option value="sphere">Esfera</option>
          <option value="cube">Cubo</option>
          <option value="emanation">Emanação</option>
          <option value="cone">Cone</option>
          <option value="line">Linha</option>
        </select>
        <input type="number" aria-label="Tamanho em pés" min={5} step={5} max={500} value={feet} onChange={(e) => { setFeet(Math.max(5, Math.min(500, Number(e.target.value) || 5))); }} />
        ft
        <button
          type="button"
          className="secondary small"
          disabled={needsFrom && fromTokenId === undefined}
          title={needsFrom && fromTokenId === undefined ? 'Selecione o token de onde a área parte' : 'Uma área que dura, até alguém tirar'}
          onClick={() => {
            startAreaPlacement({ area: area(), label: 'Área', ...(needsFrom && fromTokenId !== undefined ? { fromTokenId } : {}) });
          }}
        >
          Posicionar
        </button>
      </div>
      {needsFrom && fromTokenId === undefined && <p>Selecione o token de origem.</p>}
    </details>
  );
}
