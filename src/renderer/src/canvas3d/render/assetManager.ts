/**
 * Local GLB asset loader, live 3D ghost preview, WorldLab ImportedModelScalePolicy
 * D&D 5ft/1.5m resizing, Wall Decoration mounting, embedded glTF + procedural ambient
 * animations, automatic winding/material repair, and in-place / batch replacing.
 *
 * Reads strictly from D:\Games\projects\vtt-3d-proto\assets via the Vite local bridge
 * (/local-assets/catalog.json & /local-assets/models/...).
 */

import './loaders/registerModelLoaders';
import type {
  Container3D} from '@pixi/3d';
import {
  CylinderGeometry,
  FlatMaterial,
  getAttributeData,
  Matrix4,
  Mesh3D,
  Model3D,
  type BaseMaterial3D,
  type Material3D,
  type Scene3DSource,
} from '@pixi/3d';
import { Assets, type Texture, type Ticker } from 'pixi.js';
import { propLightId, type PropLightOverrides } from '../../../../shared/protocol';
import type { MapLayerId, SerializedProp } from '../map/mapDocument';
import { flatTopRectangles, parseTeleportModelProxy, type TeleportModelProxy } from '../../../../shared/teleport-model-geometry';
import { MAX_MESH_COORDINATES } from '../../../../shared/teleport-surface-mesh';
import { classifyPropLightSource } from './lightingSystem';
import { cloneNormalizedGlbMaterial } from './materialAlpha';
import { applyVisionMaskToMaterial, visionLighting3dBit } from './visionShader3d';
import {
  METERS_PER_FOOT,
  METERS_PER_HEIGHT_UNIT,
  MIN_PROP_OFFSET_FEET,
  MAX_PROP_OFFSET_FEET,
  TILE_SIZE_METERS,
} from '../terrain/constants';
import type { TerrainGrid } from '../terrain/terrainGrid';
import { normalizeSceneSourceWinding } from './meshWinding';
import {
  computeModelBaseScales,
  getRotatedFootprint,
  type AssetCategory,
  type AssetScalePolicy,
  type WorldLabAssetEntry,
} from './modelScalePolicy';
import {
  classifyAmbientAnimation,
  evaluateFlameEmissiveStrength,
  stablePhase,
  type AmbientAnimKind,
} from './objectAnimator';
import {
  buildBlockingObstacleCollider,
  buildWalkableSurfaceCollider,
  type MeshCollisionData,
  type WalkableSurfaceCollider,
} from './groundSurface3d';
import {
  computePlacedWorldBounds,
  type StackablePropBounds,
} from './surfaceStacking';
import {
  buildPropRotationQuaternion,
  computePropAnchorOffset,
  normalizeAngleDegrees,
} from './propTransform';
import {
  isWallDecorEntry,
  preservesAuthoredMountHeight,
  type WallDecorMode,
  type WallSupportCandidate,
} from './wallDecoration';
import {
  createCaveVoidMesh,
  isCaveMouthEntry,
  isRoofCutawayEntry,
  type RoofCutawayMode,
} from './caveSystem';
import { intersectAabb, intersectAabbRange, type Ray3 } from '../terrain/raycast';

export type { AssetCategory, AssetScalePolicy, RoofCutawayMode, WorldLabAssetEntry };

export interface AssetTransformOptions {
  id?: string;
  layer?: MapLayerId;
  docPropIndex?: number;
  rotationDegrees: number;
  rotationXDegrees?: number;
  rotationZDegrees?: number;
  flipX?: boolean;
  scalePolicy: AssetScalePolicy;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  yOffsetFeet: number;
  wallDecorMode?: WallDecorMode;
  wallSide?: 'N' | 'S' | 'E' | 'W' | 'DIAG';
  caveVoid?: boolean;
  roofLayer?: boolean;
  decoration?: boolean;
  lightColor?: string;
}

export interface PlacedPropSnapshot {
  readonly id: string;
  readonly layer: MapLayerId;
  readonly entry: WorldLabAssetEntry;
  readonly tileX: number;
  readonly tileZ: number;
  readonly rotationDegrees: number;
  readonly rotationXDegrees: number;
  readonly rotationZDegrees: number;
  readonly flipX: boolean;
  readonly scalePolicy: AssetScalePolicy;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly scaleZ: number;
  readonly yOffsetFeet: number;
  readonly wallDecorMode?: WallDecorMode;
  readonly wallSide?: 'N' | 'S' | 'E' | 'W' | 'DIAG';
  readonly caveVoidEnabled: boolean;
  readonly roofLayer: boolean;
  readonly decoration: boolean;
  readonly lightColor?: string;
}

interface SavedMaterialAlpha {
  alphaMode: BaseMaterial3D['alphaMode'];
  alpha: number;
}

export interface PlacedAsset {
  readonly id: string;
  readonly layer: MapLayerId;
  docPropIndex?: number;
  propLightId?: string;
  propLightState?: 'on' | 'off' | 'removed';
  lightColor?: string;
  entry: WorldLabAssetEntry;
  model: Model3D;
  flatMaterials: BaseMaterial3D[];
  savedMaterialAlphas: SavedMaterialAlpha[];
  flameMaterials: Material3D[];
  shadowDisc: Mesh3D | null;
  caveVoidMesh: Mesh3D | null;
  caveVoidEnabled: boolean;
  roofLayer: boolean;
  decoration: boolean;
  tileX: number;
  tileZ: number;
  rotationDegrees: number;
  rotationXDegrees: number;
  rotationZDegrees: number;
  flipX: boolean;
  scalePolicy: AssetScalePolicy;
  baseScaleX: number;
  baseScaleY: number;
  baseScaleZ: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  yOffsetFeet: number;
  localMinY: number;
  localCenterX: number;
  localCenterZ: number;
  localSizeX: number;
  localSizeY: number;
  localSizeZ: number;
  wallDecorMode?: WallDecorMode;
  wallSide?: 'N' | 'S' | 'E' | 'W' | 'DIAG';
  animKind: AmbientAnimKind;
  animPhase: number;
  /** Cached world-space AABB for O(1) raycast and stacking queries; null when invalidated. */
  worldBounds?: StackablePropBounds | null;
  /** Internal query deduplication stamp for coarse spatial hash traversal. */
  _pickStamp?: number;
}

const PROP_HASH_CELL_TILES = 4;
const PROP_HASH_CELL_METERS = PROP_HASH_CELL_TILES * TILE_SIZE_METERS;
const PROP_HASH_STRIDE = 8192;
const PROP_HASH_BIAS = 4096;

interface PropSpatialGrid {
  cells: Map<number, PlacedAsset[]>;
  minCellX: number;
  maxCellX: number;
  minCellZ: number;
  maxCellZ: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  count: number;
}

function createEmptyPropSpatialGrid(): PropSpatialGrid {
  return {
    cells: new Map(),
    minCellX: 0,
    maxCellX: -1,
    minCellZ: 0,
    maxCellZ: -1,
    minX: Infinity,
    maxX: -Infinity,
    minY: Infinity,
    maxY: -Infinity,
    minZ: Infinity,
    maxZ: -Infinity,
    count: 0,
  };
}

function propCellKey(cx: number, cz: number): number {
  return (cz + PROP_HASH_BIAS) * PROP_HASH_STRIDE + (cx + PROP_HASH_BIAS);
}

interface ModelMetrics {
  baseScaleX: number;
  baseScaleY: number;
  baseScaleZ: number;
  localMinY: number;
  localCenterX: number;
  localCenterZ: number;
  localSizeX: number;
  localSizeY: number;
  localSizeZ: number;
}

export class AssetManager {
  private readonly propsRoot: Container3D;
  private readonly interiorPropsRoot: Container3D;
  private grid: TerrainGrid;
  private interiorGrid: TerrainGrid;
  private activeLayer: MapLayerId = 'surface';
  private interiorOffsetY = -3.6;
  private surfaceGhosted = false;
  private _autoCaveVoidEnabled = true;
  private _roofCutawayManual = false;
  private _roofCutawayAutoActive = false;
  private _roofCutawayMode: RoofCutawayMode = 'hidden';
  private _autoCutawayEnabled = false;
  private _autoCutawayZoomThreshold = 18;
  private static readonly MAX_SOURCE_CACHE_ENTRIES = 128;
  private static readonly MAX_LOCAL_TRIANGLES_CACHE_ENTRIES = 128;

  private readonly sourceCache = new Map<string, Promise<Scene3DSource>>();
  private readonly placed: PlacedAsset[] = [];
  private readonly localTrianglesCache = new Map<string, Float32Array>();
  private readonly incompleteTriangleAssets = new Set<string>();
  private readonly walkableSurfaceCache = new Map<MapLayerId, readonly WalkableSurfaceCollider[]>();
  private readonly blockingObstacleCache = new Map<MapLayerId, readonly WalkableSurfaceCollider[]>();
  private readonly propSpatialGrids: Record<MapLayerId, PropSpatialGrid> = {
    surface: createEmptyPropSpatialGrid(),
    interior: createEmptyPropSpatialGrid(),
  };
  private readonly propSpatialDirty: Record<MapLayerId, boolean> = {
    surface: true,
    interior: true,
  };
  private propPickStamp = 0;

  private catalog: WorldLabAssetEntry[] = [];
  private catalogRoot = '';
  private nextId = 1;

  // Animation playback state (both embedded glTF clips and WorldLab procedural ambient motion)
  private animationsEnabled = true;
  private elapsedSeconds = 0;

  // Live 3D ghost preview state
  private ghostModel: Model3D | null = null;
  private ghostParent: Container3D | null = null;
  private ghostKey: string | null = null;
  private ghostMaterials: BaseMaterial3D[] = [];
  private ghostMetrics: ModelMetrics | null = null;
  private ghostFlipX = false;
  private ghostLoadToken = 0;

  // Shared grounding shadow disc & optional unlit dark cave void material
  private readonly shadowDiscGeo: CylinderGeometry;
  private readonly shadowDiscMat: FlatMaterial;
  private readonly caveVoidMat: FlatMaterial;
  private visionMaskByLayer: Partial<
    Record<
      MapLayerId,
      {
        texture: Texture;
        worldWidthMeters: number;
        worldLengthMeters: number;
        enabled: boolean;
        isGmOverview: boolean;
      }
    >
  > = {};

