import type { Effect, SpellBoostFilter } from '../schemas/effect';
import type { DamageType, RepeatStage } from '../schemas/common';
import { isReactionCastingTime, type Spell, type SpellPart } from '../schemas/spell';
import type { SheetSpellBoost } from './types';
import type { Rng } from './dice';

// SRD uses "feet", while portable compendia also use "ft". The editor
// uses the singular "foot" for a quantity of one. Keep the actual text intact.
export function spellRangeFeet(range: string): number | undefined {
  const match = /^(\d+(?:\.\d+)?)\s*(?:feet|foot|ft)\b/i.exec(range.trim());
  const feet = match ? Number(match[1]) : undefined;
  return feet !== undefined && Number.isFinite(feet) && feet > 0 && feet <= Number.MAX_SAFE_INTEGER ? feet : undefined;
}

type PartOf<K extends SpellPart['kind']> = Extract<SpellPart, { kind: K }>;

/**
 * Resolução das magias (notas 0054 e 0056): a parte estruturada da magia
 * (`resolution`) vira dados concretos para um conjurador e um espaço. O
 * motor só calcula a expressão; quem rola, contra quais alvos e com qual
 * bônus de ataque ou CD é a mesa (Fase 7, PR 2).
 *
 * SRD 5.2.1:
 * - "Using a Higher-Level Spell Slot": os dados por círculo acima do da magia;
 * - "Cantrip Upgrade": nos níveis 5, 11 e 17 do personagem, o truque rola
 *   mais dados (ou cria mais raios, no Eldritch Blast).
 */

/** Patamar do truque pelo nível do personagem: 1 (níveis 1–4), 2 (5–10), 3 (11–16), 4 (17+). */
export function cantripTier(characterLevel: number): 1 | 2 | 3 | 4 {
  if (characterLevel >= 17) return 4;
  if (characterLevel >= 11) return 3;
  if (characterLevel >= 5) return 2;
  return 1;
}

// --- Expressões de dados -------------------------------------------------------

interface Terms {
  /** Quantidade por denominação, na ordem em que aparece. */
  dice: Map<string, number>;
  flat: number;
}

function parseTerms(expression: string): Terms {
  const terms: Terms = { dice: new Map(), flat: 0 };
  for (const match of expression.matchAll(/([+-]?)(\d+)(?:d(\d+|[abeg-z]))?/g)) {
    const sign = match[1] === '-' ? -1 : 1;
    const value = sign * Number(match[2]);
    if (match[3] === undefined) terms.flat += value;
    else terms.dice.set(match[3], (terms.dice.get(match[3]) ?? 0) + value);
  }
  return terms;
}

function formatTerms(terms: Terms): string {
  const parts: string[] = [];
  for (const [sides, count] of terms.dice) {
    if (count !== 0) parts.push(`${count < 0 ? '-' : parts.length > 0 ? '+' : ''}${Math.abs(count)}d${sides}`);
  }
  if (terms.flat !== 0 || parts.length === 0) parts.push(`${terms.flat < 0 ? '-' : parts.length > 0 ? '+' : ''}${Math.abs(terms.flat)}`);
  return parts.join('');
}

/** Soma `extra` a `base` `times` vezes, juntando dados iguais: `8d6` + 2 × `1d6` = `10d6`. */
export function addDice(base: string, extra: string, times = 1): string {
  const terms = parseTerms(base);
  const more = parseTerms(extra);
  for (const [sides, count] of more.dice) terms.dice.set(sides, (terms.dice.get(sides) ?? 0) + count * times);
  terms.flat += more.flat * times;
  return formatTerms(terms);
}

/** Multiplica só os dados (não os números fixos): `1d10` × 3 = `3d10`. */
export function multiplyDice(expression: string, factor: number): string {
  const terms = parseTerms(expression);
  for (const [sides, count] of terms.dice) terms.dice.set(sides, count * factor);
  return formatTerms(terms);
}

