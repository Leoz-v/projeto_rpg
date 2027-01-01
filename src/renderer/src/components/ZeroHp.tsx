import { canUseSheet } from '../../../shared/sheet-access';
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
  const mine = character !== undefined && (viewer.role === 'gm' || canUseSheet(character, viewer.playerId));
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

type RecoverySave = NonNullable<Extract<ChatEntry, { kind: 'zero_hp' }>['save']>;

function RecoveryDice({ save }: { save: RecoverySave }) {
  if (save.diceTerms?.length) return <>{save.diceTerms.flatMap((term, group) => term.results.map((die, i) => {
    const sign = group === 0 ? '' : term.sign === -1 ? '−' : '+';
    const label = die.status === 'rerolled' ? 'Dado rolado novamente' : die.status === 'discarded' ? 'Dado descartado' : 'Dado mantido';
    return <span key={`${group}:${i}`} className={`die${die.status === 'kept' ? '' : ' dropped'}`}
      title={`${label}: d${term.sides} ${sign}${die.face}${die.effective === undefined ? '' : ` (vale ${die.effective})`}`}>
      {sign}{die.face}
    </span>;
  }))}</>;
  const kept = save.dice.indexOf(save.natural);
  return <>
    {save.dice.map((value, i) => <span key={i} className={`die${i === kept ? '' : ' dropped'}`}>{value}</span>)}
    {save.modifierDice?.flatMap((group, index) => group.rolls.map((die, i) =>
      <span key={`${index}:${i}`} className="die">{group.subtract ? '−' : '+'}{die.value}</span>))}
  </>;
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
          <RecoveryDice save={entry.save} />
          <span className="roll-score">
            <span className="total">= {entry.save.total}</span>
            <RollOutcome success={entry.save.success}>{entry.save.success ? 'sucesso' : 'falhou'}</RollOutcome>
          </span>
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
