import type { ConsumableType, ConsumableSubtype } from 'rules-engine/schemas';

export const CONSUMABLE_TYPE_LABEL = {
  ammo: 'Munição', potion: 'Poção', poison: 'Veneno', food: 'Provisão / Comida',
  scroll: 'Pergaminho', wand: 'Varinha', rod: 'Bastão', trinket: 'Bugiganga', wondrous: 'Item maravilhoso',
} satisfies Record<ConsumableType, string>;

export const CONSUMABLE_SUBTYPE_LABEL = {
  arrow: 'Flecha', crossbowBolt: 'Virote', energyCell: 'Célula de energia',
  firearmBullet: 'Projétil de arma de fogo', slingBullet: 'Projétil de funda', blowgunNeedle: 'Agulha de zarabatana',
  contact: 'Contato', ingested: 'Ingestão', inhaled: 'Inalação', injury: 'Ferimento',
} satisfies Record<ConsumableSubtype, string>;
