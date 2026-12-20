import type { BonusValue, SelfInspiration } from '../schemas/effect';
import type { D20RollResult } from './d20';
import { type Rng, rollDice } from './dice';
import type { Ability } from '../schemas/common';
import type { SourceLabel } from './types';

/**
 * Dados de inspiração (Bardic Inspiration, Peerless Skill; nota 0079): o dado
 * é rolado depois de ver o d20 e somado ao total, podendo virar a falha em
 * sucesso. Quem decide usar é o jogador; quem rola é o Host.
 */

/** O dado no nível da escala da fonte (`byLevel`, 20 valores). */
const atLevel = (dice: string | { byLevel: string[] }, level: number): string => (typeof dice === 'string' ? dice : (dice.byLevel[Math.max(1, level) - 1] ?? '0'));

/** O tipo de Teste d20 de uma rolagem da ficha, para saber se a inspiração vale. */
export type InspirationRoll = 'check' | 'attack' | 'save';

/** Como o uso próprio muda a rolagem: soma um dado, rola de novo com um bônus, vira 20 (nota 0087), acerta (nota 0105) ou passa (nota 0116). */
export type SelfUse = 'die' | 'reroll' | 'twenty' | 'hit' | 'succeed';

/** Uso próprio depois da falha (Peerless Skill, Indomitable, Stroke of Luck), com os números do personagem. */
export interface SheetSelfInspiration {
  id: string;
  name: string;
  /** O recurso que o uso gasta; ou `itemCharges`, as cargas de um item ativo desse id (Ring of Evasion; nota 0116). */
  resourceId?: string | undefined;
  itemCharges?: { itemId: string; amount: number } | undefined;
  use: SelfUse;
  /** Só nas salvaguardas deste atributo. */
  ability?: Ability | undefined;
  /** O dado somado, no uso `die`. */
  dice?: string | undefined;
  /** Somado à nova rolagem, no uso `reroll` (o nível de Guerreiro). */
  bonus: number;
  rolls: InspirationRoll[];
  /** Se a rolagem continuar falhando, o uso não é gasto. */
  keepOnFailure: boolean;
  source: SourceLabel;
}

/** Os usos próprios da ficha; o de mesmo id que vem depois substitui. */
export function resolveSelfInspirations(
  effects: readonly { effect: SelfInspiration; classId?: string | undefined; source: SourceLabel }[],
  scaleLevel: (classId: string | undefined) => number,
  bonus: (value: BonusValue, classId: string | undefined) => number,
): SheetSelfInspiration[] {
  const found = new Map<string, SheetSelfInspiration>();
  for (const { effect, classId, source } of effects) {
    found.set(effect.id, {
      id: effect.id,
      name: effect.name,
      ...(effect.resource !== undefined ? { resourceId: effect.resource } : {}),
      ...(effect.charges !== undefined && source.kind === 'item' ? { itemCharges: { itemId: source.id, amount: effect.charges } } : {}),
      ...(effect.ability !== undefined ? { ability: effect.ability } : {}),
      use: effect.use,
      ...(effect.dice !== undefined ? { dice: atLevel(effect.dice, scaleLevel(classId)) } : {}),
      bonus: effect.bonus.reduce<number>((sum, b) => sum + bonus(b, classId), 0),
      rolls: [...effect.rolls],
      keepOnFailure: effect.keepOnFailure === true,
      source,
    });
  }
  return [...found.values()];
}

/** O tipo de Teste d20 de um alvo de rolagem da ficha: perícia e iniciativa são testes de atributo. */
export function inspirationRollOf(target: { kind: 'ability' | 'skill' | 'tool' | 'save' | 'initiative' | 'death_save' | 'attack' }): InspirationRoll {
  if (target.kind === 'attack') return 'attack';
  if (target.kind === 'save' || target.kind === 'death_save') return 'save';
  return 'check';
}

/**
 * Soma o dado de inspiração a um d20 já rolado (SRD 5.2.1: "roll the die and
 * add the number rolled to the d20"). Com a CD, o sucesso é recalculado; a
 * falha e o sucesso automáticos continuam valendo.
 */
export function addInspirationDie(roll: D20RollResult, dice: string, source: SourceLabel, rng: Rng, dc?: number): D20RollResult {
  const rolled = rollDice(dice, rng);
  const total = roll.total + rolled.total;
  const steps = [...roll.steps, { kind: 'bonus_dice' as const, dice, subtract: false, rolls: rolled.rolls.map((r) => r.value), faces: rolled.rolls, value: rolled.total, total, source }];
  let { success } = roll;
  if (dc !== undefined) {
    const auto = roll.steps.find((s) => s.kind === 'auto_fail' || s.kind === 'auto_success');
    success = auto ? auto.kind === 'auto_success' : total >= dc;
  }
  return { ...roll, total, steps, success };
}

/**
 * O uso não pode mudar o resultado: falha ou sucesso automáticos (Paralisado
 * em FOR/DES), o ataque que já é crítico, ou o 1 natural que nenhum dado
 * somado salva (no ataque e na Salvaguarda contra a Morte). Rolar de novo
 * (`reroll`) e virar 20 (`twenty`) mudam o próprio d20, então salvam o 1.
 */
