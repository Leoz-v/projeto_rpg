import { useEffect, useRef, useState } from 'react';
import type { Creature, Multiattack as MultiattackData } from 'rules-engine/schemas';
import { availableMonsterUses, LEGENDARY_ACTIONS_ID, monsterSpellUseId } from 'rules-engine/monster-uses';
import { multiattackFits, multiattackSlots } from 'rules-engine/multiattack';
import type { MonsterBlockView } from '../../../shared/ipc';
import type { Token } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { useFollowedChoice, useMarkedTargets } from './marked-targets';
import { usesLabel } from './MonsterBlock';
import { type TargetOption, TargetChecklist } from './SaveEffect';
import { shiftedVariant } from 'rules-engine/forms';

/** Multiattack de um monstro (nota 0066): um alvo por ataque, e o Host rola tudo de uma vez. */

type Mode = 'normal' | 'advantage' | 'disadvantage';
interface Row {
  actionId: string;
  /** `null` segue os alvos marcados no mapa (nota 0310). */
  target: string | null;
  saveTargets: string[] | null;
  mode: Mode;
}

type CompoundAction = Extract<Creature['actions'][number], { kind: 'text' }> & { multiattack: MultiattackData };

/** The protocol selects the first non-legendary multiattack when actionId is
 * absent. Never advertise a second ordinary row as a different executable action. */
export function multiattackRows(actions: readonly Creature['actions'][number][]): CompoundAction[] {
  const compound = actions.filter((action): action is CompoundAction => action.kind === 'text' && action.multiattack !== undefined);
  const normal = compound.find(action => action.activation !== 'legendary');
  return compound.filter(action => action === normal || action.activation === 'legendary');
}

