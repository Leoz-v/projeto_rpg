import type { Ability, Condition, CreatureType, DamageType, Size } from '../schemas/common';
import type { BaseEffect, BonusValue, Effect, FeatureUse, FeatureUseExtension, FeatureUsePart } from '../schemas/effect';
import type { Inventory } from '../schemas/inventory';
import type { Item } from '../schemas/item';
import type { Area } from '../schemas/area';
import { effectiveConditions } from './conditions';
import { addFlat } from './spells';
import type { SourceLabel } from './types';

/**
 * Usar características (efeito `feature_use`; nota 0078): o que a ficha
 * permite, já com os números do personagem. Quem rola e aplica é o Host.
 */

type PartOf<K extends FeatureUsePart['kind']> = Extract<FeatureUsePart, { kind: K }>;

export type ResolvedFeaturePart =
  | { kind: 'heal'; dice: string; minimum: number; temporary: boolean; chosen: boolean }
  | PartOf<'pool_heal'>
  | PartOf<'pool_restore'>
  | PartOf<'restore'>
  | PartOf<'condition'>
  /** Sem `amount`, todos os usos gastos. */
  | { kind: 'regain'; resource: string; amount?: number | undefined }
  | { kind: 'spend'; resource: string; amount: number }
  /** Um espaço de `level`, ou de `perUse.levels` por uso gasto de `perUse.resource` (nota 0111). */
  | { kind: 'create_slot'; level?: number | undefined; perUse?: { resource: string; levels: number } | undefined }
  /** Os da Magia de Pacto (`pact`), ou os círculos escolhidos somando até `levels`, nenhum acima de `maxSlotLevel` (nota 0111). */
  | { kind: 'recover_slots'; pact?: 'half' | 'all' | undefined; levels?: number | undefined; maxSlotLevel?: number | undefined }
  | PartOf<'extra_action'>
  | PartOf<'combat_effect'>
  | PartOf<'hit_die'>
  | PartOf<'weapon_attack'>
  | PartOf<'mark_damage'>
  | { kind: 'inspire'; dice: string }
  | {
      kind: 'save';
      ability: Ability;
      dc: number;
      damage?: { dice: string; type: DamageType | DamageType[]; exceptTypes?: CreatureType[] | undefined } | undefined;
      onSuccess: 'half' | 'none';
      conditions: Exclude<Condition, 'exhaustion'>[];
      endsOnDamage: boolean;
      onlyTypes?: CreatureType[] | undefined;
      until?: 'user_turn_start' | 'user_turn_end' | 'target_turn_end' | undefined;
      maxSize?: Size | undefined;
      failNote?: string | undefined;
      successEffect?: 'stunning' | undefined;
    }
  | PartOf<'note'>
  | PartOf<'mark'>
  /** `total` já resolvido (Preserve Life: 5 vezes o nível). */
  | { kind: 'split_heal'; total: number; bloodied: boolean; upToHalf: boolean }
  | { kind: 'fail_damage'; dice: string; type: DamageType }
  | PartOf<'buff'>;

