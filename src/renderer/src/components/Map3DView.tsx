import { useMeasurements } from '../store/measurements';
import { reportError } from '../store/diagnostics';
import { LoadingNotice } from './LoadingNotice';
import { WORLD_UNITS_PER_CELL, type Point } from '../../../shared/protocol';
import { spaceSquares } from 'rules-engine/space';
import { ScenePins } from './ScenePins';
import { MapToolbar } from './MapToolbar';
import { MapLightGizmo } from './MapLightGizmo';
import { useMapToolPanel } from './useMapToolPanel';
import { FlatMaterial, Mesh3D, PlaneGeometry } from '@pixi/3d';
import { ImageSource, Texture } from 'pixi.js';
import { type DragEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { VisionProfile } from 'rules-engine/vision';
import type { TableView } from '../../../shared/ipc';
import {
  extractHeightfieldFromMapDoc,
  extractPropLightsFrom3dMapDocument,
  type ExtractedPropLight,
  type GameMap,
  resolveActiveLightSources,
  type SessionCharacter,
  type Token,
} from '../../../shared/protocol';
import { tokenMarks } from '../canvas/conditions';
import type { FogTool, FogViewer } from '../canvas/fog-render';
import { isTokenDead, tokenHealth } from '../canvas/health';
import type { MapStageHandle } from '../canvas/MapStage';
import { DEFAULT_RULER_OPTIONS, type RulerOptions } from '../canvas/ruler';
import type { TargetingSettings } from '../canvas/targeting';
import {
  DEFAULT_INTERIOR_DEPTH_FEET,
  gridFromMapDocument,
  interiorGridFromMapDocument,
  parseMapDocument,
} from '../canvas3d/map/mapDocument';
import { AssetManager } from '../canvas3d/render/assetManager';
import { FogLayer3d } from '../canvas3d/render/fogLayer3d';
import { LightingManager } from '../canvas3d/render/lightingSystem';
import { LiquidRenderer } from '../canvas3d/render/liquidRenderer';
import { compute2dMapPlaneMetrics, createFlat2dGridOverlay } from '../canvas3d/render/mapConversion';
import { RulerTool3d } from '../canvas3d/render/rulerTool3d';
import { type CameraViewMode, SceneManager } from '../canvas3d/render/sceneManager';
import { LightTranslationGizmo } from '../canvas3d/render/lightTranslationGizmo';
import { TerrainRenderer } from '../canvas3d/render/terrainRenderer';
import { cameraTargetToWorld2d } from '../canvas3d/render/tokenGeometry3d';
import { TokenRenderer3d } from '../canvas3d/render/tokenRenderer3d';
import {
  applyVisionMaskToMaterial,
  mapLightingConfigToSettings,
  visionLighting3dBit,
} from '../canvas3d/render/visionShader3d';
import { METERS_PER_FOOT, TILE_SIZE_METERS } from '../canvas3d/terrain/constants';
import { TerrainGrid } from '../canvas3d/terrain/terrainGrid';
import { sendIntent } from '../store/table';
import { cancelAreaPlacement, completeTeleportDraft, getAreaPlacement, useAreaPlacement } from '../store/area-placement';
import { extractTeleportModels } from '../../../shared/teleport-model-geometry';
import { createTeleportPreviewEvaluator, TeleportPreview3d, type LandingPreview, type TeleportPreviewScene } from '../canvas3d/render/teleportPreview3d';
import { ActiveEffectsHud } from './ActiveEffectsHud';
import { MapPings, pingHandler } from './MapPings';
import { useMapEffects } from '../store/map-effects';
import { type CombatFxEvent, numbersOnly } from '../canvas/combat-fx-events';
import { MapEffectsMenu } from './MapEffectsMenu';
import { recordFx, useCombatFx } from './use-combat-fx';
import { useEffectTokens } from './use-effect-tokens';
import { useOtherTargets } from './use-other-targets';
import { useTeleportMist } from './use-teleport-mist';
import { FogHudControls } from './FogHudControls';
import { LightingHudControls } from './LightingHudControls';
import { useLightPlacement } from './use-light-placement';
import { useTokenVisionPreview } from './use-token-vision-preview';
import { MapHud, useMapHud } from './MapHud';
import { dropTokenOnMap, getActiveMapDrag, hasMapDrag, mapDragLabel, readMapDrag } from './map-drag';
import type { MapViewerMode } from './MapView';
import { RouteControls } from './RouteControls';
import { RulerOptionsBar } from './RulerControls';
import { TargetHudControls } from './TargetHudControls';

/**
 * Visualização 3D da mesa (somente leitura do terreno): usada por jogadores e
 * pelo mestre durante a sessão, sem ferramentas de edição de mapa.
 * Suporta tanto mapas 3D nativos (`scene3d !== null`) quanto mapas 2D abertos
 * em 3D (convertidos em um plano texturizado com as dimensões exatas do grid).
 * Tokens funcionam exatamente como no 2D (seleção, arrasto `token.move`, barras
 * de PV, condições e anel de turno): planos no modo `top_down` e com billboard
 * vertical nos modos `perspective` e `orthographic`.
 */

interface DraftTeleportPicker {
  tokenId:string;
  distanceFeet:number;
  requiresSight:boolean;
  selected:Point|undefined;
  onSelect:(destination:Point)=>void;
}

interface Props {
  showGmLightIcons?: boolean;
  toggleGmLightIcons?: () => void;
  /** Local draft mode: never dispatch movement, fog, targeting or spell intents. */
  draftTeleport?: DraftTeleportPicker;
  view: TableView;
  map: GameMap;
  maxima: Record<string, number>;
  visionProfiles?: Readonly<Record<string, VisionProfile>>;
  bakedPropLights?: readonly ExtractedPropLight[];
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
  onClearTargets: () => void;
  targetRefused?: string | null;
  onOpenSheet: (tokenId: string) => void;
  onStage: (stage: MapStageHandle | null) => void;
  isGm: boolean;
  onViewerModeChange: (mode: MapViewerMode) => void;
  onEditMap?: ((map: GameMap) => void) | undefined;
}

interface ActiveViewer {
  scene: SceneManager;
  lightGizmo: LightTranslationGizmo;
  setGridVisible: (visible: boolean) => void;
  tokens3d: TokenRenderer3d;
  ruler3d: RulerTool3d;
  fog3d: FogLayer3d;
  teleportGeometry: TeleportPreviewScene;
  syncLightingAndVision: (
    nextMap: GameMap,
    tokens: readonly Token[],
    viewerInfo: FogViewer,
    profiles: Readonly<Record<string, VisionProfile>> | undefined,
    characters: Readonly<Record<string, SessionCharacter>>,
  ) => void;
  width: number;
  length: number;
  destroy: () => void;
}

function runtimeLightsSignature(map: GameMap, tokens: readonly Token[]): string {
  const tokenMap = new Map(tokens.map((t) => [t.id, t]));
  const lightsPart = map.lights
    .map((l) => {
      const att =
        l.attach.kind === 'point'
          ? `p:${l.attach.x},${l.attach.y}`
          : (() => {
              const t = tokenMap.get(l.attach.tokenId);
              return t ? `t:${t.id}:${t.position.x},${t.position.y}` : `t:${l.attach.tokenId}`;
            })();
      return `${l.id}:${l.kind}:${l.enabled ? '1' : '0'}:${l.brightFeet}/${l.dimFeet}/${l.darknessFeet}:${l.color}:${l.tintStrength2d ?? ''}:${l.flicker}:${l.layer}:${l.elevationFeet}:${l.angleDeg}:${l.directionDeg}:${JSON.stringify(l.offset ?? null)}:${att}`;
    })
    .join(';');
  const ovPart = Object.entries(map.propLightOverrides)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join(',');
  return `${lightsPart}|${ovPart}|${JSON.stringify(map.propLightSettings ?? {})}`;
}

function load2dBackgroundImage(sha256: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      resolve(img);
    };
    img.onerror = () => {
      reject(new Error('Não foi possível carregar a imagem do mapa 2D'));
    };
    img.src = `vtt-asset://${sha256}`;
  });
}

