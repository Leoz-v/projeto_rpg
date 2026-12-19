import { useState } from 'react';
import { ABILITIES, SKILLS } from 'rules-engine/schemas';
import type { Intent, RollRequest, SessionState } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { rollTargetLabel } from './SheetRollEntries';
import { SidebarSection } from './SidebarSection';

const options: RollRequest['target'][] = [
  ...ABILITIES.map(ability => ({ kind: 'ability' as const, ability })),
  ...SKILLS.map(skill => ({ kind: 'skill' as const, skill })),
  ...ABILITIES.map(ability => ({ kind: 'save' as const, ability })),
];
function optionId(target: RollRequest['target']) {
  return target.kind + '-' + (target.kind === 'skill' ? target.skill : target.ability);
}

const categories = { ability: 'Atributos', skill: 'Perícias', save: 'Salvaguardas' };
const statuses = { pending: 'Pendente', rolled: 'Rolou', cancelled: 'Cancelado' };

function useRequestAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function send(intent: Intent) {
    setBusy(true);
    setError(null);
    try {
      setError(await sendIntent(intent));
    } catch {
      setError('Falha ao enviar. Confira a conexão e tente novamente.');
    } finally {
      setBusy(false);
    }
  }
  return { send, busy, error };
}

function description(request: RollRequest) {
  return rollTargetLabel(request.target) + (request.visibility === 'gm' ? ' · Secreta' : ' · Pública');
}

export function RollRequests({ state }: { state: SessionState }) {
  const request = state.rollRequest;
  const pending = request?.recipients.some(r => r.status === 'pending');
  const { busy, error, send } = useRequestAction();
  const [target, setTarget] = useState<RollRequest['target']>({ kind: 'skill', skill: 'perception' });
  const [secret, setSecret] = useState(false);
  const [selection, setSelection] = useState<string[]>([]);
  const choices = Object.values(state.characters).filter(c => {
    const owner = state.players[c.ownerId];
    return owner?.role === 'player' && owner.connected && c.baseScores !== null;
  });
  const selected = choices.filter(c => selection.includes(c.id));
  return (
    <SidebarSection id="roll-requests" title="Pedir rolagem" autoExpandWhen={pending === true}>
      <div className="stack roll-requests">
        {request && <div className="stack" role="status">
          <strong>{description(request)}</strong>
          {request.recipients.map(r => (
            <div key={r.playerId}>
              {state.players[r.playerId]?.displayName} · {state.characters[r.characterId]?.name ?? 'Ficha removida'} · {statuses[r.status]}
              {r.status === 'pending' && !state.players[r.playerId]?.connected && ' (desconectado)'}
            </div>
          ))}
        </div>}
        {pending && request ? (
          <button type="button" className="secondary" disabled={busy}
            onClick={() => void send({ kind: 'roll.cancel', data: { requestId: request.id } })}>
            Cancelar pedido
          </button>
        ) : choices.length === 0 ? (
          <p className="hint">Aguardando jogadores conectados com atributos definidos na ficha.</p>
        ) : (
          <>
            <label>Rolagem
              <select value={optionId(target)} onChange={event => {
                const choice = options.find(t => optionId(t) === event.target.value);
                if (choice) setTarget(choice);
              }}>
                {Object.entries(categories).map(([kind, label]) => (
                  <optgroup key={kind} label={label}>
                    {options.filter(t => t.kind === kind).map(t => <option key={optionId(t)} value={optionId(t)}>{rollTargetLabel(t)}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            <fieldset>
              <legend>Uma ficha por jogador</legend>
              {choices.map(c => <label className="check" key={c.id}>
                <input type="checkbox" checked={selection.includes(c.id)}
                  disabled={selected.some(other => other.ownerId === c.ownerId && other.id !== c.id)}
                  onChange={event => { setSelection(event.target.checked ? [...selection, c.id] : selection.filter(id => id !== c.id)); }} />
                {state.players[c.ownerId]?.displayName} · {c.name}
              </label>)}
            </fieldset>
            <label className="check">
              <input type="checkbox" checked={secret} onChange={event => { setSecret(event.target.checked); }} />
              Secreta para o mestre
            </label>
            <button type="button" disabled={busy || !selected.length} onClick={() => void send({
              kind: 'roll.request',
              data: { target, characterIds: selected.map(c => c.id), visibility: secret ? 'gm' : 'public', previousId: request?.id ?? null },
            })}>Enviar pedido</button>
          </>
        )}
        {error && <span role="alert">{error}</span>}
      </div>
    </SidebarSection>
  );
}

export function RollPrompt({ state, playerId }: { state: SessionState; playerId: string }) {
  const { busy, error, send } = useRequestAction();
  const request = state.rollRequest;
  const recipient = request?.recipients.find(r => r.playerId === playerId && r.status === 'pending');
  if (!request || !recipient) return null;
  return (
    <section className="player-roll-request" aria-label="Pedido de rolagem" aria-live="polite">
      <div>
        <strong>O mestre pediu uma rolagem</strong>
        <div>{state.characters[recipient.characterId]?.name} · {description(request)}</div>
        {error && <span role="alert">{error}</span>}
      </div>
      <button type="button" disabled={busy} onClick={() => void send({ kind: 'roll.answer', data: { requestId: request.id } })}>
        Rolar
      </button>
    </section>
  );
}
