/**
 * Unified interactive viewport tool controller.
 *
 * Tools:
 *   - SCULPT: WorldLab vertex sculpting (11 modes, masks, slope limit, Grade drag, live markers)
 *   - PAINT: WorldLab Underlay / Overlay tile paint with Organic (all 12 RS2 shapes) or Blocky auto-tiler
 *   - CLIFF: WorldLab Detect / Force / Erase faceted cliff brush with RS2 auto-shaping
 *   - ASSET: Live 3D ghost preview, uniform/axis resizing, selection, dragging, and in-place/batch replacing
 *   - MEASURE: D&D 5ft / 1.5m 3D tactical distance & elevation ruler
 *   - ORBIT: Left-drag camera orbit/pan (Right-drag always orbits in 3D or pans in Top-Down)
 */

import {
  DEFAULT_INTERIOR_DEPTH_FEET,
  clampMapDimension,
  createDefaultInteriorGrid,
  createGridFromTemplate,
  gridFromMapDocument,
  interiorGridFromMapDocument,
  sanitizeMapId,
  serializeMapDocument,
  type CreateMapOptions,
  type MapLayerId,
  type VttMapDocument,
} from '../map/mapDocument';
import type { MapSaveTarget } from '../map/mapStorage';
import { remapPathProps, type AuthoredPath } from '../map/pathData';
import type { TerrainGrid } from '../terrain/terrainGrid';
import type { UnderlayBlendSettings } from '../terrain/underlayBlend';
import {
  MIN_LIQUID_SIZE_TILES,
  clampLiquidLevelFeet,
  clampLiquidOpacity,
  clampLiquidRectToMap,
  createContinuedLiquid,
  feetToWorldMeters,
  findAdjacentNeighbor,
  findConnectedLiquidIds,
  getLiquidPreset,
  intersectHorizontalPlane,
  pickLiquidEdgeHandle,
  pickLiquidSurface,
  quantizeStep,
  roundCoord,
  snapLiquidRectMove,
  snapPointToLiquidEdges,
  type LiquidEdgeSide,
  type LiquidPresetId,
  type LiquidRect,
  type LiquidSnapLine,
  type LiquidSurface,
} from '../terrain/liquidSurface';
import { DEFAULT_OVERLAY_ID, DEFAULT_UNDERLAY_ID, VOID_OVERLAY_ID } from '../terrain/materials';
import { formatRulerLabel, measureRuler } from '../../canvas/ruler';
import {
  METERS_PER_FOOT,
  METERS_PER_HEIGHT_UNIT,
  TILE_SIZE_FEET,
  TILE_SIZE_METERS,
  heightUnitsToFeet,
  heightUnitsToMeters,
} from '../terrain/constants';
import { pickTerrain, type Ray3, type TerrainPickHit } from '../terrain/raycast';
import type {
  AssetManager,
  AssetScalePolicy,
  AssetTransformOptions,
  PlacedAsset,
  PlacedPropSnapshot,
  WorldLabAssetEntry,
} from '../render/assetManager';
import type {
  CustomPointLight,
  LightingManager,
  LightingPresetId,
  LightingSettings,
} from '../render/lightingSystem';
import type { LiquidRenderer } from '../render/liquidRenderer';
import { computeSnappedFootprint, fitsPlacement, getRotatedFootprint } from '../render/modelScalePolicy';
import {
  getGizmoRingBasis,
  intersectRayGizmoPlane,
  normalizeAngleDegrees,
  pickRotationGizmoAxis,
  type GizmoRingBasis,
  type RotationAxis,
  type Vec3,
} from '../render/propTransform';
import { resolveStackPlacement, type StackSnapResult } from '../render/surfaceStacking';
import {
  isWallDecorEntry,
  resolveWallSnap,
  type WallDecorMode,
  type WallEdgeAlign,
  type WallSnapResult,
} from '../render/wallDecoration';
import type { SceneManager } from '../render/sceneManager';
import type { BrushMarker, TerrainRenderer } from '../render/terrainRenderer';
import { autoPaintOverlaySeeds, paintManualOverlay, resolveAllAutoSeeds as resolveAllAutoSeedsOnGrid } from './autoTiler';
import { applyCliffBrush, createDefaultCliffSettings, type CliffSettings } from './cliffTool';
import {
  EditorHistory,
  TerrainStrokeRecorder,
  applyTerrainTransaction,
  createTerrainTransactionCommand,
  isTerrainTransactionEmpty,
  type TerrainTransaction,
} from './history';
import {
  computeGroupCentroid,
  computeGroupDragUpdates,
  computeGroupYawRotationUpdates,
  mergeSelectionIds,
  normalizeScreenRect,
  normalizeSelectionIds,
  selectItemsInScreenRect,
  toggleSelectionId,
  type PropPositionSnapshot,
  type GroupPivot,
  type TilePoint,
} from './multiSelect';
import { arrangements, planArrangement, type Arrangement } from './placementArrangement';
import {
  nearestSegment, pathCurve, pathDefaults, pathLabels, PathPlanningError,
  type PathPoint, type PathSettings,
} from './pathTool';
import { planPathProps } from './pathProps';
import { preparePathTerrain, withoutPath } from './pathEdit';
import { pathPreviewEdges } from './pathPreview';
import { copyPlacements, planPaste, type PlacementClipboard } from './placementClipboard';
import {
  applyGradeStroke,
  applySlopeLimit,
  createDefaultSculptSettings,
  evaluateSculptVertex,
  falloffWeight,
  sculptInfluence,
  vertexMatchesMask,
  type SculptSettings,
} from './sculptKernel';

export type ActiveToolId = 'SCULPT' | 'PAINT' | 'CLIFF' | 'LIQUID' | 'ASSET' | 'LIGHT' | 'MEASURE' | 'ORBIT' | 'PATH';
export type PaintLayer = 'UNDERLAY' | 'OVERLAY' | 'ERASE_OVERLAY';
export type AssetSubMode = 'place' | 'select' | 'replace';
export type CliffSubMode = 'cliff' | 'hole' | 'shadow';
export type LiquidSubMode = 'draw' | 'edit';
export type LightSubMode = 'environment' | 'place' | 'select';

export interface LightToolSettings {
  subMode: LightSubMode;
  selectedLightId: string | null;
  name: string;
  color: string;
  intensity: number;
  brightFeet: number;
  dimFeet: number;
  elevationFeet: number;
  flicker: boolean;
  snapToHalfTile: boolean;
}

export interface LiquidToolSettings {
  subMode: LiquidSubMode;
  preset: LiquidPresetId;
  levelFeet: number;
  opacity: number | null;
  snapStep: number;
  edgeSnap: boolean;
  linkConnected: boolean;
  defaultWidth: number;
  defaultLength: number;
  continueSpan: number;
  selectedLiquidId: string | null;
  pickingTerrainLevel: boolean;
}

export interface PaintSettings {
  layer: PaintLayer;
  underlayId: number;
  overlayId: number;
  overlayShape: number; // 1..12
  overlayRotation: number; // 0..3
  autoTile: boolean;
  radius: number;
  brushShape: 'CIRCLE' | 'SQUARE';
}

export interface HoleBrushSettings {
  action: 'CUTOUT' | 'RESTORE';
  radius: number;
  shape: 'CIRCLE' | 'SQUARE';
}

export interface ShadowBrushSettings {
  action: 'DARKEN' | 'LIGHTEN';
  radius: number;
  shape: 'CIRCLE' | 'SQUARE';
  strength: number; // 0.1..1.0
  maxDarkness: number; // 0.2..1.0
}

const rotationKey = { x: 'rotationXDegrees', y: 'rotationDegrees', z: 'rotationZDegrees' } as const;

export interface AssetTransformState {
  rotationDegrees: number;
  rotationXDegrees: number;
  rotationZDegrees: number;
  flipX: boolean;
  decoration: boolean;
  scalePolicy: AssetScalePolicy;
  uniformScale: boolean;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  yOffsetFeet: number;
}

export interface AssetToolSettings extends AssetTransformState {
  subMode: AssetSubMode;
  selectedAsset: WorldLabAssetEntry | null;
  selectedPlacedId: string | null;
  selectedPlacedIds: string[];
  showRotationGizmo: boolean;
  snapMode: 'center' | 'corner' | 'wall' | 'free';
  stackOnModels: boolean;
  wallDecorMode: WallDecorMode;
  wallEdgeAlign: WallEdgeAlign;
  wallOffsetFeet: number;
  preserveScaleOnReplace: boolean;
}

export interface HoverTelemetry {
  hit: TerrainPickHit | null;
  elevationFeet: number;
  elevationMeters: number;
  underlayId: number;
  overlayId: number;
  overlayShape: number;
  overlayRotation: number;
  autoMetadata: number;
  isHole: boolean;
  vertexShade: number;
}

export class ToolController {
  surfaceGrid: TerrainGrid;
  interiorGrid: TerrainGrid;
  readonly scene: SceneManager;
  readonly surfaceRenderer: TerrainRenderer;
  readonly interiorRenderer: TerrainRenderer;
  readonly liquids: LiquidRenderer;
  readonly assets: AssetManager;
  readonly lighting: LightingManager;
  readonly editorHistory: EditorHistory;

  activeLayer: MapLayerId = 'surface';
  interiorDepthFeet = DEFAULT_INTERIOR_DEPTH_FEET;
  showSurfaceGhost = false;

  mapId = 'starter-encounter';
  mapName = 'Encontro inicial';
  mapCreatedAt = new Date().toISOString();
  saveTarget: MapSaveTarget | null = null;

  activeTool: ActiveToolId = 'SCULPT';
  path = pathDefaults('stone');
  pathPoints: readonly PathPoint[] = [];
  pathMode: 'draw' | 'select' = 'draw';
  paths: readonly AuthoredPath[] = [];
  selectedPath: AuthoredPath | null = null;
  pathPointIndex = -1;
  private draggingPathPoint = false;
  applyingPath = false;
  readonly sculpt: SculptSettings = createDefaultSculptSettings();
  readonly paint: PaintSettings = {
    layer: 'UNDERLAY',
    underlayId: DEFAULT_UNDERLAY_ID,
    overlayId: DEFAULT_OVERLAY_ID,
    overlayShape: 1,
    overlayRotation: 0,
    autoTile: true,
    radius: 1,
    brushShape: 'CIRCLE',
  };
  cliffSubMode: CliffSubMode = 'cliff';
  readonly cliff: CliffSettings = createDefaultCliffSettings();
  readonly holeBrush: HoleBrushSettings = {
    action: 'CUTOUT',
    radius: 1,
    shape: 'CIRCLE',
  };
  readonly shadowBrush: ShadowBrushSettings = {
    action: 'DARKEN',
    radius: 2,
    shape: 'CIRCLE',
    strength: 0.45,
    maxDarkness: 0.94,
  };
  readonly liquidTool: LiquidToolSettings = {
    subMode: 'draw',
    preset: 'clear_water',
    levelFeet: -1.5,
    opacity: null,
    snapStep: 0.5,
    edgeSnap: true,
    linkConnected: true,
    defaultWidth: 4,
    defaultLength: 4,
    continueSpan: 4,
    selectedLiquidId: null,
    pickingTerrainLevel: false,
  };
  readonly assetTool: AssetToolSettings = {
    subMode: 'place',
    selectedAsset: null,
    selectedPlacedId: null,
    selectedPlacedIds: [],
    rotationDegrees: 0,
    rotationXDegrees: 0,
    rotationZDegrees: 0,
    flipX: false,
    decoration: false,
    showRotationGizmo: true,
    scalePolicy: 'auto_dnd',
    uniformScale: true,
    scaleX: 1,
    scaleY: 1,
    scaleZ: 1,
    yOffsetFeet: 0,
    snapMode: 'center',
    stackOnModels: true,
    wallDecorMode: 'straight_offset',
    wallEdgeAlign: 'center',
    wallOffsetFeet: 0,
    preserveScaleOnReplace: true,
  };
  /** Transform state for currently selected placed prop(s), kept separate from `assetTool`'s placement/ghost transform. */
  readonly selectionTransform: AssetTransformState = {
    rotationDegrees: 0,
    rotationXDegrees: 0,
    rotationZDegrees: 0,
    flipX: false,
    decoration: false,
    scalePolicy: 'auto_dnd',
    uniformScale: true,
    scaleX: 1,
    scaleY: 1,
    scaleZ: 1,
    yOffsetFeet: 0,
  };
  readonly lightTool: LightToolSettings = {
    subMode: 'environment',
    selectedLightId: null,
    name: 'Luz pontual',
    color: '#ff9442',
    intensity: 14,
    brightFeet: 20,
    dimFeet: 20,
    elevationFeet: 6,
    flicker: false,
    snapToHalfTile: true,
  };

  private draggingCustomLight = false;
  private dragCustomLightBefore: CustomPointLight | null = null;
  private dragCustomLightPlaneY: number | null = null;
  private activePointerId: number | null = null;

  onHoverChange?: (telemetry: HoverTelemetry) => void;
  onAssetMessage?: (message: string, isError?: boolean) => void;
  onStateChange?: () => void;
  onSaveShortcut?: () => void;
  private readonly eventAbort = new AbortController();
  onSaveAsShortcut?: () => void;
  isModalOpen?: () => boolean;
  onLoadShortcut?: () => void;

  private isLeftDragging = false;
  private draggingPlacedProp = false;
  private dragActivated = false;
  private dragStartClient: { x: number; y: number } | null = null;
  private dragAnchorId: string | null = null;
  private dragPendingCollapseId: string | null = null;
  private dragInitialSnapshots: PropPositionSnapshot[] = [];
  private dragBeforePropSnapshots: PlacedPropSnapshot[] = [];
  private marqueeSelection: {
    startCanvasX: number;
    startCanvasY: number;
    currentCanvasX: number;
    currentCanvasY: number;
    additive: boolean;
    activated: boolean;
  } | null = null;
  private hoveredGizmoAxis: RotationAxis | null = null;
  groupPivot: GroupPivot = 'median';
  pickingGroupPivot = false;
  lastArrangement: Arrangement | null = null;
  private gizmoDrag: {
    axis: RotationAxis;
    center: Vec3;
    basis: GizmoRingBasis;
    startAngleRad: number;
    currentAngleRad: number;
    blocked: boolean;
    beforePropSnapshots: PlacedPropSnapshot[];
  } | null = null;
  private strokeRecorder: TerrainStrokeRecorder | null = null;
  private gradeStart: { vx: number; vz: number } | null = null;
  private gradeDirtyBounds: { minX: number; maxX: number; minZ: number; maxZ: number } | null = null;
  private measureStart: { x: number; y: number; z: number; tx: number; tz: number; hUnits: number } | null = null;
  private lastHoverHit: TerrainPickHit | null = null;
  private cursor: { x: number; y: number } | null = null;
  private placementClipboard: PlacementClipboard | null = null;
  private lastHoverRay: Ray3 | null = null;
  private lastPaintTile: { tx: number; tz: number } | null = null;
  private lastStampTime = 0;

  private liquidDrawStart: {
    x: number;
    z: number;
    levelFeet: number;
    preset: LiquidPresetId;
    snapLines: LiquidSnapLine[];
  } | null = null;
  private liquidDragAction:
    | { kind: 'move'; id: string; startTileX: number; startTileZ: number; origX: number; origZ: number; beforeSurface: LiquidSurface }
    | { kind: 'resize'; id: string; side: LiquidEdgeSide; origRect: LiquidRect; beforeSurface: LiquidSurface | null }
    | null = null;
  private hoveredLiquidEdge: LiquidEdgeSide | null = null;
  private activeLiquidSnapLines: LiquidSnapLine[] = [];
  private liquidPreviewRect: (LiquidRect & { levelFeet: number; colorHex: number }) | null = null;

  constructor(
    surfaceGrid: TerrainGrid,
    interiorGrid: TerrainGrid,
    scene: SceneManager,
    surfaceRenderer: TerrainRenderer,
    interiorRenderer: TerrainRenderer,
    liquids: LiquidRenderer,
    assets: AssetManager,
    lighting: LightingManager,
    editorHistory: EditorHistory = new EditorHistory()
  ) {
    this.surfaceGrid = surfaceGrid;
    this.interiorGrid = interiorGrid;
    this.scene = scene;
    this.surfaceRenderer = surfaceRenderer;
    this.interiorRenderer = interiorRenderer;
    this.liquids = liquids;
    this.assets = assets;
    this.lighting = lighting;
    this.lighting.setEditorGizmosEnabled(true);
    this.editorHistory = editorHistory;

    this.applyInteriorDepth();
    this.syncLayerVisibility();
    this.attachPointerListeners();
  }

  /** Active TerrainGrid for whichever layer ('surface' or 'interior') is currently selected. */
  get grid(): TerrainGrid {
    return this.activeLayer === 'interior' ? this.interiorGrid : this.surfaceGrid;
  }

  /** Active TerrainRenderer for the currently selected layer. */
  get renderer(): TerrainRenderer {
    return this.activeLayer === 'interior' ? this.interiorRenderer : this.surfaceRenderer;
  }

  /** Unified Undo/Redo command history stack for the entire editor session. */
  get history(): EditorHistory {
    return this.editorHistory;
  }

  /** True whenever the active revision differs from the last saved revision. */
  get isDirty(): boolean {
    return this.editorHistory.isDirty;
  }

  set isDirty(dirty: boolean) {
    if (dirty) {
      this.editorHistory.markDirtyUnrecorded();
    } else {
      this.editorHistory.markSaved();
    }
  }

  private pushTerrainHistory(layer: MapLayerId, tx: TerrainTransaction): void {
    if (isTerrainTransactionEmpty(tx)) return;
    const targetGrid = layer === 'interior' ? this.interiorGrid : this.surfaceGrid;
    const targetRenderer = layer === 'interior' ? this.interiorRenderer : this.surfaceRenderer;
    this.editorHistory.push(
      createTerrainTransactionCommand(targetGrid, tx, () => {
        targetRenderer.syncDirtyChunks();
        this.syncLayerVisibility();
        this.liquids.refreshDepths(layer);
        this.assets.reseatAllOnTerrain(layer);
        this.syncDynamicLights();
        this.scene.fitSunShadows();
        this.refreshSelectionRing();
        this.onStateChange?.();
      })
    );
  }

  private snapshotPropsByIds(ids: readonly string[]): PlacedPropSnapshot[] {
    const out: PlacedPropSnapshot[] = [];
    for (const id of ids) {
      const snap = this.assets.snapshotPlaced(id);
      if (snap) out.push(snap);
    }
    return out;
  }

  private async applyPropsSnapshotTransition(
    from: readonly PlacedPropSnapshot[],
    to: readonly PlacedPropSnapshot[]
  ): Promise<void> {
    const toIds = new Set(to.map((s) => s.id));
    for (const oldSnap of from) {
      if (!toIds.has(oldSnap.id)) {
        this.assets.removeById(oldSnap.id);
      }
    }
    if (!from.length && to.length > 1) {
      await this.assets.placePropGroup(to);
    } else {
      for (const nextSnap of to) {
        await this.assets.restorePlacedSnapshot(nextSnap);
      }
    }
    const validLayerIds = new Set(this.assets.getPlacedForLayer(this.activeLayer).map((p) => p.id));
    const surviving = this.assetTool.selectedPlacedIds.filter((id) => validLayerIds.has(id));
    if (surviving.length < 2) this.cancelGroupPivotPick();
    this.assetTool.selectedPlacedIds = surviving;
    this.assetTool.selectedPlacedId =
      this.assetTool.selectedPlacedId && surviving.includes(this.assetTool.selectedPlacedId)
        ? this.assetTool.selectedPlacedId
        : surviving[surviving.length - 1] ?? null;
    const primary = this.assets.getById(this.assetTool.selectedPlacedId);
    if (primary) {
      this.syncSelectionTransformFromProp(primary);
    }
    this.refreshSelectionRing();
    this.syncDynamicLights();
    this.scene.fitSunShadows();
    this.onStateChange?.();
  }

  private recordPropsCommand(
    label: string,
    before: readonly PlacedPropSnapshot[],
    after: readonly PlacedPropSnapshot[],
    mergeKey?: string
  ): void {
    const beforeCopy = before.map((s) => ({ ...s }));
    const afterCopy = after.map((s) => ({ ...s }));
    this.editorHistory.push({
      label,
      ...(mergeKey !== undefined ? { mergeKey } : {}),
      undo: () => this.applyPropsSnapshotTransition(afterCopy, beforeCopy),
      redo: () => this.applyPropsSnapshotTransition(beforeCopy, afterCopy),
    });
  }

  private applyLiquidsSnapshotTransition(
    from: readonly LiquidSurface[],
    to: readonly LiquidSurface[]
  ): void {
    const toIds = new Set(to.map((s) => s.id));
    for (const oldS of from) {
      if (!toIds.has(oldS.id)) {
        this.liquids.removeSurface(oldS.id);
      }
    }
    for (const nextS of to) {
      if (this.liquids.getById(nextS.id)) {
        this.liquids.updateSurface(nextS.id, { ...nextS });
      } else {
        this.liquids.addSurface({ ...nextS });
      }
    }
    if (this.liquidTool.selectedLiquidId && !this.liquids.getById(this.liquidTool.selectedLiquidId)) {
      this.liquidTool.selectedLiquidId = null;
    }
    const sel = this.getSelectedLiquid();
    if (sel) {
      this.liquidTool.preset = sel.preset;
      this.liquidTool.levelFeet = sel.levelFeet;
      this.liquidTool.opacity = sel.opacity ?? null;
    }
    this.refreshLiquidOverlay();
    this.onStateChange?.();
  }