/** Soma um número fixo (o modificador de conjuração): `1d8` + 3 = `1d8+3`, `1d8` − 1 = `1d8-1`. */
export function addFlat(expression: string, value: number): string {
  const terms = parseTerms(expression);
  terms.flat += value;
  return formatTerms(terms);
}

// --- Partes da magia -------------------------------------------------------------

export interface SpellCastOptions {
  /** Círculo do espaço gasto; ausente, o da magia. Truques ignoram. */
  slotLevel?: number | undefined;
  /** Nível total do personagem (melhoria dos truques). */
  characterLevel: number;
  /** Modificador do atributo de conjuração de quem conjura. */
  modifier: number;
}

export interface ResolvedSpellDamage {
  dice: string;
  /** Um tipo, ou os tipos entre os quais quem conjura escolhe. */
  type: DamageType | DamageType[];
}

export interface ResolvedSpellOption {
  label: string;
  effects: Effect[];
}

/**
 * Uma parte da magia com os dados e a quantidade já calculados para quem
 * conjura. Ataque e dano direto: `count` ataques ou projéteis (1 sem
 * `count`). Salvaguarda, cura e condição: `count` é o máximo de alvos, e sem
 * ele não há limite. A cura vem como expressão de dados ou `full`.
 */
export type ResolvedSpellPart =
  | Omit<PartOf<'teleport'>,'distancePerSlotFeet'>
  /** `bonusOnce`: somado à primeira rolagem de dano só (Empowered Evocation num ataque de vários raios; nota 0103). */
  | (Omit<PartOf<'attack'>, 'damage' | 'count'> & { damage: ResolvedSpellDamage[]; count: number; bonusOnce?: number | undefined })
  | (Omit<PartOf<'damage'>, 'damage' | 'count'> & { damage: ResolvedSpellDamage[]; count: number; bonusOnce?: number | undefined })
  | (Omit<PartOf<'save'>, 'damage' | 'count' | 'options' | 'repeat'> & { options: ResolvedSpellOption[]; damage: ResolvedSpellDamage[]; count?: number | undefined; repeat?: ResolvedSpellRepeat | undefined })
  | (Omit<PartOf<'heal'>, 'healing' | 'count'> & { /** Expressão de dados, ou `full` (todos os PV). */ healing: string; count?: number | undefined })
  | (Omit<PartOf<'condition'>, 'count'> & { count?: number | undefined })
  | (Omit<PartOf<'revive'>, 'count'> & { count?: number | undefined })
  | (Omit<PartOf<'cure'>, 'count'> & { count?: number | undefined })
  | (Omit<PartOf<'buff'>, 'count' | 'upcast' | 'variants' | 'options'> & { options: ResolvedSpellOption[]; count?: number | undefined })
  /** O True Strike (nota 0143): `extra`, o dano extra do tipo `damageType` no nível de quem conjura. */
  | (Omit<PartOf<'weapon_attack'>, 'extra' | 'count'> & { extra?: string | undefined; count?: number | undefined });

/** A salvaguarda repetida com o dano já calculado (nota 0144). */
export interface ResolvedSpellRepeat {
  at?: 'turn_end' | 'turn_start' | 'action' | undefined;
  onDamage?: 'normal' | 'advantage' | undefined;
  damage?: ResolvedSpellDamage[] | undefined;
  whileCondition?: Exclude<PartOf<'save'>['onFailConditions'][number], 'exhaustion'> | undefined;
  ability?: PartOf<'save'>['ability'] | undefined;
  stage?: RepeatStage | undefined;
}

/**
 * Partes que podem ser resolvidas junto da conjuração. O catálogo não guarda
 * o momento de todas as partes: efeitos alternativos, reativos ou posteriores
 * ficam no chat. Magias duradouras de dano/salvaguarda novas são manuais até
 * sua resolução inicial ser conferida; a duração sozinha não define o momento.
 * Os índices continuam sendo os de resolution (e de resolveSpellParts).
 */
