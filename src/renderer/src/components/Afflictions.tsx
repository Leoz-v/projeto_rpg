import { type ReactNode, useEffect, useState } from 'react';
import type { Affliction, AfflictionState } from 'rules-engine/schemas';
import type { ChatEntry, CreatureTarget, Intent, SessionState } from '../../../shared/protocol';
import { formatLength } from '../store/measurements';
import { sendIntent } from '../store/table';
import { TargetChecklist } from './SaveEffect';
import { ABILITY_LABEL, CONDITION_LABEL } from './sheet-labels';

/**
 * Maldições e contágios (nota 0133): a seção do painel do mestre que expõe os
 * personagens marcados, as etiquetas nas condições do personagem (com a
 * pomada, a recuperação e o fim pela magia) e a entrada no chat. O Host rola.
 */

let catalog: Promise<Affliction[]> | undefined;

/** O catálogo do compêndio, pedido uma vez. */
function useAfflictions(): Affliction[] {
  const [list, setList] = useState<Affliction[]>([]);
  useEffect(() => {
    let alive = true;
    catalog ??= window.vtt.afflictions().then((r) => (r.ok ? r.value : []));
    void catalog.then((value) => {
      if (alive) setList(value);
    });
    return () => {
      alive = false;
    };
  }, []);
  return list;
}

/** "CON CD 10 · incubação 1d4 dias · Exaustão presa". */
function summary(a: Affliction): string {
  const parts = a.infection ? [`${ABILITY_LABEL[a.infection.ability].short} CD ${a.infection.dc} para não pegar`] : ['pega direto (o acerto do monstro)'];
  if (a.incubation !== undefined) parts.push(`efeitos em ${a.incubation} dias`);
  if (a.symptoms.conditions.length > 0) parts.push(a.symptoms.conditions.map((c) => CONDITION_LABEL[c]).join(', '));
  if (a.symptoms.exhaustion) parts.push(a.symptoms.exhaustion === 'locked' ? 'Exaustão até acabar' : 'Exaustão');
  if (a.possession) parts.push('o demônio assume num 1 natural');
  if (a.source) parts.push('pelo acerto ou pela falha na ação do monstro');
  if (a.maxHpLoss !== undefined) parts.push(`PV máximos −${a.maxHpLoss} a cada amanhecer`);
  if (a.fight) parts.push(`combate ${a.fight.at === 'dawn' ? 'ao amanhecer' : 'no descanso longo'} (${ABILITY_LABEL[a.fight.ability].short} CD ${a.fight.dc})`);
  if (a.spread?.kind === 'emanation') parts.push(`espalha a ${formatLength(a.spread.radius)} no início do turno`);
  if (a.spread?.kind === 'contact') parts.push('espalha pelo contato (aplique aqui)');
  return parts.join(' · ');
}

