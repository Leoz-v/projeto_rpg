import { Camera3D, Container3D, FlatMaterial, Mesh3D } from '@pixi/3d';
import { BufferImageSource, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { EffectLayer, MapEffect } from '../../../../../shared/map-effect';
import { WORLD_UNITS_PER_CELL } from '../../../../../shared/protocol';
import { CombatFx, type FxAnchor, timingOf } from '../../../canvas/combat-fx';
import type { AreaFxEvent, CombatFxEvent, TokenFxEvent } from '../../../canvas/combat-fx-events';
import { AREA_MS } from '../../../canvas/fx-area';
import { designOf, STAGE, stageEvents } from '../../../canvas/effect-presets';
import { LAYERED_PRESETS, newLayer } from '../../../canvas/layer-presets';
import { TILE_SIZE_METERS } from '../../terrain/constants';
import { FxRenderer3d, fxVisionClipBit } from '../fxRenderer3d';

const METERS_PER_UNIT = TILE_SIZE_METERS / WORLD_UNITS_PER_CELL;

function createTestHarness(groundHeight = 0) {
  const parent = new Container3D({ label: 'testOverlayRoot' });
  const camera = new Camera3D();
  camera.position.set(10, 12, 16);
  camera.lookAt({ x: 5, y: 0, z: 5 });
  const fx3d = new FxRenderer3d({
    parent,
    camera,
    sampleGroundY: () => groundHeight,
  });
  const combatFx = new CombatFx(() => {}, () => false, fx3d);
  return { parent, camera, fx3d, combatFx };
}

function getMesh(fx3d: FxRenderer3d, label: string): Mesh3D {
  const found = fx3d.root.children.find((child) => child.label === label);
  if (!(found instanceof Mesh3D)) throw new Error(`Mesh ${label} not found`);
  return found;
}

function getFlatMaterial(mesh: Mesh3D, label: string): FlatMaterial {
  const { material } = mesh;
  if (!(material instanceof FlatMaterial)) throw new Error(`FlatMaterial missing on ${label}`);
  return material;
}

function readActivePositions(mesh: Mesh3D): { x: number; y: number; z: number }[] {
  const count = mesh.geometry.indexCount;
  if (!mesh.visible || count === 0) return [];
  const posAttr = mesh.geometry.attributes.aPosition;
  if (!posAttr) return [];
  const data = posAttr.buffer.data as Float32Array;
  const out: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < count; i++) {
    const base = i * 3;
    out.push({
      x: data[base] ?? 0,
      y: data[base + 1] ?? 0,
      z: data[base + 2] ?? 0,
    });
  }
  return out;
}

function makeAnchor(
  mapX: number,
  mapY: number,
  mapRadius: number,
  groundY: number,
  bodyY: number,
): FxAnchor {
  return {
    x: mapX,
    y: mapY,
    radius: mapRadius,
    square: WORLD_UNITS_PER_CELL,
    map: { x: mapX, y: mapY, radius: mapRadius, groundY, bodyY },
  };
}

const baseEffect = designOf('arcane', 0xb48cff, 'projectile', null, 'hit:arcane');
const layeredEffect = (layers: EffectLayer[], main = false): MapEffect => ({
  ...baseEffect,
  advanced: { main, layers },
});

