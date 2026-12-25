import type { LootType } from 'rules-engine/schemas';

export const LOOT_TYPE_LABEL = {
  art: 'Objeto de arte', gear: 'Equipamento', gem: 'Gema', junk: 'Bugiganga',
  material: 'Material', resource: 'Recurso', trade: 'Mercadoria', treasure: 'Tesouro',
} satisfies Record<LootType, string>;
