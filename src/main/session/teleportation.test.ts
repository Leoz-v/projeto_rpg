import { describe, expect, it } from 'vitest';
import { PERCEPTION_CODE_BRIGHT_COLOR, PERCEPTION_CODE_SENSE_ONLY, type VisionGrid, type WallSegment } from '../../shared/protocol';
import { teleportDestinationProblem, teleportDestinationVisible } from '../../shared/teleportation';

const token = { id: 'caster', mapId: 'map', position: { x: 100, y: 100 }, size: 'medium' as const };
const map = { id: 'map', width: 20, height: 20, walls: [] as WallSegment[] };
const wall: WallSegment = { id: 'wall', x1: 3, y1: 0, x2: 3, y2: 10, kind: 'window', open: false, locked: false, layer: 'surface', source: 'manual' };
const check = (x: number, y: number, walls: WallSegment[] = [], tokens = [token]) =>
  teleportDestinationProblem({ ...map, walls }, token, { x, y }, tokens, 30);

describe('teleport landing geometry', () => {
  it('accepts the exact range, bypasses intervening movement barriers and rejects excess distance', () => {
    expect(check(700, 100, [wall])).toBeUndefined();
    expect(check(701, 100)).toBe('range');
    expect(check(600, 600)).toBe('range');
  });
  it('rejects a footprint over a wall but allows a wall at its edge', () => {
    expect(check(250, 100, [wall])).toBe('blocked');
    expect(check(300, 100, [wall])).toBeUndefined();
  });
  it('rejects occupied cells but accepts adjoining ones and ignores other maps', () => {
    const other = { ...token, id: 'other', position: { x: 400, y: 100 } };
    expect(check(350, 100, [], [token, other])).toBe('blocked');
    expect(check(300, 100, [], [token, other])).toBeUndefined();
    expect(check(400, 100, [], [token, { ...other, mapId: 'elsewhere' }])).toBeUndefined();
  });
  it('validates the full footprint, including a Large token near the map edge', () => {
    expect(check(-1, 100)).toBe('bounds');
    expect(teleportDestinationProblem(map, { ...token, size: 'large', position: { x: 1700, y: 100 } }, { x: 1900, y: 100 }, [], 30)).toBe('bounds');
  });
});

describe('teleport destination sight', () => {
  const vision = (code: number): VisionGrid => ({
    width: map.width, height: map.height, layer: 'surface',
    perception: new Uint8Array(map.width * map.height).fill(code),
    seenBits: new Uint8Array(Math.ceil(map.width * map.height / 8)),
  });
  it('requires actual sight, not a sensed or unseen cell', () => {
    expect(teleportDestinationVisible(map, token, { x: 400, y: 100 }, vision(PERCEPTION_CODE_BRIGHT_COLOR))).toBe(true);
    expect(teleportDestinationVisible(map, token, { x: 400, y: 100 }, vision(PERCEPTION_CODE_SENSE_ONLY))).toBe(false);
    expect(teleportDestinationVisible(map, token, { x: 400, y: 100 }, vision(0))).toBe(false);
  });
  it('allows sight through a window but not a solid wall even if the grid says visible', () => {
    expect(teleportDestinationVisible({ ...map, walls: [wall] }, token, { x: 400, y: 100 }, vision(PERCEPTION_CODE_BRIGHT_COLOR))).toBe(true);
    expect(teleportDestinationVisible({ ...map, walls: [{ ...wall, kind: 'wall' }] }, token, { x: 400, y: 100 }, vision(PERCEPTION_CODE_BRIGHT_COLOR))).toBe(false);
    expect(teleportDestinationVisible(map, token, { x: 2000, y: 100 }, vision(PERCEPTION_CODE_BRIGHT_COLOR))).toBe(false);
  });
});
