import type { ProjetoRpgDerivedSheet, TidyToolCheckStat } from '../host-api';

export interface CharacterToolRow {
  id: string;
  level: 'none' | 'half' | 'proficient' | 'expertise';
  check?: TidyToolCheckStat | undefined;
}

/** The Host supplies inventory tools as well as granted proficiencies. Keep a
 * view-only fallback for bridges that do not expose derived tool checks. */
export function characterToolRows(sheet: ProjetoRpgDerivedSheet): CharacterToolRow[] {
  const rows = new Map<string, CharacterToolRow>(sheet.proficiencies.tools.map(tool => [tool.id, tool]));
  for (const check of sheet.toolChecks ?? []) {
    if (check.instanceId === undefined && check.skill === undefined && !rows.get(check.toolId)?.check) {
      rows.set(check.toolId, { id: check.toolId, level: check.toolProficiency, check });
    }
  }
  return [...rows.values()];
}
