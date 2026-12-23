/**
 * Lazy offscreen 3D thumbnail renderer for Local GLB Library entries.
 *
 * Uses a single tiny offscreen PixiJS WebGL Application (112x112) shared across
 * sequential renders, with a module-level dataURL cache so previews persist across
 * inspector re-renders and tool switches without re-rendering WebGL frames.
 */

import './loaders/registerModelLoaders';
import {
  Container3D,
  DirectionalLight,
  Material3D,
  Model3D,
  View3D,
  type BaseMaterial3D,
  type Scene3DSource,
} from '@pixi/3d';
import { Application, Assets, Texture } from 'pixi.js';
import type { WorldLabAssetEntry } from './assetManager';
import {
  normalizeSceneSourceWinding,
  resolveUnlitEmissiveFallbackColor,
} from './meshWinding';

export const THUMBNAIL_SIZE_PX = 112;
const THUMBNAIL_FOV_DEG = 36;
const THUMBNAIL_AZIMUTH_RAD = (38 * Math.PI) / 180;
const THUMBNAIL_ELEVATION_RAD = (25 * Math.PI) / 180;

export interface ThumbnailFraming {
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly offsetZ: number;
  readonly camX: number;
  readonly camY: number;
  readonly camZ: number;
}

export function computeThumbnailFraming(
  size: { readonly x: number; readonly y: number; readonly z: number },
  center: { readonly x: number; readonly y: number; readonly z: number }
): ThumbnailFraming {
  const sx = Number.isFinite(size.x) ? Math.max(size.x, 0.01) : 1;
  const sy = Number.isFinite(size.y) ? Math.max(size.y, 0.01) : 1;
  const sz = Number.isFinite(size.z) ? Math.max(size.z, 0.01) : 1;
  const cx = Number.isFinite(center.x) ? center.x : 0;
  const cy = Number.isFinite(center.y) ? center.y : 0;
  const cz = Number.isFinite(center.z) ? center.z : 0;

  const maxDim = Math.max(sx, sy, sz);
  const scale = 1 / maxDim;

  const hx = (sx * scale) / 2;
  const hy = (sy * scale) / 2;
  const hz = (sz * scale) / 2;
  const radius = Math.sqrt(hx * hx + hy * hy + hz * hz);

  const halfFovRad = (THUMBNAIL_FOV_DEG * Math.PI) / 360;
  const dist = (radius / Math.sin(halfFovRad)) * 1.1;

  const cosElev = Math.cos(THUMBNAIL_ELEVATION_RAD);
  const camX = cosElev * Math.sin(THUMBNAIL_AZIMUTH_RAD) * dist;
  const camY = Math.sin(THUMBNAIL_ELEVATION_RAD) * dist;
  const camZ = cosElev * Math.cos(THUMBNAIL_AZIMUTH_RAD) * dist;

  return {
    scale,
    offsetX: -cx * scale,
    offsetY: -cy * scale,
    offsetZ: -cz * scale,
    camX,
    camY,
    camZ,
  };
}

function cloneThumbnailMaterial(mat: BaseMaterial3D): BaseMaterial3D {
  const baseTex = mat.textures.baseColor;
  const hasBaseTex = baseTex !== undefined && baseTex !== Texture.WHITE;
  const isAlphaFoliage = hasBaseTex && (mat.alphaMode === 'blend' || mat.alphaMode === 'mask');
  const label = mat.label ?? '';
  const isFlameMat = /\b(flame|fire|ember|embers)\b/i.test(label);

  if (mat instanceof Material3D) {
    const hasBlackBase = !hasBaseTex && mat.baseColor === 0x000000;
    const hasEmissive =
      mat.emissive !== undefined && mat.emissive.color !== 0x000000 && mat.emissive.strength > 0;
    const fallbackStone = hasBlackBase && hasEmissive ? resolveUnlitEmissiveFallbackColor(label) : null;

    return mat.clone({
      flatShading: true,
      roughness: 0.96,
      metallic: 0.0,
      doubleSided: isAlphaFoliage ? true : false,
      ...(isAlphaFoliage
        ? { alphaMode: 'mask', alphaCutoff: Math.max(0.45, mat.alphaCutoff || 0.45) }
        : {}),
      ...(fallbackStone !== null
        ? { baseColor: fallbackStone, emissive: { color: 0x000000, strength: 0 } }
        : isFlameMat
          ? { emissive: { color: mat.baseColor || 0xff7b1c, strength: 1.6 } }
          : {}),
    });
  }

  return mat.clone({
    flatShading: true,
    doubleSided: isAlphaFoliage ? true : false,
    ...(isAlphaFoliage
      ? { alphaMode: 'mask', alphaCutoff: Math.max(0.45, mat.alphaCutoff || 0.45) }
      : {}),
  });
}

