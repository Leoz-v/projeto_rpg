import type { Creature } from '../schemas/creature';
import type { CreatureType, DamageType } from '../schemas/common';
import type { Effect } from '../schemas/effect';
import type { TriggerMoment } from '../schemas/effect';
import type { ConditionRoll } from './conditions';
import { evaluatePredicate, type PredicateContext } from './predicates';
import type { AttacksAgainst, Contribution, D20Rule, Defenses, SourceLabel } from './types';

/**
 * Efeitos de magia num monstro (nota 0062). O monstro não tem ficha: o bloco
 * publicado fica intacto, e os efeitos do catálogo entram por cima na CA, nas
 * defesas e nos Testes d20. O que o bloco não sabe interpretar (dano extra,
 * efeito condicional) é apontado para o mestre acompanhar.
 */

/** Um conjunto de efeitos com o nome que aparece no log ("Bane (Morg)"). */
export interface NamedEffects {
  name: string;
  effects: readonly Effect[];
}

interface Sourced {
  effect: Effect;
  source: SourceLabel;
}

/** O efeito vale no bloco sem mais contexto. */
function supported(effect: Effect): boolean {
  if (effect.when) return situationalAttack(effect) !== undefined;
  switch (effect.type) {
    case 'flat_bonus':
      return typeof effect.value === 'number' && (effect.target === 'ac' || effect.target === 'initiative' || effect.target.startsWith('save.') || effect.target.startsWith('attack.') || effect.target.startsWith('check.') || effect.target.startsWith('skill.'));
    case 'advantage':
    case 'disadvantage':
    case 'd20_bonus':
    case 'resistance':
    case 'vulnerability':
    case 'immunity':
    case 'minimum_ac':
    case 'attacks_against':
    case 'reminder':
    case 'death_ward': // O Host aplica no dano do token (Death Ward; nota 0139).
    case 'max_healing': // E na cura do token (Beacon of Hope; nota 0140).
    case 'mirror_image': // E nos ataques contra ele (Mirror Image e Sanctuary; nota 0141).
    case 'sanctuary':
    case 'revealed': // E nas condições do token, no que o barra e nos acertos nele (nota 0142).
    case 'condition_ward':
    case 'hit_retaliation':
    case 'damage_penalty':
    case 'size_change': // E no tamanho do token (Enlarge/Reduce; nota 0143).
      return true;
    case 'extra_damage':
      // Nas ações de ataque do bloco, que não separa arma de ataque natural (Enlarge; nota 0143).
      return effect.scope === undefined;
    case 'target_damage':
      // A marca no alvo vale para quem conjurou; a distância dele não é do bloco.
      return effect.within === undefined;
    default:
      return false;
  }
}

const ATTACK_ABILITY_NAME: Record<string, string> = { str: 'Força', dex: 'Destreza' };

/**
 * Vantagem ou Desvantagem nos ataques com um atributo (Ray of Enfeeblement:
 * os ataques com Força; nota 0142): o bloco não diz o atributo do ataque,
 * então vira lembrete no ataque do monstro.
 */
function situationalAttack(effect: Effect): { kind: 'advantage' | 'disadvantage'; ability: string } | undefined {
  if ((effect.type !== 'advantage' && effect.type !== 'disadvantage') || !effect.when || !('attackAbility' in effect.when)) return undefined;
  if (effect.target !== 'attack.all' && !effect.target.startsWith('attack.')) return undefined;
  return { kind: effect.type, ability: effect.when.attackAbility };
}

/** Há efeitos que o bloco do monstro não aplica: o mestre acompanha. */
export const hasUnsupportedCreatureEffect = (effects: readonly Effect[]): boolean => effects.some((e) => !supported(e));

/** Só os efeitos que valem, com a fonte. */
const sourced = (list: readonly NamedEffects[]): Sourced[] =>
  list.flatMap(({ name, effects }) => effects.filter(supported).map((effect) => ({ effect, source: { kind: 'rule', id: 'spell_effect', name } })));

