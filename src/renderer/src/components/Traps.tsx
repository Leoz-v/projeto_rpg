import { type ReactNode, useEffect, useState } from 'react';
import type { Trap } from 'rules-engine/schemas';
import type { ChatEntry, SessionState } from '../../../shared/protocol';
import { cancelAreaPlacement, startAreaPlacement } from '../store/area-placement';
import { sendIntent } from '../store/table';
import { TargetChecklist } from './SaveEffect';
import { ABILITY_LABEL, DAMAGE_LABEL } from './sheet-labels';

/**
 * Armadilhas (nota 0128), no painel do mestre: escolher a armadilha e a faixa
 * de nível, disparar nos tokens marcados ou esconder no mapa (ela dispara
 * quando um token entra no quadrado), e a lista das escondidas no mapa ativo.
 */

/** As faixas de nível da armadilha: a base e as da escala. */
const tiersOf = (trap: Trap): string[] => [trap.levels, ...trap.tiers.map((t) => t.levels)];

/** "CD 13 DES · 2d10 concussão" na faixa escolhida. */
function summary(trap: Trap, tier: number): string {
  const scaled = tier > 0 ? trap.tiers[tier - 1] : undefined;
  const effect = trap.effect;
  if (!effect) return 'O mestre conduz';
  const save = effect.save ? `CD ${scaled?.dc ?? effect.save.dc} ${ABILITY_LABEL[effect.save.ability].short}` : 'sem salvaguarda';
  const damage = (scaled?.damage ?? effect.damage).map((d) => `${d.dice} ${DAMAGE_LABEL[d.type].toLowerCase()}`).join(' + ');
  return [save, damage !== '' ? `${effect.hits !== undefined ? `${effect.hits}× ` : ''}${damage}` : ''].filter((x) => x !== '').join(' · ');
}

export function TrapPanel({ state, onError }: { state: SessionState; onError: (message: string | null) => void }) {
  const [traps, setTraps] = useState<Trap[]>([]);
  const [trapId, setTrapId] = useState('');
  const [tier, setTier] = useState(0);
  const [targets, setTargets] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    void window.vtt.traps().then((r) => {
      if (alive && r.ok) setTraps(r.value);
    });
    return () => {
      alive = false;
    };
  }, []);
  const map = state.activeMapId !== null ? state.maps[state.activeMapId] : undefined;
  const trap = traps.find((t) => t.id === trapId) ?? traps[0];
  if (!trap) return null;
  const tiers = tiersOf(trap);
  const level = Math.min(tier, tiers.length - 1);
  const onMap = Object.values(state.tokens).filter((t) => t.mapId === state.activeMapId);
  const run = (intent: Parameters<typeof sendIntent>[0]): void => {
    void sendIntent(intent).then(onError);
  };
  const hide = (): void => {
    if (!map) return;
    startAreaPlacement({
      area: { shape: 'cube', size: trap.size, origin: 'point' },
      label: `Esconder ${trap.name}`,
      place: (corner) => {
        cancelAreaPlacement();
        run({ kind: 'trap.place', data: { mapId: map.id, trapId: trap.id, tier: level, x: Math.max(0, Math.round(corner.x)), y: Math.max(0, Math.round(corner.y)) } });
      },
    });
  };
  const name = (id: string) => traps.find((t) => t.id === id)?.name ?? id;
  return (
    <div className="stack">
      <div className="row">
        <label>
          Armadilha{' '}
          <select value={trap.id} onChange={(e) => { setTrapId(e.target.value); setTier(0); }}>
            {traps.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Níveis{' '}
          <select value={level} onChange={(e) => { setTier(Number(e.target.value)); }}>
            {tiers.map((t, i) => (
              <option key={t} value={i}>
                {t}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="hint">
        {trap.severity} · {summary(trap, level)}
        <br />
        Gatilho: {trap.trigger}. Duração: {trap.duration}.
      </p>
      <details>
        <summary>Texto, detectar e desarmar</summary>
        <p className="hint">{trap.description}</p>
      </details>
      <TargetChecklist targets={onMap} selected={targets} onChange={setTargets} />
      <div className="row">
        <button type="button" className="secondary small" disabled={targets.length === 0} onClick={() => { run({ kind: 'trap.trigger', data: { trapId: trap.id, tier: level, targetTokenIds: targets } }); }}>
          Disparar nos marcados
        </button>
        <button type="button" className="secondary small" disabled={!map} onClick={hide}>
          Esconder no mapa
        </button>
      </div>
      {map && map.traps.length > 0 && (
        <ul className="items" aria-label="Armadilhas escondidas no mapa">
          {map.traps.map((t) => (
            <li key={t.id} className="row">
              <span>
                {name(t.trapId)} <span className="hint">(níveis {tiersOf(traps.find((x) => x.id === t.trapId) ?? trap)[t.tier] ?? '?'}, célula {t.x},{t.y}{t.triggered > 0 ? `, disparou ${t.triggered}×` : ''})</span>
              </span>
              <label className="check">
                <input type="checkbox" checked={t.armed} onChange={(e) => { run({ kind: 'trap.arm', data: { mapId: map.id, trapRefId: t.id, armed: e.target.checked } }); }} />
                armada
              </label>
              <button type="button" className="link danger" onClick={() => { run({ kind: 'trap.remove', data: { mapId: map.id, trapRefId: t.id } }); }}>
                tirar
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function TrapTriggeredBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'trap_triggered' }>; header: ReactNode }) {
  return (
    <li className="entry condition-event">
      {header}
      <p>
        <span className="roll-label">{entry.trapName}</span> disparou{entry.triggeredBy !== undefined ? ` em ${entry.triggeredBy}` : ''}
        <span className="hint"> · {entry.levels}{entry.hidden ? ' · escondida' : ''}</span>
      </p>
      {entry.results.map((r) => (
        <p key={r.targetTokenId}>
          {r.targetName}: <strong>{r.total}</strong> de dano{r.defenses.length > 0 ? <span className="hint"> ({r.defenses.join('; ')})</span> : null}
          {r.proposalId !== undefined && <span className="tag">proposta</span>}
        </p>
      ))}
      {entry.notes.map((n, i) => (
        <p key={i} className="hint">
          {n}
        </p>
      ))}
    </li>
  );
}
