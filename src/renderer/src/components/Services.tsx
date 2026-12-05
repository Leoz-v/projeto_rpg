import type { ReactNode } from 'react';
import type { ItemSummary } from '../../../shared/ipc';
import type { ChatEntry } from '../../../shared/protocol';

/**
 * Montarias, veículos e serviços (nota 0130): os rótulos do preço e da
 * montaria na busca de itens e a entrada do chat de um serviço pago. Pagar
 * desconta as moedas no Host, com troco; o serviço não vai para o inventário.
 */

type Cost = NonNullable<ItemSummary['cost']>;
type Per = NonNullable<ItemSummary['service']>['per'];

const COIN: Record<Cost['coin'], string> = { cp: 'PC', sp: 'PP', ep: 'PE', gp: 'PO', pp: 'PL' };
const PER: Record<NonNullable<Per>, string> = { day: 'dia', mile: 'milha' };

export const costLabel = (cost: Cost): string => (cost.amount === 0 ? 'grátis' : `${cost.amount.toLocaleString('pt-BR')} ${COIN[cost.coin]}`);

/** "2 PO por dia", "2 PC por milha", "1 PP" (por vez). */
export const servicePriceLabel = (cost: Cost, per: Per): string => `${costLabel(cost)}${per !== undefined && cost.amount > 0 ? ` por ${PER[per]}` : ''}`;

/** O rótulo da quantidade no formulário de pagar. */
export const serviceUnitLabel = (per: Per): string => (per === 'day' ? 'Dias' : per === 'mile' ? 'Milhas' : 'Vezes');

/** O que a busca mostra ao lado do nome: o tipo, o preço e a montaria. */
export function itemSearchHint(item: ItemSummary, kind: string): string {
  const parts = [item.service ? 'serviço' : item.mount ? 'montaria' : kind];
  if (item.cost) parts.push(item.service ? servicePriceLabel(item.cost, item.service.per) : costLabel(item.cost));
  if (item.mount) parts.push(`carga ${item.mount.carryingCapacity.toLocaleString('pt-BR')} lb`);
  return parts.join(', ');
}

export function ServicePaidBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'service_paid' }>; header: ReactNode }) {
  const units = entry.per !== undefined ? ` · ${entry.quantity} ${PER[entry.per]}${entry.quantity === 1 ? '' : 's'}` : entry.quantity > 1 ? ` · ${entry.quantity} vezes` : '';
  return (
    <li className="entry">
      {header}
      <p>
        {entry.characterName} pagou <span className="roll-label">{entry.itemName}</span>
        <span className="hint">{units}</span>: <strong>{costLabel(entry.total)}</strong>
      </p>
    </li>
  );
}