/** CA do bloco com os bônus e, por fim, o mínimo (Barkskin). */
export interface CreatureAcContribution { label: string; value: number; kind: 'base' | 'bonus' | 'minimum' }

/** The same arithmetic drives both combat CA and its visible attributions. */
export function creatureAcDetails(base: readonly CreatureAcContribution[], list: readonly NamedEffects[]): { ac: number; breakdown: CreatureAcContribution[] } {
  const breakdown = [...base];
  let ac = base.reduce((sum, entry) => sum + entry.value, 0);
  let floor: { label: string; value: number } = { label: 'CA mínima', value: 0 };
  for (const { effect, source } of sourced(list)) {
    if (effect.type === 'flat_bonus' && effect.target === 'ac' && typeof effect.value === 'number') {
      ac += effect.value;
      breakdown.push({ label: source.name, value: effect.value, kind: 'bonus' });
    } else if (effect.type === 'minimum_ac' && effect.value > floor.value) floor = { label: source.name, value: effect.value };
  }
  if (ac < floor.value) {
    breakdown.push({ label: `${floor.label} (mínimo ${floor.value})`, value: floor.value - ac, kind: 'minimum' });
    ac = floor.value;
  }
  return { ac, breakdown };
}

export function creatureAc(base: number, list: readonly NamedEffects[]): number {
  return creatureAcDetails([{ label: 'CA do bloco', value: base, kind: 'base' }], list).ac;
}
/** Resistências, vulnerabilidades e imunidades dos efeitos, somadas às do bloco. */
export function withEffectDefenses(defenses: Defenses, list: readonly NamedEffects[]): Defenses {
  const out: Defenses = {
    ...defenses,
    resistances: [...defenses.resistances],
    vulnerabilities: [...defenses.vulnerabilities],
    damageImmunities: [...defenses.damageImmunities],
    conditionImmunities: [...defenses.conditionImmunities],
  };
  const add = (to: { damageType: DamageType; sources: SourceLabel[] }[], damageType: DamageType, source: SourceLabel): void => {
    if (!to.some((d) => d.damageType === damageType)) to.push({ damageType, sources: [source] });
  };
  for (const { effect, source } of sourced(list)) {
    if (effect.type === 'resistance') add(out.resistances, effect.damageType, source);
    else if (effect.type === 'vulnerability') add(out.vulnerabilities, effect.damageType, source);
    else if (effect.type === 'immunity') {
      const { condition } = effect;
      if (effect.damageType) add(out.damageImmunities, effect.damageType, source);
      else if (condition && !out.conditionImmunities.some((c) => c.condition === condition)) out.conditionImmunities.push({ condition, sources: [source] });
    }
  }
  return out;
}

export interface CreatureRollEffects {
  parts: Contribution[];
  advantage: SourceLabel[];
  disadvantage: SourceLabel[];
  bonusDice: { dice: string; subtract: boolean; source: SourceLabel }[];
  /** O que depende do atributo do ataque, que o bloco não diz: lembrete. */
  situational: { kind: 'advantage' | 'disadvantage'; source: SourceLabel; note: string }[];
}

/** Os alvos do catálogo que esta rolagem consulta (docs/effects-spec.md, seção 4). */
function rollTargets(roll: ConditionRoll): string[] {
  switch (roll.kind) {
    case 'attack':
      return ['d20_test', 'attack.all', ...(roll.attackKind === 'spell' ? [] : ['attack.weapon']), ...(roll.attackKind ? [`attack.${roll.attackKind}`] : [])];
    case 'save':
      return ['d20_test', 'save.all', ...(roll.deathSave ? ['death_save'] : []), ...(roll.ability ? [`save.${roll.ability}`] : [])];
    case 'initiative':
      // Iniciativa é um teste de Destreza.
      return ['d20_test', 'check.all', 'check.dex', 'initiative'];
    case 'check':
      return ['d20_test', 'check.all', ...(roll.proficient ? ['check.proficient'] : []), ...(roll.ability ? [`check.${roll.ability}`] : []), ...(roll.skill ? [`skill.${roll.skill}`] : [])];
  }
}

