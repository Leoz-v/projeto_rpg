import type { TidyItemSheetData } from '../tidy';
import type { HomebrewAdvancementEffect } from '../../../shared/protocol';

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