export function Map3DView({ showGmLightIcons = true, toggleGmLightIcons, view, map, maxima, visionProfiles, bakedPropLights = [], highlightId, selectedIds, targetedIds, targetingSettings, onTargetingSettings, fogTool, onFogTool, onSelect, onToggleTarget, onTargetToken, onClearTargets, targetRefused = null, onOpenSheet, onStage, isGm, onViewerModeChange, onEditMap, draftTeleport }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const draftOnly=draftTeleport!==undefined;
  const draftRef=useRef(draftTeleport);
  const previewRef=useRef<TeleportPreview3d|null>(null);
  const selectedX=draftTeleport?.selected?.x,selectedY=draftTeleport?.selected?.y;
  useLayoutEffect(()=>{draftRef.current=draftTeleport;},[draftTeleport]);
  useLayoutEffect(()=>{previewRef.current?.setSelected(selectedX===undefined||selectedY===undefined?undefined:{x:selectedX,y:selectedY});},[selectedX,selectedY]);
  const viewerRef = useRef<ActiveViewer | null>(null);
  const [viewer, setViewer] = useState<ActiveViewer | null>(null);
  const [loading, setLoading] = useState(true);
  const [stage, setStage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [landingPreview,setLandingPreview]=useState<LandingPreview|undefined>();
  const [teleportPending,setTeleportPending]=useState(false);
  const pendingTeleport=useRef<ReturnType<typeof getAreaPlacement>>(null);
  const [error, setError] = useState<string | null>(null);
  const [camMode, setCamMode] = useState<CameraViewMode>(draftOnly?'top_down':'perspective');
  const [gridVisible, setGridVisible] = useState(true);
  const { length: preferredLengthUnit } = useMeasurements();
  const [rulerOptions, setRulerOptions] = useState<RulerOptions>(() => ({ ...DEFAULT_RULER_OPTIONS, unit: preferredLengthUnit }));
  const [syncedLengthUnit, setSyncedLengthUnit] = useState(preferredLengthUnit);
  if (syncedLengthUnit !== preferredLengthUnit) {
    setSyncedLengthUnit(preferredLengthUnit);
    if (rulerOptions.unit !== preferredLengthUnit) setRulerOptions({ ...rulerOptions, unit: preferredLengthUnit });
  }
  const [previewTokenVision, setPreviewTokenVision] = useState(true);
  const { hud, hudEvents, selectedLight } = useMapHud();
  useEffect(() => { if (!showGmLightIcons) hudEvents.onCloseHud(); }, [showGmLightIcons, hudEvents]);
  const [dropHoverLabel, setDropHoverLabel] = useState<string | null>(null);

  const latest = useRef({ onSelect, onStage, onOpenSheet, onToggleTarget, onTargetToken });
  useLayoutEffect(() => {
    latest.current = { onSelect, onStage, onOpenSheet, onToggleTarget, onTargetToken };
  });

  const sceneHash = map.scene3d;
  const bgHash = map.background;
  const cellPx = map.cellPx;
  const gridOffsetX = map.gridOffsetX ?? 0;
  const gridOffsetY = map.gridOffsetY ?? 0;
  const mapWidth = map.width;
  const mapHeight = map.height;
  const mapNameRef = useRef(map.name);
  useLayoutEffect(() => {
    mapNameRef.current = map.name;
  }, [map.name]);

  useEffect(() => {
    const element = hostRef.current;
    if (!element) return;

    let cancelled = false;
    const isCancelled = (): boolean => cancelled;
    let active: ActiveViewer | null = null;

    setLoading(true);
    setStage(null);
    setFailed(false);
    setError(null);
    setCamMode(draftOnly?'top_down':'perspective');

    const mountFlat2dMap = async (): Promise<void> => {
      const surfaceGrid = new TerrainGrid(mapWidth, mapHeight);
      // A flat 2D map is an illustration, not a geometrically shaded terrain.
      const scene = await SceneManager.create(element, mapWidth, mapHeight, { ambientOcclusion: false });
      if (isCancelled()) {
        scene.destroy();
        return;
      }

      scene.setLeftButtonAction('none');
      scene.skybox.mesh.visible = false;
      scene.setEnvironmentAndAtmosphere({
        skyColor: 0xd0d4de,
        groundColor: 0x22212a,
        ambientIntensity: 0.9,
        backdropColor: 0x16151a,
        fogEnabled: false,
        fogColor: 0x16151a,
        fogNear: 100,
        fogFar: 200,
      });

      let bgImage: HTMLImageElement | null = null;
      if (bgHash !== null) {
        try {
          bgImage = await load2dBackgroundImage(bgHash);
        } catch (err: unknown) {
          if (!isCancelled()) {
            setFailed(true);
            setError(err instanceof Error ? err.message : 'Não foi possível carregar a imagem do mapa 2D');
          }
        }
        if (isCancelled()) {
          scene.destroy();
          return;
        }
      }

      const metrics = compute2dMapPlaneMetrics(
        { width: mapWidth, height: mapHeight, cellPx, gridOffsetX, gridOffsetY },
        bgImage ? { width: bgImage.naturalWidth, height: bgImage.naturalHeight } : null,
      );

      // Piso plano cobrindo todo o grid lógico (visível sem imagem ou em bordas parciais de `cellPx`).
      const floorGeo = new PlaneGeometry({ width: metrics.mapWidthMeters, height: metrics.mapLengthMeters });
      const floorMat = new FlatMaterial({ baseColor: 0x22212a, doubleSided: true, extraBits: [visionLighting3dBit] });
      const floorMesh = new Mesh3D({
        geometry: floorGeo,
        material: floorMat,
        castShadow: false,
        receiveShadow: false,
        label: 'flat2dFloor',
      });
      floorMesh.position.set(metrics.floorCenterX, -0.004, metrics.floorCenterZ);
      floorMesh.rotation.set(-Math.PI / 2, 0, 0);
      scene.terrainRoot.addChild(floorMesh);

      let imageGeo: PlaneGeometry | null = null;
      let imageMat: FlatMaterial | null = null;
      let imageTex: Texture | null = null;
      if (bgImage && metrics.imagePlane) {
        imageTex = new Texture({ source: new ImageSource({ resource: bgImage }) });
        imageGeo = new PlaneGeometry({
          width: metrics.imagePlane.widthMeters,
          height: metrics.imagePlane.lengthMeters,
          flipV: true,
        });
        imageMat = new FlatMaterial({ baseColorTexture: imageTex, doubleSided: true, extraBits: [visionLighting3dBit] });
        const imageMesh = new Mesh3D({
          geometry: imageGeo,
          material: imageMat,
          castShadow: false,
          receiveShadow: false,
          label: 'flat2dImagePlane',
        });
        imageMesh.position.set(metrics.imagePlane.centerX, 0, metrics.imagePlane.centerZ);
        imageMesh.rotation.set(-Math.PI / 2, 0, 0);
        scene.terrainRoot.addChild(imageMesh);
      }

      const lighting = new LightingManager(scene, scene.lightsRoot);
      lighting.setMapBounds(mapWidth, mapHeight);

      const gridOverlay = createFlat2dGridOverlay(mapWidth, mapHeight);
      scene.overlayRoot.addChild(gridOverlay.mesh);
      setGridVisible(true);

      scene.configureForMap(mapWidth, mapHeight);

      const fog3d = new FogLayer3d(
        scene,
        surfaceGrid,
        {
          onFogPaint: (mapId, mode, cells) => {
            if(draftOnly)return;
            void sendIntent({ kind: 'fog.manual.paint', data: { mapId, mode, cells } }).then(setError);
          },
          onFogRect: (mapId, mode, from, to) => {
            if(draftOnly)return;
            void sendIntent({ kind: 'fog.manual.rect', data: { mapId, mode, from, to } }).then(setError);
          },
        },
        undefined,
        [],
      );

      const tokens3d = new TokenRenderer3d(scene, surfaceGrid, {
        onSelect: (ids) => {
          latest.current.onSelect(ids);
        },
        onMove: (tokenId, to, mode) => {
          if(draftOnly)return;
          void sendIntent({ kind: 'token.move', data: { tokenId, to, mode } }).then((refused) => {
            setError(refused);
            if (refused) tokens3d.revert(tokenId);
          });
        },
        onRotate: (tokenId, rotation) => {
          if(draftOnly)return;
          void sendIntent({ kind: 'token.update', data: { tokenId, rotation } }).then((refused) => {
            setError(refused);
            if (refused) tokens3d.revert(tokenId);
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
      });

      const ruler3d = new RulerTool3d(scene, surfaceGrid, tokens3d);
      scene.app.ticker.add((ticker) => {
        lighting.tick(ticker.deltaMS / 1000, true);
        tokens3d.tick();
        ruler3d.tick();
      });

      let lastFlatLightsSig = '';
      let lastFlatLightingConfigSig = '';
      const worldW = mapWidth * TILE_SIZE_METERS;
      const worldL = mapHeight * TILE_SIZE_METERS;

      const lightGizmo = new LightTranslationGizmo(scene.overlayRoot);
      active = {
        scene,
        lightGizmo,
        setGridVisible: (visible) => {
          gridOverlay.mesh.visible = visible;
        },
        tokens3d,
        ruler3d,
        fog3d,
        teleportGeometry:{heightfield:null,models:[],bakedPropLights:[]},
        syncLightingAndVision: (nextMap, tokens, viewerInfo, profiles, characters) => {
          if (isCancelled() || scene.isDestroyed) return;
          const cfgSig = `${nextMap.lighting.environment}:${nextMap.lighting.timeOfDay}:${nextMap.lighting.ambientOverride ?? ''}`;
          if (cfgSig !== lastFlatLightingConfigSig) {
            lastFlatLightingConfigSig = cfgSig;
            lighting.loadSettings(mapLightingConfigToSettings(nextMap.lighting));
          }
          fog3d.setScene(nextMap, tokens, viewerInfo, {
            ...(profiles ? { visionProfiles: profiles } : {}),
            characters,
          });
          const isGmOverview = viewerInfo.role === 'gm' && !viewerInfo.previewTokenId;
          applyVisionMaskToMaterial(floorMat, fog3d.surfaceVisionTexture, worldW, worldL, true, isGmOverview);
          if (imageMat) {
            applyVisionMaskToMaterial(imageMat, fog3d.surfaceVisionTexture, worldW, worldL, true, isGmOverview);
          }
          tokens3d.setVisionMask(fog3d.surfaceVisionTexture, worldW, worldL, true, isGmOverview);
          const lightsSig = runtimeLightsSignature(nextMap, tokens);
          if (lightsSig !== lastFlatLightsSig) {
            lastFlatLightsSig = lightsSig;
            lighting.syncLightSources(surfaceGrid, [], 0, {
              layer: 'surface',
              runtimeLights: resolveActiveLightSources(nextMap, tokens, []),
              showDarknessSpheres: true,
            });
          }
        },
        width: mapWidth,
        length: mapHeight,
        destroy: () => {
          ruler3d.destroy();
          fog3d.destroy();
          lightGizmo.destroy();
          tokens3d.destroy();
          lighting.destroy();
          gridOverlay.geometry.destroy(true);
          gridOverlay.material.destroy();
          floorGeo.destroy(true);
          floorMat.destroy();
          imageGeo?.destroy(true);
          imageMat?.destroy();
          imageTex?.destroy(true);
          scene.destroy();
        },
      };
      viewerRef.current = active;
      setViewer(active);
      latest.current.onStage({
        centerOn: ({ x, y }) => {
          scene.orbit.target.x = x * TILE_SIZE_METERS / WORLD_UNITS_PER_CELL;
          scene.orbit.target.z = y * TILE_SIZE_METERS / WORLD_UNITS_PER_CELL;
        },
        viewCenter: () => cameraTargetToWorld2d(scene.orbit.target.x, scene.orbit.target.z),
      });
      setLoading(false);
    };

    const mountNative3dMap = async (hash: string): Promise<void> => {
      const response = await fetch(`vtt-asset://${hash}`);
      if (!response.ok) {
        throw new Error(`Não foi possível carregar o mapa 3D (HTTP ${response.status})`);
      }
      const raw: unknown = await response.json();
      const doc = parseMapDocument(raw, mapNameRef.current);
      if (isCancelled()) return;
      setStage('montando o terreno');

      const surfaceGrid = gridFromMapDocument(doc);
      const interiorGrid = interiorGridFromMapDocument(doc);
      const heightfield = extractHeightfieldFromMapDoc(raw);
      const bakedPropLights = extractPropLightsFrom3dMapDocument(raw);

      const scene = await SceneManager.create(element, surfaceGrid.width, surfaceGrid.length);
      if (isCancelled()) {
        scene.destroy();
        return;
      }
      scene.onContextLost = () => {
        if (!isCancelled()) {
          setError('Contexto gráfico 3D (WebGL) perdido. Aguardando restauração…');
        }
      };

      // Controles padrão de mesa 3D: botão esquerdo seleciona/arrasta tokens e ferramentas, direito orbita (ou faz pan em Topo), meio faz pan.
      scene.setLeftButtonAction('none');

      const surfaceRenderer = new TerrainRenderer(surfaceGrid, scene.terrainRoot, scene.overlayRoot);
      const interiorRenderer = new TerrainRenderer(interiorGrid, scene.interiorTerrainRoot, scene.overlayRoot);
      const liquids = new LiquidRenderer(
        scene.liquidRoot,
        scene.interiorLiquidRoot,
        scene.overlayRoot,
        surfaceGrid,
        interiorGrid,
      );
      const assets = new AssetManager(surfaceGrid, scene.propsRoot, interiorGrid, scene.interiorPropsRoot);
      const lighting = new LightingManager(scene, scene.lightsRoot);
      lighting.onMoodTintChange = (tintHex) => {
        surfaceRenderer.setUnlitMoodTint(tintHex);
        interiorRenderer.setUnlitMoodTint(tintHex);
        liquids.setUnlitMoodTint(tintHex);
      };

      const interiorDepthFeet = doc.settings.interiorDepthFeet ?? DEFAULT_INTERIOR_DEPTH_FEET;
      const interiorOffsetY = -interiorDepthFeet * METERS_PER_FOOT;
      scene.setInteriorOffsetY(interiorOffsetY);
      assets.setInteriorOffsetY(interiorOffsetY);

      surfaceRenderer.setShadingMode(doc.settings.shadingMode);
      interiorRenderer.setShadingMode(doc.settings.shadingMode);
      surfaceRenderer.setGridVisible(doc.settings.showGrid);
      interiorRenderer.setGridVisible(doc.settings.showGrid);
      setGridVisible(doc.settings.showGrid);

      if (doc.settings.roofCutaway !== undefined) {
        assets.setRoofCutaway(doc.settings.roofCutaway);
      }

      if (doc.liquids && doc.liquids.length > 0) {
        liquids.loadSurfaces(doc.liquids);
      }

      // Mostra a camada subterrânea quando há aberturas no terreno ou elementos no interior.
      const hasHoles = surfaceGrid.holes.some((h) => h !== 0);
      const hasInteriorLiquids = (doc.liquids ?? []).some((l) => l.layer === 'interior');
      const hasInteriorProps = doc.props.some((p) => p.layer === 'interior');
      scene.interiorRoot.visible = hasHoles || hasInteriorLiquids || hasInteriorProps;

      lighting.setMapBounds(surfaceGrid.width, surfaceGrid.length);
      if (doc.settings.lighting) {
        lighting.loadSettings(doc.settings.lighting);
      }
      lighting.loadCustomLights(doc.lights ?? []);

      scene.configureForMap(surfaceGrid.width, surfaceGrid.length);

      const ground = {
        getWalkableSurfaces: () => assets.getWalkableSurfaceColliders('surface'),
        getBlockingObstacles: () => assets.getBlockingObstacleColliders('surface'),
      };
      const fog3d = new FogLayer3d(
        scene,
        surfaceGrid,
        {
          onFogPaint: (mapId, mode, cells) => {
            if(draftOnly)return;
            void sendIntent({ kind: 'fog.manual.paint', data: { mapId, mode, cells } }).then(setError);
          },
          onFogRect: (mapId, mode, from, to) => {
            if(draftOnly)return;
            void sendIntent({ kind: 'fog.manual.rect', data: { mapId, mode, from, to } }).then(setError);
          },
        },
        assets,
        doc.liquids ?? [],
      );
      const tokens3d = new TokenRenderer3d(
        scene,
        surfaceGrid,
        {
          onSelect: (ids) => {
            latest.current.onSelect(ids);
          },
          onMove: (tokenId, to, mode) => {
            if(draftOnly)return;
            void sendIntent({ kind: 'token.move', data: { tokenId, to, mode } }).then((refused) => {
              setError(refused);
              if (refused) tokens3d.revert(tokenId);
            });
          },
          onRotate: (tokenId, rotation) => {
            if(draftOnly)return;
            void sendIntent({ kind: 'token.update', data: { tokenId, rotation } }).then((refused) => {
              setError(refused);
              if (refused) tokens3d.revert(tokenId);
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
        },
        ground,
      );

      const ruler3d = new RulerTool3d(scene, surfaceGrid, tokens3d, ground);
      scene.app.ticker.add((ticker) => {
        assets.tickAnimations(ticker);
        lighting.tick(ticker.deltaMS / 1000, assets.animationsActive);
        tokens3d.tick();
        ruler3d.tick();
      });

      let lastLightingConfigSig = '';
      let lastLightsSig = '';
      let propsReady = false;
      let latestSync:
        | {
            nextMap: GameMap;
            tokens: readonly Token[];
            viewerInfo: FogViewer;
            profiles: Readonly<Record<string, VisionProfile>> | undefined;
            characters: Readonly<Record<string, SessionCharacter>>;
          }
        | undefined;
      const worldW = surfaceGrid.width * TILE_SIZE_METERS;
      const worldL = surfaceGrid.length * TILE_SIZE_METERS;

      const syncLightingAndVision = (
        nextMap: GameMap,
        tokens: readonly Token[],
        viewerInfo: FogViewer,
        profiles: Readonly<Record<string, VisionProfile>> | undefined,
        characters: Readonly<Record<string, SessionCharacter>>,
      ): void => {
        if (isCancelled() || scene.isDestroyed) return;
        latestSync = { nextMap, tokens, viewerInfo, profiles, characters };
        const cfgSig = `${nextMap.lighting.environment}:${nextMap.lighting.timeOfDay}:${nextMap.lighting.ambientOverride ?? ''}`;
        if (cfgSig !== lastLightingConfigSig) {
          lastLightingConfigSig = cfgSig;
          lighting.loadSettings(mapLightingConfigToSettings(nextMap.lighting));
          const interior = nextMap.lighting.environment === 'interior';
          surfaceRenderer.setDirectionalTerrainShading(!interior);
          interiorRenderer.setDirectionalTerrainShading(!interior);
        }

        assets.applyPropLightOverrides(nextMap.propLightOverrides);
        fog3d.setScene(nextMap, tokens, viewerInfo, {
          ...(profiles ? { visionProfiles: profiles } : {}),
          characters,
          bakedPropLights,
          heightfield,
        });

        const isGmOverview = viewerInfo.role === 'gm' && !viewerInfo.previewTokenId;
        scene.setGmOverview(isGmOverview);
        surfaceRenderer.setVisionMask(fog3d.surfaceVisionTexture, worldW, worldL, true, isGmOverview);
        interiorRenderer.setVisionMask(fog3d.interiorVisionTexture, worldW, worldL, true, isGmOverview);
        assets.setVisionMask('surface', fog3d.surfaceVisionTexture, worldW, worldL, true, isGmOverview);
        assets.setVisionMask('interior', fog3d.interiorVisionTexture, worldW, worldL, true, isGmOverview);
        liquids.setVisionMask('surface', fog3d.surfaceVisionTexture, worldW, worldL, true, isGmOverview);
        liquids.setVisionMask('interior', fog3d.interiorVisionTexture, worldW, worldL, true, isGmOverview);
        tokens3d.setVisionMask(fog3d.surfaceVisionTexture, worldW, worldL, true, isGmOverview);

        const lightsSig = runtimeLightsSignature(nextMap, tokens);
        if (propsReady && lightsSig !== lastLightsSig) {
          lastLightsSig = lightsSig;
          lighting.syncLightSources(surfaceGrid, assets.getPlacedForLayer('surface'), 0, {
            layer: 'surface',
            runtimeLights: resolveActiveLightSources(nextMap, tokens, []),
            propLightOverrides: nextMap.propLightOverrides,
            propLightSettings: nextMap.propLightSettings,
            showDarknessSpheres: true,
          });
        }
        fog3d.syncPropVisibility();
      };

      scene.onContextRestored = () => {
        if (isCancelled()) return;
        setError(null);
        surfaceRenderer.handleContextRestored();
        interiorRenderer.handleContextRestored();
        liquids.handleContextRestored();
        assets.handleContextRestored();
        fog3d.surfaceVisionTexture.source.update();
        fog3d.interiorVisionTexture.source.update();
        lastLightsSig = '';
        if (latestSync) {
          syncLightingAndVision(
            latestSync.nextMap,
            latestSync.tokens,
            latestSync.viewerInfo,
            latestSync.profiles,
            latestSync.characters,
          );
        }
        lighting.handleContextRestored();
        scene.fitSunShadows();
      };

      const lightGizmo = new LightTranslationGizmo(scene.overlayRoot);
      active = {
        scene,
        lightGizmo,
        setGridVisible: (visible) => {
          surfaceRenderer.setGridVisible(visible);
          interiorRenderer.setGridVisible(visible);
        },
        tokens3d,
        ruler3d,
        fog3d,
        teleportGeometry:{heightfield,models:extractTeleportModels(raw),bakedPropLights},
        syncLightingAndVision,
        width: surfaceGrid.width,
        length: surfaceGrid.length,
        destroy: () => {
          fog3d.destroy();
          ruler3d.destroy();
          lightGizmo.destroy();
          tokens3d.destroy();
          lighting.destroy();
          liquids.destroy();
          surfaceRenderer.destroy();
          interiorRenderer.destroy();
          assets.destroy();
          scene.destroy();
        },
      };
      viewerRef.current = active;
      setViewer(active);
      latest.current.onStage({
        centerOn: ({ x, y }) => {
          scene.orbit.target.x = x * TILE_SIZE_METERS / WORLD_UNITS_PER_CELL;
          scene.orbit.target.z = y * TILE_SIZE_METERS / WORLD_UNITS_PER_CELL;
        },
        viewCenter: () => cameraTargetToWorld2d(scene.orbit.target.x, scene.orbit.target.z),
      });

      setStage('colocando os objetos');
      await assets.loadCatalog();
      if (isCancelled()) return;
      if (doc.props.length > 0) {
        await assets.loadSerializedProps(doc.props);
      }
      if (isCancelled()) return;

      propsReady = true;
      tokens3d.refreshGroundHeights();
      if (latestSync) {
        lastLightsSig = '';
        syncLightingAndVision(
          latestSync.nextMap,
          latestSync.tokens,
          latestSync.viewerInfo,
          latestSync.profiles,
          latestSync.characters,
        );
      } else {
        fog3d.syncPropVisibility();
        lighting.syncLightSources(surfaceGrid, assets.getPlacedForLayer('surface'), 0, {
          layer: 'surface',
          showDarknessSpheres: true,
        });
      }
      scene.fitSunShadows();
      setLoading(false);
    };

    const mount = sceneHash !== null ? mountNative3dMap(sceneHash) : mountFlat2dMap();
    void mount.catch((err: unknown) => {
      if (isCancelled()) return;
      reportError('Falha ao abrir o mapa 3D', err);
      setLoading(false);
      setFailed(true);
      setError(err instanceof Error ? err.message : 'Não foi possível abrir o mapa 3D');
    });

    return () => {
      cancelled = true;
      viewerRef.current = null;
      hudEvents.onCloseHud();
      setViewer(null);
      latest.current.onStage(null);
      active?.destroy();
    };
  }, [map.id, sceneHash, bgHash, cellPx, gridOffsetX, gridOffsetY, mapWidth, mapHeight, hudEvents, draftOnly, attempt]);

  const { state, info } = view;
  const otherTargets = useOtherTargets(state, info.playerId, targetingSettings.useTokenImage);
  const globalPlacement=useAreaPlacement();
  const placing=draftOnly?null:globalPlacement;
  const teleport=placing?.teleport;
  const pickTokenId=draftTeleport?.tokenId??teleport?.tokenId;
  const pickRange=draftTeleport?.distanceFeet??teleport?.distanceFeet;
  const pickSight=draftTeleport?.requiresSight??teleport?.requiresSight;
  const picking=draftOnly||teleport!==undefined;
  const tools = useMapToolPanel(fogTool, onFogTool, next => {
    if (next === 'pins' || next === 'ruler') cancelAreaPlacement();
    if (next === 'ruler') setError(null);
  });
  const { active, toggle, panelProps } = tools;
  const rulerActive = active === 'ruler';
  const lightingHudOpen = active === 'lighting';
  const primarySelectedId = selectedIds[selectedIds.length - 1] ?? null;
  const selectedToken = primarySelectedId !== null ? (state.tokens[primarySelectedId] ?? null) : null;
  const { activeId: previewId, preview, playerId: previewPlayerId, renderedMap } = useTokenVisionPreview(state, map, isGm && previewTokenVision && !picking ? primarySelectedId : null);
  const lightPlacement = useLightPlacement(
    hostRef, map, isGm && lightingHudOpen && !picking,
    (x, y) => viewerRef.current?.tokens3d.clientToWorld2d(x, y) ?? null,
  );

  const effectTokens = useEffectTokens();
  useEffect(() => {
    if (!viewer || viewer !== viewerRef.current || viewer.scene.isDestroyed || !renderedMap) return;
    const previewToken = previewId === null ? undefined : state.tokens[previewId];
    const tokens = previewId === null ? Object.values(state.tokens) : preview?.tokens ?? (previewToken ? [previewToken] : []);
    const viewerInfo = { role: info.role, playerId: info.playerId, previewTokenId: previewId };
    const fogViewer: FogViewer = previewPlayerId ? { role: 'player', playerId: previewPlayerId } : viewerInfo;
    viewer.tokens3d.setScene({
      map: renderedMap,
      showGmLightIcons: showGmLightIcons && !draftOnly,
      ...(!state.combat && previewId === null && !lightPlacement.pending && !draftOnly && !loading && !placing && !rulerActive
        ? { onMapPing: pingHandler(renderedMap, setError) } : {}),
      tokens,
      effectTokens: effectTokens(state.tokens, previewId, preview?.tokens),
      canDrag: (token) => !draftOnly && (info.role === 'gm' || token.ownerIds.includes(info.playerId)),
      selectedIds,
      targetedIds,
      targeting: targetingSettings,
      ...(draftOnly ? {} : { otherTargets }),
      activeId: highlightId ?? (state.combat && !state.combat.preparing && !state.combat.hiddenTurn ? (state.combat.combatants[state.combat.turn]?.tokenId ?? null) : null),
      marks: (token) => tokenMarks(token, { characters: state.characters, combat: state.combat, tokens: state.tokens }),
      health: (token) => tokenHealth(token, state.characters, maxima),
      isDead: (token) => isTokenDead(token, state.characters),
      viewer: viewerInfo,
      fogViewer,
      fogTool: isGm && !picking ? fogTool : 'none',
      bakedPropLights,
    });
    viewer.syncLightingAndVision(renderedMap, tokens, fogViewer, visionProfiles, state.characters);
  }, [showGmLightIcons, effectTokens, viewer, map, state.tokens, state.characters, state.combat, maxima, visionProfiles, info.role, info.playerId, highlightId, selectedIds, targetedIds, targetingSettings, otherTargets, primarySelectedId, isGm, previewTokenVision, previewId, preview, previewPlayerId, renderedMap, fogTool, bakedPropLights,draftOnly,picking, loading, placing, lightPlacement.pending, rulerActive]);

  const { mode: effectsMode } = useMapEffects();
  useTeleportMist(view,!draftOnly&&viewer!==null&&!loading&&effectsMode==='full',events=>{recordFx(hostRef.current,viewer?.tokens3d.playTeleportMist(events).map(()=>({style:'teleport'})));});
  const playCombatFx = useCallback((events: readonly CombatFxEvent[]) => { recordFx(hostRef.current, viewer?.tokens3d.playCombatFx(effectsMode === 'numbers' ? numbersOnly(events) : events)); }, [viewer, effectsMode]);
  useCombatFx(view, effectsMode !== 'off' && !draftOnly && viewer !== null && !loading, effectsMode === 'full', playCombatFx);

  useEffect(() => {
    if (!viewer || viewer !== viewerRef.current || viewer.scene.isDestroyed) return;
    const activeFog = isGm && fogTool !== 'none' && !picking;
    const activeRuler = rulerActive && !activeFog && !picking;
    viewer.tokens3d.setInteractionEnabled(!activeRuler && !activeFog && !picking);
    // Both tools set the canvas cursor. Activate the one that owns it last.
    if (activeFog) {
      viewer.ruler3d.setActive(false);
      viewer.fog3d.setTool(fogTool);
    } else {
      viewer.fog3d.setTool('none');
      viewer.ruler3d.setActive(activeRuler);
    }
  }, [viewer, rulerActive, isGm, fogTool, picking]);

  useEffect(() => {
    if (teleport && teleport.mapId !== map.id) {
      cancelAreaPlacement();
      return;
    }
    if (!viewer || viewer !== viewerRef.current || viewer.scene.isDestroyed || !pickTokenId || pickRange===undefined || pickSight===undefined || loading) return;
    const token = state.tokens[pickTokenId];
    if (!token || token.mapId !== map.id) { if(!draftOnly)cancelAreaPlacement(); return; }
    const evaluator=createTeleportPreviewEvaluator({
      map,token,tokens:Object.values(state.tokens),distanceFeet:pickRange,
      requiresSight:pickSight,profile:visionProfiles?.[token.id],
      geometry:viewer.teleportGeometry,groundFeet:(x,z)=>viewer.tokens3d.teleportGroundFeet(x,z),
    });
    const preview=new TeleportPreview3d(viewer.scene,evaluator,pickRange,
      (x,y)=>viewer.tokens3d.pickTeleportGround(x,y),setLandingPreview);
    previewRef.current=preview;
    preview.setSelected(draftRef.current?.selected);
    viewer.tokens3d.setTeleportPicker(point => {
      if(!point){setError('Clique em uma superfície do mapa.');return;}
      const candidate=evaluator.evaluate(point);
      setLandingPreview(candidate);
      if(candidate.validity==='blocked')return;
      if(draftOnly){draftRef.current?.onSelect(candidate.destination);return;}
      if(!placing||!teleport||pendingTeleport.current||getAreaPlacement()!==placing)return;
      if(completeTeleportDraft(placing,candidate.destination)){setError(null);return;}
      pendingTeleport.current=placing;
      setTeleportPending(true);
      setError(null);
      void sendIntent({ kind: 'spell.effect', data: { entryId: teleport.entryId, part: teleport.part, targetTokenIds: [token.id], destination:candidate.destination } })
        .then(refused=>{
          if(getAreaPlacement()!==placing)return;
          if(refused)setError(refused);
          else cancelAreaPlacement();
        })
        .catch(()=>{if(getAreaPlacement()===placing)setError('Não foi possível resolver o teleporte');})
        .finally(()=>{if(pendingTeleport.current===placing){pendingTeleport.current=null;setTeleportPending(false);}});
    });
    return () => { previewRef.current=null;preview.destroy();viewer.tokens3d.setTeleportPicker(undefined); };
  }, [viewer, teleport, placing, map, state.tokens, visionProfiles, loading,draftOnly,pickTokenId,pickRange,pickSight]);

  // Center once per loaded draft scene, not on each destination selection.
  useEffect(()=>{
    if(!draftOnly||!viewer||viewer.scene.isDestroyed||loading||!pickTokenId||pickRange===undefined)return;
    const token=state.tokens[pickTokenId];
    if(!token)return;
    const side=spaceSquares(token.size);
    const x=token.position.x/WORLD_UNITS_PER_CELL+side/2,z=token.position.y/WORLD_UNITS_PER_CELL+side/2;
    const y=(viewer.tokens3d.teleportGroundFeet(x,z)+token.elevation)*METERS_PER_FOOT;
    const centerX=x*TILE_SIZE_METERS,centerZ=z*TILE_SIZE_METERS;
    const span=Math.max(8,pickRange*METERS_PER_FOOT*2.2);
    const scene=viewer.scene;
    scene.focusTeleportDraft(centerX,y,centerZ,span);
    // Clicking the canvas moves focus away from the coordinate inputs, while
    // the enclosing dialog prevents global shortcuts in the main map.
    const focus=()=>{scene.app.canvas.focus({preventScroll:true});};
    scene.app.canvas.addEventListener('pointerdown',focus);
    return ()=>{scene.app.canvas.removeEventListener('pointerdown',focus);};
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keep the user's camera during token/state updates
  },[draftOnly,viewer,loading,pickTokenId,pickRange]);

  useEffect(() => {
    if (!viewer || viewer !== viewerRef.current || viewer.scene.isDestroyed) return;
    if (rulerActive) viewer.ruler3d.setRulerOptions(rulerOptions);
  }, [viewer, rulerOptions, rulerActive]);


  const setCamera = (mode: CameraViewMode): void => {
    const v = viewerRef.current;
    if (!v) return;
    v.scene.setCameraViewMode(mode);
    v.scene.setLeftButtonAction('none');
    setCamMode(mode);
  };

  const toggleGrid = (): void => {
    const v = viewerRef.current;
    if (!v) return;
    const next = !gridVisible;
    v.setGridVisible(next);
    setGridVisible(next);
  };

  const resetCamera = (): void => {
    const v = viewerRef.current;
    if (!v) return;
    v.scene.resetCameraToMap(v.width, v.length);
  };

  const handleDragOver = (e: DragEvent<HTMLElement>): void => {
    if (!isGm || !hasMapDrag(e.dataTransfer)) return;
    e.preventDefault();
    const active = getActiveMapDrag();
    e.dataTransfer.dropEffect = active?.kind === 'npc' ? 'move' : 'copy';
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
    if (!isGm || !hasMapDrag(e.dataTransfer)) return;
    e.preventDefault();
    const payload = readMapDrag(e.dataTransfer);
    if (!payload) return;
    const v = viewerRef.current;
    const worldCenter =
      v?.tokens3d.clientToWorld2d(e.clientX, e.clientY) ??
      (v ? cameraTargetToWorld2d(v.scene.orbit.target.x, v.scene.orbit.target.z) : { x: 0, y: 0 });
    void dropTokenOnMap(payload, worldCenter, map, state, !e.shiftKey).then(setError);
  };

  if(draftOnly)return <div>
    <p className="hint">Clique para escolher o destino; o contorno dourado marca a escolha. Nenhuma magia é conjurada até confirmar o formulário.</p>
    <div ref={hostRef} aria-label="Mapa 3D do teleporte" style={{width:'100%',height:'min(58vh, 560px)',minHeight:320,position:'relative',overflow:'hidden',background:'#101115'}} />
    <div className="row">
      <button type="button" disabled={loading} onClick={()=>{setCamera('perspective');}}>Perspectiva</button>
      <button type="button" disabled={loading} onClick={()=>{setCamera('top_down');}}>Topo</button>
      <button type="button" disabled={loading} onClick={()=>{setCamera('orthographic');}}>Ortográfica</button>
    </div>
    <p className="hint" role="status">{loading?'Carregando mapa 3D…':landingPreview
      ? `${landingPreview.reason} · ${landingPreview.distanceFeet.toFixed(1)} ft · Δ altura ${landingPreview.deltaFeet.toFixed(1)} ft`
      : 'Verde: prévia válida; vermelho: bloqueado; amarelo: não confirmado. O Host decide.'}</p>
    {error&&<p role="alert">{error} — use as coordenadas abaixo.</p>}
  </div>;

  return (
    <section
      className={dropHoverLabel !== null ? 'map map-drop-active' : 'map'}
      aria-label={`Mapa 3D: ${map.name}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div ref={hostRef} className={lightPlacement.pending ? 'map-canvas light-placement' : 'map-canvas'} />
      {viewer && !loading && !picking && previewId === null && !state.combat && (
        <MapPings key={'pings:' + map.id} mapId={map.id} stage={viewer.tokens3d} players={state.players} />
      )}
      {viewer && !loading && <div className="map-zoom"><MapEffectsMenu /></div>}
      {dropHoverLabel !== null && (
        <p className="map-drop-hint" role="status">
          Solte para colocar <strong>{dropHoverLabel}</strong> no mapa
        </p>
      )}
      {teleport && <div className="map-areas" role="status">
        <p>Teleporte: {teleport.distanceFeet} ft · alcance · verde: prévia válida; vermelho: bloqueado; amarelo: não confirmado.{' '}
          <button type="button" className="link" onClick={cancelAreaPlacement} disabled={teleportPending}>Cancelar</button>
        </p>
        <p>{loading?'Carregando geometria…':teleportPending?'Validando no Host…':landingPreview
          ? `${landingPreview.reason} · ${landingPreview.distanceFeet.toFixed(1)} ft · Δ altura ${landingPreview.deltaFeet.toFixed(1)} ft`
          : 'Mova o cursor sobre o chão e clique para escolher.'} A decisão final é do Host.</p>
      </div>}
      <MapToolbar
        onEscape={() => { cancelAreaPlacement(); hudEvents.onCloseHud(); }}
        tools={tools}
        isGm={isGm}
        lightIcons={toggleGmLightIcons ? { visible: showGmLightIcons, toggle: toggleGmLightIcons } : undefined}
        targetCount={targetedIds.length}
        onClearTargets={onClearTargets}
        onViewerModeChange={onViewerModeChange}
        onEdit={onEditMap && map.scene3d !== null ? () => { onEditMap(map); } : undefined}
        camera={{ mode: camMode, select: setCamera, gridVisible, toggleGrid, reset: resetCamera }}
      />
      {viewer && !loading && !picking && <ScenePins key={'pins:' + map.id} map={map} isGm={isGm && previewId === null} tools={tools}
        project={point => viewer.tokens3d.projectPin(point)} pick={(x, y) => viewer.tokens3d.clientToWorld2d(x, y)} />}
      {active && active !== 'pins' && (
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
          {rulerActive && (
            <RulerOptionsBar options={rulerOptions} onChange={setRulerOptions}>
              {viewer && !loading && !picking && !placing && (
                <RouteControls
                  path={viewer.ruler3d.rulerPath} movement={viewer.tokens3d} map={map} tokens={state.tokens}
                  playerId={info.playerId} role={info.role} surface={viewer.tokens3d.movementSurface()}
                  unit={rulerOptions.unit} onClose={() => { toggle('ruler'); }} onError={setError}
                />
              )}
            </RulerOptionsBar>
          )}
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
      {isGm && showGmLightIcons && previewId === null && !picking && !placing && !lightPlacement.pending && fogTool === 'none' && viewer && selectedLight && <MapLightGizmo
        key={selectedLight.target.kind + selectedLight.target.id} selection={selectedLight} map={map} bakedPropLights={bakedPropLights}
        tokens={state.tokens} onError={setError} nativeGizmo={viewer.lightGizmo} />}
      {hud && <MapHud hud={hud} map={map} view={view} maxima={maxima} visionProfiles={visionProfiles}
        bakedPropLights={bakedPropLights} targetedIds={targetedIds} onToggleTarget={onToggleTarget}
        onOpenSheet={onOpenSheet} onClose={hudEvents.onCloseHud} />}
      <ActiveEffectsHud view={view} selectedIds={selectedIds} />
      {loading && <LoadingNotice className="map-loading" label={stage ? `Carregando mapa 3D… (${stage})` : 'Carregando mapa 3D…'} asset={stage ? null : sceneHash ?? bgHash} />}
      {(error ?? targetRefused) && (
        <p className="map-error error" role="alert">
          {error ?? targetRefused}
          {failed && <button type="button" className="secondary" onClick={() => { setAttempt(n => n + 1); }}>Tentar de novo</button>}
        </p>
      )}
    </section>
  );
}
