import { projectEffectDescriptions } from './actor-effect-summary';
import { definitionActivity } from './item-activity-presentation';
import { consumableTypeOf, lootTypeOf, weaponReach, type Item } from 'rules-engine/schemas';
import type { TidyItemSheetData } from '../tidy';
import { toolDetails } from './tidy-tool';
import { projectAdvancement } from './tidy-advancement';
import { projectPassiveEffects } from './tidy-passive-effects';
import { DraftItemDefinitionSchema, PublishedItemDefinitionSchema, homebrewMagicEquipment, homebrewMagicBaseIds, homebrewScroll, homebrewScrollVariant, HomebrewAmmunitionSchema, HomebrewRestorationSchema, homebrewRestoration, type HomebrewRestoration, HomebrewSlotRecoverySchema, homebrewSlotRecovery, HomebrewWeaponOilBonusSchema, HOMEBREW_WEAPON_OIL_DURATION, homebrewWeaponOil, HomebrewSummonCreatureSchema, homebrewSummon, homebrewArmor, homebrewAdvancement, homebrewTimedBuff, type HomebrewTimedBuff, homebrewCombat, type HomebrewCombat, homebrewPassiveEffects, homebrewHealing, homebrewArmorBonus, homebrewChargedCasting, type ItemDefinitionDraft } from '../../../shared/protocol';

export type HomebrewItemKind = 'gear' | 'consumable' | 'magic-consumable' | 'loot' | 'magic-loot' | 'weapon' | 'healing' | 'protection' | 'casting' | 'damage' | 'save' | 'attack' | 'passive' | 'buff' | 'composite' | 'advancement' | 'armor-light' | 'armor-medium' | 'armor-heavy' | 'shield' | 'tool' | 'magic-weapon' | 'magic-armor' | 'scroll' | 'ranged-weapon' | 'restoration' | 'slot-recovery' | 'weapon-oil' | 'summon';

export function magicBaseOptions(kind: HomebrewItemKind): readonly string[] {
  return kind === 'magic-weapon' ? homebrewMagicBaseIds('weapon')
    : kind === 'magic-armor' ? homebrewMagicBaseIds('armor') : [];
}

export function ammunitionOptions(): readonly string[] {
  return HomebrewAmmunitionSchema.options;
}

