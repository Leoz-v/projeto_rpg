import {
  extractHeightfieldFromMapDoc,
  extractPropLightsFrom3dMapDocument,
  type ExtractedPropLight,
  type GameMap,
  type TerrainHeightfield,
} from '../../shared/protocol';
import type { SessionDeps } from './context';
import { extractTeleportModels, type TeleportModelProxy } from '../../shared/teleport-model-geometry';

/** Geometria estática da cena; paredes e portas editáveis continuam no estado do mapa. */
export interface Scene3dGeometry {
  readonly heightfield: TerrainHeightfield | null;
  readonly bakedPropLights: readonly ExtractedPropLight[];
  readonly terrainTeleportSupported?: true;
  readonly teleportModels?: readonly TeleportModelProxy[];
}

const EMPTY_SCENE: Scene3dGeometry = { heightfield: null, bakedPropLights: [] };

export interface SceneGeometryCache {
  sceneFor(map: Pick<GameMap, 'scene3d'>): Scene3dGeometry;
  prime(sha: string, doc: unknown): void;
}

/** Cache por sessão e SHA-256. Não guarda os bytes nem o documento inteiro. */
export function createSceneGeometryCache(deps: Pick<SessionDeps, 'readAsset'>): SceneGeometryCache {
  const cache = new Map<string, Scene3dGeometry>();

  const prime = (sha: string, doc: unknown): void => {
    if (cache.has(sha)) return;
    try {
      const teleportModels = extractTeleportModels(doc);
      cache.set(sha, {
        heightfield: extractHeightfieldFromMapDoc(doc),
        bakedPropLights: extractPropLightsFrom3dMapDocument(doc),
        ...(teleportModels !== undefined ? { terrainTeleportSupported: true as const, teleportModels } : {}),
      });
    } catch {
      cache.set(sha, EMPTY_SCENE);
    }
  };

  const sceneFor = (map: Pick<GameMap, 'scene3d'>): Scene3dGeometry => {
    const sha = map.scene3d;
    if (sha === null) return EMPTY_SCENE;
    const cached = cache.get(sha);
    if (cached) return cached;
    const bytes = deps.readAsset?.(sha);
    // Um asset ausente pode chegar depois; não guardar uma ausência definitiva.
    if (!bytes) return EMPTY_SCENE;
    try {
      prime(sha, JSON.parse(bytes.toString('utf8')) as unknown);
    } catch {
      cache.set(sha, EMPTY_SCENE);
    }
    return cache.get(sha) ?? EMPTY_SCENE;
  };

  return { sceneFor, prime };
}
