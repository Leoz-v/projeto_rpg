import { Container3D, FlatMaterial, Material3D, Mesh3D } from '@pixi/3d';
import { Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { VOID_OVERLAY_ID } from '../../terrain/materials';
import { TerrainGrid } from '../../terrain/terrainGrid';
import { lightStrength3dScale } from '../lightingSystem';
import { LiquidRenderer } from '../liquidRenderer';
import { TerrainRenderer } from '../terrainRenderer';
import { createTokenArtworkMaterial } from '../tokenRenderer3d';
import { applyVisionMaskToMaterial, registerVisionLightTint, visionLighting3dBit } from '../visionShader3d';

describe('TerrainGrid overlay dirty tracking', () => {
  it('does not mark heightsDirty or cutoutsDirty for non-void paint and shade edits', () => {
    const grid = new TerrainGrid(16, 16);
    grid.clearOverlayGeometryDirty();

    expect(grid.setUnderlay(4, 4, 2)).toBe(true);
    expect(grid.setOverlay(4, 4, 101, 1, 0)).toBe(true);
    expect(grid.setVertexShade(4, 4, 0.5)).toBe(true);
    expect(grid.heightsDirty).toBe(false);
    expect(grid.cutoutsDirty).toBe(false);
  });

  it('marks heightsDirty on height changes and cutoutsDirty on hole or void-overlay edits', () => {
    const grid = new TerrainGrid(16, 16);
    grid.clearOverlayGeometryDirty();

    expect(grid.setHeight(3, 3, 64)).toBe(true);
    expect(grid.heightsDirty).toBe(true);
    expect(grid.cutoutsDirty).toBe(false);

    grid.clearOverlayGeometryDirty();
    expect(grid.setHole(2, 2, true)).toBe(true);
    expect(grid.heightsDirty).toBe(false);
    expect(grid.cutoutsDirty).toBe(true);

    grid.clearOverlayGeometryDirty();
    expect(grid.setOverlay(5, 5, VOID_OVERLAY_ID, 1, 0)).toBe(true);
    expect(grid.cutoutsDirty).toBe(true);

    grid.clearOverlayGeometryDirty();
    expect(grid.setOverlay(5, 5, 0, 0, 0)).toBe(true);
    expect(grid.cutoutsDirty).toBe(true);
  });
});

describe('TerrainRenderer dynamic overlay geometries and cleanup', () => {
  it('marks frequently rebuilt overlay geometries as dynamic and skips grid/skirt rebuilds on paint-only edits', () => {
    const grid = new TerrainGrid(16, 16);
    const terrainRoot = new Container3D();
    const overlayRoot = new Container3D();
    const renderer = new TerrainRenderer(grid, terrainRoot, overlayRoot);

    const gridMeshBefore = terrainRoot.children.find((c) => c.label === 'dnd_5ft_grid') as
      | { geometry: { dynamic: boolean } }
      | undefined;
    const skirtMeshBefore = terrainRoot.children.find((c) => c.label === 'diorama_skirt') as
      | { geometry: { dynamic: boolean } }
      | undefined;

    expect(gridMeshBefore?.geometry.dynamic).toBe(true);
    expect(skirtMeshBefore?.geometry.dynamic).toBe(true);

    const gridGeoRef = gridMeshBefore?.geometry;
    const skirtGeoRef = skirtMeshBefore?.geometry;

    // Paint-only edit should rebuild dirty chunks without recreating grid or skirt geometry.
    grid.setUnderlay(2, 2, 3);
    expect(renderer.syncDirtyChunks()).toBeGreaterThan(0);
    expect(gridMeshBefore?.geometry).toBe(gridGeoRef);
    expect(skirtMeshBefore?.geometry).toBe(skirtGeoRef);

    // Sculpting height should rebuild both grid and skirt geometry.
    grid.setHeight(2, 2, 128);
    expect(renderer.syncDirtyChunks()).toBeGreaterThan(0);
    expect(gridMeshBefore?.geometry).not.toBe(gridGeoRef);
    expect(skirtMeshBefore?.geometry).not.toBe(skirtGeoRef);

    // Brush preview, ruler, and selection ring geometries must stay out of GeometryAtlas (dynamic: true).
    renderer.setBrushPreview([{ x: 1, y: 0, z: 1, weight: 1, color: [1, 1, 1] }]);
    renderer.setRulerLine({ x: 0, y: 0, z: 0 }, { x: 3, y: 0, z: 3 });
    renderer.setSelectionRing({ x: 2, y: 0, z: 2, radius: 1 });

    for (const label of ['brush_preview', 'dnd_ruler', 'asset_selection_ring']) {
      const mesh = overlayRoot.children.find((c) => c.label === label) as
        | { geometry: { dynamic: boolean } }
        | undefined;
      expect(mesh?.geometry.dynamic).toBe(true);
    }

    renderer.destroy();
    expect(terrainRoot.children).toHaveLength(0);
    expect(overlayRoot.children).toHaveLength(0);
  });
});

describe('LiquidRenderer dynamic overlays and material disposal', () => {
  it('marks preview/overlay geometries as dynamic and destroys materials on removeSurface and destroy', () => {
    const grid = new TerrainGrid(16, 16);
    const surfaceRoot = new Container3D();
    const interiorRoot = new Container3D();
    const overlayRoot = new Container3D();
    const liquids = new LiquidRenderer(surfaceRoot, interiorRoot, overlayRoot, grid, grid);

    const added = liquids.addSurface({
      id: 'pond_1',
      layer: 'surface',
      preset: 'clear_water',
      x: 2,
      z: 2,
      width: 4,
      length: 4,
      levelFeet: -1,
    });

    liquids.setOverlayState({
      selected: added,
      connectedNeighbors: [],
      hoveredEdge: null,
      previewRect: { x: 2, z: 2, width: 4, length: 4, levelFeet: -1, colorHex: 0x35b8e8 },
      snapLines: [],
      layerOffsetY: 0,
    });

    for (const label of ['liquid_preview_quad', 'liquid_overlay_lines']) {
      const mesh = overlayRoot.children.find((c) => c.label === label) as
        | { geometry: { dynamic: boolean } }
        | undefined;
      expect(mesh?.geometry.dynamic).toBe(true);
    }

    expect(liquids.removeSurface(added.id)).toBe(true);
    expect(surfaceRoot.children).toHaveLength(0);

    liquids.destroy();
    expect(overlayRoot.children).toHaveLength(0);
  });
});

describe('World-space vision on liquids and token artwork', () => {
  it('binds the correct layer mask to new and existing liquids in both shading modes', () => {
    const grid = new TerrainGrid(8, 8);
    const surfaceRoot = new Container3D();
    const interiorRoot = new Container3D();
    const liquids = new LiquidRenderer(surfaceRoot, interiorRoot, new Container3D(), grid, grid);
    const surface = {
      id: 'water',
      layer: 'surface',
      preset: 'clear_water',
      x: 1,
      z: 1,
      width: 2,
      length: 2,
      levelFeet: 0,
      opacity: 0.5,
    } as const;
    liquids.addSurface(surface);
    liquids.setVisionMask('surface', Texture.WHITE, 12, 12, true, false);
    liquids.setVisionMask('interior', Texture.EMPTY, 12, 12, true, false);
    liquids.addSurface({ ...surface, id: 'interior_water', layer: 'interior' });

    const surfaceMesh = surfaceRoot.children[0];
    const interiorMesh = interiorRoot.children[0];
    if (!(surfaceMesh instanceof Mesh3D) || !(interiorMesh instanceof Mesh3D)) {
      throw new Error('Expected liquid meshes');
    }
    for (const mode of ['pbr_shadows', 'worldlab_flat'] as const) {
      liquids.setShadingMode(mode);
      expect(surfaceMesh.material.extraBits).toContain(visionLighting3dBit);
      expect(surfaceMesh.material.textures).toHaveProperty('visionMask', Texture.WHITE);
      expect(interiorMesh.material.textures).toHaveProperty('visionMask', Texture.EMPTY);
      expect(surfaceMesh.material.data).toHaveProperty('uVisionBounds', new Float32Array([12, 12, 1, 0]));
      const material = surfaceMesh.material;
      if (!(material instanceof FlatMaterial) && !(material instanceof Material3D)) {
        throw new Error('Expected liquid material');
      }
      expect(material.alpha).toBeCloseTo(0.5);
    }
    liquids.updateSurface('water', { layer: 'interior' });
    expect(surfaceMesh.material.textures).toHaveProperty('visionMask', Texture.EMPTY);
    liquids.destroy();
  });

  it('keeps token artwork transparent and binds the shared vision shader', () => {
    const material = createTokenArtworkMaterial(Texture.WHITE);
    applyVisionMaskToMaterial(material, Texture.EMPTY, 12, 9, true, false);
    expect(material.extraBits).toContain(visionLighting3dBit);
    expect(material.alphaMode).toBe('blend');
    expect(material.textures).toHaveProperty('visionMask', Texture.EMPTY);
    expect(material.data).toHaveProperty('uVisionBounds', new Float32Array([12, 9, 1, 0]));
    material.destroy();
  });
});

describe('3D light strength', () => {
  it('preserves default brightness, allows zero and increases intensity above default', () => {
    expect(lightStrength3dScale()).toBe(1);
    expect(lightStrength3dScale(3.1)).toBe(1);
    expect(lightStrength3dScale(0)).toBe(0);
    expect(lightStrength3dScale(25)).toBeGreaterThan(1);
    expect(lightStrength3dScale(100)).toBeGreaterThan(lightStrength3dScale(25));
  });

  it('binds layer tint to flat materials but not physically lit materials', () => {
    const flat = new FlatMaterial({ extraBits: [visionLighting3dBit] });
    const pbr = new Material3D({ extraBits: [visionLighting3dBit] });
    const vision = new Texture({ source: Texture.WHITE.source });
    registerVisionLightTint(vision, Texture.WHITE);
    applyVisionMaskToMaterial(flat, vision, 12, 9, true, false);
    applyVisionMaskToMaterial(pbr, vision, 12, 9, true, false);
    expect(flat.textures).toHaveProperty('lightTint', Texture.WHITE);
    expect(pbr.textures).toHaveProperty('lightTint', Texture.EMPTY);
    flat.destroy();
    pbr.destroy();
    vision.destroy();
  });
});
