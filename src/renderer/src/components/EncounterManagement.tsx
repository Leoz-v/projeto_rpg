import { confirmThen } from '../store/confirm';
import { useEffect, useRef, useState } from 'react';
import type { ItemSummary, MonsterSummary, TableView } from '../../../shared/ipc';
import { MAX_COINS, MAX_COMBATANTS, MAX_ITEM_QUANTITY, MAX_SAVED_ENCOUNTERS, WORLD_UNITS_PER_CELL, EncounterBlueprintSchema, type EncounterBlueprint, type Intent, type SavedEncounter } from '../../../shared/protocol';
import { useInventoryLabels } from './inventory-labels';
import { COINS, splitEncounterCoins } from '../../../shared/encounter-coins';

type Coin = typeof COINS[number];
type Run = (intent: Intent) => Promise<boolean>;
const number = (raw: string, min: number, max: number) => /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw)) && Number(raw) >= min && Number(raw) <= max;
const base = (e: SavedEncounter) => ({ encounterId: e.id, expectedRevision: e.revision });

export function useEncounterAction() {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run: Run = async (intent) => {
    if (lock.current) return false;
    lock.current = true; setBusy(true); setError(null);
    try {
      const r = await window.vtt.sendIntent(intent);
      const message = !r.ok ? r.error.message : r.value.status === 'rejected' ? r.value.message : r.value.status === 'pending_gm' ? 'Aguardando aprovação do mestre' : null;
      setError(message); return message === null;
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); return false; }
    finally { lock.current = false; setBusy(false); }
  };
  return { run, busy, error };
}
type Action = ReturnType<typeof useEncounterAction>;
const details = (e: SavedEncounter) => ({ name: e.name, description: e.description, mapId: e.mapId, tokenIds: e.tokenIds, revision: e.revision });

