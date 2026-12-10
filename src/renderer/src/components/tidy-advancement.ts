import type { TidyItemSheetData } from 'tidy5e-sheet';
import { AbilitySchema, SkillSchema } from 'rules-engine/schemas';
import { z } from 'zod';
import { HomebrewAdvancementSchema, type HomebrewAdvancementEffect } from '../../../shared/protocol';

type Advancement = NonNullable<TidyItemSheetData['advancements']>[number];
const abilityTitle = 'Aumentos fixos';
const skillTitle = 'Proficiências fixas';

export function projectAdvancement(effects: readonly HomebrewAdvancementEffect[]): Advancement[] {
  const fixed: Record<string, number> = {};
  const grants: string[] = [];
  for (const effect of effects) {
    if (effect.type === 'ability_increase') fixed[effect.ability] = effect.value;
    else grants.push(effect.id);
  }
  // Inclui os dois grupos mesmo quando um está vazio; o total deve permanecer não vazio.
  return [
    { id: 'ability', level: 0, title: abilityTitle, type: 'AbilityScoreImprovement',
      configuration: { kind: 'AbilityScoreImprovement', points: 0, cap: 2, max: 20, fixed } },
    { id: 'skill', level: 0, title: skillTitle, type: 'Trait',
      configuration: { kind: 'Trait', mode: 'default', grants, choices: [] } },
  ];
}
const Ability = z.strictObject({
  id: z.literal('ability'), level: z.literal(0), title: z.literal(abilityTitle), type: z.literal('AbilityScoreImprovement'),
  configuration: z.strictObject({ kind: z.literal('AbilityScoreImprovement'), points: z.literal(0), cap: z.literal(2), max: z.literal(20),
    fixed: z.partialRecord(AbilitySchema, z.int().min(1).max(2)).optional() }),
});
const Skill = z.strictObject({
  id: z.literal('skill'), level: z.literal(0), title: z.literal(skillTitle), type: z.literal('Trait'),
  configuration: z.strictObject({ kind: z.literal('Trait'), mode: z.literal('default'), grants: z.array(SkillSchema).max(2), choices: z.tuple([]) }),
});
export function parseAdvancement(value: unknown): HomebrewAdvancementEffect[] | undefined {
  const parsed = z.tuple([Ability, Skill]).safeParse(value);
  if (!parsed.success) return undefined;
  const [ability, skill] = parsed.data;
  const effects: unknown[] = [
    ...Object.entries(ability.configuration.fixed ?? {}).map(([id, amount]) => ({ type: 'ability_increase', ability: id, value: amount, max: 20 })),
    ...skill.configuration.grants.map(id => ({ type: 'grant_proficiency', category: 'skill', id })),
  ];
  const native = HomebrewAdvancementSchema.safeParse(effects);
  return native.success ? native.data : undefined;
}
