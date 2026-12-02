/**
 * Pure 3D prop transform, horizontal mirror (flipX), rotated AABB, and
 * interactive 3-axis rotation gizmo math utilities.
 *
 * Rotation convention: intrinsic YXZ Euler order (`q = qY * qX * qZ`):
 *  - Y (Yaw):   world-up turntable rotation (0..360 deg), 100% backward-compatible with legacy Y-only props.
 *  - X (Pitch): tilt around the yawed local X axis.
 *  - Z (Roll):  roll around the yawed + pitched local Z axis.
 *
 * Each gizmo ring aligns with its corresponding Euler axis so dragging a ring
 * edits only that single axis angle with zero cross-coupling.
 */

import type { Ray3 } from '../terrain/raycast';

export type RotationAxis = 'x' | 'y' | 'z';

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Quat {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

export interface GizmoRingBasis {
  readonly normal: Vec3;
  readonly tangent: Vec3;
  readonly bitangent: Vec3;
}

export interface GizmoPickResult {
  readonly axis: RotationAxis;
  readonly hitPoint: Vec3;
  readonly angleRad: number;
  readonly rayT: number;
}

const DEG_TO_RAD = Math.PI / 180;

/** Normalizes any finite angle in degrees to `[0, 360)`. */
export function normalizeAngleDegrees(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const wrapped = ((deg % 360) + 360) % 360;
  return wrapped === 360 ? 0 : wrapped;
}

/** Multiplies two quaternions `a * b`. */
export function multiplyQuat(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

/** Builds a unit quaternion for intrinsic YXZ Euler rotation (`qY * qX * qZ`). */
export function buildPropRotationQuaternion(
  rotationXDegrees: number,
  rotationYDegrees: number,
  rotationZDegrees: number
): Quat {
  const hx = rotationXDegrees * DEG_TO_RAD * 0.5;
  const hy = rotationYDegrees * DEG_TO_RAD * 0.5;
  const hz = rotationZDegrees * DEG_TO_RAD * 0.5;

  const qy: Quat = { x: 0, y: Math.sin(hy), z: 0, w: Math.cos(hy) };
  const qx: Quat = { x: Math.sin(hx), y: 0, z: 0, w: Math.cos(hx) };
  const qz: Quat = { x: 0, y: 0, z: Math.sin(hz), w: Math.cos(hz) };

  return multiplyQuat(multiplyQuat(qy, qx), qz);
}

/** Rotates vector `v` by unit quaternion `q`. */
export function rotateVec3ByQuat(v: Vec3, q: Quat): Vec3 {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}

/**
 * Computes the world-space offset from the model origin to its local anchor point
 * after signed scaling (including negative `sx` for `flipX`) and YXZ rotation.
 */
export function computePropAnchorOffset(
  anchorX: number,
  anchorY: number,
  anchorZ: number,
  sx: number,
  sy: number,
  sz: number,
  rotationXDegrees: number,
  rotationYDegrees: number,
  rotationZDegrees: number
): Vec3 {
  const q = buildPropRotationQuaternion(rotationXDegrees, rotationYDegrees, rotationZDegrees);
  return rotateVec3ByQuat(
    { x: anchorX * sx, y: anchorY * sy, z: anchorZ * sz },
    q
  );
}

/**
 * Computes the world-space half-extents of an oriented bounding box with local sizes
 * `(sizeX, sizeY, sizeZ)` scaled by `(absSx, absSy, absSz)` and rotated by YXZ Euler angles.
 */
export function computeRotatedAabbHalfExtents(
  localSizeX: number,
  localSizeY: number,
  localSizeZ: number,
  absSx: number,
  absSy: number,
  absSz: number,
  rotationXDegrees: number,
  rotationYDegrees: number,
  rotationZDegrees: number
): Vec3 {
  const q = buildPropRotationQuaternion(rotationXDegrees, rotationYDegrees, rotationZDegrees);
  const ex = rotateVec3ByQuat({ x: localSizeX * absSx * 0.5, y: 0, z: 0 }, q);
  const ey = rotateVec3ByQuat({ x: 0, y: localSizeY * absSy * 0.5, z: 0 }, q);
  const ez = rotateVec3ByQuat({ x: 0, y: 0, z: localSizeZ * absSz * 0.5 }, q);

  return {
    x: Math.abs(ex.x) + Math.abs(ey.x) + Math.abs(ez.x),
    y: Math.abs(ex.y) + Math.abs(ey.y) + Math.abs(ez.y),
    z: Math.abs(ex.z) + Math.abs(ey.z) + Math.abs(ez.z),
  };
}

/**
 * Returns the orthonormal `(normal, tangent, bitangent)` frame for a gizmo rotation ring.
 * Matches YXZ Euler order so dragging each ring edits only its corresponding angle:
 *  - Y ring: world-up `(0, 1, 0)`
 *  - X ring: yawed local X axis (`qY * X`)
 *  - Z ring: yawed + pitched local Z axis (`qY * qX * Z`)
 *
 * Right-hand rule: `cross(tangent, bitangent) === normal`, so increasing the plane angle
 * `atan2(dot(v, bitangent), dot(v, tangent))` corresponds to positive rotation around `normal`.
 */
export function getGizmoRingBasis(
  axis: RotationAxis,
  rotationXDegrees: number,
  rotationYDegrees: number
): GizmoRingBasis {
  if (axis === 'y') {
    return {
      normal: { x: 0, y: 1, z: 0 },
      tangent: { x: 0, y: 0, z: 1 },
      bitangent: { x: 1, y: 0, z: 0 },
    };
  }

  const hy = rotationYDegrees * DEG_TO_RAD * 0.5;
  const qy: Quat = { x: 0, y: Math.sin(hy), z: 0, w: Math.cos(hy) };

  if (axis === 'x') {
    return {
      normal: rotateVec3ByQuat({ x: 1, y: 0, z: 0 }, qy),
      tangent: rotateVec3ByQuat({ x: 0, y: 1, z: 0 }, qy),
      bitangent: rotateVec3ByQuat({ x: 0, y: 0, z: 1 }, qy),
    };
  }

  const hx = rotationXDegrees * DEG_TO_RAD * 0.5;
  const qx: Quat = { x: Math.sin(hx), y: 0, z: 0, w: Math.cos(hx) };
  const qyx = multiplyQuat(qy, qx);

  return {
    normal: rotateVec3ByQuat({ x: 0, y: 0, z: 1 }, qyx),
    tangent: rotateVec3ByQuat({ x: 1, y: 0, z: 0 }, qyx),
    bitangent: rotateVec3ByQuat({ x: 0, y: 1, z: 0 }, qyx),
  };
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

/**
 * Intersects a 3D ray with the plane defined by `(center, basis.normal)` and returns the
 * right-handed angle in radians in `[ -PI, PI ]` plus the hit point and ray distance `t`.
 */
export function intersectRayGizmoPlane(
  ray: Ray3,
  center: Vec3,
  basis: GizmoRingBasis
): { hitPoint: Vec3; angleRad: number; rayT: number; radialDist: number } | null {
  const denom =
    ray.dirX * basis.normal.x +
    ray.dirY * basis.normal.y +
    ray.dirZ * basis.normal.z;
  if (Math.abs(denom) < 1e-4) return null;

  const ox = center.x - ray.originX;
  const oy = center.y - ray.originY;
  const oz = center.z - ray.originZ;
  const t = (ox * basis.normal.x + oy * basis.normal.y + oz * basis.normal.z) / denom;
  if (t < 0) return null;

  const hitPoint: Vec3 = {
    x: ray.originX + ray.dirX * t,
    y: ray.originY + ray.dirY * t,
    z: ray.originZ + ray.dirZ * t,
  };
  const rel: Vec3 = {
    x: hitPoint.x - center.x,
    y: hitPoint.y - center.y,
    z: hitPoint.z - center.z,
  };
  const u = dot3(rel, basis.tangent);
  const v = dot3(rel, basis.bitangent);
  return {
    hitPoint,
    angleRad: Math.atan2(v, u),
    rayT: t,
    radialDist: Math.hypot(u, v),
  };
}

/**
 * Picks the closest rotation gizmo ring (`x`, `y`, or `z`) intersected by `ray`.
 * `hitTolerance` defaults to `Math.max(0.18, radius * 0.16)` for comfortable grabbing.
 */
export function pickRotationGizmoAxis(
  ray: Ray3,
  center: Vec3,
  radius: number,
  rotationXDegrees: number,
  rotationYDegrees: number,
  hitTolerance = Math.max(0.18, radius * 0.16)
): GizmoPickResult | null {
  const axes: readonly RotationAxis[] = ['x', 'y', 'z'];
  let best: GizmoPickResult | null = null;

  for (const axis of axes) {
    const basis = getGizmoRingBasis(axis, rotationXDegrees, rotationYDegrees);
    const hit = intersectRayGizmoPlane(ray, center, basis);
    if (!hit) continue;
    const ringErr = Math.abs(hit.radialDist - radius);
    if (ringErr > hitTolerance) continue;
    if (!best || hit.rayT < best.rayT) {
      best = {
        axis,
        hitPoint: hit.hitPoint,
        angleRad: hit.angleRad,
        rayT: hit.rayT,
      };
    }
  }

  return best;
}