  constructor(
    surfaceGrid: TerrainGrid,
    surfacePropsRoot: Container3D,
    interiorGrid?: TerrainGrid,
    interiorPropsRoot?: Container3D
  ) {
    this.grid = surfaceGrid;
    this.propsRoot = surfacePropsRoot;
    this.interiorGrid = interiorGrid ?? surfaceGrid;
    this.interiorPropsRoot = interiorPropsRoot ?? surfacePropsRoot;
    this.shadowDiscGeo = new CylinderGeometry({
      radiusTop: 1,
      radiusBottom: 1,
      height: 0.02,
      radialSegments: 16,
    });
    this.shadowDiscMat = new FlatMaterial({
      baseColor: 0x0b1016,
      alphaMode: 'blend',
      alpha: 0.28,
    });
    this.caveVoidMat = new FlatMaterial({
      baseColor: 0xffffff,
      vertexColors: true,
      doubleSided: true,
    });
  }

  private gridForLayer(layer: MapLayerId): TerrainGrid {
    return layer === 'interior' ? this.interiorGrid : this.grid;
  }

  private rootForLayer(layer: MapLayerId): Container3D {
    return layer === 'interior' ? this.interiorPropsRoot : this.propsRoot;
  }

  private offsetYForLayer(layer: MapLayerId): number {
    return layer === 'interior' ? this.interiorOffsetY : 0;
  }

  get currentLayer(): MapLayerId {
    return this.activeLayer;
  }

  setActiveLayer(layer: MapLayerId): void {
    this.activeLayer = layer;
    if (this.ghostModel) {
      const targetRoot = this.rootForLayer(layer);
      if (this.ghostParent !== targetRoot) {
        this.ghostParent?.removeChild(this.ghostModel);
        targetRoot.addChild(this.ghostModel);
        this.ghostParent = targetRoot;
      }
    }
  }

  setInteriorOffsetY(offsetMeters: number): void {
    this.interiorOffsetY = offsetMeters;
    this.invalidateWalkableSurfaceCache('interior');
    this.invalidatePropBounds('interior');
  }

  private invalidateWalkableSurfaceCache(layer?: MapLayerId): void {
    if (layer) {
      this.walkableSurfaceCache.delete(layer);
      this.blockingObstacleCache.delete(layer);
    } else {
      this.walkableSurfaceCache.clear();
      this.blockingObstacleCache.clear();
    }
  }

  private invalidatePropBounds(layer?: MapLayerId): void {
    for (const p of this.placed) {
      if (!layer || p.layer === layer) {
        p.worldBounds = null;
      }
    }
    if (layer) {
      this.propSpatialDirty[layer] = true;
    } else {
      this.propSpatialDirty.surface = true;
      this.propSpatialDirty.interior = true;
    }
  }

  private invalidatePropSpatialHash(layer?: MapLayerId): void {
    if (layer) {
      this.propSpatialDirty[layer] = true;
    } else {
      this.propSpatialDirty.surface = true;
      this.propSpatialDirty.interior = true;
    }
  }

  private getOrComputePropBounds(p: PlacedAsset): StackablePropBounds {
    if (p.worldBounds) return p.worldBounds;
    const grid = this.gridForLayer(p.layer);
    const offsetY = this.offsetYForLayer(p.layer);
    const b = computePlacedWorldBounds(grid, p, offsetY);
    p.worldBounds = b;
    return b;
  }

  private ensurePropSpatialGrid(layer: MapLayerId): PropSpatialGrid {
    const sg = this.propSpatialGrids[layer];
    if (!this.propSpatialDirty[layer]) return sg;

    sg.cells.clear();
    sg.minCellX = Infinity;
    sg.maxCellX = -Infinity;
    sg.minCellZ = Infinity;
    sg.maxCellZ = -Infinity;
    sg.minX = Infinity;
    sg.maxX = -Infinity;
    sg.minY = Infinity;
    sg.maxY = -Infinity;
    sg.minZ = Infinity;
    sg.maxZ = -Infinity;
    sg.count = 0;

    for (const p of this.placed) {
      if (p.layer !== layer || !p.model.visible) continue;
      const b = this.getOrComputePropBounds(p);
      sg.count++;
      if (b.minX < sg.minX) sg.minX = b.minX;
      if (b.maxX > sg.maxX) sg.maxX = b.maxX;
      if (b.minY < sg.minY) sg.minY = b.minY;
      if (b.maxY > sg.maxY) sg.maxY = b.maxY;
      if (b.minZ < sg.minZ) sg.minZ = b.minZ;
      if (b.maxZ > sg.maxZ) sg.maxZ = b.maxZ;

      const cMinX = Math.floor(b.minX / PROP_HASH_CELL_METERS);
      const cMaxX = Math.floor(b.maxX / PROP_HASH_CELL_METERS);
      const cMinZ = Math.floor(b.minZ / PROP_HASH_CELL_METERS);
      const cMaxZ = Math.floor(b.maxZ / PROP_HASH_CELL_METERS);
      if (cMinX < sg.minCellX) sg.minCellX = cMinX;
      if (cMaxX > sg.maxCellX) sg.maxCellX = cMaxX;
      if (cMinZ < sg.minCellZ) sg.minCellZ = cMinZ;
      if (cMaxZ > sg.maxCellZ) sg.maxCellZ = cMaxZ;

      for (let cz = cMinZ; cz <= cMaxZ; cz++) {
        for (let cx = cMinX; cx <= cMaxX; cx++) {
          const key = propCellKey(cx, cz);
          let bucket = sg.cells.get(key);
          if (!bucket) {
            bucket = [];
            sg.cells.set(key, bucket);
          }
          bucket.push(p);
        }
      }
    }

    this.propSpatialDirty[layer] = false;
    return sg;
  }

  get autoCaveVoidEnabled(): boolean {
    return this._autoCaveVoidEnabled;
  }

  setAutoCaveVoidEnabled(enabled: boolean): void {
    this._autoCaveVoidEnabled = enabled;
  }

  get roofCutawayManual(): boolean {
    return this._roofCutawayManual;
  }

  get roofCutawayActive(): boolean {
    return this._roofCutawayManual || this._roofCutawayAutoActive;
  }

  get roofCutawayMode(): RoofCutawayMode {
    return this._roofCutawayMode;
  }

  get autoCutawayEnabled(): boolean {
    return this._autoCutawayEnabled;
  }

  get autoCutawayZoomThreshold(): number {
    return this._autoCutawayZoomThreshold;
  }

  isRoofProp(p: PlacedAsset): boolean {
    return p.roofLayer;
  }

  countRoofProps(): number {
    let count = 0;
    for (const p of this.placed) {
      if (p.roofLayer) count++;
    }
    return count;
  }

  setRoofCutaway(enabled: boolean): void {
    if (this._roofCutawayManual === enabled) return;
    this._roofCutawayManual = enabled;
    this.refreshAllPropVisibility();
  }

  setRoofCutawayMode(mode: RoofCutawayMode): void {
    if (this._roofCutawayMode === mode) return;
    this._roofCutawayMode = mode;
    this.refreshAllPropVisibility();
  }

  setAutoCutawayOnZoom(enabled: boolean, thresholdMeters?: number): void {
    this._autoCutawayEnabled = enabled;
    if (thresholdMeters !== undefined && Number.isFinite(thresholdMeters)) {
      this._autoCutawayZoomThreshold = Math.max(8, Math.min(40, thresholdMeters));
    }
    if (!enabled && this._roofCutawayAutoActive) {
      this._roofCutawayAutoActive = false;
      this.refreshAllPropVisibility();
    }
  }

  /** Updates automatic Roof Cutaway from camera zoom / top-down state; returns true if effective cutaway changed. */
  updateCameraCutaway(orbitDistanceMeters: number, isTopDown: boolean): boolean {
    const prevActive = this.roofCutawayActive;
    const nextAuto =
      this._autoCutawayEnabled && (isTopDown || orbitDistanceMeters <= this._autoCutawayZoomThreshold);
    if (this._roofCutawayAutoActive !== nextAuto) {
      this._roofCutawayAutoActive = nextAuto;
    }
    const nextActive = this.roofCutawayActive;
    if (nextActive !== prevActive) {
      this.refreshAllPropVisibility();
      return true;
    }
    return false;
  }

  setPlacedRoofLayer(id: string, isRoof: boolean): PlacedAsset | null {
    const p = this.getById(id);
    if (!p) return null;
    p.roofLayer = isRoof;
    this.applySurfaceGhostToProp(p);
    return p;
  }

  private refreshAllPropVisibility(): void {
    for (const p of this.placed) {
      this.applySurfaceGhostToProp(p);
    }
  }

  /** Renders Surface props as a faint translucent ghost while editing the Interior layer below. */
  setSurfaceGhost(ghosted: boolean): void {
    if (this.surfaceGhosted === ghosted) return;
    this.surfaceGhosted = ghosted;
    this.refreshAllPropVisibility();
  }

  private applySurfaceGhostToProp(p: PlacedAsset): void {
    if (p.propLightState === 'removed') {
      p.model.visible = false;
      if (p.shadowDisc) p.shadowDisc.visible = false;
      if (p.caveVoidMesh) p.caveVoidMesh.visible = false;
      return;
    }

    const cutRoof = p.roofLayer && this.roofCutawayActive;
    const hideProp = cutRoof && this._roofCutawayMode === 'hidden';
    const ghostProp =
      !hideProp &&
      ((cutRoof && this._roofCutawayMode === 'ghost') || (p.layer === 'surface' && this.surfaceGhosted));

    const prevVisible = p.model.visible;
    p.model.visible = !hideProp;
    if (prevVisible !== p.model.visible) {
      this.invalidatePropSpatialHash(p.layer);
    }
    if (p.caveVoidMesh) {
      p.caveVoidMesh.visible = p.caveVoidEnabled && p.model.visible;
    }

    if (ghostProp) {
      for (const mat of p.flatMaterials) {
        mat.alphaMode = 'blend';
        mat.alpha = 0.22;
      }
      if (p.shadowDisc) p.shadowDisc.visible = false;
    } else {
      for (let i = 0; i < p.flatMaterials.length; i++) {
        const mat = p.flatMaterials[i]!;
        const saved = p.savedMaterialAlphas[i];
        if (saved) {
          mat.alphaMode = saved.alphaMode;
          mat.alpha = saved.alpha;
        }
      }
      if (p.shadowDisc) p.shadowDisc.visible = !hideProp && p.yOffsetFeet <= 0.25;
    }
  }