export interface SheetFeatureUse {
  id: string;
  originFeatureId?: string | undefined;
  name: string;
  /** "Ação Bônus", "Ação de Magia". */
  action?: string | undefined;
  /** `fallback`: o custo quando os usos acabaram (Sorcery Incarnate; nota 0109). */
  cost?: { resourceId: string; amount: number; fallback?: { resourceId: string; amount: number } | undefined } | undefined;
  /** Só durante um descanso curto de quem usa (Sorcerous Restoration; nota 0109). */
  during?: 'short_rest' | undefined;
  /** Custa um espaço de magia entre esses círculos, que quem usa escolhe (nota 0111). */
  slotCost?: { minLevel: number; maxLevel: number } | undefined;
  /** Só sem usos deste recurso (Wild Resurgence). */
  whenEmpty?: string | undefined;
  /** Uma vez em cada turno de quem usa, no combate. */
  oncePerTurn?: true | undefined;
  /** A área que o uso põe no mapa e o que ela dá aos aliados dentro (Nature's Sanctuary; nota 0114). */
  area?: Area | undefined;
  areaAllies?: { resistancesFrom?: string | undefined; reminder?: string | undefined } | undefined;
  targets: 'self' | 'one' | 'many';
  /** Com `many`: quantos alvos no máximo (Abjure Foes); ausente, os da área. */
  maxTargets?: number | undefined;
  duration?: string | undefined;
  forbidHeavyArmor: boolean;
  note?: string | undefined;
  /** Usada a partir de um ataque que acertou (nota 0083). */
  onHit?:
    | {
        attacks: 'any' | 'unarmed' | 'monk';
        oncePerTurn: boolean;
        rider?: string | undefined;
        afterUse?: string | undefined;
        group?: string | undefined;
        /** Também num ataque que errou (nota 0106). */
        miss?: true | undefined;
        /** O alvo do ataque tem a marca desta magia de quem usa. */
        markedBy?: string | undefined;
        /** Age num segundo alvo a até `within` ft do alvo do ataque. */
        secondTarget?: { within: number } | undefined;
      }
    | undefined;
  /** O alvo é o marcado com este id, e a marca sai com o uso (nota 0085). */
  marked?: string | undefined;
  parts: ResolvedFeaturePart[];
  source: SourceLabel;
}

interface Sourced<T> {
  effect: T;
  originFeatureId?: string | undefined;
  classId?: string | undefined;
  source: SourceLabel;
}

export interface FeatureNumbers {
  bonus: (value: BonusValue, classId: string | undefined) => number;
  scaleLevel: (classId: string | undefined) => number;
  /** CD de magia da classe; `undefined` se ela não conjura. */
  spellDc: (classId: string | undefined) => number | undefined;
}

const atLevel = (dice: string | { byLevel: string[] }, level: number): string => (typeof dice === 'string' ? dice : (dice.byLevel[Math.max(1, level) - 1] ?? '0'));

/**
 * Os efeitos com os números de agora: ficam num ajuste, que não sabe de que
 * classe vieram.
 */
function concreteEffect(effect: BaseEffect, classId: string | undefined, numbers: FeatureNumbers): BaseEffect {
  if (effect.type === 'attack_rider') return { ...effect, dice: atLevel(effect.dice, numbers.scaleLevel(classId)) };
  if (effect.type === 'flat_bonus') return { ...effect, value: numbers.bonus(effect.value, classId) };
  return effect;
}

