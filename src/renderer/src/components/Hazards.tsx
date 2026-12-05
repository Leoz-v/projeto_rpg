import { type ReactNode, useEffect, useState } from 'react';
import type { Hazard } from 'rules-engine/schemas';
import type { ChatEntry, SessionState } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { TargetChecklist } from './SaveEffect';
import { ABILITY_LABEL, CONDITION_LABEL, DAMAGE_LABEL } from './sheet-labels';

/**
 * Perigos, ambiente e medo (nota 0132), no painel do mestre: escolher o
 * perigo, ajustar a altura da queda, a vez (a hora no calor) ou a CD, marcar
 * os alvos e aplicar. O Host rola. Em chamas e sufocando ficam no token até
 * acabar, pelos botões nas condições.
 */

const GROUP_LABEL: Record<Hazard['group'], string> = { hazard: 'Perigos', need: 'Água e comida', environment: 'Ambiente', fear: 'Medo', mental_stress: 'Estresse mental' };
const EVERY_LABEL: Record<NonNullable<Hazard['every']>, string> = { turn: 'a cada turno', minute: 'a cada minuto', hour: 'a cada hora', day: 'a cada dia' };
const GROUPS = Object.keys(GROUP_LABEL) as Hazard['group'][];

/** "CON CD 10 · Exaustão na falha". */
function summary(hazard: Hazard): string {
  const { apply } = hazard;
  const every = hazard.every ? ` · ${EVERY_LABEL[hazard.every]}` : '';
  switch (apply.kind) {
    case 'fall':
      return `1d6 de concussão a cada 10 ft (até 20d6), Caído${every}`;
    case 'ongoing':
      return `${apply.state === 'burning' ? '1d4 de fogo no início de cada turno' : 'Exaustão no fim de cada turno'}, até acabar`;
    case 'exhaustion':
      return `1 nível de Exaustão, sem salvaguarda${every}`;
    case 'note':
      return `O mestre conduz pelo texto${apply.roll ? ` (rola ${apply.roll.dice} × ${apply.roll.times})` : ''}`;
    case 'save': {
      const fail = [
        ...apply.damage.map((d) => `${d.dice} ${DAMAGE_LABEL[d.type].toLowerCase()}`),
        ...apply.conditions.map((c) => CONDITION_LABEL[c]),
        ...(apply.exhaustion ? ['Exaustão'] : []),
      ];
      return `${ABILITY_LABEL[apply.ability].short} CD ${apply.dc}${apply.dcStep !== undefined ? ` (+${apply.dcStep} a cada vez)` : ''} · na falha: ${fail.join(', ')}${every}`;
    }
  }
}

export function HazardPanel({ state, onError }: { state: SessionState; onError: (message: string | null) => void }) {
  const [hazards, setHazards] = useState<Hazard[]>([]);
  const [hazardId, setHazardId] = useState('');
  const [targets, setTargets] = useState<string[]>([]);
  const [feet, setFeet] = useState(10);
  const [water, setWater] = useState(false);
  const [repeat, setRepeat] = useState(1);
  const [dc, setDc] = useState('');
  const [half, setHalf] = useState(false);
  useEffect(() => {
    let alive = true;
    void window.vtt.hazards().then((r) => {
      if (alive && r.ok) setHazards(r.value);
    });
    return () => {
      alive = false;
    };
  }, []);
  const hazard = hazards.find((h) => h.id === hazardId) ?? hazards[0];
  if (!hazard) return null;
  const onMap = Object.values(state.tokens).filter((t) => t.mapId === state.activeMapId);
  const { apply } = hazard;
  const customDc = Number(dc);
  const apply_ = (): void => {
    void sendIntent({
      kind: 'hazard.apply',
      data: {
        hazardId: hazard.id,
        targetTokenIds: targets,
        ...(apply.kind === 'fall' ? { feet, ...(water ? { water: true as const } : {}) } : {}),
        ...(apply.kind === 'save' && apply.dcStep !== undefined ? { repeat } : {}),
        ...(apply.kind === 'save' && dc !== '' && customDc >= 1 && customDc <= 40 ? { dc: Math.trunc(customDc) } : {}),
        ...(hazard.group === 'mental_stress' && half ? { halfOnSuccess: true as const } : {}),
      },
    }).then(onError);
  };
  return (
    <div className="stack">
      <label>
        Perigo{' '}
        <select
          value={hazard.id}
          onChange={(e) => {
            setHazardId(e.target.value);
            setDc('');
            setRepeat(1);
          }}
        >
          {GROUPS.map((g) => (
            <optgroup key={g} label={GROUP_LABEL[g]}>
              {hazards
                .filter((h) => h.group === g)
                .map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
      <p className="hint">{summary(hazard)}</p>
      <details>
        <summary>Texto do SRD</summary>
        <p className="hint">{hazard.description}</p>
      </details>
      {apply.kind === 'fall' && (
        <div className="row">
          <label>
            Altura (ft){' '}
            <input type="number" min={10} max={10000} step={10} value={feet} onChange={(e) => { setFeet(Math.max(0, Math.min(10000, Math.trunc(Number(e.target.value) || 0)))); }} />
          </label>
          <label className="check">
            <input type="checkbox" checked={water} onChange={(e) => { setWater(e.target.checked); }} />
            caiu na água (teste de CD 15 para metade)
          </label>
        </div>
      )}
      {apply.kind === 'save' && (
        <div className="row">
          {apply.dcStep !== undefined && (
            <label>
              Vez{' '}
              <input type="number" min={1} max={100} value={repeat} aria-label="Quantas vezes (a hora no calor)" onChange={(e) => { setRepeat(Math.max(1, Math.min(100, Math.trunc(Number(e.target.value) || 1)))); }} />
            </label>
          )}
          <label>
            Outra CD{' '}
            <input type="number" min={1} max={40} value={dc} placeholder={String(apply.dc)} onChange={(e) => { setDc(e.target.value); }} />
          </label>
          {hazard.group === 'mental_stress' && (
            <label className="check">
              <input type="checkbox" checked={half} onChange={(e) => { setHalf(e.target.checked); }} />
              metade do dano no sucesso
            </label>
          )}
        </div>
      )}
      <TargetChecklist targets={onMap} selected={targets} onChange={setTargets} />
      <button type="button" className="secondary small" disabled={targets.length === 0} onClick={apply_}>
        Aplicar nos marcados
      </button>
    </div>
  );
}

export function HazardAppliedBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'hazard_applied' }>; header: ReactNode }) {
  return (
    <li className="entry condition-event">
      {header}
      <p>
        <span className="roll-label">{entry.hazardName}</span>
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
