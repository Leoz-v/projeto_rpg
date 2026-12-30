import {
  type CriticalHitRule,
  flankingOutcome,
  type Footprint,
  isFlankedByPair,
} from 'rules-engine';
import { type HomebrewRules, resolveHomebrewRules } from 'rules-engine/schemas';
import { type IntentData, type PatchOp, type Role, type Token, WORLD_UNITS_PER_CELL } from '../../shared/protocol';
import type { SessionContext } from './context';
import { sideOf } from './monster-traits';

/** Regras homebrew da campanha (nota 0384). */

export function campaignHomebrewRules(ctx: SessionContext): HomebrewRules {
  return resolveHomebrewRules(ctx.current.homebrewRules);
}

export function configureHomebrewRules(
  ctx: SessionContext,
  role: Role,
  data: IntentData<'homebrew_rules.configure'>,
): PatchOp[] {
  ctx.requireGm(role);
  return [{ op: 'add', path: '/homebrewRules', value: data }];
}

export function criticalRuleFor(ctx: SessionContext, isMonster: boolean): CriticalHitRule {
  const rules = campaignHomebrewRules(ctx);
  if (isMonster && !rules.criticalHitAppliesToMonsters) return 'srd';
  return rules.criticalHit;
}

function tokenFootprint(token: Token): Footprint {
  return {
    x: token.position.x / WORLD_UNITS_PER_CELL,
    y: token.position.y / WORLD_UNITS_PER_CELL,
    size: token.size,
  };
}

function sameElevationBand(a: Token, b: Token): boolean {
  return Math.abs(a.elevation - b.elevation) <= 5;
}

function canFlank(ctx: SessionContext, token: Token): boolean {
  return !token.dead && !ctx.conditionsOf(token).conditions.has('incapacitated');
}

function isTokenFlankedBySide(
  ctx: SessionContext,
  subject: Token,
  aggressorSide: 'players' | 'gm',
  requireOppositeSides: boolean,
): boolean {
  const subjectFootprint = tokenFootprint(subject);
  const threats = Object.values(ctx.current.tokens).filter(
    (t) =>
      t.id !== subject.id &&
      t.mapId === subject.mapId &&
      sideOf(t) === aggressorSide &&
      canFlank(ctx, t) &&
      sameElevationBand(t, subject),
  );
  for (let i = 0; i < threats.length; i++) {
    const a = threats[i];
    if (!a) continue;
    for (let j = i + 1; j < threats.length; j++) {
      const b = threats[j];
      if (!b) continue;
      if (a.characterId !== null && a.characterId === b.characterId) continue;
      if (isFlankedByPair(tokenFootprint(a), tokenFootprint(b), subjectFootprint, requireOppositeSides)) return true;
    }
  }
  return false;
}

/**
 * Avalia o flanqueamento de um ataque corpo a corpo (nota 0384).
 * Retorna Vantagem ou bônus fixo (+1/+2) para `attackCircumstances`.
 */
export function flankingForAttack(
  ctx: SessionContext,
  attackerToken: Token | undefined,
  target: Token,
  range: 'melee' | 'ranged' | undefined,
): { advantage?: string; bonus?: { label: string; value: number } } {
  if (range !== 'melee' || !attackerToken || attackerToken.mapId !== target.mapId || attackerToken.id === target.id) {
    return {};
  }
  const rules = campaignHomebrewRules(ctx);
  if (rules.flanking === 'off') return {};
  const attackerSide = sideOf(attackerToken);
  if (attackerSide === 'gm' && !rules.flankingAppliesToMonsters) return {};
  if (!canFlank(ctx, attackerToken) || !sameElevationBand(attackerToken, target)) return {};

  const attackerFootprint = tokenFootprint(attackerToken);
  const targetFootprint = tokenFootprint(target);
  const hasFlankingAlly = Object.values(ctx.current.tokens).some((ally) => {
    if (
      ally.id === target.id ||
      ally.id === attackerToken.id ||
      ally.mapId !== target.mapId ||
      sideOf(ally) !== attackerSide ||
      !canFlank(ctx, ally) ||
      !sameElevationBand(ally, target)
    ) {
      return false;
    }
    if (attackerToken.characterId !== null && ally.characterId === attackerToken.characterId) return false;
    return isFlankedByPair(attackerFootprint, tokenFootprint(ally), targetFootprint, rules.flankingRequiresOppositeSides);
  });
  if (!hasFlankingAlly) return {};

  if (rules.flankingBlockedWhenFlanked) {
    const enemySide = attackerSide === 'players' ? 'gm' : 'players';
    if (isTokenFlankedBySide(ctx, attackerToken, enemySide, rules.flankingRequiresOppositeSides)) return {};
  }

  const outcome = flankingOutcome(rules.flanking);
  if (outcome.advantage) return { advantage: 'Flanqueamento' };
  if (outcome.bonus !== undefined) return { bonus: { label: 'Flanqueamento', value: outcome.bonus } };
  return {};
}
