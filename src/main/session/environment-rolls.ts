import type { DamageGroup, Rng } from 'rules-engine';

/** Keep new playback metadata bounded without changing any authoritative outcome. */
export function createEnvironmentRollBudget() {
  let remaining = 200;
  const take = (count: number): boolean => {
    if (count <= 0 || count > remaining) return false;
    remaining -= count;
    return true;
  };
  return {
    take,
    roll(result: { rolls: { sides: number; value: number; rolled?: number }[]; total: number }) {
      if (!Number.isSafeInteger(result.total) || !take(result.rolls.length)) return undefined;
      return { rolls: result.rolls, total: result.total };
    },
    damage(groups: DamageGroup[]): Pick<DamageGroup, 'type' | 'rolls' | 'total'>[] | undefined {
      if (groups.length > 20 || groups.some(group => !Number.isSafeInteger(group.total))
          || !take(groups.reduce((count, group) => count + group.rolls.length, 0))) return undefined;
      return groups.map(({ type, rolls, total }) => ({ type, rolls, total }));
    },
  };
}

/** Record a composite roll (d20, rerolls, and bonus dice) without changing RNG order. */
export function recordDice(rng: Rng) {
  const rolls: { sides: number; value: number }[] = [];
  return {
    rolls,
    rng: { roll(sides) {
      const value = rng.roll(sides);
      // Keep one overflow marker so the playback budget rejects partial rolls.
      if (rolls.length <= 200) rolls.push({ sides, value });
      return value;
    } } satisfies Rng,
  };
}
