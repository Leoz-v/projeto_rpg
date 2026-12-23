import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { TableView } from '../../../../shared/ipc';
import { type ChatEntry, type Intent, MAX_COINS, MAX_ITEM_QUANTITY, MAX_TREASURE_ITEMS, type TreasureCoins, type TreasureItem } from '../../../../shared/protocol';
import { COINS } from '../../../../shared/encounter-coins';
import { openDraft, useDraft } from '../../store/encounter-draft';
import { sendIntent } from '../../store/table';
import { Icon } from '../Icon';
import { useInventoryLabels } from '../inventory-labels';
import { ItemPicker } from '../ItemPicker';
import { COIN_LABEL, treasureLabel, treasureText } from './generated';

interface Source { id: string; title: string; text: string; coins: TreasureCoins; items: TreasureItem[]; again: Intent }
const NO_COINS: TreasureCoins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };

function sourceOf(entry: ChatEntry): Source | undefined {
  if (entry.kind === 'roll' && entry.tableOutcome) {
    const { tableId, items = [], coins = NO_COINS } = entry.tableOutcome;
    return { id: entry.id, title: `${entry.label ?? 'Tabela'} (${entry.total})`, text: entry.tableResult ?? '', coins, items, again: { kind: 'roll_table.roll', data: { id: tableId, visibility: 'gm' } } };
  }
  if (entry.kind !== 'treasure_generated') return undefined;
  return { id: entry.id, title: treasureLabel(entry.request), text: treasureText(entry), coins: entry.coins,
    items: entry.items.map(({ itemId, variantId, baseItemId, spellId, quantity }) => ({ itemId, quantity, ...(variantId ? { variantId } : {}), ...(baseItemId ? { baseItemId } : {}), ...(spellId ? { spellId } : {}) })),
    again: { kind: 'treasure.generate', data: entry.request } };
}

const latestLike = (chat: readonly ChatEntry[], first: Source): Source | undefined => chat.map(sourceOf).findLast((each) => each !== undefined
  && (first.again.kind === 'roll_table.roll' ? each.again.kind === 'roll_table.roll' && each.again.data.id === first.again.data.id : each.again.kind === first.again.kind));

/** Do sorteio ao saque (nota 0328): a janela existe enquanto há um tesouro escolhido no chat. */
export function TreasureComposer({ view }: { view: TableView }) {
  const id = useDraft('treasure');
  const chosen = id === null ? undefined : view.state.chat.find((each) => each.id === id);
  const source = chosen && sourceOf(chosen);
  return source ? createPortal(<Composer key={source.id} view={view} first={source} />, document.body) : null;
}

