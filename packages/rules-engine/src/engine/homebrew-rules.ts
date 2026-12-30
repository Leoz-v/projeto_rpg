import type { Dice } from '../schemas/common';
import type { CriticalHitRule, FlankingRule, HealingPotionRule, SpellMaterialsRule, ZeroHpExhaustionRule } from '../schemas/homebrew-rules';
import type { Item } from '../schemas/item';
import type { ItemUse } from '../schemas/item-use';
import type { SpellMaterialRequirement } from '../schemas/spell';
import { type DiceRoll, MAX_RNG, maximumDiceRng, type Rng, type RollDiceOptions, rollDice } from './dice';
import { distanceFeet, type Footprint, spaceSquares } from './space';

const DICE_TERM_RE = /([+-]?)(?:(\d+)d(\d+|[abeg-z])|(\d+))/gu;

function doubleDiceExpression(expression: string): string {
  return expression.replace(/(\d+)d(\d+|[abeg-z])/gu, (_, count: string, sides: string) => `${Number(count) * 2}d${sides}`);
}

export interface CriticalDiceRoll {
  dice: string;
  rolls: DiceRoll['rolls'];
  total: number;
}

/**
 * Resolve uma expressão de dano em Acerto Crítico conforme a regra homebrew da campanha.
 * - `srd`: dobra a quantidade de dados (2d6+3 -> 4d6+3).
 * - `max_plus_roll`: um conjunto de dados no máximo (fixo) + rolagem normal (2d6+3 -> 2d6[max]+2d6+3).
 * - `double_rolled_dice`: rola uma vez e dobra apenas a soma dos dados.
 * - `double_total`: rola uma vez e dobra o total da expressão (incluindo constantes).
 * - `max_all`: todos os dados dobrados saem no valor máximo (fixo).
 */
export function rollCriticalDice(
  expression: Dice,
  rule: CriticalHitRule,
  rng: Rng,
  options: RollDiceOptions = {},
): CriticalDiceRoll {
  if (rule === 'srd') {
    const dice = doubleDiceExpression(expression);
    const rolled = rollDice(dice, rng, options);
    return { dice, rolls: rolled.rolls, total: rolled.total };
  }
  if (rule === 'max_all') {
    const dice = doubleDiceExpression(expression);
    const rolled = rollDice(dice, maximumDiceRng(rng), options);
    return { dice, rolls: rolled.rolls, total: rolled.total };
  }

  const parsed = [...expression.matchAll(DICE_TERM_RE)].map(([, sign, count, denomination, flat]) => ({
    sign: sign === '-' ? '-' : '+',
    count,
    denomination,
    flat,
  }));
  const diceTerms = parsed.filter((p): p is { sign: string; count: string; denomination: string; flat: undefined } =>
    p.count !== undefined && p.denomination !== undefined,
  );
  const flatTerms = parsed.filter((p): p is { sign: string; count: undefined; denomination: undefined; flat: string } =>
    p.flat !== undefined,
  );
  const flatTotal = flatTerms.reduce((sum, p) => sum + (p.sign === '-' ? -1 : 1) * Number(p.flat), 0);

  if (rule === 'max_plus_roll') {
    if (diceTerms.length === 0) {
      const rolled = rollDice(expression, rng, options);
      return { dice: expression, rolls: rolled.rolls, total: rolled.total };
    }
    const formatTerms = (terms: readonly { sign: string; text: string }[]): string =>
      terms.map((t, index) => (index === 0 && t.sign === '+' ? t.text : `${t.sign}${t.text}`)).join('');
    const dicePartExpr = formatTerms(diceTerms.map((t) => ({ sign: t.sign, text: `${t.count}d${t.denomination}` })));
    const maxRoll = rollDice(dicePartExpr, maximumDiceRng(rng));
    const normalRoll = rollDice(dicePartExpr, rng, options);
    const recipe = formatTerms([
      ...diceTerms.map((t) => ({ sign: t.sign, text: `${t.count}d${t.denomination}` })),
      ...diceTerms.map((t) => ({ sign: t.sign, text: `${t.count}d${t.denomination}` })),
      ...flatTerms.map((t) => ({ sign: t.sign, text: t.flat })),
    ]);
    return {
      dice: recipe,
      rolls: [...maxRoll.rolls, ...normalRoll.rolls],
      total: maxRoll.total + normalRoll.total + flatTotal,
    };
  }

  const rolled = rollDice(expression, rng, options);
  if (rule === 'double_rolled_dice') {
    const diceSum = rolled.total - flatTotal;
    return { dice: expression, rolls: rolled.rolls, total: diceSum * 2 + flatTotal };
  }
  // double_total
  return { dice: expression, rolls: rolled.rolls, total: rolled.total * 2 };
}

