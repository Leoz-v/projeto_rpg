import { useState } from 'react';
import type { SessionState, TreasureRequest } from '../../../../shared/protocol';
import { sendIntent } from '../../store/table';
import { PartyFields, useParty } from '../Encounters';
import { Icon } from '../Icon';
import { TREASURE_NAME } from './generated';
import { usePartyRequest } from './ManualParty';
import { useArrival } from './useArrival';

const HINT: Record<TreasureRequest['size'], string> = {
  pocket: 'Algumas moedas e, raramente, um item.', small: 'Moedas e, em geral, um item mágico.', large: 'Bastante ouro e de um a quatro itens mágicos.',
};

/** Sorteio de tesouro pelo nível do grupo (nota 0328). O Host sorteia; a janela de Guardar tesouro abre com o resultado. */
export function TreasurePanel({ state }: { state: SessionState }) {
  const group = useParty(state);
  const { party, fields } = usePartyRequest(group.characters.filter((c) => !group.left.includes(c.id) && (group.levels[c.id] ?? 0) > 0).map((c) => c.id));
  const [size, setSize] = useState<TreasureRequest['size']>('small');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const arrival = useArrival(state.chat, 'treasure_generated');
  const generate = async () => {
    if (!party) return;
    setBusy(true);
    setError(null);
    arrival.expect();
    const problem = await sendIntent({ kind: 'treasure.generate', data: { party, size } }).catch(() => 'Não foi possível falar com a mesa.');
    setBusy(false);
    setError(problem);
    if (problem !== null) arrival.cancel();
  };
  return <form className="stack" aria-label="Sortear tesouro" onSubmit={(e) => { e.preventDefault(); void generate(); }}>
    {group.characters.length > 0 && <PartyFields group={group} />}
    {fields}
    <label>Tamanho
      <select value={size} onChange={(e) => { setSize(e.target.value as TreasureRequest['size']); }}>
        {(Object.keys(TREASURE_NAME) as TreasureRequest['size'][]).map((key) => <option key={key} value={key}>{TREASURE_NAME[key]}</option>)}
      </select>
    </label>
    <p className="hint">{HINT[size]} As quantias e raridades sobem com o nível do grupo.</p>
    {error && <p role="alert" className="error">{error}</p>}
    <button type="submit" disabled={busy || !party}><Icon name="dice-d20" /> {busy ? 'Sorteando…' : 'Sortear tesouro'}</button>
  </form>;
}