const INITIAL_MULTI_PARTS: Readonly<Record<string, readonly number[]>> = {
  acid_arrow: [0],
  ice_knife: [0, 1],
  vitriolic_sphere: [0],
  earthquake: [0],
  ensnaring_strike: [0],
  geas: [0],
  phantasmal_force: [0],
  searing_smite: [0],
  storm_of_vengeance: [0],
  tsunami: [0],
  wall_of_ice: [0],
  wall_of_thorns: [0],
};

const INITIAL_LASTING_ROLLS = new Set([
  'animal_friendship', 'arcane_sword', 'bane', 'bestow_curse', 'black_tentacles',
  'blade_barrier', 'blindness_deafness', 'call_lightning', 'charm_monster',
  'charm_person', 'cloudkill', 'conjure_fey', 'contagion', 'dominate_beast',
  'dominate_monster', 'dominate_person', 'entangle', 'faerie_fire', 'fear',
  'flesh_to_stone', 'grease', 'guiding_bolt', 'heat_metal', 'hideous_laughter',
  'hold_monster', 'hold_person', 'hypnotic_pattern', 'incendiary_cloud',
  'insect_plague', 'irresistible_dance', 'mass_suggestion', 'mind_spike',
  'moonbeam', 'phantasmal_killer', 'ray_of_enfeeblement', 'shining_smite',
  'sleep', 'slow', 'spiritual_weapon', 'suggestion', 'sunbeam',
  'vampiric_touch', 'wall_of_fire', 'weird', 'wind_wall',
]);

export function initialSpellPartIndices(spell: Pick<Spell, 'id' | 'duration' | 'castingTime' | 'resolution'>): number[] {
  if (isReactionCastingTime(spell.castingTime)) return [];
  const { resolution } = spell;
  if (resolution.length > 1) {
    const legacy=new Set(INITIAL_MULTI_PARTS[spell.id]??[]);
    return resolution.flatMap((part,index)=>{
      if(part.kind==='teleport'&&part.timing!==undefined)return part.timing==='cast'?[index]:[];
      return legacy.has(index)?[index]:[];
    });
  }
  const part = resolution[0];
  if (!part || (part.kind === 'save' && part.zone) || (part.kind === 'buff' && part.reaction)) return [];
  if(part.kind==='teleport'&&part.timing!==undefined)return part.timing==='cast'?[0]:[];
  if (spell.duration === 'Instantaneous' || INITIAL_LASTING_ROLLS.has(spell.id)) return [0];
  return part.kind === 'buff' || part.kind === 'condition' || part.kind === 'heal' || part.kind === 'cure' || part.kind === 'revive' ? [0] : [];
}