  getPlacedForLayer(layer: MapLayerId): PlacedAsset[] {
    return this.placed.filter((p) => p.layer === layer);
  }

  get animationsActive(): boolean {
    return this.animationsEnabled;
  }

  setAnimationsEnabled(enabled: boolean): void {
    this.animationsEnabled = enabled;
    if (!enabled) {
      // Restore crisp resting base transforms immediately on pause
      for (const p of this.placed) {
        this.applyPlacedTransform(p);
      }
    }
  }

  /**
   * Advances ONLY embedded glTF animations already present in loaded GLB files
   * (e.g. morph-target torch flames) and their flame emissive pulse.
   * Non-animated solid models stay completely rigid (no procedural bobbing/scaling).
   */
  tickAnimations(ticker: Ticker): void {
    if (!this.animationsEnabled) return;
    const dt = Math.min(0.05, ticker.deltaMS / 1000);
    this.elapsedSeconds += dt;

    for (const p of this.placed) {
      if (p.model.player && p.model.player.playing) {
        p.model.player.update(ticker);
      }
      if (p.flameMaterials.length > 0) {
        if (p.propLightState === 'off' || p.propLightState === 'removed') {
          for (const fm of p.flameMaterials) {
            if (fm.emissive) fm.emissive.strength = 0;
          }
          continue;
        }
        const strength = evaluateFlameEmissiveStrength(this.elapsedSeconds, p.animPhase);
        for (const fm of p.flameMaterials) {
          if (fm.emissive) {
            fm.emissive.strength = strength;
          }
        }
      }
    }
  }

  /**
   * Normalizes loaded GLB materials for crisp WorldLab flat-faceted shading without inverted faces,
   * preserving GLB alpha-channel transparency (`mask` and `blend`) and repairing materials whose
   * `alphaMode` was coerced to `'opaque'` by `@pixi/3d` due to `KHR_materials_transmission`.
   */
  private cloneNormalizedMaterial(
    mat: BaseMaterial3D,
    ghost = false,
    flameOut?: Material3D[]
  ): BaseMaterial3D {
    return cloneNormalizedGlbMaterial(mat, {
      ghost,
      visionBit: visionLighting3dBit,
      ...(flameOut !== undefined ? { flameOut } : {}),
    });
  }

  /** Applies WorldLab's crisp flat-faceted matte low-poly shading and culling repair to a Model3D. */
  private applyWorldLabFlatShading(
    model: Model3D,
    ghost = false
  ): { materials: BaseMaterial3D[]; flameMaterials: Material3D[] } {
    const materials: BaseMaterial3D[] = [];
    const flameMaterials: Material3D[] = [];
    model.materials = (mat) => {
      const copy = this.cloneNormalizedMaterial(mat, ghost, flameMaterials);
      materials.push(copy);
      return copy;
    };
    return { materials, flameMaterials };
  }

  private createShadowDisc(entry: WorldLabAssetEntry, layer: MapLayerId): Mesh3D | null {
    if (
      entry.category === 'architecture' ||
      entry.category === 'fx' ||
      isWallDecorEntry(entry) ||
      preservesAuthoredMountHeight(entry)
    ) {
      return null;
    }
    const disc = new Mesh3D({
      geometry: this.shadowDiscGeo,
      material: this.shadowDiscMat,
      castShadow: false,
      receiveShadow: false,
      label: `shadow_disc_${entry.key}`,
    });
    this.rootForLayer(layer).addChild(disc);
    return disc;
  }

  private createCaveVoidForPlaced(
    entry: WorldLabAssetEntry,
    id: string,
    localSizeX: number,
    localSizeY: number,
    layer: MapLayerId
  ): Mesh3D {
    const w = localSizeX > 0.5 ? localSizeX : Math.max(2, entry.nominalWidthTiles);
    const h = localSizeY > 0.5 ? localSizeY : 2.35;
    const mesh = createCaveVoidMesh(w, h, 2.55, this.caveVoidMat, `cave_void_${entry.key}#${id}`);
    this.rootForLayer(layer).addChild(mesh);
    return mesh;
  }

  private disposePlacedResources(p: PlacedAsset): void {
    const parent = this.rootForLayer(p.layer);
    p.model.player?.stop();
    parent.removeChild(p.model);
    p.model.destroy({ children: true });
    for (const m of p.flatMaterials) m.destroy();
    p.flatMaterials = [];
    p.savedMaterialAlphas = [];
    p.flameMaterials = [];
    if (p.shadowDisc) {
      parent.removeChild(p.shadowDisc);
      p.shadowDisc.destroy();
      p.shadowDisc = null;
    }
    if (p.caveVoidMesh) {
      parent.removeChild(p.caveVoidMesh);
      p.caveVoidMesh.geometry.destroy(true);
      p.caveVoidMesh.destroy();
      p.caveVoidMesh = null;
    }
  }

  get entries(): readonly WorldLabAssetEntry[] {
    return this.catalog;
  }

  get rootPath(): string {
    return this.catalogRoot;
  }

  get placedAssets(): readonly PlacedAsset[] {
    return this.placed;
  }

  /** Returns placed props on the active layer as wall-support candidates for Wall Decoration snapping. */
  getWallSupportCandidates(): WallSupportCandidate[] {
    return this.placed
      .filter((p) => p.layer === this.activeLayer)
      .map((p) => ({
        id: p.id,
        entry: p.entry,
        tileX: p.tileX,
        tileZ: p.tileZ,
        rotationDegrees: p.rotationDegrees,
        worldHalfX: p.localSizeX * p.baseScaleX * p.scaleX * 0.5,
        worldHalfZ: p.localSizeZ * p.baseScaleZ * p.scaleZ * 0.5,
      }));
  }

  /** Returns exact world-space bounding boxes of placed props on the active layer for 3D model-on-model stacking. */
  getStackablePropBounds(): StackablePropBounds[] {
    const out: StackablePropBounds[] = [];
    for (const p of this.placed) {
      if (p.layer !== this.activeLayer || !p.model.visible) continue;
      out.push(this.getOrComputePropBounds(p));
    }
    return out;
  }

  private getOrExtractModelLocalTriangles(p: PlacedAsset): Float32Array {
    const cached = this.localTrianglesCache.get(p.entry.glbUrl);
    if (cached) {
      this.localTrianglesCache.delete(p.entry.glbUrl);
      this.localTrianglesCache.set(p.entry.glbUrl, cached);
      return cached;
    }

    const rootWorld = p.model.getGlobalTransform(new Matrix4());
    const invRoot = new Matrix4().getInverse(rootWorld);
    const rel = new Matrix4();
    const meshWorld = new Matrix4();
    const verts: number[] = [];

    const visit = (node: Container3D): void => {
      if (node === p.shadowDisc || node === p.caveVoidMesh) return;
      if (node instanceof Mesh3D && !node.geometry.attributes.aPosition) this.incompleteTriangleAssets.add(p.entry.glbUrl);
      if (node instanceof Mesh3D && node.geometry.attributes.aPosition) {
        try {
          const pos = getAttributeData(node.geometry, 'aPosition', 3);
          const idx = node.geometry.indices;
          const hasIndices = idx.length >= 3;
          const triCount = hasIndices ? Math.floor(idx.length / 3) : Math.floor(pos.length / 9);
          if (triCount > 0) {
            node.getGlobalTransform(meshWorld);
            rel.multiplyMatrices(invRoot, meshWorld);
            const e = rel.elements;
            const m0 = e[0];
            const m1 = e[1] ?? 0;
            const m2 = e[2] ?? 0;
            const m4 = e[4] ?? 0;
            const m5 = e[5] ?? 0;
            const m6 = e[6] ?? 0;
            const m8 = e[8] ?? 0;
            const m9 = e[9] ?? 0;
            const m10 = e[10] ?? 0;
            const m12 = e[12] ?? 0;
            const m13 = e[13] ?? 0;
            const m14 = e[14] ?? 0;
            for (let t = 0; t < triCount; t++) {
              const i0 = hasIndices ? idx[t * 3]! : t * 3;
              const i1 = hasIndices ? idx[t * 3 + 1]! : t * 3 + 1;
              const i2 = hasIndices ? idx[t * 3 + 2]! : t * 3 + 2;
              const indices = [i0, i1, i2];
              for (const vi of indices) {
                if (!Number.isInteger(vi) || vi < 0 || vi * 3 + 2 >= pos.length) this.incompleteTriangleAssets.add(p.entry.glbUrl);
                const vx = pos[vi * 3] ?? 0;
                const vy = pos[vi * 3 + 1] ?? 0;
                const vz = pos[vi * 3 + 2] ?? 0;
                verts.push(
                  m0 * vx + m4 * vy + m8 * vz + m12,
                  m1 * vx + m5 * vy + m9 * vz + m13,
                  m2 * vx + m6 * vy + m10 * vz + m14,
                );
              }
            }
          }
        } catch {
          this.incompleteTriangleAssets.add(p.entry.glbUrl);
          // Ignore geometries with unreadable/interleaved attributes; OBB fallback applies.
        }
      }
      for (const child of node.children) {
        if ('children' in child && Array.isArray(child.children)) {
          visit(child);
        }
      }
    };

    visit(p.model);
    const out = new Float32Array(verts);
    while (this.localTrianglesCache.size >= AssetManager.MAX_LOCAL_TRIANGLES_CACHE_ENTRIES) {
      const oldestKey = this.localTrianglesCache.keys().next().value;
      if (oldestKey === undefined) break;
      this.localTrianglesCache.delete(oldestKey);
    }
    this.localTrianglesCache.set(p.entry.glbUrl, out);
    return out;
  }

  private buildMeshCollisionData(p: PlacedAsset): MeshCollisionData | undefined {
    const triangles = this.getOrExtractModelLocalTriangles(p);
    if (triangles.length < 9) return undefined;
    const world = p.model.getGlobalTransform(new Matrix4());
    const invWorld = new Matrix4().getInverse(world);
    return {
      triangles,
      invWorldElements: new Float32Array(invWorld.elements),
    };
  }

  /** Toggles whether a placed prop is purely decorative (disables floor and obstacle collision). */
  setPropDecoration(id: string, decoration: boolean): PlacedAsset | null {
    const p = this.placed.find((item) => item.id === id);
    if (!p) return null;
    if (p.decoration === decoration) return p;
    p.decoration = decoration;
    this.invalidateWalkableSurfaceCache(p.layer);
    return p;
  }

