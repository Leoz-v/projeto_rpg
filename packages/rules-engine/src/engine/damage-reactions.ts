import type { Condition, DamageType } from '../schemas/common';
import type { BonusValue, DamageReaction, RollReaction } from '../schemas/effect';
import type { AppliedDamage } from './damage';
import type { SpellReactionProfile } from '../schemas/spell';
import { type DiceRoll, type Rng, rollDice } from './dice';
import { DAMAGE_NAME } from './names';
import type { SourceLabel } from './types';

/**
 * Reações ao sofrer dano (nota 0088): usadas na proposta de dano, antes de o
 * mestre aplicar. Cortam o dano pela metade (Uncanny Dodge), reduzem por uma
 * rolagem (Deflect Attacks, Stone's Endurance) ou dão Resistência ao tipo
 * (Superior Hunter's Defense). Sem compêndio: o renderer importa daqui para
 * saber que botões mostrar.
 */

/** Reação ao dano da ficha, com os números do personagem. */
export interface SheetDamageReaction {
  id: string;
  name: string;
  trigger: 'attack_hit' | 'damage';
  /** Ausente: a reação não reduz, só revida (Retaliation, Storm's Thunder; nota 0106). */
  reduce?: { kind: 'halve' } | { kind: 'roll'; dice: string; bonus: number } | { kind: 'resistance' } | { kind: 'flat'; amount: number } | undefined;
  /** Revida em quem causou o dano, a até `within` ft: o dano rolado nele, ou um ataque corpo a corpo (nota 0106). */
  strikeBack?: { kind: 'damage'; dice: string; damageType: DamageType; within: number } | { kind: 'attack'; within: number } | undefined;
  damageTypes?: DamageType[] | undefined;
  /** Só no dano de um ataque deste alcance, e com `weaponOnly`, com arma (Gloves of Missile Snaring; nota 0117). */
  attackRange?: 'melee' | 'ranged' | undefined;
  weaponOnly?: boolean | undefined;
  resourceId?: string | undefined;
  note?: string | undefined;
  source: SourceLabel;
}

/** Um tipo de dano de uma proposta, depois das defesas do alvo. */
export interface DamagePart {
  type: DamageType;
  amount: number;
  /** O alvo já resiste a este tipo (ou é imune): a Resistência nova não soma. */
  resisted: boolean;
  /** O alvo é vulnerável a este tipo. */
  vulnerable: boolean;
  /** O dano antes das defesas (absorção de monstro; nota 0094). Sem ele, o `amount`. */
  incoming?: number;
}

/** As partes de uma proposta a partir do dano aplicado pelo motor. */
export function damagePartsOf(instances: readonly AppliedDamage[]): DamagePart[] {
  return instances.map((i) => ({
    type: i.type,
    amount: i.final,
    resisted: i.steps.some((s) => s.kind === 'resistance' || s.kind === 'immunity'),
    vulnerable: i.steps.some((s) => s.kind === 'vulnerability'),
    incoming: i.incoming,
  }));
}

/** As reações da ficha; a de mesmo id que vem depois substitui (Deflect Energy tira o limite de tipos). */
export function resolveDamageReactions(
  effects: readonly { effect: DamageReaction; classId?: string | undefined; source: SourceLabel }[],
  bonus: (value: BonusValue, classId: string | undefined) => number,
): SheetDamageReaction[] {
  const found = new Map<string, SheetDamageReaction>();
  for (const { effect, classId, source } of effects) {
    const sum = (values: readonly BonusValue[]): number => values.reduce<number>((total, b) => total + bonus(b, classId), 0);
    const r = effect.reduce;
    const reduce: SheetDamageReaction['reduce'] =
      r === undefined ? undefined : r.kind === 'roll' ? { kind: 'roll', dice: r.dice, bonus: sum(r.bonus) } : r.kind === 'flat' ? { kind: 'flat', amount: Math.max(0, sum(r.bonus)) } : { kind: r.kind };
    found.set(effect.id, {
      id: effect.id,
      name: effect.name,
      trigger: effect.trigger,
      ...(reduce ? { reduce } : {}),
      ...(effect.strikeBack ? { strikeBack: { ...effect.strikeBack } } : {}),
      ...(effect.damageTypes ? { damageTypes: [...effect.damageTypes] } : {}),
      ...(effect.attackRange !== undefined ? { attackRange: effect.attackRange } : {}),
      ...(effect.weaponOnly ? { weaponOnly: true } : {}),
      ...(effect.resource !== undefined ? { resourceId: effect.resource } : {}),
      ...(effect.note !== undefined ? { note: effect.note } : {}),
      source,
    });
  }
  return [...found.values()];
}

