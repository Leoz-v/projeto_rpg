import { describe, expect, it } from 'vitest';
import {
  LOCAL_RADIAL_SHADOW_CONE_ANGLE, LOCAL_RADIAL_SHADOW_DIRECTIONS,
  LOCAL_RADIAL_SHADOW_INTENSITY, MAX_LOCAL_SHADOW_MAPS,
  localConeDirection, nativeSpotHalfAngle, selectLocalShadowSources,
} from './localLightShadows';

const prop = { sourceKind: 'prop' as const, baseIntensity: 12, baseRange: 9 };

describe('local light shadow budget', () => {
  it('selects strongest eligible emitters and excludes lava clusters', () => {
    expect(selectLocalShadowSources([
      prop,
      { ...prop, sourceKind: 'lava', baseIntensity: 100 },
      { ...prop, sourceKind: 'custom', baseIntensity: 20 },
      { ...prop, baseIntensity: 0 },
    ])).toEqual([2, 0]);
  });

  it('budgets the four shadow maps per radial source without letting non-shadowed lights starve them', () => {
    const maxRadial = Math.floor(MAX_LOCAL_SHADOW_MAPS / 4);
    expect(selectLocalShadowSources(Array.from({ length: 16 }, () => prop))).toHaveLength(maxRadial);
    expect(selectLocalShadowSources(Array.from({ length: 27 }, () => prop))).toHaveLength(maxRadial);
    expect(selectLocalShadowSources(Array.from({ length: 28 }, () => prop))).toHaveLength(maxRadial);
    // 25 lava clusters + 3 radial torches: lava must not starve the torches' shadows
    const lavaAndTorches = [
      ...Array.from({ length: 25 }, () => ({ ...prop, sourceKind: 'lava' as const, baseIntensity: 18 })),
      { ...prop, baseIntensity: 14 },
      { ...prop, baseIntensity: 12 },
      { ...prop, baseIntensity: 10 },
    ];
    expect(selectLocalShadowSources(lavaAndTorches)).toEqual([25, 26, 27]);
    expect(selectLocalShadowSources([])).toEqual([]);
  });

  it('prioritizes native cone lights ahead of radial casters within the shadow budget', () => {
    const crowded = Array.from({ length: 31 }, () => ({ ...prop, nativeSpot: false }));
    crowded[4] = { ...prop, nativeSpot: true };
    const selected = selectLocalShadowSources(crowded);
    expect(selected[0]).toBe(4);
    // 1 native spot (1 shadow map) + 2 radial casters (8 shadow maps) <= 12 shadow maps
    expect(selected).toHaveLength(3);
  });

  it('converts authored full cone angles and maps directions to the world XZ plane', () => {
    expect(nativeSpotHalfAngle(60)).toBe(30);
    expect(nativeSpotHalfAngle(150)).toBe(75);
    expect(nativeSpotHalfAngle(360)).toBeNull();
    expect(nativeSpotHalfAngle(180)).toBeNull();
    expect(localConeDirection(0)).toEqual({ x: 1, y: 0, z: 0 });
    expect(localConeDirection(90).z).toBeCloseTo(1);
  });

  it('covers the floor and horizontal directions with shadowed cones', () => {
    const cosLimit = Math.cos(LOCAL_RADIAL_SHADOW_CONE_ANGLE * Math.PI / 180);
    const covered = (x: number, y: number, z: number) => LOCAL_RADIAL_SHADOW_DIRECTIONS.some((dir) =>
      (x * dir.x + y * dir.y + z * dir.z) / (Math.hypot(x, y, z) * Math.hypot(dir.x, dir.y, dir.z)) >= cosLimit);
    expect(covered(0, -1, 0)).toBe(true);
    for (let deg = 0; deg < 360; deg += 5) {
      const rad = deg * Math.PI / 180;
      expect(covered(Math.cos(rad), 0, Math.sin(rad))).toBe(true);
      expect(covered(Math.cos(rad), -0.7, Math.sin(rad))).toBe(true);
    }
    expect(LOCAL_RADIAL_SHADOW_INTENSITY).toBeGreaterThan(0);
  });
});