/** Module-level thumbnail cache (entry.key -> dataURL) persisted across UI re-mounts. */
const thumbnailCache = new Map<string, string>();
const failedThumbnailKeys = new Set<string>();

interface QueueItem {
  readonly entry: WorldLabAssetEntry;
  readonly onReady: (key: string, dataUrl: string | null) => void;
}

export class AssetThumbnailRenderer {
  private app: Application | null = null;
  private view: View3D | null = null;
  private stageRoot: Container3D | null = null;
  private initPromise: Promise<boolean> | null = null;
  private destroyed = false;

  private readonly queue: QueueItem[] = [];
  private readonly queuedKeys = new Set<string>();
  private readonly listeners = new Map<string, Set<(key: string, dataUrl: string | null) => void>>();
  private processing = false;

  getCached(key: string): string | null {
    return thumbnailCache.get(key) ?? null;
  }

  hasFailed(key: string): boolean {
    return failedThumbnailKeys.has(key);
  }

  request(
    entry: WorldLabAssetEntry,
    onReady: (key: string, dataUrl: string | null) => void,
    priority = false
  ): void {
    if (this.destroyed) return;
    const cached = thumbnailCache.get(entry.key);
    if (cached) {
      onReady(entry.key, cached);
      return;
    }
    if (failedThumbnailKeys.has(entry.key)) {
      onReady(entry.key, null);
      return;
    }

    let subs = this.listeners.get(entry.key);
    if (!subs) {
      subs = new Set();
      this.listeners.set(entry.key, subs);
    }
    subs.add(onReady);

    if (this.queuedKeys.has(entry.key)) {
      if (priority) {
        const idx = this.queue.findIndex((item) => item.entry.key === entry.key);
        if (idx > 0) {
          const [item] = this.queue.splice(idx, 1);
          if (item) this.queue.unshift(item);
        }
      }
      return;
    }

    this.queuedKeys.add(entry.key);
    const item: QueueItem = { entry, onReady };
    if (priority) {
      this.queue.unshift(item);
    } else {
      this.queue.push(item);
    }

    if (!this.processing) {
      void this.drainQueue();
    }
  }

  clearPending(): void {
    this.queue.length = 0;
    this.queuedKeys.clear();
    this.listeners.clear();
  }

  destroy(): void {
    this.destroyed = true;
    this.clearPending();
    if (this.app) {
      try {
        this.app.ticker.stop();
        this.app.destroy({ removeView: true, releaseGlobalResources: false }, { children: true });
      } catch {
        // Ignore cleanup errors on lost WebGL context
      }
      this.app = null;
      this.view = null;
      this.stageRoot = null;
    }
    this.initPromise = null;
  }