/** O que a proposta precisa ter para a reação valer. */
export interface DamageReactionContext {
  /** O dano veio de uma jogada de ataque que acertou. */
  attackHit: boolean;
  /** O alcance do ataque e se foi com arma (não de magia), quando se sabe (nota 0117). */
  attackRange?: 'melee' | 'ranged' | undefined;
  weaponAttack?: boolean | undefined;
  parts: readonly DamagePart[];
  amount: number;
}

/** Por que a reação não vale nesta proposta (pt-BR), ou `undefined` se vale. */
export function damageReactionProblem(reaction: Pick<SheetDamageReaction, 'name' | 'trigger' | 'damageTypes' | 'attackRange' | 'weaponOnly'>, context: DamageReactionContext): string | undefined {
  if (context.amount <= 0) return 'Não há dano a reduzir';
  if (reaction.trigger === 'attack_hit' && !context.attackHit) return `${reaction.name} só vale no dano de um ataque que acertou`;
  if (reaction.attackRange !== undefined && context.attackRange !== reaction.attackRange) return `${reaction.name} só vale num ataque ${reaction.attackRange === 'ranged' ? 'à distância' : 'corpo a corpo'}`;
  if (reaction.weaponOnly && context.weaponAttack !== true) return `${reaction.name} só vale num ataque com arma`;
  const types = reaction.damageTypes;
  if (types && !context.parts.some((p) => p.amount > 0 && types.includes(p.type))) {
    return `${reaction.name} só vale contra dano ${types.map((t) => DAMAGE_NAME[t]).join(', ')}`;
  }
  return undefined;
}

/** Os tipos de dano da proposta em que a Resistência ainda muda algo. */
export function resistibleTypes(parts: readonly DamagePart[]): DamageType[] {
  return [...new Set(parts.filter((p) => p.amount > 0 && !p.resisted).map((p) => p.type))];
}

type Interception = Extract<SpellReactionProfile, { kind: 'damage_interception' }>;

/** As reduções já foram roladas. Reverta só a vulnerabilidade, aplique
 * a resistência uma vez e refaça a vulnerabilidade depois do arredondamento. */
function withResistance(part: DamagePart, type: DamageType): number {
  if (part.type !== type || part.resisted) return part.amount;
  return part.vulnerable ? Math.floor(part.amount / 4) * 2 : Math.floor(part.amount / 2);
}

export function interceptionChoices(profile: Interception, parts: readonly DamagePart[]) {
  return profile.damageTypes.filter(type => parts.some(part => part.type === type && part.amount > 0));
}

export function interceptDamage(profile: Interception, proposal: { amount: number; parts: readonly DamagePart[] },
  type: Interception['damageTypes'][number], slotLevel: number) {
  if (proposal.amount <= 0 || !interceptionChoices(profile, proposal.parts).includes(type) ||
      !Number.isInteger(slotLevel) || slotLevel < 1 || slotLevel > 9) return undefined;
  const parts = proposal.parts.map(part => part.type === type
    ? { ...part, amount: withResistance(part, type), resisted: true } : part);
  const reduction = proposal.parts.reduce((sum, part) => sum + part.amount - withResistance(part, type), 0);
  return { parts, amount: Math.max(0, proposal.amount - reduction), dice: String(slotLevel) + profile.die.slice(1) };
}

export interface DamageReactionResult {
  before: number;
  after: number;
  /** A rolagem da redução (`roll`). */
  roll?: DiceRoll | undefined;
  /** O tipo que ganhou Resistência (`resistance`). */
  damageType?: DamageType | undefined;
  notes: string[];
}

/**
 * O dano depois da reação. `halve`: o total pela metade, para baixo (SRD
 * 5.2.1, Uncanny Dodge). `roll`: o total menos a rolagem e o bônus, até 0.
 * `resistance`: o tipo escolhido (ou o único que há) pela metade, na ordem do
 * SRD (Resistência antes da Vulnerabilidade), se o alvo ainda não resistia.
 * Lança `Error` com a mensagem em pt-BR quando o tipo não serve.
 */