export function MultiattackForm({ token, block, action, data, description, targets, onError, pending = false, execute, requireExplicitTarget = false }: {
  token: Token; block: MonsterBlockView; action: Creature['actions'][number]; data: MultiattackData;
  description: string; targets: readonly TargetOption[]; onError: (m: string | null) => void;
  pending?: boolean; execute?: (action: () => Promise<string | null>) => void; requireExplicitTarget?: boolean;
}) {
  const [option, setOption] = useState(0);
  const { creature } = block;
  const legendary = action.activation === 'legendary';
  const legendaryLimit = creature.legendaryActionUses ? { id: LEGENDARY_ACTIONS_ID, limit: { per: 'round', ...creature.legendaryActionUses } } : undefined;
  // Uma ação lendária precisa de um uso por rodada e, às vezes, só vale uma vez por turno do monstro.
  const blocked =
    (legendary && legendaryLimit !== undefined && availableMonsterUses(legendaryLimit, token.uses) === 0) ||
    (action.limit !== undefined && availableMonsterUses({ id: action.id, limit: action.limit }, token.uses) === 0);
  const actionOf = (id: string) => creature.actions.find((a) => a.id === id);
  const spellOf = (id: string) => block.spells.find((s) => monsterSpellUseId(s.spellId) === id);
  const nameOf = (id: string): string => {
    const spell = spellOf(id);
    return actionOf(id)?.name ?? (spell ? `${spell.name} (magia)` : id);
  };
  const spent = (id: string): boolean => {
    const use = spellOf(id)?.use;
    const limit = use ? { per: 'day', count: use.perDay } : actionOf(id)?.limit;
    return limit !== undefined && availableMonsterUses({ id, limit }, token.uses) === 0;
  };
  const isSave = (row: Row): boolean => actionOf(row.actionId)?.kind === 'save';
  // Uma ação sem usos ("if available") começa fora.
  const initial = (o: number): Row[] => multiattackSlots(data, o).map((s) => ({ actionId: s.actions.find((id) => !spent(id)) ?? '', target: null, saveTargets: null, mode: 'normal' }));
  const [rows, setRows] = useState<Row[]>(() => initial(0));
  const marked = useMarkedTargets(targets.map((t) => t.id));
  // Marcar outro alvo troca os escolhidos à mão, sem mexer nas ações e nas Vantagens.
  const [picked, setPicked] = useFollowedChoice<true>(marked);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const slots = multiattackSlots(data, option);
  // The GM panel retains its default target; inline sheet rows require a deliberate choice.
  // Com vários marcados, um por ataque; os que sobram vão no primeiro.
  const targetOf = (row: Row): string => {
    const choice = picked ? row.target : null;
    if (choice !== null && (choice === '' || targets.some((t) => t.id === choice))) return choice;
    const attackIndex = rows.filter((r) => r.actionId !== '' && !isSave(r) && !spellOf(r.actionId)).indexOf(row);
    return marked[attackIndex] ?? marked[0] ?? (requireExplicitTarget ? '' : (targets[0]?.id ?? ''));
  };
  const saveTargetsOf = (row: Row): string[] => (picked ? row.saveTargets : null)?.filter((id) => targets.some((t) => t.id === id)) ?? marked;
  const used = rows.filter((r) => r.actionId !== '');
  const ready =
    used.length > 0 &&
    multiattackFits(data, option, used.map((r) => r.actionId)) &&
    used.every((r) => !spent(r.actionId) && (spellOf(r.actionId) ? true : isSave(r) ? saveTargetsOf(r).length > 0 : targetOf(r) !== ''));
  const change = (index: number, patch: Partial<Row>): void => {
    setRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };
  const pick = (index: number, patch: Pick<Partial<Row>, 'target' | 'saveTargets'>): void => {
    // A primeira escolha depois de marcar descarta as antigas das outras linhas.
    setRows(rows.map((r, i) => ({ ...r, ...(picked ? {} : { target: null, saveTargets: null }), ...(i === index ? patch : {}) })));
    setPicked(true);
  };
  const send = (): void => {
    if (pending || busy || inFlight.current || !ready || blocked) return;
    const request = () => sendIntent({
      kind: 'attack.multi',
      data: {
        tokenId: token.id,
        ...(legendary ? { actionId: action.id } : {}),
        option,
        steps: used.map((r) => ({
          actionId: r.actionId,
          targetTokenIds: spellOf(r.actionId) ? [] : isSave(r) ? saveTargetsOf(r) : [targetOf(r)],
          ...(!isSave(r) && !spellOf(r.actionId) && r.mode !== 'normal' ? { [r.mode]: true } : {}),
        })),
        visibility: 'public',
      },
    });
    if (execute) { execute(request); return; }
    inFlight.current = true;
    setBusy(true);
    void Promise.resolve().then(request).then(onError, (error: unknown) => {
      onError(error instanceof Error ? error.message : String(error));
    }).finally(() => { inFlight.current = false; setBusy(false); });
  };
  const label = (o: number): string => multiattackSlots(data, o).map((s) => s.actions.map(nameOf).join(' ou ')).join(', ');
  return (
    <div className="multiattack stack">
      <h3>{action.name}</h3>
      {legendary && legendaryLimit && <p className="hint">{usesLabel(legendaryLimit, token.uses)}</p>}
      <p className="hint">{description}</p>
      {data.options.length > 1 && (
        <select
          aria-label="Opção do Multiattack"
          value={option}
          onChange={(e) => {
            const next = Number(e.target.value);
            setOption(next);
            setRows(initial(next));
          }}
        >
          {data.options.map((_, i) => (
            <option key={i} value={i}>
              {label(i)}
            </option>
          ))}
        </select>
      )}
      {slots.map((slot, i) => {
        const row = rows[i];
        if (!row) return null;
        return (
          <div key={`${option}:${i}`} className="multiattack-row">
            <select aria-label={`Ação ${i + 1}`} value={row.actionId} onChange={(e) => { change(i, { actionId: e.target.value }); }}>
              {[...slot.actions, ...slot.replacements].map((id) => (
                <option key={id} value={id} disabled={spent(id)}>
                  {nameOf(id)}
                  {slot.replacements.includes(id) ? ' (troca)' : ''}
                  {spent(id) ? ' (sem usos)' : ''}
                </option>
              ))}
              <option value="">não usar</option>
            </select>
            {row.actionId !== '' && isSave(row) && <TargetChecklist targets={targets} selected={saveTargetsOf(row)} onChange={(ids) => { pick(i, { saveTargets: ids }); }} />}
            {spellOf(row.actionId) && <span className="hint">alvos no chat</span>}
            {row.actionId !== '' && !isSave(row) && !spellOf(row.actionId) && (
              <>
                <select aria-label={`Alvo ${i + 1}`} value={targetOf(row)} onChange={(e) => { pick(i, { target: e.target.value }); }}>
                  {requireExplicitTarget && <option value="">Escolha um alvo</option>}
                  {targets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={`Vantagem ou Desvantagem ${i + 1}`}
                  value={row.mode}
                  onChange={(e) => { change(i, { mode: e.target.value === 'advantage' ? 'advantage' : e.target.value === 'disadvantage' ? 'disadvantage' : 'normal' }); }}
                >
                  <option value="normal">normal</option>
                  <option value="advantage">Vantagem</option>
                  <option value="disadvantage">Desvantagem</option>
                </select>
              </>
            )}
          </div>
        );
      })}
      {data.replace && (
        <p className="hint">
          Até {data.replace.max} troca(s){data.replace.cost > 1 ? `, cada uma no lugar de ${data.replace.cost} ataques: marque "não usar" nos outros` : ''}.
        </p>
      )}
      <button type="button" className="secondary" disabled={pending || busy || !ready || blocked} onClick={send}>
        {blocked ? 'Sem usos' : legendary ? 'Usar ação lendária' : 'Rolar Multiattack'}
      </button>
    </div>
  );
}

export function Multiattack({ token, targets, onError }: { token: Token; targets: readonly TargetOption[]; onError: (m: string | null) => void }) {
  // Numa forma (nota 0124), o Multiattack da forma.
  const monsterId = token.form?.monsterId ?? token.monsterId;
  const [loaded, setLoaded] = useState<{ monsterId: string; block: MonsterBlockView | null } | null>(null);
  const block = loaded?.monsterId === monsterId ? loaded.block : null;
  useEffect(() => {
    let alive = true;
    if (monsterId !== null) {
      void window.vtt.monsterBlock(monsterId).then((r) => {
        if (alive && r.ok) setLoaded({ monsterId, block: r.value });
      });
    }
    return () => {
      alive = false;
    };
  }, [monsterId]);
  if (!block) return null;
  return (
    <>
      {multiattackRows(shiftedVariant(block.creature, token.shift?.formId).actions).map((a) =>
          a.activation === 'legendary' ? (
            <details key={a.id}>
              <summary>Ação lendária: {a.name}</summary>
              <MultiattackForm token={token} block={block} action={a} data={a.multiattack} description={a.description} targets={targets} onError={onError} />
            </details>
          ) : (
            <MultiattackForm key={a.id} token={token} block={block} action={a} data={a.multiattack} description={a.description} targets={targets} onError={onError} />
          ),
      )}
    </>
  );
}
