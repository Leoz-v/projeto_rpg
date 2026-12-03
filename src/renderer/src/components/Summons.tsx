import { type ReactNode, useState } from 'react';
import { spaceSquares } from 'rules-engine/space';
import type { ChatEntry, IntentData, SessionState, SummonOffer, Token } from '../../../shared/protocol';
import { cancelAreaPlacement, startAreaPlacement } from '../store/area-placement';
import { sendIntent } from '../store/table';
import type { ChatViewer } from './Chat';

/**
 * Invocar criaturas (nota 0119): quem invoca escolhe as criaturas e põe cada
 * uma no mapa com um clique; o Host confere o alcance e cria os tokens.
 */

type From = IntentData<'summon.place'>['from'];

/** A maior quantidade com estas escolhas: a menor quantidade das criaturas escolhidas. */
const limitOf = (offer: SummonOffer, picks: readonly string[]): number => Math.min(...picks.map((id) => offer.options.find((o) => o.monsterId === id)?.count ?? 1));

export function SummonForm({ offer, label, from, mapId, onDone }: { offer: SummonOffer; label: string; from: From; mapId: string | null; onDone?: () => void }) {
  const first = offer.options[0]?.monsterId ?? '';
  const [picks, setPicks] = useState<string[]>([first]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const limit = offer.random ? 1 : limitOf(offer, picks);

  /** Uma criatura por clique; no último, manda a invocação. */
  const place = (): void => {
    if (!mapId) return;
    const at: { x: number; y: number }[] = [];
    const next = (): void => {
      const i = at.length;
      const option = offer.random ? offer.options.reduce((a, b) => (spaceSquares(b.size) > spaceSquares(a.size) ? b : a)) : offer.options.find((o) => o.monsterId === picks[i]);
      if (!option) return;
      const side = spaceSquares(option.size) * 5;
      startAreaPlacement({
        area: { shape: 'cube', size: Math.max(5, side), origin: 'point' },
        label: `${label}: ${offer.random ? 'criatura sorteada' : option.name}${picks.length > 1 ? ` (${i + 1}/${picks.length})` : ''}`,
        place: (corner) => {
          at.push({ x: corner.x * 100, y: corner.y * 100 });
          if (at.length < picks.length) {
            next();
            return;
          }
          cancelAreaPlacement();
          setBusy(true);
          void sendIntent({ kind: 'summon.place', data: { from, mapId, picks: at.map((p, j) => ({ ...(offer.random ? {} : { monsterId: picks[j] ?? first }), at: p })) } }).then((refused) => {
            setBusy(false);
            setError(refused);
            if (!refused) onDone?.();
          });
        },
      });
    };
    next();
  };

  return (
    <div className="summon-form stack" aria-label={`Invocar: ${label}`}>
      {offer.random ? (
        <p className="hint">O Host sorteia: {offer.options.map((o) => o.name).join(', ')}.</p>
      ) : (
        <div className="row">
          {picks.map((id, i) => (
            <span key={i} className="row">
              <select
                aria-label={`Criatura ${i + 1}`}
                value={id}
                onChange={(e) => {
                  setPicks(picks.map((p, j) => (j === i ? e.target.value : p)));
                }}
              >
                {offer.options.map((o) => (
                  <option key={o.monsterId} value={o.monsterId}>
                    {o.name} (até {o.count})
                  </option>
                ))}
              </select>
              {picks.length > 1 && (
                <button type="button" className="link" aria-label={`Tirar a criatura ${i + 1}`} onClick={() => { setPicks(picks.filter((_, j) => j !== i)); }}>
                  ×
                </button>
              )}
            </span>
          ))}
          {picks.length < limit && (
            <button type="button" className="link" onClick={() => { setPicks([...picks, picks.at(-1) ?? first]); }}>
              + criatura
            </button>
          )}
        </div>
      )}
      {picks.length > limit && <p className="hint">No máximo {limit} com estas escolhas.</p>}
      <p className="hint">
        Até {offer.range} ft de quem invoca · {offer.initiative === 'after' ? 'age logo depois de quem invocou' : 'rola a própria iniciativa'}
        {offer.duration !== undefined ? ` · ${offer.duration}` : ''}
      </p>
      <div className="row">
        <button type="button" className="secondary small" disabled={busy || !mapId || picks.length > limit} onClick={place}>
          {picks.length > 1 ? `Posicionar ${picks.length} no mapa` : 'Posicionar no mapa'}
        </button>
        {onDone && (
          <button type="button" className="link" onClick={onDone}>
            Cancelar
          </button>
        )}
      </div>
      {!mapId && <p className="hint">Abra um mapa para invocar.</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** A invocação de uma magia conjurada, para quem conjurou (ou o mestre), uma vez. */
export function CastSummon({ entry, state, viewer }: { entry: Extract<ChatEntry, { kind: 'spell_cast' }>; state: SessionState; viewer: ChatViewer }) {
  const [open, setOpen] = useState(false);
  const { summon } = entry;
  if (!summon) return null;
  const done = state.chat.some((e) => e.kind === 'summoned' && e.entryOf === entry.id);
  const character = entry.characterId !== undefined ? state.characters[entry.characterId] : undefined;
  const canUse = character !== undefined && (viewer.role === 'gm' || character.ownerId === viewer.playerId);
  return (
    <div className="spell-parts">
      <p>
        <strong>Invocação: </strong>
        {summon.options.length <= 3 ? summon.options.map((o) => `${o.name} (até ${o.count})`).join(', ') : `${summon.options.length} criaturas à escolha`}
        {done && <span className="tag">invocada</span>}
      </p>
      {canUse && !done && (open ? (
        <SummonForm offer={summon} label={entry.spellName} from={{ entryId: entry.id }} mapId={state.activeMapId} onDone={() => { setOpen(false); }} />
      ) : (
        <button type="button" className="link" onClick={() => { setOpen(true); }}>
          invocar…
        </button>
      ))}
    </div>
  );
}

export function SummonedBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'summoned' }>; header: ReactNode }) {
  return (
    <li className="entry spell-applied">
      {header}
      <p>
        <span className="roll-label">{entry.summonerName}</span> invocou {entry.creatures.map((c) => c.name).join(', ')} · {entry.sourceName}
      </p>
      {entry.notes.map((n, i) => (
        <p key={i} className="hint">
          {n}
        </p>
      ))}
    </li>
  );
}

const ENDED: Record<Extract<ChatEntry, { kind: 'summon_ended' }>['reason'], string> = {
  dismissed: 'dispensada',
  zero_hp: 'caiu a 0 PV e sumiu',
  concentration: 'a Concentração acabou',
  replaced: 'trocada por outra',
  summoner_gone: 'quem invocou morreu ou saiu da mesa',
};

export function SummonEndedBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'summon_ended' }>; header: ReactNode }) {
  return (
    <li className="entry condition-event">
      {header}
      <p>
        {entry.name} saiu da mesa ({entry.sourceName})<span className="hint"> · {ENDED[entry.reason]}</span>
      </p>
    </li>
  );
}

