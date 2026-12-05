import type { ReactNode } from 'react';
import type { ChatEntry } from '../../../shared/protocol';
import { sendIntent } from '../store/table';

/**
 * Bugigangas (SRD 5.2.1, "Trinkets"; nota 0131): o botão que pede ao Host a
 * rolagem de 1d100 na tabela e a entrada do chat com o resultado. O dono rola
 * uma vez; o mestre, sempre.
 */

export function TrinketButton({ characterId, onError }: { characterId: string; onError: (message: string | null) => void }) {
  return (
    <button
      type="button"
      className="secondary small"
      title="Rola 1d100 na tabela de bugigangas e põe o item no inventário"
      onClick={() => {
        void sendIntent({ kind: 'trinket.roll', data: { characterId } }).then(onError);
      }}
    >
      Rolar bugiganga
    </button>
  );
}

export function TrinketRolledBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'trinket_rolled' }>; header: ReactNode }) {
  return (
    <li className="entry">
      {header}
      <p>
        {entry.characterName} rolou uma bugiganga <span className="hint">(d100: {entry.roll === 100 ? '00' : String(entry.roll).padStart(2, '0')})</span>: <span className="roll-label">{entry.itemName}</span>
      </p>
    </li>
  );
}