  private recordLiquidsCommand(
    label: string,
    before: readonly LiquidSurface[],
    after: readonly LiquidSurface[],
    mergeKey?: string
  ): void {
    const beforeCopy = before.map((s) => ({ ...s }));
    const afterCopy = after.map((s) => ({ ...s }));
    this.editorHistory.push({
      label,
      ...(mergeKey !== undefined ? { mergeKey } : {}),
      undo: () => {
        this.applyLiquidsSnapshotTransition(afterCopy, beforeCopy);
      },
      redo: () => {
        this.applyLiquidsSnapshotTransition(beforeCopy, afterCopy);
      },
    });
  }

  private applyCustomLightTransition(
    from: CustomPointLight | null,
    to: CustomPointLight | null
  ): void {
    if (!to && from) {
      this.lighting.removeCustomLight(from.id);
      if (this.lightTool.selectedLightId === from.id) {
        this.lightTool.selectedLightId = null;
        this.lighting.setSelectedCustomLightId(null);
      }
    } else if (to) {
      if (this.lighting.getCustomLightById(to.id)) {
        this.lighting.updateCustomLight(to.id, { ...to });
      } else {
        this.lighting.addCustomLight({ ...to });
      }
      if (this.lightTool.selectedLightId === to.id) {
        this.lightTool.name = to.name;
        this.lightTool.color = to.color;
        this.lightTool.intensity = to.intensity;
        this.lightTool.brightFeet = to.brightFeet;
        this.lightTool.dimFeet = to.dimFeet;
        this.lightTool.elevationFeet = to.elevationFeet;
        this.lightTool.flicker = to.flicker;
      }
    }
    this.syncDynamicLights();
    this.onStateChange?.();
  }

  private recordCustomLightCommand(
    label: string,
    before: CustomPointLight | null,
    after: CustomPointLight | null,
    mergeKey?: string
  ): void {
    const beforeCopy = before ? { ...before } : null;
    const afterCopy = after ? { ...after } : null;
    this.editorHistory.push({
      label,
      ...(mergeKey !== undefined ? { mergeKey } : {}),
      undo: () => {
        this.applyCustomLightTransition(afterCopy, beforeCopy);
      },
      redo: () => {
        this.applyCustomLightTransition(beforeCopy, afterCopy);
      },
    });
  }

  private applyInteriorDepthValue(depthFeet: number, notify = true): void {
    const prevOffset = this.activeLayerOffsetY;
    this.interiorDepthFeet = depthFeet;
    this.applyInteriorDepth();
    const nextOffset = this.activeLayerOffsetY;
    if (this.activeLayer === 'interior') {
      this.scene.shiftCameraElevation(nextOffset - prevOffset);
    }
    this.syncDynamicLights();
    if (notify) this.onStateChange?.();
  }

  /** Adjusts vertical separation (in feet) of the subterranean Interior layer below Surface. */
  setInteriorDepthFeet(depthFeet: number, notify = true): void {
    const clamped = Math.max(5, Math.min(40, Math.round(depthFeet)));
    if (clamped === this.interiorDepthFeet) return;
    const before = this.interiorDepthFeet;
    this.applyInteriorDepthValue(clamped, notify);
    this.editorHistory.push({
      label: 'Ajustar profundidade do interior',
      mergeKey: 'interiorDepthFeet',
      undo: () => {
        this.applyInteriorDepthValue(before);
      },
      redo: () => {
        this.applyInteriorDepthValue(clamped);
      },
    });
  }

  /** Changes only the appearance of the active terrain layer, with undo/redo. */
  setUnderlayBlend(settings: UnderlayBlendSettings): void {
    const grid = this.grid;
    const renderer = this.renderer;
    const before = grid.underlayBlend;
    if (!grid.setUnderlayBlend(settings)) return;
    const after = grid.underlayBlend;
    const apply = (value: UnderlayBlendSettings) => {
      grid.setUnderlayBlend(value);
      renderer.syncDirtyChunks();
    };
    this.editorHistory.push({
      label: 'Ajustar mescla do solo base',
      undo: () => { apply(before); },
      redo: () => { apply(after); },
    });
    renderer.syncDirtyChunks();
    this.onStateChange?.();
  }

  /** Applies an environment lighting preset as an undoable command. */
  applyLightingPreset(preset: Exclude<LightingPresetId, 'custom'>): void {
    const before: LightingSettings = { ...this.lighting.settings };
    this.lighting.applyPreset(preset);
    const after: LightingSettings = { ...this.lighting.settings };
    this.editorHistory.push({
      label: 'Alterar predefinição de iluminação',
      undo: () => {
        this.lighting.loadSettings(before);
        this.onStateChange?.();
      },
      redo: () => {
        this.lighting.loadSettings(after);
        this.onStateChange?.();
      },
    });
    this.onStateChange?.();
  }

  /** Patches environment lighting settings as an undoable (coalesced) command. */
  patchLightingSettings(patch: Partial<LightingSettings>, mergeKey = 'lighting:env', notify = true): void {
    const before: LightingSettings = { ...this.lighting.settings };
    this.lighting.patchSettings(patch);
    const after: LightingSettings = { ...this.lighting.settings };
    this.editorHistory.push({
      label: 'Ajustar iluminação ambiente',
      mergeKey,
      undo: () => {
        this.lighting.loadSettings(before);
        this.onStateChange?.();
      },
      redo: () => {
        this.lighting.loadSettings(after);
        this.onStateChange?.();
      },
    });
    if (notify) this.onStateChange?.();
  }

  /** Recomputes all auto-tile overlay shapes on the active layer as an undoable command. */
  resolveAllAutoSeeds(): void {
    const layer = this.activeLayer;
    const rec = new TerrainStrokeRecorder(this.grid, 'Recalcular formas automáticas');
    resolveAllAutoSeedsOnGrid(this.grid);
    const tx = rec.commit(this.grid);
    this.pushTerrainHistory(layer, tx);
    this.renderer.syncDirtyChunks();
    this.onStateChange?.();
  }

  /** Toggles cave void backing on a placed prop as an undoable command. */
  setPlacedCaveVoid(propId: string, enabled: boolean): void {
    const before = this.assets.snapshotPlaced(propId);
    if (!before || before.caveVoidEnabled === enabled) return;
    this.assets.setPlacedCaveVoid(propId, enabled);
    const after = this.assets.snapshotPlaced(propId);
    if (after) {
      this.recordPropsCommand('Alternar fundo escuro da caverna', [before], [after]);
    }
    this.onStateChange?.();
  }

  /** Removes the most recently placed prop on the active layer as an undoable command. */
  removeLastPlacedPropOnActiveLayer(): PlacedAsset | null {
    const layerProps = this.assets.getPlacedForLayer(this.activeLayer);
    const last = layerProps[layerProps.length - 1];
    if (!last) return null;
    const snap = this.assets.snapshotPlaced(last.id);
    const removed = this.assets.removeById(last.id);
    if (!removed || !snap) return null;
    if (this.assetTool.selectedPlacedIds.includes(removed.id)) {
      this.setSelectedPlacedProps(this.assetTool.selectedPlacedIds.filter((id) => id !== removed.id));
    }
    this.recordPropsCommand('Remover último objeto', [snap], []);
    this.refreshSelectionRing();
    this.syncDynamicLights();
    this.scene.fitSunShadows();
    this.onStateChange?.();
    return removed;
  }

  /** Clears all placed props on the active layer as a single undoable command. */
  clearAllPlacedPropsOnActiveLayer(): number {
    const layerProps = this.assets.getPlacedForLayer(this.activeLayer);
    if (layerProps.length === 0) return 0;
    const snapshots = this.snapshotPropsByIds(layerProps.map((p) => p.id));
    this.assets.clearAll(this.activeLayer);
    this.recordPropsCommand('Limpar objetos da camada', snapshots, []);
    this.selectPlacedProp(null);
    this.syncDynamicLights();
    this.scene.fitSunShadows();
    this.onStateChange?.();
    return snapshots.length;
  }

  /** World-space Y offset (meters) of the Interior layer below Surface y = 0. */
  get interiorOffsetY(): number {
    return -this.interiorDepthFeet * METERS_PER_FOOT;
  }

  /** World-space Y offset (meters) of the currently active layer. */
  get activeLayerOffsetY(): number {
    return this.activeLayer === 'interior' ? this.interiorOffsetY : 0;
  }

  private applyInteriorDepth(): void {
    const offsetY = this.interiorOffsetY;
    this.scene.setInteriorOffsetY(offsetY);
    this.assets.setInteriorOffsetY(offsetY);
    this.scene.overlayRoot.position.y = this.activeLayerOffsetY;
  }

  /** Switches active editing & viewing layer between intact Surface terrain and subterranean Interior terrain. */
  setActiveLayer(layer: MapLayerId): void {
    if (this.activeLayer === layer) return;
    this.lastHoverHit = null;
    this.lastHoverRay = null;
    this.resetPathDraft();
    this.finishActiveTerrainStroke(false);
    const prevOffset = this.activeLayerOffsetY;
    this.activeLayer = layer;
    this.cancelGroupPivotPick();
    if (typeof this.groupPivot === 'object') this.groupPivot = 'median';
    const nextOffset = this.activeLayerOffsetY;

    this.assetTool.selectedPlacedId = null;
    this.assetTool.selectedPlacedIds = [];
    this.draggingPlacedProp = false;
    this.dragActivated = false;
    this.dragStartClient = null;
    this.dragAnchorId = null;
    this.dragPendingCollapseId = null;
    this.dragInitialSnapshots = [];
    this.marqueeSelection = null;
    this.scene.setSelectionBox(null);
    this.lightTool.selectedLightId = null;
    this.draggingCustomLight = false;
    this.dragCustomLightBefore = null;
    this.dragCustomLightPlaneY = null;
    this.releaseCapturedPointer();
    this.lighting.setSelectedCustomLightId(null);
    this.liquidTool.selectedLiquidId = null;
    this.liquidTool.pickingTerrainLevel = false;
    this.liquidDrawStart = null;
    this.liquidDragAction = null;
    this.hoveredLiquidEdge = null;
    this.activeLiquidSnapLines = [];
    this.liquidPreviewRect = null;
    this.liquids.setOverlayState(null);
    this.measureStart = null;
    this.surfaceRenderer.setRulerLine(null, null);
    this.surfaceRenderer.setSelectionRing(null);
    this.surfaceRenderer.setRotationGizmo(null);
    this.surfaceRenderer.setBrushPreview([], []);
    this.interiorRenderer.setRulerLine(null, null);
    this.interiorRenderer.setSelectionRing(null);
    this.interiorRenderer.setRotationGizmo(null);
    this.interiorRenderer.setBrushPreview([], []);
    this.hoveredGizmoAxis = null;
    this.gizmoDrag = null;
    this.scene.setRulerLabel(null, '');
    this.assets.hideGhostPreview();

    this.assets.setActiveLayer(layer);
    this.scene.overlayRoot.position.y = nextOffset;
    this.scene.shiftCameraElevation(nextOffset - prevOffset);
    this.syncLayerVisibility();
    this.syncHoleMarkersVisibility();
    this.syncDynamicLights();
    this.scene.fitSunShadows();
    this.onStateChange?.();
  }

  /** Toggles translucent Ghost Surface overhead while editing Interior so cave entrances align effortlessly. */
  setShowSurfaceGhost(show: boolean): void {
    if (this.showSurfaceGhost === show) return;
    this.showSurfaceGhost = show;
    this.syncLayerVisibility();
    this.onStateChange?.();
  }

  private surfaceHasAnyOpenings(): boolean {
    if (this.surfaceGrid.countHoles() > 0) return true;
    for (let i = 0; i < this.surfaceGrid.overlayIds.length; i++) {
      if (this.surfaceGrid.overlayIds[i] === VOID_OVERLAY_ID) return true;
    }
    return false;
  }

  /** Synchronizes Surface & Interior visibility so intact Surface terrain serves naturally as the cave roof. */
  syncLayerVisibility(): void {
    if (this.activeLayer === 'surface') {
      this.scene.surfaceRoot.visible = true;
      this.surfaceRenderer.setGhostOpacity(null);
      this.surfaceRenderer.setGridSuppressed(false);
      this.assets.setSurfaceGhost(false);
      this.liquids.setSurfaceGhost(false);

      // Reveal the subterranean Interior layer beneath Surface whenever Surface has punched openings
      this.scene.interiorRoot.visible = this.surfaceHasAnyOpenings();
      this.interiorRenderer.setGridSuppressed(true);
    } else {
      this.scene.interiorRoot.visible = true;
      this.interiorRenderer.setGridSuppressed(false);

      // Hide intact Surface roof completely, or render as faint Ghost Roof for alignment
      this.scene.surfaceRoot.visible = this.showSurfaceGhost;
      this.surfaceRenderer.setGhostOpacity(this.showSurfaceGhost ? 0.22 : null);
      this.assets.setSurfaceGhost(this.showSurfaceGhost);
      this.liquids.setSurfaceGhost(this.showSurfaceGhost);
    }
  }

  /** Synchronizes terrain shading mode across both Surface and Interior layers. */
  setShadingMode(mode: 'worldlab_flat' | 'rs2_gouraud' | 'pbr_shadows'): void {
    this.surfaceRenderer.setShadingMode(mode);
    this.interiorRenderer.setShadingMode(mode);
    this.liquids.setShadingMode(mode);
    this.onStateChange?.();
  }

  /** Synchronizes 5ft grid visibility across both Surface and Interior layers. */
  setGridVisible(visible: boolean): void {
    this.surfaceRenderer.setGridVisible(visible);
    this.interiorRenderer.setGridVisible(visible);
    this.onStateChange?.();
  }

  /** Re-syncs all automatic prop, standalone custom & lava PointLights for the currently active layer. */
  syncDynamicLights(): void {
    this.lighting.syncLightSources(
      this.grid,
      this.assets.getPlacedForLayer(this.activeLayer),
      this.activeLayerOffsetY,
      { layer: this.activeLayer },
    );
  }

  setLightSubMode(mode: LightSubMode): void {
    this.lightTool.subMode = mode;
    if (this.activeTool === 'LIGHT') {
      this.scene.setLeftButtonOrbitMode(mode === 'environment');
    }
    this.onStateChange?.();
  }

  selectCustomLight(id: string | null): void {
    this.lightTool.selectedLightId = id;
    this.lighting.setSelectedCustomLightId(id);
    if (id) {
      const found = this.lighting.getCustomLightById(id);
      if (found) {
        this.lightTool.name = found.name;
        this.lightTool.color = found.color;
        this.lightTool.intensity = found.intensity;
        this.lightTool.brightFeet = found.brightFeet;
        this.lightTool.dimFeet = found.dimFeet;
        this.lightTool.elevationFeet = found.elevationFeet;
        this.lightTool.flicker = found.flicker;
      }
    }
    this.syncDynamicLights();
    this.onStateChange?.();
  }

  addStandaloneLightAt(tileX: number, tileZ: number): void {
    const snappedX = this.lightTool.snapToHalfTile ? Math.round(tileX * 2) / 2 : Number(tileX.toFixed(2));
    const snappedZ = this.lightTool.snapToHalfTile ? Math.round(tileZ * 2) / 2 : Number(tileZ.toFixed(2));
    const clampedX = Math.max(0, Math.min(this.grid.width, snappedX));
    const clampedZ = Math.max(0, Math.min(this.grid.length, snappedZ));
    const created = this.lighting.addCustomLight({
      name: this.lightTool.name.trim() || `Light ${this.lighting.getCustomLights().length + 1}`,
      layer: this.activeLayer,
      tileX: clampedX,
      tileZ: clampedZ,
      elevationFeet: this.lightTool.elevationFeet,
      color: this.lightTool.color,
      intensity: this.lightTool.intensity,
      brightFeet: this.lightTool.brightFeet,
      dimFeet: this.lightTool.dimFeet,
      flicker: this.lightTool.flicker,
    });
    this.lightTool.selectedLightId = created.id;
    this.lighting.setSelectedCustomLightId(created.id);
    this.recordCustomLightCommand('Adicionar luz pontual', null, created);
    this.syncDynamicLights();
    this.onStateChange?.();
  }

  updateCustomLightById(
    id: string,
    patch: Partial<{
      name: string;
      tileX: number;
      tileZ: number;
      elevationFeet: number;
      color: string;
      intensity: number;
      brightFeet: number;
      dimFeet: number;
      flicker: boolean;
    }>,
    notify = true,
  ): void {
    const existing = this.lighting.getCustomLightById(id);
    if (!existing) return;
    const before: CustomPointLight = { ...existing };
    const updated = this.lighting.updateCustomLight(id, patch);
    if (!updated) return;
    if (this.lightTool.selectedLightId === id) {
      this.lightTool.name = updated.name;
      this.lightTool.color = updated.color;
      this.lightTool.intensity = updated.intensity;
      this.lightTool.brightFeet = updated.brightFeet;
      this.lightTool.dimFeet = updated.dimFeet;
      this.lightTool.elevationFeet = updated.elevationFeet;
      this.lightTool.flicker = updated.flicker;
    }
    this.recordCustomLightCommand('Editar luz pontual', before, updated, `light:update:${id}`);
    this.syncDynamicLights();
    if (notify) this.onStateChange?.();
  }

  deleteCustomLight(id: string): void {
    const existing = this.lighting.getCustomLightById(id);
    if (!existing) return;
    const before: CustomPointLight = { ...existing };
    if (!this.lighting.removeCustomLight(id)) return;
    if (this.lightTool.selectedLightId === id) {
      this.lightTool.selectedLightId = null;
      this.lighting.setSelectedCustomLightId(null);
    }
    this.recordCustomLightCommand('Excluir luz pontual', before, null);
    this.syncDynamicLights();
    this.onStateChange?.();
  }

  setPlacedPropLightColor(propId: string, color: string | undefined, notify = true): void {
    const before = this.assets.snapshotPlaced(propId);
    if (!before) return;
    const updated = this.assets.setPlacedLightColor(propId, color);
    if (!updated) return;
    const after = this.assets.snapshotPlaced(propId);
    if (after) {
      this.recordPropsCommand('Alterar cor da luz do objeto', [before], [after], `prop:lightColor:${propId}`);
    }
    this.syncDynamicLights();
    if (notify) this.onStateChange?.();
  }

  /** Builds a complete, versioned VttMapDocument containing both Surface and Interior layers. */
  buildMapDocument(overrideName?: string, overrideId?: string): VttMapDocument {
    const trimmedOverrideName = overrideName?.trim();
    const name = trimmedOverrideName || this.mapName;
    const id = overrideId?.trim()
      ? sanitizeMapId(overrideId)
      : trimmedOverrideName
        ? sanitizeMapId(trimmedOverrideName)
        : sanitizeMapId(this.mapId || name);
    return serializeMapDocument({
      id,
      name,
      createdAt: this.mapCreatedAt,
      grid: this.surfaceGrid,
      interiorGrid: this.interiorGrid,
      interiorDepthFeet: this.interiorDepthFeet,
      liquids: this.liquids.serializeSurfaces(),
      paths: remapPathProps(this.paths, new Map(this.assets.placedAssets.map((p, i) => [p.id, i]))),
      props: this.assets.serializePlacedProps(),
      lights: this.lighting.serializeCustomLights(),
      shadingMode: this.surfaceRenderer.currentShadingMode,
      showGrid: this.surfaceRenderer.gridVisible,
      roofCutaway: this.assets.roofCutawayManual,
      lighting: this.lighting.settings,
    });
  }

  markSaved(meta: {
    id: string;
    name: string;
    createdAt?: string;
    saveTarget?: MapSaveTarget | null;
    clearDirty?: boolean;
  }): void {
    this.mapId = meta.id;
    this.mapName = meta.name;
    if (meta.createdAt) this.mapCreatedAt = meta.createdAt;
    if (meta.saveTarget !== undefined) this.saveTarget = meta.saveTarget;
    if (meta.clearDirty !== false) this.isDirty = false;
    this.onStateChange?.();
  }

  private resetTransientSessionState(): void {
    this.resetPathDraft();
    this.paths = [];
    this.pathMode = 'draw';
    this.groupPivot = 'median';
    this.cancelGroupPivotPick();
    this.lastArrangement = null;
    this.isLeftDragging = false;
    this.draggingPlacedProp = false;
    this.dragActivated = false;
    this.dragStartClient = null;
    this.strokeRecorder = null;
    this.gradeStart = null;
    this.gradeDirtyBounds = null;
    this.measureStart = null;
    this.lastHoverHit = null;
    this.cursor = null;
    this.assetTool.selectedPlacedId = null;
    this.assetTool.selectedPlacedIds = [];
    this.dragAnchorId = null;
    this.dragPendingCollapseId = null;
    this.dragInitialSnapshots = [];
    this.dragBeforePropSnapshots = [];
    this.marqueeSelection = null;
    this.scene.setSelectionBox(null);
    this.lightTool.selectedLightId = null;
    this.draggingCustomLight = false;
    this.dragCustomLightBefore = null;
    this.dragCustomLightPlaneY = null;
    this.releaseCapturedPointer();
    this.lighting.setSelectedCustomLightId(null);
    this.liquidTool.selectedLiquidId = null;
    this.liquidTool.pickingTerrainLevel = false;
    this.liquidDrawStart = null;
    this.liquidDragAction = null;
    this.hoveredLiquidEdge = null;
    this.activeLiquidSnapLines = [];
    this.liquidPreviewRect = null;
    this.liquids.setOverlayState(null);
    this.editorHistory.clear();
    this.surfaceRenderer.setRulerLine(null, null);
    this.surfaceRenderer.setSelectionRing(null);
    this.surfaceRenderer.setRotationGizmo(null);
    this.surfaceRenderer.setBrushPreview([], []);
    this.interiorRenderer.setRulerLine(null, null);
    this.interiorRenderer.setSelectionRing(null);
    this.interiorRenderer.setRotationGizmo(null);
    this.interiorRenderer.setBrushPreview([], []);
    this.hoveredGizmoAxis = null;
    this.gizmoDrag = null;
    this.scene.setRulerLabel(null, '');
  }