export function resolveSpellParts(spell: Spell, options: SpellCastOptions): ResolvedSpellPart[] {
  const above = spell.level === 0 ? 0 : Math.max(0, (options.slotLevel ?? spell.level) - spell.level);
  const tier = spell.level === 0 ? cantripTier(options.characterLevel) : 1;
  const amount = (d: { dice: string; perSlot?: string | undefined; addModifier?: true | undefined }): string => {
    let dice = d.perSlot ? addDice(d.dice, d.perSlot, above) : d.dice;
    if (spell.cantripUpgrade === 'damage') dice = multiplyDice(dice, tier);
    return d.addModifier ? addFlat(dice, options.modifier) : dice;
  };
  const total = (count: SpellPart['count']): number => {
    const base = (count?.base ?? 1) + (count?.perSlot ?? 0) * above;
    return spell.cantripUpgrade === 'count' ? base * tier : base;
  };
  const repeated = (effects: readonly Effect[]): Effect[] => Array.from({ length: above }, () => effects).flat();
  const resolvedOptions = (list: PartOf<'buff'>['options']): ResolvedSpellOption[] => list.map((o) => ({ label: o.label, effects: [...o.effects, ...repeated(o.upcast)] }));
  const slot = Math.max(spell.level, options.slotLevel ?? spell.level);
  return spell.resolution.map((part): ResolvedSpellPart => {
    switch (part.kind) {
      case 'teleport': {
        const {distancePerSlotFeet,...resolved}=part;
        return {...resolved,distanceFeet:Math.min(10000,part.distanceFeet+above*(distancePerSlotFeet??0))};
      }
      case 'attack':
      case 'damage': {
        const { damage, count, ...rest } = part;
        return { ...rest, damage: damage.map((d) => ({ dice: amount(d), type: d.type })), count: total(count) };
      }
      case 'save': {
        const { damage, count, options: choices, repeat, ...rest } = part;
        const resolved = damage.map((d) => ({ dice: amount(d), type: d.type }));
        let again: ResolvedSpellRepeat | undefined;
        if (repeat) {
          const { damage: hurt, ...when } = repeat;
          again = { ...when, ...(hurt !== undefined ? { damage: hurt === 'same' ? resolved : hurt.map((d) => ({ dice: amount(d), type: d.type })) } : {}) };
        }
        return { ...rest, options: resolvedOptions(choices), damage: resolved, ...(count ? { count: total(count) } : {}), ...(again ? { repeat: again } : {}) };
      }
      case 'heal': {
        const { healing, count, ...rest } = part;
        return { ...rest, healing: healing === 'full' ? 'full' : amount(healing), ...(count ? { count: total(count) } : {}) };
      }
      case 'condition': {
        const { count, ...rest } = part;
        return { ...rest, ...(count ? { count: total(count) } : {}) };
      }
      case 'cure':
      case 'revive': {
        const { count, ...rest } = part;
        return { ...rest, ...(count ? { count: total(count) } : {}) };
      }
      case 'weapon_attack': {
        const { extra, count, ...rest } = part;
        const dice = extra.findLast((e) => options.characterLevel >= e.level)?.dice;
        return { ...rest, ...(dice !== undefined ? { extra: dice } : {}), ...(count ? { count: total(count) } : {}) };
      }
      case 'buff': {
        // Aid: +5 PV, e +5 por círculo acima (os `flat_bonus` do mesmo alvo se somam).
        const { count, upcast, effects, options: choices, variants, ...rest } = part;
        const variant = variants.findLast((v) => (v.slot === undefined || slot >= v.slot) && (v.level === undefined || options.characterLevel >= v.level));
        return { ...rest, effects: [...(variant?.effects ?? effects), ...repeated(upcast)], options: resolvedOptions(choices), ...(count ? { count: total(count) } : {}) };
      }
    }
  });
}

/**
 * Os danos de uma parte com o tipo já decidido: quem conjura escolhe entre os
 * tipos da lista (Chromatic Orb). `undefined` se a parte pede a escolha e ela
 * falta ou não está na lista; uma escolha numa parte sem lista é ignorada.
 */
export function spellDamageWith(damage: readonly ResolvedSpellDamage[], chosen: DamageType | undefined): { dice: string; type: DamageType }[] | undefined {
  const result: { dice: string; type: DamageType }[] = [];
  for (const d of damage) {
    if (typeof d.type === 'string') result.push({ dice: d.dice, type: d.type });
    else if (chosen !== undefined && d.type.includes(chosen)) result.push({ dice: d.dice, type: chosen });
    else return undefined;
  }
  return result;
}

