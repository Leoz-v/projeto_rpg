import type { Tool } from 'rules-engine/schemas';
import { z } from 'zod';
import { HomebrewToolSchema, type HomebrewTool } from '../../../shared/protocol';

const categoryToTidy = { artisan: 'artisan', gaming_set: 'game', musical_instrument: 'music', other: 'kit' } as const;
const tidyToCategory = { artisan: 'artisan', game: 'gaming_set', music: 'musical_instrument', kit: 'other' } as const;

export function toolDetails(tool: Tool): Record<string, string | number> {
  return { toolType: categoryToTidy[tool.category], ability: tool.ability, utilize: tool.utilize,
    ...(tool.checkBonus === undefined ? {} : { bonus: tool.checkBonus }),
    ...(tool.craft.length ? { craft: tool.craft.join('; ') } : {}) };
}

const ToolDetailsPatch = z.strictObject({
  toolType: z.enum(['artisan', 'game', 'music', 'kit']).optional(),
  ability: z.string().optional(),
  bonus: z.number().optional(),
});
export function parseToolDetails(current: HomebrewTool, details: unknown): HomebrewTool | undefined {
  const parsed = ToolDetailsPatch.safeParse(details);
  if (!parsed.success) return undefined;
  const { toolType, ability, bonus } = parsed.data;
  const native = HomebrewToolSchema.safeParse({
    ...(bonus === undefined && current.checkBonus === undefined ? {} : { checkBonus: bonus ?? current.checkBonus }),
    category: toolType === undefined ? current.category : tidyToCategory[toolType],
    ability: ability === undefined ? current.ability : ability.trim().toLowerCase(),
  });
  return native.success ? native.data : undefined;
}
