import type { Ability, Damage, DamageType } from '../schemas/common';
import type { Creature } from '../schemas/creature';
import type { CriticalHitRule } from '../schemas/homebrew-rules';
import { type D20RollInput, type D20RollResult, rollD20 } from './d20';
import { applyDamage, type DamageInstance, type DamageResult } from './damage';
import { monsterSaveBreakdown, monsterSaveBonus } from './math';
import { type Rng, rollDice } from './dice';
import { rollCriticalDice } from './homebrew-rules';
import type { DamageGroup } from './sheet-roll';
import type { DerivedSheet, Defenses, SourceLabel, WeaponAttack } from './types';

/**
 * Ataque contra um alvo (SRD 5.2.1, "Making an Attack" e "Critical Hits"): o
 * d20 contra a CA, com o 20 natural sempre acertando (e crítico) e o 1
 * natural sempre errando; no acerto, o dano é rolado (dados dobrados no
 * crítico) e passa pelas defesas do alvo (`applyDamage`). O resultado é uma
 * proposta: quem aplica nos PV é o mestre.
 */

/** Defesas de um monstro a partir dos efeitos do bloco de estatísticas (os condicionais ficam de fora, com lembrete). */
export function creatureDefenses(creature: Creature): { defenses: Defenses; reminders: string[] } {
  const source: SourceLabel = { kind: 'rule', id: creature.id, name: creature.name };
  const defenses: Defenses = { damageReductions: [], resistances: [], vulnerabilities: [], damageImmunities: [], conditionImmunities: [] };
  const reminders: string[] = [];
  const add = (list: { damageType: DamageType; sources: SourceLabel[] }[], damageType: DamageType): void => {
    if (!list.some((d) => d.damageType === damageType)) list.push({ damageType, sources: [source] });
  };
  for (const effect of creature.effects) {
    if (effect.type !== 'resistance' && effect.type !== 'vulnerability' && effect.type !== 'immunity') continue;
    if (effect.when || effect.note) {
      reminders.push(`${creature.name}: defesa condicional (${effect.note ?? 'veja o bloco de estatísticas'})`);
      continue;
    }
    if (effect.type === 'resistance') add(defenses.resistances, effect.damageType);
    else if (effect.type === 'vulnerability') add(defenses.vulnerabilities, effect.damageType);
    else if (effect.damageType) add(defenses.damageImmunities, effect.damageType);
    else if (effect.condition) defenses.conditionImmunities.push({ condition: effect.condition, sources: [source] });
  }
  return { defenses, reminders };
}

/** `2d6+1d4+3` → `4d6+2d4+3`: o crítico dobra os dados, não os números fixos. */
export function criticalDice(expression: string): string {
  return expression.replace(/(\d+)d(\d+|[abeg-z])/gu, (_, count: string, sides: string) => `${Number(count) * 2}d${sides}`);
}

/** Dano de uma ação de monstro: cada parte com a sua expressão (o fixo já vem nela, ex.: `1d6+2`). */
export function rollActionDamage(
  damage: readonly Damage[],
  critical: boolean,
  rng: Rng,
  criticalRule: CriticalHitRule = 'srd',
): DamageGroup[] {
  return damage.map((part) => {
    if (critical) {
      const rolled = rollCriticalDice(part.dice, criticalRule, rng);
      return { dice: rolled.dice, type: part.type, rolls: rolled.rolls, total: Math.max(0, rolled.total) };
    }
    const roll = rollDice(part.dice, rng);
    return { dice: part.dice, type: part.type, rolls: roll.rolls, total: Math.max(0, roll.total) };
  });
}

export interface AttackInput {
  d20: D20RollInput;
  targetAc: number;
  /** Rola o dano do acerto (crítico ou não; `hit` falso só com `onMiss`): grupos por tipo e o bônus, que soma ao primeiro grupo. */
  rollDamage: (critical: boolean, hit: boolean, natural: number) => { groups: DamageGroup[]; bonus: number };
  defenses: Defenses;
  /** O acerto vira Acerto Crítico (alvo Paralisado ou Inconsciente a até 5 ft). */
  autoCritical?: boolean | undefined;
  /** No erro, metade do dano (Acid Arrow): rolado sem crítico, cada tipo arredondado para baixo. */
  onMiss?: 'half' | undefined;
  /** O d20 já rolado (o ataque que esperou a inspiração; nota 0079): não rola de novo. */
  rolled?: D20RollResult | undefined;
  /** O ataque erra sozinho, mesmo com 20 natural (Greater Magic Resistance; nota 0093). */
  autoMiss?: boolean | undefined;
  /** Acerta, sem ser crítico (Peerless Aim; nota 0105). */
  autoHit?: boolean | undefined;
  /** O alvo não sofre Acerto Crítico: vira um acerto normal (Adamantine Armor; nota 0116). */
  noCritical?: boolean | undefined;
}

