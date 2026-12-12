import { describe, expect, it, vi } from 'vitest';
import { createSceneGeometryCache } from './scene-geometry';

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);

function document(height: number) {
  return {
    terrain: { width: 1, length: 1, heights: [height, height, height, height], holes: [0] },
    props: [{ key: 'standing_torch', tileX: 0, tileZ: 0 }],
  };
}

describe('session scene geometry cache', () => {
  it('shares derived geometry by hash and loads a replacement hash only once', () => {
    const readAsset = vi.fn((sha: string) => Buffer.from(JSON.stringify(document(sha === A ? 0 : 128))));
    const cache = createSceneGeometryCache({ readAsset });
    const first = cache.sceneFor({ scene3d: A });
    expect(first.heightfield?.heights).toEqual([0, 0, 0, 0]);
    expect(first.bakedPropLights).toHaveLength(1);
    expect(cache.sceneFor({ scene3d: A })).toBe(first);

    const replacement = cache.sceneFor({ scene3d: B });
    expect(replacement.heightfield?.heights).toEqual([128, 128, 128, 128]);
    expect(cache.sceneFor({ scene3d: B })).toBe(replacement);
    expect(cache.sceneFor({ scene3d: A })).toBe(first);
    expect(readAsset.mock.calls).toEqual([[A], [B]]);

    const otherSession = createSceneGeometryCache({ readAsset });
    expect(otherSession.sceneFor({ scene3d: A })).not.toBe(first);
    expect(readAsset).toHaveBeenCalledTimes(3);
  });

  it('reuses a document already parsed during map creation and skips 2D maps', () => {
    const readAsset = vi.fn(() => Buffer.from('{}'));
    const cache = createSceneGeometryCache({ readAsset });
    expect(cache.sceneFor({ scene3d: null }).heightfield).toBeNull();
    cache.prime(A, document(128));
    const first = cache.sceneFor({ scene3d: A });
    cache.prime(A, document(0));
    expect(cache.sceneFor({ scene3d: A })).toBe(first);
    expect(first.heightfield?.heights[0]).toBe(128);
    expect(readAsset).not.toHaveBeenCalled();
  });

  it('retries missing assets but does not repeatedly parse malformed immutable JSON', () => {
    const readAsset = vi.fn<(sha: string) => Buffer | undefined>()
      .mockReturnValueOnce(undefined)
      .mockReturnValueOnce(Buffer.from(JSON.stringify(document(0))))
      .mockReturnValueOnce(Buffer.from('{'));
    const cache = createSceneGeometryCache({ readAsset });
    expect(cache.sceneFor({ scene3d: A }).heightfield).toBeNull();
    expect(cache.sceneFor({ scene3d: A }).heightfield).not.toBeNull();
    expect(cache.sceneFor({ scene3d: B })).toEqual({ heightfield: null, bakedPropLights: [] });
    expect(cache.sceneFor({ scene3d: B })).toEqual({ heightfield: null, bakedPropLights: [] });
    expect(readAsset.mock.calls).toEqual([[A], [A], [B]]);
  });
});