export function AfflictionPanel({ state, onError }: { state: SessionState; onError: (message: string | null) => void }) {
  const afflictions = useAfflictions();
  const [afflictionId, setAfflictionId] = useState('');
  const [targets, setTargets] = useState<string[]>([]);
  const [noSave, setNoSave] = useState(false);
  const [dc, setDc] = useState('');
  const affliction = afflictions.find((a) => a.id === afflictionId) ?? afflictions[0];
  if (!affliction) return null;
  // Só personagens pegam (escolha do usuário, nota 0133).
  const onMap = Object.values(state.tokens).filter((t) => t.mapId === state.activeMapId && t.characterId !== null);
  const customDc = Number(dc);
  const apply = (): void => {
    void sendIntent({
      kind: 'affliction.apply',
      data: {
        afflictionId: affliction.id,
        targetTokenIds: targets,
        ...(noSave ? { noSave: true as const } : {}),
        ...(!noSave && dc !== '' && customDc >= 1 && customDc <= 40 ? { dc: Math.trunc(customDc) } : {}),
      },
    }).then(onError);
  };
  return (
    <div className="stack">
      <label>
        Maldição ou contágio{' '}
        <select
          value={affliction.id}
          onChange={(e) => {
            setAfflictionId(e.target.value);
            setDc('');
          }}
        >
          {(['curse', 'contagion'] as const).map((kind) => (
            <optgroup key={kind} label={kind === 'curse' ? 'Maldições' : 'Contágios mágicos'}>
              {afflictions
                .filter((a) => a.kind === kind)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
      <p className="hint">{summary(affliction)}</p>
      <details>
        <summary>Texto do SRD</summary>
        <p className="hint">{affliction.description}</p>
      </details>
      <div className="row">
        <label className="check">
          <input type="checkbox" checked={noSave} onChange={(e) => { setNoSave(e.target.checked); }} />
          pega sem salvaguarda
        </label>
        {!noSave && affliction.infection && (
          <label>
            Outra CD{' '}
            <input type="number" min={1} max={40} value={dc} placeholder={String(affliction.infection.dc)} onChange={(e) => { setDc(e.target.value); }} />
          </label>
        )}
      </div>
      <TargetChecklist targets={onMap} selected={targets} onChange={setTargets} />
      <button type="button" className="secondary small" disabled={targets.length === 0} onClick={apply}>
        Expor os marcados
      </button>
    </div>
  );
}

/** O estado num texto curto: "incubando, 2 dia(s)", "suprimido", "o demônio no controle". */
function status(a: Affliction, s: AfflictionState): string {
  const parts: string[] = [];
  if (s.incubating !== undefined) parts.push(`incubando, ${s.incubating} dia(s)`);
  if (s.suppressed) parts.push('suprimido pela pomada');
  if (s.doses !== undefined && a.ointment) parts.push(`${s.doses}/${a.ointment.doses} doses`);
  if (s.successes !== undefined && a.fight?.successes !== undefined) parts.push(`${s.successes}/${a.fight.successes} sucessos`);
  if (s.advantage) parts.push('Vantagem para combater');
  if (s.laughing) parts.push('rindo');
  if (s.controlled) parts.push('o demônio no controle');
  if (s.maxHpLost !== undefined) parts.push(`−${s.maxHpLost} PV máximos`);
  if (a.noHealing === 'always') parts.push('sem cura');
  if (a.noHealing === 'unless_underwater') parts.push("sem cura fora d'água");
  if (a.noRest && a.noRest.length > 0) parts.push(`sem descanso ${a.noRest.map((r) => (r === 'short' ? 'curto' : 'longo')).join(' e ')}`);
  return parts.join(', ');
}

/** As maldições e os contágios nas condições do personagem, com os botões de quem pode mudar. */
export function AfflictionTags({ target, list, canEdit, busy, send }: { target: CreatureTarget; list: readonly AfflictionState[]; canEdit: boolean; busy: boolean; send: (intent: Intent) => void }) {
  const afflictions = useAfflictions();
  return (
    <>
      {list.map((s) => {
        const a = afflictions.find((x) => x.id === s.id);
        const name = a?.name ?? s.id;
        const detail = a ? status(a, s) : '';
        return (
          <span key={s.id} className="tag condition-tag">
            {name}
            {detail !== '' && <span className="hint"> ({detail})</span>}
            {canEdit && a && (
              <>
                {a.ointment && !s.suppressed && (
                  <>
                    {' '}
                    <button type="button" className="link" disabled={busy} onClick={() => { send({ kind: 'affliction.care', data: { target, afflictionId: a.id, care: 'ointment' } }); }}>
                      pomada
                    </button>
                  </>
                )}
                {a.recuperation && (
                  <>
                    {' '}
                    <button type="button" className="link" disabled={busy} title="Só o mestre: o Host rola a salvaguarda" onClick={() => { send({ kind: 'affliction.care', data: { target, afflictionId: a.id, care: 'recuperate' } }); }}>
                      {a.recuperation.days} dias de repouso
                    </button>
                  </>
                )}
                {a.endedBy.length > 0 && (
                  <>
                    {' '}
                    <select
                      aria-label={`Acabar com ${name} por magia`}
                      value=""
                      disabled={busy}
                      onChange={(e) => {
                        if (e.target.value !== '') send({ kind: 'affliction.end', data: { target, afflictionId: a.id, spellId: e.target.value } });
                      }}
                    >
                      <option value="">acabar por magia…</option>
                      {a.endedBy.map((id) => (
                        <option key={id} value={id}>
                          {id.split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')}
                        </option>
                      ))}
                    </select>
                  </>
                )}{' '}
                <button type="button" className="link" disabled={busy} title="Só o mestre" onClick={() => { send({ kind: 'affliction.end', data: { target, afflictionId: a.id } }); }}>
                  acabar
                </button>
              </>
            )}
          </span>
        );
      })}
    </>
  );
}

const EVENT_LABEL: Record<Extract<ChatEntry, { kind: 'affliction' }>['event'], string> = {
  infected: 'pegou',
  resisted: 'resistiu',
  symptoms: 'os efeitos começam',
  fight: 'combate o contágio',
  care: 'cuidado',
  seized: 'o demônio assumiu',
  regained: 'retomou o controle',
  laughter_ended: 'parou de rir',
  ended: 'acabou',
};

export function AfflictionBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'affliction' }>; header: ReactNode }) {
  return (
    <li className="entry condition-event">
      {header}
      <p>
        <span className="roll-label">{entry.afflictionName}</span> {entry.characterName}: {EVENT_LABEL[entry.event]}
      </p>
      {entry.notes.map((n, i) => (
        <p key={i} className="hint">
          {n}
        </p>
      ))}
    </li>
  );
}
