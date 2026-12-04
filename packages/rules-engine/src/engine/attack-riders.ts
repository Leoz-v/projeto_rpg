import type { Ability, CreatureType, DamageType } from '../schemas/common';
import type { ResolvedFeaturePart } from './feature-uses';
import type { SourceLabel } from './types';

/**
 * Dano extra de um ataque que depende do alvo, do d20 ou de escolha (efeito
 * `attack_rider`; nota 0077). A ficha lista o que cada ataque permite; o Host
 * diz o alvo, a rolagem e o que já foi usado no turno.
 */
export interface AttackRider {
  id: string;
  name: string;
  dice: string;
  /** Os tipos entre os quais quem ataca escolhe; um só, não há escolha. */
  types: DamageType[];
  /** `auto`: entra sozinho; `choice`: quem ataca marca. */
  mode: 'auto' | 'choice';
  oncePerTurn: boolean;
  /** Só nos ataques com este atributo. */
  ability?: Ability | undefined;
  /** Só contra (ou menos contra) estes tipos de criatura. */
  onlyTypes?: CreatureType[] | undefined;
  exceptTypes?: CreatureType[] | undefined;
  /** Só se o alvo já perdeu PV (Colossus Slayer). */
  injured: boolean;
  /** Só com 20 natural. */
  natural20: boolean;
  /** A regra do Sneak Attack: Vantagem, ou aliado a até 5 ft sem Desvantagem. Sem ela, aviso. */
  sneak: boolean;
  /** Abre mão de toda Vantagem do ataque; não pode com Desvantagem (Brutal Strike; nota 0105). */
  forgoAdvantage: boolean;
  /** Só enquanto dura o estado desta característica (Reckless Attack). */
  requiresUse?: string | undefined;
  /** Só contra o alvo marcado por quem ataca com esta marca (Oathbow; nota 0117). */
  marked?: string | undefined;
  /** O que o acerto faz no alvo quando o dano extra entra: a salvaguarda (Staff of Withering; nota 0117). */
  onHit?: ResolvedFeaturePart[] | undefined;
  cost?: { kind: 'resource'; resourceId: string } | { kind: 'pact_slot' } | { kind: 'charges'; amount: number } | undefined;
  note?: string | undefined;
  /** O que dá para trocar pelos dados dele, até `max` por ataque (Cunning Strike; nota 0085). */
  options?: { max: number; list: SheetRiderOption[] } | undefined;
  /** Entregue uma vez (o veneno na arma; nota 0127): o Host tira o ajuste que o dá no acerto em que entra. */
  consumed?: true | undefined;
  source: SourceLabel;
}

/** Opção de um dano extra (efeito `rider_option`): troca `dice` dados pelas partes, contra o alvo do ataque. */
export interface SheetRiderOption {
  id: string;
  name: string;
  /** Quantos dados do dano extra custa. */
  dice: number;
  /** O item que precisa estar no inventário (o Poisoner's Kit do Poison). */
  requires?: { itemId: string; name: string } | undefined;
  /** Há o item exigido. */
  available: boolean;
  parts: ResolvedFeaturePart[];
  source: SourceLabel;
}

/** O que quem ataca marcou, com as opções escolhidas antes de rolar. */
export interface ChosenRider {
  id: string;
  damageType?: DamageType | undefined;
  options?: string[] | undefined;
}

/** Os dados de um dano extra simples ("3d6"); `undefined` se não for só dados. */
function diceCount(dice: string): { count: number; sides: number } | undefined {
  const match = /^(\d+)d(\d+)$/.exec(dice);
  return match ? { count: Number(match[1]), sides: Number(match[2]) } : undefined;
}

/** O que as opções escolhidas pedem: existir, caber no limite, ter o item e não custar mais dados do que há (pode gastar todos). */
function optionProblems(rider: AttackRider, picked: readonly string[]): string[] {
  if (picked.length === 0) return [];
  const { options } = rider;
  if (!options) return [`${rider.name} não tem opções`];
  if (new Set(picked).size !== picked.length) return ['Opção repetida'];
  if (picked.length > options.max) return [`${rider.name}: no máximo ${String(options.max)} opção(ões) por ataque`];
  const chosen = picked.map((id) => options.list.find((o) => o.id === id));
  const known = chosen.filter((o): o is SheetRiderOption => o !== undefined);
  if (known.length !== chosen.length) return [`${rider.name} não tem essa opção`];
  const missing = known.find((o) => !o.available);
  if (missing) return [`${missing.name}: precisa de ${missing.requires?.name ?? 'um item'} no inventário`];
  const cost = known.reduce((sum, o) => sum + o.dice, 0);
  const dice = diceCount(rider.dice);
  if (!dice || cost > dice.count) return [`${rider.name}: as opções custam ${String(cost)} dado(s), mais do que os ${rider.dice}`];
  return [];
}

