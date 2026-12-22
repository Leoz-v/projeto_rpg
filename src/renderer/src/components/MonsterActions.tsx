import { useEffect, useRef, useState } from 'react';
import { shiftedVariant } from 'rules-engine/forms';
import { availableMonsterUses } from 'rules-engine/monster-uses';
import type { MonsterAction, MonsterBlockView } from '../../../shared/ipc';
import type { Token } from '../../../shared/protocol';
import { sendIntent, useTable } from '../store/table';
import { startAreaPlacement } from '../store/area-placement';
import { useTargetChoice, useTargetSelection } from './marked-targets';
import { usesLabel } from './MonsterBlock';
import { forceSave, TargetChecklist, type TargetOption } from './SaveEffect';
import { SummonForm } from './Summons';
import { ABILITY_LABEL, CONDITION_LABEL, DAMAGE_LABEL, signed } from './sheet-labels';

/** Ações do monstro do token selecionado: ataques contra um alvo e salvaguardas contra vários (o dano vira proposta no chat). */
type LoadedActions = { key: string; actions: MonsterAction[]; block: MonsterBlockView | null; error: string | null };

export function useMonsterActionList(monsterId: string | null, shiftId: string | undefined, enabled = true) {
  const key = JSON.stringify([monsterId, shiftId, enabled]);
  const [loaded, setLoaded] = useState<LoadedActions | null>(null);
  useEffect(() => {
    if (!enabled || monsterId === null) return;
    let current = true;
    void Promise.all([window.vtt.monsterActions(monsterId), window.vtt.monsterBlock(monsterId)]).then(([actions, block]) => {
      if (!current) return;
      if (!actions.ok || !block.ok || !block.value) {
        setLoaded({ key, actions: [], block: null, error: !actions.ok ? actions.error.message : !block.ok ? block.error.message : 'Bloco indisponível.' });
        return;
      }
      const allowed = new Set(shiftedVariant(block.value.creature, shiftId).actions.map(action => action.id));
      setLoaded({ key, actions: actions.value.filter(action => allowed.has(action.id)), block: block.value, error: null });
    }, (error: unknown) => {
      if (current) setLoaded({ key, actions: [], block: null, error: error instanceof Error ? error.message : String(error) });
    });
    return () => { current = false; };
  }, [monsterId, shiftId, enabled, key]);
  return { actions: loaded?.key === key ? loaded.actions : [], block: loaded?.key === key ? loaded.block : null, loading: enabled && monsterId !== null && loaded?.key !== key,
    error: loaded?.key === key ? loaded.error : null };
}

type ExecuteAction = (action: () => Promise<string | null>) => void;
interface MonsterActionsProps {
  tokenId: string;
  uses: Token['uses'];
  targets: readonly TargetOption[];
  onError: (message: string | null) => void;
}

export function MonsterActions({ monsterId, shiftId, ...props }: MonsterActionsProps & { monsterId: string; shiftId: string | undefined }) {
  const { actions, loading, error } = useMonsterActionList(monsterId, shiftId);
  if (loading) return <p className="hint">Carregando ações…</p>;
  if (error) return <p className="error" role="alert">{error}</p>;
  return <MonsterActionControls {...props} actions={actions} />;
}

/** Shared targeting and execution UI for the GM panel and a single Tidy row.
 * Existing host intents still resolve effects, rolls and use expenditure. */