function Composer({ view, first }: { view: TableView; first: Source }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [roll, setRoll] = useState(first);
  const [coins, setCoins] = useState(first.coins);
  const [items, setItems] = useState(first.items);
  const encounters = Object.values(view.state.encounters ?? {});
  const characters = Object.values(view.state.characters);
  // O encontro criado por último é, quase sempre, o que acabou de ser vencido.
  const [target, setTarget] = useState(() => { const last = encounters.at(-1); return last ? `encounter:${last.id}` : characters[0] ? `character:${characters[0].id}` : ''; });
  const [waiting, setWaiting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = useInventoryLabels(items);
  const latest = latestLike(view.state.chat, first);
  if (waiting !== null && latest && latest.id !== waiting) {
    setWaiting(null);
    setRoll(latest);
    setCoins(latest.coins);
    setItems(latest.items);
  }
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => { element?.close(); };
  }, []);

  const [kind, targetId = ''] = target.split(':');
  const encounter = kind === 'encounter' ? view.state.encounters?.[targetId] : undefined;
  const character = kind === 'character' ? view.state.characters[targetId] : undefined;
  const empty = items.length === 0 && COINS.every((coin) => coins[coin] === 0);
  const blocked = encounters.length === 0 && characters.length === 0 ? 'Crie um encontro salvo ou um personagem para receber o tesouro.'
    : !encounter && !character ? 'Escolha quem recebe o tesouro.'
      : character && view.state.combat ? 'Durante o combate, guarde no saque de um encontro.'
        : character?.form ? 'O personagem está transformado: guarde no saque de um encontro.'
          : empty ? 'Não há nada para guardar.' : null;
  const close = () => { openDraft(null); };
  const run = async (intent: Intent): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const problem = await sendIntent(intent).catch(() => 'Não foi possível falar com a mesa.');
    setBusy(false);
    setError(problem);
    return problem === null;
  };
  const canReroll = first.again.kind !== 'roll_table.roll' || view.state.rollTables?.[first.again.data.id] !== undefined;
  const reroll = async () => {
    setWaiting(latest?.id ?? roll.id);
    if (!await run(first.again)) setWaiting(null);
  };
  const give = async () => {
    if (blocked) return;
    const to = encounter ? { encounterId: encounter.id, expectedRevision: encounter.revision } : { characterId: targetId };
    if (await run({ kind: 'treasure.give', data: { target: to, coins, items } })) close();
  };

  return <dialog ref={dialog} className="roll-table-editor encounter-composer" aria-labelledby={title} onCancel={(event) => { event.preventDefault(); close(); }}>
    <header>
      <h2 id={title}><Icon name="dice-d20" /> Guardar tesouro</h2>
      <button type="button" className="secondary" onClick={close}><Icon name="xmark" /> Fechar</button>
    </header>
    <div className="roll-table-body">
      <div className="encounter-source">
        <p className="table-roll-result" aria-live="polite"><strong>{roll.title}:</strong>{'\n'}{roll.text}</p>
        {canReroll && <button type="button" className="secondary" disabled={busy} onClick={() => { void reroll(); }}><Icon name="dice-d20" /> Sortear de novo</button>}
      </div>
      <fieldset className="treasure-coins">
        <legend>Moedas</legend>
        {COINS.map((coin) => <label key={coin}>{COIN_LABEL[coin]}
          <input type="number" min={0} max={MAX_COINS} value={coins[coin]} onChange={(e) => { setCoins({ ...coins, [coin]: Math.max(0, Math.min(MAX_COINS, Math.trunc(Number(e.target.value)) || 0)) }); }} />
        </label>)}
      </fieldset>
      {items.length > 0 && <ul className="items" aria-label="Itens do tesouro">
        {items.map((item, index) => <li key={index}>
          <span className="roll-table-title">{label(item)}</span>
          <span className="item-actions">
            <input type="number" className="roll-table-count" min={1} max={MAX_ITEM_QUANTITY} value={item.quantity} aria-label={`Quantidade de ${label(item)}`} onChange={(e) => {
              const quantity = Math.max(1, Math.min(MAX_ITEM_QUANTITY, Math.trunc(Number(e.target.value)) || 1));
              setItems(items.map((each, i) => (i === index ? { ...each, quantity } : each)));
            }} />
            <button type="button" className="secondary small" aria-label={`Tirar ${label(item)}`} onClick={() => { setItems(items.filter((_, i) => i !== index)); }}><Icon name="xmark" /></button>
          </span>
        </li>)}
      </ul>}
      <ItemPicker label="Somar item" action="Somar ao tesouro" busy={busy || items.length >= MAX_TREASURE_ITEMS} onAdd={(item) => { setItems([...items, item]); return true; }} />
      <label>Guardar em
        <select value={target} onChange={(e) => { setTarget(e.target.value); }}>
          <option value="">Escolha…</option>
          {encounters.length > 0 && <optgroup label="Saque do encontro">{encounters.map((each) => <option key={each.id} value={`encounter:${each.id}`}>{each.name}</option>)}</optgroup>}
          {characters.length > 0 && <optgroup label="Personagem">{characters.map((each) => <option key={each.id} value={`character:${each.id}`}>{each.name}</option>)}</optgroup>}
        </select>
      </label>
    </div>
    <footer>
      <div className="roll-table-status">
        {error ? <p role="alert" className="error">{error}</p> : <p className="hint">{blocked ?? (encounter ? 'Você distribui o saque na Ficha de encontro.' : 'Vai direto para o inventário do personagem.')}</p>}
      </div>
      <button type="button" disabled={busy || blocked !== null} onClick={() => { void give(); }}>Guardar tesouro</button>
    </footer>
  </dialog>;
}
