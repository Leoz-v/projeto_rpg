/** Local shadow budget: the view supports 32 lights and 16 shadow maps.
 * Reserve one slot/map for the sun. A radial emitter uses four overlapping
 * perspective maps instead of an unshadowed point light plus one down cone.
 */
export const MAX_LOCAL_SHADOW_MAPS = 12;
export const LOCAL_RADIAL_SHADOW_CONE_ANGLE = 65;
export const LOCAL_SHADOW_UPDATE_INTERVAL = 2;
export const LOCAL_RADIAL_SHADOW_DIRECTIONS = [
  { x: 1, y: -0.7, z: 0 },
  { x: 0, y: -0.7, z: 1 },
  { x: -1, y: -0.7, z: 0 },
  { x: 0, y: -0.7, z: -1 },
] as const;
// Overlapping cones all use the same emitter position. Do not divide by
// the number of cones: most directions receive only one or two of them.
// Retain more of the original direct illumination in singly covered
// directions so that local shadows are visible against the ambient scene.
export const LOCAL_RADIAL_SHADOW_INTENSITY = 0.72;

/** Native spot angles are half-angles, unlike the authored map cone. */
export function nativeSpotHalfAngle(angleDeg: number): number | null {
  return Number.isFinite(angleDeg) && angleDeg >= 5 && angleDeg <= 150 ? angleDeg / 2 : null;
}

/** Map angles are measured from +X toward +Y (world +Z). */
export function localConeDirection(directionDeg: number): { x: number; y: number; z: number } {
  const rad = directionDeg * Math.PI / 180;
  return { x: Math.cos(rad), y: 0, z: Math.sin(rad) };
}

interface LocalShadowCandidate {
  readonly baseIntensity: number;
  readonly baseRange: number;
  readonly sourceKind: 'prop' | 'lava' | 'custom';
  readonly nativeSpot?: boolean;
}

/** Maximum local light slots in the 32-light shader budget (1 slot reserved for sun). */
export const MAX_LOCAL_LIGHT_SLOTS = 31;

export function selectLocalShadowSources(sources: readonly LocalShadowCandidate[]): number[] {
  // Allocate light slots to shadow-casting candidates first so non-shadowed lights
  // (such as lava clusters or weaker torches) cannot starve radial shadow casters.
  let remainingLightSlots = MAX_LOCAL_LIGHT_SLOTS;
  let shadowMaps = MAX_LOCAL_SHADOW_MAPS;
  const selected: number[] = [];
  const candidates = sources
    .map((source, index) => ({ source, index }))
    .filter(({ source }) => source.sourceKind !== 'lava' && source.baseIntensity > 0 && source.baseRange > 1)
    .sort((a, b) => Number(Boolean(b.source.nativeSpot)) - Number(Boolean(a.source.nativeSpot))
      || b.source.baseIntensity - a.source.baseIntensity || b.source.baseRange - a.source.baseRange || a.index - b.index);
  for (const { source, index } of candidates) {
    const cost = source.nativeSpot ? 1 : LOCAL_RADIAL_SHADOW_DIRECTIONS.length;
    if (shadowMaps < cost || remainingLightSlots < cost) continue;
    selected.push(index);
    shadowMaps -= cost;
    remainingLightSlots -= cost;
  }
  return selected;
}
