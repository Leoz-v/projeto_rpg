import type { Item } from 'rules-engine';

/** The base the sheet shows: explicit choice or the only compatible base. */
export function inventoryBaseDefinitionId(definition: Item, chosen: string | undefined): string | undefined {
  if (definition.kind !== 'magic_item' || !definition.base) return undefined;
  return chosen ?? (definition.base.ids.length === 1 ? definition.base.ids[0] : undefined);
}

/** Keep live dice actions confined to the actual text fields shown on the sheet. */
export function inventoryDefinitionProse(definition: Item | undefined, base: Item | undefined): (string | undefined)[] {
  const tool = base ?? definition;
  return [definition?.description, base?.description, tool?.kind === 'tool' ? tool.utilize : undefined];
}