/** Dispensar a criatura invocada: o mestre, o dono do token ou quem invocou. */
export function DismissSummon({ token, onError }: { token: Token; onError?: (message: string | null) => void }) {
  if (!token.summon) return null;
  return (
    <button
      type="button"
      className="link danger"
      title={`${token.summon.source}${token.summon.duration !== undefined ? ` · ${token.summon.duration}` : ''}`}
      onClick={() => {
        void sendIntent({ kind: 'summon.dismiss', data: { tokenId: token.id } }).then((refused) => onError?.(refused));
      }}
    >
      Dispensar invocação
    </button>
  );
}

/** O Split que o dano disparou (nota 0120): o botão do mestre, uma vez, com o monstro ainda na mesa. */
export function SplitAction({ entry, state, viewer }: { entry: Extract<ChatEntry, { kind: 'damage_applied' }>; state: SessionState; viewer: ChatViewer }) {
  const [error, setError] = useState<string | null>(null);
  const { split } = entry;
  if (!split || viewer.role !== 'gm') return null;
  const used = state.chat.some((e) => e.kind === 'summoned' && e.entryOf === entry.id);
  const gone = state.tokens[entry.targetTokenId] === undefined;
  return (
    <div className="row">
      {used ? (
        <span className="tag">{split.name} usado</span>
      ) : (
        !gone && (
          <button
            type="button"
            className="secondary small"
            onClick={() => {
              void sendIntent({ kind: 'monster.split', data: { entryId: entry.id } }).then(setError);
            }}
          >
            {split.name}: dividir {entry.targetName} (Reação)
          </button>
        )
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
