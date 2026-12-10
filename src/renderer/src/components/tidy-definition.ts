import type { Item } from 'rules-engine/schemas';
import type { TidyItemDefinitionSaveRequest, TidyItemSheetData } from 'tidy5e-sheet';
import { z } from 'zod';
import { DraftItemDefinitionSchema, ItemDefinitionPatchSchema, HomebrewHealingDiceSchema, HomebrewArmorBonusSchema, homebrewHealing, homebrewArmorBonus, type Intent, type ItemDefinitionDraft } from '../../../shared/protocol';

export type HomebrewItemKind = 'gear' | 'weapon' | 'healing' | 'protection';

export function newHomebrewDefinition(id: string, name: string, kind: HomebrewItemKind): Item {
  if (kind === 'healing') return DraftItemDefinitionSchema.parse({
    id, name: name.trim(), kind: 'magic_item', category: 'potion', rarity: 'common', activation: 'carried',
    consumable: true, use: { targets: 'one', parts: [{ kind: 'heal', dice: '2d4+2' }] },
  });
  if (kind === 'protection') return DraftItemDefinitionSchema.parse({
    id, name: name.trim(), kind: 'magic_item', category: 'ring', rarity: 'uncommon', activation: 'attuned',
    attunement: {}, effects: [{ type: 'flat_bonus', target: 'ac', value: 1 }],
  });
  return DraftItemDefinitionSchema.parse(kind === 'weapon' ? {
    id, name: name.trim(), kind, category: 'simple', attackKind: 'melee',
    damage: { dice: '1d6', type: 'bludgeoning' }, mastery: 'sap', properties: [],
  } : { id, name: name.trim(), kind, activation: 'carried' });
}

/** Definição do compêndio, não instância: não exibe cargas, quantidade ou proficiência derivadas. */
export function toTidyDefinition(record: ItemDefinitionDraft): TidyItemSheetData {
  const item = record.definition;
  const healing = homebrewHealing(item);
  const armorBonus = homebrewArmorBonus(item);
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
    ...(item.kind === 'magic_item' && item.rarity !== undefined ? { rarity: item.rarity } : {}),
    ...(item.activation === 'attuned' ? { attunement: 'required' as const } : {}),
    ...(healing ? { activities: [{ id: 'heal', name: 'Cura', type: 'heal', configuration: {
      roll: { kind: 'heal' as const, part: { formula: healing.dice, types: [healing.temporary ? 'temphp' : 'healing'] } },
    } }] } : {}),
    effects: armorBonus === undefined
      ? item.effects.map((effect, i) => ({ id: String(i), name: effect.type, summary: JSON.stringify(effect) }))
      : [{ id: 'ac', name: 'Bônus de CA', configuration: {
        kind: 'base', magical: true, changes: [{ id: 'ac:0', key: 'ac', type: 'flat_bonus', value: String(armorBonus) }],
      } }],
  };
}

// Aceita somente as projeções canônicas. Campos extras não são descartados.
const HealingActivity = z.strictObject({
  id: z.literal('heal'), name: z.literal('Cura'), type: z.literal('heal'),
  configuration: z.strictObject({ roll: z.strictObject({ kind: z.literal('heal'), part: z.strictObject({
    formula: HomebrewHealingDiceSchema, types: z.tuple([z.enum(['healing', 'temphp'])]),
  }) }) }),
});
const ArmorEffect = z.strictObject({
  id: z.literal('ac'), name: z.literal('Bônus de CA'),
  configuration: z.strictObject({ kind: z.literal('base'), magical: z.literal(true),
    changes: z.tuple([z.strictObject({ id: z.literal('ac:0'), key: z.literal('ac'), type: z.literal('flat_bonus'),
      value: z.enum(['1', '2', '3']) })]),
  }),
});

export function definitionSaveIntent(record: ItemDefinitionDraft, request: TidyItemDefinitionSaveRequest):
  { ok: true; intent: Intent } | { ok: false; message: string } {
  if (request.itemId !== record.id || request.expectedRevision !== record.revision) {
    return { ok: false, message: 'Rascunho alterado. Abra a versão atual.' };
  }
  const { activities, effects, ...fields } = request.patch;
  let automation: { healing?: { dice: string; temporary: boolean }; armorClassBonus?: number } = {};
  if (activities !== undefined) {
    const parsed = z.tuple([HealingActivity]).safeParse(activities);
    if (!parsed.success || homebrewHealing(record.definition) === undefined) return { ok: false, message: 'Somente a fórmula e o tipo da atividade Cura podem ser alterados.' };
    const part = parsed.data[0].configuration.roll.part;
    automation = { healing: { dice: part.formula, temporary: part.types[0] === 'temphp' } };
  }
  if (effects !== undefined) {
    const parsed = z.tuple([ArmorEffect]).safeParse(effects);
    if (!parsed.success || homebrewArmorBonus(record.definition) === undefined || activities !== undefined) return { ok: false, message: 'Somente o valor (1 a 3) do efeito Bônus de CA pode ser alterado.' };
    const value = Number(parsed.data[0].configuration.changes[0].value);
    if (!HomebrewArmorBonusSchema.safeParse(value).success) return { ok: false, message: 'Bônus de CA inválido.' };
    automation = { armorClassBonus: value };
  }
  const parsed = ItemDefinitionPatchSchema.safeParse({ ...fields, ...automation });
  if (!parsed.success) return { ok: false, message: 'Campos não suportados ou inválidos. Edite apenas os campos nativos indicados; descarte as demais alterações.' };
  if (parsed.data.details !== undefined && record.definition.kind !== 'weapon') {
    return { ok: false, message: 'Detalhes deste tipo de item ainda não são editáveis.' };
  }
  return { ok: true, intent: { kind: 'item_definition.patch', data: { draftId: record.id, expectedRevision: record.revision, patch: parsed.data } } };
}
