import type { Creature } from '../schemas/creature';
import type { Item, Armor } from '../schemas/item';
import { homebrewMagicEquipment } from '../schemas/homebrew-magic-equipment';
import type { Inventory, InventoryEntry } from '../schemas/inventory';
import type { Effect } from '../schemas/effect';
import { abilityModifier } from './math';
import { fitsBase } from './items';
import type { CreatureAcContribution, NamedEffects } from './creature-effects';

export interface NpcArmorLoadout {
  armorId: string | null;
  shieldId: string | null;
  /** Ausente: treinamento confirmado na seleção anterior. */
  armorTrained?: boolean | undefined;
  shieldTrained?: boolean | undefined;
}
export interface NpcArmorDefinition {
  category: Armor['category'];
  name: string;
  base: number;
  dexterity: boolean;
  dexCap?: number;
  bonus: number;
  strength?: number;
  stealth: boolean;
  attunement: boolean;
  effects: Effect[];
}

/** Subconjunto de armaduras sem maldição, reação ou ativação especial. */
export function npcArmorDefinition(entry: Pick<InventoryEntry, 'itemId' | 'baseItemId' | 'variantId' | 'spellId'>, item: Item, lookup: (id: string) => Item | undefined): NpcArmorDefinition | undefined {
  if (entry.itemId !== item.id || entry.spellId !== undefined) return undefined;
  let physical: Armor;
  let name = item.name;
  let magicEffects: Effect[] = [];
  let attunement = false;
  if (item.kind === 'armor') {
    if (entry.baseItemId !== undefined || entry.variantId !== undefined) return undefined;
    physical = item;
  } else if (item.kind === 'magic_item' && (['armor_plus', 'shield_plus', 'armor_of_resistance'].includes(item.id) || (item.id.startsWith('homebrew_') && homebrewMagicEquipment(item))) && item.base?.kind === 'armor') {
    if (item.consumable || item.use || item.charges || item.casting || item.summon || (item.attunement && (item.attunement.by || item.attunement.classes.length || item.attunement.spellcaster))) return undefined;
    const baseId = entry.baseItemId ?? (item.base.ids.length === 1 ? item.base.ids[0] : undefined);
    const base = baseId === undefined ? undefined : lookup(baseId);
    if (base?.kind !== 'armor' || !fitsBase(item, base)) return undefined;
    const variant = item.variants.find(v => v.id === entry.variantId);
    if ((item.variants.length > 0 && !variant) || (entry.variantId !== undefined && !variant) || variant?.use || variant?.scroll || variant?.summon) return undefined;
    physical = base;
    name = (variant?.name ?? item.name) + ' (' + base.name + ')';
    attunement = item.attunement !== undefined;
    magicEffects = [...item.effects, ...(variant?.effects ?? [])];
  } else return undefined;
  const result: NpcArmorDefinition = { category: physical.category, name, base: 0, dexterity: false, bonus: 0, stealth: false, attunement, effects: [], ...(physical.strength !== undefined ? { strength: physical.strength } : {}) };
  let formulas = 0;
  for (const effect of physical.effects) {
    if (effect.when !== undefined || ('note' in effect && effect.note !== undefined)) return undefined;
    if (effect.type === 'set_base_ac' && physical.category !== 'shield' && (effect.abilities.length === 0 || (effect.abilities.length === 1 && effect.abilities[0] === 'dex'))) {
      formulas++;
      result.base = effect.base;
      result.dexterity = effect.abilities.length > 0;
      if (effect.dexCap !== undefined) result.dexCap = effect.dexCap;
    } else if (effect.type === 'flat_bonus' && effect.target === 'ac' && typeof effect.value === 'number') result.bonus += effect.value;
    else if (effect.type === 'disadvantage' && effect.target === 'skill.stealth') result.stealth = true;
    else return undefined;
  }
  if (formulas !== (physical.category === 'shield' ? 0 : 1)) return undefined;
  for (const effect of magicEffects) {
    if (effect.when !== undefined || ('note' in effect && effect.note !== undefined)) return undefined;
    if (effect.type === 'flat_bonus' && effect.target === 'ac' && typeof effect.value === 'number') result.bonus += effect.value;
    else if (effect.type === 'resistance' && item.id === 'armor_of_resistance') result.effects.push(effect);
    else return undefined;
  }
  return result;
}

export function npcArmorActive(entry: InventoryEntry, definition: NpcArmorDefinition): boolean {
  return entry.equipped && entry.quantity === 1 && !entry.pact && entry.attuned === definition.attunement;
}

/** A escolha explícita substitui toda a CA do bloco, inclusive escudo antigo. */
export function npcArmorDefense(creature: Creature, inventory: Inventory, loadout: NpcArmorLoadout, lookup: (id: string) => Item | undefined): { ac: number; breakdown: CreatureAcContribution[]; effects: NamedEffects[]; reminders: string[]; untrained: boolean; walkPenalty: number } {
  const get = (id: string | null, shield: boolean) => {
    const entry = inventory.items.find(e => e.instanceId === id);
    const item = entry ? lookup(entry.itemId) : undefined;
    const definition = entry && item ? npcArmorDefinition(entry, item, lookup) : undefined;
    return entry && definition && npcArmorActive(entry, definition) && (definition.category === 'shield') === shield ? definition : undefined;
  };
  const armor = get(loadout.armorId, false);
  const selectedShield = get(loadout.shieldId, true);
  const shield = loadout.shieldTrained === false ? undefined : selectedShield;
  const untrained = armor !== undefined && loadout.armorTrained === false;
  const walkPenalty = armor?.strength !== undefined && creature.abilities.str < armor.strength ? 10 : 0;
  const dex = abilityModifier(creature.abilities.dex);
  const breakdown: CreatureAcContribution[] = [{ label: armor?.name ?? 'Sem armadura', value: armor?.base ?? 10, kind: 'base' }];
  if (!armor || armor.dexterity) breakdown.push({ label: 'Destreza', value: armor ? Math.min(dex, armor.dexCap ?? dex) : dex, kind: 'bonus' });
  if (armor && armor.bonus !== 0) breakdown.push({ label: armor.name + ' (bônus)', value: armor.bonus, kind: 'bonus' });
  if (shield) breakdown.push({ label: shield.name, value: shield.bonus, kind: 'bonus' });
  const ac = breakdown.reduce((sum, entry) => sum + entry.value, 0);
  const active = [armor, shield].filter((d): d is NpcArmorDefinition => d !== undefined);
  const reminders = ['CA do bloco substituída: ' + (armor?.name ?? 'Sem armadura (10 + DES)') + (shield ? ' + ' + shield.name : '')];
  if (walkPenalty) reminders.push(`Força insuficiente: deslocamento de caminhada ${Math.max(0, creature.speed.walk - walkPenalty)} ft (base ${creature.speed.walk} ft; apenas penalidade de armadura).`);
  if (selectedShield && !shield) reminders.push('Escudo sem treinamento: nenhum bônus de CA.');
  if (untrained) reminders.push('Armadura sem treinamento: Desvantagem em testes d20 de FOR/DES; conjuração proibida (mestre para ações do bloco).');
  if (armor?.stealth) reminders.push(armor.name + ': Desvantagem em Furtividade (mestre).');
  reminders.push('Mãos livres, deslocamento efetivamente gasto e demais propriedades: mestre.');
  return { ac, breakdown, effects: active.filter(d => d.effects.length).map(d => ({ name: d.name, effects: d.effects })), reminders, untrained, walkPenalty };
}