/** O que os efeitos fazem num Teste d20 do monstro. */
export function creatureRollEffects(list: readonly NamedEffects[], roll: ConditionRoll): CreatureRollEffects {
  const targets = rollTargets(roll);
  const out: CreatureRollEffects = { parts: [], advantage: [], disadvantage: [], bonusDice: [], situational: [] };
  for (const { effect, source } of sourced(list)) {
    if (!('target' in effect) || !targets.includes(effect.target)) continue;
    const situational = situationalAttack(effect);
    if (situational) {
      out.situational.push({ kind: situational.kind, source, note: `ataque com ${ATTACK_ABILITY_NAME[situational.ability] ?? situational.ability}` });
      continue;
    }
    if (effect.type === 'flat_bonus' && typeof effect.value === 'number') out.parts.push({ label: source.name, value: effect.value, source });
    else if (effect.type === 'advantage') out.advantage.push(source);
    else if (effect.type === 'disadvantage') out.disadvantage.push(source);
    else if (effect.type === 'd20_bonus') out.bonusDice.push({ dice: effect.dice, subtract: effect.subtract === true, source });
  }
  return out;
}

/** `attacks_against` dos efeitos de um monstro. */
export function creatureAttacksAgainst(list: readonly NamedEffects[]): AttacksAgainst[] {
  return sourced(list).flatMap(({ effect, source }) =>
    effect.type === 'attacks_against' ? [{ mode: effect.mode, ...(effect.from ? { from: effect.from } : {}), ...(effect.note !== undefined ? { note: effect.note } : {}), source }] : [],
  );
}

/** Lembretes dos efeitos de um monstro, por momento do combate. */
export function creatureReminders(list: readonly NamedEffects[], on: TriggerMoment): { source: string; text: string }[] {
  return sourced(list).flatMap(({ effect, source }) => (effect.type === 'reminder' && effect.on === on ? [{ source: source.name, text: effect.note }] : []));
}

/**
 * O que os efeitos do alvo fazem num ataque contra ele (Blur, Faerie Fire).
 * Restrito a tipos de criatura (Protection from Evil and Good), precisa do
 * tipo do atacante; sem ele, vira lembrete. `note` é a ressalva do texto, que
 * segue como lembrete junto do efeito.
 */
export function attackedByEffects(
  list: readonly AttacksAgainst[],
  attackerType: CreatureType | undefined,
): { advantage: string[]; disadvantage: string[]; noAdvantage: string[]; miss: string[]; reminders: string[] } {
  const out = { advantage: [] as string[], disadvantage: [] as string[], noAdvantage: [] as string[], miss: [] as string[], reminders: [] as string[] };
  const label = { advantage: 'Vantagem', disadvantage: 'Desvantagem', no_advantage: 'Sem Vantagem', miss: 'Erro automático' } as const;
  for (const { mode, from, note, source } of list) {
    if (from && attackerType === undefined) {
      out.reminders.push(`${label[mode]} possível: ${source.name} (depende do tipo do atacante)`);
      continue;
    }
    if (from && attackerType !== undefined && !from.includes(attackerType)) continue;
    out[mode === 'no_advantage' ? 'noAdvantage' : mode].push(source.name);
    if (note !== undefined) out.reminders.push(`${source.name}: ${note}`);
  }
  return out;
}

/**
 * Efeitos dos traços do bloco (nota 0093): Magic Resistance, Pack Tactics,
 * Bloodied Frenzy, Sunlight Sensitivity. Diferente dos efeitos de magia, eles
 * podem ter `when`, avaliado com o estado do monstro e a rolagem; o que o
 * Host não sabe (ou tem `note`) vira lembrete.
 */