  /**
   * Returns cached world-space colliders for walkable floor/platform props on the given layer.
   * Ignores fog-of-war visibility so tokens remain seated on floor models even in unexplored areas.
   */
  getWalkableSurfaceColliders(layer: MapLayerId = this.activeLayer): readonly WalkableSurfaceCollider[] {
    const cached = this.walkableSurfaceCache.get(layer);
    if (cached) return cached;
    const grid = this.gridForLayer(layer);
    const offsetY = this.offsetYForLayer(layer);
    const out: WalkableSurfaceCollider[] = [];
    for (const p of this.placed) {
      if (p.layer !== layer || p.propLightState === 'removed' || p.decoration) continue;
      const mesh = this.buildMeshCollisionData(p);
      const collider = buildWalkableSurfaceCollider(
        grid,
        {
          id: p.id,
          entry: p.entry,
          roofLayer: p.roofLayer,
          visible: true,
          tileX: p.tileX,
          tileZ: p.tileZ,
          rotationDegrees: p.rotationDegrees,
          rotationXDegrees: p.rotationXDegrees,
          rotationZDegrees: p.rotationZDegrees,
          baseScaleX: p.baseScaleX,
          baseScaleY: p.baseScaleY,
          baseScaleZ: p.baseScaleZ,
          scaleX: p.scaleX,
          scaleY: p.scaleY,
          scaleZ: p.scaleZ,
          yOffsetFeet: p.yOffsetFeet,
          localMinY: p.localMinY,
          localSizeX: p.localSizeX,
          localSizeY: p.localSizeY,
          localSizeZ: p.localSizeZ,
          ...(mesh ? { mesh } : {}),
        },
        offsetY,
      );
      if (collider) out.push(collider);
    }
    this.walkableSurfaceCache.set(layer, out);
    return out;
  }

  /**
   * Returns cached world-space colliders for solid blocking obstacles (walls, pillars, doors,
   * fences, trees, boulders, furniture, tall props) on the given layer.
   */
  getBlockingObstacleColliders(layer: MapLayerId = this.activeLayer): readonly WalkableSurfaceCollider[] {
    const cached = this.blockingObstacleCache.get(layer);
    if (cached) return cached;
    const grid = this.gridForLayer(layer);
    const offsetY = this.offsetYForLayer(layer);
    const out: WalkableSurfaceCollider[] = [];
    for (const p of this.placed) {
      if (p.layer !== layer || p.propLightState === 'removed' || p.decoration) continue;
      const mesh = this.buildMeshCollisionData(p);
      const collider = buildBlockingObstacleCollider(
        grid,
        {
          id: p.id,
          entry: p.entry,
          roofLayer: p.roofLayer,
          visible: true,
          tileX: p.tileX,
          tileZ: p.tileZ,
          rotationDegrees: p.rotationDegrees,
          rotationXDegrees: p.rotationXDegrees,
          rotationZDegrees: p.rotationZDegrees,
          baseScaleX: p.baseScaleX,
          baseScaleY: p.baseScaleY,
          baseScaleZ: p.baseScaleZ,
          scaleX: p.scaleX,
          scaleY: p.scaleY,
          scaleZ: p.scaleZ,
          yOffsetFeet: p.yOffsetFeet,
          localMinY: p.localMinY,
          localSizeX: p.localSizeX,
          localSizeY: p.localSizeY,
          localSizeZ: p.localSizeZ,
          ...(mesh ? { mesh } : {}),
        },
        offsetY,
      );
      if (collider) out.push(collider);
    }
    this.blockingObstacleCache.set(layer, out);
    return out;
  }

  /** Raycasts directly against placed props on the active layer using cached worldBounds + 2D spatial hash DDA. */
  pickPlacedByRay(ray: Ray3): PlacedAsset | null {
    const sg = this.ensurePropSpatialGrid(this.activeLayer);
    if (sg.count === 0) return null;

    const range = intersectAabbRange(ray, sg.minX, sg.minY, sg.minZ, sg.maxX, sg.maxY, sg.maxZ);
    if (!range) return null;

    const [tStart, tEnd] = range;
    const stamp = ++this.propPickStamp;
    let best: PlacedAsset | null = null;
    let bestT = Infinity;

    const testCell = (cx: number, cz: number): void => {
      const bucket = sg.cells.get(propCellKey(cx, cz));
      if (!bucket) return;
      for (let i = 0; i < bucket.length; i++) {
        const p = bucket[i]!;
        if (p._pickStamp === stamp) continue;
        p._pickStamp = stamp;
        const b = p.worldBounds;
        if (!b) continue;
        const t = intersectAabb(ray, b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ);
        if (t >= 0 && t < bestT) {
          bestT = t;
          best = p;
        }
      }
    };

    const startX = ray.originX + ray.dirX * tStart;
    const startZ = ray.originZ + ray.dirZ * tStart;
    let cx = Math.max(sg.minCellX, Math.min(sg.maxCellX, Math.floor(startX / PROP_HASH_CELL_METERS)));
    let cz = Math.max(sg.minCellZ, Math.min(sg.maxCellZ, Math.floor(startZ / PROP_HASH_CELL_METERS)));

    const hasDirX = Math.abs(ray.dirX) > 1e-8;
    const hasDirZ = Math.abs(ray.dirZ) > 1e-8;
    if (!hasDirX && !hasDirZ) {
      testCell(cx, cz);
      return best;
    }

    const stepX = hasDirX ? (ray.dirX > 0 ? 1 : -1) : 0;
    const stepZ = hasDirZ ? (ray.dirZ > 0 ? 1 : -1) : 0;
    const tDeltaX = hasDirX ? Math.abs(PROP_HASH_CELL_METERS / ray.dirX) : Infinity;
    const tDeltaZ = hasDirZ ? Math.abs(PROP_HASH_CELL_METERS / ray.dirZ) : Infinity;
    let tMaxX = hasDirX
      ? ((stepX > 0 ? (cx + 1) * PROP_HASH_CELL_METERS : cx * PROP_HASH_CELL_METERS) - ray.originX) / ray.dirX
      : Infinity;
    let tMaxZ = hasDirZ
      ? ((stepZ > 0 ? (cz + 1) * PROP_HASH_CELL_METERS : cz * PROP_HASH_CELL_METERS) - ray.originZ) / ray.dirZ
      : Infinity;

    const maxSteps = (sg.maxCellX - sg.minCellX + 1) + (sg.maxCellZ - sg.minCellZ + 1) + 4;
    let currentT = tStart;
    for (let step = 0; step < maxSteps; step++) {
      if (currentT >= bestT || currentT > tEnd + 1e-4) break;
      testCell(cx, cz);
      if (tMaxX < tMaxZ) {
        currentT = tMaxX;
        tMaxX += tDeltaX;
        cx += stepX;
        if (cx < sg.minCellX || cx > sg.maxCellX) break;
      } else {
        currentT = tMaxZ;
        tMaxZ += tDeltaZ;
        cz += stepZ;
        if (cz < sg.minCellZ || cz > sg.maxCellZ) break;
      }
    }

    return best;
  }

  async loadCatalog(): Promise<readonly WorldLabAssetEntry[]> {
    try {
      const res = await fetch('vtt-3d://catalog.json');
      if (!res.ok) return [];
      const data = (await res.json()) as { root?: string; assets?: WorldLabAssetEntry[] };
      this.catalogRoot = data.root ?? '';
      this.catalog = Array.isArray(data.assets) ? data.assets : [];
      return this.catalog;
    } catch {
      return [];
    }
  }

  getPacks(): string[] {
    const set = new Set<string>();
    for (const e of this.catalog) set.add(e.pack);
    return Array.from(set).sort();
  }

  private measureModel(model: Model3D, entry: WorldLabAssetEntry, policy: AssetScalePolicy): ModelMetrics {
    const bounds = model.getLocalBounds();
    const size = bounds.getSize();
    const center = bounds.getCenter();

    const localSizeX = Number.isFinite(size.x) ? Math.max(0, size.x) : 0;
    const localSizeY = Number.isFinite(size.y) ? Math.max(0, size.y) : 0;
    const localSizeZ = Number.isFinite(size.z) ? Math.max(0, size.z) : 0;

    const scales = computeModelBaseScales(
      entry,
      { x: localSizeX, y: localSizeY, z: localSizeZ },
      policy
    );

    return {
      baseScaleX: scales.x,
      baseScaleY: scales.y,
      baseScaleZ: scales.z,
      localMinY: Number.isFinite(bounds.min.y) ? bounds.min.y : 0,
      localCenterX: Number.isFinite(center.x) ? center.x : 0,
      localCenterZ: Number.isFinite(center.z) ? center.z : 0,
      localSizeX,
      localSizeY,
      localSizeZ,
    };
  }

  private loadSource(entry: WorldLabAssetEntry): Promise<Scene3DSource> {
    const existing = this.sourceCache.get(entry.glbUrl);
    if (existing) {
      this.sourceCache.delete(entry.glbUrl);
      this.sourceCache.set(entry.glbUrl, existing);
      return existing;
    }
    while (this.sourceCache.size >= AssetManager.MAX_SOURCE_CACHE_ENTRIES) {
      let evictKey: string | undefined;
      const inUseUrls = new Set(this.placed.map((p) => p.entry.glbUrl));
      for (const key of this.sourceCache.keys()) {
        if (!inUseUrls.has(key)) {
          evictKey = key;
          break;
        }
      }
      if (evictKey === undefined) {
        evictKey = this.sourceCache.keys().next().value;
      }
      if (evictKey === undefined) break;
      this.sourceCache.delete(evictKey);
    }
    const promise = Assets.load<Scene3DSource>(entry.glbUrl)
      .then((source) => {
        normalizeSceneSourceWinding(source);
        return source;
      })
      .catch((err: unknown) => {
        if (this.sourceCache.get(entry.glbUrl) === promise) {
          this.sourceCache.delete(entry.glbUrl);
        }
        throw err;
      });
    this.sourceCache.set(entry.glbUrl, promise);
    return promise;
  }

  private invalidateModelMeshes(node: Container3D): void {
    if (node instanceof Mesh3D) {
      node.invalidate();
    }
    for (const child of node.children) {
      if (child instanceof Mesh3D) {
        child.invalidate();
      } else if ('children' in child && Array.isArray(child.children)) {
        this.invalidateModelMeshes(child);
      }
    }
  }