  private async ensureRenderer(): Promise<boolean> {
    if (this.destroyed) return false;
    if (this.app && this.view && this.stageRoot) return true;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        const app = new Application();
        await app.init({
          width: THUMBNAIL_SIZE_PX,
          height: THUMBNAIL_SIZE_PX,
          resolution: 1,
          backgroundColor: 0x0d1320,
          antialias: true,
          preference: 'webgl',
          preserveDrawingBuffer: true,
          autoStart: false,
        });
        app.ticker.stop();
        if (this.destroyed) {
          app.destroy({ removeView: true, releaseGlobalResources: false }, { children: true });
          return false;
        }

        const view = new View3D({
          width: THUMBNAIL_SIZE_PX,
          height: THUMBNAIL_SIZE_PX,
          autoResize: false,
          shadowQuality: 'low',
          toneMapping: 'none',
          environment: {
            skyColor: 0xdbeaff,
            groundColor: 0x453d34,
            intensity: 0.95,
          },
        });
        view.fog = null;
        view.camera.mode = 'perspective';
        view.camera.fov = THUMBNAIL_FOV_DEG;
        view.camera.near = 0.05;
        view.camera.far = 50;
        app.stage.addChild(view);

        const keyLight = new DirectionalLight({
          color: 0xfff6e8,
          intensity: 2.3,
          castShadow: false,
        });
        keyLight.position.set(4, 6, 5);
        keyLight.lookAt({ x: 0, y: 0, z: 0 });
        view.root.addChild(keyLight);

        const rimLight = new DirectionalLight({
          color: 0x8cb8ff,
          intensity: 0.85,
          castShadow: false,
        });
        rimLight.position.set(-4, 3, -4);
        rimLight.lookAt({ x: 0, y: 0, z: 0 });
        view.root.addChild(rimLight);

        const stageRoot = new Container3D({ label: 'thumbStageRoot' });
        view.root.addChild(stageRoot);

        this.app = app;
        this.view = view;
        this.stageRoot = stageRoot;
        return true;
      } catch {
        return false;
      }
    })();

    return this.initPromise;
  }

  private isDestroyed(): boolean {
    return this.destroyed;
  }

  private async drainQueue(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    try {
      while (!this.isDestroyed() && this.queue.length > 0) {
        const next = this.queue.shift();
        if (!next) continue;
        const { entry } = next;
        this.queuedKeys.delete(entry.key);

        let dataUrl: string | null = thumbnailCache.get(entry.key) ?? null;
        if (!dataUrl && !failedThumbnailKeys.has(entry.key)) {
          dataUrl = await this.renderSingle(entry);
          if (dataUrl) {
            thumbnailCache.set(entry.key, dataUrl);
          } else if (!this.isDestroyed()) {
            failedThumbnailKeys.add(entry.key);
          }
        }

        const subs = this.listeners.get(entry.key);
        this.listeners.delete(entry.key);
        if (subs && !this.isDestroyed()) {
          for (const cb of subs) {
            cb(entry.key, dataUrl);
          }
        }

        // Yield between thumbnails so the main 3D viewport stays responsive.
        await new Promise<void>((resolve) => {
          window.setTimeout(resolve, 8);
        });
      }
    } finally {
      this.processing = false;
    }
  }

  private async renderSingle(entry: WorldLabAssetEntry): Promise<string | null> {
    const ready = await this.ensureRenderer();
    if (!ready || !this.app || !this.view || !this.stageRoot || this.isDestroyed()) {
      return null;
    }
    const app = this.app;
    const view = this.view;
    const stageRoot = this.stageRoot;

    let model: Model3D | null = null;
    const clonedMaterials: BaseMaterial3D[] = [];
    try {
      const source = await Assets.load<Scene3DSource>(entry.glbUrl);
      if (this.isDestroyed()) return null;
      normalizeSceneSourceWinding(source);

      model = new Model3D({
        source,
        label: `thumb_${entry.key}`,
        castShadow: false,
        receiveShadow: false,
      });
      model.materials = (mat) => {
        const copy = cloneThumbnailMaterial(mat);
        clonedMaterials.push(copy);
        return copy;
      };

      const bounds = model.getLocalBounds();
      const framing = computeThumbnailFraming(bounds.getSize(), bounds.getCenter());

      model.scale.set(framing.scale, framing.scale, framing.scale);
      model.position.set(framing.offsetX, framing.offsetY, framing.offsetZ);
      stageRoot.addChild(model);

      view.camera.position.set(framing.camX, framing.camY, framing.camZ);
      view.camera.lookAt({ x: 0, y: 0, z: 0 });

      app.renderer.render(app.stage);
      app.renderer.render(app.stage);

      const canvas = app.canvas;
      const webp = canvas.toDataURL('image/webp', 0.84);
      if (webp.startsWith('data:image/')) {
        return webp;
      }
      return canvas.toDataURL('image/png');
    } catch {
      return null;
    } finally {
      if (model) {
        if (!this.isDestroyed()) {
          stageRoot.removeChild(model);
        }
        model.destroy({ children: true });
      }
      for (const m of clonedMaterials) {
        m.destroy();
      }
    }
  }
}
