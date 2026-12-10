import type { Item } from 'rules-engine/schemas';
import type { TidyItemDefinitionSaveRequest, TidyItemSheetData } from 'tidy5e-sheet';
import { z } from 'zod';
import { DraftItemDefinitionSchema, ItemDefinitionPatchSchema, HomebrewHealingDiceSchema, HomebrewArmorBonusSchema, HomebrewCastSpellSchema, HomebrewChargeRecoverySchema, HomebrewCastingSchema, homebrewHealing, homebrewArmorBonus, homebrewChargedCasting, type HomebrewCasting, type Intent, type ItemDefinitionDraft } from '../../../shared/protocol';

export type HomebrewItemKind = 'gear' | 'weapon' | 'healing' | 'protection' | 'casting';

export function newHomebrewDefinition(id: string, name: string, kind: HomebrewItemKind): Item {
  if (kind === 'casting') return DraftItemDefinitionSchema.parse({
    id, name: name.trim(), kind: 'magic_item', category: 'wand', rarity: 'uncommon', activation: 'attuned',
    attunement: {}, charges: { max: 5, regainDice: '1d4+1' }, casting: { spells: [{ spellId: 'magic_missile', charges: 1 }] },
  });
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
  const casting = homebrewChargedCasting(item);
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
    ...(casting ? { activities: [{ id: 'cast', name: 'Conjuração', type: 'cast', configuration: {
      special: { kind: 'cast' as const, spellId: casting.spellId },
      consumption: [{ type: 'itemUses', value: String(casting.cost) }],
      limitedUses: { max: String(casting.max), recovery: [{ period: 'dawn', type: 'formula', formula: casting.regainDice }] },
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
const ChargeCount = z.string().regex(/^(?:[1-9]|10)$/);
const CastingActivity = z.strictObject({
  id: z.literal('cast'), name: z.literal('Conjuração'), type: z.literal('cast'),
  configuration: z.strictObject({
    special: z.strictObject({ kind: z.literal('cast'), spellId: HomebrewCastSpellSchema }),
    consumption: z.tuple([z.strictObject({ type: z.literal('itemUses'), value: ChargeCount })]),
    limitedUses: z.strictObject({ max: ChargeCount,
      recovery: z.tuple([z.strictObject({ period: z.literal('dawn'), type: z.literal('formula'), formula: HomebrewChargeRecoverySchema })]),
    }),
  }),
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
  let automation: { healing?: { dice: string; temporary: boolean }; armorClassBonus?: number; chargedCasting?: HomebrewCasting } = {};
  if (activities !== undefined && homebrewChargedCasting(record.definition) !== undefined) {
    const parsed = z.tuple([CastingActivity]).safeParse(activities);
    if (!parsed.success) return { ok: false, message: 'Edite somente o ID de magia permitido, custo, máximo e recuperação ao amanhecer.' };
    const config = parsed.data[0].configuration;
    const native = HomebrewCastingSchema.safeParse({ spellId: config.special.spellId, cost: Number(config.consumption[0].value), max: Number(config.limitedUses.max), regainDice: config.limitedUses.recovery[0].formula });
    if (!native.success) return { ok: false, message: 'Custo ou máximo de cargas inválido.' };
    automation = { chargedCasting: native.data };
  } else if (activities !== undefined) {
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
