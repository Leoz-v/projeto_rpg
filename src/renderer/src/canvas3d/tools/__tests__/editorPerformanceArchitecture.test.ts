import { describe, expect, it } from 'vitest';
import { DEFAULT_LIGHTING, rs2BlendColor, rs2BlendComponents } from '../../terrain/colorVariation';
import { RS2_BLEND_MAX_OFFSET, RS2_BLEND_MIN_OFFSET, TILE_SIZE_METERS } from '../../terrain/constants';
import { getMaterial, isSoftBlend } from '../../terrain/materials';
import { buildChunkMesh, getUnderlayBlendTable, UnderlayBlendTable } from '../../terrain/meshBuilder';
import { intersectAabb, pickTerrain, type Ray3 } from '../../terrain/raycast';
import { TerrainGrid, TILE_AUTO_UNDERLAY_OVERRIDE } from '../../terrain/terrainGrid';
import {
  createTerrainTransactionCommand,
  EditorHistory,
  TerrainStrokeRecorder,
} from '../history';

describe('EditorHistory (unified command stack + savedRevisionId)', () => {
  it('tracks isDirty accurately across undo, redo, save checkpoints, and branching edits', async () => {
    const history = new EditorHistory();
    let value = 0;
    const makeCmd = (from: number, to: number, label: string) => ({
      label,
      undo: () => {
        value = from;
      },
      redo: () => {
        value = to;
      },
    });

    expect(history.isDirty).toBe(false);
    expect(value).toBe(0);

    value = 1;
    history.push(makeCmd(0, 1, 'step 1'));
    expect(value).toBe(1);
    expect(history.isDirty).toBe(true);

    history.markSaved();
    expect(history.isDirty).toBe(false);

    value = 2;
    history.push(makeCmd(1, 2, 'step 2'));
    expect(value).toBe(2);
    expect(history.isDirty).toBe(true);

    await history.undo();
    expect(value).toBe(1);
    expect(history.isDirty).toBe(false);

    await history.undo();
    expect(value).toBe(0);
    expect(history.isDirty).toBe(true);

    await history.redo();
    expect(value).toBe(1);
    expect(history.isDirty).toBe(false);

    // Branching from revision 0 creates a new revision ID so undoing back does not match saved revision 1
    await history.undo();
    value = 99;
    history.push(makeCmd(0, 99, 'branch'));
    expect(value).toBe(99);
    expect(history.isDirty).toBe(true);

    await history.undo();
    expect(value).toBe(0);
    expect(history.isDirty).toBe(true);
  });

  it('coalesces rapid edits with matching mergeKey without merging across a saved checkpoint', async () => {
    const history = new EditorHistory();
    let depth = 12;

    const pushDepth = (from: number, to: number, now: number) => {
      depth = to;
      history.push(
        {
          label: 'Depth',
          mergeKey: 'interiorDepthFeet',
          undo: () => {
            depth = from;
          },
          redo: () => {
            depth = to;
          },
        },
        { now, coalesceWindowMs: 600 }
      );
    };

    pushDepth(12, 15, 1000);
    pushDepth(15, 18, 1200);
    pushDepth(18, 22, 1400);
    expect(history.undoCount).toBe(1);
    expect(depth).toBe(22);

    // Save at 22, then drag again immediately — must NOT coalesce into the saved revision!
    history.markSaved();
    expect(history.isDirty).toBe(false);

    pushDepth(22, 26, 1500);
    expect(history.undoCount).toBe(2);
    expect(history.isDirty).toBe(true);

    await history.undo();
    expect(depth).toBe(22);
    expect(history.isDirty).toBe(false);

    await history.undo();
    expect(depth).toBe(12);
    expect(history.isDirty).toBe(true);
  });

  it('supports async commands and preserves baseRevisionId on ring-buffer eviction', async () => {
    const history = new EditorHistory(2);
    const props = new Set<string>();

    const place = (id: string) => {
      props.add(id);
      history.push({
        label: `Place ${id}`,
        undo: async () => {
          await Promise.resolve();
          props.delete(id);
        },
        redo: async () => {
          await Promise.resolve();
          props.add(id);
        },
      });
    };

    place('p1');
    place('p2');
    place('p3'); // evicts p1 -> baseRevisionId advances past savedRevisionId (0)

    expect(history.undoCount).toBe(2);
    await history.undo();
    await history.undo();
    expect(Array.from(props)).toEqual(['p1']);
    expect(history.isDirty).toBe(true);
  });

  it('wraps TerrainStrokeRecorder deltas into unified EditorHistory commands', async () => {
    const grid = new TerrainGrid(16, 16);
    const history = new EditorHistory();
    const rec = new TerrainStrokeRecorder(grid, 'Sculpt + Hole');
    grid.setHeight(4, 4, 128);
    grid.setHole(3, 3, true);
    const tx = rec.commit(grid);

    history.push(createTerrainTransactionCommand(grid, tx));
    expect(grid.getHeight(4, 4)).toBe(128);
    expect(grid.isHole(3, 3)).toBe(true);

    await history.undo();
    expect(grid.getHeight(4, 4)).toBe(0);
    expect(grid.isHole(3, 3)).toBe(false);
    expect(history.isDirty).toBe(false);

    await history.redo();
    expect(grid.getHeight(4, 4)).toBe(128);
    expect(grid.isHole(3, 3)).toBe(true);
    expect(history.isDirty).toBe(true);
  });
});

