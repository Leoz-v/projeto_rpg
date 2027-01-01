import { canUseSheet } from '../../../shared/sheet-access';
import { type ReactNode, useState } from 'react';
import type { DamageType } from 'rules-engine/schemas';
import { spaceSquares } from 'rules-engine/space';
import type { ChatEntry, IntentData, SessionState, SummonOffer, Token } from '../../../shared/protocol';
import { cancelAreaPlacement, startAreaPlacement } from '../store/area-placement';
import { formatLength, useMeasurements } from '../store/measurements';
import { sendIntent } from '../store/table';
import type { ChatViewer } from './Chat';

/**
 * Invocar criaturas (nota 0119): quem invoca escolhe as criaturas e põe cada
 * uma no mapa com um clique; o Host confere o alcance e cria os tokens.
 */

type From = IntentData<'summon.place'>['from'];

/** A maior quantidade com estas escolhas: a menor quantidade das criaturas escolhidas. */
const limitOf = (offer: SummonOffer, picks: readonly string[]): number => Math.min(...picks.map((id) => offer.options.find((o) => o.monsterId === id)?.count ?? 1));

/** Um clique por criatura no mapa (o quadrado do tamanho dela); no último, devolve as posições. */
function placeAll(creatures: readonly { name: string; size: Token['size'] }[], label: string, done: (at: { x: number; y: number }[]) => void): void {
  const at: { x: number; y: number }[] = [];
  const next = (): void => {
    const i = at.length;
    const creature = creatures[i];
    if (!creature) return;
    startAreaPlacement({
      area: { shape: 'cube', size: Math.max(5, spaceSquares(creature.size) * 5), origin: 'point' },
      label: `${label}: ${creature.name}${creatures.length > 1 ? ` (${i + 1}/${creatures.length})` : ''}`,
      place: (corner) => {
        at.push({ x: corner.x * 100, y: corner.y * 100 });
        if (at.length < creatures.length) {
          next();
          return;
        }
        cancelAreaPlacement();
        done(at);
      },
    });
  };
  next();
}

const DAMAGE_NAMES: Partial<Record<string, string>> = { acid: 'Ácido', cold: 'Frio', fire: 'Fogo', lightning: 'Elétrico', poison: 'Veneno' };

/**
 * O bloco dentro da magia (nota 0126): a variante de cada criatura (o tipo do
 * corcel, o inseto, o tamanho do objeto), quantas cabem e, no Summon Dragon,
 * a Resistência que quem conjura ganha.
 */
function BlockSummonForm({ offer, block, label, from, mapId, onDone }: { offer: SummonOffer; block: NonNullable<SummonOffer['block']>; label: string; from: From; mapId: string | null; onDone?: () => void }) {
  useMeasurements();
  const first = block.variants[0]?.id ?? '';
  const [picks, setPicks] = useState<string[]>([first]);
  const [shared, setShared] = useState<DamageType | undefined>(block.sharedResistances?.[0]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const variant = (id: string) => block.variants.find((v) => v.id === id);
  const budget = block.count === 'ability_modifier' ? Math.max(1, block.params?.abilityModifier ?? 1) : block.count;
  const used = picks.reduce((sum, id) => sum + (variant(id)?.weight ?? 1), 0);
  const creatures = picks.map((id) => ({ name: variant(id) ? `${block.name} (${variant(id)?.name ?? ''})` : block.name, size: variant(id)?.size ?? block.size }));
  const place = (): void => {
    if (!mapId) return;
    placeAll(creatures, label, (at) => {
      setBusy(true);
      const data: IntentData<'summon.place'> = {
        from,
        mapId,
        picks: at.map((p, j) => ({ ...(block.variants.length > 0 ? { variant: picks[j] ?? first } : {}), at: p })),
        ...(block.sharedResistances && shared !== undefined ? { shared } : {}),
      };
      void sendIntent({ kind: 'summon.place', data }).then((refused) => {
        setBusy(false);
        setError(refused);
        if (!refused) onDone?.();
      });
    });
  };
  return (
    <div className="summon-form stack" aria-label={`Invocar: ${label}`}>
      {block.variants.length > 0 && (
        <div className="row">
          {picks.map((id, i) => (
            <span key={i} className="row">
              <label>
                {block.count === 1 ? 'Variante' : `Criatura ${i + 1}`}{' '}
                <select value={id} onChange={(e) => { setPicks(picks.map((p, j) => (j === i ? e.target.value : p))); }}>
                  {block.variants.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                      {block.count === 'ability_modifier' ? ` (conta ${v.weight})` : ''}
                    </option>
                  ))}
                </select>
              </label>
              {picks.length > 1 && (
                <button type="button" className="link" aria-label={`Tirar a criatura ${i + 1}`} onClick={() => { setPicks(picks.filter((_, j) => j !== i)); }}>
                  ×
                </button>
              )}
            </span>
          ))}
          {used < budget && (
            <button type="button" className="link" onClick={() => { setPicks([...picks, first]); }}>
              + criatura
            </button>
          )}
        </div>
      )}
      {block.count === 'ability_modifier' && <p className="hint">Usados {used} de {budget} (Médio ou menor conta 1, Grande 2, Enorme 3).</p>}
      {block.sharedResistances && (
        <label>
          Resistência para quem conjura{' '}
          <select value={shared ?? ''} onChange={(e) => { setShared(block.sharedResistances?.find((t) => t === e.target.value)); }}>
            {block.sharedResistances.map((t) => (
              <option key={t} value={t}>
                {DAMAGE_NAMES[t] ?? t}
              </option>
            ))}
          </select>
        </label>
      )}
      <p className="hint">
        Até {formatLength(offer.range)} de quem invoca · age logo depois de quem invocou{block.lifeBond ? ' · Life Bond' : ''}
        {block.params ? ` · ${block.params.level}º círculo` : ''}
      </p>
      <div className="row">
        <button type="button" className="secondary small" disabled={busy || !mapId || used > budget} onClick={place}>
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

export function SummonForm({ offer, label, from, mapId, onDone }: { offer: SummonOffer; label: string; from: From; mapId: string | null; onDone?: () => void }) {
  if (offer.block) return <BlockSummonForm offer={offer} block={offer.block} label={label} from={from} mapId={mapId} {...(onDone ? { onDone } : {})} />;
  return <CompendiumSummonForm offer={offer} label={label} from={from} mapId={mapId} {...(onDone ? { onDone } : {})} />;
}

function CompendiumSummonForm({ offer, label, from, mapId, onDone }: { offer: SummonOffer; label: string; from: From; mapId: string | null; onDone?: () => void }) {
  useMeasurements();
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
        Até {formatLength(offer.range)} de quem invoca · {offer.initiative === 'after' ? 'age logo depois de quem invocou' : 'rola a própria iniciativa'}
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
  const canUse = character !== undefined && (viewer.role === 'gm' || canUseSheet(character, viewer.playerId));
  return (
    <div className="spell-parts">
      <p>
        <strong>Invocação: </strong>
        {summon.block
          ? `${summon.block.name}${summon.block.variants.length > 0 ? ` (${summon.block.variants.map((v) => v.name).join(', ')})` : ''}`
          : summon.options.length <= 3
            ? summon.options.map((o) => `${o.name} (até ${o.count})`).join(', ')
            : `${summon.options.length} criaturas à escolha`}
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