  /**
   * Synchronizes front-face winding when a model is horizontally mirrored (`flipX`),
   * keeping hardware back-face culling outward-facing without inside-out artifacts.
   */
  private syncModelFlipWinding(
    model: Model3D,
    materials: readonly BaseMaterial3D[],
    flipX: boolean
  ): void {
    let changed = false;
    for (const mat of materials) {
      if (mat.state.clockwiseFrontFace !== flipX) {
        mat.state.clockwiseFrontFace = flipX;
        changed = true;
      }
    }
    if (changed) {
      this.invalidateModelMeshes(model);
    }
  }

  private applyModelTransform(
    model: Model3D,
    entry: WorldLabAssetEntry,
    tileX: number,
    tileZ: number,
    rotationDegrees: number,
    rotationXDegrees: number,
    rotationZDegrees: number,
    flipX: boolean,
    baseScaleX: number,
    baseScaleY: number,
    baseScaleZ: number,
    scaleX: number,
    scaleY: number,
    scaleZ: number,
    yOffsetFeet: number,
    localMinY: number,
    localCenterX: number,
    localCenterZ: number,
    layer: MapLayerId = this.activeLayer
  ): void {
    const worldX = tileX * TILE_SIZE_METERS;
    const worldZ = tileZ * TILE_SIZE_METERS;
    const groundY = this.gridForLayer(layer).sampleHeightAtTileCoord(tileX, tileZ) * METERS_PER_HEIGHT_UNIT;
    const extraY = yOffsetFeet * METERS_PER_FOOT;

    const sx = (flipX ? -1 : 1) * baseScaleX * scaleX;
    const sy = baseScaleY * scaleY;
    const sz = baseScaleZ * scaleZ;
    const q = buildPropRotationQuaternion(rotationXDegrees, rotationDegrees, rotationZDegrees);

    model.scale.set(sx, sy, sz);
    model.quaternion.set(q.x, q.y, q.z, q.w);

    // Preserve authored wall/roof mount heights (e.g. wall_torch minY=0.67, wall_cresset minY=1.14)
    // instead of slamming elevated wall fixtures down to the floor!
    const keepAuthoredY = preservesAuthoredMountHeight(entry);
    const anchorX = localCenterX;
    const anchorY = keepAuthoredY ? 0 : localMinY;
    const anchorZ = isWallDecorEntry(entry) ? 0 : localCenterZ;

    const off = computePropAnchorOffset(
      anchorX,
      anchorY,
      anchorZ,
      sx,
      sy,
      sz,
      rotationXDegrees,
      rotationDegrees,
      rotationZDegrees
    );
    model.position.set(worldX - off.x, groundY + extraY - off.y, worldZ - off.z);
  }

  private startEmbeddedAnimations(model: Model3D, source: Scene3DSource, phase01: number): void {
    const clipNames = Object.keys(source.animations);
    if (clipNames.length === 0 || !model.player) return;
    const firstClip = clipNames[0]!;
    const state = model.player.play(firstClip);
    state.loop = true;
    const duration = state.animation.duration;
    if (duration > 0) {
      state.time = phase01 * duration;
    }
  }

  // ---- Live 3D Ghost Preview ----

  hideGhostPreview(): void {
    if (this.ghostModel) {
      this.ghostModel.visible = false;
    }
  }

  private destroyGhost(): void {
    if (this.ghostModel) {
      (this.ghostParent ?? this.propsRoot).removeChild(this.ghostModel);
      this.ghostModel.destroy({ children: true });
      this.ghostModel = null;
      this.ghostParent = null;
    }
    for (const mat of this.ghostMaterials) {
      mat.destroy();
    }
    this.ghostMaterials = [];
    this.ghostKey = null;
    this.ghostMetrics = null;
    this.ghostFlipX = false;
  }

  updateGhostPreview(
    entry: WorldLabAssetEntry | null,
    tileX: number,
    tileZ: number,
    transform: AssetTransformOptions
  ): void {
    if (!entry) {
      this.hideGhostPreview();
      return;
    }

    const rotX = normalizeAngleDegrees(transform.rotationXDegrees ?? 0);
    const rotZ = normalizeAngleDegrees(transform.rotationZDegrees ?? 0);
    const flipX = Boolean(transform.flipX);

    if (this.ghostModel && this.ghostKey === entry.key && this.ghostMetrics) {
      const scales = computeModelBaseScales(
        entry,
        {
          x: this.ghostMetrics.localSizeX,
          y: this.ghostMetrics.localSizeY,
          z: this.ghostMetrics.localSizeZ,
        },
        transform.scalePolicy
      );
      this.ghostModel.visible = true;
      if (this.ghostFlipX !== flipX) {
        this.ghostFlipX = flipX;
        this.syncModelFlipWinding(this.ghostModel, this.ghostMaterials, flipX);
      }
      this.applyModelTransform(
        this.ghostModel,
        entry,
        tileX,
        tileZ,
        transform.rotationDegrees,
        rotX,
        rotZ,
        flipX,
        scales.x,
        scales.y,
        scales.z,
        transform.scaleX,
        transform.scaleY,
        transform.scaleZ,
        transform.yOffsetFeet,
        this.ghostMetrics.localMinY,
        this.ghostMetrics.localCenterX,
        this.ghostMetrics.localCenterZ
      );
      return;
    }

    const token = ++this.ghostLoadToken;
    this.destroyGhost();
    this.ghostKey = entry.key;

    void this.loadSource(entry)
      .then((source) => {
        if (token !== this.ghostLoadToken) return;
        const model = new Model3D({
          source,
          castShadow: false,
          receiveShadow: false,
          autoPlay: false,
          autoUpdate: false,
          label: `ghost_preview_${entry.key}`,
        });

        const { materials } = this.applyWorldLabFlatShading(model, true);
        const metrics = this.measureModel(model, entry, transform.scalePolicy);
        const targetRoot = this.rootForLayer(this.activeLayer);
        this.ghostModel = model;
        this.ghostParent = targetRoot;
        this.ghostMaterials = materials;
        this.ghostMetrics = metrics;
        this.ghostFlipX = flipX;
        if (flipX) {
          this.syncModelFlipWinding(model, materials, true);
        }
        targetRoot.addChild(model);

        this.applyModelTransform(
          model,
          entry,
          tileX,
          tileZ,
          transform.rotationDegrees,
          rotX,
          rotZ,
          flipX,
          metrics.baseScaleX,
          metrics.baseScaleY,
          metrics.baseScaleZ,
          transform.scaleX,
          transform.scaleY,
          transform.scaleZ,
          transform.yOffsetFeet,
          metrics.localMinY,
          metrics.localCenterX,
          metrics.localCenterZ
        );
      })
      .catch(() => {
        if (token === this.ghostLoadToken) {
          this.ghostKey = null;
        }
      });
  }

  // ---- Placement, Selection, Resizing & Replacing ----

  async placeAsset(
    entry: WorldLabAssetEntry,
    tileX: number,
    tileZ: number,
    transform: Partial<AssetTransformOptions> = {}
  ): Promise<PlacedAsset> {
    const source = await this.loadSource(entry);
    return this.placeLoadedAsset(source, entry, tileX, tileZ, transform);
  }

  /** Resolve every model before changing the scene. Only history restores supply IDs. */
  async placePropGroup(
    props: readonly (Omit<PlacedPropSnapshot, 'id'> & { readonly id?: string })[],
    canCommit?: () => boolean,
  ): Promise<PlacedAsset[]> {
    const sources = await Promise.all(props.map(p => this.loadSource(p.entry)));
    if (canCommit && !canCommit()) return [];
    const added: PlacedAsset[] = [];
    try {
      for (const [i, prop] of props.entries()) {
        added.push(this.placeLoadedAsset(sources[i]!, prop.entry, prop.tileX, prop.tileZ, {
          ...prop, caveVoid: prop.caveVoidEnabled,
        }));
      }
      return added;
    } catch (error) {
      for (const prop of added) this.removeById(prop.id);
      throw error;
    }
  }

  private placeLoadedAsset(
    source: Scene3DSource,
    entry: WorldLabAssetEntry,
    tileX: number,
    tileZ: number,
    transform: Partial<AssetTransformOptions>,
  ): PlacedAsset {
    const id = transform.id ?? `prop_${this.nextId++}`;
    const hasEmbedded = Object.keys(source.animations).length > 0;
    const model = new Model3D({
      source,
      castShadow: true,
      receiveShadow: true,
      autoPlay: false,
      autoUpdate: false,
      label: `${entry.key}#${id}`,
    });
    const layer: MapLayerId = transform.layer ?? this.activeLayer;
    const { materials: flatMaterials, flameMaterials } = this.applyWorldLabFlatShading(model, false);

    const policy = transform.scalePolicy ?? 'auto_dnd';
    const metrics = this.measureModel(model, entry, policy);
    const animKind = hasEmbedded ? 'gltf_clip' : classifyAmbientAnimation(entry);
    const animPhase = stablePhase(id, entry.key);
    const savedMaterialAlphas = flatMaterials.map((m) => ({ alphaMode: m.alphaMode, alpha: m.alpha }));
    const caveVoidEnabled = transform.caveVoid ?? (this._autoCaveVoidEnabled && isCaveMouthEntry(entry));
    const roofLayer = transform.roofLayer ?? isRoofCutawayEntry(entry);

    if (hasEmbedded) {
      this.startEmbeddedAnimations(model, source, animPhase);
    }

    const computedPropLightId =
      transform.docPropIndex !== undefined && classifyPropLightSource(entry) !== null
        ? propLightId(transform.docPropIndex, entry.key)
        : undefined;

    const placed: PlacedAsset = {
      id,
      layer,
      ...(transform.docPropIndex !== undefined ? { docPropIndex: transform.docPropIndex } : {}),
      ...(computedPropLightId !== undefined ? { propLightId: computedPropLightId, propLightState: 'on' as const } : {}),
      ...(transform.lightColor ? { lightColor: transform.lightColor } : {}),
      entry,
      model,
      flatMaterials,
      savedMaterialAlphas,
      flameMaterials,
      shadowDisc: null,
      caveVoidMesh: null,
      caveVoidEnabled,
      roofLayer,
      decoration: Boolean(transform.decoration),
      tileX,
      tileZ,
      rotationDegrees: normalizeAngleDegrees(transform.rotationDegrees ?? 0),
      rotationXDegrees: normalizeAngleDegrees(transform.rotationXDegrees ?? 0),
      rotationZDegrees: normalizeAngleDegrees(transform.rotationZDegrees ?? 0),
      flipX: Boolean(transform.flipX),
      scalePolicy: policy,
      baseScaleX: metrics.baseScaleX,
      baseScaleY: metrics.baseScaleY,
      baseScaleZ: metrics.baseScaleZ,
      scaleX: transform.scaleX ?? 1,
      scaleY: transform.scaleY ?? 1,
      scaleZ: transform.scaleZ ?? 1,
      yOffsetFeet: transform.yOffsetFeet ?? 0,
      localMinY: metrics.localMinY,
      localCenterX: metrics.localCenterX,
      localCenterZ: metrics.localCenterZ,
      localSizeX: metrics.localSizeX,
      localSizeY: metrics.localSizeY,
      localSizeZ: metrics.localSizeZ,
      wallDecorMode: transform.wallDecorMode,
      wallSide: transform.wallSide,
      animKind,
      animPhase,
    };

    try {
      placed.shadowDisc = this.createShadowDisc(entry, layer);
      if (caveVoidEnabled) {
        placed.caveVoidMesh = this.createCaveVoidForPlaced(entry, id, metrics.localSizeX, metrics.localSizeY, layer);
      }
      this.applyPlacedTransform(placed);
      this.applySurfaceGhostToProp(placed);
      this.applyVisionMaskToProp(placed);
      this.rootForLayer(layer).addChild(model);
    } catch (error) {
      this.disposePlacedResources(placed);
      throw error;
    }
    this.placed.push(placed);
    this.invalidateWalkableSurfaceCache(layer);
    this.invalidatePropSpatialHash(layer);
    return placed;
  }

