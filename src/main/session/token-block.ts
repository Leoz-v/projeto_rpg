import { npcInventoryPassiveEffects, npcInventorySaveEffects, npcArmorDefense, conditionDefenses, creatureAcDetails, creatureMovementSpeeds, SPEED_ZERO_CONDITIONS, creatureDefenses, npcInventoryDefenses, shiftedCreature, shiftedVariant, withEffectDefenses, type Condition, type Item, type NamedEffects } from 'rules-engine';
import type { Creature } from 'rules-engine/schemas';
import type { Token } from '../../shared/protocol';

/**
 * O bloco de um token de monstro (notas 0124 e 0125): o do compêndio, na
 * forma do próprio Shape-Shift (`shift`); numa forma de magia, o da forma por
 * cima dele (`shiftedCreature`); na troca de bloco (Incubus Form), o outro
 * bloco inteiro. Ataques, salvaguardas, CA, deslocamentos, sentidos, defesas e
 * ações vêm daqui; os PV são do token.
 */
export function tokenBlock(creature: (id: string) => Creature | undefined, token: Pick<Token, 'monsterId' | 'form' | 'shift'>): Creature | undefined {
  const own = token.monsterId !== null ? creature(token.monsterId) : undefined;
  if (!own) return undefined;
  const { form } = token;
  const shift = token.shift?.formId;
  if (!form) return shiftedVariant(own, shift);
  const shape = creature(form.monsterId);
  if (!shape) return shiftedVariant(own, shift);
  if (form.swap) return shiftedVariant(shape, shift);
  return shiftedCreature(own, shape, { mental: form.keepMental, type: form.takesType !== true });
}

function tokenArmorDefense(creature: Creature | undefined, token: Token, item: (id: string) => Item | undefined) {
  if (!creature || !token.npcInventory?.armorLoadout || token.characterId !== null || token.summon !== null || token.form || token.shift) return undefined;
  return npcArmorDefense(creature, token.npcInventory.inventory, token.npcInventory.armorLoadout, item);
}

/** A mesma restrição de equipamento para todas as conjurações do NPC. */
export function npcArmorCastBlocked(creature: Creature | undefined, token: Token, item: (id: string) => Item | undefined): boolean {
  return tokenArmorDefense(creature, token, item)?.untrained ?? false;
}

/** Uma única derivação para a resolução de combate e a apresentação do token. */
export function tokenCombatDefenses(creature: Creature, token: Token, conditions: ReadonlySet<Condition>, item: (id: string) => Item | undefined) {
  const { defenses, reminders } = creatureDefenses(creature);
  const accessories = token.npcInventory && token.characterId === null && token.summon === null && !token.form && !token.shift
    ? npcInventoryDefenses(token.npcInventory.inventory, token.npcInventory.defensiveItemIds ?? [], item) : [];
  const replacement = tokenArmorDefense(creature, token, item);
  const passive = token.npcInventory && token.characterId === null && token.summon === null && !token.form && !token.shift
    ? npcInventoryPassiveEffects(token.npcInventory.inventory, token.npcInventory.passiveItemIds ?? [], item) : [];
  const effects = [...token.spellEffects, ...accessories, ...passive, ...(replacement?.effects ?? [])];
  const saveEffects = tokenEquipmentRollEffects(creature, token, item, 'save').filter(source => source.effects.some(effect => effect.type === 'flat_bonus'));
  const acDetails = creatureAcDetails(replacement?.breakdown ?? [{ label: 'CA do bloco', value: creature.ac, kind: 'base' }], effects);
  return {
    creature,
    armorCastBlocked: replacement?.untrained ?? false,
    ac: acDetails.ac,
    acBreakdown: acDetails.breakdown,
    defenses: withEffectDefenses(conditionDefenses(conditions, defenses), effects),
    reminders: [...reminders, ...(replacement?.reminders ?? []), ...accessories.map(accessory => 'Acessório defensivo adicional: ' + accessory.name), ...saveEffects.map(source => 'Bônus de salvaguarda adicional: ' + source.name), ...passive.map(source => 'Efeito passivo adicional: ' + source.name)],
  };
}

/** Efeitos de rolagem do equipamento, sem modificar o bloco ou spellEffects persistidos. */
export function tokenEquipmentRollEffects(creature: Creature | undefined, token: Token, item: (id: string) => Item | undefined, roll: 'save' | 'initiative' | 'check' | 'weapon' | 'other'): NamedEffects[] {
  const current = token.npcInventory;
  if (!creature || !current || token.characterId !== null || token.summon !== null || token.form || token.shift) return [];
  const result = roll === 'save' ? npcInventorySaveEffects(current.inventory, current.saveItemIds ?? [], item)
    : roll === 'initiative' ? npcInventoryPassiveEffects(current.inventory, current.passiveItemIds ?? [], item) : [];
  const armor = tokenArmorDefense(creature, token, item);
  if (armor?.untrained) {
    if (roll === 'save') result.push({ name: 'Armadura sem treinamento', effects: [{ type: 'disadvantage', target: 'save.str' }, { type: 'disadvantage', target: 'save.dex' }] });
    if (roll === 'check') result.push({ name: 'Armadura sem treinamento', effects: [{ type: 'disadvantage', target: 'check.str' }, { type: 'disadvantage', target: 'check.dex' }] });
    if (roll === 'initiative') result.push({ name: 'Armadura sem treinamento', effects: [{ type: 'disadvantage', target: 'initiative' }] });
    if (roll === 'weapon') result.push({ name: 'Armadura sem treinamento', effects: [{ type: 'disadvantage', target: 'attack.all' }] });
  }
  return result;
}

/** NPC movement in both Host elevation rules and visible sheet projection. */
export function tokenNpcMovementSpeeds(creature: Creature | undefined, token: Token, conditions: ReadonlySet<Condition>, exhaustion: number) {
  if (token.dead || SPEED_ZERO_CONDITIONS.some(condition => conditions.has(condition))) return { walk: 0, fly: 0, climb: 0, swim: 0, burrow: 0 };
  return creatureMovementSpeeds(creature?.speed, token.spellEffects.flatMap(source => source.effects), exhaustion);
}
