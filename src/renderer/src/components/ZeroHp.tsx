import { RollOutcome } from './RollOutcome';
import { type ReactNode, useState } from 'react';
import type { ChatEntry, PendingZeroHp, Role, SessionState } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { ABILITY_LABEL } from './sheet-labels';

/**
 * Usos ao cair a 0 PV (nota 0089): a espera no fim do chat, com os botões
 * para o dono e o mestre, e o registro da decisão.
 */

interface Viewer {
  playerId: string;
  role: Role;
}

export function PendingZeroHpEntry({ pending, state, viewer }: { pending: PendingZeroHp; state: SessionState; viewer: Viewer }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const character = state.characters[pending.characterId];
  const mine = character !== undefined && (viewer.role === 'gm' || character.ownerId === viewer.playerId);
  const decide = (featureId?: string): void => {
    setBusy(true);
    void sendIntent({ kind: 'zero_hp.resolve', data: { pendingId: pending.id, ...(featureId !== undefined ? { featureId } : {}) } }).then((refused) => {
      setBusy(false);
      setError(refused);
    });
  };
  return (
    <li className="entry roll">
      <p>
        <strong>{pending.characterName}</strong> caiu a 0 PV
      </p>
      {mine ? (
        <div className="proposal">
          {pending.options.map((o) => (
            <button key={o.featureId} type="button" className="small" disabled={busy} onClick={() => { decide(o.featureId); }}>
              Usar {o.name}
              {o.dc !== undefined ? ` (CD ${o.dc})` : ''}
            </button>
          ))}
          <button type="button" className="secondary small" disabled={busy} onClick={() => { decide(); }}>
            Não usar
          </button>
        </div>
      ) : (
        <p className="hint">Aguardando {pending.characterName} decidir</p>
      )}
      {error !== null && <p className="error">{error}</p>}
    </li>
  );
}

export function ZeroHpBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'zero_hp' }>; header: ReactNode }) {
  return (
    <li className="entry applied">
      {header}
      <p>
        <strong>{entry.characterName}</strong> {entry.used ? `usou ${entry.featureName ?? ''}` : 'não usou nada ao cair a 0 PV'}
        {entry.hp !== undefined && `: fica com ${entry.hp} PV`}
      </p>
      {entry.save && (
        <p className="roll-result">
          <span className="roll-label">
            Salvaguarda de {ABILITY_LABEL[entry.save.ability].short} · CD {entry.save.dc}
          </span>
          {entry.save.dice.map((value, i) => (
            <span key={i} className={`die${value !== entry.save?.natural ? ' dropped' : ''}`}>
              {value}
            </span>
          ))}
          <span className="total">= {entry.save.total}</span>
          <RollOutcome success={entry.save.success}>{entry.save.success ? 'sucesso' : 'falhou'}</RollOutcome>
        </p>
      )}
      {entry.notes.map((n, i) => (
        <p key={i} className="hint">
          {n}
        </p>
      ))}
    </li>
  );
}
