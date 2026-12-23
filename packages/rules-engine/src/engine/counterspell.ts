import type { Ability } from '../schemas/common';
import type { SpellReflection } from '../schemas/effect';
import type { Spell } from '../schemas/spell';
import type { NamedEffects } from './creature-effects';
import type { MonsterSpell } from './monster-spells';

/**
 * Counterspell, Hellfire Spellcasting e Reflective Carapace (nota 0138).
 *
 * SRD 5.2.1, "Counterspell": Reação ao ver uma criatura a até 60 ft conjurar
 * uma magia com componentes Verbais, Somáticos ou Materiais. A criatura faz
 * uma salvaguarda de Constituição; na falha, a magia se dissipa sem efeito e,
 * se foi conjurada com um espaço de magia, o espaço não é gasto.
 */
export const COUNTERSPELL_ID = 'counterspell';

export const COUNTERSPELL: { readonly ability: Ability; readonly range: number } = { ability: 'con', range: 60 };

/** Perfil por círculo (nota 0325). Sem CD, a interrupção é automática. */
export function counterspellCheckDc(targetLevel: number, reactionLevel: number): number | undefined {
  return targetLevel > reactionLevel ? 10 + targetLevel : undefined;
}

/** A magia pode ser anulada: tem algum componente (Verbal, Somático ou Material). */
export function counterable(spell: Pick<Spell, 'components'>): boolean {
  const { components } = spell;
  return components.verbal || components.somatic || components.material !== undefined;
}

/** O espaço de magia volta quando a magia anulada foi conjurada com um espaço (não com uso gratuito, ritual ou item). */
export function counterRefundsSlot(using: 'free' | 'ritual' | { slot: unknown } | { item: unknown }): boolean {
  return typeof using === 'object' && 'slot' in using;
}

export interface SpellReflectionTrait extends SpellReflection {
  name: string;
}

/**
 * O traço que reflete esta magia (Reflective Carapace), se o alvo tem: pela
 * magia (`spellIds`, Magic Missile) ou pelo ataque de magia à distância.
 */
export function spellReflectionOf(traits: readonly NamedEffects[], incoming: { spellId: string; attackRange?: 'melee' | 'ranged' | undefined }): SpellReflectionTrait | undefined {
  for (const t of traits) {
    for (const e of t.effects) {
      if (e.type !== 'spell_reflection') continue;
      if (e.spellIds.includes(incoming.spellId) || (e.rangedSpellAttacks === true && incoming.attackRange === 'ranged')) return { ...e, name: t.name };
    }
  }
  return undefined;
}

/** Com o dado rolado, a magia volta para quem conjurou. */
export const spellReflected = (reflection: SpellReflection, roll: number): boolean => roll >= reflection.reflectOn;

/**
 * As magias pedidas numa ação que conjura mais de uma (Hellfire
 * Spellcasting: Fireball duas vezes, uma delas trocada por Hold Monster ou
 * Wall of Fire). `options`: as magias da ação no bloco. Até `count` magias,
 * e no máximo uma das que `replaces`.
 */
export function checkActionCasts(options: readonly MonsterSpell[], spellIds: readonly string[]): { ok: true } | { ok: false; error: string } {
  const [first] = options;
  const count = first?.action?.count ?? 1;
  if (spellIds.length < 1 || spellIds.length > count) return { ok: false, error: count === 1 ? 'Esta ação conjura uma magia só' : `Esta ação conjura até ${count} magias` };
  const chosen = spellIds.map((id) => options.find((o) => o.spellId === id));
  if (chosen.some((c) => c === undefined)) return { ok: false, error: 'Magia fora da ação' };
  if (chosen.filter((c) => c?.replaces === true).length > 1) return { ok: false, error: 'Só uma das magias pode ser trocada' };
  return { ok: true };
}
