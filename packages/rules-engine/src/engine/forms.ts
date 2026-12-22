import { ABILITIES, SKILLS, type CreatureType, type Size } from '../schemas/common';
import type { ShapeShift } from '../schemas/action';
import type { Creature } from '../schemas/creature';
import { monsterSaveBonus, monsterSkillBreakdown } from './math';
import type { BeastFormLimit } from '../schemas/source';

/**
 * Formas (nota 0121): as Feras que o Wild Shape conhece e o que a forma
 * troca na ficha. O cálculo da ficha (`deriveSheet`) aplica a forma ativa.
 */

/** O limite que vale no nível: o de maior `level` alcançado. */
export function beastFormLimit(limits: readonly BeastFormLimit[], level: number): BeastFormLimit | undefined {
  return [...limits].sort((a, b) => b.level - a.level).find((l) => l.level <= level);
}

/** Por que a criatura não serve como forma conhecida nesse limite; `undefined` se serve. */
export function beastFormProblem(creature: Creature, limit: BeastFormLimit | undefined): string | undefined {
  if (!limit) return 'Ainda não há formas de Fera neste nível';
  if (creature.type !== 'beast') return `${creature.name} não é uma Fera`;
  if (creature.cr > limit.maxCr) return `${creature.name} tem Nível de Desafio acima de ${crLabel(limit.maxCr)}`;
  if (!limit.fly && creature.speed.fly !== undefined) return `${creature.name} tem deslocamento de voo`;
  return undefined;
}

/** "1/4", "1/2", "1". */
export function crLabel(cr: number): string {
  if (cr === 0.125) return '1/8';
  if (cr === 0.25) return '1/4';
  if (cr === 0.5) return '1/2';
  return String(cr);
}

/**
 * A forma ativa no cálculo da ficha. `keepMental`: INT, SAB e CAR ficam os do
 * personagem (Wild Shape, Shapechange, Animal Shapes); sem isso, vêm do bloco
 * (Polymorph). `keepItems`: os itens equipados continuam valendo; sem isso,
 * fundem-se à forma e não contam.
 */
export interface SheetForm {
  creature: Creature;
  keepMental: boolean;
  keepItems: boolean;
}

/** O que a magia aceita como forma, com o Nível de Desafio máximo já calculado (o nível de quem conjura). */
export interface ShapeLimit {
  types?: readonly CreatureType[] | undefined;
  excludeTypes?: readonly CreatureType[] | undefined;
  maxSize?: Size | undefined;
  maxCr: number;
}

const SIZE_ORDER: readonly Size[] = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];

/** Por que a criatura não serve como forma da magia; `undefined` se serve (Shapechange: ND até o nível, nem Construto nem Morto-vivo). */
export function shapeProblem(limit: ShapeLimit, creature: Creature): string | undefined {
  if (limit.types && !limit.types.includes(creature.type)) return `${creature.name} não é de um tipo permitido`;
  if (limit.excludeTypes?.includes(creature.type)) return `${creature.name} é de um tipo excluído`;
  const size = creature.size[0];
  if (limit.maxSize && size && SIZE_ORDER.indexOf(size) > SIZE_ORDER.indexOf(limit.maxSize)) return `${creature.name} é grande demais`;
  if (creature.cr > limit.maxCr) return `${creature.name} tem Nível de Desafio acima de ${crLabel(limit.maxCr)}`;
  return undefined;
}

const MENTAL = ['int', 'wis', 'cha'] as const;

/**
 * O bloco de um monstro em outra forma (nota 0124): as estatísticas da forma,
 * com os PV, o alinhamento, o Nível de Desafio e o XP do monstro. `keepMental`:
 * INT, SAB e CAR (e as salvaguardas delas) ficam as do monstro (Animal Shapes,
 * Shapechange); `keepType`: o tipo de criatura fica o dele (todas, menos o
 * True Polymorph). Os PV atuais continuam os do token.
 */
export function shiftedCreature(own: Creature, form: Creature, keep: { mental: boolean; type: boolean }): Creature {
  const abilities = keep.mental ? { ...form.abilities, int: own.abilities.int, wis: own.abilities.wis, cha: own.abilities.cha } : form.abilities;
  const mental = new Set<string>(MENTAL);
  const saves: Creature['saves'] = {};
  const saveProficiencies: NonNullable<Creature['saveProficiencies']> = {};
  for (const ability of ABILITIES) {
    const source = keep.mental && mental.has(ability) ? own : form;
    const declared = source.saveProficiencies?.[ability];
    if (declared !== undefined) saveProficiencies[ability] = declared;
    // The shifted block retains own.cr; materialize a proficient source's actual
    // total so it is not accidentally recalculated from the wrong challenge rating.
    if (source.saves[ability] !== undefined || declared === true) saves[ability] = monsterSaveBonus(source, ability);
  }
  const skills = { ...form.skills };
  for (const skill of SKILLS) {
    const details = monsterSkillBreakdown({ ...form, abilities }, skill);
    // Preserve the form's proficiency bonus even though the shifted block keeps own.cr.
    if (details.published === undefined && (details.declared ?? 0) > 0) skills[skill] = details.total;
  }
  const rest: Creature = { ...form };
  delete rest.saveProficiencies;
  delete rest.lairXp;
  return {
    ...rest,
    ...(own.lairXp !== undefined ? { lairXp: own.lairXp } : {}),
    ...(keep.type ? { type: own.type, tags: own.tags } : {}),
    ...(own.alignment !== undefined ? { alignment: own.alignment } : {}),
    hp: own.hp,
    cr: own.cr,
    xp: own.xp,
    abilities,
    skills,
    saves,
    ...(Object.keys(saveProficiencies).length ? { saveProficiencies } : {}),
  };
}

/** O Shape-Shift do bloco (nota 0125): a ação de texto que o traz, ou nenhum. */
export function shapeShiftOf(creature: Creature): { actionId: string; shift: ShapeShift } | undefined {
  for (const action of creature.actions) {
    if (action.kind === 'text' && action.shapeShift) return { actionId: action.id, shift: action.shapeShift };
  }
  return undefined;
}

/**
 * O bloco na forma do próprio Shape-Shift (nota 0125); `undefined`, a forma
 * verdadeira. As ações que só valem em outras formas saem; na forma com
 * `noActions`, só a troca fica. Os deslocamentos da forma substituem os do
 * bloco e os efeitos dela (Resistências) somam aos dele. O tamanho é do token.
 */
export function shiftedVariant(creature: Creature, formId: string | undefined): Creature {
  const found = shapeShiftOf(creature);
  if (!found) return creature;
  const { actionId, shift } = found;
  const current = formId ?? shift.trueForm.id;
  const form = shift.forms.find((f) => f.id === current);
  const actions = creature.actions.filter((a) => (form?.noActions ? a.id === actionId : (shift.onlyIn[a.id] ?? [current]).includes(current)));
  return {
    ...creature,
    actions,
    ...(form?.speed ? { speed: form.speed } : {}),
    ...(form && form.effects.length > 0 ? { effects: [...creature.effects, ...form.effects] } : {}),
  };
}

/**
 * O Wild Shape (nota 0121): a característica, o recurso que ela gasta e a
 * classe cujo nível dá os PV temporários ao assumir a forma.
 */
export const WILD_SHAPE = { featureId: 'wild_shape', resourceId: 'wild_shape', classId: 'druid' } as const;

/** Os PV temporários do Wild Shape: o nível de druida. */
export function wildShapeTempHp(classes: readonly { classId: string; level: number }[]): number {
  return classes.find((c) => c.classId === WILD_SHAPE.classId)?.level ?? 0;
}