export function newHomebrewDefinition(id: string, name: string, kind: HomebrewItemKind, baseItemId?: string, scrollLevel = 1,
  restoration: HomebrewRestoration = { kind: 'restore', conditions: ['poisoned'] }, recoveryMaxLevel = 3, weaponOilBonus = 1): Item {
  if (kind === 'consumable' || kind === 'magic-consumable') return DraftItemDefinitionSchema.parse({
    id, name: name.trim(), activation: 'carried', consumable: true, consumableType: 'trinket',
    ...(kind === 'consumable' ? { kind: 'gear' } : { kind: 'magic_item', category: 'wondrous', rarity: 'common' }),
  });
  if (kind === 'loot' || kind === 'magic-loot') return DraftItemDefinitionSchema.parse({
    id, name: name.trim(), activation: 'carried', lootType: 'treasure',
    ...(kind === 'loot' ? { kind: 'gear' } : { kind: 'magic_item', category: 'wondrous', rarity: 'common' }),
  });
  if (kind === 'summon') return PublishedItemDefinitionSchema.parse({
    id, name: name.trim(), kind: 'magic_item', category: 'wondrous', rarity: 'rare', activation: 'carried', consumable: true,
    summon: { options: [{ monsterId: HomebrewSummonCreatureSchema.parse(baseItemId ?? 'owl'), count: 1 }],
      range: 30, initiative: 'after', vanish: true, withSummoner: true, maxActive: 1, duration: '1 hora (mestre acompanha)' },
  });
  if (kind === 'weapon-oil') {
    const value = HomebrewWeaponOilBonusSchema.parse(weaponOilBonus);
    return PublishedItemDefinitionSchema.parse({
      id, name: name.trim(), kind: 'magic_item', category: 'potion', rarity: 'rare', activation: 'carried', consumable: true,
      use: { targets: 'one', duration: HOMEBREW_WEAPON_OIL_DURATION, parts: [{ kind: 'buff',
        effects: [{ type: 'flat_bonus', target: 'attack.weapon', value }, { type: 'flat_bonus', target: 'damage.weapon', value }],
        weapon: { nonmagical: true, damageTypes: ['slashing', 'piercing'] },
      }] },
    });
  }
  if (kind === 'slot-recovery') return PublishedItemDefinitionSchema.parse({
    id, name: name.trim(), kind: 'magic_item', category: 'potion', rarity: 'rare', activation: 'carried',
    consumable: true, use: { targets: 'one', parts: [HomebrewSlotRecoverySchema.parse({ kind: 'recover_slot', maxLevel: recoveryMaxLevel })] },
  });
  if (kind === 'restoration') return PublishedItemDefinitionSchema.parse({
    id, name: name.trim(), kind: 'magic_item', category: 'potion', rarity: 'rare', activation: 'carried',
    consumable: true, use: { targets: 'one', parts: [HomebrewRestorationSchema.parse(restoration)] },
  });
  if (kind === 'ranged-weapon') return PublishedItemDefinitionSchema.parse({
    id, name: name.trim(), kind: 'weapon', category: 'simple', attackKind: 'ranged', activation: 'equipped',
    damage: { dice: '1d6', type: 'piercing' }, mastery: 'vex', properties: ['ammunition', 'range'],
    range: { normal: 80, long: 320 }, ammunition: HomebrewAmmunitionSchema.parse(baseItemId ?? 'arrows'),
  });
  if (kind === 'scroll') {
    const variant = homebrewScrollVariant(scrollLevel);
    if (!variant) throw new Error('Círculo de pergaminho inválido.');
    return PublishedItemDefinitionSchema.parse({
      id, name: name.trim(), kind: 'magic_item', category: 'scroll', activation: 'carried',
      consumable: true, variants: [variant],
    });
  }
  if (kind === 'magic-weapon' || kind === 'magic-armor') {
    const category = kind === 'magic-weapon' ? 'weapon' : 'armor';
    const base = baseItemId ?? (category === 'weapon' ? 'longsword' : 'chain_mail');
    // O modelo aceita só a lista fixa do SRD; o Host confere de novo as referências ao publicar.
    if (!magicBaseOptions(kind).includes(base)) throw new Error('Item base inválido para este modelo.');
    return PublishedItemDefinitionSchema.parse({
      id, name: name.trim(), kind: 'magic_item', category, rarity: 'uncommon', activation: 'equipped',
      base: { kind: category, ids: [base] },
      effects: magicEquipmentEffects(category, 1),
    });
  }
  if (kind === 'tool') return DraftItemDefinitionSchema.parse({ id, name: name.trim(), kind: 'tool', category: 'artisan', ability: 'dex', activation: 'carried', utilize: 'O mestre decide a CD e o resultado do uso.', craft: [] });
  if (kind === 'armor-light' || kind === 'armor-medium' || kind === 'armor-heavy' || kind === 'shield') {
    const category = kind === 'armor-light' ? 'light' : kind === 'armor-medium' ? 'medium' : kind === 'armor-heavy' ? 'heavy' : 'shield';
    const effects = category === 'shield' ? [{ type: 'flat_bonus', target: 'ac', value: 2 }]
      : [{ type: 'set_base_ac', base: category === 'light' ? 12 : category === 'medium' ? 14 : 16,
        abilities: category === 'heavy' ? [] : ['dex'], ...(category === 'medium' ? { dexCap: 2 } : {}) }];
    return DraftItemDefinitionSchema.parse({ id, name: name.trim(), kind: 'armor', category, activation: 'equipped', effects,
      ...(category === 'heavy' ? { strength: 13 } : {}),
    });
  }
  if (kind === 'damage' || kind === 'save' || kind === 'attack') {
    const damage = [{ dice: '2d6', type: 'acid' }];
    const part = kind === 'damage' ? { kind, damage } : kind === 'save' ? { kind, damage, ability: 'dex', dc: 13, onSuccess: 'half' } : { kind, damage, range: 'ranged', bonus: 5 };
    return DraftItemDefinitionSchema.parse({ id, name: name.trim(), kind: 'gear', activation: 'carried', consumable: true, use: { targets: 'one', parts: [part] } });
  }
  if (kind === 'advancement') return DraftItemDefinitionSchema.parse({
    id, name: name.trim(), kind: 'magic_item', category: 'wondrous', rarity: 'rare', activation: 'carried', consumable: true,
    use: { targets: 'one', parts: [{ kind: 'permanent', effects: [{ type: 'ability_increase', ability: 'str', value: 1, max: 20 },
      { type: 'grant_proficiency', category: 'skill', id: 'arcana' }] }] },
  });
  if (kind === 'buff' || kind === 'composite') return DraftItemDefinitionSchema.parse({
    id, name: name.trim(), kind: 'magic_item', category: 'potion', rarity: 'common', activation: 'carried', consumable: true,
    use: { targets: 'one', duration: 'Até o início do próximo turno', parts: [
      ...(kind === 'composite' ? [{ kind: 'heal', dice: '2d4+2' }] : []),
      { kind: 'buff', effects: [{ type: 'flat_bonus', target: 'ac', value: 1 }] },
    ] },
  });
  if (kind === 'passive') return DraftItemDefinitionSchema.parse({
    id, name: name.trim(), kind: 'magic_item', category: 'wondrous', rarity: 'uncommon', activation: 'attuned',
    attunement: {}, effects: [{ type: 'resistance', damageType: 'fire' }, { type: 'flat_bonus', target: 'ac', value: 1, when: { wearingArmor: false } }],
  });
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

function magicEquipmentEffects(category: 'weapon' | 'armor', bonus: number) {
  return category === 'weapon'
    ? [{ type: 'flat_bonus', target: 'attack.weapon', value: bonus }, { type: 'flat_bonus', target: 'damage.weapon', value: bonus }]
    : [{ type: 'flat_bonus', target: 'ac', value: bonus }];
}

function magicEquipmentDetails(item: Item): { category: 'weapon' | 'armor'; baseItemId: string; magicalBonus: number } | undefined {
  if (item.kind !== 'magic_item' || (item.category !== 'weapon' && item.category !== 'armor') ||
      !homebrewMagicEquipment(item)) return undefined;
  const baseItemId = item.base?.ids[0];
  const effect = item.effects[0];
  if (baseItemId === undefined || effect?.type !== 'flat_bonus' || typeof effect.value !== 'number') return undefined;
  return { category: item.category, baseItemId, magicalBonus: effect.value };
}

/** Definição do compêndio, não instância: não exibe cargas, quantidade ou proficiência derivadas. */
export function toTidyDefinition(record: ItemDefinitionDraft): TidyItemSheetData {
  const item = record.definition;
  const magic = magicEquipmentDetails(item);
  const scroll = homebrewScroll(item);
  const restoration = homebrewRestoration(item);
  const slotRecovery = homebrewSlotRecovery(item);
  const weaponOil = homebrewWeaponOil(item);
  const summon = homebrewSummon(item);
  const healing = homebrewHealing(item);
  const armorBonus = homebrewArmorBonus(item);
  const armor = homebrewArmor(item);
  const passive = homebrewPassiveEffects(item);
  const advancement = homebrewAdvancement(item);
  const buff = homebrewTimedBuff(item);
  const casting = homebrewChargedCasting(item);
  const combat = homebrewCombat(item);
  const projected: TidyItemSheetData = {
    id: record.id, name: item.name,
    subtype: item.kind === 'weapon' || magic?.category === 'weapon' ? 'weapon' : item.kind === 'tool' ? 'tool'
      : (item.kind === 'gear' || item.kind === 'magic_item') && item.consumable ? 'consumable' : 'equipment',
    ...(item.description === undefined ? {} : { description: item.description }),
    ...(item.chatDescription === undefined ? {} : { chatDescription: item.chatDescription }),
    ...(item.weight === undefined ? {} : { weight: item.weight }),
    ...(item.cost === undefined ? {} : { price: { value: item.cost.amount, denomination: item.cost.coin } }),
    ...(item.kind === 'weapon' ? {
      properties: item.properties,
      details: {
        weaponType: (item.category === 'simple' ? 'simple' : 'martial') + (item.attackKind === 'melee' ? 'M' : 'R'),
        damage: item.damage.dice, damageType: item.damage.type, mastery: item.mastery,
        ...(item.versatileDice === undefined ? {} : { versatile: item.versatileDice }),
        ...(item.ammunition === undefined ? {} : { ammunition: item.ammunition }),
        ...(item.range === undefined ? {} : { rangeNormal: item.range.normal, rangeLong: item.range.long }),
        ...(item.attackKind === "melee" ? { rangeReach: weaponReach(item) } : {}),
      },
    } : {}),
    ...(item.kind === 'tool' ? { details: toolDetails(item) } : {}),
    ...(magic ? { details: { baseItemId: magic.baseItemId, magicalBonus: magic.magicalBonus } } : {}),
    ...(summon ? { details: { 'Criatura invocada': summon.options[0].monsterId, 'Alcance (ft)': summon.range, 'Máximo ativo': summon.maxActive } } : {}),
    ...(weaponOil !== undefined ? { details: { consumableType: 'potion', 'Bônus de ataque e dano': weaponOil } } : {}),
    ...(slotRecovery ? { details: { consumableType: 'potion', 'Círculo máximo recuperado': slotRecovery.maxLevel } } : {}),
    ...(restoration ? { details: {
      consumableType: 'potion', 'Condições removidas': restoration.conditions.join(', ') || 'Nenhuma',
      'Remove Exaustão': restoration.exhaustion === true,
    } } : {}),
    ...(scroll?.scroll ? { rarity: scroll.rarity, details: {
      consumableType: 'scroll', 'Círculo': scroll.scroll.level, 'CD': scroll.scroll.saveDc, 'Bônus de ataque': scroll.scroll.attackBonus,
    } } : {}),
    ...(armor ? { details: { armorType: armor.category, baseAc: armor.baseAc,
      ...(armor.category === 'medium' ? { maxDex: armor.maxDex } : {}),
      ...(armor.category === 'heavy' ? { strengthReq: armor.strengthReq } : {}),
      ...(armor.category !== 'shield' ? { stealthDisadvantage: armor.stealthDisadvantage } : {}),
    } } : {}),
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
    ...(combat ? { activities: [combatActivity(combat)] } : {}),
    ...(summon ? { activities: [{ id: 'summon', name: 'Invocar criatura', type: 'summon',
      description: `Uma criatura (${summon.options[0].monsterId}), até 30 ft; ${summon.duration}.`,
    }] } : {}),
    ...(weaponOil !== undefined ? { activities: [{ id: 'weapon-oil', name: 'Óleo de arma', type: 'utility',
      description: `+${weaponOil} ataque e dano, arma corpo a corpo não mágica cortante ou perfurante. ${HOMEBREW_WEAPON_OIL_DURATION}.`,
    }] } : {}),
    ...(slotRecovery ? { activities: [{ id: 'recover-slot', name: 'Recuperar espaço de magia', type: 'utility',
      description: `Recupera o maior espaço gasto de até ${slotRecovery.maxLevel}º círculo de quem usa.`,
    }] } : {}),
    ...(restoration ? { activities: [{ id: 'restore', name: 'Restauração', type: 'utility',
      description: [...restoration.conditions, ...(restoration.exhaustion ? ['exhaustion'] : [])].join(', '),
    }] } : {}),
    ...(buff ? { activities: [buffActivity(buff)] } : {}),
    ...(advancement ? { advancements: projectAdvancement(advancement) } : {}),
    effects: buff ? projectPassiveEffects(buff.effects) : armorBonus === undefined
      ? passive === undefined ? projectEffectDescriptions(item.effects) : projectPassiveEffects(passive)
      : [{ id: 'ac', name: 'Bônus de CA', configuration: {
        kind: 'base', magical: true, changes: [{ id: 'ac:0', key: 'ac', type: 'flat_bonus', value: String(armorBonus) }],
      } }],
  };
  const consumableType = consumableTypeOf(item);
  if (consumableType && (item.kind === 'gear' || item.kind === 'magic_item')) {
    projected.subtype = 'consumable';
    projected.details = { ...projected.details, consumableType, consumableSubtype: item.consumableSubtype };
  }
  const lootType = lootTypeOf(item);
  if (lootType && (item.kind === 'gear' || item.kind === 'magic_item')) {
    projected.subtype = 'loot';
    projected.details = { ...projected.details, lootType, lootSubtype: item.lootSubtype, magicalLoot: item.kind === 'magic_item',
      ...(item.kind === 'gear' && item.trinket !== undefined ? { trinket: item.trinket } : {}) };
    if (item.rarity !== undefined) projected.rarity = item.rarity;
  }
  const named = item.kind === 'gear' || item.kind === 'magic_item' ? [
    ...(item.activities ?? []).map(activity => definitionActivity(activity)),
    ...(item.kind === 'magic_item' ? item.variants.flatMap(variant => (variant.activities ?? []).map(activity => definitionActivity(activity, variant))) : []),
  ] : [];
  return named.length ? { ...projected, activities: [...(projected.activities ?? []), ...named] } : projected;
}

function buffActivity(buff: HomebrewTimedBuff): NonNullable<TidyItemSheetData['activities']>[number] {
  return { id: 'buff', type: buff.healing ? 'heal' : 'utility', name: 'Efeito temporário', configuration: {
    ...(buff.healing ? { roll: { kind: 'heal' as const, part: { formula: buff.healing.dice, types: [buff.healing.temporary ? 'temphp' : 'healing'] } } } : {}),
    target: { affects: { type: 'self' } },
    duration: { units: 'spec', special: buff.duration },
    appliedEffects: [{ effectId: 'passive' }],
  } };
}

const combatLabels = { damage: 'Dano', save: 'Salvaguarda', attack: 'Ataque' } as const;
function combatActivity(combat: HomebrewCombat): NonNullable<TidyItemSheetData['activities']>[number] {
  const parts = combat.damage.map(damage => ({ formula: damage.dice, types: [damage.type] }));
  const roll = combat.kind === 'damage' ? { kind: 'damage' as const, parts }
    : combat.kind === 'save' ? { kind: 'save' as const, parts, abilities: [combat.ability],
      dc: { calculation: 'custom', formula: String(combat.dc) }, onSave: combat.onSuccess }
      : { kind: 'attack' as const, parts, attackType: combat.range, bonus: String(combat.bonus), flat: true };
  return { id: combat.kind, name: combatLabels[combat.kind], type: combat.kind, configuration: { roll } };
}