export function MonsterActionControls({ tokenId, uses, targets, onError, actions, pending = false, execute, legendaryExhausted = false, requireExplicitTarget = false }: MonsterActionsProps & {
  actions: readonly MonsterAction[];
  pending?: boolean;
  execute?: ExecuteAction;
  legendaryExhausted?: boolean;
  requireExplicitTarget?: boolean;
}) {
  const targetIds = targets.map((t) => t.id);
  const [targetId, setTargetId] = useTargetChoice(targetIds);
  const [saveTargets, setSaveTargets] = useTargetSelection(targetIds);
  const [declared, setDeclared] = useState<'normal' | 'advantage' | 'disadvantage'>('normal');
  const [summoning, setSummoning] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const table = useTable();
  const blocked = pending || busy;
  const run = (action: () => Promise<string | null>) => {
    if (blocked || inFlight.current) return;
    if (execute) { execute(action); return; }
    inFlight.current = true;
    setBusy(true);
    void Promise.resolve().then(action).then(onError, (error: unknown) => {
      onError(error instanceof Error ? error.message : String(error));
    }).finally(() => {
      inFlight.current = false;
      setBusy(false);
    });
  };
  if (actions.length === 0) return null;
  const attacks = actions.filter((a) => a.kind === 'attack');
  const saves = actions.filter((a) => a.kind === 'save');
  const acts = actions.filter((a) => a.kind === 'act');
  const summons = actions.filter((a) => a.kind === 'summon');
  // Os gabaritos das ações deste monstro (nota 0099): a salvaguarda vai em quem está dentro.
  const templateOf = (actionId: string) =>
    table.status === 'table' ? Object.values(table.view.state.templates).find((t) => t.source !== undefined && 'tokenId' in t.source && t.source.tokenId === tokenId && t.source.actionId === actionId) : undefined;
  const target = targets.find((t) => t.id === targetId) ?? (requireExplicitTarget ? undefined : targets[0]);
  const act = (actionId: string, onTarget: boolean): void => {
    if (onTarget && !target) return;
    run(() => sendIntent({ kind: 'monster.act', data: { tokenId, actionId, ...(onTarget && target ? { targetTokenId: target.id } : {}) } }));
  };
  const damageText = (damage: Extract<MonsterAction, { kind: 'attack' }>['damage']): string => damage.map((d) => `${d.dice} ${DAMAGE_LABEL[d.type].toLowerCase()}`).join(' + ');

  // O gasto da ação lendária por rodada é conferido pelo Host.
  const spent = (a: MonsterAction): boolean => legendaryExhausted || (a.limit !== undefined && availableMonsterUses({ id: a.id, limit: a.limit }, uses) === 0);
  const limitText = (a: MonsterAction): string => (a.limit !== undefined ? ` · ${usesLabel({ id: a.id, limit: a.limit }, uses)}` : '');

  const attack = (actionId: string): void => {
    if (!target) return;
    run(() => sendIntent({
      kind: 'attack.make',
      data: {
        attacker: { tokenId, actionId },
        targetTokenId: target.id,
        ...(declared === 'advantage' ? { advantage: true } : {}),
        ...(declared === 'disadvantage' ? { disadvantage: true } : {}),
        visibility: 'public',
      },
    }));
  };

  return (
    <div className="monster-attacks stack">
      {attacks.length > 0 && (
        <>
          <h3>Ataques</h3>
          <label>
            Alvo
            <select
              value={target?.id ?? ''}
              onChange={(e) => {
                setTargetId(e.target.value);
              }}
            >
              {targets.length === 0 ? <option value="">Sem outros alvos no mapa</option> : requireExplicitTarget && <option value="">Escolha um alvo</option>}
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <select
            aria-label="Vantagem ou Desvantagem"
            value={declared}
            onChange={(e) => {
              setDeclared(e.target.value === 'advantage' ? 'advantage' : e.target.value === 'disadvantage' ? 'disadvantage' : 'normal');
            }}
          >
            <option value="normal">Rolagem normal</option>
            <option value="advantage">Com Vantagem</option>
            <option value="disadvantage">Com Desvantagem</option>
          </select>
          <ul>
            {attacks.map((a) => (
              <li key={a.id}>
                <button type="button" className="secondary small" disabled={blocked || !target || spent(a)} onClick={() => { attack(a.id); }}>
                  {a.name}
                </button>
                <span className="hint">
                  {signed(a.toHit)} · {damageText(a.damage)}{limitText(a)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {acts.length > 0 && (
        <>
          <h3>Efeitos</h3>
          {attacks.length === 0 && (
            <label>
              Alvo
              <select
                value={target?.id ?? ''}
                onChange={(e) => {
                  setTargetId(e.target.value);
                }}
              >
                {targets.length === 0 ? <option value="">Sem outros alvos no mapa</option> : requireExplicitTarget && <option value="">Escolha um alvo</option>}
              {targets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <ul>
            {acts.map((a) => (
              <li key={a.id}>
                {a.target !== 'self' && (
                  <button type="button" className="secondary small" disabled={blocked || !target || spent(a)} onClick={() => { act(a.id, true); }}>
                    {a.name}
                    {target ? ` em ${target.name}` : ''}
                  </button>
                )}
                {a.target !== 'other' && (
                  <button type="button" className="secondary small" disabled={blocked || spent(a)} onClick={() => { act(a.id, false); }}>
                    {a.name} (em si)
                  </button>
                )}
                <span className="hint">
                  {a.summary}
                  {limitText(a)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {summons.length > 0 && (
        <>
          <h3>Criaturas</h3>
          <ul>
            {summons.map((a) => (
              <li key={a.id}>
                {summoning === a.id && !blocked && !spent(a) ? (
                  <SummonForm offer={a.offer} label={a.name} from={{ tokenId, actionId: a.id }} mapId={table.status === 'table' ? table.view.state.activeMapId : null} onDone={() => { setSummoning(null); }} />
                ) : (
                  <button type="button" className="secondary small" disabled={blocked || spent(a)} onClick={() => { setSummoning(a.id); }}>
                    {a.name}
                  </button>
                )}
                <span className="hint">
                  {a.offer.options.map((o) => `${o.name} (até ${o.count})`).join(', ')}
                  {a.offer.note !== undefined ? ` · ${a.offer.note}` : ''}
                  {limitText(a)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {saves.length > 0 && (
        <>
          <h3>Salvaguardas</h3>
          <TargetChecklist targets={targets} selected={saveTargets} onChange={setSaveTargets} />
          <ul>
            {saves.map((a) => {
              const template = templateOf(a.id);
              const area = a.area;
              return (
                <li key={a.id}>
                  <button
                    type="button"
                    className="secondary small"
                    disabled={blocked || saveTargets.length === 0 || spent(a)}
                    onClick={() => {
                      run(() => forceSave({ tokenId, actionId: a.id }, saveTargets, false));
                    }}
                  >
                    {a.name}
                  </button>
                  {area && (
                    <button
                      type="button"
                      className="secondary small"
                      disabled={blocked || spent(a)}
                      onClick={() => {
                        startAreaPlacement({ area, label: a.name, source: { tokenId, actionId: a.id }, fromTokenId: tokenId });
                      }}
                    >
                      {template ? 'Área de novo' : 'Área no mapa'}
                    </button>
                  )}
                  {template && (
                    <button
                      type="button"
                      className="secondary small"
                      disabled={blocked || template.targets.length === 0 || spent(a)}
                      onClick={() => {
                        run(() => forceSave({ tokenId, actionId: a.id }, template.targets, false, template.id));
                      }}
                    >
                      Nos {template.targets.length} da área
                    </button>
                  )}
                  <span className="hint">
                    {ABILITY_LABEL[a.ability].short} CD {a.dc}
                    {a.damage.length > 0 && ` · ${damageText(a.damage)}${a.onSuccess === 'half' ? ' (metade no sucesso)' : ''}`}
                    {a.conditions.length > 0 && ` · ${a.conditions.map((c) => CONDITION_LABEL[c]).join(', ')}`}
                    {limitText(a)}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