/** Uma parte com os números do personagem (também as opções do dano extra; nota 0085). */
export function resolveFeaturePart(part: FeatureUsePart, classId: string | undefined, numbers: FeatureNumbers): ResolvedFeaturePart {
  if (part.kind === 'heal') {
    const dice = atLevel(part.dice ?? '0', numbers.scaleLevel(classId));
    const bonus = part.bonus.reduce<number>((sum, b) => sum + numbers.bonus(b, classId), 0);
    return { kind: 'heal', dice: addFlat(dice, bonus), minimum: part.minimum ?? 0, temporary: part.temporary === true, chosen: part.chosen === true };
  }
  if (part.kind === 'save') {
    // CD de magia da classe, ou 8 + proficiência + atributo (Breath Weapon, Intimidating Presence).
    const base = 8 + numbers.bonus({ proficiency: 1 }, classId);
    const dc = part.dc === 'spell' ? (numbers.spellDc(classId) ?? base) : base + numbers.bonus({ ability: part.dc.ability }, classId);
    const damage = part.damage
      ? {
          dice: addFlat(atLevel(part.damage.dice, numbers.scaleLevel(classId)), part.damage.bonus.reduce<number>((sum, b) => sum + numbers.bonus(b, classId), 0)),
          type: part.damage.type,
          ...(part.damage.exceptTypes ? { exceptTypes: part.damage.exceptTypes } : {}),
        }
      : undefined;
    return {
      kind: 'save',
      ability: part.ability,
      dc,
      ...(damage ? { damage } : {}),
      onSuccess: part.onSuccess,
      conditions: part.conditions,
      endsOnDamage: part.endsOnDamage === true,
      ...(part.onlyTypes ? { onlyTypes: part.onlyTypes } : {}),
      ...(part.until !== undefined ? { until: part.until } : {}),
      ...(part.maxSize !== undefined ? { maxSize: part.maxSize } : {}),
      ...(part.failNote !== undefined ? { failNote: part.failNote } : {}),
      ...(part.successEffect !== undefined ? { successEffect: part.successEffect } : {}),
    };
  }
  if (part.kind === 'fail_damage') {
    const count = numbers.bonus(part.count, classId);
    return { kind: 'fail_damage', dice: count > 0 ? `${count}d${part.sides}` : '0', type: part.type };
  }
  if (part.kind === 'inspire') return { kind: 'inspire', dice: atLevel(part.dice, numbers.scaleLevel(classId)) };
  if (part.kind === 'buff') return { ...part, effects: part.effects.map((e) => concreteEffect(e, classId, numbers)) };
  if (part.kind === 'recover_slots') {
    if (part.pact !== undefined) return { kind: 'recover_slots', pact: part.pact };
    const { levels } = part;
    const value = levels === undefined ? 0 : typeof levels === 'object' && 'byLevel' in levels ? (levels.byLevel[Math.max(1, numbers.scaleLevel(classId)) - 1] ?? 0) : numbers.bonus(levels, classId);
    return { kind: 'recover_slots', levels: Math.max(0, value), maxSlotLevel: part.maxSlotLevel ?? 9 };
  }
  if (part.kind === 'split_heal') return { kind: 'split_heal', total: Math.max(0, numbers.bonus(part.total, classId)), bloodied: part.bloodied === true, upToHalf: part.upToHalf === true };
  if (part.kind === 'create_slot') return { kind: 'create_slot', ...(part.level !== undefined ? { level: part.level } : {}), ...(part.perUse ? { perUse: part.perUse } : {}) };
  if (part.kind === 'regain') {
    const { amount } = part;
    if (amount === undefined) return { kind: 'regain', resource: part.resource };
    const value = typeof amount === 'object' && 'byLevel' in amount ? (amount.byLevel[Math.max(1, numbers.scaleLevel(classId)) - 1] ?? 0) : numbers.bonus(amount, classId);
    return { kind: 'regain', resource: part.resource, amount: Math.max(0, value) };
  }
  return part;
}

/**
 * As características que o personagem pode usar; a de mesmo id que vem depois
 * substitui, as extensões somam partes e `costs` dá o custo quando os usos
 * acabam (o último vale).
 */
