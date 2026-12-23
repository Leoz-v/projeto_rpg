import { useEffect, useState } from 'react';
import type { ChatEntry } from '../../../../shared/protocol';
import { openDraft } from '../../store/encounter-draft';

/** Abre a janela quando chega ao chat o sorteio pedido aqui: `expect` antes do pedido, `cancel` se ele falhar. */
export function useArrival(chat: readonly ChatEntry[], kind: 'encounter_generated' | 'treasure_generated'): { expect: () => void; cancel: () => void } {
  const [waiting, setWaiting] = useState<string | null>(null);
  const [arrived, setArrived] = useState<string | null>(null);
  const latest = chat.findLast((each) => each.kind === kind)?.id ?? '';
  if (waiting !== null && latest !== waiting) {
    setWaiting(null);
    setArrived(latest);
  }
  useEffect(() => { if (arrived !== null) openDraft({ kind: kind === 'encounter_generated' ? 'encounter' : 'treasure', entryId: arrived }); }, [arrived, kind]);
  return { expect: () => { setWaiting(latest); }, cancel: () => { setWaiting(null); } };
}