export interface AttackResult {
  roll: D20RollResult;
  hit: boolean;
  critical: boolean;
  damage?: { groups: DamageGroup[]; bonus: number; applied: DamageResult } | undefined;
}

export function resolveAttack(input: AttackInput, rng: Rng): AttackResult {
  const roll = input.rolled ?? rollD20(input.d20, rng);
  const hit = input.autoHit === true || (input.autoMiss !== true && (roll.critical || (!roll.fumble && roll.total >= input.targetAc)));
  if (!hit && input.onMiss !== 'half') return { roll, hit, critical: false };
  const critical = hit && input.noCritical !== true && (roll.critical || input.autoCritical === true);
  const { groups, bonus } = input.rollDamage(critical, hit, roll.natural);
  // O bônus (modificador de atributo, arma mágica) é do dano da arma: entra no primeiro grupo.
  const instances = groups.map((g, i) => {
    const amount = Math.max(0, g.total + (i === 0 ? bonus : 0));
    return { amount: hit ? amount : Math.floor(amount / 2), type: g.type };
  });
  return { roll, hit, critical, damage: { groups, bonus, applied: applyDamage(input.defenses, instances, rng) } };
}

// --- Salvaguardas ------------------------------------------------------------

/** Bônus de salvaguarda de um monstro: o publicado no bloco ou o modificador do atributo. */
export function creatureSaveBonus(creature: Creature, ability: Ability): number {
  return monsterSaveBonus(creature, ability);
}

/** The Host records real components for newly declared proficiency, retaining
 * the original opaque published total for legacy and explicitly overridden saves. */
export function creatureSaveContributions(creature: Creature, ability: Ability): { label: string; value: number }[] {
  const save = monsterSaveBreakdown(creature, ability);
  if (save.published !== undefined || save.declared !== true) return [{ label: 'Salvaguarda do bloco', value: save.total }];
  return [{ label: 'Modificador do atributo', value: save.base }, { label: 'Proficiência', value: save.proficiency }];
}

export interface SaveInput {
  d20: D20RollInput;
  dc: number;
  /** Dano já rolado (uma vez para todos os alvos, SRD 5.2.1 "Damage against Multiple Targets"), por tipo. */
  damage: readonly DamageInstance[];
  /** No sucesso: metade do dano (arredondada para baixo) ou nenhum. */
  onSuccess: 'half' | 'none';
  defenses: Defenses;
  /** Evasion (nota 0086): com `onSuccess: "half"`, o sucesso não sofre dano e a falha sofre metade. */
  evasion?: boolean | undefined;
}

export interface SaveResult {
  roll: D20RollResult;
  success: boolean;
  /** Dano depois do sucesso/falha e das defesas do alvo; ausente sem dano. */
  damage?: DamageResult | undefined;
}

/**
 * Uma criatura faz a salvaguarda contra a CD. Na falha, sofre o dano todo; no
 * sucesso, metade ou nada (cada tipo pela metade, para baixo); depois, as
 * defesas do alvo. Em salvaguardas, o 20 e o 1 naturais não têm efeito especial.
 */
export function resolveSave(input: SaveInput, rng: Rng): SaveResult {
  const roll = rollD20({ ...input.d20, dc: input.dc }, rng);
  const success = roll.success === true;
  if (input.damage.length === 0) return { roll, success };
  return { roll, success, damage: saveDamage(input, success, rng) };
}

/** O dano de uma salvaguarda já decidida (a Resistência Lendária troca a falha por sucesso). */
export function saveDamage(input: Pick<SaveInput, 'damage' | 'onSuccess' | 'defenses' | 'evasion'>, success: boolean, rng: Rng): DamageResult {
  const evading = input.evasion === true && input.onSuccess === 'half';
  const share = (amount: number): number => (success ? (evading || input.onSuccess === 'none' ? 0 : Math.floor(amount / 2)) : evading ? Math.floor(amount / 2) : amount);
  const incoming = input.damage.map((d) => ({ type: d.type, amount: share(d.amount) }));
  return applyDamage(input.defenses, incoming, rng);
}

// --- Ataques no turno (nota 0104) ----------------------------------------------

/** Quantos ataques a ação Attack permite com esta arma: Extra Attack, ou o Thirsting Blade só na arma do pacto. */
export function attacksPerAction(action: DerivedSheet['attackAction'], attack: Pick<WeaponAttack, 'pact'>): number {
  return attack.pact ? action.pactAttacks : action.attacks;
}

/**
 * O bônus de dano do ataque extra da propriedade Light (SRD 5.2.1, "Light"):
 * sem o modificador de atributo, a menos que seja negativo; com Two-Weapon
 * Fighting, fica com ele.
 */
export function lightAttackDamageBonus(bonus: number, abilityModifier: number, twoWeaponFighting: boolean): number {
  return twoWeaponFighting ? bonus : bonus - Math.max(0, abilityModifier);
}
