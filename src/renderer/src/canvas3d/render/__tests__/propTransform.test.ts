import { describe, expect, it } from 'vitest';
import {
  buildPropRotationQuaternion,
  computePropAnchorOffset,
  computeRotatedAabbHalfExtents,
  getGizmoRingBasis,
  intersectRayGizmoPlane,
  normalizeAngleDegrees,
  pickRotationGizmoAxis,
  rotateVec3ByQuat,
} from '../propTransform';
import { createGridFromTemplate, parseMapDocument, serializeMapDocument } from '../../map/mapDocument';
import { computePlacedWorldBounds } from '../surfaceStacking';
import type { WorldLabAssetEntry } from '../modelScalePolicy';

const TEST_PROP_ENTRY: WorldLabAssetEntry = {
  key: 'test/beam',
  name: 'Timber Beam',
  pack: 'test',
  category: 'prop',
  glbUrl: 'vtt-3d://test/beam.glb',
  nominalWidthTiles: 1,
  nominalLengthTiles: 1,
  unitsPerTile: 1,
  fitFootprint: false,
  anchor: 'center',
};

describe('propTransform math', () => {
  it('normalizes positive, negative, and non-finite angles to [0, 360)', () => {
    expect(normalizeAngleDegrees(0)).toBe(0);
    expect(normalizeAngleDegrees(360)).toBe(0);
    expect(normalizeAngleDegrees(450)).toBe(90);
    expect(normalizeAngleDegrees(-90)).toBe(270);
    expect(normalizeAngleDegrees(-360)).toBe(0);
    expect(normalizeAngleDegrees(Number.NaN)).toBe(0);
  });

  it('matches legacy Y-only yaw rotation when pitch and roll are 0', () => {
    const q = buildPropRotationQuaternion(0, 90, 0);
    const v = rotateVec3ByQuat({ x: 0, y: 0, z: 1 }, q);
    expect(v.x).toBeCloseTo(1, 5);
    expect(v.y).toBeCloseTo(0, 5);
    expect(v.z).toBeCloseTo(0, 5);
  });

  it('rotates around X (pitch) and Z (roll) axes cleanly in YXZ order', () => {
    // +90° around X maps +Y to +Z
    const qx = buildPropRotationQuaternion(90, 0, 0);
    const vy = rotateVec3ByQuat({ x: 0, y: 1, z: 0 }, qx);
    expect(vy.x).toBeCloseTo(0, 5);
    expect(vy.y).toBeCloseTo(0, 5);
    expect(vy.z).toBeCloseTo(1, 5);

    // +90° around Z maps +X to +Y
    const qz = buildPropRotationQuaternion(0, 0, 90);
    const vx = rotateVec3ByQuat({ x: 1, y: 0, z: 0 }, qz);
    expect(vx.x).toBeCloseTo(0, 5);
    expect(vx.y).toBeCloseTo(1, 5);
    expect(vx.z).toBeCloseTo(0, 5);

    // Yaw 90° then Pitch 90°: vertical +Y tilts along yawed +Z (= world +X)
    const qyx = buildPropRotationQuaternion(90, 90, 0);
    const vyYawed = rotateVec3ByQuat({ x: 0, y: 1, z: 0 }, qyx);
    expect(vyYawed.x).toBeCloseTo(1, 5);
    expect(vyYawed.y).toBeCloseTo(0, 5);
    expect(vyYawed.z).toBeCloseTo(0, 5);
  });

  it('computes exact anchor offset with horizontal flip (negative sx) and 3-axis rotation', () => {
    const unflipped = computePropAnchorOffset(0.5, 0, 0, 2, 1, 1, 0, 0, 0);
    const flipped = computePropAnchorOffset(0.5, 0, 0, -2, 1, 1, 0, 0, 0);
    expect(unflipped.x).toBeCloseTo(1, 5);
    expect(flipped.x).toBeCloseTo(-1, 5);
    expect(flipped.y).toBeCloseTo(0, 5);
    expect(flipped.z).toBeCloseTo(0, 5);
  });

  it('computes rotated AABB half-extents accurately when tilted 90 degrees on X', () => {
    // Tall thin pole: 1m wide, 4m tall, 1m deep -> tilted 90° on X becomes 1m wide, 1m tall, 4m deep
    const half = computeRotatedAabbHalfExtents(1, 4, 1, 1, 1, 1, 90, 0, 0);
    expect(half.x).toBeCloseTo(0.5, 5);
    expect(half.y).toBeCloseTo(0.5, 5);
    expect(half.z).toBeCloseTo(2.0, 5);
  });

  it('updates computePlacedWorldBounds accurately for pitched props', () => {
    const grid = createGridFromTemplate({
      name: 'Flat',
      width: 16,
      length: 16,
      template: 'flat',
      baseUnderlayId: 1,
      baseElevationFeet: 0,
      includeStarterProps: false,
    });
    const upright = computePlacedWorldBounds(grid, {
      id: 'p1',
      entry: TEST_PROP_ENTRY,
      tileX: 4,
      tileZ: 4,
      rotationDegrees: 0,
      rotationXDegrees: 0,
      rotationZDegrees: 0,
      baseScaleX: 1,
      baseScaleY: 1,
      baseScaleZ: 1,
      scaleX: 1,
      scaleY: 1,
      scaleZ: 1,
      yOffsetFeet: 0,
      localMinY: 0,
      localSizeX: 1,
      localSizeY: 4,
      localSizeZ: 1,
    });
    expect(upright.maxY - upright.minY).toBeCloseTo(4, 4);

    const fallen = computePlacedWorldBounds(grid, {
      id: 'p2',
      entry: TEST_PROP_ENTRY,
      tileX: 4,
      tileZ: 4,
      rotationDegrees: 0,
      rotationXDegrees: 90,
      rotationZDegrees: 0,
      baseScaleX: 1,
      baseScaleY: 1,
      baseScaleZ: 1,
      scaleX: 1,
      scaleY: 1,
      scaleZ: 1,
      yOffsetFeet: 0,
      localMinY: 0,
      localSizeX: 1,
      localSizeY: 4,
      localSizeZ: 1,
    });
    expect(fallen.maxY - fallen.minY).toBeCloseTo(1, 4);
    expect(fallen.maxZ - fallen.minZ).toBeCloseTo(4, 4);
  });
});