export interface RiderTarget {
  /** `undefined`: o Host não sabe (token sem bloco). */
  type: CreatureType | undefined;
  injured: boolean | undefined;
  /** As marcas de quem ataca no alvo (Oathbow; nota 0117). */
  marks?: readonly string[] | undefined;
}

/** Por que o que foi marcado não pode: desconhecido, já usado no turno ou sem tipo escolhido. */
export function chosenRiderProblems(riders: readonly AttackRider[], chosen: readonly ChosenRider[], used: ReadonlySet<string>): string[] {
  if (new Set(chosen.map((c) => c.id)).size !== chosen.length) return ['Dano extra repetido'];
  return chosen.flatMap((c) => {
    const rider = riders.find((r) => r.id === c.id && r.mode === 'choice');
    if (!rider) return ['Este ataque não tem esse dano extra'];
    if (rider.oncePerTurn && used.has(rider.id)) return [`${rider.name}: só uma vez por turno`];
    if (rider.types.length > 1 && (c.damageType === undefined || !rider.types.includes(c.damageType))) return [`${rider.name}: escolha o tipo de dano`];
    return optionProblems(rider, c.options ?? []);
  });
}

export interface AppliedRider {
  rider: AttackRider;
  type: DamageType;
  /** Os dados que sobram depois das opções; `0` se foram todos. */
  dice: string;
  /** As opções escolhidas, que agem no alvo depois do dano (nota 0085). */
  options: SheetRiderOption[];
}

/** Os dados que sobram depois de pagar as opções (conferidas antes de rolar). */
function remainingDice(rider: AttackRider, options: readonly SheetRiderOption[]): string {
  if (options.length === 0) return rider.dice;
  const dice = diceCount(rider.dice);
  const left = (dice?.count ?? 0) - options.reduce((sum, o) => sum + o.dice, 0);
  return dice && left > 0 ? `${String(left)}d${String(dice.sides)}` : '0';
}

/** O que entra no acerto: os automáticos que valem contra o alvo e os marcados. Sem saber o alvo, o automático vira lembrete. */
export function ridersOnHit(
  riders: readonly AttackRider[],
  chosen: readonly ChosenRider[],
  context: { target: RiderTarget; natural: number; used: ReadonlySet<string> },
): { applied: AppliedRider[]; reminders: string[] } {
  const applied: AppliedRider[] = [];
  const reminders: string[] = [];
  for (const rider of riders) {
    const pick = chosen.find((c) => c.id === rider.id);
    if (rider.mode === 'choice' && !pick) continue;
    if (rider.oncePerTurn && context.used.has(rider.id)) continue;
    if (rider.natural20 && context.natural !== 20) continue;
    if (rider.marked !== undefined && !(context.target.marks ?? []).includes(rider.marked)) continue;
    const { type, injured } = context.target;
    if (type !== undefined && ((rider.onlyTypes && !rider.onlyTypes.includes(type)) || rider.exceptTypes?.includes(type))) continue;
    const unknown = (type === undefined && (rider.onlyTypes ?? rider.exceptTypes) !== undefined) || (rider.injured && injured === undefined);
    if (unknown) {
      reminders.push(`+${rider.dice} possível: ${rider.name}`);
      continue;
    }
    if (rider.injured && injured !== true) continue;
    const damageType = pick?.damageType !== undefined && rider.types.includes(pick.damageType) ? pick.damageType : rider.types[0];
    if (damageType === undefined) continue;
    const options = (pick?.options ?? []).flatMap((id) => rider.options?.list.find((o) => o.id === id) ?? []);
    applied.push({ rider, type: damageType, dice: remainingDice(rider, options), options });
    if (rider.note !== undefined) reminders.push(`${rider.name}: ${rider.note}`);
  }
  return { applied, reminders };
}

/** Sneak Attack (SRD 5.2.1, Rogue): Vantagem na rolagem, ou um aliado a até 5 ft do alvo e nenhuma Desvantagem. */
export function sneakAttackAllowed(roll: { mode: 'normal' | 'advantage' | 'disadvantage'; hasDisadvantage: boolean; allyNearTarget: boolean }): boolean {
  return roll.mode === 'advantage' || (roll.allyNearTarget && !roll.hasDisadvantage);
}