  private applyVisionMaskToProp(p: PlacedAsset): void {
    const layerMask = this.visionMaskByLayer[p.layer];
    if (!layerMask) return;
    for (const m of p.flatMaterials) {
      applyVisionMaskToMaterial(
        m,
        layerMask.texture,
        layerMask.worldWidthMeters,
        layerMask.worldLengthMeters,
        layerMask.enabled,
        layerMask.isGmOverview,
      );
    }
  }

  /** Re-invalidates prop meshes and re-applies vision masks after WebGL context loss. */
  handleContextRestored(): void {
    for (const p of this.placed) {
      this.invalidateModelMeshes(p.model);
      p.shadowDisc?.invalidate();
      p.caveVoidMesh?.invalidate();
      this.applyVisionMaskToProp(p);
    }
    if (this.ghostModel) {
      this.invalidateModelMeshes(this.ghostModel);
    }
  }

  setVisionMask(
    layer: MapLayerId,
    texture: Texture,
    worldWidthMeters: number,
    worldLengthMeters: number,
    enabled: boolean,
    isGmOverview: boolean,
  ): void {
    this.visionMaskByLayer[layer] = { texture, worldWidthMeters, worldLengthMeters, enabled, isGmOverview };
    for (const p of this.placed) {
      if (p.layer !== layer) continue;
      this.applyVisionMaskToProp(p);
    }
  }

  applyPropLightOverrides(overrides: PropLightOverrides): void {
    for (const p of this.placed) {
      if (!p.propLightId) continue;
      const nextState = overrides[p.propLightId] ?? 'on';
      p.propLightState = nextState;
      this.applySurfaceGhostToProp(p);
      const flameStrength = nextState === 'on' ? 1.75 : 0;
      for (const fm of p.flameMaterials) {
        if (fm.emissive) {
          fm.emissive.strength = flameStrength;
        }
      }
    }
    this.invalidateWalkableSurfaceCache();
    this.invalidatePropSpatialHash();
  }

  private applyPlacedTransform(p: PlacedAsset): void {
    this.invalidateWalkableSurfaceCache(p.layer);
    p.worldBounds = null;
    this.invalidatePropSpatialHash(p.layer);
    const layerGrid = this.gridForLayer(p.layer);
    this.syncModelFlipWinding(p.model, p.flatMaterials, p.flipX);
    this.applyModelTransform(
      p.model,
      p.entry,
      p.tileX,
      p.tileZ,
      p.rotationDegrees,
      p.rotationXDegrees,
      p.rotationZDegrees,
      p.flipX,
      p.baseScaleX,
      p.baseScaleY,
      p.baseScaleZ,
      p.scaleX,
      p.scaleY,
      p.scaleZ,
      p.yOffsetFeet,
      p.localMinY,
      p.localCenterX,
      p.localCenterZ,
      p.layer
    );
    if (p.caveVoidMesh) {
      const worldX = p.tileX * TILE_SIZE_METERS;
      const worldZ = p.tileZ * TILE_SIZE_METERS;
      const groundY = layerGrid.sampleHeightAtTileCoord(p.tileX, p.tileZ) * METERS_PER_HEIGHT_UNIT;
      const extraY = p.yOffsetFeet * METERS_PER_FOOT;
      const sx = (p.flipX ? -1 : 1) * p.baseScaleX * p.scaleX;
      const sy = p.baseScaleY * p.scaleY;
      const sz = p.baseScaleZ * p.scaleZ;
      const q = buildPropRotationQuaternion(p.rotationXDegrees, p.rotationDegrees, p.rotationZDegrees);
      p.caveVoidMesh.position.set(worldX, groundY + extraY, worldZ);
      p.caveVoidMesh.quaternion.set(q.x, q.y, q.z, q.w);
      p.caveVoidMesh.scale.set(sx, sy, sz);
      p.caveVoidMesh.visible = p.caveVoidEnabled && p.model.visible;
    }
    if (p.shadowDisc) {
      const stackedElevated = p.yOffsetFeet > 0.25;
      p.shadowDisc.visible = !stackedElevated && !(p.layer === 'surface' && this.surfaceGhosted);
      if (!stackedElevated) {
        const groundY = layerGrid.sampleHeightAtTileCoord(p.tileX, p.tileZ) * METERS_PER_HEIGHT_UNIT;
        const worldHalfX = p.localSizeX * p.baseScaleX * p.scaleX * 0.44;
        const worldHalfZ = p.localSizeZ * p.baseScaleZ * p.scaleZ * 0.44;
        const rx = Math.max(0.45, Math.min(4.5, worldHalfX));
        const rz = Math.max(0.45, Math.min(4.5, worldHalfZ));
        const yaw = (p.rotationDegrees * Math.PI) / 180;
        p.shadowDisc.position.set(p.tileX * TILE_SIZE_METERS, groundY + 0.03, p.tileZ * TILE_SIZE_METERS);
        p.shadowDisc.rotation.set(0, yaw, 0);
        p.shadowDisc.scale.set(rx, 1, rz);
      }
    }
  }

  /** Toggles the optional unlit dark cave void backing shell on a specific placed asset. */
  setPlacedCaveVoid(id: string, enabled: boolean): PlacedAsset | null {
    const p = this.getById(id);
    if (!p) return null;
    p.caveVoidEnabled = enabled;
    if (enabled && !p.caveVoidMesh) {
      p.caveVoidMesh = this.createCaveVoidForPlaced(p.entry, p.id, p.localSizeX, p.localSizeY, p.layer);
    } else if (!enabled && p.caveVoidMesh) {
      this.rootForLayer(p.layer).removeChild(p.caveVoidMesh);
      p.caveVoidMesh.geometry.destroy(true);
      p.caveVoidMesh.destroy();
      p.caveVoidMesh = null;
    }
    this.applyPlacedTransform(p);
    return p;
  }

  getById(id: string | null): PlacedAsset | null {
    if (!id) return null;
    return this.placed.find((p) => p.id === id) ?? null;
  }

  snapshotPlaced(id: string): PlacedPropSnapshot | null {
    const p = this.getById(id);
    if (!p) return null;
    return {
      id: p.id,
      layer: p.layer,
      entry: p.entry,
      tileX: p.tileX,
      tileZ: p.tileZ,
      rotationDegrees: p.rotationDegrees,
      rotationXDegrees: p.rotationXDegrees,
      rotationZDegrees: p.rotationZDegrees,
      flipX: p.flipX,
      scalePolicy: p.scalePolicy,
      scaleX: p.scaleX,
      scaleY: p.scaleY,
      scaleZ: p.scaleZ,
      yOffsetFeet: p.yOffsetFeet,
      ...(p.wallDecorMode !== undefined ? { wallDecorMode: p.wallDecorMode } : {}),
      ...(p.wallSide !== undefined ? { wallSide: p.wallSide } : {}),
      caveVoidEnabled: p.caveVoidEnabled,
      roofLayer: p.roofLayer,
      decoration: p.decoration,
      ...(p.lightColor !== undefined ? { lightColor: p.lightColor } : {}),
    };
  }

  async restorePlacedSnapshot(snap: PlacedPropSnapshot): Promise<PlacedAsset> {
    const existing = this.getById(snap.id);
    if (existing) {
      if (existing.entry.key !== snap.entry.key) {
        await this.replacePlacedAsset(snap.id, snap.entry, true);
      }
      this.updatePlacedTransform(snap.id, {
        tileX: snap.tileX,
        tileZ: snap.tileZ,
        rotationDegrees: snap.rotationDegrees,
        rotationXDegrees: snap.rotationXDegrees,
        rotationZDegrees: snap.rotationZDegrees,
        flipX: snap.flipX,
        scalePolicy: snap.scalePolicy,
        scaleX: snap.scaleX,
        scaleY: snap.scaleY,
        scaleZ: snap.scaleZ,
        yOffsetFeet: snap.yOffsetFeet,
        ...(snap.wallDecorMode !== undefined ? { wallDecorMode: snap.wallDecorMode } : {}),
        ...(snap.wallSide !== undefined ? { wallSide: snap.wallSide } : {}),
      });
      this.setPlacedCaveVoid(snap.id, snap.caveVoidEnabled);
      this.setPlacedRoofLayer(snap.id, snap.roofLayer);
      this.setPropDecoration(snap.id, snap.decoration);
      this.setPlacedLightColor(snap.id, snap.lightColor);
      return this.getById(snap.id)!;
    }
    return this.placeAsset(snap.entry, snap.tileX, snap.tileZ, {
      id: snap.id,
      layer: snap.layer,
      rotationDegrees: snap.rotationDegrees,
      rotationXDegrees: snap.rotationXDegrees,
      rotationZDegrees: snap.rotationZDegrees,
      flipX: snap.flipX,
      scalePolicy: snap.scalePolicy,
      scaleX: snap.scaleX,
      scaleY: snap.scaleY,
      scaleZ: snap.scaleZ,
      yOffsetFeet: snap.yOffsetFeet,
      ...(snap.wallDecorMode !== undefined ? { wallDecorMode: snap.wallDecorMode } : {}),
      ...(snap.wallSide !== undefined ? { wallSide: snap.wallSide } : {}),
      caveVoid: snap.caveVoidEnabled,
      roofLayer: snap.roofLayer,
      decoration: snap.decoration,
      ...(snap.lightColor !== undefined ? { lightColor: snap.lightColor } : {}),
    });
  }

