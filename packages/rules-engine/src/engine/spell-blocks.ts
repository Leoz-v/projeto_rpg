import type { Action } from '../schemas/action';
import type { Creature } from '../schemas/creature';
import type { Spell } from '../schemas/spell';
import type { Scaled, SpellBlock, SpellBlockAction, SpellBlockDamage, SpellBlockVariant } from '../schemas/spell-block';
import { abilityModifier } from './math';

/**
 * O bloco que fica dentro da magia (nota 0126): montado na hora de invocar,
 * com o círculo usado, o ataque, a CD e o modificador de quem conjura e a
 * variante escolhida. O token aponta para ele por um id que leva esses
 * números (`spellBlockId`); `resolveCreature` monta o bloco de volta a partir
 * da magia, então o Host, o IPC e a tela leem o bloco como o de um monstro.
 */

export interface SpellBlockParams {
  spellId: string;
  variantId?: string | undefined;
  level: number;
  attackBonus: number;
  saveDc: number;
  abilityModifier: number;
}

const PREFIX = 'spell_block';
const ID = /^spell_block:([a-z][a-z0-9_]*):([a-z][a-z0-9_]*|-):([1-9]):(-?\d{1,2}):(\d{1,2}):(-?\d{1,2})$/;

/** O id do bloco montado: `spell_block:<magia>:<variante ou ->:<círculo>:<ataque>:<CD>:<modificador>`. */
export function spellBlockId(p: SpellBlockParams): string {
  return `${PREFIX}:${p.spellId}:${p.variantId ?? '-'}:${p.level}:${p.attackBonus}:${p.saveDc}:${p.abilityModifier}`;
}

export function parseSpellBlockId(id: string): SpellBlockParams | undefined {
  const m = ID.exec(id);
  if (!m) return undefined;
  const [, spellId, variant, level, attack, dc, mod] = m;
  if (spellId === undefined || variant === undefined) return undefined;
  return { spellId, ...(variant !== '-' ? { variantId: variant } : {}), level: Number(level), attackBonus: Number(attack), saveDc: Number(dc), abilityModifier: Number(mod) };
}

/** `base` mais `perLevel` por círculo acima de `fromLevel`. */
export function scaled(value: Scaled, level: number): number {
  return value.base + value.perLevel * Math.max(0, level - value.fromLevel);
}

/** O bloco da magia no compêndio, se ela invoca por bloco. */
export function spellBlockOf(spell: Pick<Spell, 'summon'> | undefined): SpellBlock | undefined {
  return spell?.summon?.block;
}

/** A variante pedida, ou nenhuma quando o bloco não tem variantes; `null` quando falta ou não existe. */
function variantOf(block: SpellBlock, variantId: string | undefined): SpellBlockVariant | undefined | null {
  if (block.variants.length === 0) return variantId === undefined ? undefined : null;
  return block.variants.find((v) => v.id === variantId) ?? null;
}

/** O bloco concreto no círculo e com os números de quem conjura; `undefined` com a variante errada. */
export function spellBlockCreature(spellId: string, block: SpellBlock, p: SpellBlockParams): Creature | undefined {
  const variant = variantOf(block, p.variantId);
  if (variant === null) return undefined;
  const { level } = p;
  const dice = (d: SpellBlockDamage): string => {
    const bonus = scaled(d.bonus, level) + (d.ability ? p.abilityModifier : 0);
    return `${scaled(d.count, level)}d${d.die}${bonus > 0 ? `+${bonus}` : bonus < 0 ? `${bonus}` : ''}`;
  };
  const damageOf = (a: SpellBlockAction & { kind: 'attack' | 'save' }) =>
    (variant?.damage?.[a.id] ?? a.damage).flatMap((d) => {
      const type = d.type ?? variant?.damageType;
      return type ? [{ dice: dice(d), type }] : [];
    });
  const available = block.actions.filter((a) => !a.onlyIn || (variant !== undefined && a.onlyIn.includes(variant.id)));
  const ids = new Set(available.map((a) => a.id));
  const actions = available.map((a): Action => {
    const base = { id: a.id, name: a.name, activation: a.activation, description: a.description, ...(a.perLongRest ? { limit: { per: 'long_rest' as const, count: 1 } } : {}) };
    if (a.kind === 'attack') {
      return { ...base, kind: 'attack', attackKind: a.attackKind, toHit: p.attackBonus, ...(a.reach !== undefined ? { reach: a.reach } : {}), ...(a.range !== undefined ? { range: a.range } : {}), damage: damageOf(a), onHitConditions: [], imposes: [] };
    }
    if (a.kind === 'save') {
      return {
        ...base,
        kind: 'save',
        ability: a.ability,
        dc: p.saveDc,
        damage: damageOf(a),
        onSuccess: a.onSuccess,
        onFailConditions: a.imposes.flatMap((i) => i.conditions),
        imposes: a.imposes,
        ...(a.area ? { area: a.area } : {}),
      };
    }
    const steps = (a.multiattack ?? [])
      .map((s) => ({ count: s.count === 'half_level' ? Math.min(6, Math.max(1, Math.floor(level / 2))) : s.count, actions: s.actions.filter((id) => ids.has(id)) }))
      .filter((s) => s.actions.length > 0);
    return { ...base, kind: 'text', ...(steps.length > 0 ? { multiattack: { options: [{ steps }] } } : {}) };
  });
  const hp = scaled(variant?.hp ?? block.hp, level);
  const speed = { ...block.speed, ...(block.levelSpeed && level >= block.levelSpeed.level ? block.levelSpeed.speed : {}), ...(variant?.speed ?? {}) };
  return {
    id: variant ? `${spellId}_${variant.id}` : spellId,
    name: variant ? `${block.name} (${variant.name})` : block.name,
    size: [variant?.size ?? block.size],
    type: variant?.type ?? block.type,
    tags: [],
    ...(block.alignment !== undefined ? { alignment: block.alignment } : {}),
    ac: scaled(block.ac, level),
    initiative: abilityModifier(block.abilities.dex),
    hp: { average: Math.max(1, hp), formula: String(Math.max(1, hp)) },
    speed,
    abilities: block.abilities,
    saves: {},
    skills: {},
    passivePerception: block.passivePerception,
    ...(block.languages !== undefined ? { languages: block.languages } : {}),
    gear: [],
    cr: 0,
    xp: 0,
    effects: block.effects,
    notes: [],
    traits: block.traits.map((t) => ({ ...t, effects: [] })),
    actions,
  };
}

/** A criatura de um id: a do compêndio, ou o bloco de uma magia montado pelos números do id. */
export function resolveCreature(creatures: readonly Creature[], spells: readonly Spell[], id: string): Creature | undefined {
  const params = parseSpellBlockId(id);
  if (!params) return creatures.find((c) => c.id === id);
  const block = spellBlockOf(spells.find((s) => s.id === params.spellId));
  return block ? spellBlockCreature(params.spellId, block, params) : undefined;
}

/** As Resistências do bloco, para quem conjura escolher uma (Shared Resistances). */
export function blockResistances(block: SpellBlock): string[] {
  return block.effects.flatMap((e) => (e.type === 'resistance' ? [e.damageType] : []));
}