/** O valor máximo da expressão, sem dados: `2d8+3` = `19` (Supreme Healing). */
export function maxDice(expression: string, catalog?: Pick<Rng, 'customFaces'>): string {
  if (!/d[abeg-z]/u.test(expression)) {
    const terms = parseTerms(expression);
    let max = terms.flat;
    for (const [sides, count] of terms.dice) max += Number(sides) * count;
    return String(Math.max(0, max));
  }
  let total = 0;
  // Keep independent plus/minus terms separate: subtracting one die uses its lowest score.
  for (const [, operator, amount, denomination] of expression.matchAll(/([+-]?)(\d+)(?:d(\d+|[abeg-z]))?/gu)) {
    const negative = operator === '-';
    let value = 1;
    if (denomination !== undefined && /^[abeg-z]$/u.test(denomination)) {
      const scores = catalog?.customFaces?.(denomination);
      // A sheet preview without the die still shows the original formula.
      if (!scores?.length) return expression;
      value = negative ? Math.min(...scores) : Math.max(...scores);
    } else if (denomination !== undefined && !negative) {
      value = Number(denomination);
    }
    total += (negative ? -1 : 1) * Number(amount) * value;
  }
  return String(Math.max(0, total));
}

// --- Reforços ao conjurar (nota 0103) ------------------------------------------

/** Como a magia foi conjurada, para os filtros dos reforços. */
export interface SpellBoostCast {
  /** Classes da ficha que têm a magia (truque ou magia da classe): "Cleric cantrip", "Wizard spell". */
  classIds: readonly string[];
  /** Círculo do espaço gasto; ausente sem espaço (truque, ritual, uso gratuito). */
  slotLevel?: number | undefined;
  campaignDice?: Pick<Rng, 'customFaces'>;
}

/** O reforço vale para esta magia, conjurada assim. */
function boostApplies(boost: SheetSpellBoost, spell: Spell, cast: SpellBoostCast): boolean {
  return spellMatches(boost.spell, spell, cast);
}

/** A magia, conjurada assim, passa no filtro (`spell_boost`, `overchannel`): todas as chaves presentes valem. */
export function spellMatches(filter: SpellBoostFilter, spell: Spell, cast: SpellBoostCast): boolean {
  if (filter.spellId !== undefined && filter.spellId !== spell.id) return false;
  if (filter.classId !== undefined && !cast.classIds.includes(filter.classId)) return false;
  if (filter.school !== undefined && filter.school !== spell.school) return false;
  if (filter.cantrip && spell.level !== 0) return false;
  if (filter.slot && cast.slotLevel === undefined) return false;
  return true;
}

const damaging = (part: ResolvedSpellPart): boolean => (part.kind === 'attack' || part.kind === 'damage' || part.kind === 'save') && part.damage.length > 0;
/** Cura que restaura PV rolando dados: não os PV temporários nem a cura total. */
const restoring = (part: ResolvedSpellPart): part is Extract<ResolvedSpellPart, { kind: 'heal' }> => part.kind === 'heal' && part.healing !== 'full' && part.temporary !== true;
const MAX_HEALING_FIRST: Record<SheetSpellBoost['bonus']['kind'], number> = { max_healing: 0, damage: 1, half_on_miss: 1, healing: 1, self_heal: 1, temp_hp: 1, range: 1, note: 1, die: 1 };

/**
 * Os reforços das características na magia conjurada (`spell_boost`; nota
 * 0103): dano e cura a mais, metade do dano no erro do truque, a cura no
 * máximo e as partes de cura que a característica acrescenta (Blessed Healer,
 * Improved Blessed Strikes). `notes`: o que cada reforço fez, para o registro.
 */