/** Bônus fixo de arma ajustado para o crítico (`double_total` também dobra o modificador). */
export function criticalDamageBonus(bonus: number, critical: boolean, rule: CriticalHitRule = 'srd'): number {
  return critical && rule === 'double_total' ? bonus * 2 : bonus;
}

/** Rótulo curto da regra de crítico não padrão, para as notas do chat. */
export function criticalRuleNote(rule: CriticalHitRule): string | undefined {
  switch (rule) {
    case 'srd': return undefined;
    case 'max_plus_roll': return 'Crítico brutal: dados máximos + rolagem';
    case 'double_rolled_dice': return 'Crítico: soma dos dados dobrada';
    case 'double_total': return 'Crítico: dano total dobrado';
    case 'max_all': return 'Crítico: dano máximo dobrado';
  }
}

// --- Queda a 0 PV (Exaustão anti-ioiô) --------------------------------------

export function shouldApplyZeroHpExhaustion(rule: ZeroHpExhaustionRule, inCombat: boolean): boolean {
  if (rule === 'always') return true;
  if (rule === 'combat_only') return inCombat;
  return false;
}

// --- Componentes materiais de magias ----------------------------------------

/**
 * Filtra os requisitos materiais de uma magia conforme a regra homebrew da campanha
 * e a Metamagia Subtle Spell (no SRD, Subtle dispensa apenas materiais sem custo e não consumidos).
 */
export function filterSpellMaterials(
  requirements: readonly SpellMaterialRequirement[],
  rule: SpellMaterialsRule,
  options: { subtle?: boolean } = {},
): SpellMaterialRequirement[] {
  switch (rule) {
    case 'none':
      return [];
    case 'priced_only':
      return requirements.filter((row) => row.costGp > 0);
    case 'priced_consumed_only':
      return requirements.filter((row) => row.costGp > 0 && row.consumed);
    case 'srd':
      return requirements.filter((row) => !options.subtle || row.costGp > 0 || row.consumed);
  }
}

// --- Poções de cura ---------------------------------------------------------

export interface HealingPotionInfo {
  dice: string;
  /** Cura máxima quando a fórmula usa apenas dados padrão. */
  max?: number | undefined;
}

/** Identifica se o item e o uso correspondem a uma poção que restaura PV (não PV temporários). */
export function healingPotionInfo(item: Item, use: ItemUse | undefined): HealingPotionInfo | undefined {
  if (!use) return undefined;
  const isPotion =
    (item.kind === 'magic_item' && item.category === 'potion') ||
    (item.kind === 'gear' && item.consumable && item.consumableType === 'potion');
  if (!isPotion) return undefined;
  const healPart = use.parts.find((p): p is Extract<ItemUse['parts'][number], { kind: 'heal' }> =>
    p.kind === 'heal' && p.temporary !== true,
  );
  if (!healPart) return undefined;
  const hasCustomDice = /d[abeg-z]/u.test(healPart.dice);
  const max = hasCustomDice ? undefined : Math.max(0, rollDice(healPart.dice, MAX_RNG).total);
  return { dice: healPart.dice, ...(max !== undefined ? { max } : {}) };
}

export function isHealingPotion(item: Item, use: ItemUse | undefined): boolean {
  return healingPotionInfo(item, use) !== undefined;
}

export type PotionActionMode = 'bonus' | 'action';

export function healingPotionMaximized(rule: HealingPotionRule, action: PotionActionMode | undefined): boolean {
  if (rule === 'always_max') return true;
  if (rule === 'bonus_roll_action_max') return action === 'action';
  return false;
}

