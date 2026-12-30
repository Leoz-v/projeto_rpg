import { ChatText } from './ChatText';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { affordableUseCharges } from './activity-resources';
import type { InventoryLine, InventoryActivityLine, ActivityCostStatus } from 'rules-engine';
import type { ChatEntry, SessionCharacter, SessionState } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { useFollowedChoice, useMarkedTargets } from './marked-targets';
import { startAreaPlacement } from '../store/area-placement';

/** Usar um item consumível (nota 0074): quem usa escolhe os alvos; o Host rola e aplica. */

interface Props {
  character: SessionCharacter;
  line: InventoryLine;
  use: NonNullable<InventoryLine['use']>;
  activity?: InventoryActivityLine | undefined;
  state: SessionState;
  onDone: () => void;
}

export function ActivityCostSummary({ costs }: { costs?: readonly ActivityCostStatus[] | undefined }) {
  if (!costs?.length) return null;
  return <ul className="stack" aria-label="Custos da atividade">{costs.map((cost, index) => <li key={index} className={cost.available < cost.amount ? 'error' : 'hint'}>
    {cost.label}: {cost.amount} · Disponíveis: {cost.available}
  </li>)}</ul>;
}

const SELF = 'self';

export function ItemUseForm({ character, line, use, activity, state, onDone }: Props) {
  // Os outros tokens do mapa na tela; o próprio personagem é "Eu".
  const others = Object.values(state.tokens).filter((t) => t.mapId === state.activeMapId && t.characterId !== character.id);
  // Numa área, os alvos marcados no mapa (nota 0310); num alvo só, quem usa: uma poção não vai para o inimigo marcado.
  const marked = useMarkedTargets(others.map((t) => t.id));
  const follows = use.targets !== 'one' ? marked : [];
  const [choice, setTargets] = useFollowedChoice<string[]>(follows);
  const targets = choice ?? (follows.length > 0 ? follows : [SELF]);
  const [option, setOption] = useState(0);
  const potionRule = state.homebrewRules?.healingPotions ?? 'srd';
  const [potionAction, setPotionAction] = useState<'bonus' | 'action'>('bonus');
  // A arma de quem usa que recebe os efeitos: corpo a corpo (Oil of Sharpness; nota 0116) ou qualquer uma (o veneno; nota 0127). O Host confere.
  const weapons = useOwnWeapons(character.id, use.weapon === true, use.weaponRanged === true);
  const [weaponId, setWeaponId] = useState('');
  // As cargas à escolha (Ring of the Ram: 1 a 3; nota 0117).
  const minCharges = use.charges ?? 1;
  const [charges, setCharges] = useState(minCharges);
  const costOptions = affordableUseCharges(use.charges, use.maxCharges, line.charges?.available ?? 0);
  const canPay = !activity?.problem && (use.charges === undefined || costOptions.includes(charges));
  const pending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const available = [{ id: SELF, name: `${character.name} (quem usa)` }, ...others];
  // A área no mapa (nota 0102): o gabarito deste item marca os alvos que estão dentro.
  const template = Object.values(state.templates).find((t) => t.source !== undefined && 'instanceId' in t.source && t.source.characterId === character.id && t.source.instanceId === line.instanceId && t.source.activityId === activity?.id);
  const ownToken = Object.values(state.tokens).find((t) => t.characterId === character.id && t.mapId === state.activeMapId);
  const templateKey = template ? `${template.id}:${template.targets.join(',')}` : undefined;
  const [seenTemplate, setSeenTemplate] = useState(templateKey);
  if (templateKey !== seenTemplate) {
    setSeenTemplate(templateKey);
    if (template) setTargets(template.targets.map((id) => (id === ownToken?.id ? SELF : id)));
  }
  // Um token que saiu do mapa deixa de ser alvo.
  const picked = targets.filter((id) => available.some((t) => t.id === id));

  const send = (): void => {
    if (pending.current || !canPay || picked.length === 0 || (use.weapon === true && weaponId === '')) return;
    pending.current = true; setBusy(true); setError(null);
    void sendIntent({
      kind: 'item.use',
      data: {
        characterId: character.id,
        instanceId: line.instanceId,
        ...(activity ? { activityId: activity.id } : {}),
        self: picked.includes(SELF),
        targetTokenIds: picked.filter((id) => id !== SELF),
        ...(use.options.length > 0 ? { option } : {}),
        ...(template ? { templateId: template.id } : {}),
        ...(use.weapon && weaponId !== '' ? { weaponId } : {}),
        ...(use.maxCharges !== undefined ? { charges } : {}),
        ...(use.healingPotion && potionRule === 'bonus_roll_action_max' ? { potionAction } : {}),
      },
    }).then((refused) => {
      setError(refused);
      if (!refused) onDone();
    }).catch((cause: unknown) => { setError(cause instanceof Error ? cause.message : String(cause)); })
      .finally(() => { pending.current = false; setBusy(false); });
  };

  return (
    <form
      className="item-use stack"
      aria-label={`Usar ${activity?.name ?? line.name}`}
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      {activity?.problem && <p role="alert" className="error">{activity.problem}</p>}
      {activity?.uses && <p className="hint">Usos da atividade: {activity.uses.available}/{activity.uses.max}</p>}
      <ActivityCostSummary costs={activity?.costs}/>
      {activity && activity.quantity > 0 && <p className="hint">Consome {activity.quantity} unidade(s) · Disponíveis: {line.quantity}</p>}
      {use.charges !== undefined && use.maxCharges === undefined && line.charges && <p className="hint">Cargas compartilhadas: {line.charges.available}/{line.charges.max} · Custo: {use.charges}</p>}
      {use.maxCharges !== undefined && (
        <label>
          Cargas
          <select value={canPay ? charges : ''} disabled={busy || costOptions.length === 0} onChange={(e) => { setCharges(Number(e.target.value)); }}>
            {!canPay && <option value="" disabled>Selecione um custo disponível</option>}
            {costOptions.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      )}
      {use.charges !== undefined && <p className="hint">Cargas disponíveis: {line.charges?.available ?? 0}/{line.charges?.max ?? 0}{costOptions.length === 0 ? ' · Cargas insuficientes.' : ''}</p>}
      {use.weapon && (
        <label>
          Arma
          <select value={weaponId} onChange={(e) => { setWeaponId(e.target.value); }}>
            <option value="">escolha…</option>
            {weapons.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {use.targets === 'one' ? (
        <label>
          Alvo
          <select
            value={picked[0] ?? SELF}
            onChange={(e) => {
              setTargets([e.target.value]);
            }}
          >
            {available.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <fieldset className="target-list">
          <legend>Alvos na área</legend>
          {use.area && (
            <p>
              <button
                type="button"
                className="secondary small"
                onClick={() => {
                  if (use.area) startAreaPlacement({ area: use.area, label: activity?.name ?? line.name, source: { characterId: character.id, instanceId: line.instanceId, ...(activity ? { activityId: activity.id } : {}) }, ...(ownToken ? { fromTokenId: ownToken.id } : {}) });
                }}
              >
                {template ? 'Posicionar a área de novo' : 'Área no mapa'}
              </button>
              {template && <span className="hint"> {template.targets.length} na área: marcados abaixo</span>}
            </p>
          )}
          {available.map((t) => (
            <label key={t.id} className="check">
              <input
                type="checkbox"
                checked={picked.includes(t.id)}
                onChange={(e) => {
                  setTargets(e.target.checked ? [...picked, t.id] : picked.filter((id) => id !== t.id));
                }}
              />
              {t.name}
            </label>
          ))}
        </fieldset>
      )}
      {use.healingPotion && potionRule === 'bonus_roll_action_max' && (
        <label>
          Ação da poção
          <select value={potionAction} disabled={busy} onChange={(e) => { setPotionAction(e.target.value === 'action' ? 'action' : 'bonus'); }}>
            <option value="bonus">Ação bônus — rolar ({use.healingPotion.dice})</option>
            <option value="action">
              Ação completa — cura máxima{use.healingPotion.max !== undefined ? ` (${use.healingPotion.max} PV)` : ''}
            </option>
          </select>
        </label>
      )}
      {use.healingPotion && potionRule === 'always_max' && (
        <p className="hint">
          Regra da mesa: poção restaura o máximo{use.healingPotion.max !== undefined ? ` (${use.healingPotion.max} PV)` : ''} sem rolar.
        </p>
      )}
      {use.options.length > 0 && (
        <label>
          Escolha
          <select
            value={option}
            onChange={(e) => {
              setOption(Number(e.target.value));
            }}
          >
            {use.options.map((label, i) => (
              <option key={label} value={i}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="row">
        <button type="submit" className="small" disabled={busy || !canPay || picked.length === 0 || (use.weapon === true && weaponId === '')}>
          Confirmar uso
        </button>
        <button type="button" className="link" onClick={onDone}>
          Cancelar
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/** Item usado, com o texto recolhido. O que ele fez vem nas entradas seguintes. */
export function ItemUsedBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'item_used' }>; header: ReactNode }) {
  return (
    <li className="entry item-used">
      {header}
      <p>
        <span className="roll-label">{entry.characterName}</span> usou {entry.itemName}
        <span className="hint"> (restam {entry.left})</span>
      </p>
      {entry.activityUses && <p className="hint">Usos da atividade: {entry.activityUses.available}/{entry.activityUses.max}</p>}
      {entry.costs?.length ? <ul aria-label="Recursos consumidos">{entry.costs.map((cost, index) => <li className="hint" key={index}>{cost.label}: −{cost.amount} (restam {cost.left})</li>)}</ul> : null}
      {entry.duration !== undefined && <p className="hint">Duração: {entry.duration}</p>}
      {/* A linha rolada na tabela do item (Wand of Wonder; nota 0147): o mestre aplica. */}
      {entry.table && (
        <p>
          <span className="roll-label">Tabela: {entry.table.roll}</span> {entry.table.text}
          {entry.table.sub && (
            <>
              {' '}
              <span className="roll-label">({entry.table.sub.roll})</span> {entry.table.sub.text}
            </>
          )}
        </p>
      )}
      <details>
        <summary>Texto do item</summary>
        <ChatText text={entry.description} rules />
      </details>
    </li>
  );
}

/** As armas da ficha de quem usa: as corpo a corpo (nota 0116) ou, com `ranged`, também as à distância (nota 0127). */
function useOwnWeapons(characterId: string, enabled: boolean, ranged: boolean): { id: string; name: string }[] {
  const [weapons, setWeapons] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    let alive = true;
    if (!enabled) return;
    void window.vtt.characterSheet(characterId).then((result) => {
      if (alive && result.ok) setWeapons((result.value.sheet?.attacks ?? []).filter((a) => (ranged || a.kind === 'melee') && a.instanceId !== 'unarmed').map((a) => ({ id: a.instanceId, name: a.name })));
    });
    return () => {
      alive = false;
    };
  }, [characterId, enabled, ranged]);
  return enabled ? weapons : [];
}
