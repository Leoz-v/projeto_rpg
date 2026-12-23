import { Container3D, DirectionalLight, FlatMaterial, Material3D, Mesh3D } from '@pixi/3d';
import { Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { VOID_OVERLAY_ID } from '../../terrain/materials';
import { TerrainGrid } from '../../terrain/terrainGrid';
import { LightingManager, lightStrength3dScale } from '../lightingSystem';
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
  it('renders the 5ft grid in shader, skips skirt rebuilds on non-border/non-minH edits, and reuses dynamic overlay buffers', () => {
    const grid = new TerrainGrid(16, 16);
    const terrainRoot = new Container3D();
    const overlayRoot = new Container3D();
    const renderer = new TerrainRenderer(grid, terrainRoot, overlayRoot);

    // 5ft grid is now rendered in worldlabTerrainBit via fwidth(vPosition.xz), not a CPU line-list mesh.
    expect(terrainRoot.children.find((c) => c.label === 'dnd_5ft_grid')).toBeUndefined();

    const skirtMeshBefore = terrainRoot.children.find((c) => c.label === 'diorama_skirt') as
      | { geometry: { dynamic: boolean } }
      | undefined;
    expect(skirtMeshBefore?.geometry.dynamic).toBe(true);
    const skirtGeoRef = skirtMeshBefore?.geometry;

    // Paint-only edit should rebuild dirty chunks without recreating skirt geometry.
    grid.setUnderlay(2, 2, 3);
    expect(renderer.syncDirtyChunks()).toBeGreaterThan(0);
    expect(skirtMeshBefore?.geometry).toBe(skirtGeoRef);

    // Raising an interior vertex above minH should NOT rebuild the skirt.
    grid.setHeight(2, 2, 128);
    expect(renderer.syncDirtyChunks()).toBeGreaterThan(0);
    expect(skirtMeshBefore?.geometry).toBe(skirtGeoRef);

    // Lowering below global minH or editing a border vertex MUST rebuild the skirt.
    grid.setHeight(0, 2, 64);
    expect(renderer.syncDirtyChunks()).toBeGreaterThan(0);
    expect(skirtMeshBefore?.geometry).not.toBe(skirtGeoRef);

    const skirtGeoAfterBorder = skirtMeshBefore?.geometry;
    grid.setHeight(4, 4, -128);
    expect(renderer.syncDirtyChunks()).toBeGreaterThan(0);
    expect(skirtMeshBefore?.geometry).not.toBe(skirtGeoAfterBorder);

    // Brush preview, ruler, and selection ring must be dynamic AND reuse their Geometry3D across updates.
    renderer.setBrushPreview([{ x: 1, y: 0, z: 1, weight: 1, color: [1, 1, 1] }]);
    renderer.setRulerLine({ x: 0, y: 0, z: 0 }, { x: 3, y: 0, z: 3 });
    renderer.setSelectionRing({ x: 2, y: 0, z: 2, radius: 1 });

    const initialGeos = new Map<string, unknown>();
    for (const label of ['brush_preview', 'dnd_ruler', 'asset_selection_ring']) {
      const mesh = overlayRoot.children.find((c) => c.label === label) as
        | { geometry: { dynamic: boolean } }
        | undefined;
      expect(mesh?.geometry.dynamic).toBe(true);
      initialGeos.set(label, mesh?.geometry);
    }

    renderer.setBrushPreview([{ x: 2, y: 0, z: 2, weight: 0.8, color: [0, 1, 1] }]);
    renderer.setRulerLine({ x: 1, y: 0, z: 1 }, { x: 5, y: 0, z: 4 });
    renderer.setSelectionRing({ x: 4, y: 0, z: 4, radius: 1.5 });

    for (const label of ['brush_preview', 'dnd_ruler', 'asset_selection_ring']) {
      const mesh = overlayRoot.children.find((c) => c.label === label) as
        | { geometry: unknown }
        | undefined;
      expect(mesh?.geometry).toBe(initialGeos.get(label));
    }

    renderer.destroy();
    expect(terrainRoot.children).toHaveLength(0);
    expect(overlayRoot.children).toHaveLength(0);
  });
});