  /** Creates a brand new map of any supported width x length and swaps both Surface & Interior layers live. */
  createNewMap(options: CreateMapOptions, opts?: { markDirty?: boolean }): Promise<void> {
    const width = clampMapDimension(options.width);
    const length = clampMapDimension(options.length);
    const nextSurface = createGridFromTemplate(options);
    const nextInterior = createDefaultInteriorGrid(width, length);

    const cleanName = options.name.trim() || 'Mapa sem nome';
    const now = new Date().toISOString();

    this.resetTransientSessionState();
    this.activeLayer = 'surface';
    this.showSurfaceGhost = false;
    this.interiorDepthFeet = DEFAULT_INTERIOR_DEPTH_FEET;
    this.surfaceGrid = nextSurface;
    this.interiorGrid = nextInterior;
    this.mapName = cleanName;
    this.mapId = sanitizeMapId(cleanName);
    this.mapCreatedAt = now;
    this.saveTarget = null;
    this.isDirty = opts?.markDirty === true;

    this.surfaceRenderer.setGrid(nextSurface);
    this.interiorRenderer.setGrid(nextInterior);
    this.liquids.setTerrainGrids(nextSurface, nextInterior);
    this.liquids.clear();
    this.assets.setActiveLayer('surface');
    this.assets.setRoofCutaway(false);
    this.assets.setGrids(nextSurface, nextInterior);
    this.applyInteriorDepth();
    this.syncLayerVisibility();
    this.scene.configureForMap(nextSurface.width, nextSurface.length);
    this.lighting.setMapBounds(nextSurface.width, nextSurface.length);
    this.lighting.clearCustomLights();
    if (options.template === 'dungeon') {
      this.lighting.applyPreset('dungeon');
    } else {
      this.lighting.applyPreset('daylight');
    }
    this.syncDynamicLights();
    this.onStateChange?.();
    return Promise.resolve();
  }

  /** Loads a validated VttMapDocument (Surface + Interior layers) live into the viewport. */
  async loadMapDocument(
    doc: VttMapDocument,
    saveTarget: MapSaveTarget | null = null,
    opts?: { markDirty?: boolean }
  ): Promise<{ loadedProps: number; missingProps: string[] }> {
    const nextSurface = gridFromMapDocument(doc);
    const nextInterior = interiorGridFromMapDocument(doc);

    this.resetTransientSessionState();
    this.activeLayer = 'surface';
    this.showSurfaceGhost = false;
    this.interiorDepthFeet = doc.settings.interiorDepthFeet ?? DEFAULT_INTERIOR_DEPTH_FEET;
    this.surfaceGrid = nextSurface;
    this.interiorGrid = nextInterior;
    this.mapId = doc.id;
    this.mapName = doc.name;
    this.mapCreatedAt = doc.createdAt;
    this.saveTarget = saveTarget;
    this.isDirty = opts?.markDirty === true;

    this.surfaceRenderer.setGrid(nextSurface);
    this.interiorRenderer.setGrid(nextInterior);
    this.liquids.setTerrainGrids(nextSurface, nextInterior);
    this.liquids.loadSurfaces(doc.liquids ?? []);
    this.setShadingMode(doc.settings.shadingMode);
    this.setGridVisible(doc.settings.showGrid);
    this.assets.setActiveLayer('surface');
    this.assets.setRoofCutaway(doc.settings.roofCutaway ?? false);
    this.assets.setGrids(nextSurface, nextInterior);
    this.applyInteriorDepth();
    this.syncLayerVisibility();

    const { loaded, missing } = await this.assets.loadSerializedProps(doc.props);
    this.paths = remapPathProps(doc.paths ?? [], new Map(this.assets.placedAssets.map(p => [p.docPropIndex, p.id])));
    this.scene.configureForMap(nextSurface.width, nextSurface.length);
    this.lighting.setMapBounds(nextSurface.width, nextSurface.length);
    this.lighting.loadSettings(doc.settings.lighting);
    this.lighting.loadCustomLights(doc.lights ?? []);
    this.syncDynamicLights();
    this.onStateChange?.();
    return { loadedProps: loaded, missingProps: missing };
  }

  setActiveTool(tool: ActiveToolId): void {
    if (this.activeTool === 'PATH' && tool !== 'PATH') {
      this.resetPathDraft();
      this.renderer.setBrushPreview([], []);
    }
    this.finishActiveTerrainStroke(false);
    this.activeTool = tool;
    this.scene.setLeftButtonOrbitMode(
      tool === 'ORBIT' || (tool === 'LIGHT' && this.lightTool.subMode === 'environment'),
    );
    if (tool !== 'MEASURE') {
      this.measureStart = null;
      this.renderer.setRulerLine(null, null);
      this.scene.setRulerLabel(null, '');
    }
    if (tool !== 'ASSET') {
      this.cancelGroupPivotPick();
      this.assets.hideGhostPreview();
      this.hoveredGizmoAxis = null;
      this.gizmoDrag = null;
      this.draggingPlacedProp = false;
      this.dragActivated = false;
      this.dragStartClient = null;
      this.dragAnchorId = null;
      this.dragPendingCollapseId = null;
      this.dragInitialSnapshots = [];
      this.marqueeSelection = null;
      this.scene.setSelectionBox(null);
      this.scene.app.canvas.style.cursor = '';
      this.renderer.setSelectionRings([]);
      this.renderer.setRotationGizmo(null);
    } else {
      this.refreshSelectionRing();
    }
    if (tool !== 'LIQUID') {
      this.liquidTool.pickingTerrainLevel = false;
      this.liquidDrawStart = null;
      this.liquidDragAction = null;
      this.hoveredLiquidEdge = null;
      this.activeLiquidSnapLines = [];
      this.liquidPreviewRect = null;
      this.liquids.setOverlayState(null);
    } else {
      this.renderer.setBrushPreview([], []);
      this.refreshLiquidOverlay();
    }
    this.syncHoleMarkersVisibility();
    this.updatePreview(this.lastHoverHit);
    this.onStateChange?.();
  }

  setCliffSubMode(mode: CliffSubMode): void {
    this.cliffSubMode = mode;
    this.syncHoleMarkersVisibility();
    this.updatePreview(this.lastHoverHit, this.lastHoverRay);
    this.onStateChange?.();
  }

  syncHoleMarkersVisibility(): void {
    const showInCliff = this.activeTool === 'CLIFF' && this.cliffSubMode === 'hole';
    const showInPaint =
      this.activeTool === 'PAINT' &&
      (this.paint.layer === 'ERASE_OVERLAY' ||
        (this.paint.layer === 'OVERLAY' && this.paint.overlayId === VOID_OVERLAY_ID));
    const show = showInCliff || showInPaint;
    this.surfaceRenderer.setHoleMarkersVisible(show && this.activeLayer === 'surface');
    this.interiorRenderer.setHoleMarkersVisible(show && this.activeLayer === 'interior');
  }

  restoreAllHoles(): void {
    if (this.grid.countHoles() === 0) return;
    const layer = this.activeLayer;
    const rec = new TerrainStrokeRecorder(this.grid, 'Preencher todas as aberturas');
    for (let tz = 0; tz < this.grid.length; tz++) {
      for (let tx = 0; tx < this.grid.width; tx++) {
        this.grid.setHole(tx, tz, false);
      }
    }
    this.pushTerrainHistory(layer, rec.commit(this.grid));
    this.renderer.syncDirtyChunks();
    this.syncLayerVisibility();
    this.onStateChange?.();
  }

  clearAllVertexShadows(): void {
    const layer = this.activeLayer;
    const rec = new TerrainStrokeRecorder(this.grid, 'Limpar sombras dos vértices');
    let changed = false;
    for (let vz = 0; vz <= this.grid.length; vz++) {
      for (let vx = 0; vx <= this.grid.width; vx++) {
        if (this.grid.setVertexShadeByte(vx, vz, 0)) changed = true;
      }
    }
    if (!changed) return;
    this.pushTerrainHistory(layer, rec.commit(this.grid));
    this.renderer.syncDirtyChunks();
    this.onStateChange?.();
  }

  private pickTerrainForActiveTool(ray: Ray3): TerrainPickHit | null {
    const offsetY = this.activeLayerOffsetY;
    const localRay: Ray3 =
      offsetY !== 0
        ? {
            originX: ray.originX,
            originY: ray.originY - offsetY,
            originZ: ray.originZ,
            dirX: ray.dirX,
            dirY: ray.dirY,
            dirZ: ray.dirZ,
          }
        : ray;
    const hit =
      this.activeTool === 'CLIFF' && this.cliffSubMode === 'hole'
        ? pickTerrain(this.grid, localRay, { includeHoles: true })
        : pickTerrain(this.grid, localRay, { includeHoles: false }) ??
          pickTerrain(this.grid, localRay, { includeHoles: true });
    if (!hit || offsetY === 0) return hit;
    return { ...hit, worldY: hit.worldY + offsetY };
  }

  /** Returns all currently selected placed props on the active layer. */
  getSelectedPlacedProps(): PlacedAsset[] {
    const out: PlacedAsset[] = [];
    for (const id of this.assetTool.selectedPlacedIds) {
      const p = this.assets.getById(id);
      if (p && p.layer === this.activeLayer) {
        out.push(p);
      }
    }
    return out;
  }

  /** Selects a single placed prop (or clears selection when `id` is null). */
  selectPlacedProp(id: string | null): void {
    this.setSelectedPlacedProps(id ? [id] : [], id);
  }

  private syncSelectionTransformFromProp(p: PlacedAsset): void {
    this.selectionTransform.rotationDegrees = p.rotationDegrees;
    this.selectionTransform.rotationXDegrees = p.rotationXDegrees;
    this.selectionTransform.rotationZDegrees = p.rotationZDegrees;
    this.selectionTransform.flipX = p.flipX;
    this.selectionTransform.decoration = p.decoration;
    this.selectionTransform.scalePolicy = p.scalePolicy;
    this.selectionTransform.scaleX = p.scaleX;
    this.selectionTransform.scaleY = p.scaleY;
    this.selectionTransform.scaleZ = p.scaleZ;
    this.selectionTransform.yOffsetFeet = p.yOffsetFeet;
    this.selectionTransform.uniformScale =
      Math.abs(p.scaleX - p.scaleY) < 0.01 && Math.abs(p.scaleY - p.scaleZ) < 0.01;
  }

  /** True whenever one or more placed props are currently selected for live editing. */
  get isEditingSelectedProps(): boolean {
    return this.getSelectedPlacedProps().length > 0;
  }

  /**
   * Returns the transform state that inspector controls should display & target:
   * `selectionTransform` when editing selected placed prop(s), or `assetTool` for ghost placement.
   */
  getActiveAssetTransformState(): AssetTransformState {
    return this.isEditingSelectedProps ? this.selectionTransform : this.assetTool;
  }

  /** Switches asset sub-mode cleanly; returning to `place` clears selection so ghost placement transform is immediately active. */
  setAssetSubMode(mode: AssetSubMode): void {
    this.assetTool.subMode = mode;
    this.cancelGroupPivotPick();
    if (mode === 'place' && this.assetTool.selectedPlacedIds.length > 0) {
      this.selectPlacedProp(null);
      return;
    }
    this.refreshAssetPreview();
    this.onStateChange?.();
  }

  /** Toggles uniform scale on either the selected prop(s) or the placement ghost, keeping them independent. */
  setAssetUniformScale(uniform: boolean): void {
    const selected = this.getSelectedPlacedProps();
    if (selected.length > 0) {
      this.selectionTransform.uniformScale = uniform;
      if (uniform) {
        const s = this.selectionTransform.scaleX;
        this.selectionTransform.scaleY = s;
        this.selectionTransform.scaleZ = s;
        this.applyAssetTransformChange({ scaleX: s, scaleY: s, scaleZ: s });
      }
      this.onStateChange?.();
      return;
    }
    this.assetTool.uniformScale = uniform;
    if (uniform) {
      const s = this.assetTool.scaleX;
      this.assetTool.scaleY = s;
      this.assetTool.scaleZ = s;
    }
    this.updatePreview(this.lastHoverHit, this.lastHoverRay);
    this.onStateChange?.();
  }

  /** Replaces the current multi-selection with `ids` (filtered to existing props on the active layer). */
  setSelectedPlacedProps(ids: readonly string[], primaryId?: string | null): void {
    const layerIds = new Set(this.assets.getPlacedForLayer(this.activeLayer).map((p) => p.id));
    const validIds = normalizeSelectionIds(ids, layerIds);
    const resolvedPrimary =
      primaryId && validIds.includes(primaryId)
        ? primaryId
        : validIds.length > 0
          ? validIds[validIds.length - 1]!
          : null;

    this.cancelGroupPivotPick();
    this.assetTool.selectedPlacedIds = validIds;
    this.assetTool.selectedPlacedId = resolvedPrimary;
    this.hoveredGizmoAxis = null;
    this.gizmoDrag = null;

    const p = this.assets.getById(resolvedPrimary);
    if (p) {
      this.syncSelectionTransformFromProp(p);
    }
    this.refreshSelectionRing();
    this.onStateChange?.();
  }

  /** Toggles a placed prop in or out of the multi-selection (Shift+Click). */
  togglePlacedPropSelection(id: string): void {
    const nextIds = toggleSelectionId(this.assetTool.selectedPlacedIds, id);
    const primary = nextIds.includes(id) ? id : nextIds[nextIds.length - 1] ?? null;
    this.setSelectedPlacedProps(nextIds, primary);
  }

  /** Selects every placed prop on the currently active layer (Ctrl+A). */
  selectAllPlacedProps(): void {
    const layerProps = this.assets.getPlacedForLayer(this.activeLayer);
    this.setSelectedPlacedProps(layerProps.map((p) => p.id));
  }

  /** Deletes all currently selected placed props. Returns the number removed. */
  deleteSelectedPlacedProps(): number {
    const ids = [...this.assetTool.selectedPlacedIds];
    if (ids.length === 0) return 0;
    const before = this.snapshotPropsByIds(ids);
    let removedCount = 0;
    for (const id of ids) {
      if (this.assets.removeById(id)) {
        removedCount++;
      }
    }
    this.assetTool.selectedPlacedId = null;
    this.assetTool.selectedPlacedIds = [];
    this.cancelGroupPivotPick();
    this.hoveredGizmoAxis = null;
    this.gizmoDrag = null;
    if (removedCount > 0) {
      this.recordPropsCommand('Excluir objetos', before, []);
      this.refreshSelectionRing();
      this.syncDynamicLights();
      this.scene.fitSunShadows();
      this.onStateChange?.();
    }
    return removedCount;
  }

  arrangeSelectedProps(operation: Arrangement): void {
    if (this.hasActivePointerDrag()) return;
    const ids = this.assetTool.selectedPlacedIds;
    const before = this.snapshotPropsByIds(ids);
    if (before.length !== ids.length || before.some(p => p.layer !== this.activeLayer)) return;
    const plan = planArrangement(
      operation, before, this.assetTool.selectedPlacedId, this.grid, this.assetTool.snapMode === 'center',
    );
    if ('error' in plan) {
      this.onAssetMessage?.(plan.error, true);
      return;
    }
    if (!plan.changes.length) return;
    const changed = new Set(plan.changes.map(p => p.id));
    for (const { id, tileX, tileZ, yOffsetFeet } of plan.changes) {
      this.assets.updatePlacedTransform(id, { tileX, tileZ, yOffsetFeet });
    }
    this.lastArrangement = operation;
    this.recordPropsCommand(arrangements[operation].label, before.filter(p => changed.has(p.id)), plan.changes);
    const primary = this.assets.getById(this.assetTool.selectedPlacedId)!;
    this.syncSelectionTransformFromProp(primary);
    this.refreshSelectionRing();
    this.syncDynamicLights();
    this.scene.fitSunShadows();
    this.onStateChange?.();
  }

  private cancelGroupPivotPick(): void {
    if (!this.pickingGroupPivot) return;
    this.pickingGroupPivot = false;
    this.scene.app.canvas.style.cursor = '';
    this.renderer.setBrushPreview([], []);
  }

  setGroupPivot(pivot: GroupPivot | 'pick'): void {
    if (this.hasActivePointerDrag()) return;
    this.pickingGroupPivot = pivot === 'pick';
    this.scene.app.canvas.style.cursor = this.pickingGroupPivot ? 'crosshair' : '';
    if (pivot !== 'pick') this.groupPivot = pivot;
    this.hoveredGizmoAxis = null;
    this.refreshAssetPreview();
    this.onStateChange?.();
  }

  private resolveGroupPivot(selected: readonly PropPositionSnapshot[]): TilePoint | null {
    if (this.groupPivot === 'individual') return null;
    if (this.groupPivot === 'median') return computeGroupCentroid(selected);
    if (this.groupPivot === 'active') return selected.find(p => p.id === this.assetTool.selectedPlacedId) ?? null;
    return this.groupPivot;
  }

  copySelectedPlacedProps(): boolean {
    const ids = this.assetTool.selectedPlacedIds;
    const snapshots = this.snapshotPropsByIds(ids);
    if (snapshots.length !== ids.length) return false;
    const clipboard = copyPlacements(snapshots, this.assetTool.selectedPlacedId, this.activeLayer);
    if (!clipboard) return false;
    this.placementClipboard = clipboard;
    const summary = clipboard.length === 1 ? 'Objeto copiado' : `${clipboard.length} objetos copiados`;
    this.onAssetMessage?.(`${summary}. Use Ctrl+V para colar no cursor.`);
    return true;
  }

  async pastePlacedPropsAtCursor(): Promise<PlacedAsset[]> {
    if (!this.placementClipboard || this.hasActivePointerDrag()) return [];
    // Recast in case the camera or active layer moved under a stationary cursor.
    const hit = this.cursor && this.pickTerrainForActiveTool(this.scene.clientPointToRay(this.cursor.x, this.cursor.y));
    if (!hit) {
      this.onAssetMessage?.('Posicione o cursor sobre o mapa para colar.', true);
      return [];
    }
    const grid = this.grid;
    const catalog = this.assets.entries;
    const plan = planPaste(
      this.placementClipboard, catalog, this.activeLayer, grid, this.assetTool.snapMode === 'center',
      (entry, rotation) => this.snapAssetCoord(hit, entry, rotation, false),
    );
    if ('error' in plan) {
      this.onAssetMessage?.(plan.error, true);
      return [];
    }

    let copies: PlacedAsset[];
    try {
      copies = await this.assets.placePropGroup(plan.props, () =>
        !this.eventAbort.signal.aborted && this.grid === grid && this.assets.entries === catalog &&
        this.activeTool === 'ASSET' && !this.hasActivePointerDrag()
      );
    } catch (error) {
      console.error('Failed to paste objects', error);
      this.onAssetMessage?.('Não foi possível carregar o grupo. Nenhum objeto foi colado.', true);
      return [];
    }
    if (!copies.length) return [];
    const ids = copies.map(p => p.id);
    this.recordPropsCommand('Colar objetos', [], this.snapshotPropsByIds(ids));
    this.syncDynamicLights();
    this.scene.fitSunShadows();
    this.setSelectedPlacedProps(ids, ids[0]);
    return copies;
  }

  /** Duplicates all currently selected placed props as a group (+1 tile X) and selects the copies. */
  async duplicateSelectedPlacedProps(): Promise<PlacedAsset[]> {
    const selected = this.getSelectedPlacedProps();
    if (selected.length === 0) return [];
    const copies: PlacedAsset[] = [];
    for (const p of selected) {
      const copy = await this.assets.duplicateAsset(p.id, 1, 0);
      if (copy) copies.push(copy);
    }
    if (copies.length > 0) {
      const after = this.snapshotPropsByIds(copies.map((c) => c.id));
      this.recordPropsCommand('Duplicar objetos', [], after);
      this.setSelectedPlacedProps(copies.map((c) => c.id));
      this.syncDynamicLights();
      this.scene.fitSunShadows();
    }
    return copies;
  }

  private getActiveGizmoAnchor(): {
    x: number;
    y: number;
    z: number;
    radius: number;
    rotationXDegrees: number;
    rotationDegrees: number;
    rotationZDegrees: number;
  } | null {
    const selected = this.getSelectedPlacedProps();
    if (selected.length === 0) return null;
    if (selected.length === 1) {
      return this.assets.getWorldGizmoAnchor(selected[0]!);
    }
    const primary = this.assets.getById(this.assetTool.selectedPlacedId) ?? selected[selected.length - 1]!;
    const pivot = this.resolveGroupPivot(selected) ?? primary;
    const cx = pivot.tileX * TILE_SIZE_METERS;
    const cz = pivot.tileZ * TILE_SIZE_METERS;
    const anchors = selected.map(p => this.assets.getWorldGizmoAnchor(p));
    const cy = this.groupPivot === 'median'
      ? anchors.reduce((sum, a) => sum + a.y, 0) / anchors.length
      : typeof this.groupPivot === 'object'
        ? heightUnitsToMeters(this.grid.sampleHeightAtTileCoord(pivot.tileX, pivot.tileZ)) + 1
        : anchors[selected.indexOf(primary)]!.y;
    let maxExtent = 0;
    for (const a of anchors) {
      const dist = Math.hypot(a.x - cx, a.y - cy, a.z - cz) + a.radius * 0.45;
      if (dist > maxExtent) maxExtent = dist;
    }
    return {
      x: cx,
      y: cy,
      z: cz,
      radius: Math.max(1.1, Math.min(6.0, maxExtent)),
      rotationXDegrees: primary.rotationXDegrees,
      rotationDegrees: primary.rotationDegrees,
      rotationZDegrees: primary.rotationZDegrees,
    };
  }