  findNearest(tileX: number, tileZ: number, maxDistTiles = 1.35): PlacedAsset | null {
    let best: PlacedAsset | null = null;
    let bestScore = Infinity;
    for (const p of this.placed) {
      if (p.layer !== this.activeLayer) continue;
      const rot = getRotatedFootprint(p.entry, p.rotationDegrees);
      const reach = Math.max(maxDistTiles, Math.hypot(rot.widthTiles * 0.5, rot.lengthTiles * 0.5) + 0.35);
      const d = Math.hypot(p.tileX - tileX, p.tileZ - tileZ);
      if (d <= reach && d < bestScore) {
        bestScore = d;
        best = p;
      }
    }
    return best;
  }

  updatePlacedTransform(
    id: string,
    patch: Partial<{
      tileX: number;
      tileZ: number;
      rotationDegrees: number;
      rotationXDegrees: number;
      rotationZDegrees: number;
      flipX: boolean;
      scalePolicy: AssetScalePolicy;
      scaleX: number;
      scaleY: number;
      scaleZ: number;
      yOffsetFeet: number;
      wallDecorMode: WallDecorMode;
      wallSide: 'N' | 'S' | 'E' | 'W' | 'DIAG';
    }>
  ): PlacedAsset | null {
    const p = this.getById(id);
    if (!p) return null;

    if (patch.tileX !== undefined) p.tileX = patch.tileX;
    if (patch.tileZ !== undefined) p.tileZ = patch.tileZ;
    if (patch.rotationDegrees !== undefined) {
      p.rotationDegrees = normalizeAngleDegrees(patch.rotationDegrees);
    }
    if (patch.rotationXDegrees !== undefined) {
      p.rotationXDegrees = normalizeAngleDegrees(patch.rotationXDegrees);
    }
    if (patch.rotationZDegrees !== undefined) {
      p.rotationZDegrees = normalizeAngleDegrees(patch.rotationZDegrees);
    }
    if (patch.flipX !== undefined) {
      p.flipX = patch.flipX;
    }
    if (patch.scalePolicy !== undefined && patch.scalePolicy !== p.scalePolicy) {
      const scales = computeModelBaseScales(
        p.entry,
        { x: p.localSizeX, y: p.localSizeY, z: p.localSizeZ },
        patch.scalePolicy
      );
      p.baseScaleX = scales.x;
      p.baseScaleY = scales.y;
      p.baseScaleZ = scales.z;
      p.scalePolicy = patch.scalePolicy;
    }
    if (patch.scaleX !== undefined) p.scaleX = Math.max(0.1, Math.min(8, patch.scaleX));
    if (patch.scaleY !== undefined) p.scaleY = Math.max(0.1, Math.min(8, patch.scaleY));
    if (patch.scaleZ !== undefined) p.scaleZ = Math.max(0.1, Math.min(8, patch.scaleZ));
    if (patch.yOffsetFeet !== undefined) {
      p.yOffsetFeet = Math.max(MIN_PROP_OFFSET_FEET, Math.min(MAX_PROP_OFFSET_FEET, patch.yOffsetFeet));
    }
    if (patch.wallDecorMode !== undefined) p.wallDecorMode = patch.wallDecorMode;
    if (patch.wallSide !== undefined) p.wallSide = patch.wallSide;

    this.applyPlacedTransform(p);
    return p;
  }

  /**
   * Replaces a placed asset in-place with a different GLB while keeping its
   * exact tile position, rotation, Y offset, and (by default) scale multipliers.
   */
  async replacePlacedAsset(
    id: string,
    newEntry: WorldLabAssetEntry,
    preserveScaleMultipliers = true
  ): Promise<PlacedAsset | null> {
    const p = this.getById(id);
    if (!p) return null;

    const source = await this.loadSource(newEntry);
    const hasEmbedded = Object.keys(source.animations).length > 0;
    const nextModel = new Model3D({
      source,
      castShadow: true,
      receiveShadow: true,
      autoPlay: false,
      autoUpdate: false,
      label: `${newEntry.key}#${p.id}`,
    });
    const { materials: nextFlatMaterials, flameMaterials: nextFlameMaterials } =
      this.applyWorldLabFlatShading(nextModel, false);
    const metrics = this.measureModel(nextModel, newEntry, p.scalePolicy);

    this.disposePlacedResources(p);

    p.entry = newEntry;
    p.model = nextModel;
    p.flatMaterials = nextFlatMaterials;
    p.savedMaterialAlphas = nextFlatMaterials.map((m) => ({ alphaMode: m.alphaMode, alpha: m.alpha }));
    p.flameMaterials = nextFlameMaterials;
    p.shadowDisc = this.createShadowDisc(newEntry, p.layer);
    p.caveVoidMesh = p.caveVoidEnabled
      ? this.createCaveVoidForPlaced(newEntry, p.id, metrics.localSizeX, metrics.localSizeY, p.layer)
      : null;
    p.baseScaleX = metrics.baseScaleX;
    p.baseScaleY = metrics.baseScaleY;
    p.baseScaleZ = metrics.baseScaleZ;
    p.localMinY = metrics.localMinY;
    p.localCenterX = metrics.localCenterX;
    p.localCenterZ = metrics.localCenterZ;
    p.localSizeX = metrics.localSizeX;
    p.localSizeY = metrics.localSizeY;
    p.localSizeZ = metrics.localSizeZ;
    p.animKind = hasEmbedded ? 'gltf_clip' : classifyAmbientAnimation(newEntry);
    p.animPhase = stablePhase(p.id, newEntry.key);
    if (hasEmbedded) {
      this.startEmbeddedAnimations(nextModel, source, p.animPhase);
    }
    if (!preserveScaleMultipliers) {
      p.scaleX = 1;
      p.scaleY = 1;
      p.scaleZ = 1;
    }

    this.applyPlacedTransform(p);
    this.applySurfaceGhostToProp(p);
    this.applyVisionMaskToProp(p);
    this.rootForLayer(p.layer).addChild(nextModel);
    return p;
  }

  /** Batch-replaces every placed prop matching `oldKey` with `newEntry`. */
  async replaceAllOfKey(
    oldKey: string,
    newEntry: WorldLabAssetEntry,
    preserveScaleMultipliers = true
  ): Promise<number> {
    const targets = this.placed.filter((p) => p.entry.key === oldKey).map((p) => p.id);
    let count = 0;
    for (const id of targets) {
      const updated = await this.replacePlacedAsset(id, newEntry, preserveScaleMultipliers);
      if (updated) count++;
    }
    return count;
  }

  async duplicateAsset(id: string, offsetTilesX = 1, offsetTilesZ = 0): Promise<PlacedAsset | null> {
    const src = this.getById(id);
    if (!src) return null;
    const rot = getRotatedFootprint(src.entry, src.rotationDegrees);
    const stepX = offsetTilesX !== 0 ? Math.sign(offsetTilesX) * rot.widthTiles : 0;
    const stepZ = offsetTilesZ !== 0 ? Math.sign(offsetTilesZ) * rot.lengthTiles : 0;
    const nextX = Math.max(rot.widthTiles * 0.5, Math.min(this.grid.width - rot.widthTiles * 0.5, src.tileX + stepX));
    const nextZ = Math.max(rot.lengthTiles * 0.5, Math.min(this.grid.length - rot.lengthTiles * 0.5, src.tileZ + stepZ));
    return this.placeAsset(src.entry, nextX, nextZ, {
      layer: src.layer,
      rotationDegrees: src.rotationDegrees,
      rotationXDegrees: src.rotationXDegrees,
      rotationZDegrees: src.rotationZDegrees,
      flipX: src.flipX,
      scalePolicy: src.scalePolicy,
      scaleX: src.scaleX,
      scaleY: src.scaleY,
      scaleZ: src.scaleZ,
      yOffsetFeet: src.yOffsetFeet,
      wallDecorMode: src.wallDecorMode,
      wallSide: src.wallSide,
      caveVoid: src.caveVoidEnabled,
      roofLayer: src.roofLayer,
      decoration: src.decoration,
    });
  }

  getWorldRing(p: PlacedAsset): { x: number; y: number; z: number; radius: number } {
    const x = p.tileX * TILE_SIZE_METERS;
    const z = p.tileZ * TILE_SIZE_METERS;
    const y =
      this.gridForLayer(p.layer).sampleHeightAtTileCoord(p.tileX, p.tileZ) * METERS_PER_HEIGHT_UNIT +
      p.yOffsetFeet * METERS_PER_FOOT;
    const geomRadius = Math.hypot(
      p.localSizeX * p.baseScaleX * p.scaleX * 0.5,
      p.localSizeZ * p.baseScaleZ * p.scaleZ * 0.5
    );
    const footprintRadius =
      Math.hypot(p.entry.nominalWidthTiles * 0.5, p.entry.nominalLengthTiles * 0.5) * TILE_SIZE_METERS;
    const radius = Math.max(0.55, Math.max(geomRadius, footprintRadius * 0.9));
    return { x, y, z, radius };
  }

  getWorldGizmoAnchor(p: PlacedAsset): {
    x: number;
    y: number;
    z: number;
    radius: number;
    rotationXDegrees: number;
    rotationDegrees: number;
    rotationZDegrees: number;
  } {
    const bounds = this.getOrComputePropBounds(p);
    const offsetY = this.offsetYForLayer(p.layer);
    const x = (bounds.minX + bounds.maxX) * 0.5;
    const y = (bounds.minY + bounds.maxY) * 0.5 - offsetY;
    const z = (bounds.minZ + bounds.maxZ) * 0.5;
    const hx = (bounds.maxX - bounds.minX) * 0.5;
    const hy = (bounds.maxY - bounds.minY) * 0.5;
    const hz = (bounds.maxZ - bounds.minZ) * 0.5;
    const radius = Math.max(0.85, Math.min(5.0, Math.hypot(hx, hy, hz) * 0.95));
    return {
      x,
      y,
      z,
      radius,
      rotationXDegrees: p.rotationXDegrees,
      rotationDegrees: p.rotationDegrees,
      rotationZDegrees: p.rotationZDegrees,
    };
  }

