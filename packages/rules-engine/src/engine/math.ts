import { SKILL_ABILITY, type Ability, type Skill } from '../schemas/common';

/**
 * Fórmulas e tabelas básicas do SRD 5.2.1 (Playing the Game, Character
 * Creation, Multiclassing).
 */

export const MAX_LEVEL = 20;

/** Modificador de atributo: (valor − 10) / 2, arredondado para baixo. */
export function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

/** Bônus de proficiência pelo nível de personagem (+2 no 1, +6 no 17). */
export function proficiencyBonus(characterLevel: number): number {
  const level = Math.min(Math.max(characterLevel, 1), MAX_LEVEL);
  return 2 + Math.floor((level - 1) / 4);
}

/** Proficiency bonus from a creature's Challenge Rating (SRD stat blocks). */
export function monsterProficiencyBonus(cr: number): number {
  return 2 + Math.floor((Math.max(1, cr) - 1) / 4);
}

/** A declared save proficiency is independent of the published total.
 * Existing statblocks do not identify proficiency; never infer it from arithmetic. */
export interface MonsterSaveData {
  cr: number;
  abilities: Readonly<Record<Ability, number>>;
  saves?: Readonly<Partial<Record<Ability, number>>>;
  saveProficiencies?: Readonly<Partial<Record<Ability, boolean>>>;
}
export function monsterSaveBreakdown(creature: MonsterSaveData, ability: Ability) {
  const base = abilityModifier(creature.abilities[ability]);
  const declared = creature.saveProficiencies?.[ability];
  const published = creature.saves?.[ability];
  const proficiency = declared === true ? monsterProficiencyBonus(creature.cr) : 0;
  return { base, declared, published, proficiency, total: published ?? base + proficiency };
}
export function monsterSaveBonus(creature: MonsterSaveData, ability: Ability): number {
  return monsterSaveBreakdown(creature, ability).total;
}

export interface MonsterSkillData {
  cr: number;
  abilities: Readonly<Record<Ability, number>>;
  skills?: Readonly<Partial<Record<Skill, number>>>;
  skillProficiencies?: Readonly<Partial<Record<Skill, 0 | 0.5 | 1 | 2>>>;
  skillAbilities?: Readonly<Partial<Record<Skill, Ability>>>;
}

/** Published totals are authoritative; declared training is never inferred. */
export function monsterSkillBreakdown(creature: MonsterSkillData, skill: Skill) {
  const ability = creature.skillAbilities?.[skill] ?? SKILL_ABILITY[skill];
  const base = abilityModifier(creature.abilities[ability]);
  const declared = creature.skillProficiencies?.[skill];
  const published = creature.skills?.[skill];
  const proficiency = Math.floor(monsterProficiencyBonus(creature.cr) * (declared ?? 0));
  return { ability, base, declared, published, proficiency, total: published ?? base + proficiency,
    listed: published !== undefined || (declared ?? 0) > 0 };
}

export interface MonsterToolData extends MonsterSkillData {
  toolTraining?: readonly { toolId: string; proficiency: 0 | 0.5 | 1 | 2; ability?: Ability | undefined }[];
}

/** A tool and a related skill never grant two proficiency bonuses (SRD).
 * Published skill totals cannot establish training or be reused for a different ability. */
export function monsterToolBreakdown(creature: MonsterToolData, tool: { id: string; ability: Ability; checkBonus?: number | undefined },
  choice: { ability?: Ability | undefined; skill?: Skill | undefined } = {}, proficiencyCr = creature.cr) {
  const training = creature.toolTraining?.find(row => row.toolId === tool.id);
  const ability = choice.ability ?? training?.ability ?? tool.ability;
  const toolProficiency = training?.proficiency ?? 0;
  const skillProficiency = choice.skill === undefined ? 0 : creature.skillProficiencies?.[choice.skill] ?? 0;
  const multiplier = Math.max(toolProficiency, skillProficiency);
  const base = abilityModifier(creature.abilities[ability]);
  const proficiency = Math.floor(monsterProficiencyBonus(proficiencyCr) * multiplier);
  return { ability, base, proficiency, multiplier, toolProficiency, skillProficiency, checkBonus: tool.checkBonus ?? 0, total: base + proficiency + (tool.checkBonus ?? 0),
    advantage: toolProficiency >= 1 && skillProficiency >= 1 };
}