  refreshSelectionRing(): void {
    if (this.activeTool !== 'ASSET') {
      this.renderer.setSelectionRings([]);
      this.renderer.setRotationGizmo(null);
      return;
    }
    const selected = this.getSelectedPlacedProps();
    const rings = selected.map((p) => ({
      ...this.assets.getWorldRing(p),
      primary: p.id === this.assetTool.selectedPlacedId,
    }));
    this.renderer.setSelectionRings(rings);

    const anchor = this.assetTool.showRotationGizmo ? this.getActiveGizmoAnchor() : null;
    if (anchor) {
      this.renderer.setRotationGizmo({
        x: anchor.x,
        y: anchor.y,
        z: anchor.z,
        radius: anchor.radius,
        rotationXDegrees: anchor.rotationXDegrees,
        rotationDegrees: anchor.rotationDegrees,
        hoveredAxis: this.hoveredGizmoAxis,
        activeAxis: this.gizmoDrag?.axis ?? null,
        activeAngleRad: this.gizmoDrag?.currentAngleRad,
      });
    } else {
      this.renderer.setRotationGizmo(null);
    }
  }

  /** Toggles horizontal mirror (`flipX`) on the selected prop(s) or ghost preview. */
  toggleAssetFlipX(): void {
    const target = this.getActiveAssetTransformState();
    target.flipX = !target.flipX;
    this.applyAssetTransformChange({ flipX: target.flipX });
    this.onStateChange?.();
  }

  /** Toggles decoration (no-collision) mode for selected prop(s), or for placement ghost when nothing is selected. */
  setAssetDecoration(decoration: boolean): void {
    const selected = this.getSelectedPlacedProps();
    if (selected.length > 0) {
      this.selectionTransform.decoration = decoration;
      const ids = selected.map((p) => p.id);
      const before = this.snapshotPropsByIds(ids);
      for (const p of selected) {
        this.assets.setPropDecoration(p.id, decoration);
      }
      const after = this.snapshotPropsByIds(ids);
      this.recordPropsCommand('Alternar decoração sem colisão', before, after);
    } else {
      this.assetTool.decoration = decoration;
    }
    this.onStateChange?.();
  }

  /** Both discrete turns and live gizmo drags start from an immutable selection snapshot. */
  private applyRotationDelta(before: readonly PlacedPropSnapshot[], axis: RotationAxis, delta: number): boolean {
    const primary = before.find(p => p.id === this.assetTool.selectedPlacedId);
    if (!primary || before.length !== this.assetTool.selectedPlacedIds.length ||
        before.some(p => p.layer !== this.activeLayer)) return false;
    const key = rotationKey[axis];
    if (axis === 'y' && before.length > 1) {
      const updates = computeGroupYawRotationUpdates(
        before, delta, this.grid.width, this.grid.length, this.resolveGroupPivot(before),
      );
      if (!updates.length) return false;
      const centered = this.assetTool.snapMode === 'center';
      if (delta !== 0 && updates.some((u, i) =>
        !fitsPlacement(this.grid, centered, before[i]!.entry, u.rotationDegrees, u.tileX, u.tileZ)
      )) return false;
      for (const { id, ...patch } of updates) this.assets.updatePlacedTransform(id, patch);
    } else {
      for (const p of before) {
        this.assets.updatePlacedTransform(p.id, { [key]: normalizeAngleDegrees(p[key] + delta) });
      }
    }
    this.selectionTransform[key] = normalizeAngleDegrees(primary[key] + delta);
    return true;
  }

  rotateAssetAxis(axis: RotationAxis, deltaDegrees: number, fromSlider = false): void {
    if (this.hasActivePointerDrag() || deltaDegrees % 360 === 0) return;
    const ids = this.assetTool.selectedPlacedIds;
    if (ids.length > 1) {
      const before = this.snapshotPropsByIds(ids);
      if (!this.applyRotationDelta(before, axis, deltaDegrees)) {
        this.onAssetMessage?.('O giro levaria objetos para fora do mapa.', true);
        return;
      }
      const mergeKey = fromSlider ? `prop:rotate:${axis}:${ids.join(',')}` : undefined;
      this.recordPropsCommand('Girar objetos', before, this.snapshotPropsByIds(ids), mergeKey);
      this.refreshSelectionRing();
      this.syncDynamicLights();
      this.scene.fitSunShadows();
      this.updatePreview(this.lastHoverHit, this.lastHoverRay);
    } else {
      const key = rotationKey[axis];
      const target = this.getActiveAssetTransformState();
      this.applyAssetTransformChange({ [key]: normalizeAngleDegrees(target[key] + deltaDegrees) });
    }
    if (!fromSlider) this.onStateChange?.();
  }

  /** Resets rotation on a single axis (`x`, `y`, `z`) or all axes when omitted. */
  resetAssetRotation(axis?: RotationAxis): void {
    if (axis === 'y' && this.assetTool.selectedPlacedIds.length > 1) {
      this.rotateAssetAxis('y', -this.selectionTransform.rotationDegrees);
      return;
    }
    const target = this.getActiveAssetTransformState();
    const patch: Partial<{
      rotationDegrees: number;
      rotationXDegrees: number;
      rotationZDegrees: number;
    }> = {};
    if (!axis || axis === 'x') {
      target.rotationXDegrees = 0;
      patch.rotationXDegrees = 0;
    }
    if (!axis || axis === 'y') {
      target.rotationDegrees = 0;
      patch.rotationDegrees = 0;
    }
    if (!axis || axis === 'z') {
      target.rotationZDegrees = 0;
      patch.rotationZDegrees = 0;
    }
    this.applyAssetTransformChange(patch);
    this.onStateChange?.();
  }

  /** Shows or hides the interactive 3D axis rotation gizmo on selected props. */
  setShowRotationGizmo(show: boolean): void {
    this.assetTool.showRotationGizmo = show;
    if (!show) {
      this.hoveredGizmoAxis = null;
      this.gizmoDrag = null;
    }
    this.refreshSelectionRing();
    this.onStateChange?.();
  }

  /** Refreshes ghost preview & selection ring without mutating any already-placed prop's transform. */
  refreshAssetPreview(): void {
    this.refreshSelectionRing();
    this.updatePreview(this.lastHoverHit, this.lastHoverRay);
  }

  /** Updates elevation offset on all selected props (if any), or on the ghost preview offset when nothing is selected. */
  setAssetElevationFeet(yOffsetFeet: number): void {
    const selected = this.getSelectedPlacedProps();
    if (selected.length > 0) {
      this.selectionTransform.yOffsetFeet = yOffsetFeet;
      const ids = selected.map((p) => p.id);
      const before = this.snapshotPropsByIds(ids);
      for (const p of selected) {
        this.assets.updatePlacedTransform(p.id, { yOffsetFeet });
      }
      const after = this.snapshotPropsByIds(ids);
      this.recordPropsCommand('Ajustar elevação dos objetos', before, after, `prop:elev:${ids.join(',')}`);
      this.refreshSelectionRing();
      this.syncDynamicLights();
      this.scene.fitSunShadows();
    } else {
      this.assetTool.yOffsetFeet = yOffsetFeet;
    }
    this.updatePreview(this.lastHoverHit, this.lastHoverRay);
  }

  /**
   * Applies a partial transform patch to all selected placed props (updating `selectionTransform` only)
   * OR to the placement ghost (`assetTool`) when no props are selected.
   */
  applyAssetTransformChange(
    patch?: Partial<{
      rotationDegrees: number;
      rotationXDegrees: number;
      rotationZDegrees: number;
      flipX: boolean;
      scalePolicy: AssetScalePolicy;
      scaleX: number;
      scaleY: number;
      scaleZ: number;
    }>
  ): void {
    const selected = this.getSelectedPlacedProps();
    const target = selected.length > 0 ? this.selectionTransform : this.assetTool;
    if (selected.length > 1 && patch?.rotationDegrees !== undefined && Object.keys(patch).length === 1) {
      this.rotateAssetAxis('y', patch.rotationDegrees - target.rotationDegrees, true);
      return;
    }
    const resolvedPatch = patch ?? {
      rotationDegrees: target.rotationDegrees,
      rotationXDegrees: target.rotationXDegrees,
      rotationZDegrees: target.rotationZDegrees,
      flipX: target.flipX,
      scalePolicy: target.scalePolicy,
      scaleX: target.scaleX,
      scaleY: target.scaleY,
      scaleZ: target.scaleZ,
    };
    if (resolvedPatch.rotationDegrees !== undefined) target.rotationDegrees = resolvedPatch.rotationDegrees;
    if (resolvedPatch.rotationXDegrees !== undefined) target.rotationXDegrees = resolvedPatch.rotationXDegrees;
    if (resolvedPatch.rotationZDegrees !== undefined) target.rotationZDegrees = resolvedPatch.rotationZDegrees;
    if (resolvedPatch.flipX !== undefined) target.flipX = resolvedPatch.flipX;
    if (resolvedPatch.scalePolicy !== undefined) target.scalePolicy = resolvedPatch.scalePolicy;
    if (resolvedPatch.scaleX !== undefined) target.scaleX = resolvedPatch.scaleX;
    if (resolvedPatch.scaleY !== undefined) target.scaleY = resolvedPatch.scaleY;
    if (resolvedPatch.scaleZ !== undefined) target.scaleZ = resolvedPatch.scaleZ;

    if (selected.length > 0) {
      const ids = selected.map((p) => p.id);
      const before = this.snapshotPropsByIds(ids);
      for (const p of selected) {
        this.assets.updatePlacedTransform(p.id, resolvedPatch);
      }
      const after = this.snapshotPropsByIds(ids);
      this.recordPropsCommand('Transformar objetos', before, after, `prop:transform:${ids.join(',')}`);
      this.refreshSelectionRing();
      this.syncDynamicLights();
      this.scene.fitSunShadows();
    }
    this.updatePreview(this.lastHoverHit, this.lastHoverRay);
  }

  async replaceSelectedPlaced(): Promise<void> {
    const { selectedAsset, preserveScaleOnReplace } = this.assetTool;
    const selected = this.getSelectedPlacedProps();
    if (selected.length === 0 || !selectedAsset) return;
    const ids = selected.map((p) => p.id);
    const before = this.snapshotPropsByIds(ids);
    for (const id of ids) {
      await this.assets.replacePlacedAsset(id, selectedAsset, preserveScaleOnReplace);
    }
    const after = this.snapshotPropsByIds(ids);
    this.recordPropsCommand('Trocar objetos', before, after);
    this.setSelectedPlacedProps(ids, this.assetTool.selectedPlacedId);
    this.syncDynamicLights();
    this.scene.fitSunShadows();
    this.onStateChange?.();
  }

  async replaceAllMatchingSelected(): Promise<void> {
    const { selectedPlacedId, selectedAsset, preserveScaleOnReplace } = this.assetTool;
    const current = this.assets.getById(selectedPlacedId);
    if (!current || !selectedAsset) return;
    const targetIds = this.assets.placedAssets
      .filter((p) => p.entry.key === current.entry.key)
      .map((p) => p.id);
    const before = this.snapshotPropsByIds(targetIds);
    await this.assets.replaceAllOfKey(current.entry.key, selectedAsset, preserveScaleOnReplace);
    const after = this.snapshotPropsByIds(targetIds);
    this.recordPropsCommand('Trocar todos os objetos do mesmo tipo', before, after);
    this.setSelectedPlacedProps(this.assetTool.selectedPlacedIds, selectedPlacedId);
    this.syncDynamicLights();
    this.scene.fitSunShadows();
    this.onStateChange?.();
  }

  async undo(): Promise<boolean> {
    const cmd = await this.editorHistory.undo();
    // Commands may notify during the transaction, before history revisions and buttons settle.
    if (cmd) this.onStateChange?.();
    return cmd !== null;
  }

  async redo(): Promise<boolean> {
    const cmd = await this.editorHistory.redo();
    if (cmd) this.onStateChange?.();
    return cmd !== null;
  }

  private finishActiveTerrainStroke(notify: boolean): void {
    if (this.measureStart) {
      this.measureStart = null;
      this.renderer.setRulerLine(null, null);
      this.scene.setRulerLabel(null, '');
    }
    this.isLeftDragging = false;
    this.gradeStart = null;
    this.gradeDirtyBounds = null;
    this.lastPaintTile = null;
    if (!this.strokeRecorder) return;

    const layer = this.activeLayer;
    const tx = this.strokeRecorder.commit(this.grid);
    this.pushTerrainHistory(layer, tx);
    this.strokeRecorder = null;
    if (tx.heights.length > 0) {
      this.assets.reseatAllOnTerrain(this.activeLayer);
      this.refreshSelectionRing();
      this.scene.fitSunShadows();
    }
    if (tx.holes.length > 0) {
      this.syncLayerVisibility();
    }
    if (tx.heights.length > 0 || tx.holes.length > 0) {
      this.liquids.refreshDepths(this.activeLayer);
    }
    if (tx.heights.length > 0 || tx.tiles.length > 0 || tx.holes.length > 0) {
      this.syncDynamicLights();
    }
    if (notify) {
      this.onStateChange?.();
    }
  }

  selectCatalogAsset(entry: WorldLabAssetEntry | null): void {
    this.assetTool.selectedAsset = entry;
    if (entry && isWallDecorEntry(entry)) {
      this.assetTool.snapMode = 'wall';
    } else if (entry && this.assetTool.snapMode === 'wall') {
      this.assetTool.snapMode = 'center';
    }
    this.refreshAssetPreview();
    this.onStateChange?.();
  }

  private snapAssetCoord(
    hit: TerrainPickHit,
    entry: WorldLabAssetEntry | null = this.assetTool.selectedAsset,
    rotationDegrees = this.assetTool.rotationDegrees,
    clampToGrid = true
  ): {
    x: number;
    z: number;
    rotationDegrees: number;
    startX: number;
    startZ: number;
    widthTiles: number;
    lengthTiles: number;
    wallSnap: WallSnapResult | null;
  } {
    if (this.assetTool.snapMode === 'wall') {
      const spanTiles = entry ? Math.max(entry.nominalWidthTiles, entry.nominalLengthTiles) : 1;
      const ws = resolveWallSnap(
        hit.tileX,
        hit.tileZ,
        hit.tileFloatX,
        hit.tileFloatZ,
        this.assetTool.wallDecorMode,
        this.assets.getWallSupportCandidates(),
        this.assetTool.wallOffsetFeet / TILE_SIZE_FEET,
        this.assetTool.wallEdgeAlign,
        spanTiles
      );
      const rot = entry ? getRotatedFootprint(entry, ws.rotationDegrees) : { widthTiles: 1, lengthTiles: 1 };
      const startX =
        rot.widthTiles > 1 || this.assetTool.wallEdgeAlign === 'corner'
          ? Math.round(ws.tileX - rot.widthTiles * 0.5)
          : ws.edgeTileX;
      const startZ =
        rot.lengthTiles > 1 || this.assetTool.wallEdgeAlign === 'corner'
          ? Math.round(ws.tileZ - rot.lengthTiles * 0.5)
          : ws.edgeTileZ;
      return {
        x: ws.tileX,
        z: ws.tileZ,
        rotationDegrees: ws.rotationDegrees,
        startX,
        startZ,
        widthTiles: rot.widthTiles,
        lengthTiles: rot.lengthTiles,
        wallSnap: ws,
      };
    }

    const rot = entry ? getRotatedFootprint(entry, rotationDegrees) : { widthTiles: 1, lengthTiles: 1 };
    const snap = computeSnappedFootprint(
      hit.tileX,
      hit.tileZ,
      rot.widthTiles,
      rot.lengthTiles,
      this.grid.width,
      this.grid.length,
      clampToGrid
    );
    if (this.assetTool.snapMode === 'center') {
      return {
        x: snap.centerX,
        z: snap.centerZ,
        rotationDegrees,
        startX: snap.startX,
        startZ: snap.startZ,
        widthTiles: rot.widthTiles,
        lengthTiles: rot.lengthTiles,
        wallSnap: null,
      };
    }
    if (this.assetTool.snapMode === 'corner') {
      return {
        x: hit.vertexX,
        z: hit.vertexZ,
        rotationDegrees,
        startX: Math.round(hit.vertexX - rot.widthTiles * 0.5),
        startZ: Math.round(hit.vertexZ - rot.lengthTiles * 0.5),
        widthTiles: rot.widthTiles,
        lengthTiles: rot.lengthTiles,
        wallSnap: null,
      };
    }
    return {
      x: hit.tileFloatX,
      z: hit.tileFloatZ,
      rotationDegrees,
      startX: Math.floor(hit.tileFloatX - rot.widthTiles * 0.5 + 0.5),
      startZ: Math.floor(hit.tileFloatZ - rot.lengthTiles * 0.5 + 0.5),
      widthTiles: rot.widthTiles,
      lengthTiles: rot.lengthTiles,
      wallSnap: null,
    };
  }

  private buildFootprintOutlines(
    startX: number,
    startZ: number,
    widthTiles: number,
    lengthTiles: number,
    color: readonly [number, number, number]
  ): { tx: number; tz: number; color: readonly [number, number, number] }[] {
    const outlines: { tx: number; tz: number; color: readonly [number, number, number] }[] = [];
    for (let dz = 0; dz < lengthTiles; dz++) {
      for (let dx = 0; dx < widthTiles; dx++) {
        const tx = startX + dx;
        const tz = startZ + dz;
        if (this.grid.inTileBounds(tx, tz)) {
          outlines.push({ tx, tz, color });
        }
      }
    }
    return outlines;
  }

  private getCurrentAssetTransform(): AssetTransformOptions {
    const a = this.assetTool;
    return {
      rotationDegrees: a.rotationDegrees,
      rotationXDegrees: a.rotationXDegrees,
      rotationZDegrees: a.rotationZDegrees,
      flipX: a.flipX,
      decoration: a.decoration,
      scalePolicy: a.scalePolicy,
      scaleX: a.scaleX,
      scaleY: a.scaleY,
      scaleZ: a.scaleZ,
      yOffsetFeet: a.yOffsetFeet,
    };
  }

  private pickSelectedPropGizmo(ray: Ray3): ReturnType<typeof pickRotationGizmoAxis> {
    if (this.activeTool !== 'ASSET' || !this.assetTool.showRotationGizmo) {
      return null;
    }
    const anchor = this.getActiveGizmoAnchor();
    if (!anchor) return null;
    const worldCenter: Vec3 = {
      x: anchor.x,
      y: anchor.y + this.activeLayerOffsetY,
      z: anchor.z,
    };
    return pickRotationGizmoAxis(
      ray,
      worldCenter,
      anchor.radius,
      anchor.rotationXDegrees,
      anchor.rotationDegrees
    );
  }

  private hasActivePointerDrag(): boolean {
    return (
      this.draggingPathPoint ||
      this.isLeftDragging ||
      this.draggingPlacedProp ||
      this.draggingCustomLight ||
      this.gizmoDrag !== null ||
      this.marqueeSelection !== null ||
      this.liquidDrawStart !== null ||
      this.liquidDragAction !== null
    );
  }

  private capturePointer(pointerId: number): void {
    const canvas = this.scene.app.canvas;
    try {
      if (typeof canvas.setPointerCapture === 'function') {
        canvas.setPointerCapture(pointerId);
        this.activePointerId = pointerId;
      }
    } catch {
      // Ignore synthetic or non-capturable pointers
    }
  }

  private releaseCapturedPointer(pointerId?: number): void {
    const id = pointerId ?? this.activePointerId;
    if (id === null) return;
    if (pointerId === undefined || pointerId === this.activePointerId) {
      this.activePointerId = null;
    }
    const canvas = this.scene.app.canvas;
    try {
      if (typeof canvas.hasPointerCapture === 'function' && canvas.hasPointerCapture(id)) {
        canvas.releasePointerCapture(id);
      }
    } catch {
      // Ignore release errors on detached or synthetic pointers
    }
  }