  /** Re-seats placed assets onto updated terrain heights after sculpting. */
  reseatAllOnTerrain(layer?: MapLayerId): void {
    for (const p of this.placed) {
      if (layer && p.layer !== layer) continue;
      this.applyPlacedTransform(p);
    }
  }

  removeById(id: string): PlacedAsset | null {
    const idx = this.placed.findIndex((p) => p.id === id);
    if (idx < 0) return null;
    const [removed] = this.placed.splice(idx, 1);
    if (!removed) return null;
    this.disposePlacedResources(removed);
    this.invalidateWalkableSurfaceCache(removed.layer);
    this.invalidatePropSpatialHash(removed.layer);
    return removed;
  }

  removeLast(layer?: MapLayerId): PlacedAsset | null {
    if (!layer) {
      const last = this.placed.pop();
      if (!last) return null;
      this.disposePlacedResources(last);
      this.invalidateWalkableSurfaceCache(last.layer);
      this.invalidatePropSpatialHash(last.layer);
      return last;
    }
    for (let i = this.placed.length - 1; i >= 0; i--) {
      if (this.placed[i]!.layer === layer) {
        const [removed] = this.placed.splice(i, 1);
        if (removed) {
          this.disposePlacedResources(removed);
          this.invalidateWalkableSurfaceCache(removed.layer);
          this.invalidatePropSpatialHash(removed.layer);
        }
        return removed ?? null;
      }
    }
    return null;
  }

  removeNearest(tileX: number, tileZ: number, maxDistTiles = 1.25): PlacedAsset | null {
    const nearest = this.findNearest(tileX, tileZ, maxDistTiles);
    return nearest ? this.removeById(nearest.id) : null;
  }

  clearAll(layer?: MapLayerId): void {
    if (!layer) {
      for (const p of this.placed) {
        this.disposePlacedResources(p);
      }
      this.placed.length = 0;
      this.invalidateWalkableSurfaceCache();
      this.invalidatePropSpatialHash();
      return;
    }
    for (let i = this.placed.length - 1; i >= 0; i--) {
      const p = this.placed[i]!;
      if (p.layer === layer) {
        this.disposePlacedResources(p);
        this.placed.splice(i, 1);
      }
    }
    this.invalidateWalkableSurfaceCache(layer);
    this.invalidatePropSpatialHash(layer);
  }

  /** Swaps the underlying Surface & Interior TerrainGrids when creating or loading a map of any size. */
  setGrids(nextSurfaceGrid: TerrainGrid, nextInteriorGrid?: TerrainGrid): void {
    this.clearAll();
    this.hideGhostPreview();
    this.grid = nextSurfaceGrid;
    this.interiorGrid = nextInteriorGrid ?? nextSurfaceGrid;
  }

  /** Backward-compatible alias for swapping the surface TerrainGrid. */
  setGrid(nextGrid: TerrainGrid): void {
    this.setGrids(nextGrid, nextGrid);
  }

  private bakeTeleportCollision(p: PlacedAsset, remainingCoordinates: number): TeleportModelProxy | undefined {
    if (p.layer === 'interior' || p.decoration) return undefined;
    const b = computePlacedWorldBounds(this.gridForLayer(p.layer), p, this.offsetYForLayer(p.layer));
    const walkable = this.getWalkableSurfaceColliders(p.layer).some(c => c.id === p.id);
    const triangles = this.getOrExtractModelLocalTriangles(p);
    const m = p.model.getGlobalTransform(new Matrix4()).elements;
    let minX=b.minX/TILE_SIZE_METERS,maxX=b.maxX/TILE_SIZE_METERS;
    let minZ=b.minZ/TILE_SIZE_METERS,maxZ=b.maxZ/TILE_SIZE_METERS;
    let minFeet=b.minY/METERS_PER_FOOT,maxFeet=b.maxY/METERS_PER_FOOT;
    let meshTop=-Infinity;
    const complete = p.animKind === 'none' && !this.incompleteTriangleAssets.has(p.entry.glbUrl);
    const transformed = walkable && complete && triangles.length <= 180000 ? new Float64Array(triangles.length) : undefined;
    for (let i=0;i+2<triangles.length;i+=3) {
      const x=triangles[i]!,y=triangles[i+1]!,z=triangles[i+2]!;
      const px=(m[0]*x+m[4]!*y+m[8]!*z+m[12]!)/TILE_SIZE_METERS;
      const py=(m[1]!*x+m[5]!*y+m[9]!*z+m[13]!)/METERS_PER_FOOT;
      const pz=(m[2]!*x+m[6]!*y+m[10]!*z+m[14]!)/TILE_SIZE_METERS;
      if (![px,py,pz].every(Number.isFinite)) return undefined;
      minX=Math.min(minX,px);maxX=Math.max(maxX,px);minZ=Math.min(minZ,pz);maxZ=Math.max(maxZ,pz);
      minFeet=Math.min(minFeet,py);maxFeet=Math.max(maxFeet,py);meshTop=Math.max(meshTop,py);
      if (transformed) { transformed[i]=px;transformed[i+1]=py;transformed[i+2]=pz; }
    }
    // Use the real top only if the conservative model bound agrees. Thin
    // padded or non-rectangular models remain blockers, never invented floors.
    const support = transformed && Number.isFinite(meshTop)
      ? flatTopRectangles(transformed,meshTop) : [];
    const mesh = transformed && transformed.length >= 9 && transformed.length <= Math.min(MAX_MESH_COORDINATES,remainingCoordinates)
      ? Array.from(transformed, n => Math.round(n*100000)/100000) : undefined;
    return parseTeleportModelProxy({ minX,maxX,minZ,maxZ,minFeet,maxFeet,walkable,support,...(mesh?{mesh}:{}) });
  }

  serializePlacedProps(): SerializedProp[] {
    const round3 = (n: number): number => Math.round(n * 1000) / 1000;
    let remainingCoordinates=900000;
    return this.placed.map((p) => {
      const bx = round3((p.localSizeX * Math.abs(p.baseScaleX) * p.scaleX) / TILE_SIZE_METERS);
      const by = round3((p.localSizeY * Math.abs(p.baseScaleY) * p.scaleY) / TILE_SIZE_METERS);
      const bz = round3((p.localSizeZ * Math.abs(p.baseScaleZ) * p.scaleZ) / TILE_SIZE_METERS);
      const hasBounds = bx > 0 && by > 0 && bz > 0;
      const teleportCollision = this.bakeTeleportCollision(p,remainingCoordinates);
      remainingCoordinates-=teleportCollision?.mesh?.length??0;
      return {
        key: p.entry.key,
        ...(p.layer === 'interior' ? { layer: 'interior' as const } : {}),
        tileX: p.tileX,
        tileZ: p.tileZ,
        rotationDegrees: p.rotationDegrees,
        ...(p.rotationXDegrees !== 0 ? { rotationXDegrees: p.rotationXDegrees } : {}),
        ...(p.rotationZDegrees !== 0 ? { rotationZDegrees: p.rotationZDegrees } : {}),
        ...(p.flipX ? { flipX: true } : {}),
        scalePolicy: p.scalePolicy,
        scaleX: p.scaleX,
        scaleY: p.scaleY,
        scaleZ: p.scaleZ,
        yOffsetFeet: p.yOffsetFeet,
        ...(p.wallDecorMode ? { wallDecorMode: p.wallDecorMode } : {}),
        ...(p.wallSide ? { wallSide: p.wallSide } : {}),
        ...(p.caveVoidEnabled ? { caveVoid: true } : {}),
        ...(p.roofLayer ? { roofLayer: true } : {}),
        ...(p.decoration ? { decoration: true } : {}),
        ...(p.lightColor ? { lightColor: p.lightColor } : {}),
        ...(hasBounds ? { boundsTiles: [bx, by, bz] as [number, number, number] } : {}),
        ...(teleportCollision ? { teleportCollision } : {}),
      };
    });
  }

  /** Sets or clears a custom hex light color override (`#rrggbb`) on a placed light-emitting prop. */
  setPlacedLightColor(id: string, color: string | undefined): PlacedAsset | null {
    const p = this.placed.find((item) => item.id === id);
    if (!p) return null;
    if (color && /^#[0-9a-fA-F]{6}$/.test(color.trim())) {
      p.lightColor = color.trim().toLowerCase();
    } else {
      delete p.lightColor;
    }
    return p;
  }

  async loadSerializedProps(
    props: readonly SerializedProp[]
  ): Promise<{ loaded: number; missing: string[] }> {
    this.clearAll();
    const byKey = new Map<string, WorldLabAssetEntry>();
    for (const entry of this.catalog) {
      byKey.set(entry.key, entry);
    }

    let loaded = 0;
    const missing: string[] = [];
    for (let docPropIndex = 0; docPropIndex < props.length; docPropIndex++) {
      const item = props[docPropIndex];
      if (!item) continue;
      const entry = byKey.get(item.key);
      if (!entry) {
        if (!missing.includes(item.key)) missing.push(item.key);
        continue;
      }
      try {
        await this.placeAsset(entry, item.tileX, item.tileZ, {
          layer: item.layer ?? 'surface',
          docPropIndex,
          rotationDegrees: item.rotationDegrees,
          rotationXDegrees: item.rotationXDegrees,
          rotationZDegrees: item.rotationZDegrees,
          flipX: item.flipX,
          scalePolicy: item.scalePolicy,
          scaleX: item.scaleX,
          scaleY: item.scaleY,
          scaleZ: item.scaleZ,
          yOffsetFeet: item.yOffsetFeet,
          wallDecorMode: item.wallDecorMode,
          wallSide: item.wallSide,
          caveVoid: item.caveVoid,
          roofLayer: item.roofLayer,
          decoration: item.decoration,
          ...(item.lightColor ? { lightColor: item.lightColor } : {}),
        });
        loaded++;
      } catch {
        if (!missing.includes(item.key)) missing.push(item.key);
      }
    }
    return { loaded, missing };
  }

  destroy(): void {
    this.clearAll();
    this.destroyGhost();
    this.sourceCache.clear();
    this.localTrianglesCache.clear();
    this.shadowDiscGeo.destroy(true);
    this.shadowDiscMat.destroy();
    this.caveVoidMat.destroy();
  }
}
