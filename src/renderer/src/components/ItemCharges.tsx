import { RollOutcome } from './RollOutcome';
import { type ReactNode, useRef, useState } from 'react';
import type { InventoryLine } from 'rules-engine';
import type { ChatEntry, SessionCharacter } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { SidebarSection } from './SidebarSection';
import { ABILITY_LABEL, signed } from './sheet-labels';

/** Cargas e magias de itens (nota 0075): a conta, o gasto à mão, conjurar pelo item e as entradas do chat. */

type Charges = NonNullable<InventoryLine['charges']>;

/** As cargas e as magias do item; sem cargas (nota 0115), só as magias que custam 0. */
export function ItemChargesControl({ character, line, charges, spellId, showChargeAdjustments = true }: { character: SessionCharacter; line: InventoryLine; charges: Charges | undefined; spellId?: string; showChargeAdjustments?: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState('');
  const pending = useRef(false);
  const available = charges?.available ?? 0;
  const spells = (charges?.spells ?? line.spells ?? []).filter(spell => spellId === undefined || spell.spellId === spellId);
  const options = spells.flatMap((s) => s.costs.map((c) => ({ key: `${s.spellId}:${c.charges}`, spellId: s.spellId, charges: c.charges, label: `${s.name}${c.level > s.level ? ` (${c.level}º círculo)` : ''}${charges ? ` · ${c.charges} carga(s)` : ''}${s.note !== undefined ? ` · ${s.note}` : ''}` })));
  const option = options.find((o) => o.key === picked) ?? options.find(o => o.charges <= available) ?? options[0];

  const send = (intent: Parameters<typeof sendIntent>[0]): void => {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError(null);
    void sendIntent(intent).then(setError)
      .catch((cause: unknown) => { setError(cause instanceof Error ? cause.message : String(cause)); })
      .finally(() => { pending.current = false; setBusy(false); });
  };
  const change = (kind: 'spend' | 'restore'): void => {
    send({ kind: 'item.charges', data: { characterId: character.id, instanceId: line.instanceId, change: kind, amount: 1 } });
  };

  return (
    <div className="item-charges">
      {charges && (
        <>
          <span className="hint" title={charges.regain !== undefined ? `Recupera ${charges.regain} ao amanhecer` : 'Não recupera cargas'}>
            Cargas {charges.available}/{charges.max}
          </span>
          {showChargeAdjustments && <>
          <button type="button" className="small secondary" aria-label={`Gastar uma carga de ${line.name}`} disabled={busy || charges.available === 0} onClick={() => { change('spend'); }}>
            −1
          </button>
          <button type="button" className="small secondary" aria-label={`Devolver uma carga de ${line.name}`} disabled={busy || charges.available === charges.max} onClick={() => { change('restore'); }}>
            +1
          </button>
          </>}
        </>
      )}
      {option && (
        <>
          <select
            aria-label={`Magia de ${line.name}`}
            value={option.key}
            disabled={busy}
            onChange={(e) => {
              setPicked(e.target.value);
            }}
          >
            {options.map((o) => (
              <option key={o.key} value={o.key} disabled={o.charges > available}>
                {o.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="small"
            disabled={busy || option.charges > available}
            onClick={() => {
              send({ kind: 'item.cast', data: { characterId: character.id, instanceId: line.instanceId, spellId: option.spellId, charges: option.charges } });
            }}
          >
            Conjurar
          </button>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Botão do mestre: os itens de todos recuperam cargas. */
export function DawnPanel() {
  const [error, setError] = useState<string | null>(null);
  return (
    <SidebarSection id="dawn" title="Recarga de itens" ariaLabel="Amanhecer" className="panel" defaultOpen>
      <div className="row">
        <span className="hint">Os itens de todos recuperam cargas, os contágios correm um dia e a viagem começa outro dia.</span>
        <button type="button" className="secondary" onClick={() => void sendIntent({ kind: 'items.dawn', data: {} }).then(setError)}>
          Amanhecer
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </SidebarSection>
  );
}

export function ItemChargesBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'item_charges' }>; header: ReactNode }) {
  const { event } = entry;
  const d20 = entry.d20 !== undefined ? ` (1d20: ${entry.d20})` : '';
  return (
    <li className="entry slot-event">
      {header}
      <p>
        {event === 'destroyed' && `Última carga${d20}: ${entry.itemName}, de ${entry.characterName}, foi destruído`}
        {event === 'last' && `Última carga de ${entry.itemName}, de ${entry.characterName}${d20}`}
        {event === 'spent' && `${entry.characterName} gastou ${entry.amount} carga(s) de ${entry.itemName} (${entry.available}/${entry.max})`}
        {event === 'restored' && `${entry.itemName}, de ${entry.characterName}: ${entry.amount} carga(s) de volta (${entry.available}/${entry.max})`}
      </p>
      {entry.notes.map((n) => (
        <p key={n} className="hint">
          {n}
        </p>
      ))}
    </li>
  );
}

export function DawnBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'dawn' }>; header: ReactNode }) {
  return (
    <li className="entry slot-event">
      {header}
      <p>Amanheceu.</p>
      {entry.items.length === 0 && !entry.activityRecovery?.length && <p className="hint">Nenhum item tinha cargas a recuperar.</p>}
      {entry.activityRecovery?.map((note, i) => <p key={i} className="hint">{note}</p>)}
      {entry.items.map((r, i) => (
        <p key={i} className="hint">
          {r.itemName}, de {r.characterName}: {r.dice} = {r.rolled} ({r.available}/{r.max})
        </p>
      ))}
    </li>
  );
}

export function ScrollCheckBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'scroll_check' }>; header: ReactNode }) {
  return (
    <li className="entry roll">
      {header}
      <p>
        <span className="roll-label">{entry.characterName}</span> · pergaminho de {entry.spellName}: teste de {ABILITY_LABEL[entry.ability].long}, CD {entry.dc}
      </p>
      <p className="roll-result">
        {entry.dice.map((d, i) => (
          <span key={i} className="die">
            {d}
          </span>
        ))}
        <span className="modifier">{signed(entry.modifier)}</span>
        <span className="roll-score">
          <span className="total">= {entry.total}</span>
          <RollOutcome success={entry.success}>{entry.success ? 'sucesso' : 'falha: o pergaminho se perdeu'}</RollOutcome>
        </span>
      </p>
      {[...entry.advantage.map((a) => `Vantagem: ${a}`), ...entry.disadvantage.map((d) => `Desvantagem: ${d}`), ...entry.notes].map((n, i) => (
        <p key={i} className="hint">
          {n}
        </p>
      ))}
    </li>
  );
}