/** PV fixos por nível depois do 1 (Fixed Hit Points by Class): metade do dado + 1. */
export function fixedHitPointsPerLevel(hitDie: number): number {
  return hitDie / 2 + 1;
}

/**
 * Espaços de magia por nível de conjurador (tabela Multiclass Spellcaster, que
 * coincide com a dos conjuradores plenos). Índice 0 = nível de conjurador 1;
 * cada linha lista os espaços dos níveis de magia 1 a 9.
 */
const SPELL_SLOTS: readonly (readonly number[])[] = [
  [2, 0, 0, 0, 0, 0, 0, 0, 0],
  [3, 0, 0, 0, 0, 0, 0, 0, 0],
  [4, 2, 0, 0, 0, 0, 0, 0, 0],
  [4, 3, 0, 0, 0, 0, 0, 0, 0],
  [4, 3, 2, 0, 0, 0, 0, 0, 0],
  [4, 3, 3, 0, 0, 0, 0, 0, 0],
  [4, 3, 3, 1, 0, 0, 0, 0, 0],
  [4, 3, 3, 2, 0, 0, 0, 0, 0],
  [4, 3, 3, 3, 1, 0, 0, 0, 0],
  [4, 3, 3, 3, 2, 0, 0, 0, 0],
  [4, 3, 3, 3, 2, 1, 0, 0, 0],
  [4, 3, 3, 3, 2, 1, 0, 0, 0],
  [4, 3, 3, 3, 2, 1, 1, 0, 0],
  [4, 3, 3, 3, 2, 1, 1, 0, 0],
  [4, 3, 3, 3, 2, 1, 1, 1, 0],
  [4, 3, 3, 3, 2, 1, 1, 1, 0],
  [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];

/** Espaços por nível de magia (1–9) para um nível de conjurador; 0 = nenhum. */
export function spellSlots(casterLevel: number): number[] {
  if (casterLevel < 1) return [0, 0, 0, 0, 0, 0, 0, 0, 0];
  return [...(SPELL_SLOTS[Math.min(casterLevel, MAX_LEVEL) - 1] ?? [])];
}

/** Contribuição de uma classe para o nível de conjurador (`full` inteiro, `half` metade para cima). */
export function casterLevelContribution(progression: 'full' | 'half', classLevel: number): number {
  return progression === 'full' ? classLevel : Math.ceil(classLevel / 2);
}

/**
 * Magia de Pacto (tabela Warlock Features): quantidade e nível dos espaços por
 * nível de Bruxo. Todos os espaços são do mesmo nível.
 */
const PACT_SLOTS: readonly (readonly [count: number, level: number])[] = [
  [1, 1], [2, 1], [2, 2], [2, 2], [2, 3], [2, 3], [2, 4], [2, 4], [2, 5], [2, 5],
  [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [4, 5], [4, 5], [4, 5], [4, 5],
];

export function pactMagicSlots(warlockLevel: number): { count: number; level: number } | undefined {
  const row = PACT_SLOTS[Math.min(warlockLevel, MAX_LEVEL) - 1];
  return row ? { count: row[0], level: row[1] } : undefined;
}

/** Penalidade da Exaustão por nível: −2 em testes d20 e −5 ft de deslocamento. */
export const EXHAUSTION_D20_PENALTY = 2;
export const EXHAUSTION_SPEED_PENALTY = 5;
export const MAX_EXHAUSTION = 6;