export function applyDamageReaction(amount: number, parts: readonly DamagePart[], reduce: NonNullable<SheetDamageReaction['reduce']>, rng: Rng, damageType?: DamageType): DamageReactionResult {
  if (reduce.kind === 'flat') {
    const after = Math.max(0, amount - reduce.amount);
    return { before: amount, after, notes: [`Reduz ${reduce.amount}: ${amount} → ${after}`] };
  }
  if (reduce.kind === 'halve') {
    const after = Math.floor(amount / 2);
    return { before: amount, after, notes: [`Dano pela metade: ${amount} → ${after}`] };
  }
  if (reduce.kind === 'roll') {
    const roll = rollDice(reduce.dice, rng);
    const cut = Math.max(0, roll.total + reduce.bonus);
    const after = Math.max(0, amount - cut);
    const bonus = reduce.bonus === 0 ? '' : reduce.bonus > 0 ? ` + ${reduce.bonus}` : ` − ${-reduce.bonus}`;
    return { before: amount, after, roll, notes: [`Reduz ${cut} (${reduce.dice}: ${roll.total}${bonus}): ${amount} → ${after}`] };
  }
  const options = resistibleTypes(parts);
  const type = damageType ?? (options.length === 1 ? options[0] : undefined);
  if (type === undefined) throw new Error(options.length === 0 ? 'O alvo já resiste a todo o dano desta proposta' : 'Escolha o tipo de dano da Resistência');
  if (!options.includes(type)) throw new Error(`Resistência a ${DAMAGE_NAME[type]} não muda este dano`);
  const resisted = parts.reduce((sum, p) => sum + withResistance(p, type), 0);
  // A proposta pode ter outro total que a soma das partes (o mestre ajusta ao aplicar); o corte é o das partes.
  const after = Math.max(0, amount - (parts.reduce((sum, p) => sum + p.amount, 0) - resisted));
  return { before: amount, after, damageType: type, notes: [`Resistência a ${DAMAGE_NAME[type]}: ${amount} → ${after}`] };
}

/** Uso na rolagem de outra criatura (Cutting Words, Improve Fate, Countercharm; notas 0090 e 0091), com o dado do nível. */
export interface SheetRollReaction {
  id: string;
  name: string;
  /** Sem recurso, o uso só custa a Reação (Countercharm). */
  resourceId?: string | undefined;
  /** Sem dados no `reroll`. */
  dice?: string | undefined;
  apply: 'subtract' | 'choose' | 'reroll';
  /** A nova rolagem do `reroll` tem Vantagem. */
  advantage: boolean;
  /** Só contra efeitos que impõem uma destas condições. */
  against?: Condition[] | undefined;
  rolls: ('attack' | 'check' | 'save' | 'damage')[];
  reaction: boolean;
  note?: string | undefined;
  source: SourceLabel;
}

/** Os usos na rolagem dos outros; o de mesmo id que vem depois substitui. `scaleLevel` dá o nível da escala da fonte. */
export function resolveRollReactions(
  effects: readonly { effect: RollReaction; classId?: string | undefined; source: SourceLabel }[],
  scaleLevel: (classId: string | undefined) => number,
): SheetRollReaction[] {
  const found = new Map<string, SheetRollReaction>();
  for (const { effect, classId, source } of effects) {
    const dice = effect.dice === undefined || typeof effect.dice === 'string' ? effect.dice : (effect.dice.byLevel[Math.max(1, scaleLevel(classId)) - 1] ?? '0');
    found.set(effect.id, {
      id: effect.id,
      name: effect.name,
      ...(effect.resource !== undefined ? { resourceId: effect.resource } : {}),
      ...(dice !== undefined ? { dice } : {}),
      apply: effect.apply,
      advantage: effect.advantage === true,
      ...(effect.against ? { against: [...effect.against] } : {}),
      rolls: [...effect.rolls],
      reaction: effect.reaction === true,
      ...(effect.note !== undefined ? { note: effect.note } : {}),
      source,
    });
  }
  return [...found.values()];
}

/**
 * Tira `value` de uma rolagem de dano já passada pelas defesas do alvo: o
 * corte vai na maior parte que ainda tem dano, pela metade se o alvo resiste
 * ao tipo e em dobro se é vulnerável (a ordem do SRD: o dado sai antes das
 * defesas). Devolve o total e as partes novas.
 */
export function reduceDamage(amount: number, parts: readonly DamagePart[], value: number): { total: number; parts: DamagePart[] } {
  const cut = Math.max(0, value);
  const index = parts.reduce((best, p, i) => (p.amount > (parts[best]?.amount ?? -1) ? i : best), -1);
  const part = index >= 0 ? parts[index] : undefined;
  if (!part || part.amount === 0) return { total: Math.max(0, amount - cut), parts: [...parts] };
  const scaled = part.resisted ? Math.floor(cut / 2) : part.vulnerable ? cut * 2 : cut;
  const after = Math.max(0, part.amount - scaled);
  const next = parts.map((p, i) => (i === index ? { ...p, amount: after } : p));
  return { total: Math.max(0, amount - (part.amount - after)), parts: next };
}
