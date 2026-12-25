import { projectEffectDescriptions } from './actor-effect-summary';
import type { DerivedSheet, InventoryLine } from 'rules-engine';
import { consumableTypeOf, lootTypeOf, weaponReach } from 'rules-engine/schemas';
import type { TidyItemSheetData } from '../tidy';
import { inventoryDefinitionProse } from '../../../shared/inventory-definition-prose';
import type { InventoryItemDetail } from '../../../shared/ipc';
import { toolDetails } from './tidy-tool';
import { inventoryActivities } from './tidy-item-activities';

/** Metadados de apresentação; não recalcula efeitos ou regras do inventário. */
export function toTidyItemSheetData(
  characterId: string,
  line: InventoryLine,
  metadata: InventoryItemDetail | undefined,
  attack: DerivedSheet['attacks'][number] | undefined,
): TidyItemSheetData {
  if (line.unidentifiedDescription !== undefined) return {
    id: JSON.stringify([characterId, line.instanceId]), name: line.name,
    subtype: line.kind === 'weapon' ? 'weapon' : line.kind === 'tool' ? 'tool' : 'equipment',
    description: line.unidentifiedDescription, identified: false, quantity: line.quantity,
    equipped: line.equipped, ...(line.unitWeight === undefined ? {} : { weight: line.unitWeight }),
  };
  const item = metadata?.definition;
  const base = metadata?.base ?? item;
  const magic = item?.kind === 'magic_item' ? item : undefined;
  const variant = magic?.variants.find((entry) => entry.id === metadata?.variantId);
  const consumable = (item?.kind === 'gear' || item?.kind === 'magic_item') && item.consumable;
  const lootType = lootTypeOf(item);
  const subtype = lootType ? 'loot' : line.kind === 'weapon' ? 'weapon'
    : line.kind === 'tool' ? 'tool' : consumable || line.scroll ? 'consumable' : 'equipment';
  const detail: Record<string, string | number | boolean | undefined> = {};
  if (lootType && (item?.kind === 'gear' || item?.kind === 'magic_item')) {
    Object.assign(detail, { lootType, lootSubtype: item.lootSubtype, magicalLoot: item.kind === 'magic_item',
      ...(item.kind === 'gear' && item.trinket !== undefined ? { trinket: item.trinket } : {}) });
  }
  if (base?.kind === 'weapon') {
    detail.weaponType = base.category === 'simple'
      ? (base.attackKind === 'melee' ? 'simpleM' : 'simpleR')
      : (base.attackKind === 'melee' ? 'martialM' : 'martialR');
    detail.damage = base.damage.dice;
    detail.damageType = base.damage.type;
    detail.versatile = base.versatileDice;
    detail.rangeNormal = base.range?.normal;
    detail.rangeLong = base.range?.long;
    if (base.attackKind === "melee") detail.rangeReach = attack?.reach ?? weaponReach(base);
    detail.mastery = base.mastery;
    if (base.ammunition !== undefined) detail.ammunition = base.ammunition;
    detail.proficient = attack?.proficient;
  }
  if (base?.kind === 'tool') Object.assign(detail, toolDetails(base));
  if (base?.kind === 'armor') {
    detail.armorType = base.category;
    detail.strengthReq = base.strength;
    const ac = base.effects.find((effect) => effect.type === 'set_base_ac');
    if (ac) {
      detail.baseAc = ac.base;
      detail.maxDex = ac.dexCap;
    }
  }
  const consumableType = consumableTypeOf(item);
  if (consumableType && (item?.kind === 'gear' || item?.kind === 'magic_item')) Object.assign(detail, { consumableType, consumableSubtype: item.consumableSubtype });
  else if (line.scroll) detail.consumableType = 'scroll';
  if (line.charges) {
    detail.usesValue = line.charges.available;
    detail.usesMax = line.charges.max;
    detail.recovery = line.charges.regain;
  }
  const cost = variant?.cost ?? item?.cost ?? base?.cost;
  const weight = line.unitWeight;
  const purchase = item?.perPurchase ?? base?.perPurchase;
  const rarity = variant?.rarity ?? magic?.rarity ?? (item?.kind === 'gear' ? item.rarity : undefined);
  const description = [
    ...inventoryDefinitionProse(item, metadata?.base),
    line.scroll?.spell ? `Magia: ${line.scroll.spell}` : undefined,
    line.scroll?.problem,
    purchase ? `Preço do compêndio por lote de ${purchase} unidades; peso exibido por unidade.` : undefined,
    !metadata ? 'Detalhes do compêndio indisponíveis; exibindo os dados da ficha.' : undefined,
  ].filter(Boolean).join('\n\n');
  const effects = projectEffectDescriptions([
    ...(item?.effects ?? []),
    ...(metadata?.base?.effects ?? []),
    ...(variant?.effects ?? []),
  ]);
  return {
    id: JSON.stringify([characterId, line.instanceId]),
    name: line.name,
    ...(metadata?.image ? { image: metadata.image } : {}),
    subtype,
    description: metadata?.copyDescription ?? description,
    ...(metadata?.copyDescription !== undefined || item?.chatDescription === undefined ? {} : { chatDescription: item.chatDescription }),
    quantity: line.quantity,
    equipped: line.equipped,
    attunement: line.attuned ? 'attuned' : line.requiresAttunement ? 'required' : 'none',
    ...(weight === undefined ? {} : { weight }),
    ...(cost === undefined ? {} : { price: { value: cost.amount, denomination: cost.coin } }),
    ...(rarity === undefined ? {} : { rarity }),
    ...(base?.kind === 'weapon' ? { properties: base.properties } : {}),
    details: detail,
    activities: inventoryActivities(line, attack),
    effects,
  };
}
