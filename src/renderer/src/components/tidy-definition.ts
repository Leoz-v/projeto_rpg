import type { Item } from 'rules-engine/schemas';
import type { TidyItemDefinitionSaveRequest, TidyItemSheetData } from 'tidy5e-sheet';
import { DraftItemDefinitionSchema, ItemDefinitionPatchSchema, type Intent, type ItemDefinitionDraft } from '../../../shared/protocol';

export type HomebrewItemKind = 'gear' | 'weapon';

export function newHomebrewDefinition(id: string, name: string, kind: HomebrewItemKind): Item {
  return DraftItemDefinitionSchema.parse(kind === 'weapon' ? {
    id, name: name.trim(), kind, category: 'simple', attackKind: 'melee',
    damage: { dice: '1d6', type: 'bludgeoning' }, mastery: 'sap', properties: [],
  } : { id, name: name.trim(), kind, activation: 'carried' });
}

/** Definição do compêndio, não instância: não exibe cargas, quantidade ou proficiência derivadas. */
export function toTidyDefinition(record: ItemDefinitionDraft): TidyItemSheetData {
  const item = record.definition;
  return {
    id: record.id, name: item.name,
    subtype: item.kind === 'weapon' ? 'weapon' : item.kind === 'tool' ? 'tool'
      : (item.kind === 'gear' || item.kind === 'magic_item') && item.consumable ? 'consumable' : 'equipment',
    ...(item.description === undefined ? {} : { description: item.description }),
    ...(item.weight === undefined ? {} : { weight: item.weight }),
    ...(item.cost === undefined ? {} : { price: { value: item.cost.amount, denomination: item.cost.coin } }),
    ...(item.kind === 'weapon' ? {
      properties: item.properties,
      details: {
        weaponType: (item.category === 'simple' ? 'simple' : 'martial') + (item.attackKind === 'melee' ? 'M' : 'R'),
        damage: item.damage.dice, damageType: item.damage.type, mastery: item.mastery,
        ...(item.versatileDice === undefined ? {} : { versatile: item.versatileDice }),
        ...(item.range === undefined ? {} : { rangeNormal: item.range.normal, rangeLong: item.range.long }),
      },
    } : {}),
    effects: item.effects.map((effect, i) => ({ id: String(i), name: effect.type, summary: JSON.stringify(effect) })),
  };
}

export function definitionSaveIntent(record: ItemDefinitionDraft, request: TidyItemDefinitionSaveRequest):
  { ok: true; intent: Intent } | { ok: false; message: string } {
  if (request.itemId !== record.id || request.expectedRevision !== record.revision) {
    return { ok: false, message: 'Rascunho alterado. Abra a versão atual.' };
  }
  const parsed = ItemDefinitionPatchSchema.safeParse(request.patch);
  if (!parsed.success) return { ok: false, message: 'Campos não suportados ou inválidos. Edite nome, descrição e detalhes nativos de arma; descarte as demais alterações.' };
  if (parsed.data.details !== undefined && record.definition.kind !== 'weapon') {
    return { ok: false, message: 'Detalhes deste tipo de item ainda não são editáveis.' };
  }
  return { ok: true, intent: { kind: 'item_definition.patch', data: { draftId: record.id, expectedRevision: record.revision, patch: parsed.data } } };
}