export const creatureTraits = (creature: Pick<Creature, 'traits'>): NamedEffects[] =>
  creature.traits.filter((t) => t.effects.length > 0).map((t) => ({ name: t.name, effects: t.effects }));

export interface CreatureTraitRoll {
  advantage: SourceLabel[];
  disadvantage: SourceLabel[];
  rules: (D20Rule & { source: SourceLabel })[];
  reminders: string[];
}

const traitSource = (name: string): SourceLabel => ({ kind: 'rule', id: 'trait', name });

/** A regra do d20 num monstro; o mínimo pelo valor de um atributo fica com o mestre. */
function monsterRule(effect: Extract<Effect, { type: 'd20_rule' }>): D20Rule | undefined {
  switch (effect.rule) {
    case 'reroll':
      return { rule: 'reroll', on: effect.on };
    case 'minimum_die':
      return { rule: 'minimum_die', value: effect.value };
    case 'minimum_total':
      return typeof effect.value === 'number' ? { rule: 'minimum_total', value: effect.value } : undefined;
    case 'count_as_20':
      return { rule: 'count_as_20', min: effect.min };
    case 'auto_success':
      return { rule: 'auto_success' };
  }
}

/** O que os traços fazem num Teste d20 do monstro, com o contexto da rolagem. */
export function creatureTraitRoll(traits: readonly NamedEffects[], roll: ConditionRoll, context: PredicateContext): CreatureTraitRoll {
  const targets = rollTargets(roll);
  const out: CreatureTraitRoll = { advantage: [], disadvantage: [], rules: [], reminders: [] };
  for (const { name, effects } of traits) {
    for (const effect of effects) {
      if (effect.type !== 'advantage' && effect.type !== 'disadvantage' && effect.type !== 'd20_rule') continue;
      if (!targets.includes(effect.target)) continue;
      const holds = effect.when ? evaluatePredicate(effect.when, context) : true;
      if (holds === false) continue;
      const source = traitSource(name);
      const label = effect.type === 'advantage' ? 'Vantagem' : effect.type === 'disadvantage' ? 'Desvantagem' : 'Regra';
      if (holds === undefined || effect.note !== undefined) {
        const reminder = `${label} possível: ${name}${effect.note !== undefined ? ` (${effect.note})` : ''}`;
        if (!out.reminders.includes(reminder)) out.reminders.push(reminder);
        continue;
      }
      if (effect.type === 'advantage') out.advantage.push(source);
      else if (effect.type === 'disadvantage') out.disadvantage.push(source);
      else {
        const rule = monsterRule(effect);
        if (rule) out.rules.push({ ...rule, source });
        else out.reminders.push(`Regra possível: ${name} (o mestre confere)`);
      }
    }
  }
  return out;
}

/**
 * `attacks_against` dos traços do monstro alvo (Blurred Form, Greater Magic
 * Resistance), com o `when` avaliado pelo estado do alvo e pelo ataque que
 * chega; desconhecido, vira lembrete.
 */
export function creatureTraitAttacksAgainst(traits: readonly NamedEffects[], context: PredicateContext): { list: AttacksAgainst[]; reminders: string[] } {
  const list: AttacksAgainst[] = [];
  const reminders: string[] = [];
  for (const { name, effects } of traits) {
    for (const effect of effects) {
      if (effect.type !== 'attacks_against') continue;
      const holds = effect.when ? evaluatePredicate(effect.when, context) : true;
      if (holds === false) continue;
      if (holds === undefined) {
        reminders.push(`${name}: pode valer neste ataque, a mesa confere`);
        continue;
      }
      list.push({ mode: effect.mode, ...(effect.from ? { from: effect.from } : {}), ...(effect.note !== undefined ? { note: effect.note } : {}), source: traitSource(name) });
    }
  }
  return { list, reminders };
}
