import { type ReactNode, useState } from 'react';
import { SizeSchema } from 'rules-engine/schemas';
import { distanceFeet } from 'rules-engine/space';
import { type ChatEntry, type SessionState, type Token, WORLD_UNITS_PER_CELL } from '../../../shared/protocol';
import { sendIntent } from '../store/table';

/**
 * Combate montado e debaixo d'água (nota 0136), na HUD do token: montar numa
 * criatura maior a até 5 ft (controlada ou independente), desmontar, e a
 * marca de debaixo d'água (só o mestre). O Host confere e aplica as regras.
 */

const SIZES = SizeSchema.options;
const footprint = (t: Token) => ({ x: t.position.x / WORLD_UNITS_PER_CELL, y: t.position.y / WORLD_UNITS_PER_CELL, size: t.size });

export function MountControls({ token, state, canControl, isGm, onError }: { token: Token; state: SessionState; canControl: boolean; isGm: boolean; onError: (m: string | null) => void }) {
  const [mountId, setMountId] = useState('');
  const [controlled, setControlled] = useState(true);
  const send = (intent: Parameters<typeof sendIntent>[0]): void => {
    void sendIntent(intent).then(onError);
  };
  const tokens = Object.values(state.tokens);
  const ridden = (id: string) => tokens.find((t) => t.mounted?.tokenId === id);
  const rider = ridden(token.id);
  const mount = token.mounted ? state.tokens[token.mounted.tokenId] : undefined;
  // As montarias possíveis: maiores, a até 5 ft, sem ninguém montado e que não montam ninguém.
  const candidates = token.mounted || rider
    ? []
    : tokens.filter(
        (t) =>
          t.id !== token.id &&
          t.mapId === token.mapId &&
          !t.mounted &&
          !ridden(t.id) &&
          SIZES.indexOf(t.size) > SIZES.indexOf(token.size) &&
          distanceFeet(footprint(token), footprint(t)) <= 5 &&
          (isGm || (canControl && t.ownerIds.some((id) => token.ownerIds.includes(id)))),
      );
  const chosen = candidates.find((t) => t.id === mountId) ?? candidates[0];
  if (!mount && !rider && candidates.length === 0 && !isGm) return null;
  return (
    <div className="token-hud-section">
      {mount && (
        <div className="row">
          <span>
            Montado em <strong>{mount.name}</strong> ({token.mounted?.controlled ? 'controlada' : 'independente'})
          </span>
          {canControl && (
            <button type="button" className="secondary small" onClick={() => { send({ kind: 'token.dismount', data: { riderTokenId: token.id } }); }}>
              Desmontar
            </button>
          )}
        </div>
      )}
      {rider && (
        <p className="hint">
          Montaria de <strong>{rider.name}</strong>
          {rider.mounted?.controlled ? ' (controlada: age logo depois e só com Dash, Disengage ou Dodge)' : ' (independente)'}
        </p>
      )}
      {canControl && chosen && (
        <div className="row">
          <label>
            Montar em{' '}
            <select value={chosen.id} onChange={(e) => { setMountId(e.target.value); }}>
              {candidates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label className="check" title="Treinada para aceitar quem monta: age na sua iniciativa">
            <input type="checkbox" checked={controlled} onChange={(e) => { setControlled(e.target.checked); }} />
            controlada
          </label>
          <button type="button" className="secondary small" onClick={() => { send({ kind: 'token.mount', data: { riderTokenId: token.id, mountTokenId: chosen.id, controlled } }); }}>
            Montar
          </button>
        </div>
      )}
      {isGm && (
        <label className="check" title="Armas impedidas e Resistência a fogo">
          <input type="checkbox" checked={token.underwater} onChange={(e) => { send({ kind: 'token.underwater', data: { tokenIds: [token.id], underwater: e.target.checked } }); }} />
          Debaixo d&apos;água
        </label>
      )}
      {!isGm && token.underwater && <p className="hint">Debaixo d&apos;água</p>}
    </div>
  );
}

const EVENT_LABEL: Record<Extract<ChatEntry, { kind: 'mount' }>['event'], string> = { mounted: 'montou em', dismounted: 'desmontou de', fell: 'caiu de' };

export function MountBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'mount' }>; header: ReactNode }) {
  return (
    <li className="entry condition-event">
      {header}
      <p>
        <span className="roll-label">Montaria</span> {entry.riderName} {EVENT_LABEL[entry.event]} {entry.mountName}
      </p>
      {entry.notes.map((n, i) => (
        <p key={i} className="hint">
          {n}
        </p>
      ))}
    </li>
  );
}
