import type { Tool } from 'rules-engine/schemas';

const categoryToTidy = { artisan: 'artisan', gaming_set: 'game', musical_instrument: 'music', other: 'kit' } as const;

export function toolDetails(tool: Tool): Record<string, string | number> {
  return { toolType: categoryToTidy[tool.category], ability: tool.ability, utilize: tool.utilize,
    ...(tool.checkBonus === undefined ? {} : { bonus: tool.checkBonus }),
    ...(tool.craft.length ? { craft: tool.craft.join('; ') } : {}) };
}
