import { npcArmorDefense, conditionDefenses, creatureAc, creatureDefenses, npcInventoryDefenses, shiftedCreature, shiftedVariant, withEffectDefenses, type Condition, type Item } from 'rules-engine';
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

/** Uma única derivação para a resolução de combate e a apresentação do token. */
export function tokenCombatDefenses(creature: Creature, token: Token, conditions: ReadonlySet<Condition>, item: (id: string) => Item | undefined) {
  const { defenses, reminders } = creatureDefenses(creature);
  const accessories = token.npcInventory && token.characterId === null && token.summon === null && !token.form && !token.shift
    ? npcInventoryDefenses(token.npcInventory.inventory, token.npcInventory.defensiveItemIds ?? [], item) : [];
  const replacement = token.npcInventory?.armorLoadout && token.characterId === null && token.summon === null && !token.form && !token.shift
    ? npcArmorDefense(creature, token.npcInventory.inventory, token.npcInventory.armorLoadout, item) : undefined;
  const effects = [...token.spellEffects, ...accessories, ...(replacement?.effects ?? [])];
  return {
    creature,
    ac: creatureAc(replacement?.ac ?? creature.ac, effects),
    defenses: withEffectDefenses(conditionDefenses(conditions, defenses), effects),
    reminders: [...reminders, ...(replacement?.reminders ?? []), ...accessories.map(accessory => 'Acessório defensivo adicional: ' + accessory.name)],
  };
}