describe('rotation gizmo picking and plane angles', () => {
  it('picks the Y ring when aiming at the horizontal ring perimeter', () => {
    const center = { x: 5, y: 1, z: 5 };
    const radius = 2;
    // Ray straight down through (5 + 2, 1, 5) on the Y ring (and away from X/Z rings)
    const ray = { originX: 7, originY: 6, originZ: 5, dirX: 0, dirY: -1, dirZ: 0 };
    const hit = pickRotationGizmoAxis(ray, center, radius, 0, 0, 0.25);
    expect(hit).not.toBeNull();
    expect(hit?.axis).toBe('y');
    expect(hit?.hitPoint.y).toBeCloseTo(1, 5);
  });

  it('picks the X ring when aiming at the vertical YZ ring perimeter', () => {
    const center = { x: 0, y: 2, z: 0 };
    const radius = 2;
    // Ray along -X passing through (0, 2 + sqrt(2), sqrt(2)) on the X ring
    const s = Math.SQRT2;
    const ray = { originX: 5, originY: 2 + s, originZ: s, dirX: -1, dirY: 0, dirZ: 0 };
    const hit = pickRotationGizmoAxis(ray, center, radius, 0, 0, 0.25);
    expect(hit).not.toBeNull();
    expect(hit?.axis).toBe('x');
  });

  it('returns null when ray misses all three rings', () => {
    const center = { x: 0, y: 0, z: 0 };
    const ray = { originX: 10, originY: 10, originZ: 10, dirX: 0, dirY: -1, dirZ: 0 };
    expect(pickRotationGizmoAxis(ray, center, 1.5, 0, 0, 0.2)).toBeNull();
  });

  it('computes right-handed plane angles consistently on Y ring', () => {
    const basis = getGizmoRingBasis('y', 0, 0);
    const center = { x: 0, y: 0, z: 0 };
    const hitZ = intersectRayGizmoPlane(
      { originX: 0, originY: 5, originZ: 2, dirX: 0, dirY: -1, dirZ: 0 },
      center,
      basis
    );
    const hitX = intersectRayGizmoPlane(
      { originX: 2, originY: 5, originZ: 0, dirX: 0, dirY: -1, dirZ: 0 },
      center,
      basis
    );
    expect(hitZ?.angleRad).toBeCloseTo(0, 5);
    expect(hitX?.angleRad).toBeCloseTo(Math.PI / 2, 5);
  });
});

describe('mapDocument prop flip and 3-axis rotation serialization', () => {
  it('round-trips flipX, rotationXDegrees, and rotationZDegrees and keeps legacy props compatible', () => {
    const grid = createGridFromTemplate({
      name: 'Transform Test',
      width: 16,
      length: 16,
      template: 'flat',
      baseUnderlayId: 1,
      baseElevationFeet: 0,
      includeStarterProps: false,
    });

    const doc = serializeMapDocument({
      name: 'Transform Test',
      grid,
      shadingMode: 'pbr_shadows',
      showGrid: true,
      props: [
        {
          key: 'test/beam',
          tileX: 3.5,
          tileZ: 4.5,
          rotationDegrees: 90,
          rotationXDegrees: 45,
          rotationZDegrees: 270,
          flipX: true,
          scalePolicy: 'auto_dnd',
          scaleX: 1,
          scaleY: 1,
          scaleZ: 1,
          yOffsetFeet: 0,
        },
        {
          key: 'test/legacy',
          tileX: 6.5,
          tileZ: 6.5,
          rotationDegrees: 180,
          scalePolicy: 'auto_dnd',
          scaleX: 1,
          scaleY: 1,
          scaleZ: 1,
          yOffsetFeet: 0,
        },
      ],
    });

    const parsed = parseMapDocument(JSON.parse(JSON.stringify(doc)));
    expect(parsed.props).toHaveLength(2);
    expect(parsed.props[0]).toMatchObject({
      key: 'test/beam',
      rotationDegrees: 90,
      rotationXDegrees: 45,
      rotationZDegrees: 270,
      flipX: true,
    });
    expect(parsed.props[1]?.rotationXDegrees).toBeUndefined();
    expect(parsed.props[1]?.rotationZDegrees).toBeUndefined();
    expect(parsed.props[1]?.flipX).toBeUndefined();
  });
});