describe('UnderlayBlendTable (2D SAT) & lazy chunk color buffers', () => {
  it('matches brute-force 10x10 RS2 underlay blending exactly across mixed materials and edges', () => {
    const grid = new TerrainGrid(24, 24);
    for (let tz = 0; tz < 24; tz++) {
      for (let tx = 0; tx < 24; tx++) {
        const id = (tx + tz) % 3 === 0 ? 1 : (tx * 3 + tz) % 5 === 0 ? 10 : 4;
        grid.setUnderlay(tx, tz, id);
      }
    }
    // Exercise TILE_AUTO_UNDERLAY_OVERRIDE authored-underlay path as well
    grid.setTileFull(10, 10, {
      underlayId: 10,
      overlayId: 101,
      overlayShape: 1,
      overlayRotation: 0,
      autoMetadata: TILE_AUTO_UNDERLAY_OVERRIDE,
      autoBaseUnderlayId: 1,
    });

    const sat = new UnderlayBlendTable(grid);
    const sampleCoords: readonly [number, number][] = [
      [0, 0],
      [1, 2],
      [10, 10],
      [12, 12],
      [23, 23],
      [0, 23],
      [23, 0],
    ];

    for (const [tx, tz] of sampleCoords) {
      const center = getMaterial(grid.getUnderlay(tx, tz));
      if (!isSoftBlend(center)) continue;
      const got = sat.query(tx, tz, center);

      let chroma = 0;
      let satSum = 0;
      let lightSum = 0;
      let lumSum = 0;
      let mag = 0;
      let macroHue = 0;
      let hueSteps = 0;
      for (let dx = RS2_BLEND_MIN_OFFSET; dx <= RS2_BLEND_MAX_OFFSET; dx++) {
        for (let dz = RS2_BLEND_MIN_OFFSET; dz <= RS2_BLEND_MAX_OFFSET; dz++) {
          const sx = tx + dx;
          const sz = tz + dz;
          if (!grid.inTileBounds(sx, sz)) continue;
          const mat = getMaterial(grid.getAuthoredUnderlay(sx, sz));
          if (!isSoftBlend(mat)) continue;
          const [c, s, l, lum] = rs2BlendComponents(mat.r, mat.g, mat.b);
          chroma += c;
          satSum += s;
          lightSum += l;
          lumSum += lum;
          macroHue += mat.colorVariation.macroHue;
          hueSteps += mat.colorVariation.hueSteps;
          mag++;
        }
      }
      const [expR, expG, expB] = rs2BlendColor(chroma, satSum, lightSum, lumSum, mag);
      expect(got.r).toBeCloseTo(expR, 6);
      expect(got.g).toBeCloseTo(expG, 6);
      expect(got.b).toBeCloseTo(expB, 6);
      expect(got.variation.macroHue).toBeCloseTo(macroHue / mag, 6);
      expect(got.variation.hueSteps).toBe(Math.round(hueSteps / mag));
    }

    // Cache invalidates automatically when underlay changes
    const t1 = getUnderlayBlendTable(grid);
    const t2 = getUnderlayBlendTable(grid);
    expect(t2).toBe(t1);
    const prevUnderlay = grid.getUnderlay(5, 5);
    expect(grid.setUnderlay(5, 5, prevUnderlay === 1 ? 4 : 1)).toBe(true);
    const t3 = getUnderlayBlendTable(grid);
    expect(t3).not.toBe(t1);
  });

  it('builds only the requested colorVariant buffer when specified and matches full build', () => {
    const grid = new TerrainGrid(16, 16);
    grid.setHeight(3, 3, 128);
    grid.setHeight(4, 3, 64);
    grid.setVertexShade(3, 3, 0.5);

    const full = buildChunkMesh(grid, 0, 0, DEFAULT_LIGHTING);
    const onlyAlbedo = buildChunkMesh(grid, 0, 0, DEFAULT_LIGHTING, 'albedo');
    const onlyFlat = buildChunkMesh(grid, 0, 0, DEFAULT_LIGHTING, 'flat');
    const onlyRs2 = buildChunkMesh(grid, 0, 0, DEFAULT_LIGHTING, 'rs2');
    const onlyInterior = buildChunkMesh(grid, 0, 0, DEFAULT_LIGHTING, 'interior');

    expect(onlyAlbedo.colors).toEqual(full.colorsAlbedo);
    expect(onlyAlbedo.colorsFlat.length).toBe(0);
    expect(onlyAlbedo.colorsRs2.length).toBe(0);
    expect(onlyAlbedo.colorsInterior.length).toBe(0);

    expect(onlyFlat.colors).toEqual(full.colorsFlat);
    expect(onlyFlat.colorsAlbedo.length).toBe(0);

    expect(onlyRs2.colors).toEqual(full.colorsRs2);
    expect(onlyInterior.colors).toEqual(full.colorsInterior);
  });
});

