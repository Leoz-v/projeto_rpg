import type { IntentData, PatchOp, Role } from '../../shared/protocol';
import { inventoryBaseDefinitionId, inventoryDefinitionProse } from '../../shared/inventory-definition-prose';
import { inlineRolls } from '../../shared/protocol/inline-rolls';
import { type SessionContext, violation } from './context';
import { roll } from './map-tokens';

export function rollFromDescription(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'dice.inline_roll'>): PatchOp[] {
  const { character, sheet } = ctx.sheetOf(playerId, role, data.characterId);
  const source = data.source;
  let descriptions: (string | undefined)[] = [];
  if (source.kind === 'spell') {
    const casting = sheet.spellcasting;
    const known = casting.classes.some(entry => entry.spells.includes(source.spellId) || entry.cantrips.includes(source.spellId))
      || casting.granted.some(entry => entry.spellId === source.spellId)
      || casting.castable.some(entry => entry.spellId === source.spellId);
    if (known) descriptions = [ctx.deps.spell(source.spellId)?.description];
  } else if (source.kind === 'inventory') {
    const entry = character.inventory.items.find(row => row.instanceId === source.instanceId && row.itemId === source.itemId);
    const rendered = sheet.inventory.some(row => row.instanceId === source.instanceId && row.kind !== undefined);
    const definition = entry && rendered ? ctx.deps.item(entry.itemId) : undefined;
    if (entry && definition) {
      const baseId = inventoryBaseDefinitionId(definition, entry.baseItemId);
      descriptions = inventoryDefinitionProse(definition, baseId === undefined ? undefined : ctx.deps.item(baseId));
    }
  } else {
    const matches = sheet.features.filter(entry => entry.source.kind === source.sourceKind
      && entry.source.id === source.sourceId && entry.feature.id === source.featureId);
    if (matches.length === 1) descriptions = [matches[0]?.feature.description];
  }

  // The button only identifies a marker. Resolve it again from the current authorized sheet;
  // neither a chat snapshot nor a client-supplied formula is authoritative.
  const action = descriptions.flatMap(text => text === undefined ? [] : inlineRolls(text)).find(entry => entry.marker === data.marker);
  if (!action) throw violation('Esta rolagem não está mais disponível na descrição. Reabra a ficha.');
  return [ctx.appendChat(roll(ctx, playerId, { formula: action.formula, label: action.label, visibility: action.visibility }))];
}