export function resolveFeatureUses(
  uses: readonly Sourced<FeatureUse>[],
  extensions: readonly Sourced<FeatureUseExtension>[],
  numbers: FeatureNumbers,
  costs: readonly Extract<Effect, { type: 'feature_use_cost' }>[] = [],
): SheetFeatureUse[] {
  const found = new Map<string, SheetFeatureUse>();
  for (const { effect, classId, source, originFeatureId } of uses) {
    const fallback = costs.findLast((c) => c.use === effect.id);
    found.set(effect.id, {
      id: effect.id,
      ...(originFeatureId !== undefined ? { originFeatureId } : {}),
      name: effect.name,
      ...(effect.action !== undefined ? { action: effect.action } : {}),
      ...(effect.cost
        ? { cost: { resourceId: effect.cost.resource, amount: effect.cost.amount, ...(fallback ? { fallback: { resourceId: fallback.resource, amount: fallback.amount } } : {}) } }
        : {}),
      ...(effect.during !== undefined ? { during: effect.during } : {}),
      ...(effect.slotCost ? { slotCost: { minLevel: effect.slotCost.minLevel ?? 1, maxLevel: effect.slotCost.maxLevel ?? 9 } } : {}),
      ...(effect.whenEmpty !== undefined ? { whenEmpty: effect.whenEmpty } : {}),
      ...(effect.oncePerTurn ? { oncePerTurn: true as const } : {}),
      ...(effect.area ? { area: effect.area } : {}),
      ...(effect.areaAllies ? { areaAllies: effect.areaAllies } : {}),
      targets: effect.targets,
      ...(effect.maxTargets !== undefined ? { maxTargets: Math.max(1, numbers.bonus(effect.maxTargets, classId)) } : {}),
      ...(effect.duration !== undefined ? { duration: effect.duration } : {}),
      forbidHeavyArmor: effect.forbidHeavyArmor === true,
      ...(effect.note !== undefined ? { note: effect.note } : {}),
      ...(effect.onHit
        ? {
            onHit: {
              attacks: effect.onHit.attacks,
              oncePerTurn: effect.onHit.oncePerTurn === true,
              ...(effect.onHit.rider !== undefined ? { rider: effect.onHit.rider } : {}),
              ...(effect.onHit.afterUse !== undefined ? { afterUse: effect.onHit.afterUse } : {}),
              ...(effect.onHit.group !== undefined ? { group: effect.onHit.group } : {}),
              ...(effect.onHit.miss ? { miss: true as const } : {}),
              ...(effect.onHit.markedBy !== undefined ? { markedBy: effect.onHit.markedBy } : {}),
              ...(effect.onHit.secondTarget ? { secondTarget: { within: effect.onHit.secondTarget.within } } : {}),
            },
          }
        : {}),
      ...(effect.marked !== undefined ? { marked: effect.marked } : {}),
      parts: effect.parts.map((p) => resolveFeaturePart(p, classId, numbers)),
      source,
    });
  }
  for (const { effect, classId } of extensions) {
    const use = found.get(effect.use);
    if (!use) continue;
    const part = resolveFeaturePart(effect.part, classId, numbers);
    // Um estado a mais soma os efeitos ao estado da característica, num ajuste só (Mindless Rage na Rage; nota 0112).
    const state = part.kind === 'buff' ? use.parts.findIndex((p) => p.kind === 'buff') : -1;
    const base = use.parts[state];
    if (part.kind === 'buff' && base?.kind === 'buff') {
      found.set(effect.use, { ...use, parts: use.parts.map((p, i) => (i === state ? { ...base, effects: [...base.effects, ...part.effects] } : p)) });
    } else found.set(effect.use, { ...use, parts: [...use.parts, part] });
  }
  return [...found.values()];
}

/** Arma de Monge (Martial Arts; nota 0083): corpo a corpo simples, ou marcial com a propriedade Light. */
export function isMonkWeapon(weapon: Pick<Item & { kind: 'weapon' }, 'category' | 'attackKind' | 'properties'>): boolean {
  return weapon.attackKind === 'melee' && (weapon.category === 'simple' || weapon.properties.includes('light'));
}

/** Usos que a característica tira de uma reserva à escolha (Lay On Hands). */
export const isPoolUse = (use: Pick<SheetFeatureUse, 'parts'>): boolean => use.parts.some((p) => p.kind === 'pool_heal' || p.kind === 'pool_restore');

/** As condições que a reserva termina, com o custo de cada uma. */
export function poolConditions(use: Pick<SheetFeatureUse, 'parts'>): { condition: Exclude<Condition, 'exhaustion'>; cost: number }[] {
  return use.parts.flatMap((p) => (p.kind === 'pool_restore' ? p.conditions.map((condition) => ({ condition, cost: p.cost })) : []));
}

/** Veste armadura pesada (Rage não entra nem continua). */
export function wearsHeavyArmor(inventory: Inventory, findItem: (id: string) => Item | undefined): boolean {
  return inventory.items.some((entry) => {
    if (!entry.equipped) return false;
    const item = findItem(entry.itemId);
    const baseId = item?.kind === 'magic_item' ? (entry.baseItemId ?? (item.base?.ids.length === 1 ? item.base.ids[0] : undefined)) : undefined;
    const physical = baseId !== undefined ? findItem(baseId) : item;
    return physical?.kind === 'armor' && physical.category === 'heavy';
  });
}

/** O estado acabou: uma condição que o encerra, armadura pesada ou a morte. */
export function featureEnded(
  endsOn: NonNullable<PartOf<'buff'>['endsOn']>,
  state: { conditions: readonly Condition[]; heavyArmor: boolean; dead: boolean },
): boolean {
  const conditions = effectiveConditions(state.conditions);
  return state.dead || endsOn.some((e) => (e === 'heavy_armor' ? state.heavyArmor : conditions.has(e)));
}