describe('FxRenderer3d', () => {
  it('configures all 4 materials with hardware depth occlusion, blend modes, and vision mask clipping', () => {
    const { fx3d } = createTestHarness();
    const expectedOrder: readonly (readonly [string, 'normal' | 'add'])[] = [
      ['fx_hazeQuads', 'normal'],
      ['fx_inkTris', 'normal'],
      ['fx_lightQuads', 'add'],
      ['fx_shineTris', 'add'],
    ];

    expect(fx3d.root.children.map((c) => c.label)).toEqual(expectedOrder.map(([label]) => label));

    const rgba = new Uint8Array([0, 255, 255, 255]);
    const visionTex = new Texture({
      source: new BufferImageSource({ resource: rgba, width: 1, height: 1, format: 'rgba8unorm' }),
    });

    fx3d.setVisionMask(visionTex, 30, 24, true, false);

    for (const [label, blendMode] of expectedOrder) {
      const mesh = getMesh(fx3d, label);
      const mat = getFlatMaterial(mesh, label);
      expect(mat.alphaMode, label).toBe('blend');
      expect(mat.vertexColors, label).toBe(true);
      expect(mat.doubleSided, label).toBe(true);
      expect(mat.fog, label).toBe(false);
      expect(mat.extraBits, label).toContain(fxVisionClipBit);
      expect(mat.state.depthTest, label).toBe(true);
      expect(mat.state.depthMask, label).toBe(false);
      expect(mat.state.blendMode, label).toBe(blendMode);

      const texRecord = mat.textures as unknown as Record<string, Texture | undefined>;
      expect(texRecord['visionMask'], label).toBe(visionTex);

      const dataRecord = mat.data as unknown as Record<string, unknown>;
      const bounds = Array.from(dataRecord['uVisionBounds'] as ArrayLike<number>);
      expect(bounds[0], label).toBeCloseTo(30, 5);
      expect(bounds[1], label).toBeCloseTo(24, 5);
      expect(bounds[2], label).toBeCloseTo(1, 5);
      expect(bounds[3], label).toBeCloseTo(0, 5);
    }

    fx3d.setVisionMask(visionTex, 30, 24, true, true);
    for (const [label] of expectedOrder) {
      const mat = getFlatMaterial(getMesh(fx3d, label), label);
      const dataRecord = mat.data as unknown as Record<string, unknown>;
      const bounds = Array.from(dataRecord['uVisionBounds'] as ArrayLike<number>);
      expect(bounds[3], label).toBeCloseTo(1, 5);
    }

    fx3d.destroy();
    visionTex.destroy(true);
  });

  it('lifts vertices strictly along +Y on advanced layers with rise without shifting X or Z', () => {
    const anchor = makeAnchor(300, 400, 50, 0.5, 1.325);
    const anchors: Record<string, FxAnchor> = {
      source: makeAnchor(100, 400, 50, 0.5, 1.325),
      target: anchor,
    };

    for (const [kind, meshLabel] of [
      ['ring', 'fx_shineTris'],
      ['glow', 'fx_lightQuads'],
    ] as const) {
      const runWithRise = (rise: number) => {
        const harness = createTestHarness(0.5);
        const effect = layeredEffect([
          newLayer(kind, {
            moment: 'leave',
            place: 'target',
            duration: 1000,
            from: 1,
            to: 1,
            rise,
            fade: 'hold',
          }),
        ]);
        const events = stageEvents(effect, 'token');
        harness.combatFx.play(events);
        harness.combatFx.tick('studio', (id) => anchors[id], 0);
        harness.combatFx.tick('studio', (id) => anchors[id], 500);
        const verts = readActivePositions(getMesh(harness.fx3d, meshLabel));
        harness.combatFx.destroy();
        return verts;
      };

      const flatVerts = runWithRise(0);
      const liftedVerts = runWithRise(2);

      expect(flatVerts.length, kind).toBeGreaterThan(0);
      expect(liftedVerts.length, kind).toBe(flatVerts.length);

      for (let i = 0; i < flatVerts.length; i++) {
        const a = flatVerts[i]!;
        const b = liftedVerts[i]!;
        expect(b.x, `${kind}[${String(i)}].x`).toBeCloseTo(a.x, 5);
        expect(b.z, `${kind}[${String(i)}].z`).toBeCloseTo(a.z, 5);
        expect(b.y, `${kind}[${String(i)}].y`).toBeGreaterThan(a.y + 0.5);
      }
    }
  });

  it('places sigil lines and ring halo flat on the same horizontal XZ plane', () => {
    const groundY = 1.4;
    const bodyY = 2.25;
    const anchors: Record<string, FxAnchor> = {
      source: makeAnchor(100, 300, 50, groundY, bodyY),
      target: makeAnchor(400, 300, 50, groundY, bodyY),
    };
    const { fx3d, combatFx } = createTestHarness(groundY);
    const effect = layeredEffect([
      newLayer('sigil', {
        moment: 'leave',
        place: 'target',
        blend: 'light',
        duration: 1000,
        from: 1,
        to: 1,
        rise: 0,
        fade: 'hold',
      }),
    ]);

    combatFx.play(stageEvents(effect, 'token'));
    combatFx.tick('studio', (id) => anchors[id], 0);
    combatFx.tick('studio', (id) => anchors[id], 400);

    const shineVerts = readActivePositions(getMesh(fx3d, 'fx_shineTris'));
    const lightVerts = readActivePositions(getMesh(fx3d, 'fx_lightQuads'));
    expect(shineVerts.length).toBeGreaterThan(0);
    expect(lightVerts.length).toBeGreaterThan(0);

    const expectedY = groundY + 0.07;
    for (const v of shineVerts) {
      expect(v.y).toBeCloseTo(expectedY, 5);
    }
    for (const v of lightVerts) {
      expect(v.y).toBeCloseTo(expectedY, 5);
    }

    combatFx.destroy();
  });

  it('anchors token sigil and ring at groundY + 0.07 while airborne glow and particles sit at bodyY', () => {
    const groundY = 1.2;
    const bodyY = 2.4;
    const anchors: Record<string, FxAnchor> = {
      source: makeAnchor(100, 200, 50, groundY, bodyY),
      target: makeAnchor(400, 200, 50, groundY, bodyY),
    };

    const runLayer = (layer: EffectLayer, meshLabel: string) => {
      const { fx3d, combatFx } = createTestHarness(groundY);
      combatFx.play(stageEvents(layeredEffect([layer]), 'token'));
      combatFx.tick('studio', (id) => anchors[id], 0);
      combatFx.tick('studio', (id) => anchors[id], 350);
      const verts = readActivePositions(getMesh(fx3d, meshLabel));
      combatFx.destroy();
      return verts;
    };

    const ringVerts = runLayer(
      newLayer('ring', { moment: 'leave', place: 'target', duration: 1000, from: 1, to: 1, rise: 0, fade: 'hold' }),
      'fx_shineTris',
    );
    expect(ringVerts.length).toBeGreaterThan(0);
    for (const v of ringVerts) {
      expect(v.y).toBeCloseTo(groundY + 0.07, 5);
    }

    const sigilVerts = runLayer(
      newLayer('sigil', { moment: 'leave', place: 'target', duration: 1000, from: 1, to: 1, rise: 0, fade: 'hold' }),
      'fx_shineTris',
    );
    expect(sigilVerts.length).toBeGreaterThan(0);
    for (const v of sigilVerts) {
      expect(v.y).toBeCloseTo(groundY + 0.07, 5);
    }

    const glowVerts = runLayer(
      newLayer('glow', { moment: 'leave', place: 'target', duration: 1000, from: 1, to: 1, rise: 0, fade: 'hold' }),
      'fx_lightQuads',
    );
    expect(glowVerts.length).toBeGreaterThan(0);
    const glowCenterY = glowVerts.reduce((sum, v) => sum + v.y, 0) / glowVerts.length;
    expect(glowCenterY).toBeCloseTo(bodyY, 4);

    const particleVerts = runLayer(
      newLayer('particles', {
        moment: 'leave',
        place: 'target',
        matter: 'fire',
        count: 8,
        duration: 1000,
        from: 0.5,
        to: 1,
        rise: 0,
        fade: 'hold',
      }),
      'fx_lightQuads',
    );
    expect(particleVerts.length).toBeGreaterThan(0);
    const particleCenterY = particleVerts.reduce((sum, v) => sum + v.y, 0) / particleVerts.length;
    expect(particleCenterY).toBeCloseTo(bodyY, 3);
  });

  it('draws and finishes cleanly for areas, projectiles, melee swings, and layered presets', () => {
    const anchors: Record<string, FxAnchor> = {
      a: makeAnchor(100, 100, 50, 0, 0.85),
      b: makeAnchor(600, 150, 50, 0.5, 1.35),
      source: makeAnchor(STAGE.source.x, STAGE.source.y, STAGE.source.radius, 0, 0.85),
      target: makeAnchor(STAGE.target.x, STAGE.target.y, STAGE.target.radius, 0, 0.85),
    };

    const assertAllFinite = (fx3d: FxRenderer3d, context: string) => {
      for (const child of fx3d.root.children) {
        if (!(child instanceof Mesh3D)) continue;
        const verts = readActivePositions(child);
        for (const v of verts) {
          expect(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z), context).toBe(true);
        }
      }
    };

    const assertCleared = (fx3d: FxRenderer3d, context: string) => {
      const counts = fx3d.getDebugMeshCounts();
      expect(counts.hazeQuads + counts.inkTris + counts.lightQuads + counts.shineTris, context).toBe(0);
      for (const child of fx3d.root.children) {
        expect(child.visible, context).toBe(false);
      }
    };

    // Projectiles & melee swings
    const baseTokenEvent: TokenFxEvent = {
      entryId: 'e1',
      mapId: 'map',
      sourceTokenId: 'a',
      targetTokenId: 'b',
      style: 'bolt',
      color: 0xff6622,
      element: 'fire',
      hit: true,
      critical: true,
      index: 0,
      count: 1,
    };
    for (const style of ['arrow', 'bolt', 'dart', 'slash', 'pierce', 'impact', 'burst'] as const) {
      const { fx3d, combatFx } = createTestHarness();
      combatFx.play([{ ...baseTokenEvent, style }]);
      combatFx.tick('map', (id) => anchors[id], 1000);
      combatFx.tick('map', (id) => anchors[id], 1180);
      expect(combatFx.drawing, style).toBe(true);
      assertAllFinite(fx3d, style);
      combatFx.tick('map', (id) => anchors[id], 6000);
      expect(combatFx.drawing, style).toBe(false);
      assertCleared(fx3d, style);
      combatFx.destroy();
    }

    // Areas (all 5 shapes)
    const areaShapes = [
      { shape: 'circle', center: { x: 5, y: 5 }, radius: 20 },
      { shape: 'cone', origin: { x: 1, y: 5 }, angle: 0.4, length: 30 },
      { shape: 'line', origin: { x: 1, y: 5 }, angle: 0.4, length: 60, width: 5 },
      { shape: 'square', corner: { x: 3, y: 3 }, size: 15 },
      { shape: 'emanation', around: { x: 5, y: 5, size: 'medium' }, radius: 10 },
    ] as const;
    for (const shape of areaShapes) {
      const { fx3d, combatFx } = createTestHarness();
      const areaEvent: AreaFxEvent = {
        entryId: 'a1',
        mapId: 'map',
        style: 'area',
        shape,
        arrival: shape.shape === 'circle' ? 'shot' : 'fall',
        sourceTokenId: 'a',
        witnessIds: ['a'],
        color: 0xff5500,
        element: 'fire',
        index: 0,
        count: 1,
      };
      combatFx.play([areaEvent]);
      combatFx.tick('map', (id) => anchors[id], 1000);
      combatFx.tick('map', (id) => anchors[id], 1150);
      combatFx.tick('map', (id) => anchors[id], 1700);
      expect(combatFx.drawing, shape.shape).toBe(true);
      assertAllFinite(fx3d, shape.shape);
      combatFx.tick('map', (id) => anchors[id], 1000 + AREA_MS * 3);
      expect(combatFx.drawing, shape.shape).toBe(false);
      assertCleared(fx3d, shape.shape);
      combatFx.destroy();
    }

    // Layered presets
    for (const { id, scene, effect } of LAYERED_PRESETS) {
      const { fx3d, combatFx } = createTestHarness();
      const events: CombatFxEvent[] = stageEvents(effect, scene);
      const first = events[0];
      if (!first || first.style === 'hp' || first.style === 'words') {
        combatFx.destroy();
        continue;
      }
      const { land, end } = timingOf(first, STAGE.source, STAGE.target);
      combatFx.play(events);
      combatFx.tick('studio', (tid) => anchors[tid], 0);
      combatFx.tick('studio', (tid) => anchors[tid], land + 350);
      expect(combatFx.drawing, id).toBe(true);
      assertAllFinite(fx3d, id);
      combatFx.tick('studio', (tid) => anchors[tid], end + 10);
      expect(combatFx.drawing, id).toBe(false);
      assertCleared(fx3d, id);
      combatFx.destroy();
    }

    // Verify coordinate scale sanity
    const { fx3d } = createTestHarness(0);
    fx3d.begin();
    fx3d.dot(200, 300, 0, 'ground', 50, 0xffffff, 1);
    fx3d.end();
    const dotVerts = readActivePositions(getMesh(fx3d, 'fx_inkTris'));
    expect(dotVerts.length).toBe(36);
    expect(dotVerts[0]?.x).toBeCloseTo(200 * METERS_PER_UNIT, 5);
    expect(dotVerts[0]?.z).toBeCloseTo(300 * METERS_PER_UNIT, 5);
    expect(dotVerts[0]?.y).toBeCloseTo(0.07, 5);
    fx3d.destroy();
  });
});
