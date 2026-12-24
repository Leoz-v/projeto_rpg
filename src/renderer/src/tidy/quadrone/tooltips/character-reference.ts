import type { CharacterSheetView, Stat, TidyToolCheckStat } from '../host-api';
import type { TidySkillEntry } from '../types';
import { ABILITY_LABEL, signed } from '../labels';

const proficiencyLabels = {
  none: 'Sem proficiência', half: 'Meia proficiência',
  proficient: 'Proficiente', expertise: 'Especialização',
} as const;

export function statReference(stat: Stat): string {
  return [signed(stat.total), ...stat.parts.map(part => part.label + ': ' + signed(part.value))].join('\n');
}

/** The host projects derived checks, not Foundry's skill reference document. */
export function skillReference(skill: TidySkillEntry, passive?: Stat): string {
  return [
    'Atributo: ' + ABILITY_LABEL[skill.ability].long,
    proficiencyLabels[skill.proficiency],
    'Modificador: ' + statReference(skill.stat),
    'Passiva: ' + skill.passive,
    ...(passive ? passive.parts.map(part => part.label + ': ' + signed(part.value)) : []),
  ].join('\n');
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** Only use matching, authorized definitions already present in the inventory projection.
 * Proficiency alone does not imply the item definition is available or owned.
 */
export function toolReference(
  tool: { id: string; level: 'none' | 'half' | 'proficient' | 'expertise' },
  inventory: CharacterSheetView['inventoryDetails'],
  check?: TidyToolCheckStat,
): string {
  const lines: string[] = [proficiencyLabels[tool.level]];
  for (const entry of Object.values(inventory ?? {})) {
    const definition = entry?.definition;
    if (typeof definition !== 'object' || definition === null) continue;
    const item = definition as Record<string, unknown>;
    if (item.kind !== 'tool' || item.id !== tool.id) continue;
    const ability = typeof item.ability === 'string' && Object.hasOwn(ABILITY_LABEL, item.ability)
      ? ABILITY_LABEL[item.ability as keyof typeof ABILITY_LABEL].long : undefined;
    const use = text(item.utilize);
    const description = text(item.description);
    const craft = Array.isArray(item.craft) ? item.craft.map(text).filter(Boolean).join(', ') : '';
    if (ability) lines.push('Atributo da definição: ' + ability);
    if (description) lines.push(description);
    if (use) lines.push('Utilização: ' + use);
    if (craft) lines.push('Criação: ' + craft);
    break;
  }
  if (check) {
    lines.push('Atributo do teste: ' + ABILITY_LABEL[check.ability].long);
    lines.push('Modificador: ' + statReference(check));
    if (lines.length === 3 && check.utilize) lines.push('Utilização: ' + check.utilize);
  } else {
    if (lines.length === 1) lines.push('Referência da ferramenta não disponibilizada pelo Host.');
    lines.push('Rolagem de ferramenta não disponibilizada pelo Host.');
  }
  return lines.join('\n');
}
