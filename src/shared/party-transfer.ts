import { spaceSquares } from 'rules-engine/space';
import { type GameMap, type Point, type Token, MAX_PARTY_TRANSFER_TOKENS, WORLD_UNITS_PER_CELL } from './protocol';

const RADIUS = 6;
const CELL = WORLD_UNITS_PER_CELL;
type Footprint = Pick<Token, 'size' | 'position'>;

export function isPartyTransferToken(token: Token): boolean {
  return token.characterId !== null || token.ownerIds.length > 0;
}

export function planPartyArrival(
  map: Pick<GameMap, 'width' | 'height'>,
  arrival: Point,
  travelers: readonly Pick<Token, 'id' | 'size'>[],
  occupants: readonly Footprint[],
): { tokenId: string; position: Point }[] | null {
  if (!travelers.length || travelers.length > MAX_PARTY_TRANSFER_TOKENS
    || new Set(travelers.map(token => token.id)).size !== travelers.length
    || arrival.x % CELL !== 0 || arrival.y % CELL !== 0) return null;
  const occupied = occupants.map(t => ({ position: t.position, side: spaceSquares(t.size) * CELL }));
  const fits = ({ x, y }: Point, side: number): boolean =>
    x >= 0 && y >= 0 && x + side <= map.width * CELL && y + side <= map.height * CELL
    && !occupied.some(o => x < o.position.x + o.side && x + side > o.position.x
      && y < o.position.y + o.side && y + side > o.position.y);
  const candidates = [arrival];
  for (let radius = 1; radius <= RADIUS; radius += 1) {
    for (let y = -radius; y <= radius; y += 1) {
      for (let x = -radius; x <= radius; x += 1) {
        if (Math.abs(x) + Math.abs(y) === radius) {
          candidates.push({ x: arrival.x + x * CELL, y: arrival.y + y * CELL });
        }
      }
    }
  }
  const placements = [];
  for (const [i, token] of travelers.entries()) {
    const side = spaceSquares(token.size) * CELL;
    const position = i === 0 ? (fits(arrival, side) ? arrival : undefined) : candidates.find(p => fits(p, side));
    if (!position) return null;
    occupied.push({ position, side });
    placements.push({ tokenId: token.id, position });
  }
  return placements;
}