// --- Flanqueamento ----------------------------------------------------------

function occupiedSquareCenters(footprint: Footprint): { x: number; y: number }[] {
  const side = spaceSquares(footprint.size);
  if (side < 1) return [{ x: footprint.x + side / 2, y: footprint.y + side / 2 }];
  const count = Math.max(1, Math.round(side));
  const centers: { x: number; y: number }[] = [];
  for (let dx = 0; dx < count; dx++) {
    for (let dy = 0; dy < count; dy++) {
      centers.push({ x: footprint.x + dx + 0.5, y: footprint.y + dy + 0.5 });
    }
  }
  return centers;
}

const EPS = 1e-9;

function segmentCrossesOppositeSides(
  a: { x: number; y: number },
  b: { x: number; y: number },
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let tMin = 0;
  let tMax = 1;

  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) <= EPS) return q >= -EPS;
    const t = q / p;
    if (p < 0) {
      if (t > tMax + EPS) return false;
      if (t > tMin) tMin = t;
    } else {
      if (t < tMin - EPS) return false;
      if (t < tMax) tMax = t;
    }
    return true;
  };

  if (
    !clip(-dx, a.x - x0) ||
    !clip(dx, x1 - a.x) ||
    !clip(-dy, a.y - y0) ||
    !clip(dy, y1 - a.y)
  ) {
    return false;
  }
  if (tMin > tMax + EPS) return false;

  const p1 = { x: a.x + tMin * dx, y: a.y + tMin * dy };
  const p2 = { x: a.x + tMax * dx, y: a.y + tMax * dy };
  const onLeft = (p: { x: number; y: number }) => Math.abs(p.x - x0) <= EPS;
  const onRight = (p: { x: number; y: number }) => Math.abs(p.x - x1) <= EPS;
  const onTop = (p: { x: number; y: number }) => Math.abs(p.y - y0) <= EPS;
  const onBottom = (p: { x: number; y: number }) => Math.abs(p.y - y1) <= EPS;

  return (
    (onLeft(p1) && onRight(p2)) ||
    (onRight(p1) && onLeft(p2)) ||
    (onTop(p1) && onBottom(p2)) ||
    (onBottom(p1) && onTop(p2))
  );
}

/**
 * Regra de grid (DMG p. 251): uma linha entre o centro de um quadrado ocupado pelo
 * atacante e o centro de um quadrado ocupado pelo aliado atravessa lados opostos ou
 * cantos opostos do espaço do alvo.
 */
export function footprintsOnOppositeSides(attacker: Footprint, ally: Footprint, target: Footprint): boolean {
  const targetSide = spaceSquares(target.size);
  const x0 = target.x;
  const y0 = target.y;
  const x1 = target.x + targetSide;
  const y1 = target.y + targetSide;
  const attackerCenters = occupiedSquareCenters(attacker);
  const allyCenters = occupiedSquareCenters(ally);
  for (const a of attackerCenters) {
    for (const b of allyCenters) {
      if (segmentCrossesOppositeSides(a, b, x0, y0, x1, y1)) return true;
    }
  }
  return false;
}

/** Verifica se atacante e aliado flanqueiam o alvo (adjacentes a até 5 ft e, quando exigido, em lados/cantos opostos). */
export function isFlankedByPair(
  attacker: Footprint,
  ally: Footprint,
  target: Footprint,
  requireOppositeSides: boolean,
): boolean {
  if (distanceFeet(attacker, target) > 5 || distanceFeet(ally, target) > 5) return false;
  if (!requireOppositeSides) return true;
  return footprintsOnOppositeSides(attacker, ally, target);
}

export interface FlankingOutcome {
  advantage?: true | undefined;
  bonus?: number | undefined;
}

export function flankingOutcome(rule: FlankingRule): FlankingOutcome {
  switch (rule) {
    case 'off': return {};
    case 'advantage': return { advantage: true };
    case 'bonus_2': return { bonus: 2 };
    case 'bonus_1': return { bonus: 1 };
  }
}
