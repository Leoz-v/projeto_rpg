import type { Ability } from '../schemas/common';
import type { Creature } from '../schemas/creature';
import { abilityModifier } from './math';
import { monsterSpellUseId } from './monster-uses';

/**
 * Magias de monstro (nota 0067). SRD 5.2.1, "Monsters", Spellcasting: a CD e o
 * bônus vêm do bloco, e a magia é conjurada no menor círculo, salvo o que o
 * bloco diz ("level 3 version"). Sem espaços de magia.
 */
export interface MonsterSpell {
  spellId: string;
  /** Identidade da origem publicada para apresentação; não altera a rota de conjuração. */
  sourceActionId?: string;
  ability: Ability;
  modifier: number;
  saveDc: number;
  attackBonus: number;
  /** Círculo fixado pelo bloco. */
  level?: number | undefined;
  note?: string | undefined;
  /** O bloco dispensa a Concentração ("no Concentration [...] required", Shapechange dos dragões). */
  noConcentration: boolean;
  /** Usos por dia; ausente, à vontade. */
  use?: { id: string; perDay: number } | undefined;
  /** A ação que conjura (nota 0096): o uso é o dela (recarga, lendária, por dia); `count`: quantas magias de uma vez (nota 0138). */
  action?: { id: string; name: string; limit?: NonNullable<Creature['actions'][number]['limit']> | undefined; count?: number | undefined } | undefined;
  /** Na ação de várias magias, esta pode trocar uma das outras, uma vez (nota 0138). */
  replaces?: true | undefined;
}

/** CD = 8 + bônus de ataque de magia (os dois somam proficiência e atributo). */
const DC_BASE = 8;

export function monsterSpells(creature: Creature): MonsterSpell[] {
  const casting = creature.actions.find((a) => a.kind === 'spellcasting');
  const fromBlock = casting?.kind === 'spellcasting' ? numbers(creature, casting.ability, casting.dc, casting.toHit) : undefined;
  const fromCasting = creature.actions.flatMap((action): MonsterSpell[] => {
    if (action.kind !== 'spellcasting') return [];
    const { modifier, attackBonus, saveDc } = numbers(creature, action.ability, action.dc, action.toHit);
    return action.spells.map((s) => ({
      spellId: s.spellId,
      sourceActionId: action.id,
      ability: action.ability,
      modifier,
      saveDc,
      attackBonus,
      level: s.level,
      note: s.note,
      noConcentration: s.note !== undefined && /\bno Concentration\b/.test(s.note),
      use: s.uses === 'at_will' ? undefined : { id: monsterSpellUseId(s.spellId), perDay: s.uses.count },
    }));
  });
  // As ações que conjuram (nota 0096), com o atributo e a CD delas ou os do Spellcasting do bloco.
  const fromActions = creature.actions.flatMap((action): MonsterSpell[] => {
    if (action.kind !== 'text' || !action.casts) return [];
    const { casts } = action;
    const own = casts.ability !== undefined ? numbers(creature, casts.ability, casts.dc, undefined) : fromBlock && { ...fromBlock, ...(casts.dc !== undefined ? { saveDc: casts.dc, attackBonus: casts.dc - DC_BASE } : {}) };
    if (!own) return [];
    return casts.spells.map((s) => ({
      spellId: s.spellId,
      sourceActionId: action.id,
      ability: own.ability,
      modifier: own.modifier,
      saveDc: own.saveDc,
      attackBonus: own.attackBonus,
      level: s.level,
      note: casts.note,
      noConcentration: false,
      action: { id: action.id, name: action.name, limit: action.limit, ...(casts.count !== undefined ? { count: casts.count } : {}) },
      ...(s.replaces ? { replaces: s.replaces } : {}),
    }));
  });
  return [...fromCasting, ...fromActions];
}

/** O atributo, o modificador, o bônus de ataque e a CD de magia; um dos dois números pode faltar no bloco: o outro dá a conta. */
function numbers(creature: Creature, ability: Ability, dc: number | undefined, toHit: number | undefined): { ability: Ability; modifier: number; attackBonus: number; saveDc: number } {
  const modifier = abilityModifier(creature.abilities[ability]);
  const attackBonus = toHit ?? (dc !== undefined ? dc - DC_BASE : modifier);
  return { ability, modifier, attackBonus, saveDc: dc ?? DC_BASE + attackBonus };
}

/**
 * Os números do Spellcasting do bloco, para as reações que conjuram "usando o
 * mesmo atributo do Spellcasting" (Counterspell da Protective Magic; nota 0138).
 */
export function spellcastingOf(creature: Creature): { ability: Ability; modifier: number; attackBonus: number; saveDc: number } | undefined {
  const casting = creature.actions.find((a) => a.kind === 'spellcasting');
  return casting?.kind === 'spellcasting' ? numbers(creature, casting.ability, casting.dc, casting.toHit) : undefined;
}