export function inspirationUseless(roll: Pick<D20RollResult, 'steps' | 'critical' | 'fumble'>, kind: InspirationRoll | 'death', use: SelfUse = 'die'): string | undefined {
  if (roll.steps.some((s) => s.kind === 'auto_fail')) return 'Falha automática: o dado não muda o resultado';
  if (roll.steps.some((s) => s.kind === 'auto_success')) return 'Sucesso automático: não precisa do dado';
  if (kind === 'attack' && roll.critical) return 'O ataque já é um Acerto Crítico';
  if (use === 'hit' && kind !== 'attack') return 'Só numa jogada de ataque contra um alvo';
  if (use === 'succeed' && kind !== 'save') return 'Só numa salvaguarda';
  if (use === 'die' && roll.fumble && (kind === 'attack' || kind === 'death')) return kind === 'attack' ? 'O 1 natural sempre erra o ataque' : 'O 1 natural conta duas falhas';
  return undefined;
}

/** O d20 que o uso próprio muda: o modo (para rolar de novo), o natural e o total. */
export interface OwnRoll {
  mode: 'normal' | 'advantage' | 'disadvantage';
  natural: number;
  total: number;
}

/** A rolagem depois do uso. `natural` é o d20 que passa a valer para o 1 e o 20 naturais; `value`, o que aparece no registro. */
export interface OwnRollResult {
  total: number;
  /** O d20 da nova rolagem (`reroll`), ou `undefined`: o 20 do `twenty` não é natural (escolha do usuário, nota 0087). */
  natural: number | undefined;
  /** O que foi rolado ou posto: o dado somado, o novo d20 ou o 20. */
  value: number;
  /** Os d20 da nova rolagem (dois com Vantagem ou Desvantagem). */
  dice: number[];
  /** Faces de um modificador somado, quando ele rolou dados. */
  faces?: ReturnType<typeof rollDice>['rolls'];
  /** A expressão para o registro ("1d6", "2d20", "20"). */
  expression: string;
}

/**
 * Aplica um uso próprio a um d20 que falhou: soma o dado (Peerless Skill),
 * rola o d20 de novo com o mesmo modo e soma o bônus, mantendo os outros
 * modificadores (Indomitable: "you must use the new roll"), ou põe 20 no lugar
 * do d20 (Stroke of Luck).
 */
export function applyOwnUse(roll: OwnRoll, use: Pick<SheetSelfInspiration, 'use' | 'dice' | 'bonus'>, rng: Rng): OwnRollResult {
  if (use.use === 'twenty') return { total: roll.total - roll.natural + 20, natural: undefined, value: 20, dice: [], expression: '20' };
  // O acerto do Peerless Aim não muda o d20: quem decide o acerto é o Host (nota 0105).
  if (use.use === 'hit') return { total: roll.total, natural: roll.natural, value: 0, dice: [], expression: 'acerta' };
  // A salvaguarda passa sem mudar o d20 (Ring of Evasion; nota 0116): quem decide é o Host.
  if (use.use === 'succeed') return { total: roll.total, natural: roll.natural, value: 0, dice: [], expression: '0' };
  if (use.use === 'reroll') {
    const count = roll.mode === 'normal' ? 1 : 2;
    const dice = Array.from({ length: count }, () => rng.roll(20));
    const natural = roll.mode === 'disadvantage' ? Math.min(...dice) : Math.max(...dice);
    return { total: roll.total - roll.natural + natural + use.bonus, natural, value: natural, dice, expression: `${String(count)}d20` };
  }
  const rolled = rollDice(use.dice ?? '0', rng);
  return { total: roll.total + rolled.total, natural: roll.natural, value: rolled.total, dice: [], expression: use.dice ?? '0', ...(rolled.rolls.length ? { faces: rolled.rolls } : {}) };
}

/** O botão do uso: "Peerless Skill (1d6)", "Indomitable (rolar de novo, +9)", "Stroke of Luck (vira 20)". */
export function selfUseLabel(use: Pick<SheetSelfInspiration, 'name' | 'use' | 'dice' | 'bonus'>): string {
  if (use.use === 'twenty') return `${use.name} (vira 20)`;
  if (use.use === 'hit') return `${use.name} (acerta)`;
  if (use.use === 'succeed') return `${use.name} (passa)`;
  if (use.use === 'reroll') return `${use.name} (rolar de novo${use.bonus !== 0 ? `, ${use.bonus > 0 ? '+' : ''}${String(use.bonus)}` : ''})`;
  return `${use.name} (${use.dice ?? ''})`;
}

/**
 * Inspiração Heroica (nota 0112): rola de novo um d20 do personagem, como um
 * uso próprio, mas guardada no personagem (dada pelo mestre ou no descanso
 * longo, com o Resourceful) em vez de vir de um recurso.
 */
export const HEROIC_INSPIRATION_ID = 'heroic_inspiration';

export const HEROIC_INSPIRATION: SheetSelfInspiration = {
  id: HEROIC_INSPIRATION_ID,
  name: 'Inspiração Heroica',
  resourceId: HEROIC_INSPIRATION_ID,
  use: 'reroll',
  bonus: 0,
  rolls: ['check', 'attack', 'save'],
  keepOnFailure: false,
  source: { kind: 'rule', id: HEROIC_INSPIRATION_ID, name: 'Inspiração Heroica' },
};
