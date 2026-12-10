import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TidyItemSheet, TidySettingsScope, type TidyItemSheetData } from 'tidy5e-sheet';
import { npcItemCapabilities, npcItemSheetData } from './npc-item-activities';
import { ContainerInspector } from './ContainerInspector';
import { CONTAINER_RULES, type Inventory, type InventoryEntry } from 'rules-engine';
import type { ItemSummary, TableView } from '../../../shared/ipc';
import { MAX_COINS, MAX_ITEM_QUANTITY, type IntentData, type Token } from '../../../shared/protocol';
import { useInventoryLabels } from './inventory-labels';

type Action = IntentData<'npc.inventory'>['action'];
type Run = (action: Action) => Promise<boolean>;
const COINS = ['cp', 'sp', 'ep', 'gp', 'pp'] as const;
const empty = (): Inventory => ({ items: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } });
const integer = (value: string, min: number, max: number) => /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) >= min && Number(value) <= max;
const locationId = (id: string) => id === '' ? null : id;

function CatalogPicker({ run, busy }: { run: Run; busy: boolean }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ query: string; items: ItemSummary[] }>({ query: '', items: [] });
  const [selected, setSelected] = useState<ItemSummary | null>(null);
  const [variant, setVariant] = useState('');
  const [base, setBase] = useState('');
  const [spell, setSpell] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (selected || query.trim().length < 2) return;
    let alive = true;
    const timer = setTimeout(() => {
      void window.vtt.searchItems(query).then(result => {
        if (!alive) return;
        setResults({ query, items: result.ok ? result.value.filter(item => !item.service) : [] });
        setError(result.ok ? null : result.error.message);
      }, (cause: unknown) => { if (alive) setError(String(cause)); });
    }, 150);
    return () => { alive = false; clearTimeout(timer); };
  }, [query, selected]);
  const spells = selected?.variants.find(entry => entry.id === variant)?.spells ?? [];
  return <form className="stack" onSubmit={event => {
    event.preventDefault();
    if (busy || !selected || !integer(quantity, 1, MAX_ITEM_QUANTITY)) return;
    void run({ kind: 'add', itemId: selected.id, quantity: Number(quantity),
      ...(base ? { baseItemId: base } : {}), ...(variant ? { variantId: variant } : {}), ...(spell ? { spellId: spell } : {}) })
      .then(ok => { if (ok) { setSelected(null); setQuery(''); } });
  }}>
    <label>Buscar item no compêndio<input value={query} onChange={event => { setQuery(event.target.value); setSelected(null); setError(null); }} /></label>
    {error && <p role="alert">{error}</p>}
    {!selected && query.trim().length >= 2 && results.query === query && <ul>{results.items.map(item => <li key={item.id}><button type="button" onClick={() => {
      setSelected(item); setVariant(item.variants[0]?.id ?? ''); setBase(item.bases[0]?.id ?? ''); setSpell(item.variants[0]?.spells?.[0]?.id ?? ''); setQuantity('1');
    }}>{item.name}</button></li>)}</ul>}
    {selected && <>
      <strong>{selected.name}</strong>
      {selected.variants.length > 0 && <label>Variante<select value={variant} onChange={event => {
        const next = event.target.value;
        setVariant(next); setSpell(selected.variants.find(entry => entry.id === next)?.spells?.[0]?.id ?? '');
      }}>{selected.variants.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>}
      {selected.bases.length > 0 && <label>Item base<select value={base} onChange={event => { setBase(event.target.value); }}>{selected.bases.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>}
      {spells.length > 0 && <label>Magia<select value={spell} onChange={event => { setSpell(event.target.value); }}>{spells.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>}
      <label>Quantidade<input type="number" min={1} max={MAX_ITEM_QUANTITY} value={quantity} onChange={event => { setQuantity(event.target.value); }} /></label>
      <button type="submit" disabled={busy || !integer(quantity, 1, MAX_ITEM_QUANTITY)}>Adicionar item</button>
    </>}
  </form>;
}

interface ItemRowProps {
  entry: InventoryEntry;
  name: string;
  editable: boolean;
  canUse: boolean;
  isGm: boolean;
  approved: boolean;
  saveApproved: boolean;
  proficient: boolean;
  loadout: NonNullable<Token['npcInventory']>['armorLoadout'];
  scrollPermission: NonNullable<NonNullable<Token['npcInventory']>['scrollPermissions']>[number] | undefined;
  targets: Token[];
  busy: boolean;
  run: Run;
  onInspect?: (() => void) | undefined;
  /** Undefined retains the inline inventory controls; instance or a specific activity embeds only that part. */
  mode?: string | undefined;
  suppliedCatalog?: ItemSummary | null | undefined;
}

function ItemRow({ entry, name, editable, canUse, isGm, approved, saveApproved, proficient, loadout, scrollPermission, targets, busy, run, onInspect, mode, suppliedCatalog }: ItemRowProps) {
  const [quantity, setQuantity] = useState(String(entry.quantity));
  const [equipped, setEquipped] = useState(entry.equipped);
  const [attuned, setAttuned] = useState(entry.attuned);
  const dirty = quantity !== String(entry.quantity) || equipped !== entry.equipped || attuned !== entry.attuned;
  const [expanded, setExpanded] = useState(false);
  const [catalog, setCatalog] = useState<ItemSummary | null | undefined>(undefined);
  const [lookupError, setLookupError] = useState<string | null>(null);
  useEffect(() => {
    if (!expanded || suppliedCatalog !== undefined) return;
    let alive = true;
    void window.vtt.searchItems('id:' + entry.itemId).then(result => {
      if (!alive) return;
      setCatalog(result.ok ? result.value.find(item => item.id === entry.itemId) ?? null : null);
      setLookupError(result.ok ? null : result.error.message);
    }, (cause: unknown) => { if (alive) setLookupError(String(cause)); });
    return () => { alive = false; };
  }, [expanded, entry.itemId, suppliedCatalog]);
  const definition = suppliedCatalog === undefined ? catalog : suppliedCatalog;
  const { capability, scrollSpell, chargeInfo } = npcItemCapabilities(entry, definition);
  const show = (id: string): boolean => mode === undefined || mode === id;
  const fixedSpell = mode?.startsWith('spell:') ? mode.slice(6) : undefined;
  const [scrollAbility, setScrollAbility] = useState<'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha'>(scrollPermission?.ability ?? 'int');
  const [scrollMax, setScrollMax] = useState(String(scrollPermission?.maxLevel ?? 0));
  const available = chargeInfo ? Math.max(0, chargeInfo.max - (entry.chargesSpent ?? 0)) : 0;
  const [chargeAmount, setChargeAmount] = useState('1');
  const [pickedSpell, setSpellId] = useState('');
  const spellId = fixedSpell ?? pickedSpell;
  const [castCost, setCastCost] = useState('');
  const selectedSpell = capability?.casting?.spells.find(s => s.spellId === spellId);
  const [targetId, setTargetId] = useState('');
  const [twoHanded, setTwoHanded] = useState(false);
  const [rollMode, setRollMode] = useState('normal');
  const [attackMode, setAttackMode] = useState<'melee' | 'ranged'>('melee');
  const weaponMode = capability?.weapon?.reach === undefined ? 'ranged' : capability.weapon.range ? attackMode : 'melee';
  const actionControls = <>
      {lookupError ? <p role="alert">{lookupError}</p> : definition === undefined ? <p className="hint">Consultando compêndio…</p> : !capability && !chargeInfo && !scrollSpell && !approved && !saveApproved ? <p className="hint">Sem ação de item suportada.</p> : null}
      {show('scroll') && scrollSpell && <div className="stack">
        <p>Pergaminho: {scrollSpell.name} · {scrollPermission ? `Elegibilidade confirmada pelo mestre; círculo máximo ${scrollPermission.maxLevel}` : 'Elegibilidade ainda não confirmada'}.</p>
        {isGm && editable && <form className="stack" onSubmit={event => {
          event.preventDefault();
          if (!busy && integer(scrollMax, 0, 9) && window.confirm('Confirmar que a magia está na lista de magias deste NPC e que o atributo e círculo máximo estão corretos?')) void run({ kind: 'scroll.approve', instanceId: entry.instanceId, permission: { ability: scrollAbility, maxLevel: Number(scrollMax) } });
        }}>
          <label>Atributo<select value={scrollAbility} onChange={event => { const next = (['str', 'dex', 'con', 'int', 'wis', 'cha'] as const).find(a => a === event.target.value); if (next) setScrollAbility(next); }}>{(['str', 'dex', 'con', 'int', 'wis', 'cha'] as const).map(a => <option key={a} value={a}>{a.toUpperCase()}</option>)}</select></label>
          <label>Maior círculo que o NPC conjura<input type="number" min={0} max={9} value={scrollMax} onChange={event => { setScrollMax(event.target.value); }} /></label>
          <button type="submit" disabled={busy || !integer(scrollMax, 0, 9)}>Confirmar elegibilidade</button>
          {scrollPermission && <button type="button" disabled={busy} onClick={() => void run({ kind: 'scroll.approve', instanceId: entry.instanceId, permission: null })}>Revogar elegibilidade</button>}
        </form>}
        {scrollPermission && canUse && <button type="button" disabled={busy} onClick={() => { if (window.confirm('Ler e consumir um pergaminho? Um teste pode ser necessário e a falha também consome.')) void run({ kind: 'scroll.read', instanceId: entry.instanceId }); }}>Ler pergaminho</button>}
      </div>}
      {show('instance') && chargeInfo && <div className="stack">
        <p>Cargas: {available}/{chargeInfo.max}{chargeInfo.regain ? ' · Amanhecer: ' + chargeInfo.regain : ' · Sem recuperação automática'}.</p>
        {isGm && (editable || canUse) && entry.quantity === 1 && <div className="row">
          <label>Quantidade de cargas<input type="number" min={1} max={chargeInfo.max} value={chargeAmount} onChange={event => { setChargeAmount(event.target.value); }} /></label>
          <button type="button" disabled={busy || !integer(chargeAmount, 1, available)} onClick={() => { if (window.confirm('Gastar cargas? A última pode destruir o item.')) void run({ kind: 'item.charges', instanceId: entry.instanceId, change: 'spend', amount: Number(chargeAmount) }); }}>Gastar</button>
          <button type="button" disabled={busy || !integer(chargeAmount, 1, chargeInfo.max - available)} onClick={() => void run({ kind: 'item.charges', instanceId: entry.instanceId, change: 'restore', amount: Number(chargeAmount) })}>Recuperar</button>
        </div>}
      </div>}
      {(mode === undefined || fixedSpell !== undefined) && capability?.casting && canUse && <form className="stack" onSubmit={event => {
        event.preventDefault();
        if (!busy && selectedSpell?.choices.some(c => String(c.charges) === castCost && c.charges <= available)) void run({ kind: 'item.cast', instanceId: entry.instanceId, spellId, charges: Number(castCost) });
      }}>
        {fixedSpell === undefined ? <label>Magia do item<select value={spellId} onChange={event => { setSpellId(event.target.value); setCastCost(''); }}><option value="">Selecionar…</option>{capability.casting.spells.map(spell => <option key={spell.spellId} value={spell.spellId}>{spell.name}</option>)}</select></label> : <p className="hint">{selectedSpell?.name}{chargeInfo ? ` · Cargas: ${available}/${chargeInfo.max}` : ' · Sem cargas'}</p>}
        <label>Custo<select value={castCost} onChange={event => { setCastCost(event.target.value); }}><option value="">Selecionar…</option>{selectedSpell?.choices.map(choice => <option key={choice.charges} value={String(choice.charges)} disabled={choice.charges > available}>{choice.charges} carga(s) · círculo {choice.level}</option>)}</select></label>
        <button type="submit" disabled={busy || (capability.casting.requiresAttunement && !entry.attuned) || (capability.casting.requiresEquipped && !entry.equipped) || !selectedSpell?.choices.some(c => String(c.charges) === castCost && c.charges <= available)}>Conjurar pelo item</button>
        {capability.casting.requiresSpellcaster && <p className="hint">Exige Spellcasting no bloco do NPC.</p>}
        <p className="hint">O Host valida sintonização, equipamento, armadura e cargas. Efeitos resolvidos pelo registro de magia no chat.</p>
      </form>}
      {show('instance') && capability?.armor && <>
        <p className="hint">{capability.armor.category === 'shield' ? `Escudo: +${capability.armor.bonus} CA` : `Armadura: ${capability.armor.base}` + (capability.armor.dexterity ? ' + DES' + (capability.armor.dexCap !== undefined ? ` (máx. ${capability.armor.dexCap})` : '') : '') + (capability.armor.bonus ? ` + ${capability.armor.bonus}` : '')}.</p>
        {capability.armor.strength !== undefined && <p className="hint">Força mínima {capability.armor.strength} para evitar penalidade de deslocamento.</p>}
        {capability.armor.stealth && <p className="hint">Desvantagem em Furtividade (mestre).</p>}
        {isGm && editable && <button type="button" disabled={busy || !entry.equipped || entry.quantity !== 1 || (capability.armor.requiresAttunement && !entry.attuned)} onClick={() => {
          const slot = capability.armor?.category === 'shield' ? 'shieldId' : 'armorId';
          if (!loadout && !window.confirm('Substituir toda a CA do bloco por 10 + DES e o equipamento selecionado? Confirme que o NPC pode usar esta armadura/escudo.')) return;
          const next = { ...(loadout ?? { armorId: null, shieldId: null }), [slot]: loadout?.[slot] === entry.instanceId ? null : entry.instanceId };
          if (slot === 'armorId') delete next.armorTrained; else delete next.shieldTrained;
          void run({ kind: 'armor.select', loadout: next });
        }}>{loadout?.armorId === entry.instanceId || loadout?.shieldId === entry.instanceId ? 'Retirar da CA efetiva' : 'Usar na CA efetiva'}</button>}
      </>}
      {show('attack') && capability?.weapon && <>
        <p className="hint">Ataque adicional à ficha · {capability.weapon.reach !== undefined && `Corpo a corpo: ${capability.weapon.reach} ft · `}{capability.weapon.range && `Distância: ${capability.weapon.range.normal}/${capability.weapon.range.long} ft · `}{proficient ? 'Proficiente' : 'Sem proficiência'}.</p>
        {isGm && editable && <button type="button" disabled={busy} onClick={() => void run({ kind: 'weapon.proficiency', instanceId: entry.instanceId, proficient: !proficient })}>{proficient ? 'Retirar proficiência' : 'Autorizar proficiência'}</button>}
        {(capability.weapon.attackBonus !== undefined || capability.weapon.damageBonus !== undefined) && <p className="hint">Bônus mágico: ataque {capability.weapon.attackBonus ?? 0} · dano {capability.weapon.damageBonus ?? 0}.</p>}
        {capability.weapon.extraDamage?.length ? <p className="hint">Dano adicional: {capability.weapon.extraDamage.join(' + ')}.</p> : null}
        {capability.weapon.manual && <p className="hint">Demais propriedades mágicas, incluindo resistência: adjudicação pelo mestre.</p>}
        {capability.weapon.requiresAttunement && !entry.attuned && <p className="hint">Sintonização exigida para atacar com esta arma.</p>}
        {canUse && entry.equipped && entry.quantity === 1 && (!capability.weapon.requiresAttunement || entry.attuned) && <form className="stack" onSubmit={event => {
          event.preventDefault();
          if (!busy && targets.some(target => target.id === targetId)) void run({ kind: 'weapon.attack', instanceId: entry.instanceId, targetTokenId: targetId, mode: weaponMode, twoHanded: weaponMode === 'melee' && capability.weapon?.versatile === true && twoHanded, advantage: rollMode === 'advantage', disadvantage: rollMode === 'disadvantage', visibility: 'public' });
        }}>
          <label>Alvo<select value={targetId} onChange={event => { setTargetId(event.target.value); }}><option value="">Selecionar…</option>{targets.map(target => <option key={target.id} value={target.id}>{target.name} · {target.id.slice(0, 8)}</option>)}</select></label>
          <label>Rolagem<select value={rollMode} onChange={event => { setRollMode(event.target.value); }}><option value="normal">Normal</option><option value="advantage">Vantagem</option><option value="disadvantage">Desvantagem</option></select></label>
          {capability.weapon.reach !== undefined && capability.weapon.range && <label>Tipo de ataque<select value={weaponMode} onChange={event => { setAttackMode(event.target.value === 'ranged' ? 'ranged' : 'melee'); }}><option value="melee">Corpo a corpo</option><option value="ranged">Arremessar</option></select></label>}
          {weaponMode === 'ranged' && capability.weapon.ammunition && <p className="hint">Munição: {capability.weapon.ammunition} (1 unidade do inventário principal por disparo).</p>}
          {weaponMode === 'ranged' && capability.weapon.thrown && <p className="hint">Arremessar remove esta instância do inventário. Recuperação pelo mestre.</p>}
          {weaponMode === 'melee' && capability.weapon.versatile && <label className="check"><input type="checkbox" checked={twoHanded} onChange={event => { setTwoHanded(event.target.checked); }} />Dano com duas mãos</label>}
          <button type="submit" disabled={busy || !targets.some(target => target.id === targetId)}>Atacar com arma</button>
          <p className="hint">O Host confere alcance e munição. O mestre controla mãos livres, recarga, outros inimigos próximos e economia de ações; não aplica maestria.</p>
        </form>}
      </>}
      {show('heal') && capability?.healing && canUse && <button type="button" disabled={busy} onClick={() => { if (window.confirm('Consumir uma unidade para curar este NPC?')) void run({ kind: 'use.heal', instanceId: entry.instanceId }); }}>Usar em si</button>}
      {show('instance') && isGm && editable && (capability?.defense || approved) && <button type="button" disabled={busy} onClick={() => {
        if (approved || window.confirm('Este acessório é adicional ao bloco, sem duplicar bônus existentes?')) void run({ kind: 'defense.approve', instanceId: entry.instanceId, approved: !approved });
      }}>{approved ? 'Retirar autorização defensiva' : 'Autorizar defesa adicional'}</button>}
      {show('instance') && isGm && editable && (capability?.saveBonus || saveApproved) && <button type="button" disabled={busy} onClick={() => {
        if (saveApproved || window.confirm('Autorizar bônus de salvaguarda adicional, sem duplicar os bônus do bloco?')) void run({ kind: 'save.approve', instanceId: entry.instanceId, approved: !saveApproved });
      }}>{saveApproved ? 'Retirar autorização de salvaguarda' : 'Autorizar bônus de salvaguarda'}</button>}
      {show('instance') && capability?.defense && <p className="hint">Apenas CA e defesas de dano; outros efeitos ficam com o mestre. Ative o equipamento/sintonização exigidos antes de autorizar.</p>}
  </>;
  const Root = mode === undefined ? 'li' : 'div';
  return <Root className="stack">
    {show('instance') && <>
      <strong>{name} × {entry.quantity}</strong>
      <span className="hint">{entry.equipped ? 'Equipado' : 'Não equipado'} · {entry.attuned ? 'Sintonizado' : 'Não sintonizado'}</span>
      {saveApproved && <span className="hint">Bônus de salvaguarda autorizado (quando ativo).</span>}
      {approved && <span className="hint">Defesa adicional autorizada (ativa conforme equipamento/sintonização).</span>}
      {onInspect && <button type="button" onClick={onInspect}>Abrir ficha do item</button>}
    </>}
    {(canUse || (isGm && editable)) && (mode === undefined
      ? <details onToggle={event => { setExpanded(event.currentTarget.open); }}><summary>Ações do item</summary>{actionControls}</details>
      : actionControls)}
    {show('instance') && editable && <form className="row" onSubmit={event => { event.preventDefault(); if (!busy && dirty && integer(quantity, 1, MAX_ITEM_QUANTITY)) void run({ kind: 'update', instanceId: entry.instanceId, quantity: Number(quantity), equipped, attuned }); }}>
      <label>Quantidade<input type="number" min={1} max={MAX_ITEM_QUANTITY} value={quantity} onChange={event => { setQuantity(event.target.value); }} /></label>
      <label className="check"><input type="checkbox" checked={equipped} onChange={event => { setEquipped(event.target.checked); }} />Equipado</label>
      <label className="check"><input type="checkbox" checked={attuned} onChange={event => { setAttuned(event.target.checked); }} />Sintonizado</label>
      <button type="submit" disabled={busy || !dirty || !integer(quantity, 1, MAX_ITEM_QUANTITY)}>Salvar</button>
      <button type="button" disabled={busy} className="danger" onClick={() => { if (window.confirm('Remover esta entrada?')) void run({ kind: 'remove', instanceId: entry.instanceId }); }}>Remover</button>
      {Object.hasOwn(CONTAINER_RULES, entry.itemId) && !entry.equipped && !entry.attuned && <button type="button" disabled={busy} onClick={() => void run({ kind: 'container.open', instanceId: entry.instanceId })}>Ativar recipiente</button>}
    </form>}
  </Root>;
}

function CurrencyEditor({ currency, run, busy }: { currency: Inventory['currency']; run: Run; busy: boolean }) {
  const [draft, setDraft] = useState(() => ({ ...currency }));
  const valid = Object.values(draft).every(value => Number.isSafeInteger(value) && value >= 0 && value <= MAX_COINS);
  return <form className="row" onSubmit={event => { event.preventDefault(); if (valid && !busy) void run({ kind: 'currency', currency: draft }); }}>
    {COINS.map(coin => <label key={coin}>{coin.toUpperCase()}<input type="number" min={0} max={MAX_COINS} value={draft[coin]} onChange={event => { setDraft(current => ({ ...current, [coin]: Number(event.target.value) })); }} /></label>)}
    <button type="submit" disabled={!valid || busy || COINS.every(coin => draft[coin] === currency[coin])}>Salvar moedas</button>
  </form>;
}

function Containers({ inventory, label, editable, busy, run, tokenId, scope, error }: {
  inventory: Inventory; label: (entry: InventoryEntry) => string; editable: boolean; busy: boolean; run: Run;
  tokenId: string; scope: { campaignId: string; playerId: string }; error: string | null;
}) {
  const containers = inventory.containers ?? [];
  const [source, setSource] = useState('');
  const [destination, setDestination] = useState('');
  const [instance, setInstance] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [coin, setCoin] = useState<(typeof COINS)[number]>('gp');
  const [coinQuantity, setCoinQuantity] = useState('1');
  const [moving, setMoving] = useState('');
  const [inspectingId, setInspectingId] = useState<string | null>(null);
  const inspecting = containers.find(c => c.shell.instanceId === inspectingId);
  const [parent, setParent] = useState('');
  const sourceStock = source === '' ? inventory : containers.find(c => c.shell.instanceId === source);
  const destinationValid = destination === '' || containers.some(c => c.shell.instanceId === destination);
  const available = (sourceStock?.items ?? []).filter(entry => !entry.equipped && !entry.attuned && !entry.pact);
  const selected = available.find(entry => entry.instanceId === instance);
  const canTransfer = editable && !busy && !!sourceStock && destinationValid && source !== destination;
  const moved = containers.find(c => c.shell.instanceId === moving);
  const parentValid = parent === '' || containers.some(c => c.shell.instanceId === parent && c.shell.instanceId !== moving);
  const nameOf = (id: string) => { const c = containers.find(c => c.shell.instanceId === id); return c ? label(c.shell) : id; };
  const options = (exclude?: string) => <><option value="">Inventário principal</option>{containers.filter(c => c.shell.instanceId !== exclude).map(c => <option key={c.shell.instanceId} value={c.shell.instanceId}>{label(c.shell)} · {c.shell.instanceId.slice(0, 8)}</option>)}</>;
  if (!containers.length) return null;
  return <section className="stack">
    <h4>Recipientes</h4>
    {containers.map(c => <div key={c.shell.instanceId} className="stack">
      <button type="button" className="link" onClick={() => { setInspectingId(c.shell.instanceId); }}>{label(c.shell)} · {c.shell.instanceId.slice(0, 8)}</button>
      <span className="hint">{c.parentId === null ? 'Inventário principal' : 'Dentro de ' + nameOf(c.parentId)}</span>
      <ul>{c.items.map(item => <li key={item.instanceId}>{label(item)} × {item.quantity}</li>)}</ul>
      <span className="hint">{COINS.map(coin => `${coin.toUpperCase()}: ${c.currency[coin]}`).join(' · ')}</span>
      {editable && <button type="button" disabled={busy || c.parentId !== null || c.items.length > 0 || Object.values(c.currency).some(n => n > 0) || containers.some(child => child.parentId === c.shell.instanceId)}
        onClick={() => void run({ kind: 'container.close', containerId: c.shell.instanceId })}>Desativar vazio</button>}
    </div>)}
    {inspecting && <ContainerInspector key={JSON.stringify([tokenId, inspecting.shell.instanceId])}
      scope={scope} inventory={inventory} sourceId={inspecting.shell.instanceId} editable={editable} busy={busy} error={error}
      onClose={() => { setInspectingId(null); }} onOpenContainer={id => { setInspectingId(id); }}
      onTransfer={data => { void run({ kind: 'container.transfer', ...data }); }}
      container={{
        id: JSON.stringify(['npc', tokenId, inspecting.shell.instanceId]), name: label(inspecting.shell),
        description: 'Capacidade e transferências verificadas pelo Host. Peso atual não disponível nesta ficha.',
        currency: inspecting.currency,
        weightlessContents: CONTAINER_RULES[inspecting.shell.itemId]?.weightless ?? false,
        items: [
          ...inspecting.items.map(item => ({ id: item.instanceId, name: label(item), quantity: item.quantity })),
          ...containers.filter(child => child.parentId === inspecting.shell.instanceId).map(child => ({
            id: child.shell.instanceId, name: label(child.shell) + ' (recipiente)', quantity: 1,
          })),
        ],
      }} />}
    {editable && <fieldset disabled={busy} className="stack">
      <legend>Organizar recipientes</legend>
      <div className="row"><label>Origem<select value={source} onChange={event => { setSource(event.target.value); setInstance(''); }}>{options()}</select></label>
      <label>Destino<select value={destination} onChange={event => { setDestination(event.target.value); }}>{options()}</select></label></div>
      <form className="row" onSubmit={event => { event.preventDefault(); if (canTransfer && selected && integer(quantity, 1, selected.quantity)) void run({ kind: 'container.transfer', instanceId: selected.instanceId, quantity: Number(quantity), expectedQuantity: selected.quantity, sourceId: locationId(source), destinationId: locationId(destination) }); }}>
        <label>Item<select value={instance} onChange={event => { setInstance(event.target.value); setQuantity('1'); }}><option value="">Selecionar…</option>{available.map(entry => <option key={entry.instanceId} value={entry.instanceId}>{label(entry)} × {entry.quantity}</option>)}</select></label>
        <label>Quantidade<input type="number" min={1} max={selected?.quantity ?? 1} value={quantity} onChange={event => { setQuantity(event.target.value); }} /></label>
        <button type="submit" disabled={!canTransfer || !selected || !integer(quantity, 1, selected.quantity)}>Transferir item</button>
      </form>
      <form className="row" onSubmit={event => { event.preventDefault(); if (canTransfer && integer(coinQuantity, 1, sourceStock.currency[coin])) void run({ kind: 'container.coins', sourceId: locationId(source), destinationId: locationId(destination), coin, quantity: Number(coinQuantity), expectedQuantity: sourceStock.currency[coin] }); }}>
        <label>Moeda<select value={coin} onChange={event => { const next = COINS.find(c => c === event.target.value); if (next) setCoin(next); }}>{COINS.map(c => <option key={c} value={c}>{c.toUpperCase()} ({sourceStock?.currency[c] ?? 0})</option>)}</select></label>
        <label>Quantidade<input type="number" min={1} value={coinQuantity} onChange={event => { setCoinQuantity(event.target.value); }} /></label>
        <button type="submit" disabled={!canTransfer || !sourceStock || !integer(coinQuantity, 1, sourceStock.currency[coin])}>Transferir moedas</button>
      </form>
      <form className="row" onSubmit={event => { event.preventDefault(); if (moved && parentValid && moved.parentId !== locationId(parent)) void run({ kind: 'container.move', containerId: moved.shell.instanceId, destinationId: locationId(parent) }); }}>
        <label>Recipiente<select value={moving} onChange={event => { setMoving(event.target.value); setParent(''); }}><option value="">Selecionar…</option>{containers.map(c => <option key={c.shell.instanceId} value={c.shell.instanceId}>{label(c.shell)} · {c.shell.instanceId.slice(0, 8)}</option>)}</select></label>
        <label>Novo pai<select value={parent} onChange={event => { setParent(event.target.value); }}>{options(moving)}</select></label>
        <button type="submit" disabled={!moved || !parentValid || moved.parentId === locationId(parent)}>Mover recipiente</button>
      </form>
    </fieldset>}
  </section>;
}

function ActorTransfers({ token, view, inventory, run, busy }: { token: Token; view: TableView; inventory: Inventory; run: Run; busy: boolean }) {
  const [peerKey, setPeerKey] = useState('');
  const [direction, setDirection] = useState<'deposit' | 'withdraw'>('withdraw');
  const [instance, setInstance] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [coin, setCoin] = useState<(typeof COINS)[number]>('gp');
  const [coinQuantity, setCoinQuantity] = useState('1');
  type Peer = Extract<Action, { kind: 'actor.transfer' }>['peer'];
  const peers: { key: string; name: string; peer: Peer; inventory: Inventory }[] = [
    ...Object.values(view.state.characters).filter(c => !c.form).map(c => ({
      key: 'character:' + c.id, name: c.name + ' (personagem)', peer: { kind: 'character' as const, characterId: c.id }, inventory: c.inventory,
    })),
    ...Object.values(view.state.tokens).filter(t => t.id !== token.id && t.characterId === null && t.monsterId !== null && t.summon === null && !t.form && !t.shift).map(t => ({
      key: 'npc:' + t.id, name: t.name + ' (NPC · ' + t.id.slice(0, 8) + ')', peer: { kind: 'npc' as const, tokenId: t.id, expectedRevision: t.npcInventory?.revision ?? 0 }, inventory: t.npcInventory?.inventory ?? empty(),
    })),
  ];
  const selectedPeer = peers.find(p => p.key === peerKey);
  const source = direction === 'withdraw' ? inventory : selectedPeer?.inventory;
  const entries = (source?.items ?? []).filter(entry => !entry.equipped && !entry.attuned && !entry.pact);
  const label = useInventoryLabels(entries);
  const selected = entries.find(entry => entry.instanceId === instance);
  return <details className="stack">
    <summary>Transferir entre atores (mestre)</summary>
    <p className="hint">Somente inventários principais. Desequipe e retire os itens de recipientes antes de transferir. O Host valida e atualiza os dois estoques juntos.</p>
    <label>Outro ator<select value={peerKey} disabled={busy} onChange={event => { setPeerKey(event.target.value); setInstance(''); setQuantity('1'); }}><option value="">Selecionar…</option>{peers.map(p => <option key={p.key} value={p.key}>{p.name}</option>)}</select></label>
    <label>Direção<select value={direction} disabled={busy} onChange={event => { setDirection(event.target.value === 'deposit' ? 'deposit' : 'withdraw'); setInstance(''); setQuantity('1'); }}><option value="withdraw">Este NPC → outro ator</option><option value="deposit">Outro ator → este NPC</option></select></label>
    <form className="row" onSubmit={event => {
      event.preventDefault();
      if (!busy && selectedPeer && selected && integer(quantity, 1, selected.quantity)) void run({ kind: 'actor.transfer', peer: selectedPeer.peer, direction, instanceId: selected.instanceId, quantity: Number(quantity), expectedQuantity: selected.quantity });
    }}>
      <label>Item<select value={instance} disabled={busy} onChange={event => { setInstance(event.target.value); setQuantity('1'); }}><option value="">Selecionar…</option>{entries.map(entry => <option key={entry.instanceId} value={entry.instanceId}>{label(entry)} × {entry.quantity}</option>)}</select></label>
      <label>Quantidade<input type="number" min={1} max={selected?.quantity ?? 1} value={quantity} onChange={event => { setQuantity(event.target.value); }} /></label>
      <button type="submit" disabled={busy || !selectedPeer || !selected || !integer(quantity, 1, selected.quantity)}>Transferir item</button>
    </form>
    <form className="row" onSubmit={event => {
      event.preventDefault();
      if (!busy && selectedPeer && source && integer(coinQuantity, 1, source.currency[coin])) void run({ kind: 'actor.coins', peer: selectedPeer.peer, direction, coin, quantity: Number(coinQuantity), expectedQuantity: source.currency[coin] });
    }}>
      <label>Moeda<select value={coin} onChange={event => { const next = COINS.find(c => c === event.target.value); if (next) setCoin(next); }}>{COINS.map(c => <option key={c} value={c}>{c.toUpperCase()} ({source?.currency[c] ?? 0})</option>)}</select></label>
      <label>Quantidade<input type="number" min={1} max={source?.currency[coin] ?? 1} value={coinQuantity} onChange={event => { setCoinQuantity(event.target.value); }} /></label>
      <button type="submit" disabled={busy || !selectedPeer || !source || !integer(coinQuantity, 1, source.currency[coin])}>Transferir moedas</button>
    </form>
  </details>;
}

function NpcItemInspector({ row, run, tokenId, revision, scope, error, onClose }: {
  row: Omit<ItemRowProps, 'run'>;
  run: Run;
  tokenId: string;
  revision: number;
  scope: { campaignId: string; playerId: string };
  error: string | null;
  onClose: () => void;
}) {
  const [catalog, setCatalog] = useState<ItemSummary | null | undefined>(undefined);
  const [lookupError, setLookupError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void window.vtt.searchItems('id:' + row.entry.itemId).then(result => {
      if (!alive) return;
      setCatalog(result.ok ? result.value.find(item => item.id === row.entry.itemId) ?? null : null);
      setLookupError(result.ok ? null : result.error.message);
    }, (cause: unknown) => {
      if (alive) { setCatalog(null); setLookupError(String(cause)); }
    });
    return () => { alive = false; };
  }, [row.entry.itemId]);
  const item = npcItemSheetData(tokenId, row.entry, row.name, catalog);
  type Activity = NonNullable<TidyItemSheetData['activities']>[number];
  const controls = (mode: string) => <div className="stack">
    {error && <p className="error" role="alert">{error}</p>}
    {lookupError && <p className="error" role="alert">{lookupError}</p>}
    {catalog === undefined ? <p className="hint">Consultando compêndio…</p> : <ItemRow
      key={JSON.stringify([revision, mode])} {...row} run={run} mode={mode} suppliedCatalog={catalog} onInspect={undefined} />}
  </div>;
  const extra = {
    instancePanel: controls('instance'),
    renderActivityControls: (activity: Activity) => row.canUse || (row.isGm && row.editable && (activity.id === 'attack' || activity.id === 'scroll')) ? controls(activity.id) : null,
  };
  return createPortal(<TidySettingsScope scope={scope}><TidyItemSheet item={item} canEdit={false} onClose={onClose} {...extra} /></TidySettingsScope>, document.body);
}

export function NpcInventoryPanel({ token, view }: { token: Token; view: TableView }) {
  const inventory = token.npcInventory?.inventory ?? empty();
  const revision = token.npcInventory?.revision ?? 0;
  const controlled = (view.info.role === 'gm' || token.ownerIds.includes(view.info.playerId)) && !token.form && !token.shift && token.summon === null;
  const editable = controlled && !view.state.combat;
  const canUse = controlled && !token.dead && token.hp !== null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [sort, setSort] = useState<'name' | 'quantity'>('name');
  const pending = useRef(false);
  const label = useInventoryLabels([...inventory.items, ...(inventory.containers ?? []).flatMap(c => [c.shell, ...c.items])]);
  const armorEntry = inventory.items.find(entry => entry.instanceId === token.npcInventory?.armorLoadout?.armorId);
  const shieldEntry = inventory.items.find(entry => entry.instanceId === token.npcInventory?.armorLoadout?.shieldId);
  const rows = inventory.items.filter(entry => label(entry).toLocaleLowerCase('pt-BR').includes(search.trim().toLocaleLowerCase('pt-BR')))
    .sort((a, b) => (sort === 'quantity' ? b.quantity - a.quantity : 0) || label(a).localeCompare(label(b), 'pt-BR') || a.instanceId.localeCompare(b.instanceId));
  const targets = Object.values(view.state.tokens).filter(target => target.id !== token.id && target.mapId === token.mapId && (view.info.role === 'gm' || !target.hidden));
  const run: Run = async action => {
    if ((action.kind === 'use.heal' || action.kind === 'weapon.attack' || action.kind === 'item.cast' || action.kind === 'scroll.read' ? !canUse : action.kind === 'item.charges' ? view.info.role !== 'gm' || !controlled : !editable) || pending.current) return false;
    pending.current = true; setBusy(true); setError(null);
    try {
      const result = await window.vtt.sendIntent({ kind: 'npc.inventory', data: { tokenId: token.id, expectedRevision: revision, action } });
      const message = !result.ok ? result.error.message : result.value.status === 'rejected' ? result.value.message : result.value.status === 'pending_gm' ? 'Ação pendente do mestre' : null;
      setError(message); return message === null;
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); return false; }
    finally { pending.current = false; setBusy(false); }
  };
  const rowProps = (entry: InventoryEntry): Omit<ItemRowProps, 'run'> => ({
    entry, name: label(entry), editable, canUse, isGm: view.info.role === 'gm',
    approved: token.npcInventory?.defensiveItemIds?.includes(entry.instanceId) ?? false,
    saveApproved: token.npcInventory?.saveItemIds?.includes(entry.instanceId) ?? false,
    proficient: token.npcInventory?.weaponProficientIds?.includes(entry.instanceId) ?? false,
    loadout: token.npcInventory?.armorLoadout,
    scrollPermission: token.npcInventory?.scrollPermissions?.find(row => row.instanceId === entry.instanceId),
    targets, busy,
  });
  const inspected = controlled ? inventory.items.find(entry => entry.instanceId === inspectedId) : undefined;
  return <section className="stack">
    <h3>Inventário da instância</h3>
    <p className="hint">Itens persistentes deste NPC, separados do equipamento do bloco. O mestre pode autorizar acessórios defensivos adicionais; a CA e as defesas efetivas são usadas pelo Host em combate. O bloco publicado e seus ataques não são alterados. Equipamento do bloco não é convertido automaticamente.</p>
    <section className="stack">
      <h4>Armadura e escudo</h4>
      {token.npcInventory?.armorLoadout ? <>
        <p>CA calculada pelo equipamento: {armorEntry ? label(armorEntry) : 'Sem armadura'} {shieldEntry ? '+ ' + label(shieldEntry) : '· sem escudo'}.</p>
        <p className="hint">A CA publicada não se soma. Deslocamento gasto, conjuração do bloco e mãos livres são adjudicados pelo mestre.</p>
        {editable && view.info.role === 'gm' && token.npcInventory.armorLoadout.armorId && <label><input type="checkbox" disabled={busy} checked={token.npcInventory.armorLoadout.armorTrained !== false} onChange={event => { const loadout = token.npcInventory?.armorLoadout; if (loadout) void run({ kind: 'armor.select', loadout: { ...loadout, armorTrained: event.target.checked } }); }} />Treinado com armadura</label>}
        {editable && view.info.role === 'gm' && token.npcInventory.armorLoadout.shieldId && <label><input type="checkbox" disabled={busy} checked={token.npcInventory.armorLoadout.shieldTrained !== false} onChange={event => { const loadout = token.npcInventory?.armorLoadout; if (loadout) void run({ kind: 'armor.select', loadout: { ...loadout, shieldTrained: event.target.checked } }); }} />Treinado com escudo</label>}
        {editable && view.info.role === 'gm' && <button type="button" disabled={busy} onClick={() => void run({ kind: 'armor.select', loadout: null })}>Restaurar CA do bloco</button>}
      </> : <>
        <p>Usando CA do bloco original.</p>
        {editable && view.info.role === 'gm' && <button type="button" disabled={busy} onClick={() => { if (window.confirm('Substituir a CA do bloco por 10 + DES, sem armadura nem escudo?')) void run({ kind: 'armor.select', loadout: { armorId: null, shieldId: null } }); }}>Usar CA sem armadura</button>}
      </>}
    </section>
    {!editable && <p className="hint">Organize fora de combate e transformação.</p>}
    {error && <p role="alert" className="error">{error}</p>}
    <div className="row"><input type="search" aria-label="Buscar inventário" value={search} onChange={event => { setSearch(event.target.value); }} />
      <select aria-label="Ordenar inventário" value={sort} onChange={event => { setSort(event.target.value === 'quantity' ? 'quantity' : 'name'); }}><option value="name">Nome</option><option value="quantity">Quantidade</option></select></div>
    {rows.length === 0 && <p className="hint">{inventory.items.length ? 'Nenhum item encontrado.' : 'Inventário principal vazio.'}</p>}
    <ul>{rows.map(entry => <ItemRow key={JSON.stringify([revision, entry.instanceId])} {...rowProps(entry)} run={run} onInspect={() => { setInspectedId(entry.instanceId); }} />)}</ul>
    {inspected && <NpcItemInspector key={JSON.stringify([token.id, inspected.instanceId, inspected.itemId, inspected.variantId, inspected.baseItemId, inspected.spellId])}
      row={rowProps(inspected)} run={run} tokenId={token.id} revision={revision} scope={{ campaignId: view.state.campaign.id, playerId: view.info.playerId }}
      error={error} onClose={() => { setInspectedId(null); }} />}
    {editable && <><CatalogPicker run={run} busy={busy} /><CurrencyEditor key={revision} currency={inventory.currency} run={run} busy={busy} /></>}
    {!editable && <p>{COINS.map(c => `${c.toUpperCase()}: ${inventory.currency[c]}`).join(' · ')}</p>}
    <Containers key={token.id} inventory={inventory} label={label} editable={editable} busy={busy} run={run}
      tokenId={token.id} scope={{ campaignId: view.state.campaign.id, playerId: view.info.playerId }} error={error} />
    {editable && view.info.role === 'gm' && <ActorTransfers token={token} view={view} inventory={inventory} run={run} busy={busy} />}
  </section>;
}