export function EncounterManagement({ view, mapId, selected, select, action }: { view: TableView; mapId: string; selected: SavedEncounter | undefined; select: (id: string) => void; action: Action }) {
  const { busy, error, run } = action;
  const saved = Object.values(view.state.encounters ?? {}).filter((e) => e.mapId === mapId);
  const tokens = Object.values(view.state.tokens).filter((t) => t.mapId === mapId);
  const [newName, setNewName] = useState('');
  return <section className="stack">
    <h3>Encontros salvos (mestre)</h3>
    {error && <p role="alert" className="error">{error}</p>}
    <label>Encontro<select disabled={busy} value={selected?.id ?? ''} onChange={(e) => { select(e.target.value); }}><option value="">Resumo ao vivo do mapa</option>{saved.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
    <form className="row" onSubmit={(e) => { e.preventDefault(); if (newName.trim()) void run({ kind: 'encounter.create', data: { name: newName.trim(), description: '', mapId, tokenIds: [] } }).then((ok) => { if (ok) setNewName(''); }); }}>
      <label>Novo encontro<input value={newName} maxLength={100} required onChange={(e) => { setNewName(e.target.value); }} /></label>
      <button type="submit" disabled={busy || !newName.trim() || Object.keys(view.state.encounters ?? {}).length >= MAX_SAVED_ENCOUNTERS}>Criar</button>
    </form>
    <BlueprintPanel view={view} mapId={mapId} selected={selected} action={action} />
    {selected && <RosterEditor key={selected.id} selected={selected} tokens={tokens} combat={view.state.combat !== null} action={action} />}
  </section>;
}
function BlueprintPanel({ view, mapId, selected, action }: { view: TableView; mapId: string; selected: SavedEncounter | undefined; action: Action }) {
  const { run, busy } = action;
  const [hidden, setHidden] = useState(false);
  const [sourceId, setSource] = useState('');
  const [variant, setVariant] = useState('');
  const [x, setX] = useState('0');
  const [y, setY] = useState('0');
  const templates = Object.values(view.state.encounters ?? {}).filter(e => e.blueprint);
  const source = templates.find(e => e.id === sourceId);
  const variants = source?.blueprint?.variants ?? [];
  const chosen = variants.find(v => v.name === variant) ?? variants[0];
  return <details className="stack">
    <summary>Modelos reutilizáveis de encontro</summary>
    <p className="hint">Crie um encontro salvo, selecione-o e configure seu modelo. Instanciar cria outro encontro com novos tokens e saque próprio; não inicia combate.</p>
    {selected && <BlueprintEditor key={selected.id + ':' + String(selected.revision)} selected={selected} action={action} />}
    <label>Modelo<select value={sourceId} disabled={busy} onChange={e => { setSource(e.target.value); setVariant(''); }}><option value="">Selecionar…</option>{templates.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
    {source && chosen && <>
      <label>Dificuldade / variante<select value={chosen.name} onChange={e => { setVariant(e.target.value); }}>{variants.map(v => <option key={v.name}>{v.name}</option>)}</select></label>
      <label className="check"><input type="checkbox" checked={hidden} disabled={busy} onChange={e => { setHidden(e.target.checked); }} /> Criar tokens ocultos para os jogadores</label>
      <label>Origem X (células)<input type="number" min={0} max={199} value={x} onChange={e => { setX(e.target.value); }} /></label>
      <label>Origem Y (células)<input type="number" min={0} max={199} value={y} onChange={e => { setY(e.target.value); }} /></label>
      <button type="button" disabled={busy || !!view.state.combat || !number(x, 0, 199) || !number(y, 0, 199)} onClick={() => {
        void run({ kind: 'encounter.instantiate', data: { ...base(source), mapId, hidden, variant: chosen.name, origin: { x: Number(x) * WORLD_UNITS_PER_CELL, y: Number(y) * WORLD_UNITS_PER_CELL } } });
      }}>Instanciar no mapa</button>
    </>}
  </details>;
}

function BlueprintEditor({ selected, action }: { selected: SavedEncounter; action: Action }) {
  const [raw, setRaw] = useState(() => JSON.stringify(selected.blueprint ?? { variants: [{ name: 'Normal', enemies: [], loot: [] }] }, null, 2));
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<MonsterSummary[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    if (query.trim().length < 2) return;
    let alive = true;
    void window.vtt.searchMonsters(query).then(r => { if (alive) setFound(r.ok ? r.value : []); }, () => { if (alive) setFound([]); });
    return () => { alive = false; };
  }, [query]);
  const addMonster = (monster: MonsterSummary) => {
    try {
      const draft = JSON.parse(raw) as EncounterBlueprint;
      const first = draft.variants[0];
      if (!first) throw new Error('Crie uma variante primeiro.');
      const x = Math.max(-400, ...first.enemies.flatMap(row => row.positions.map(p => p.x))) + 400;
      first.enemies.push({ monsterId: monster.id, min: 1, positions: [{ x, y: 0 }], equipment: [] });
      setRaw(JSON.stringify(draft, null, 2)); setError('');
    } catch { setError('Revise o JSON do modelo.'); }
  };
  return <div className="stack">
    <label>Buscar criatura para a primeira variante<input type="search" value={query} onChange={e => { setQuery(e.target.value); setFound([]); }} /></label>
    {query.trim().length >= 2 && found.slice(0, 8).map(m => <button type="button" key={m.id} disabled={action.busy} onClick={() => { addMonster(m); }}>+ {m.name} ({m.id})</button>)}
    <p className="hint">Cada variante tem enemies e loot. Em enemies, min é a quantidade mínima e positions contém uma posição por criatura possível (100 unidades = 1 célula). Equipment aceita itemId, quantity e equipped opcional. Loot aceita itemId, quantity e chance (0–100%). Itens podem incluir baseItemId, variantId e spellId.</p>
    <label>Configuração do modelo (JSON)<textarea rows={14} value={raw} disabled={action.busy} onChange={e => { setRaw(e.target.value); }} /></label>
    {error && <p role="alert">{error}</p>}
    <button type="button" disabled={action.busy} onClick={() => {
      try {
        const parsed = EncounterBlueprintSchema.safeParse(JSON.parse(raw));
        if (!parsed.success) { setError(parsed.error.issues.map(i => i.path.join('.') + ': ' + i.message).join('; ')); return; }
        setError('');
        void action.run({ kind: 'encounter.blueprint.save', data: { ...base(selected), blueprint: parsed.data } });
      } catch { setError('JSON inválido.'); }
    }}>Salvar modelo</button>
  </div>;
}

function RosterEditor({ selected, tokens, combat, action }: { selected: SavedEncounter; tokens: TableView['state']['tokens'][string][]; combat: boolean; action: Action }) {
  const { busy, run } = action;
  const [stored, setStored] = useState<ReturnType<typeof details> | null>(null);
  const draft = stored ?? details(selected);
  const conflict = draft.revision !== selected.revision;
  const hiddenCount = tokens.filter(t => t.hidden && selected.tokenIds.includes(t.id)).length;
  const missing = draft.tokenIds.filter((id) => !tokens.some((t) => t.id === id));
  const patch = (changes: Partial<ReturnType<typeof details>>) => { setStored((old) => ({ ...(old ?? details(selected)), ...changes })); };
  return <form className="stack" onSubmit={(e) => {
    e.preventDefault(); if (!stored || conflict || missing.length || !draft.name.trim()) return;
    void run({ kind: 'encounter.update', data: { encounterId: selected.id, expectedRevision: draft.revision, name: draft.name.trim(), description: draft.description, mapId: draft.mapId, tokenIds: draft.tokenIds } }).then((ok) => { if (ok) setStored(null); });
  }}>
    {conflict && <p role="alert">Encontro alterado. Descarte o rascunho.</p>}
    <fieldset disabled={busy || conflict} className="stack">
      <label>Nome<input value={draft.name} maxLength={100} onChange={(e) => { patch({ name: e.target.value }); }} required /></label>
      <label>Descrição<textarea rows={3} value={draft.description} maxLength={4000} onChange={(e) => { patch({ description: e.target.value }); }} /></label>
      <p className="hint">Tokens existentes do mapa ({draft.tokenIds.length}/{MAX_COMBATANTS}); não cria novas criaturas.</p>
      {tokens.map((t) => <label key={t.id} className="check"><input type="checkbox" checked={draft.tokenIds.includes(t.id)} disabled={!draft.tokenIds.includes(t.id) && draft.tokenIds.length >= MAX_COMBATANTS} onChange={(e) => { patch({ tokenIds: e.target.checked ? [...draft.tokenIds, t.id] : draft.tokenIds.filter((id) => id !== t.id) }); }} /> {t.name} {t.dead ? '(morto)' : ''} · {t.id.slice(0, 8)}</label>)}
      {missing.length > 0 && <button type="button" onClick={() => { patch({ tokenIds: draft.tokenIds.filter((id) => !missing.includes(id)) }); }}>Remover {missing.length} referência(s) ausente(s)</button>}
    </fieldset>
    <div className="row"><button type="submit" disabled={busy || conflict || !stored || !!missing.length || !draft.name.trim()}>Salvar encontro</button><button type="button" disabled={busy || !stored} onClick={() => { setStored(null); }}>Descartar</button>
      {hiddenCount > 0 && <button type="button" disabled={busy || !!stored || !!missing.length} onClick={() => {
        confirmThen({ title: 'Revelar todos os tokens ocultos deste encontro?', detail: 'Cada jogador passa a ver os que a visão dele alcança.', action: 'Revelar' }, () => {
          void run({ kind: 'encounter.reveal', data: base(selected) });
        });
      }}>Revelar tokens ocultos ({hiddenCount})</button>}
      <button type="button" disabled={busy || combat || !!stored || !!missing.length || !tokens.some((t) => !t.dead && selected.tokenIds.includes(t.id))} onClick={() => { confirmThen({ title: 'Iniciar o encontro salvo?', detail: 'O Host rola a iniciativa dos tokens vivos.', action: 'Rolar iniciativa' }, () => void run({ kind: 'encounter.start', data: base(selected) })); }}>Iniciar encontro salvo</button>
      <button type="button" disabled={busy || !!stored || selected.inventory.items.length > 0 || Object.values(selected.inventory.currency).some((n) => n > 0)} onClick={() => { confirmThen({ title: 'Excluir encontro vazio?', action: 'Excluir', danger: true }, () => void run({ kind: 'encounter.remove', data: base(selected) })); }}>Excluir</button></div>
  </form>;
}

export function EncounterLoot({ encounter, view, action }: { encounter: SavedEncounter; view: TableView; action: Action }) {
  const { busy, error, run } = action;
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ query: string; items: ItemSummary[] }>({ query: '', items: [] });
  const [selectedItem, selectItem] = useState<ItemSummary | null>(null);
  const [variantId, setVariant] = useState('');
  const [baseId, setBase] = useState('');
  const [spellId, setSpell] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [searchError, setSearchError] = useState<string | null>(null);
  useEffect(() => {
    if (query.trim().length < 2 || selectedItem) return;
    let alive = true;
    const timer = setTimeout(() => { void window.vtt.searchItems(query).then((r) => {
      if (!alive) return;
      setResults({ query, items: r.ok ? r.value.filter((i) => !i.service) : [] });
      setSearchError(r.ok ? null : r.error.message);
    }, (failure: unknown) => { if (alive) setSearchError(String(failure)); }); }, 150);
    return () => { alive = false; clearTimeout(timer); };
  }, [query, selectedItem]);
  const spells = selectedItem?.variants.find((v) => v.id === variantId)?.spells ?? [];
  const [moneyDraft, setMoneyDraft] = useState<{ revision: number; currency: SavedEncounter['inventory']['currency'] } | null>(null);
  const money = moneyDraft?.currency ?? encounter.inventory.currency;
  const moneyConflict = moneyDraft !== null && moneyDraft.revision !== encounter.revision;
  const [characterId, setCharacter] = useState('');
  const [direction, setDirection] = useState<'deposit' | 'withdraw'>('withdraw');
  const [instanceId, setInstance] = useState('');
  const [transferQuantity, setTransferQuantity] = useState('1');
  const [coin, setCoin] = useState<Coin>('gp');
  const [coinQuantity, setCoinQuantity] = useState('1');
  const character = view.state.characters[characterId];
  const source = direction === 'deposit' ? character?.inventory : encounter.inventory;
  const entries = (source?.items ?? []).filter((i) => !i.equipped && !i.attuned && !i.pact);
  const selected = entries.find((i) => i.instanceId === instanceId);
  const label = useInventoryLabels([...encounter.inventory.items, ...(source?.items ?? [])]);
  const canTransfer = !busy && !!character && !character.form && !view.state.combat;
  return <section className="stack">
    <h3>Administrar saque (mestre)</h3>
    {error && <p role="alert" className="error">{error}</p>}
    <p className="hint">O estoque não é carga de um personagem. O mestre cadastra e distribui o saque; não há geração automática.</p>
    <ul>{encounter.inventory.items.map((i) => <li key={i.instanceId}>{label(i)} × {i.quantity} <button type="button" disabled={busy} onClick={() => { confirmThen({ title: 'Remover esta entrada de saque?', action: 'Remover', danger: true }, () => void run({ kind: 'encounter.loot.remove', data: { ...base(encounter), instanceId: i.instanceId } })); }}>Remover</button></li>)}</ul>
    <form className="stack" onSubmit={(e) => {
      e.preventDefault(); if (!selectedItem || busy || !number(quantity, 1, MAX_ITEM_QUANTITY)) return;
      void run({ kind: 'encounter.loot.add', data: { ...base(encounter), itemId: selectedItem.id, quantity: Number(quantity), ...(variantId ? { variantId } : {}), ...(baseId ? { baseItemId: baseId } : {}), ...(spellId ? { spellId } : {}) } }).then((ok) => { if (ok) { selectItem(null); setQuery(''); } });
    }}>
      <label>Buscar no compêndio<input value={query} onChange={(e) => { setQuery(e.target.value); selectItem(null); }} /></label>
      {searchError && <p role="alert">{searchError}</p>}
      {!selectedItem && results.query === query && query.trim().length >= 2 && <ul>{results.items.map((i) => <li key={i.id}><button type="button" onClick={() => { selectItem(i); setVariant(i.variants[0]?.id ?? ''); setBase(i.bases[0]?.id ?? ''); setSpell(i.variants[0]?.spells?.[0]?.id ?? ''); setQuantity('1'); }}>{i.name}</button></li>)}</ul>}
      {selectedItem && <>
        <strong>{selectedItem.name}</strong>
        {selectedItem.variants.length > 0 && <label>Variante<select value={variantId} onChange={(e) => { setVariant(e.target.value); setSpell(selectedItem.variants.find((v) => v.id === e.target.value)?.spells?.[0]?.id ?? ''); }}>{selectedItem.variants.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>}
        {selectedItem.bases.length > 0 && <label>Item base<select value={baseId} onChange={(e) => { setBase(e.target.value); }}>{selectedItem.bases.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>}
        {spells.length > 0 && <label>Magia<select value={spellId} onChange={(e) => { setSpell(e.target.value); }}>{spells.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
        <label>Quantidade<input type="number" min={1} max={MAX_ITEM_QUANTITY} value={quantity} onChange={(e) => { setQuantity(e.target.value); }} /></label>
        <button type="submit" disabled={busy || !number(quantity, 1, MAX_ITEM_QUANTITY)}>Cadastrar saque</button>
      </>}
    </form>
    <form className="row" onSubmit={(e) => { e.preventDefault(); if (!moneyDraft || moneyConflict || busy || !Object.values(money).every((n) => Number.isSafeInteger(n) && n >= 0 && n <= MAX_COINS)) return;
      void run({ kind: 'encounter.loot.currency', data: { encounterId: encounter.id, expectedRevision: moneyDraft.revision, currency: money } }).then((ok) => { if (ok) setMoneyDraft(null); });
    }}>
      {COINS.map((c) => <label key={c}>{c.toUpperCase()}<input type="number" min={0} max={MAX_COINS} value={money[c]} disabled={busy || moneyConflict} onChange={(e) => { setMoneyDraft({ revision: moneyDraft?.revision ?? encounter.revision, currency: { ...money, [c]: Number(e.target.value) } }); }} /></label>)}
      <button type="submit" disabled={busy || !moneyDraft || moneyConflict}>Salvar moedas</button><button type="button" disabled={busy || !moneyDraft} onClick={() => { setMoneyDraft(null); }}>Descartar</button>
      {moneyConflict && <p role="alert">Saque alterado; descarte o rascunho.</p>}
    </form>
    <CoinSplit key={encounter.revision} encounter={encounter} view={view} action={action} editing={!!moneyDraft} />
    <h4>Transferências</h4>
    <div className="row"><label>Personagem<select value={characterId} onChange={(e) => { setCharacter(e.target.value); setInstance(''); }}><option value="">Selecionar…</option>{Object.values(view.state.characters).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    <label>Direção<select value={direction} onChange={(e) => { setDirection(e.target.value === 'deposit' ? 'deposit' : 'withdraw'); setInstance(''); }}><option value="withdraw">Saque → personagem</option><option value="deposit">Personagem → saque</option></select></label></div>
    <form className="row" onSubmit={(e) => { e.preventDefault(); if (!canTransfer || !selected || !number(transferQuantity, 1, selected.quantity)) return;
      void run({ kind: 'encounter.transfer', data: { ...base(encounter), characterId, direction, instanceId: selected.instanceId, quantity: Number(transferQuantity), expectedQuantity: selected.quantity } });
    }}><label>Item<select value={instanceId} onChange={(e) => { setInstance(e.target.value); setTransferQuantity('1'); }}><option value="">Selecionar…</option>{entries.map((i) => <option key={i.instanceId} value={i.instanceId}>{label(i)} × {i.quantity}</option>)}</select></label>
      <label>Quantidade<input type="number" min={1} max={selected?.quantity ?? 1} value={transferQuantity} onChange={(e) => { setTransferQuantity(e.target.value); }} /></label><button type="submit" disabled={!canTransfer || !selected || !number(transferQuantity, 1, selected.quantity)}>Transferir item</button></form>
    <form className="row" onSubmit={(e) => { e.preventDefault(); if (!canTransfer || !source || !number(coinQuantity, 1, source.currency[coin])) return;
      void run({ kind: 'encounter.coins', data: { ...base(encounter), characterId, direction, coin, quantity: Number(coinQuantity), expectedQuantity: source.currency[coin] } });
    }}><label>Moeda<select value={coin} onChange={(e) => { const c = COINS.find((v) => v === e.target.value); if (c) setCoin(c); }}>{COINS.map((c) => <option key={c} value={c}>{c.toUpperCase()} ({source?.currency[c] ?? 0})</option>)}</select></label>
      <label>Quantidade<input type="number" min={1} max={source?.currency[coin] ?? 1} value={coinQuantity} onChange={(e) => { setCoinQuantity(e.target.value); }} /></label><button type="submit" disabled={!canTransfer || !source || !number(coinQuantity, 1, source.currency[coin])}>Transferir moedas</button></form>
  </section>;
}

function formatCoins(currency: SavedEncounter['inventory']['currency']) {
  return COINS.filter(coin => currency[coin] > 0).map(coin => `${currency[coin]} ${coin.toUpperCase()}`).join(' · ') || '0';
}

function CoinSplit({ encounter, view, action, editing }: {
  encounter: SavedEncounter; view: TableView; action: Action; editing: boolean;
}) {
  const [ids, setIds] = useState<string[]>([]);
  const characters = Object.values(view.state.characters);
  const split = splitEncounterCoins(encounter.inventory.currency, ids.length);
  const unavailable = ids.some(id => !view.state.characters[id] || view.state.characters[id].form);
  const overflow = split && ids.some(id => {
    const character = view.state.characters[id];
    return character && COINS.some(coin => character.inventory.currency[coin] + split.share[coin] > MAX_COINS);
  });
  const blocked = editing || !!view.state.combat || action.busy;
  return <fieldset className="stack" disabled={blocked}>
    <legend>Dividir moedas do saque</legend>
    {editing ? <p className="hint">Salve ou descarte as alterações nas moedas antes de dividir.</p>
      : view.state.combat ? <p className="hint">Distribua o saque fora de combate.</p>
      : <p className="hint">Selecione os personagens que receberão partes iguais, sem trocar moedas.</p>}
    {characters.length === 0 && <p className="hint">Nenhum personagem na mesa.</p>}
    <div className="row">
      {characters.map(c => {
        const checked = ids.includes(c.id);
        return <label className="check" key={c.id}>
          <input type="checkbox" checked={checked} disabled={!checked && (!!c.form || ids.length >= MAX_COMBATANTS)}
            onChange={() => { setIds(checked ? ids.filter(id => id !== c.id) : [...ids, c.id]); }} />
          {c.name}{characters.some(other => other.id !== c.id && other.name === c.name) && ` · ${c.id.slice(0, 8)}`}
          {c.form ? ' (transformado)' : ''}
        </label>;
      })}
    </div>
    <div aria-live="polite">
      {split && <>
        <p>Cada personagem recebe: <strong>{formatCoins(split.share)}</strong></p>
        <p>Fica no saque: <strong>{formatCoins(split.remainder)}</strong></p>
        {unavailable ? <p role="alert">Personagem indisponível. Revise a seleção.</p>
          : overflow ? <p role="alert">A divisão ultrapassa o limite de moedas de um personagem.</p>
          : !split.hasShare && <p className="hint">Não há moedas suficientes para dividir.</p>}
      </>}
    </div>
    <div className="row">
      <button type="button" disabled={blocked || !split?.hasShare || unavailable || !!overflow} onClick={() => {
        void action.run({ kind: 'encounter.coins.split', data: { ...base(encounter), characterIds: ids } });
      }}>Dividir moedas ({ids.length})</button>
      <button type="button" disabled={!ids.length} onClick={() => { setIds([]); }}>Limpar seleção</button>
    </div>
  </fieldset>;
}
