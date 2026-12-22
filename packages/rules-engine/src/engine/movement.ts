import type { Creature, Effect } from '../schemas';
import { EXHAUSTION_SPEED_PENALTY } from './math';

/** Deslocamentos do bloco com os efeitos ativos aplicados ao token. */
export function creatureMovementSpeeds(base: Creature['speed'] | undefined, effects: readonly Effect[], exhaustion: number) {
  const penalty = exhaustion * EXHAUSTION_SPEED_PENALTY;
  const withModifiers = (speed: 'walk' | 'fly' | 'climb' | 'swim' | 'burrow', feet: number): number => {
    const bonus = effects.reduce((total, effect) =>
      effect.type === 'flat_bonus' && effect.target === `speed.${speed}` && typeof effect.value === 'number'
        ? total + effect.value
        : total, 0);
    return Math.max(0, feet + bonus - penalty);
  };
  const walk = withModifiers('walk', base?.walk ?? 0);
  const special = (speed: 'fly' | 'climb' | 'swim' | 'burrow'): number => {
    const fromBlock = withModifiers(speed, base?.[speed] ?? 0);
    return effects.reduce((best, effect) => effect.type === 'grant_speed' && effect.speed === speed
      ? Math.max(best, effect.value === 'walk' ? walk : withModifiers(speed, effect.value))
      : best, fromBlock);
  };
  return { walk, fly: special('fly'), climb: special('climb'), swim: special('swim'), burrow: special('burrow') };
}

/** Sem deslocamento de escalada, cada pé custa dois pés de caminhada. */
export function climbingDistance(walk: number, climb: number): number {
  return Math.max(climb, Math.floor(walk / 2));
}