describe('Skirt dirty-region tracking & chunk AABB raycast pruning', () => {
  it('only marks skirtDirty on border vertices or global minH changes', () => {
    const grid = new TerrainGrid(16, 16);
    grid.clearOverlayGeometryDirty();
    expect(grid.skirtDirty).toBe(false);
    expect(grid.getMinHeight()).toBe(0);

    // Interior vertex raised above 0: skirt does NOT need rebuild
    grid.setHeight(8, 8, 128);
    expect(grid.skirtDirty).toBe(false);
    expect(grid.getMinHeight()).toBe(0);

    // Interior vertex lowered below 0: global minH dropped -> skirtDirty = true
    grid.setHeight(8, 8, -128);
    expect(grid.skirtDirty).toBe(true);
    expect(grid.getMinHeight()).toBe(-128);

    grid.clearOverlayGeometryDirty();
    expect(grid.skirtDirty).toBe(false);

    // Border vertex edited -> skirtDirty = true
    grid.setHeight(0, 5, 64);
    expect(grid.skirtDirty).toBe(true);
  });

  it('returns entry distance tMin from intersectAabb and picks nearest chunk front-to-back', () => {
    const ray: Ray3 = {
      originX: 0,
      originY: 5,
      originZ: 5,
      dirX: 1,
      dirY: 0,
      dirZ: 0,
    };
    expect(intersectAabb(ray, 4, 0, 0, 8, 10, 10)).toBeCloseTo(4, 5);
    expect(intersectAabb(ray, -2, 0, 0, 2, 10, 10)).toBe(0);
    expect(intersectAabb(ray, 4, 6, 0, 8, 10, 10)).toBe(-1);

    // Build two cliffs in chunks (0,0) and (2,0); angled ray from west should hit the closer cliff first
    const grid = new TerrainGrid(32, 16);
    for (let vz = 0; vz <= 16; vz++) {
      grid.setHeight(4, vz, 256);
      grid.setHeight(20, vz, 512);
    }
    const angledRay: Ray3 = {
      originX: 0.5 * TILE_SIZE_METERS,
      originY: 2.0,
      originZ: 4.5 * TILE_SIZE_METERS,
      dirX: 1,
      dirY: 0,
      dirZ: 0,
    };
    const hit = pickTerrain(grid, angledRay);
    expect(hit).not.toBeNull();
    expect(hit!.tileX).toBeLessThan(6);
  });
});