export function applySpellBoosts(spell: Spell, parts: readonly ResolvedSpellPart[], boosts: readonly SheetSpellBoost[], cast: SpellBoostCast): { parts: ResolvedSpellPart[]; notes: string[] } {
  let out = [...parts];
  const notes: string[] = [];
  const active = boosts.filter((b) => boostApplies(b, spell, cast)).sort((a, b) => MAX_HEALING_FIRST[a.bonus.kind] - MAX_HEALING_FIRST[b.bonus.kind]);
  const slot = cast.slotLevel;
  /** Troca as partes que `change` devolve; diz se alguma mudou. */
  const changeParts = (change: (part: ResolvedSpellPart) => ResolvedSpellPart | undefined): boolean => {
    const next = out.map(change);
    out = out.map((part, i) => next[i] ?? part);
    return next.some((part) => part !== undefined);
  };
  for (const { bonus, source } of active) {
    const name = source.name;
    switch (bonus.kind) {
      case 'damage': {
        if (bonus.value <= 0) break;
        let first = true;
        const changed = changeParts((part) => {
          if (!damaging(part) || (bonus.once && !first)) return undefined;
          first = false;
          if (bonus.once && (part.kind === 'attack' || part.kind === 'damage') && part.count > 1) return { ...part, bonusOnce: (part.bonusOnce ?? 0) + bonus.value };
          if (part.kind !== 'attack' && part.kind !== 'damage' && part.kind !== 'save') return undefined;
          const [head, ...rest] = part.damage;
          return head ? { ...part, damage: [{ ...head, dice: addFlat(head.dice, bonus.value) }, ...rest] } : undefined;
        });
        if (changed) notes.push(`${name}: +${bonus.value} de dano${bonus.once ? ' (uma rolagem)' : ''}`);
        break;
      }
      case 'half_on_miss': {
        if (spell.level !== 0) break;
        const changed = changeParts((part) => {
          if (part.kind === 'attack' && part.damage.length > 0 && part.onMiss === undefined) return { ...part, onMiss: 'half' };
          if (part.kind === 'save' && part.damage.length > 0 && part.onSuccess === 'none') return { ...part, onSuccess: 'half' };
          return undefined;
        });
        if (changed) notes.push(`${name}: metade do dano no erro ou no sucesso da salvaguarda, sem outro efeito`);
        break;
      }
      case 'max_healing': {
        if (changeParts((part) => (restoring(part) ? { ...part, healing: maxDice(part.healing, cast.campaignDice) } : undefined))) notes.push(`${name}: dados de cura no máximo`);
        break;
      }
      case 'healing': {
        if (slot === undefined) break;
        const amount = bonus.base + slot;
        if (changeParts((part) => (restoring(part) ? { ...part, healing: addFlat(part.healing, amount) } : undefined))) notes.push(`${name}: +${amount} PV em cada alvo`);
        break;
      }
      case 'self_heal': {
        if (slot === undefined || !out.some(restoring)) break;
        const amount = bonus.base + slot;
        out.push({ kind: 'heal', label: name.slice(0, 100), healing: String(amount), count: 1, endConditions: [] });
        notes.push(`${name}: ${amount} PV para quem conjura, se curar outra criatura`);
        break;
      }
      case 'temp_hp': {
        if (bonus.amount <= 0 || !out.some(damaging)) break;
        out.push({ kind: 'heal', label: name.slice(0, 100), healing: String(bonus.amount), temporary: true, count: 1, endConditions: [] });
        notes.push(`${name}: ${bonus.amount} PV temporários a você ou a uma criatura a até 60 ft, se causar dano`);
        break;
      }
      case 'range': {
        // Só magias com alcance de 10 ft ou mais (Eldritch Spear, Improved Elemental Fury).
        const feet = spellRangeFeet(spell.range);
        if (bonus.feet > 0 && feet !== undefined && feet >= 10) notes.push(`${name}: alcance +${bonus.feet} ft (${feet + bonus.feet} ft)`);
        break;
      }
      case 'note':
        notes.push(`${name}: ${bonus.text}`);
        break;
      case 'die': {
        // O dado da marca (Foe Slayer: o d6 do Hunter's Mark vira d10).
        const sides = String(bonus.sides);
        const changed = changeParts((part) => {
          if (part.kind !== 'buff' || !part.effects.some((e) => e.type === 'target_damage')) return undefined;
          return { ...part, effects: part.effects.map((e) => (e.type === 'target_damage' ? { ...e, dice: e.dice.replace(/d\d+/g, `d${sides}`) } : e)) };
        });
        if (changed) notes.push(`${name}: o dano extra usa d${sides}`);
        break;
      }
    }
  }
  return { parts: out, notes };
}
