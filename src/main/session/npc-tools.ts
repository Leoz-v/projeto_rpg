import { monsterToolBreakdown, type Creature, type Item, type Tool } from 'rules-engine';
import type { Token } from '../../shared/protocol';
import type { NpcToolEntry } from '../../shared/ipc';

/** Only real tools from the current definition or accessible live inventory.
 * Statblock gear is a reference, not the token's actual inventory. */
export function npcTools(creature: Creature, item: (id: string) => Item | undefined, token?: Token): { tool: Tool; held: boolean }[] {
  const held = new Set(token && token.characterId === null && !token.form && !token.shift && !token.summon
    ? (token.npcInventory?.inventory.items ?? [])
      .filter(entry => !entry.pact && entry.identification?.identified !== false)
      .map(entry => entry.itemId) : []);
  const ids = new Set([...creature.toolTraining?.map(row => row.toolId) ?? [], ...held]);
  return [...ids].flatMap(id => {
    const tool = item(id);
    return tool?.kind === 'tool' ? [{ tool, held: held.has(id) }] : [];
  });
}

/** The effective form has its own proficiency bonus, even if its displayed CR is retained. */
export function npcToolSourceCr(creature: Creature, token: Token, lookup: (id: string) => Creature | undefined): number {
  return token.form && !token.form.swap ? lookup(token.form.monsterId)?.cr ?? creature.cr : creature.cr;
}

export function npcToolEntries(creature: Creature, item: (id: string) => Item | undefined, token?: Token, sourceCr = creature.cr): NpcToolEntry[] {
  return npcTools(creature, item, token).map(({ tool, held }) => {
    const check = monsterToolBreakdown(creature, tool, {}, sourceCr);
    return { id: tool.id, name: tool.name, ability: tool.ability, utilize: tool.utilize, ...(tool.checkBonus === undefined ? {} : { checkBonus: tool.checkBonus }),
      checkAbility: check.ability, proficiency: check.toolProficiency, bonus: check.total, held };
  }).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.id.localeCompare(b.id));
}