  private attachPointerListeners(): void {
    const canvas = this.scene.app.canvas;
    const { signal } = this.eventAbort;

    canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); }, { signal });

    canvas.addEventListener('pointerleave', () => {
      this.cursor = null;
      if (this.hasActivePointerDrag()) return;
      this.lastHoverHit = null;
      this.lastHoverRay = null;
      this.emitHover(null);
      this.assets.hideGhostPreview();
      if (this.activeTool === 'PATH') this.updatePreview(null);
      else this.renderer.setBrushPreview([], []);
      if (this.hoveredLiquidEdge !== null || this.liquidPreviewRect !== null || this.activeLiquidSnapLines.length > 0) {
        this.hoveredLiquidEdge = null;
        this.liquidPreviewRect = null;
        this.activeLiquidSnapLines = [];
        if (this.activeTool === 'LIQUID') {
          this.refreshLiquidOverlay();
        }
      }
      if (this.hoveredGizmoAxis !== null) {
        this.hoveredGizmoAxis = null;
        canvas.style.cursor = '';
        this.refreshSelectionRing();
      }
    }, { signal });

    canvas.addEventListener('pointermove', (e) => {
      this.cursor = { x: e.clientX, y: e.clientY };
      const ray = this.scene.clientPointToRay(e.clientX, e.clientY);
      const hit = this.pickTerrainForActiveTool(ray);
      const previous = this.lastHoverHit;
      this.lastHoverRay = ray;
      this.lastHoverHit = hit;
      this.emitHover(hit);

      if (this.activeTool === 'PATH') {
        this.movePathCursor(previous, hit);
        return;
      }

      if (this.activeTool === 'LIQUID') {
        this.handleLiquidPointerMove(ray, hit);
        return;
      }

      if (this.activeTool === 'MEASURE' && this.measureStart && hit) {
        this.updateRuler(hit);
        return;
      }

      if (this.marqueeSelection) {
        const rect = canvas.getBoundingClientRect();
        this.marqueeSelection.currentCanvasX = e.clientX - rect.left;
        this.marqueeSelection.currentCanvasY = e.clientY - rect.top;
        const distPx = Math.hypot(
          this.marqueeSelection.currentCanvasX - this.marqueeSelection.startCanvasX,
          this.marqueeSelection.currentCanvasY - this.marqueeSelection.startCanvasY
        );
        if (distPx >= 4) {
          this.marqueeSelection.activated = true;
          this.scene.setSelectionBox(
            normalizeScreenRect(
              this.marqueeSelection.startCanvasX,
              this.marqueeSelection.startCanvasY,
              this.marqueeSelection.currentCanvasX,
              this.marqueeSelection.currentCanvasY
            )
          );
        }
        return;
      }

      if (this.gizmoDrag) {
        const planeHit = intersectRayGizmoPlane(ray, this.gizmoDrag.center, this.gizmoDrag.basis);
        if (planeHit) {
          let deltaDeg = ((planeHit.angleRad - this.gizmoDrag.startAngleRad) * 180) / Math.PI;
          const snapStep = e.shiftKey ? 15 : 1;
          deltaDeg = Math.round(deltaDeg / snapStep) * snapStep;
          const drag = this.gizmoDrag;
          const valid = this.applyRotationDelta(drag.beforePropSnapshots, drag.axis, deltaDeg);
          if (valid) {
            drag.blocked = false;
            drag.currentAngleRad = planeHit.angleRad;
          } else {
            if (drag.blocked) return;
            drag.blocked = true;
            this.applyRotationDelta(drag.beforePropSnapshots, drag.axis, 0);
            drag.currentAngleRad = drag.startAngleRad;
            this.onAssetMessage?.('O giro levaria objetos para fora do mapa.', true);
          }
          this.refreshSelectionRing();
          this.onStateChange?.();
        }
        return;
      }

      if (this.draggingPlacedProp && this.dragAnchorId && this.dragInitialSnapshots.length > 0) {
        if (!this.dragActivated && this.dragStartClient) {
          const distPx = Math.hypot(e.clientX - this.dragStartClient.x, e.clientY - this.dragStartClient.y);
          if (distPx < 6) {
            return;
          }
          this.dragActivated = true;
        }
        const dragged = this.assets.getById(this.dragAnchorId);
        const isMulti = this.dragInitialSnapshots.length > 1;
        const selectedIdSet = isMulti ? new Set(this.dragInitialSnapshots.map((s) => s.id)) : null;
        const stackHit =
          this.assetTool.stackOnModels && dragged
            ? resolveStackPlacement(
                ray,
                this.grid,
                dragged.entry,
                dragged.rotationDegrees,
                this.assetTool.snapMode,
                selectedIdSet
                  ? this.assets.getStackablePropBounds().filter((b) => !selectedIdSet.has(b.id))
                  : this.assets.getStackablePropBounds(),
                dragged.id,
                this.activeLayerOffsetY
              )
            : null;

        if (stackHit) {
          const updates = computeGroupDragUpdates(
            this.dragInitialSnapshots,
            this.dragAnchorId,
            stackHit.tileX,
            stackHit.tileZ,
            stackHit.yOffsetFeet,
            this.grid.width,
            this.grid.length
          );
          for (const u of updates) {
            this.assets.updatePlacedTransform(u.id, {
              tileX: u.tileX,
              tileZ: u.tileZ,
              yOffsetFeet: u.yOffsetFeet,
            });
          }
          this.renderer.setBrushPreview([], [], [], [
            { ...stackHit.surfaceBox, color: [0.35, 0.98, 0.45] },
          ]);
          this.refreshSelectionRing();
          return;
        }

        if (hit) {
          const snapped = this.snapAssetCoord(
            hit,
            dragged?.entry ?? null,
            dragged?.rotationDegrees ?? this.assetTool.rotationDegrees
          );
          const anchorSnap = this.dragInitialSnapshots.find((s) => s.id === this.dragAnchorId);
          const targetYOffsetFeet = isMulti && anchorSnap ? anchorSnap.yOffsetFeet : 0;
          const updates = computeGroupDragUpdates(
            this.dragInitialSnapshots,
            this.dragAnchorId,
            snapped.x,
            snapped.z,
            targetYOffsetFeet,
            this.grid.width,
            this.grid.length
          );
          for (const u of updates) {
            this.assets.updatePlacedTransform(u.id, {
              tileX: u.tileX,
              tileZ: u.tileZ,
              yOffsetFeet: u.yOffsetFeet,
            });
          }
          this.renderer.setBrushPreview(
            [],
            this.buildFootprintOutlines(
              snapped.startX,
              snapped.startZ,
              snapped.widthTiles,
              snapped.lengthTiles,
              [0.35, 0.95, 0.5]
            )
          );
          this.refreshSelectionRing();
        }
        return;
      }

      if (this.draggingCustomLight && this.lightTool.selectedLightId) {
        const planeHit =
          this.dragCustomLightPlaneY !== null
            ? intersectHorizontalPlane(ray, this.dragCustomLightPlaneY)
            : null;
        const usePlane =
          planeHit !== null &&
          planeHit.tileX >= -2 &&
          planeHit.tileX <= this.grid.width + 2 &&
          planeHit.tileZ >= -2 &&
          planeHit.tileZ <= this.grid.length + 2;
        const coordX = usePlane ? planeHit.tileX : hit?.tileFloatX;
        const coordZ = usePlane ? planeHit.tileZ : hit?.tileFloatZ;
        if (coordX !== undefined && coordZ !== undefined) {
          const snappedX = this.lightTool.snapToHalfTile
            ? Math.round(coordX * 2) / 2
            : Number(coordX.toFixed(2));
          const snappedZ = this.lightTool.snapToHalfTile
            ? Math.round(coordZ * 2) / 2
            : Number(coordZ.toFixed(2));
          this.lighting.updateCustomLight(this.lightTool.selectedLightId, {
            tileX: Math.max(0, Math.min(this.grid.width, snappedX)),
            tileZ: Math.max(0, Math.min(this.grid.length, snappedZ)),
          });
          this.syncDynamicLights();
        }
        return;
      }

      if (this.isLeftDragging && hit) {
        this.handleDrag(hit, e);
      }
      if (this.activeTool === 'ASSET' && !this.draggingPlacedProp && !this.pickingGroupPivot) {
        const gizmoHit = this.pickSelectedPropGizmo(ray);
        const nextHover = gizmoHit?.axis ?? null;
        if (nextHover !== this.hoveredGizmoAxis) {
          this.hoveredGizmoAxis = nextHover;
          canvas.style.cursor = nextHover ? 'grab' : '';
          this.refreshSelectionRing();
        }
      }
      this.updatePreview(hit, ray);
    }, { signal });

    canvas.addEventListener('pointerdown', (e) => {
      this.cursor = { x: e.clientX, y: e.clientY };
      if (e.button !== 0) return;
      if (this.activeTool === 'ORBIT') return;
      if (this.activeTool === 'LIGHT' && this.lightTool.subMode === 'environment') return;

      const ray = this.scene.clientPointToRay(e.clientX, e.clientY);
      const hit = this.pickTerrainForActiveTool(ray);
      this.lastHoverRay = ray;
      this.lastHoverHit = hit;

      if (this.activeTool === 'PATH') {
        if (hit && !this.applyingPath) this.pathPointerDown(hit, e);
        return;
      }

      if (this.activeTool === 'LIGHT') {
        if (this.lightTool.subMode === 'place') {
          if (!hit) return;
          this.addStandaloneLightAt(hit.tileFloatX, hit.tileFloatZ);
          return;
        }
        const picked =
          this.lighting.pickCustomLightByRay(ray, this.grid, this.activeLayer, this.activeLayerOffsetY) ??
          (hit ? this.lighting.pickCustomLight(hit.tileFloatX, hit.tileFloatZ, this.activeLayer) : null);
        if (picked && e.altKey) {
          this.deleteCustomLight(picked.id);
          return;
        }
        if (picked) {
          this.selectCustomLight(picked.id);
          this.draggingCustomLight = true;
          this.dragCustomLightBefore = { ...picked };
          this.dragCustomLightPlaneY =
            this.grid.sampleHeightAtTileCoord(picked.tileX, picked.tileZ) * METERS_PER_HEIGHT_UNIT +
            this.activeLayerOffsetY +
            picked.elevationFeet * METERS_PER_FOOT;
          this.capturePointer(e.pointerId);
        } else {
          this.selectCustomLight(null);
        }
        return;
      }

      if (this.activeTool === 'LIQUID') {
        this.handleLiquidPointerDown(ray, hit, e);
        if (this.liquidDrawStart || this.liquidDragAction) {
          this.capturePointer(e.pointerId);
        }
        return;
      }

      if (this.activeTool === 'ASSET') {
        this.handleAssetPointerDown(hit, ray, e);
        if (this.gizmoDrag || this.draggingPlacedProp || this.marqueeSelection) {
          this.capturePointer(e.pointerId);
        }
        return;
      }

      if (!hit) return;

      this.isLeftDragging = true;
      this.capturePointer(e.pointerId);

      if (this.activeTool === 'MEASURE') {
        const hUnits = this.grid.sampleHeightAtTileCoord(hit.tileFloatX, hit.tileFloatZ);
        this.measureStart = {
          x: (hit.tileX + 0.5) * TILE_SIZE_METERS,
          y: hUnits * METERS_PER_HEIGHT_UNIT,
          z: (hit.tileZ + 0.5) * TILE_SIZE_METERS,
          tx: hit.tileX,
          tz: hit.tileZ,
          hUnits,
        };
        this.updateRuler(hit);
        return;
      }

      if (this.activeTool === 'SCULPT') {
        if (this.sculpt.mode === 'FLATTEN' || this.sculpt.mode === 'PLATEAU') {
          this.sculpt.flattenTarget = this.grid.getHeight(hit.vertexX, hit.vertexZ);
        }
        this.strokeRecorder = new TerrainStrokeRecorder(this.grid, 'Esculpir relevo');
        if (this.sculpt.mode === 'GRADE') {
          this.gradeStart = { vx: hit.vertexX, vz: hit.vertexZ };
          this.gradeDirtyBounds = null;
        } else {
          this.stampSculpt(hit, e.shiftKey);
        }
      } else if (this.activeTool === 'PAINT') {
        this.strokeRecorder = new TerrainStrokeRecorder(this.grid, 'Pintar terreno');
        this.lastPaintTile = null;
        this.stampPaint(hit);
      } else {
        if (this.cliffSubMode === 'hole') {
          this.strokeRecorder = new TerrainStrokeRecorder(this.grid, 'Recortar terreno');
          this.lastPaintTile = null;
          this.stampHoleBrush(hit, e.shiftKey);
        } else if (this.cliffSubMode === 'shadow') {
          this.strokeRecorder = new TerrainStrokeRecorder(this.grid, 'Pintar sombra');
          this.stampShadowBrush(hit, e.shiftKey);
        } else {
          this.strokeRecorder = new TerrainStrokeRecorder(this.grid, 'Pintar penhasco');
          applyCliffBrush(this.grid, hit.tileX, hit.tileZ, this.cliff);
          this.renderer.syncDirtyChunks();
        }
      }

      this.updatePreview(hit);
      this.onStateChange?.();
    }, { signal });

    const endStroke = (e?: PointerEvent): void => {
      if (this.draggingPathPoint) {
        this.draggingPathPoint = false;
        this.onStateChange?.();
      }
      if (e) {
        this.releaseCapturedPointer(e.pointerId);
      } else {
        this.releaseCapturedPointer();
      }
      if (this.liquidDrawStart || this.liquidDragAction) {
        this.handleLiquidPointerUp();
      }
      if (this.draggingCustomLight) {
        this.draggingCustomLight = false;
        this.dragCustomLightPlaneY = null;
        const before = this.dragCustomLightBefore;
        this.dragCustomLightBefore = null;
        if (before) {
          const after = this.lighting.getCustomLightById(before.id);
          if (after && (after.tileX !== before.tileX || after.tileZ !== before.tileZ)) {
            this.recordCustomLightCommand('Mover luz pontual', before, after);
          }
        }
        this.syncDynamicLights();
        this.onStateChange?.();
      }
      if (this.gizmoDrag) {
        const drag = this.gizmoDrag;
        this.gizmoDrag = null;
        canvas.style.cursor = this.hoveredGizmoAxis ? 'grab' : '';
        const after = this.snapshotPropsByIds(drag.beforePropSnapshots.map((s) => s.id));
        const changed = drag.beforePropSnapshots.some((b, idx) => {
          const a = after[idx];
          return (
            a !== undefined &&
            (a.rotationDegrees !== b.rotationDegrees ||
              a.rotationXDegrees !== b.rotationXDegrees ||
              a.rotationZDegrees !== b.rotationZDegrees ||
              a.tileX !== b.tileX ||
              a.tileZ !== b.tileZ)
          );
        });
        if (changed) {
          this.recordPropsCommand('Girar objetos', drag.beforePropSnapshots, after);
        }
        this.refreshSelectionRing();
        this.syncDynamicLights();
        this.scene.fitSunShadows();
        this.onStateChange?.();
      }
      if (this.marqueeSelection) {
        const ms = this.marqueeSelection;
        this.marqueeSelection = null;
        this.scene.setSelectionBox(null);
        if (ms.activated) {
          const rect = normalizeScreenRect(
            ms.startCanvasX,
            ms.startCanvasY,
            ms.currentCanvasX,
            ms.currentCanvasY
          );
          const layerProps = this.assets.getPlacedForLayer(this.activeLayer);
          const matched = selectItemsInScreenRect(layerProps, rect, (p) => {
            const anchor = this.assets.getWorldGizmoAnchor(p);
            return this.scene.worldToCanvasPoint({
              x: anchor.x,
              y: anchor.y + this.activeLayerOffsetY,
              z: anchor.z,
            });
          });
          const nextIds = mergeSelectionIds(this.assetTool.selectedPlacedIds, matched, ms.additive);
          this.setSelectedPlacedProps(nextIds);
        } else if (!ms.additive) {
          this.selectPlacedProp(null);
        }
      }
      if (this.draggingPlacedProp) {
        const moved = this.dragActivated;
        const collapseId = this.dragPendingCollapseId;
        const beforeSnaps = this.dragBeforePropSnapshots;
        this.draggingPlacedProp = false;
        this.dragActivated = false;
        this.dragStartClient = null;
        this.dragAnchorId = null;
        this.dragPendingCollapseId = null;
        this.dragInitialSnapshots = [];
        this.dragBeforePropSnapshots = [];
        if (moved) {
          const afterSnaps = this.snapshotPropsByIds(beforeSnaps.map((s) => s.id));
          this.recordPropsCommand('Mover objetos', beforeSnaps, afterSnaps);
          this.syncDynamicLights();
          this.scene.fitSunShadows();
          this.onStateChange?.();
        } else if (collapseId) {
          this.selectPlacedProp(collapseId);
        }
      }
      if (!this.isLeftDragging) return;
      this.finishActiveTerrainStroke(true);
    };

    window.addEventListener('pointerup', endStroke, { signal });
    window.addEventListener('pointercancel', endStroke, { signal });

    window.addEventListener('keydown', (e) => {
      if (this.isModalOpen?.() || document.querySelector('.modal-backdrop:not(.hidden)') !== null) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
        e.preventDefault();
        if (e.shiftKey) {
          this.onSaveAsShortcut?.();
        } else {
          this.onSaveShortcut?.();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyO') {
        e.preventDefault();
        this.onLoadShortcut?.();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) void this.redo();
        else void this.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
        e.preventDefault();
        void this.redo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && this.activeTool === 'ASSET' &&
          !e.defaultPrevented && !e.isComposing && !this.hasActivePointerDrag()) {
        if (e.code === 'KeyC' && this.assetTool.selectedPlacedIds.length) {
          e.preventDefault();
          if (!e.repeat) this.copySelectedPlacedProps();
          return;
        }
        if (e.code === 'KeyV' && this.placementClipboard) {
          e.preventDefault();
          if (!e.repeat) void this.pastePlacedPropsAtCursor();
          return;
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyA' && this.activeTool === 'ASSET') {
        e.preventDefault();
        this.selectAllPlacedProps();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyD' && this.activeTool === 'ASSET') {
        if (this.assetTool.selectedPlacedIds.length > 0) {
          e.preventDefault();
          void this.duplicateSelectedPlacedProps();
        }
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      if (this.activeTool === 'PATH' && ['Escape', 'Backspace', 'Enter', 'NumpadEnter'].includes(e.code)) {
        e.preventDefault();
        if (e.code === 'Escape') this.setPathMode(this.pathMode);
        else if (e.code === 'Backspace') this.removePathPoint();
        else if (!e.repeat) void this.applyPath();
        return;
      }
      if (e.code === 'Escape' && this.pickingGroupPivot) {
        this.setGroupPivot(this.groupPivot);
        return;
      }
      if (e.code === 'Escape' && this.activeTool === 'ASSET' && this.assetTool.selectedPlacedIds.length > 0) {
        this.selectPlacedProp(null);
        return;
      }
      if (e.code === 'KeyL') {
        this.setActiveLayer(this.activeLayer === 'surface' ? 'interior' : 'surface');
        return;
      }
      if (e.code === 'KeyR') {
        if (this.activeTool === 'PAINT') {
          this.paint.overlayRotation = (this.paint.overlayRotation + 1) & 3;
          this.onStateChange?.();
        } else if (this.activeTool === 'ASSET') {
          const step = e.shiftKey ? 15 : 90;
          this.rotateAssetAxis('y', step);
        }
      } else if (e.code === 'KeyF' && this.activeTool === 'ASSET') {
        this.toggleAssetFlipX();
      } else if (e.code === 'KeyX' && this.activeTool === 'ASSET') {
        const step = e.shiftKey ? 15 : 90;
        this.rotateAssetAxis('x', step);
      } else if (e.code === 'KeyZ' && this.activeTool === 'ASSET') {
        const step = e.shiftKey ? 15 : 90;
        this.rotateAssetAxis('z', step);
      } else if (e.code === 'KeyG' && this.activeTool === 'ASSET') {
        this.setShowRotationGizmo(!this.assetTool.showRotationGizmo);
      } else if (e.code === 'BracketLeft' || e.code === 'Minus') {
        if (this.activeTool === 'LIQUID') {
          this.nudgeLiquidLevel(e.shiftKey ? -0.25 : -0.5);
        } else if (this.activeTool === 'ASSET') {
          this.scaleAssetByFactor(0.9);
        } else if (e.code === 'BracketLeft') {
          this.adjustActiveRadius(-1);
        }
      } else if (e.code === 'BracketRight' || e.code === 'Equal') {
        if (this.activeTool === 'LIQUID') {
          this.nudgeLiquidLevel(e.shiftKey ? 0.25 : 0.5);
        } else if (this.activeTool === 'ASSET') {
          this.scaleAssetByFactor(1.1);
        } else if (e.code === 'BracketRight') {
          this.adjustActiveRadius(1);
        }
      } else if ((e.code === 'Delete' || e.code === 'Backspace') && this.activeTool === 'LIQUID') {
        this.deleteSelectedLiquid();
      } else if ((e.code === 'Delete' || e.code === 'Backspace') && this.activeTool === 'LIGHT') {
        if (this.lightTool.selectedLightId) {
          this.deleteCustomLight(this.lightTool.selectedLightId);
        }
      } else if ((e.code === 'Delete' || e.code === 'Backspace') && this.activeTool === 'ASSET') {
        this.deleteSelectedPlacedProps();
      } else if (e.code === 'Digit1') {
        this.setActiveTool('SCULPT');
      } else if (e.code === 'Digit2') {
        this.setActiveTool('PAINT');
      } else if (e.code === 'Digit3') {
        this.setActiveTool('CLIFF');
      } else if (e.code === 'Digit4') {
        this.setActiveTool('LIQUID');
      } else if (e.code === 'Digit5') {
        this.setActiveTool('ASSET');
      } else if (e.code === 'Digit6') {
        this.setActiveTool('LIGHT');
      } else if (e.code === 'Digit7') {
        this.setActiveTool('MEASURE');
      } else if (e.code === 'Digit8') {
        this.setActiveTool('ORBIT');
      } else if (e.code === 'Digit9') {
        this.setActiveTool('PATH');
      }
    }, { signal });
  }

  private scaleAssetByFactor(factor: number): void {
    const selected = this.getSelectedPlacedProps();
    if (selected.length > 0) {
      const ids = selected.map((p) => p.id);
      const before = this.snapshotPropsByIds(ids);
      for (const p of selected) {
        const sx = Math.max(0.2, Math.min(5, Number((p.scaleX * factor).toFixed(2))));
        const sy = Math.max(0.2, Math.min(5, Number((p.scaleY * factor).toFixed(2))));
        const sz = Math.max(0.2, Math.min(5, Number((p.scaleZ * factor).toFixed(2))));
        this.assets.updatePlacedTransform(p.id, { scaleX: sx, scaleY: sy, scaleZ: sz });
      }
      const after = this.snapshotPropsByIds(ids);
      this.recordPropsCommand('Escalonar objetos', before, after, `prop:scale:${ids.join(',')}`);
      const primary = this.assets.getById(this.assetTool.selectedPlacedId) ?? selected[selected.length - 1]!;
      this.selectionTransform.scaleX = primary.scaleX;
      this.selectionTransform.scaleY = primary.scaleY;
      this.selectionTransform.scaleZ = primary.scaleZ;
      this.refreshSelectionRing();
      this.syncDynamicLights();
      this.scene.fitSunShadows();
      this.onStateChange?.();
      return;
    }
    const a = this.assetTool;
    a.scaleX = Math.max(0.2, Math.min(5, Number((a.scaleX * factor).toFixed(2))));
    a.scaleY = Math.max(0.2, Math.min(5, Number((a.scaleY * factor).toFixed(2))));
    a.scaleZ = Math.max(0.2, Math.min(5, Number((a.scaleZ * factor).toFixed(2))));
    this.updatePreview(this.lastHoverHit, this.lastHoverRay);
    this.onStateChange?.();
  }

  private adjustActiveRadius(delta: number): void {
    if (this.activeTool === 'SCULPT') {
      this.sculpt.radius = Math.max(0, Math.min(12, this.sculpt.radius + delta));
    } else if (this.activeTool === 'PAINT') {
      this.paint.radius = Math.max(0, Math.min(8, this.paint.radius + delta));
    } else if (this.activeTool === 'CLIFF') {
      if (this.cliffSubMode === 'hole') {
        this.holeBrush.radius = Math.max(0, Math.min(6, this.holeBrush.radius + delta));
      } else if (this.cliffSubMode === 'shadow') {
        this.shadowBrush.radius = Math.max(0, Math.min(8, this.shadowBrush.radius + delta));
      } else {
        this.cliff.radius = Math.max(0, Math.min(8, this.cliff.radius + delta));
      }
    }
    this.updatePreview(this.lastHoverHit);
    this.onStateChange?.();
  }

  private emitHover(hit: TerrainPickHit | null): void {
    if (!this.onHoverChange) return;
    if (!hit) {
      this.onHoverChange({
        hit: null,
        elevationFeet: 0,
        elevationMeters: 0,
        underlayId: 0,
        overlayId: 0,
        overlayShape: 0,
        overlayRotation: 0,
        autoMetadata: 0,
        isHole: false,
        vertexShade: 0,
      });
      return;
    }
    const hUnits = this.grid.getHeight(hit.vertexX, hit.vertexZ);
    const tile = this.grid.getTile(hit.tileX, hit.tileZ);
    this.onHoverChange({
      hit,
      elevationFeet: heightUnitsToFeet(hUnits),
      elevationMeters: heightUnitsToMeters(hUnits),
      underlayId: tile.underlayId,
      overlayId: tile.overlayId,
      overlayShape: tile.overlayShape,
      overlayRotation: tile.overlayRotation,
      autoMetadata: tile.autoMetadata,
      isHole: this.grid.isHole(hit.tileX, hit.tileZ),
      vertexShade: this.grid.getVertexShade(hit.vertexX, hit.vertexZ),
    });
  }

  private handleDrag(hit: TerrainPickHit, e: PointerEvent): void {
    // Paint is discrete. Throttling by time can lose the last tile on a quick drag.
    if (this.activeTool === 'PAINT') {
      if (this.lastPaintTile?.tx !== hit.tileX || this.lastPaintTile.tz !== hit.tileZ) this.stampPaint(hit);
      return;
    }
    const now = performance.now();
    if (now - this.lastStampTime < 22) return;
    this.lastStampTime = now;

    if (this.activeTool === 'SCULPT') {
      if (this.sculpt.mode === 'GRADE' && this.gradeStart && this.strokeRecorder) {
        const initHeights = this.strokeRecorder.initialHeights;
        if (this.gradeDirtyBounds) {
          const { minX, maxX, minZ, maxZ } = this.gradeDirtyBounds;
          for (let vz = minZ; vz <= maxZ; vz++) {
            for (let vx = minX; vx <= maxX; vx++) {
              const orig = initHeights[this.grid.vertexIndex(vx, vz)] ?? 0;
              this.grid.setHeight(vx, vz, orig);
            }
          }
        }
        const radius = Math.max(1, this.sculpt.radius);
        this.gradeDirtyBounds = {
          minX: Math.max(0, Math.min(this.gradeStart.vx, hit.vertexX) - radius),
          maxX: Math.min(this.grid.width, Math.max(this.gradeStart.vx, hit.vertexX) + radius),
          minZ: Math.max(0, Math.min(this.gradeStart.vz, hit.vertexZ) - radius),
          maxZ: Math.min(this.grid.length, Math.max(this.gradeStart.vz, hit.vertexZ) + radius),
        };
        applyGradeStroke(
          this.grid,
          this.gradeStart.vx,
          this.gradeStart.vz,
          hit.vertexX,
          hit.vertexZ,
          this.sculpt,
          initHeights
        );
        this.renderer.syncDirtyChunks();
      } else {
        this.stampSculpt(hit, e.shiftKey);
      }
    } else if (this.activeTool === 'CLIFF') {
      if (this.cliffSubMode === 'hole') {
        this.stampHoleBrush(hit, e.shiftKey);
      } else if (this.cliffSubMode === 'shadow') {
        this.stampShadowBrush(hit, e.shiftKey);
      } else {
        applyCliffBrush(this.grid, hit.tileX, hit.tileZ, this.cliff);
        this.renderer.syncDirtyChunks();
      }
    }
  }

  private stampSculpt(hit: TerrainPickHit, invertWithShift: boolean): void {
    const preStroke = this.strokeRecorder?.initialHeights ?? Int16Array.from(this.grid.heights);
    const snapshot = Int16Array.from(this.grid.heights);
    const neighborSampler = (x: number, z: number): number => {
      const cx = Math.max(0, Math.min(this.grid.width, x));
      const cz = Math.max(0, Math.min(this.grid.length, z));
      return snapshot[this.grid.vertexIndex(cx, cz)] ?? 0;
    };

    const effectiveSettings: SculptSettings =
      invertWithShift && this.sculpt.mode === 'RAISE'
        ? { ...this.sculpt, mode: 'LOWER' }
        : invertWithShift && this.sculpt.mode === 'LOWER'
          ? { ...this.sculpt, mode: 'RAISE' }
          : this.sculpt;

    const r = effectiveSettings.radius;
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const vx = hit.vertexX + dx;
        const vz = hit.vertexZ + dz;
        if (!this.grid.inVertexBounds(vx, vz)) continue;
        const idx = this.grid.vertexIndex(vx, vz);
        const orig = preStroke[idx] ?? 0;
        if (!vertexMatchesMask(this.grid, vx, vz, orig, effectiveSettings)) continue;
        const cur = snapshot[idx] ?? 0;
        const next = evaluateSculptVertex(effectiveSettings, vx, vz, dx, dz, cur, orig, neighborSampler);
        const limited = applySlopeLimit(this.grid, vx, vz, next, preStroke, effectiveSettings.maxSlope);
        this.grid.setHeight(vx, vz, limited);
      }
    }
    this.renderer.syncDirtyChunks();
  }

  private stampHoleBrush(hit: TerrainPickHit, invertWithShift = false): void {
    const r = Math.max(0, this.holeBrush.radius);
    const seen = new Set<string>();
    const fromX = this.lastPaintTile ? this.lastPaintTile.tx : hit.tileX;
    const fromZ = this.lastPaintTile ? this.lastPaintTile.tz : hit.tileZ;
    const toX = hit.tileX;
    const toZ = hit.tileZ;
    this.lastPaintTile = { tx: toX, tz: toZ };

    const punch = this.holeBrush.action === 'CUTOUT' ? !invertWithShift : invertWithShift;
    const steps = Math.max(Math.abs(toX - fromX), Math.abs(toZ - fromZ));
    for (let s = 0; s <= steps; s++) {
      const cx = steps === 0 ? toX : Math.round(fromX + ((toX - fromX) * s) / steps);
      const cz = steps === 0 ? toZ : Math.round(fromZ + ((toZ - fromZ) * s) / steps);
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const dist =
            this.holeBrush.shape === 'SQUARE' ? Math.max(Math.abs(dx), Math.abs(dz)) : Math.hypot(dx, dz);
          if (dist > r + 0.25) continue;
          const tx = cx + dx;
          const tz = cz + dz;
          if (!this.grid.inTileBounds(tx, tz)) continue;
          const key = `${tx},${tz}`;
          if (seen.has(key)) continue;
          seen.add(key);
          this.grid.setHole(tx, tz, punch);
        }
      }
    }
    this.renderer.syncDirtyChunks();
    this.syncLayerVisibility();
  }

  private stampShadowBrush(hit: TerrainPickHit, invertWithShift = false): void {
    const r = Math.max(0, this.shadowBrush.radius);
    const effectiveDarken = this.shadowBrush.action === 'DARKEN' ? !invertWithShift : invertWithShift;
    const strength = Math.max(0.05, Math.min(1, this.shadowBrush.strength));
    const targetMax = Math.max(0.15, Math.min(1, this.shadowBrush.maxDarkness));

    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const vx = hit.vertexX + dx;
        const vz = hit.vertexZ + dz;
        if (!this.grid.inVertexBounds(vx, vz)) continue;
        const dist =
          this.shadowBrush.shape === 'SQUARE' ? Math.max(Math.abs(dx), Math.abs(dz)) : Math.hypot(dx, dz);
        if (dist > r + 0.01) continue;
        const w = r === 0 ? 1 : falloffWeight('SMOOTH', dist / (r + 1));
        const cur = this.grid.getVertexShade(vx, vz);
        const next = effectiveDarken
          ? Math.min(targetMax, cur + (targetMax - cur) * Math.min(1, strength * 0.55 * w + 0.06 * w))
          : Math.max(0, cur - strength * 0.65 * w);
        this.grid.setVertexShade(vx, vz, next);
      }
    }
    this.renderer.syncDirtyChunks();
  }


  private resetPathDraft(): void {
    if (this.draggingPathPoint) this.releaseCapturedPointer();
    this.draggingPathPoint = false;
    this.pathPointIndex = -1;
    this.selectedPath = null;
    this.pathPoints = [];
  }

  /** The camera can still be panning or zooming after the last pointer event. */
  syncPathCursor(): void {
    if (this.activeTool !== 'PATH' || !this.cursor || (this.pathMode === 'select' && !this.draggingPathPoint)) return;
    const ray = this.scene.clientPointToRay(this.cursor.x, this.cursor.y);
    const last = this.lastHoverRay;
    if (last && last.originX === ray.originX && last.originY === ray.originY && last.originZ === ray.originZ &&
        last.dirX === ray.dirX && last.dirY === ray.dirY && last.dirZ === ray.dirZ) return;
    const previous = this.lastHoverHit;
    this.lastHoverRay = ray;
    this.lastHoverHit = this.pickTerrainForActiveTool(ray);
    this.movePathCursor(previous, this.lastHoverHit);
  }

  private movePathCursor(previous: TerrainPickHit | null, hit: TerrainPickHit | null): void {
    if (hit?.tileX === previous?.tileX && hit?.tileZ === previous?.tileZ) return;
    if (this.draggingPathPoint && hit && this.pathPointIndex >= 0) {
      this.pathPoints = this.pathPoints.with(this.pathPointIndex, { x: hit.tileX + 0.5, z: hit.tileZ + 0.5 });
    } else if (this.pathMode === 'select') return;
    this.previewPath(hit);
  }

  setPathMode(mode: 'draw' | 'select'): void {
    this.resetPathDraft();
    this.pathMode = mode;
    this.updatePreview(this.lastHoverHit);
    this.onStateChange?.();
  }

  selectPath(path: AuthoredPath | null): void {
    this.resetPathDraft();
    this.pathMode = 'select';
    if (path?.layer === this.activeLayer && this.paths.includes(path)) {
      this.selectedPath = path;
      this.path = { ...path.settings };
      this.pathPoints = path.points;
    }
    this.updatePreview(null);
    this.onStateChange?.();
  }

  setPathPoints(points: readonly PathPoint[]): void {
    this.pathPoints = points;
    this.pathPointIndex = -1;
    this.updatePreview(this.lastHoverHit);
    this.onStateChange?.();
  }

  removePathPoint(): void {
    if (!this.pathPoints.length || (this.selectedPath && this.pathPoints.length <= 2)) return;
    const index = this.pathPointIndex >= 0 ? this.pathPointIndex : this.pathPoints.length - 1;
    this.setPathPoints(this.pathPoints.filter((_, i) => i !== index));
  }

  setPathSettings(settings: PathSettings, notify = true): void {
    this.path = settings;
    this.updatePreview(this.lastHoverHit);
    if (notify) this.onStateChange?.();
  }

  private pathPointerDown(hit: TerrainPickHit, event: PointerEvent): void {
    const point = { x: hit.tileX + 0.5, z: hit.tileZ + 0.5 };
    if (this.pathMode === 'draw') {
      const last = this.pathPoints.at(-1);
      if (last?.x !== point.x || last.z !== point.z) this.setPathPoints([...this.pathPoints, point]);
      return;
    }
    if (this.selectedPath) {
      const index = this.pathPoints.findIndex(p => p.x === point.x && p.z === point.z);
      if (index >= 0) {
        this.pathPointIndex = index;
        this.draggingPathPoint = true;
        this.capturePointer(event.pointerId);
        this.previewPath(hit);
        this.onStateChange?.();
        return;
      }
      if (event.shiftKey) {
        const nearest = nearestSegment(this.pathPoints, point.x, point.z);
        this.setPathPoints(this.pathPoints.toSpliced(nearest.index + 1, 0, point));
        return;
      }
    }
    let best: AuthoredPath | null = null;
    let closest = Infinity;
    for (const path of this.paths) {
      if (path.layer !== this.activeLayer) continue;
      const curve = pathCurve(path.points, path.settings.rounded);
      const d = nearestSegment(curve, hit.tileFloatX, hit.tileFloatZ).distance;
      if (d <= Math.max(0.8, path.settings.width / 2) && d <= closest) {
        best = path;
        closest = d;
      }
    }
    if (best !== this.selectedPath) this.selectPath(best);
  }

  private previewPath(hit: TerrainPickHit | null): void {
    const points = [...this.pathPoints];
    if (this.pathMode === 'draw' && hit && !this.applyingPath &&
        (points.at(-1)?.x !== hit.tileX + 0.5 || points.at(-1)?.z !== hit.tileZ + 0.5)) {
      points.push({ x: hit.tileX + 0.5, z: hit.tileZ + 0.5 });
    }
    if (!points.length) {
      this.renderer.setBrushPreview([], []);
      return;
    }
    const curve = pathCurve(points, this.path.rounded);
    const markers: BrushMarker[] = points.map(({ x, z }, i) => ({
      x: x * TILE_SIZE_METERS, z: z * TILE_SIZE_METERS,
      y: this.grid.sampleHeightAtTileCoord(x, z) * METERS_PER_HEIGHT_UNIT,
      weight: 1, color: i === this.pathPointIndex ? [0.2, 1, 1] :
        i === this.pathPoints.length ? [1, 1, 1] : [1, 0.75, 0.16],
    }));
    const base = this.selectedPath ? withoutPath(this.grid, this.paths, this.selectedPath).base : this.grid;
    const edges = pathPreviewEdges(base, curve, this.path, this.activeLayer, this.assets, this.selectedPath?.props ?? []);
    this.renderer.setBrushPreview(markers, [], edges, [], true);
  }

  async applyPath(deleting = false): Promise<void> {
    const { path: settings, pathPoints: points, activeLayer: layer, grid, renderer, selectedPath: old, paths } = this;
    if (this.activeTool !== 'PATH' || points.length < 2 || this.applyingPath || (deleting && !old)) return;
    const curve = pathCurve(points, settings.rounded);
    if (!deleting && curve.length < 2) return;
    const catalog = this.assets.entries;
    const revision = this.history.currentRevision;
    const valid = () => !this.eventAbort.signal.aborted && this.grid === grid && this.pathPoints === points &&
      this.path === settings && this.assets.entries === catalog && this.history.currentRevision === revision;
    this.applyingPath = true;
    this.onStateChange?.();
    try {
      const { base, remaining, result, change, ownedTiles } = preparePathTerrain(grid, paths, old, curve, settings, deleting);
      const previousProps = this.snapshotPropsByIds(old?.props ?? []).filter(p => p.layer === layer);
      const previousWater = (old?.water ?? []).flatMap(id => {
        const s = this.liquids.getById(id);
        return s?.layer === layer ? [{ ...s }] : [];
      });
      const plan = deleting ? [] : planPathProps(base, curve, settings, layer, catalog,
        this.assets.getPlacedForLayer(layer).filter(p => !old?.props.includes(p.id)));
      const water: LiquidSurface[] = (result?.water ?? []).map(rect => ({
        ...rect, layer, id: this.liquids.allocateId(), preset: 'clear_water',
      }));
      if (!old && !plan.length && !water.length && (!change || isTerrainTransactionEmpty(change))) {
        this.onAssetMessage?.('O traçado não altera esta camada.');
        return;
      }
      // The old route remains live until the replacement models have all loaded.
      const placed = plan.length ? await this.assets.placePropGroup(plan, valid) : [];
      if (plan.length && !placed.length) return;
      const snapshots = plan.map((prop, i) => ({ ...prop, id: placed[i]!.id }));
      const next: AuthoredPath = {
        settings: { ...settings }, points, layer, heights: result?.terrain.heights ?? [], tiles: ownedTiles,
        props: snapshots.map(p => p.id), water: water.map(s => s.id),
      };
      const after = deleting ? remaining : [...remaining, next];
      const refresh = () => {
        if (change) {
          renderer.syncDirtyChunks();
          this.liquids.refreshDepths(layer);
          this.assets.reseatAllOnTerrain(layer);
        }
        this.syncDynamicLights();
        this.scene.fitSunShadows();
        this.refreshSelectionRing();
        this.refreshLiquidOverlay();
      };
      const swap = (undo: boolean) => {
        const incoming = undo ? previousWater : water;
        const outgoing = undo ? water : previousWater;
        try {
          if (change) applyTerrainTransaction(grid, change, undo ? 'undo' : 'redo');
          for (const surface of incoming) this.liquids.addSurface({ ...surface });
        } catch (error) {
          for (const surface of incoming) this.liquids.removeSurface(surface.id);
          if (change) applyTerrainTransaction(grid, change, undo ? 'redo' : 'undo');
          for (const p of undo ? previousProps : snapshots) this.assets.removeById(p.id);
          refresh();
          throw error;
        }
        for (const p of undo ? snapshots : previousProps) this.assets.removeById(p.id);
        for (const surface of outgoing) {
          this.liquids.removeSurface(surface.id);
          if (this.liquidTool.selectedLiquidId === surface.id) this.liquidTool.selectedLiquidId = null;
        }
        this.paths = undo ? paths : after;
        this.resetPathDraft();
        refresh();
        if (this.activeTool === 'PATH') this.previewPath(null);
      };
      swap(false);
      this.editorHistory.push({
        label: pathLabels[settings.preset],
        undo: async () => {
          if (previousProps.length) await this.assets.placePropGroup(previousProps);
          swap(true);
        },
        redo: async () => {
          if (snapshots.length) await this.assets.placePropGroup(snapshots);
          swap(false);
        },
      });
    } catch (error) {
      this.onAssetMessage?.(error instanceof PathPlanningError ? error.message : 'Não foi possível aplicar o traçado.', true);
    } finally {
      this.applyingPath = false;
      if (!this.eventAbort.signal.aborted) {
        this.updatePreview(this.lastHoverHit);
        this.onStateChange?.();
      }
    }
  }

  private stampPaint(hit: TerrainPickHit): void {
    const r = Math.max(0, this.paint.radius);
    const seen = new Set<string>();
    const coords: { tx: number; tz: number }[] = [];

    // Sweep a continuous Bresenham tile line from the previous drag tile (matching WorldLab TilePaintTool)
    const fromX = this.lastPaintTile ? this.lastPaintTile.tx : hit.tileX;
    const fromZ = this.lastPaintTile ? this.lastPaintTile.tz : hit.tileZ;
    const toX = hit.tileX;
    const toZ = hit.tileZ;
    this.lastPaintTile = { tx: toX, tz: toZ };

    const steps = Math.max(Math.abs(toX - fromX), Math.abs(toZ - fromZ));
    for (let s = 0; s <= steps; s++) {
      const cx = steps === 0 ? toX : Math.round(fromX + ((toX - fromX) * s) / steps);
      const cz = steps === 0 ? toZ : Math.round(fromZ + ((toZ - fromZ) * s) / steps);
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const dist = this.paint.brushShape === 'SQUARE' ? Math.max(Math.abs(dx), Math.abs(dz)) : Math.hypot(dx, dz);
          if (dist > r + 0.25) continue;
          const tx = cx + dx;
          const tz = cz + dz;
          if (!this.grid.inTileBounds(tx, tz)) continue;
          const key = `${tx},${tz}`;
          if (!seen.has(key)) {
            seen.add(key);
            coords.push({ tx, tz });
          }
        }
      }
    }

    if (coords.length === 0) return;

    if (this.paint.layer === 'UNDERLAY') {
      for (const { tx, tz } of coords) {
        this.grid.setUnderlay(tx, tz, this.paint.underlayId);
      }
    } else if (this.paint.layer === 'ERASE_OVERLAY') {
      if (this.paint.autoTile) {
        autoPaintOverlaySeeds(this.grid, coords, 0);
      } else {
        for (const { tx, tz } of coords) {
          paintManualOverlay(this.grid, tx, tz, 0, 0, 0);
        }
      }
    } else if (this.paint.autoTile) {
      autoPaintOverlaySeeds(this.grid, coords, this.paint.overlayId);
    } else {
      for (const { tx, tz } of coords) {
        paintManualOverlay(
          this.grid,
          tx,
          tz,
          this.paint.overlayId,
          this.paint.overlayShape,
          this.paint.overlayRotation
        );
      }
    }

    this.renderer.syncDirtyChunks();
  }

  private resolveAssetStack(ray: Ray3 | null, excludeId: string | null = null): StackSnapResult | null {
    if (!ray || !this.assetTool.stackOnModels) return null;
    return resolveStackPlacement(
      ray,
      this.grid,
      this.assetTool.selectedAsset,
      this.assetTool.rotationDegrees,
      this.assetTool.snapMode,
      this.assets.getStackablePropBounds(),
      excludeId,
      this.activeLayerOffsetY
    );
  }

  private startPlacedPropDrag(anchorId: string, clientX: number, clientY: number, pendingCollapseId: string | null): void {
    const selected = this.getSelectedPlacedProps();
    if (selected.length === 0) return;
    this.draggingPlacedProp = true;
    this.dragActivated = false;
    this.dragStartClient = { x: clientX, y: clientY };
    this.dragAnchorId = anchorId;
    this.dragPendingCollapseId = pendingCollapseId;
    this.dragInitialSnapshots = selected.map((p) => ({
      id: p.id,
      tileX: p.tileX,
      tileZ: p.tileZ,
      yOffsetFeet: p.yOffsetFeet,
    }));
    this.dragBeforePropSnapshots = this.snapshotPropsByIds(selected.map((p) => p.id));
  }

  private handleAssetPointerDown(hit: TerrainPickHit | null, ray: Ray3, e: PointerEvent): void {
    if (this.pickingGroupPivot) {
      if (hit) this.setGroupPivot({ tileX: hit.tileX + 0.5, tileZ: hit.tileZ + 0.5 });
      return;
    }
    // Alt+Click always deletes picked/nearest placed prop (raycast picks top stacked prop first!)
    if (e.altKey) {
      const target = this.assets.pickPlacedByRay(ray) ?? (hit ? this.assets.findNearest(hit.tileFloatX, hit.tileFloatZ, 1.5) : null);
      const before = target ? this.assets.snapshotPlaced(target.id) : null;
      const removed = target ? this.assets.removeById(target.id) : null;
      if (removed) {
        if (before) {
          this.recordPropsCommand('Excluir objeto', [before], []);
        }
        if (this.assetTool.selectedPlacedIds.includes(removed.id)) {
          const remaining = this.assetTool.selectedPlacedIds.filter((id) => id !== removed.id);
          this.setSelectedPlacedProps(remaining);
        }
        this.refreshSelectionRing();
        this.syncDynamicLights();
        this.scene.fitSunShadows();
        this.onStateChange?.();
      }
      this.isLeftDragging = false;
      return;
    }

    // Grab an axis ring on the 3D Rotation Gizmo if one or more props are selected and hovered
    const gizmoPick = this.pickSelectedPropGizmo(ray);
    const activeAnchor = gizmoPick ? this.getActiveGizmoAnchor() : null;
    if (gizmoPick && activeAnchor && this.assetTool.selectedPlacedId) {
      const selected = this.getSelectedPlacedProps();
      const beforePropSnapshots = this.snapshotPropsByIds(selected.map((p) => p.id));
      const worldCenter: Vec3 = {
        x: activeAnchor.x,
        y: activeAnchor.y + this.activeLayerOffsetY,
        z: activeAnchor.z,
      };
      const basis = getGizmoRingBasis(
        gizmoPick.axis,
        activeAnchor.rotationXDegrees,
        activeAnchor.rotationDegrees
      );
      this.gizmoDrag = {
        blocked: false,
        axis: gizmoPick.axis,
        center: worldCenter,
        basis,
        startAngleRad: gizmoPick.angleRad,
        currentAngleRad: gizmoPick.angleRad,
        beforePropSnapshots,
      };
      this.hoveredGizmoAxis = gizmoPick.axis;
      this.scene.app.canvas.style.cursor = 'grabbing';
      this.refreshSelectionRing();
      this.isLeftDragging = false;
      return;
    }

    // Select / Drag mode (or Ctrl+Click from Place mode) — supports Shift+Click toggle & marquee box multi-select!
    if (this.assetTool.subMode === 'select' || e.ctrlKey) {
      const picked =
        this.assets.pickPlacedByRay(ray) ??
        (hit ? this.assets.findNearest(hit.tileFloatX, hit.tileFloatZ, 1.45) : null);

      if (picked) {
        if (e.shiftKey) {
          this.togglePlacedPropSelection(picked.id);
          if (this.assetTool.selectedPlacedIds.includes(picked.id)) {
            this.startPlacedPropDrag(picked.id, e.clientX, e.clientY, null);
          }
        } else if (
          this.assetTool.selectedPlacedIds.length > 1 &&
          this.assetTool.selectedPlacedIds.includes(picked.id)
        ) {
          // Keep full multi-selection for immediate group drag; collapse to single on plain click without drag
          this.startPlacedPropDrag(picked.id, e.clientX, e.clientY, picked.id);
        } else {
          this.selectPlacedProp(picked.id);
          this.startPlacedPropDrag(picked.id, e.clientX, e.clientY, null);
        }
      } else if (this.assetTool.subMode === 'select') {
        const rect = this.scene.app.canvas.getBoundingClientRect();
        const cx = e.clientX - rect.left;
        const cy = e.clientY - rect.top;
        this.marqueeSelection = {
          startCanvasX: cx,
          startCanvasY: cy,
          currentCanvasX: cx,
          currentCanvasY: cy,
          additive: e.shiftKey,
          activated: false,
        };
      } else if (!e.shiftKey) {
        this.selectPlacedProp(null);
      }

      this.isLeftDragging = false;
      return;
    }

    // Click-Replace mode: clicking an existing prop swaps its model in-place!
    if (this.assetTool.subMode === 'replace') {
      const target =
        this.assets.pickPlacedByRay(ray) ??
        (hit ? this.assets.findNearest(hit.tileFloatX, hit.tileFloatZ, 1.6) : null);
      const replacement = this.assetTool.selectedAsset;
      if (target && replacement) {
        const before = this.assets.snapshotPlaced(target.id);
        void this.assets
          .replacePlacedAsset(target.id, replacement, this.assetTool.preserveScaleOnReplace)
          .then(() => {
            const after = this.assets.snapshotPlaced(target.id);
            if (before && after) {
              this.recordPropsCommand('Trocar objeto', [before], [after]);
            }
            this.selectPlacedProp(target.id);
            this.syncDynamicLights();
            this.scene.fitSunShadows();
            this.onStateChange?.();
          });
      }
      this.isLeftDragging = false;
      return;
    }

    // Place mode
    const entry = this.assetTool.selectedAsset;
    if (!entry) {
      this.isLeftDragging = false;
      return;
    }

    // Check 3D model-on-model stacking FIRST so aiming at a tower/table top stacks flush!
    const stackHit = this.resolveAssetStack(ray);
    if (stackHit) {
      void this.assets
        .placeAsset(entry, stackHit.tileX, stackHit.tileZ, {
          ...this.getCurrentAssetTransform(),
          yOffsetFeet: stackHit.yOffsetFeet + this.assetTool.yOffsetFeet,
        })
        .then((placed) => {
          const after = this.assets.snapshotPlaced(placed.id);
          if (after) {
            this.recordPropsCommand(`Posicionar ${entry.name}`, [], [after]);
          }
          if (this.assetTool.selectedPlacedIds.length > 0) {
            this.assetTool.selectedPlacedId = null;
            this.assetTool.selectedPlacedIds = [];
          }
          this.refreshSelectionRing();
          this.syncDynamicLights();
          this.scene.fitSunShadows();
          this.onStateChange?.();
        })
        .catch((err: unknown) => {
          console.error('Failed to stack 3D model on model:', entry.glbUrl, err);
        });
      this.isLeftDragging = false;
      return;
    }

    if (!hit) {
      this.isLeftDragging = false;
      return;
    }

    const snapped = this.snapAssetCoord(hit);
    void this.assets
      .placeAsset(entry, snapped.x, snapped.z, {
        ...this.getCurrentAssetTransform(),
        rotationDegrees: snapped.rotationDegrees,
        ...(snapped.wallSnap
          ? {
              wallDecorMode: this.assetTool.wallDecorMode,
              wallSide: snapped.wallSnap.wallSide,
            }
          : {}),
      })
      .then((placed) => {
        const after = this.assets.snapshotPlaced(placed.id);
        if (after) {
          this.recordPropsCommand(`Posicionar ${entry.name}`, [], [after]);
        }
        if (this.assetTool.selectedPlacedIds.length > 0) {
          this.assetTool.selectedPlacedId = null;
          this.assetTool.selectedPlacedIds = [];
        }
        this.refreshSelectionRing();
        this.syncDynamicLights();
        this.scene.fitSunShadows();
        this.onStateChange?.();
      })
      .catch((err: unknown) => {
        console.error('Failed to place local 3D model:', entry.glbUrl, err);
      });
    this.isLeftDragging = false;
  }

  private updateRuler(hit: TerrainPickHit): void {
    if (!this.measureStart) return;
    const endH = this.grid.sampleHeightAtTileCoord(hit.tileFloatX, hit.tileFloatZ);
    const end = {
      x: (hit.tileX + 0.5) * TILE_SIZE_METERS,
      y: endH * METERS_PER_HEIGHT_UNIT,
      z: (hit.tileZ + 0.5) * TILE_SIZE_METERS,
    };
    this.renderer.setRulerLine(this.measureStart, end);

    const measurement = measureRuler(
      { x: this.measureStart.tx, y: this.measureStart.tz },
      { x: hit.tileX, y: hit.tileZ },
      heightUnitsToFeet(endH - this.measureStart.hUnits),
    );

    const mid = {
      x: (this.measureStart.x + end.x) * 0.5,
      y: Math.max(this.measureStart.y, end.y) + this.activeLayerOffsetY + 0.75,
      z: (this.measureStart.z + end.z) * 0.5,
    };
    this.scene.setRulerLabel(mid, formatRulerLabel(measurement));
  }

  private updatePreview(hit: TerrainPickHit | null, ray: Ray3 | null = this.lastHoverRay): void {
    if (this.activeTool === 'PATH') {
      this.previewPath(hit);
      return;
    }
    if (this.activeTool === 'ORBIT' || this.activeTool === 'MEASURE' || this.activeTool === 'LIGHT') {
      this.renderer.setBrushPreview([], []);
      this.assets.hideGhostPreview();
      return;
    }

    if (this.activeTool === 'ASSET') {
      if (this.pickingGroupPivot) {
        this.assets.hideGhostPreview();
        this.renderer.setBrushPreview([], hit ? [{ tx: hit.tileX, tz: hit.tileZ, color: [0.3, 0.88, 1] }] : []);
        return;
      }
      if (this.assetTool.subMode === 'place' && this.assetTool.selectedAsset) {
        const stackHit = this.resolveAssetStack(ray);
        if (stackHit) {
          this.assets.updateGhostPreview(this.assetTool.selectedAsset, stackHit.tileX, stackHit.tileZ, {
            ...this.getCurrentAssetTransform(),
            yOffsetFeet: stackHit.yOffsetFeet + this.assetTool.yOffsetFeet,
          });
          this.renderer.setBrushPreview([], [], [], [
            { ...stackHit.surfaceBox, color: [0.35, 0.98, 0.45] },
          ]);
          return;
        }
      }
    }

    if (!hit) {
      this.renderer.setBrushPreview([], []);
      this.assets.hideGhostPreview();
      return;
    }

    if (this.activeTool !== 'ASSET') {
      this.assets.hideGhostPreview();
    }

    if (this.activeTool === 'SCULPT') {
      const markers: BrushMarker[] = [];
      const r = this.sculpt.radius;
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const vx = hit.vertexX + dx;
          const vz = hit.vertexZ + dz;
          if (!this.grid.inVertexBounds(vx, vz)) continue;
          const w = sculptInfluence(this.sculpt.shape, this.sculpt.falloff, dx, dz, r);
          if (w <= 0) continue;
          const h = this.grid.getHeight(vx, vz);
          const eligible = vertexMatchesMask(this.grid, vx, vz, h, this.sculpt);
          const color: [number, number, number] = !eligible
            ? [0.95, 0.2, 0.2]
            : this.sculpt.mode === 'LOWER' || this.sculpt.mode === 'VALLEY'
              ? [1.0, 0.62, 0.12]
              : [0.15, 0.92, 0.88];
          markers.push({
            x: vx * TILE_SIZE_METERS,
            y: h * METERS_PER_HEIGHT_UNIT,
            z: vz * TILE_SIZE_METERS,
            weight: w,
            color,
          });
        }
      }
      this.renderer.setBrushPreview(markers, []);
      return;
    }

    if (this.activeTool === 'CLIFF') {
      if (this.cliffSubMode === 'shadow') {
        const markers: BrushMarker[] = [];
        const r = Math.max(0, this.shadowBrush.radius);
        const color: [number, number, number] =
          this.shadowBrush.action === 'DARKEN' ? [0.62, 0.42, 0.98] : [1.0, 0.85, 0.35];
        for (let dz = -r; dz <= r; dz++) {
          for (let dx = -r; dx <= r; dx++) {
            const vx = hit.vertexX + dx;
            const vz = hit.vertexZ + dz;
            if (!this.grid.inVertexBounds(vx, vz)) continue;
            const dist =
              this.shadowBrush.shape === 'SQUARE' ? Math.max(Math.abs(dx), Math.abs(dz)) : Math.hypot(dx, dz);
            if (dist > r + 0.01) continue;
            const w = r === 0 ? 1 : falloffWeight('SMOOTH', dist / (r + 1));
            const h = this.grid.getHeight(vx, vz);
            markers.push({
              x: vx * TILE_SIZE_METERS,
              y: h * METERS_PER_HEIGHT_UNIT,
              z: vz * TILE_SIZE_METERS,
              weight: w,
              color,
            });
          }
        }
        this.renderer.setBrushPreview(markers, []);
        return;
      }

      const isHole = this.cliffSubMode === 'hole';
      const r = isHole ? this.holeBrush.radius : this.cliff.radius;
      const shape = isHole ? this.holeBrush.shape : 'CIRCLE';
      const outlines: { tx: number; tz: number; color: readonly [number, number, number] }[] = [];
      const color: [number, number, number] = isHole
        ? this.holeBrush.action === 'CUTOUT'
          ? [1.0, 0.36, 0.22]
          : [0.22, 0.92, 0.85]
        : [0.95, 0.65, 0.2];

      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const dist = shape === 'SQUARE' ? Math.max(Math.abs(dx), Math.abs(dz)) : Math.hypot(dx, dz);
          if (dist > r + 0.25) continue;
          const tx = hit.tileX + dx;
          const tz = hit.tileZ + dz;
          if (!this.grid.inTileBounds(tx, tz)) continue;
          outlines.push({ tx, tz, color });
        }
      }
      this.renderer.setBrushPreview([], outlines);
      return;
    }

    if (this.activeTool === 'PAINT') {
      const r = this.paint.radius;
      const shape = this.paint.brushShape;
      const outlines: { tx: number; tz: number; color: readonly [number, number, number] }[] = [];
      const color: [number, number, number] =
        this.paint.layer === 'ERASE_OVERLAY' ? [0.95, 0.25, 0.25] : [0.2, 0.95, 0.6];

      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const dist = shape === 'SQUARE' ? Math.max(Math.abs(dx), Math.abs(dz)) : Math.hypot(dx, dz);
          if (dist > r + 0.25) continue;
          const tx = hit.tileX + dx;
          const tz = hit.tileZ + dz;
          if (!this.grid.inTileBounds(tx, tz)) continue;
          outlines.push({ tx, tz, color });
        }
      }
      this.renderer.setBrushPreview([], outlines);
      return;
    }

    if (this.activeTool === 'ASSET') {
      const snapped = this.snapAssetCoord(hit);
      if (this.assetTool.subMode === 'place' && this.assetTool.selectedAsset) {
        this.assets.updateGhostPreview(this.assetTool.selectedAsset, snapped.x, snapped.z, {
          ...this.getCurrentAssetTransform(),
          rotationDegrees: snapped.rotationDegrees,
        });
        const wallEdges = snapped.wallSnap
          ? [
              {
                x0: snapped.wallSnap.edgeStart.x,
                z0: snapped.wallSnap.edgeStart.z,
                x1: snapped.wallSnap.edgeEnd.x,
                z1: snapped.wallSnap.edgeEnd.z,
                color: snapped.wallSnap.attachedToPropId
                  ? ([1.0, 0.72, 0.18] as const)
                  : ([0.3, 0.92, 1.0] as const),
              },
            ]
          : [];
        this.renderer.setBrushPreview(
          [],
          this.buildFootprintOutlines(
            snapped.startX,
            snapped.startZ,
            snapped.widthTiles,
            snapped.lengthTiles,
            [0.3, 0.88, 1.0]
          ),
          wallEdges
        );
      } else {
        this.assets.hideGhostPreview();
        const nearest = this.assets.findNearest(hit.tileFloatX, hit.tileFloatZ, 1.5);
        const outlineColor: readonly [number, number, number] =
          this.assetTool.subMode === 'replace'
            ? nearest
              ? [1.0, 0.68, 0.15]
              : [0.6, 0.6, 0.65]
            : nearest
              ? [0.35, 0.95, 0.5]
              : [0.45, 0.65, 0.85];
        if (nearest) {
          const rot = getRotatedFootprint(nearest.entry, nearest.rotationDegrees);
          const startX = Math.round(nearest.tileX - rot.widthTiles * 0.5);
          const startZ = Math.round(nearest.tileZ - rot.lengthTiles * 0.5);
          this.renderer.setBrushPreview(
            [],
            this.buildFootprintOutlines(startX, startZ, rot.widthTiles, rot.lengthTiles, outlineColor)
          );
        } else {
          this.renderer.setBrushPreview([], [{ tx: hit.tileX, tz: hit.tileZ, color: outlineColor }]);
        }
      }
    }
  }

  // ---- Liquid Surface Tool API & Interactive Viewport Handlers ----

  getSelectedLiquid(): LiquidSurface | null {
    if (!this.liquidTool.selectedLiquidId) return null;
    const found = this.liquids.getById(this.liquidTool.selectedLiquidId);
    if (!found || found.layer !== this.activeLayer) return null;
    return found;
  }

  getConnectedLiquidIds(seedId?: string): Set<string> {
    const id = seedId ?? this.liquidTool.selectedLiquidId;
    if (!id) return new Set<string>();
    return findConnectedLiquidIds(this.liquids.getForLayer(this.activeLayer), id, true);
  }

  selectLiquid(id: string | null): void {
    this.liquidTool.selectedLiquidId = id;
    const sel = this.getSelectedLiquid();
    if (sel) {
      this.liquidTool.preset = sel.preset;
      this.liquidTool.levelFeet = sel.levelFeet;
      this.liquidTool.opacity = sel.opacity ?? null;
    }
    this.refreshLiquidOverlay();
    this.onStateChange?.();
  }

  setLiquidSubMode(mode: LiquidSubMode): void {
    this.liquidTool.subMode = mode;
    this.liquidTool.pickingTerrainLevel = false;
    this.liquidDrawStart = null;
    this.liquidDragAction = null;
    this.liquidPreviewRect = null;
    this.activeLiquidSnapLines = [];
    this.hoveredLiquidEdge = null;
    this.refreshLiquidOverlay();
    this.onStateChange?.();
  }

  private getTargetLiquidIdsForEdit(): string[] {
    const sel = this.getSelectedLiquid();
    if (!sel) return [];
    if (!this.liquidTool.linkConnected) return [sel.id];
    return Array.from(this.getConnectedLiquidIds(sel.id));
  }

  setLiquidPreset(preset: LiquidPresetId): void {
    this.liquidTool.preset = preset;
    this.liquidTool.opacity = null;
    const targets = this.getTargetLiquidIdsForEdit();
    if (targets.length > 0) {
      const before = targets.map((id) => this.liquids.getById(id)).filter((s): s is LiquidSurface => s !== null).map((s) => ({ ...s }));
      for (const id of targets) {
        this.liquids.updateSurface(id, { preset, opacity: undefined });
      }
      const after = targets.map((id) => this.liquids.getById(id)).filter((s): s is LiquidSurface => s !== null).map((s) => ({ ...s }));
      this.recordLiquidsCommand('Alterar tipo de líquido', before, after);
    }
    this.refreshLiquidOverlay();
    this.onStateChange?.();
  }

  setLiquidLevelFeet(levelFeet: number, notify = true): void {
    const clamped = clampLiquidLevelFeet(levelFeet);
    this.liquidTool.levelFeet = clamped;
    const targets = this.getTargetLiquidIdsForEdit();
    if (targets.length > 0) {
      const before = targets.map((id) => this.liquids.getById(id)).filter((s): s is LiquidSurface => s !== null).map((s) => ({ ...s }));
      for (const id of targets) {
        this.liquids.updateSurface(id, { levelFeet: clamped });
      }
      const after = targets.map((id) => this.liquids.getById(id)).filter((s): s is LiquidSurface => s !== null).map((s) => ({ ...s }));
      this.recordLiquidsCommand('Ajustar nível do líquido', before, after, `liquid:level:${targets.join(',')}`);
    }
    this.refreshLiquidOverlay();
    if (notify) this.onStateChange?.();
  }

  nudgeLiquidLevel(deltaFeet: number): void {
    this.setLiquidLevelFeet(this.liquidTool.levelFeet + deltaFeet);
  }

  setLiquidOpacity(opacity: number | null, notify = true): void {
    const nextOpacity = opacity === null ? null : clampLiquidOpacity(opacity);
    this.liquidTool.opacity = nextOpacity;
    const targets = this.getTargetLiquidIdsForEdit();
    if (targets.length > 0) {
      const before = targets.map((id) => this.liquids.getById(id)).filter((s): s is LiquidSurface => s !== null).map((s) => ({ ...s }));
      for (const id of targets) {
        this.liquids.updateSurface(id, { opacity: nextOpacity ?? undefined });
      }
      const after = targets.map((id) => this.liquids.getById(id)).filter((s): s is LiquidSurface => s !== null).map((s) => ({ ...s }));
      this.recordLiquidsCommand('Ajustar opacidade do líquido', before, after, `liquid:opacity:${targets.join(',')}`);
    }
    if (notify) this.onStateChange?.();
  }

  updateSelectedLiquidRect(patch: Partial<LiquidRect>): void {
    const sel = this.getSelectedLiquid();
    if (!sel) return;
    const before = { ...sel };
    const clamped = clampLiquidRectToMap(
      {
        x: patch.x ?? sel.x,
        z: patch.z ?? sel.z,
        width: patch.width ?? sel.width,
        length: patch.length ?? sel.length,
      },
      this.grid.width,
      this.grid.length
    );
    const updated = this.liquids.updateSurface(sel.id, clamped);
    if (updated) {
      this.recordLiquidsCommand('Redimensionar líquido', [before], [{ ...updated }], `liquid:rect:${sel.id}`);
    }
    this.refreshLiquidOverlay();
    this.onStateChange?.();
  }

  addLiquidAtMapCenter(): LiquidSurface {
    const w = Math.max(MIN_LIQUID_SIZE_TILES, Math.min(this.grid.width, this.liquidTool.defaultWidth));
    const l = Math.max(MIN_LIQUID_SIZE_TILES, Math.min(this.grid.length, this.liquidTool.defaultLength));
    const rect = clampLiquidRectToMap(
      {
        x: quantizeStep((this.grid.width - w) * 0.5, this.liquidTool.snapStep),
        z: quantizeStep((this.grid.length - l) * 0.5, this.liquidTool.snapStep),
        width: w,
        length: l,
      },
      this.grid.width,
      this.grid.length
    );
    const created = this.liquids.addSurface({
      id: this.liquids.allocateId(),
      layer: this.activeLayer,
      preset: this.liquidTool.preset,
      ...rect,
      levelFeet: this.liquidTool.levelFeet,
      ...(this.liquidTool.opacity !== null ? { opacity: this.liquidTool.opacity } : {}),
    });
    this.recordLiquidsCommand('Adicionar superfície de líquido', [], [{ ...created }]);
    this.liquidTool.selectedLiquidId = created.id;
    this.liquidTool.subMode = 'edit';
    this.refreshLiquidOverlay();
    this.onStateChange?.();
    return created;
  }

  continueSelectedLiquid(
    side: LiquidEdgeSide,
    extensionTiles = this.liquidTool.continueSpan,
    recordHistory = true
  ): LiquidSurface | null {
    const sel = this.getSelectedLiquid();
    if (!sel) return null;
    const next = createContinuedLiquid(
      sel,
      side,
      extensionTiles,
      this.grid.width,
      this.grid.length,
      this.liquids.allocateId()
    );
    if (!next) return null;
    const added = this.liquids.addSurface(next);
    if (recordHistory) {
      this.recordLiquidsCommand('Estender superfície de líquido', [], [{ ...added }]);
    }
    this.liquidTool.selectedLiquidId = added.id;
    this.liquidTool.levelFeet = added.levelFeet;
    this.liquidTool.preset = added.preset;
    this.refreshLiquidOverlay();
    this.onStateChange?.();
    return added;
  }

  matchNeighborLiquidLevel(): void {
    const sel = this.getSelectedLiquid();
    if (!sel) return;
    const neighbor = findAdjacentNeighbor(this.liquids.getForLayer(this.activeLayer), sel);
    if (!neighbor) return;
    this.setLiquidLevelFeet(neighbor.levelFeet);
  }

  duplicateSelectedLiquid(): LiquidSurface | null {
    const sel = this.getSelectedLiquid();
    if (!sel) return null;
    const offsetRect = clampLiquidRectToMap(
      { x: sel.x + 1, z: sel.z + 1, width: sel.width, length: sel.length },
      this.grid.width,
      this.grid.length
    );
    const created = this.liquids.addSurface({
      ...sel,
      ...offsetRect,
      id: this.liquids.allocateId(),
    });
    this.recordLiquidsCommand('Duplicar superfície de líquido', [], [{ ...created }]);
    this.liquidTool.selectedLiquidId = created.id;
    this.refreshLiquidOverlay();
    this.onStateChange?.();
    return created;
  }

  deleteSelectedLiquid(): void {
    if (!this.liquidTool.selectedLiquidId) return;
    this.deleteLiquidById(this.liquidTool.selectedLiquidId);
  }

  deleteLiquidById(id: string): void {
    const existing = this.liquids.getById(id);
    if (!existing) return;
    const before = { ...existing };
    if (!this.liquids.removeSurface(id)) return;
    if (this.liquidTool.selectedLiquidId === id) {
      this.liquidTool.selectedLiquidId = null;
    }
    this.recordLiquidsCommand('Excluir superfície de líquido', [before], []);
    this.refreshLiquidOverlay();
    this.onStateChange?.();
  }

  refreshLiquidOverlay(): void {
    if (this.activeTool !== 'LIQUID') {
      this.liquids.setOverlayState(null);
      return;
    }
    const sel = this.getSelectedLiquid();
    const layerSurfaces = this.liquids.getForLayer(this.activeLayer);
    const connectedIds = sel ? findConnectedLiquidIds(layerSurfaces, sel.id, true) : new Set<string>();
    const connectedNeighbors = sel
      ? layerSurfaces.filter((s) => s.id !== sel.id && connectedIds.has(s.id))
      : [];

    this.liquids.setOverlayState({
      selected: sel,
      connectedNeighbors,
      hoveredEdge: this.hoveredLiquidEdge,
      previewRect: this.liquidPreviewRect,
      snapLines: this.activeLiquidSnapLines,
      // overlayRoot is already positioned at activeLayerOffsetY
      layerOffsetY: 0,
    });
  }

  private sampleLiquidPlaneCoord(
    ray: Ray3,
    hit: TerrainPickHit | null,
    levelFeet: number
  ): { tileX: number; tileZ: number } | null {
    const planeHit = intersectHorizontalPlane(
      ray,
      feetToWorldMeters(levelFeet) + this.activeLayerOffsetY
    );
    if (
      planeHit &&
      planeHit.tileX >= -2 &&
      planeHit.tileX <= this.grid.width + 2 &&
      planeHit.tileZ >= -2 &&
      planeHit.tileZ <= this.grid.length + 2
    ) {
      return {
        tileX: Math.max(0, Math.min(this.grid.width, planeHit.tileX)),
        tileZ: Math.max(0, Math.min(this.grid.length, planeHit.tileZ)),
      };
    }
    if (hit) {
      return { tileX: hit.tileFloatX, tileZ: hit.tileFloatZ };
    }
    return null;
  }

  private handleLiquidPointerDown(ray: Ray3, hit: TerrainPickHit | null, e: PointerEvent): void {
    if (this.liquidTool.pickingTerrainLevel) {
      if (hit) {
        const hUnits = this.grid.sampleHeightAtTileCoord(hit.tileFloatX, hit.tileFloatZ);
        const rawFeet = heightUnitsToFeet(hUnits);
        const snappedFeet = Math.round(rawFeet * 4) / 4;
        this.liquidTool.pickingTerrainLevel = false;
        this.setLiquidLevelFeet(snappedFeet);
      }
      return;
    }

    const layerSurfaces = this.liquids.getForLayer(this.activeLayer);

    if (this.liquidTool.subMode === 'edit') {
      const picked = pickLiquidSurface(ray, layerSurfaces, this.activeLayerOffsetY);
      if (e.altKey && picked) {
        this.deleteLiquidById(picked.surface.id);
        return;
      }

      const sel = this.getSelectedLiquid();
      if (sel) {
        const edge = pickLiquidEdgeHandle(ray, sel, this.activeLayerOffsetY);
        if (edge) {
          if (e.shiftKey) {
            // Shift+drag an edge handle to pull out a new flush-connected segment!
            const continued = this.continueSelectedLiquid(edge, MIN_LIQUID_SIZE_TILES, false);
            if (continued) {
              this.liquidDragAction = {
                kind: 'resize',
                id: continued.id,
                side: edge,
                origRect: { x: continued.x, z: continued.z, width: continued.width, length: continued.length },
                beforeSurface: null,
              };
            }
            return;
          }
          this.liquidDragAction = {
            kind: 'resize',
            id: sel.id,
            side: edge,
            origRect: { x: sel.x, z: sel.z, width: sel.width, length: sel.length },
            beforeSurface: { ...sel },
          };
          return;
        }
      }

      if (picked) {
        this.selectLiquid(picked.surface.id);
        this.liquidDragAction = {
          kind: 'move',
          id: picked.surface.id,
          startTileX: picked.tileX,
          startTileZ: picked.tileZ,
          origX: picked.surface.x,
          origZ: picked.surface.z,
          beforeSurface: { ...picked.surface },
        };
      } else {
        this.selectLiquid(null);
      }
      return;
    }

    // Draw sub-mode
    const pt = this.sampleLiquidPlaneCoord(ray, hit, this.liquidTool.levelFeet);
    if (!pt) return;

    let startX = quantizeStep(pt.tileX, this.liquidTool.snapStep);
    let startZ = quantizeStep(pt.tileZ, this.liquidTool.snapStep);
    let drawLevel = this.liquidTool.levelFeet;
    let drawPreset = this.liquidTool.preset;
    let snapLines: LiquidSnapLine[] = [];

    if (this.liquidTool.edgeSnap && layerSurfaces.length > 0) {
      const snapped = snapPointToLiquidEdges(pt.tileX, pt.tileZ, layerSurfaces);
      if (snapped.snappedTo) {
        startX = snapped.x;
        startZ = snapped.z;
        drawLevel = snapped.snappedTo.levelFeet;
        drawPreset = snapped.snappedTo.preset;
        snapLines = snapped.snapLines;
        this.liquidTool.levelFeet = drawLevel;
        this.liquidTool.preset = drawPreset;
      }
    }

    this.liquidDrawStart = {
      x: roundCoord(Math.max(0, Math.min(this.grid.width, startX))),
      z: roundCoord(Math.max(0, Math.min(this.grid.length, startZ))),
      levelFeet: drawLevel,
      preset: drawPreset,
      snapLines,
    };
    this.activeLiquidSnapLines = snapLines;
    this.liquidPreviewRect = {
      x: this.liquidDrawStart.x,
      z: this.liquidDrawStart.z,
      width: MIN_LIQUID_SIZE_TILES,
      length: MIN_LIQUID_SIZE_TILES,
      levelFeet: drawLevel,
      colorHex: getLiquidPreset(drawPreset).hex,
    };
    this.refreshLiquidOverlay();
  }

  private handleLiquidPointerMove(ray: Ray3, hit: TerrainPickHit | null): void {
    const layerSurfaces = this.liquids.getForLayer(this.activeLayer);

    // Active drag: drawing a new liquid rectangle
    if (this.liquidDrawStart) {
      const pt = this.sampleLiquidPlaneCoord(ray, hit, this.liquidDrawStart.levelFeet);
      if (!pt) return;

      let endX = quantizeStep(pt.tileX, this.liquidTool.snapStep);
      let endZ = quantizeStep(pt.tileZ, this.liquidTool.snapStep);
      let snapLines = [...this.liquidDrawStart.snapLines];

      if (this.liquidTool.edgeSnap && layerSurfaces.length > 0) {
        const snapped = snapPointToLiquidEdges(pt.tileX, pt.tileZ, layerSurfaces);
        if (snapped.snappedTo) {
          endX = snapped.x;
          endZ = snapped.z;
          snapLines = [...snapLines, ...snapped.snapLines];
        }
      }

      const minX = Math.min(this.liquidDrawStart.x, endX);
      const minZ = Math.min(this.liquidDrawStart.z, endZ);
      const maxX = Math.max(this.liquidDrawStart.x, endX);
      const maxZ = Math.max(this.liquidDrawStart.z, endZ);
      const width = Math.max(MIN_LIQUID_SIZE_TILES, maxX - minX);
      const length = Math.max(MIN_LIQUID_SIZE_TILES, maxZ - minZ);
      const clamped = clampLiquidRectToMap(
        { x: minX, z: minZ, width, length },
        this.grid.width,
        this.grid.length
      );

      this.activeLiquidSnapLines = snapLines;
      this.liquidPreviewRect = {
        ...clamped,
        levelFeet: this.liquidDrawStart.levelFeet,
        colorHex: getLiquidPreset(this.liquidDrawStart.preset).hex,
      };
      this.refreshLiquidOverlay();
      return;
    }

    // Active drag: resizing or moving an existing liquid surface
    if (this.liquidDragAction) {
      const target = this.liquids.getById(this.liquidDragAction.id);
      if (!target) return;
      const others = layerSurfaces.filter((s) => s.id !== target.id);
      const pt = this.sampleLiquidPlaneCoord(ray, hit, target.levelFeet);
      if (!pt) return;

      if (this.liquidDragAction.kind === 'move') {
        const dx = pt.tileX - this.liquidDragAction.startTileX;
        const dz = pt.tileZ - this.liquidDragAction.startTileZ;
        let nextRect: LiquidRect = {
          x: quantizeStep(this.liquidDragAction.origX + dx, this.liquidTool.snapStep),
          z: quantizeStep(this.liquidDragAction.origZ + dz, this.liquidTool.snapStep),
          width: target.width,
          length: target.length,
        };
        let snapLines: LiquidSnapLine[] = [];
        if (this.liquidTool.edgeSnap && others.length > 0) {
          const snapped = snapLiquidRectMove(nextRect, others);
          nextRect = snapped.rect;
          snapLines = snapped.snapLines;
        }
        const clamped = clampLiquidRectToMap(nextRect, this.grid.width, this.grid.length);
        this.liquids.updateSurface(target.id, clamped);
        this.activeLiquidSnapLines = snapLines;
        this.refreshLiquidOverlay();
        return;
      }

      {
        const side = this.liquidDragAction.side;
        const orig = this.liquidDragAction.origRect;
        let coordX = quantizeStep(pt.tileX, this.liquidTool.snapStep);
        let coordZ = quantizeStep(pt.tileZ, this.liquidTool.snapStep);
        let snapLines: LiquidSnapLine[] = [];

        if (this.liquidTool.edgeSnap && others.length > 0) {
          const snapped = snapPointToLiquidEdges(pt.tileX, pt.tileZ, others);
          if (snapped.snappedTo) {
            if (side === 'E' || side === 'W') {
              coordX = snapped.x;
            } else {
              coordZ = snapped.z;
            }
            snapLines = snapped.snapLines;
          }
        }

        let x = orig.x;
        let z = orig.z;
        let width = orig.width;
        let length = orig.length;

        if (side === 'E') {
          width = Math.max(MIN_LIQUID_SIZE_TILES, Math.min(this.grid.width - orig.x, coordX - orig.x));
        } else if (side === 'W') {
          const maxX = orig.x + orig.width;
          const clampedX = Math.max(0, Math.min(maxX - MIN_LIQUID_SIZE_TILES, coordX));
          x = clampedX;
          width = maxX - clampedX;
        } else if (side === 'S') {
          length = Math.max(MIN_LIQUID_SIZE_TILES, Math.min(this.grid.length - orig.z, coordZ - orig.z));
        } else {
          // 'N'
          const maxZ = orig.z + orig.length;
          const clampedZ = Math.max(0, Math.min(maxZ - MIN_LIQUID_SIZE_TILES, coordZ));
          z = clampedZ;
          length = maxZ - clampedZ;
        }

        this.liquids.updateSurface(target.id, {
          x: roundCoord(x),
          z: roundCoord(z),
          width: roundCoord(width),
          length: roundCoord(length),
        });
        this.activeLiquidSnapLines = snapLines;
        this.refreshLiquidOverlay();
        return;
      }
    }

    // Hover feedback (no active drag)
    if (this.liquidTool.subMode === 'edit') {
      const sel = this.getSelectedLiquid();
      const nextHovered = sel ? pickLiquidEdgeHandle(ray, sel, this.activeLayerOffsetY) : null;
      this.liquidPreviewRect = null;
      this.activeLiquidSnapLines = [];
      if (nextHovered !== this.hoveredLiquidEdge) {
        this.hoveredLiquidEdge = nextHovered;
        this.refreshLiquidOverlay();
      }
      return;
    }

    // Hover preview in Draw mode
    this.hoveredLiquidEdge = null;
    if (this.liquidTool.pickingTerrainLevel) {
      this.liquidPreviewRect = null;
      this.activeLiquidSnapLines = [];
      this.refreshLiquidOverlay();
      return;
    }

    const pt = this.sampleLiquidPlaneCoord(ray, hit, this.liquidTool.levelFeet);
    if (!pt) {
      this.liquidPreviewRect = null;
      this.activeLiquidSnapLines = [];
      this.refreshLiquidOverlay();
      return;
    }

    const w = Math.max(MIN_LIQUID_SIZE_TILES, this.liquidTool.defaultWidth);
    const l = Math.max(MIN_LIQUID_SIZE_TILES, this.liquidTool.defaultLength);
    let previewRect: LiquidRect = {
      x: quantizeStep(pt.tileX - w * 0.5, this.liquidTool.snapStep),
      z: quantizeStep(pt.tileZ - l * 0.5, this.liquidTool.snapStep),
      width: w,
      length: l,
    };
    let previewLevel = this.liquidTool.levelFeet;
    let previewPreset = this.liquidTool.preset;
    let snapLines: LiquidSnapLine[] = [];

    if (this.liquidTool.edgeSnap && layerSurfaces.length > 0) {
      const snapped = snapLiquidRectMove(previewRect, layerSurfaces);
      if (snapped.snappedTo) {
        previewRect = snapped.rect;
        previewLevel = snapped.snappedTo.levelFeet;
        previewPreset = snapped.snappedTo.preset;
        snapLines = snapped.snapLines;
      }
    }

    this.activeLiquidSnapLines = snapLines;
    this.liquidPreviewRect = {
      ...clampLiquidRectToMap(previewRect, this.grid.width, this.grid.length),
      levelFeet: previewLevel,
      colorHex: getLiquidPreset(previewPreset).hex,
    };
    this.refreshLiquidOverlay();
  }

  private handleLiquidPointerUp(): void {
    if (this.liquidDrawStart) {
      const start = this.liquidDrawStart;
      const preview = this.liquidPreviewRect;
      this.liquidDrawStart = null;
      this.liquidPreviewRect = null;
      this.activeLiquidSnapLines = [];

      const layerSurfaces = this.liquids.getForLayer(this.activeLayer);
      let finalRect: LiquidRect;
      if (preview && (preview.width > MIN_LIQUID_SIZE_TILES + 0.05 || preview.length > MIN_LIQUID_SIZE_TILES + 0.05)) {
        finalRect = {
          x: preview.x,
          z: preview.z,
          width: preview.width,
          length: preview.length,
        };
      } else {
        // Click without drag: drop default-size liquid patch (snapped flush if near neighbor)
        const w = Math.max(MIN_LIQUID_SIZE_TILES, this.liquidTool.defaultWidth);
        const l = Math.max(MIN_LIQUID_SIZE_TILES, this.liquidTool.defaultLength);
        let dropRect: LiquidRect = {
          x: start.x - w * 0.5,
          z: start.z - l * 0.5,
          width: w,
          length: l,
        };
        if (this.liquidTool.edgeSnap && layerSurfaces.length > 0) {
          dropRect = snapLiquidRectMove(dropRect, layerSurfaces).rect;
        }
        finalRect = clampLiquidRectToMap(dropRect, this.grid.width, this.grid.length);
      }

      const created = this.liquids.addSurface({
        id: this.liquids.allocateId(),
        layer: this.activeLayer,
        preset: start.preset,
        ...finalRect,
        levelFeet: start.levelFeet,
        ...(this.liquidTool.opacity !== null ? { opacity: this.liquidTool.opacity } : {}),
      });
      this.recordLiquidsCommand('Desenhar superfície de líquido', [], [{ ...created }]);
      this.liquidTool.selectedLiquidId = created.id;
      this.refreshLiquidOverlay();
      this.onStateChange?.();
      return;
    }

    if (this.liquidDragAction) {
      const action = this.liquidDragAction;
      this.liquidDragAction = null;
      this.activeLiquidSnapLines = [];
      const current = this.liquids.getById(action.id);
      if (current) {
        const before = action.beforeSurface;
        if (!before) {
          this.recordLiquidsCommand('Estender superfície de líquido', [], [{ ...current }]);
        } else if (
          before.x !== current.x ||
          before.z !== current.z ||
          before.width !== current.width ||
          before.length !== current.length
        ) {
          this.recordLiquidsCommand(
            action.kind === 'move' ? 'Mover superfície de líquido' : 'Redimensionar superfície de líquido',
            [before],
            [{ ...current }]
          );
        }
      }
      this.refreshLiquidOverlay();
      this.onStateChange?.();
    }
  }

  destroy(): void {
    this.releaseCapturedPointer();
    this.eventAbort.abort();
    this.assets.hideGhostPreview();
  }
}
