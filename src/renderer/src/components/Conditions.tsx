import { useState } from 'react';
import { type ConditionState, type CreatureTarget, type Intent, MAX_EXHAUSTION_LEVEL, type RepeatSave, type TableCondition, TableConditionSchema, type TurnExpiryValue } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { AfflictionTags } from './Afflictions';
import { ABILITY_LABEL, CONDITION_LABEL } from './sheet-labels';

/**
 * Condições de um personagem ou token: as ativas, com a Exaustão e o nível.
 * Quem pode mudar (mestre, dono) põe e tira condições e ajusta a Exaustão; o
 * Host confere permissão e imunidades.
 */

const ALL: readonly TableCondition[] = TableConditionSchema.options;

/** Combatente para escolher a duração ("até o fim do próximo turno de…"). */
export interface DurationOption {
  tokenId: string;
  name: string;
}

/** "até o fim do turno de Thorin (rodada 2)". */
export function untilLabel(until: TurnExpiryValue, names: ReadonlyMap<string, string>): string {
  const who = names.get(until.tokenId) ?? 'combatente';
  return `até o ${until.at === 'turn_start' ? 'início' : 'fim'} do turno de ${who} (rodada ${until.round})`;
}

/** Quando a salvaguarda se repete (nota 0144): "fim do turno, ao sofrer dano (com Vantagem)". */
function repeatWhen(r: RepeatSave): string {
  const at = r.at === 'turn_end' ? 'fim do turno' : r.at === 'turn_start' ? 'início do turno' : r.at === 'action' ? 'com uma ação' : undefined;
  const damage = r.onDamage === 'advantage' ? 'ao sofrer dano (com Vantagem)' : r.onDamage === 'normal' ? 'ao sofrer dano' : undefined;
  return [at, damage].filter((t) => t !== undefined).join(', ');
}

/** As etapas (nota 0145): "2ª falha: Petrificado" ou "1 sucesso, 2 falhas de 3 → Petrificado". */
function stageLabel(stage: NonNullable<RepeatSave['stage']>): string {
  const final = stage.becomes ? stage.becomes.map((c) => CONDITION_LABEL[c]).join(', ') : undefined;
  if (stage.need === 1) return final ? `na falha: ${final}` : 'na falha, fica';
  const count = `${stage.successes}/${stage.need} sucessos, ${stage.failures}/${stage.need} falhas`;
  return final ? `${count} → ${final}` : count;
}

