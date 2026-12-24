import type { InventoryEntry } from '../schemas/inventory';
import type { Item } from '../schemas/item';
import type { Compendium } from '../srd';
import { fitsBase } from './items';
import { itemActivities, hasActivityUses } from './item-use';
import { scrollOf, scrollSpells } from './scrolls';

/**
 * A mecânica de um item publicado muda (nota 0248): cada cópia nos
 * inventários se ajusta à definição nova, sem perder o que ainda vale.
 * O que não tem ajuste seguro (outro tipo de item, a magia de um pergaminho
 * que deixa de caber) recusa a mudança, e o mestre cria uma cópia.
 */

/** Por que a definição publicada não pode virar a nova, ou undefined. */
export function publishedItemChangeProblem(before: Item, after: Item): string | undefined {
  if (before.kind !== after.kind) return 'O tipo de um item publicado não muda. Crie uma cópia para mudar o tipo.';
  if (before.kind === 'armor' && after.kind === 'armor' && (before.category === 'shield') !== (after.category === 'shield')) {
    return 'Um escudo publicado não vira armadura, nem o contrário. Crie uma cópia.';
  }
  return undefined;
}

export interface ReconciledEntry {
  entry: InventoryEntry;
  /** O que mudou nesta cópia, em pt-BR, para o mestre conferir antes de salvar. */
  changes: string[];
  /** A cópia não tem ajuste seguro: a mudança é recusada. */
  problem?: string | undefined;
}

/** O item físico da cópia: o item base de uma arma ou armadura mágica genérica, ou o próprio item. */
function physicalKind(item: Item, entry: Pick<InventoryEntry, 'baseItemId'>, compendium: Compendium): Item['kind'] {
  if (item.kind !== 'magic_item' || !item.base) return item.kind;
  const baseId = entry.baseItemId ?? (item.base.ids.length === 1 ? item.base.ids[0] : undefined);
  return compendium.items.find((i) => i.id === baseId)?.kind ?? item.base.kind;
}

/**
 * Ajusta uma cópia de `before` para a definição `after` (mesmo id). O
 * compêndio já tem a definição nova. Sem mudanças, devolve a mesma entrada.
 */
export function reconcileInventoryEntry(entry: InventoryEntry, before: Item, after: Item, compendium: Compendium): ReconciledEntry {
  const next: InventoryEntry = { ...entry };
  const changes: string[] = [];
  const magic = after.kind === 'magic_item' ? after : undefined;

  // Variante.
  const variants = magic?.variants ?? [];
  if (variants.length === 0) {
    if (next.variantId !== undefined) { delete next.variantId; changes.push('a variante foi removida'); }
  } else if (!variants.some((v) => v.id === next.variantId)) {
    const first = variants[0];
    if (first) { next.variantId = first.id; changes.push(`a variante passa a ser ${first.name}`); }
  }

  // Item base.
  if (!magic?.base) {
    if (next.baseItemId !== undefined) { delete next.baseItemId; changes.push('o item base foi removido'); }
  } else {
    const rule = magic.base;
    const current = next.baseItemId === undefined ? undefined : compendium.items.find((i) => i.id === next.baseItemId);
    const implicit = next.baseItemId === undefined && rule.ids.length === 1;
    if (!implicit && !(current && fitsBase(magic, current))) {
      const option = compendium.items.find((i) => i.kind !== 'magic_item' && fitsBase(magic, i) && (rule.ids.length === 0 || i.id === rule.ids[0]))
        ?? compendium.items.find((i) => i.kind !== 'magic_item' && fitsBase(magic, i));
      if (!option) return { entry, changes, problem: `${after.name}: nenhum item base serve para a definição nova.` };
      if (rule.ids.length === 1) delete next.baseItemId; else next.baseItemId = option.id;
      changes.push(`o item base passa a ser ${option.name}`);
    }
  }

  // Equipado: a cópia vestida ou empunhada deixa de ser do mesmo tipo físico (outro item base).
  if (next.equipped && physicalKind(before, entry, compendium) !== physicalKind(after, next, compendium)) {
    next.equipped = false;
    changes.push('foi desequipado');
  }

  // Arma do pacto: só continua numa arma.
  if (next.pact && physicalKind(after, next, compendium) !== 'weapon') {
    delete next.pact;
    changes.push('deixa de ser a arma do pacto');
  }

  // A exceção pertence ao tipo físico que o mestre avaliou.
  if (next.trainingOverride !== undefined && physicalKind(before, entry, compendium) !== physicalKind(after, next, compendium)) {
    return { entry, changes, problem: 'Remova a exceção de treinamento antes de mudar o tipo físico da cópia.' };
  }

  // Sintonização.
  const attunes = magic ? magic.attunement !== undefined : after.activation === 'attuned';
  if (next.attuned && !attunes) {
    next.attuned = false;
    changes.push('a sintonização foi desfeita (o item não exige mais)');
  }

  // Cargas gastas.
  if (next.chargesSpent !== undefined) {
    const max = magic?.charges?.max;
    if (max === undefined) { delete next.chargesSpent; changes.push('as cargas foram removidas'); }
    else if (next.chargesSpent > max) { next.chargesSpent = max; changes.push(`as cargas gastas caem para ${max} (o novo máximo)`); }
  }

  if (hasActivityUses(after, next.variantId) && next.quantity !== 1) return { entry, changes, problem: 'Separe as cópias antes de declarar usos independentes.' };
  if (next.activityUsesSpent) {
    const activities = itemActivities(after, next.variantId);
    for (const [id, spent] of Object.entries(next.activityUsesSpent)) {
      const rule = activities.find(activity => activity.id === id)?.uses;
      if (spent > 0 && (!rule || spent > rule.max)) return { entry, changes, problem: 'A nova definição não preserva os usos gastos de uma atividade.' };
    }
    const spent = Object.fromEntries(Object.entries(next.activityUsesSpent).filter(([, amount]) => amount > 0));
    if (Object.keys(spent).length !== Object.keys(next.activityUsesSpent).length) {
      next.activityUsesSpent = spent;
      changes.push('contadores vazios de atividades foram limpos');
    }
  }

  // Pergaminho.
  if (next.spellId !== undefined) {
    const scroll = scrollOf(after, next.variantId);
    if (!scroll) {
      delete next.spellId;
      delete next.scribed;
      changes.push('a magia guardada foi removida (não é mais um pergaminho)');
    } else if (!scrollSpells(scroll, compendium.spells).some((s) => s.id === next.spellId)) {
      return { entry, changes, problem: `${after.name}: a magia guardada numa cópia não cabe no círculo novo do pergaminho.` };
    }
  }

  return changes.length > 0 ? { entry: next, changes } : { entry, changes };
}
