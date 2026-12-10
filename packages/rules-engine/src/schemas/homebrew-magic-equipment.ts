import { z } from 'zod';
import type { Item } from './item';

const magicWeaponBases = new Set([
  'club', 'dagger', 'greatclub', 'handaxe', 'javelin', 'light_hammer', 'mace', 'quarterstaff',
  'sickle', 'spear', 'dart', 'light_crossbow', 'shortbow', 'sling', 'battleaxe', 'flail',
  'glaive', 'greataxe', 'greatsword', 'halberd', 'lance', 'longsword', 'maul', 'morningstar',
  'pike', 'rapier', 'scimitar', 'shortsword', 'trident', 'warhammer', 'war_pick', 'whip',
  'blowgun', 'hand_crossbow', 'heavy_crossbow', 'longbow', 'musket', 'pistol',
]);
const magicArmorBases = new Set([
  'padded_armor', 'leather_armor', 'studded_leather_armor', 'hide_armor', 'chain_shirt',
  'scale_mail', 'breastplate', 'half_plate_armor', 'ring_mail', 'chain_mail', 'splint_armor',
  'plate_armor', 'shield',
]);
/** Opções de criação no editor; a publicação continua usando a mesma lista fechada. */
export function homebrewMagicBaseIds(category: 'weapon' | 'armor'): readonly string[] {
  return [...(category === 'weapon' ? magicWeaponBases : magicArmorBases)];
}

const MagicEquipmentBonusSchema = z.strictObject({
  type: z.literal('flat_bonus'),
  target: z.enum(['attack.weapon', 'damage.weapon', 'ac']),
  value: z.int().min(1).max(3),
});

/** Equipamento mágico de bônus fixo, resolvido pelo motor a partir do item físico. */
export function homebrewMagicEquipment(item: Item): boolean {
  if (item.kind !== 'magic_item' || (item.category !== 'weapon' && item.category !== 'armor') ||
      item.activation !== 'equipped' || item.attunement !== undefined || item.consumable ||
      item.use !== undefined || item.casting !== undefined || item.charges !== undefined ||
      item.summon !== undefined || item.perPurchase !== undefined || item.variants.length !== 0 ||
      item.rarity === undefined || !item.base || item.base.kind !== item.category ||
      item.base.ids.length !== 1 || item.base.categories.length !== 0 ||
      item.base.attackKind !== undefined) return false;
  const id = item.base.ids[0];
  if (id === undefined || !(item.category === 'weapon' ? magicWeaponBases : magicArmorBases).has(id)) return false;
  const parsed = z.array(MagicEquipmentBonusSchema).safeParse(item.effects);
  if (!parsed.success) return false;
  const effects = parsed.data;
  if (item.category === 'armor') return effects.length === 1 && effects[0]?.target === 'ac';
  const attack = effects.find(effect => effect.target === 'attack.weapon');
  const damage = effects.find(effect => effect.target === 'damage.weapon');
  return effects.length === 2 && attack !== undefined && damage !== undefined && attack.value === damage.value;
}