export function ConditionsControl({
  target,
  state,
  canEdit,
  combatants = [],
}: {
  target: CreatureTarget;
  state: ConditionState;
  canEdit: boolean;
  /** Combatentes do combate em andamento (vazio sem combate: sem duração por turno). */
  combatants?: readonly DurationOption[];
}) {
  const [error, setError] = useState<string | null>(null);
  const [duration, setDuration] = useState('');
  const names = new Map(combatants.map((c) => [c.tokenId, c.name]));
  const [busy, setBusy] = useState(false);
  const send = (intent: Intent): void => {
    setBusy(true);
    void sendIntent(intent).then((refused) => {
      setBusy(false);
      setError(refused);
    });
  };
  const missing = ALL.filter((c) => !state.active.some((a) => a.condition === c));
  if (!canEdit && state.active.length === 0 && state.exhaustion === 0 && (state.ongoing ?? []).length === 0 && (state.afflictions ?? []).length === 0 && (state.repeats ?? []).length === 0) return null;
  return (
    <div className="conditions" aria-label="Condições">
      <div className="condition-tags">
        {state.active.length === 0 && state.exhaustion === 0 && <span className="hint">Sem condições</span>}
        {state.active.map(({ condition, until }) => (
          <span key={condition} className="tag condition-tag" title={until ? untilLabel(until, names) : undefined}>
            {CONDITION_LABEL[condition]}
            {until && <span className="hint"> ⏱</span>}
            {canEdit && (
              <button
                type="button"
                className="link"
                disabled={busy}
                aria-label={`Tirar ${CONDITION_LABEL[condition]}`}
                onClick={() => {
                  send({ kind: 'condition.remove', data: { target, condition } });
                }}
              >
                ×
              </button>
            )}
          </span>
        ))}
        {state.exhaustion > 0 && (
          <span className="tag condition-tag">
            {CONDITION_LABEL.exhaustion} {state.exhaustion}
          </span>
        )}
        {/* Os perigos que duram turnos e a Exaustão presa a uma causa (nota 0132). */}
        {(state.ongoing ?? []).map((hazard) => (
          <span key={hazard} className="tag condition-tag">
            {hazard === 'burning' ? 'Em chamas' : 'Sufocando'}
            {canEdit && (
              <>
                {' '}
                <button type="button" className="link" disabled={busy} onClick={() => { send({ kind: 'hazard.end', data: { target, cause: hazard } }); }}>
                  {hazard === 'burning' ? 'apagar' : 'respirou'}
                </button>
                {hazard === 'burning' && (
                  <button type="button" className="link" disabled={busy} title="Uma ação: fica Caído e apaga o fogo" onClick={() => { send({ kind: 'hazard.end', data: { target, cause: 'burning', roll: true } }); }}>
                    rolar no chão
                  </button>
                )}
              </>
            )}
          </span>
        ))}
        {(['dehydration', 'malnutrition'] as const).map((cause) =>
          state.exhaustionFrom?.[cause] ? (
            <span key={cause} className="tag condition-tag" title="O descanso longo não tira estes níveis até a causa acabar">
              Exaustão presa ({cause === 'dehydration' ? 'sede' : 'fome'}): {state.exhaustionFrom[cause]}
              {canEdit && (
                <>
                  {' '}
                  <button type="button" className="link" disabled={busy} onClick={() => { send({ kind: 'hazard.end', data: { target, cause } }); }}>
                    {cause === 'dehydration' ? 'bebeu' : 'comeu'}
                  </button>
                </>
              )}
            </span>
          ) : null,
        )}
        {/* Maldições e contágios (nota 0133). */}
        <AfflictionTags target={target} list={state.afflictions ?? []} canEdit={canEdit} busy={busy} send={send} />
        {/* As salvaguardas repetidas (nota 0144): o Host rola no combate; o botão rola agora. */}
        {(state.repeats ?? []).map((r) => (
          <span key={r.id} className="tag condition-tag">
            {r.name}
            <span className="hint">
              {' '}
              ({ABILITY_LABEL[r.ability].short} CD {r.dc}, {repeatWhen(r)}
              {r.stage ? `; ${stageLabel(r.stage)}` : ''})
            </span>
            {canEdit && (
              <>
                {' '}
                <button type="button" className="link" disabled={busy} onClick={() => { send({ kind: 'save.repeat', data: { target, repeatId: r.id } }); }}>
                  repetir salvaguarda
                </button>
              </>
            )}
          </span>
        ))}
      </div>
      {canEdit && (
        <div className="row condition-edit">
          <select
            aria-label="Pôr condição"
            value=""
            disabled={busy}
            onChange={(e) => {
              const condition = TableConditionSchema.safeParse(e.target.value);
              if (!condition.success) return;
              const [edge, tokenId] = duration.split(':');
              const at = edge === 'turn_start' ? 'turn_start' : edge === 'turn_end' ? 'turn_end' : undefined;
              const until: { at: TurnExpiryValue['at']; tokenId: string } | undefined = at && tokenId ? { at, tokenId } : undefined;
              send({ kind: 'condition.add', data: { target, condition: condition.data, ...(until ? { until } : {}) } });
            }}
          >
            <option value="">Pôr condição…</option>
            {missing.map((c) => (
              <option key={c} value={c}>
                {CONDITION_LABEL[c]}
              </option>
            ))}
          </select>
          {combatants.length > 0 && (
            <select
              aria-label="Duração da condição"
              value={duration}
              onChange={(e) => {
                setDuration(e.target.value);
              }}
            >
              <option value="">sem duração</option>
              {combatants.flatMap((c) => [
                <option key={`s:${c.tokenId}`} value={`turn_start:${c.tokenId}`}>
                  até o início do próximo turno de {c.name}
                </option>,
                <option key={`e:${c.tokenId}`} value={`turn_end:${c.tokenId}`}>
                  até o fim do próximo turno de {c.name}
                </option>,
              ])}
            </select>
          )}
          <span className="exhaustion-edit">
            Exaustão
            <button
              type="button"
              className="secondary small"
              disabled={busy || state.exhaustion === 0}
              aria-label="Diminuir Exaustão"
              onClick={() => {
                send({ kind: 'exhaustion.set', data: { target, level: state.exhaustion - 1 } });
              }}
            >
              −
            </button>
            <strong>{state.exhaustion}</strong>
            <button
              type="button"
              className="secondary small"
              disabled={busy || state.exhaustion >= MAX_EXHAUSTION_LEVEL}
              aria-label="Aumentar Exaustão"
              onClick={() => {
                send({ kind: 'exhaustion.set', data: { target, level: state.exhaustion + 1 } });
              }}
            >
              +
            </button>
          </span>
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
