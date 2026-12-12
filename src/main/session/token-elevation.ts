import { climbingDistance, creatureMovementSpeeds, spaceSquares, SPEED_ZERO_CONDITIONS } from 'rules-engine';
import { type GameMap, type IntentData, type Point, pointToSegmentDistance, type Token, WORLD_UNITS_PER_CELL } from '../../shared/protocol';
import { type SessionContext, violation } from './context';

type ElevationMode = NonNullable<IntentData<'token.update'>['elevationMode']>;

/** Deslocamento efetivo, nunca uma velocidade informada pelo cliente. */
function movementSpeeds(ctx: SessionContext, token: Token): { walk: number; fly: number; climb: number } {
  const { conditions, exhaustion } = ctx.conditionsOf(token);
  const character = token.characterId !== null ? ctx.current.characters[token.characterId] : undefined;
  if (token.dead || character?.deathSaves.dead || SPEED_ZERO_CONDITIONS.some((condition) => conditions.has(condition))) {
    return { walk: 0, fly: 0, climb: 0 };
  }
  if (character) {
    const sheet = ctx.deps.characterSheet(character);
    return { walk: sheet?.speed.walk.total ?? 0, fly: sheet?.speed.fly.total ?? 0, climb: sheet?.speed.climb.total ?? 0 };
  }

  return creatureMovementSpeeds(ctx.blockOf(token)?.speed, token.spellEffects.flatMap((source) => source.effects), exhaustion);
}

/** Usa só uma parede física de altura conhecida. Distância medida da borda
 * do espaço do token, com tolerância para a grade. */
function hasClimbSupport(map: GameMap, token: Token, to: Point, elevation: number): boolean {
  const radius = spaceSquares(token.size) / 2;
  const center = (point: Point): Point => ({
    x: point.x / WORLD_UNITS_PER_CELL + radius,
    y: point.y / WORLD_UNITS_PER_CELL + radius,
  });
  const from = center(token.position);
  const destination = center(to);
  return map.walls.some((wall) =>
    wall.layer === 'surface' && (wall.kind === 'wall' || wall.kind === 'terrain_wall') &&
    wall.heightFeet !== undefined && wall.heightFeet > 0 && elevation <= wall.heightFeet &&
    pointToSegmentDistance(from, wall) <= radius + 0.1 &&
    pointToSegmentDistance(destination, wall) <= radius + 0.1);
}

export function requireVerticalMove(ctx: SessionContext, map: GameMap, token: Token, elevation: number, mode: ElevationMode): void {
  if (elevation < 0 || token.elevation < 0) throw violation('Só o mestre reposiciona um token abaixo da superfície');
  const distance = Math.abs(elevation - token.elevation);
  const speeds = movementSpeeds(ctx, token);
  if (mode === 'fly') {
    if (speeds.fly <= 0 || distance > speeds.fly) throw violation('A mudança de altura excede o deslocamento de voo disponível');
    return;
  }
  const reach = climbingDistance(speeds.walk, speeds.climb);
  if (reach <= 0 || distance > reach) throw violation('A mudança de altura excede o deslocamento de escalada disponível');
  if (!hasClimbSupport(map, token, token.position, Math.max(token.elevation, elevation))) {
    throw violation('A escalada exige uma parede próxima e com altura suficiente');
  }
}

/** Um jogador não pode sair da parede e manter a altura como se estivesse voando. */
export function requireElevatedSupport(ctx: SessionContext, map: GameMap, token: Token, to: Point): void {
  if (token.elevation <= 0 || movementSpeeds(ctx, token).fly > 0) return;
  if (!hasClimbSupport(map, token, to, token.elevation)) {
    throw violation('Desça antes de sair da parede ou peça ao mestre para reposicionar o token');
  }
}