describe('LiquidRenderer dynamic overlays and material disposal', () => {
  it('reuses dynamic preview/overlay geometries across updates and destroys materials on removeSurface and destroy', () => {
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

    const initialGeos = new Map<string, unknown>();
    for (const label of ['liquid_preview_quad', 'liquid_overlay_lines']) {
      const mesh = overlayRoot.children.find((c) => c.label === label) as
        | { geometry: { dynamic: boolean } }
        | undefined;
      expect(mesh?.geometry.dynamic).toBe(true);
      initialGeos.set(label, mesh?.geometry);
    }

    liquids.setOverlayState({
      selected: added,
      connectedNeighbors: [],
      hoveredEdge: 'E',
      previewRect: { x: 3, z: 3, width: 5, length: 4, levelFeet: -0.5, colorHex: 0x35b8e8 },
      snapLines: [],
      layerOffsetY: 0,
    });

    for (const label of ['liquid_preview_quad', 'liquid_overlay_lines']) {
      const mesh = overlayRoot.children.find((c) => c.label === label) as
        | { geometry: unknown }
        | undefined;
      expect(mesh?.geometry).toBe(initialGeos.get(label));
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

  it('shares a single unit SphereGeometry across light gizmos and darkness spheres', () => {
    const grid = new TerrainGrid(16, 16);
    const lightsRoot = new Container3D();
    const sun = new DirectionalLight({ intensity: 2 });
    const manager = new LightingManager(
      {
        sun,
        skybox: { applyLightingSettings: () => undefined },
        setEnvironmentAndAtmosphere: () => undefined,
        fitSunShadows: () => undefined,
      },
      lightsRoot,
    );
    manager.setEditorGizmosEnabled(true);
    const l1 = manager.addCustomLight({
      name: 'Torch A',
      layer: 'surface',
      tileX: 2,
      tileZ: 2,
      elevationFeet: 5,
      color: '#ff9442',
      intensity: 14,
      brightFeet: 20,
      dimFeet: 20,
      flicker: false,
    });
    manager.addCustomLight({
      name: 'Torch B',
      layer: 'surface',
      tileX: 6,
      tileZ: 6,
      elevationFeet: 5,
      color: '#44aaff',
      intensity: 14,
      brightFeet: 20,
      dimFeet: 20,
      flicker: false,
    });
    manager.setSelectedCustomLightId(l1.id);

    manager.syncLightSources(grid, [], 0, {
      layer: 'surface',
      runtimeLights: [
        {
          id: 'dark_1',
          source: 'runtime',
          kind: 'darkness',
          x: 4,
          y: 4,
          layer: 'surface',
          elevationFeet: 5,
          brightFeet: 0,
          dimFeet: 0,
          darknessFeet: 15,
          spellLevel: 2,
          angleDeg: 360,
          directionDeg: 0,
          color: '#000000',
          flicker: false,
        },
      ],
      showDarknessSpheres: true,
    });

    const sphereMeshes = lightsRoot.children.filter((c): c is Mesh3D => c instanceof Mesh3D);
    expect(sphereMeshes.length).toBe(4); // 2 bulbs + 1 halo + 1 darkness sphere
    const sharedGeo = sphereMeshes[0]!.geometry;
    for (const m of sphereMeshes) {
      expect(m.geometry).toBe(sharedGeo);
    }

    // Re-syncing must keep reusing the exact same shared SphereGeometry instance
    manager.syncLightSources(grid, [], 0, { layer: 'surface' });
    const sphereMeshes2 = lightsRoot.children.filter((c): c is Mesh3D => c instanceof Mesh3D);
    expect(sphereMeshes2.length).toBe(3);
    for (const m of sphereMeshes2) {
      expect(m.geometry).toBe(sharedGeo);
    }

    manager.destroy();
    expect(lightsRoot.children).toHaveLength(0);
  });
});
