import { confirmThen } from '../store/confirm';
import { formatTravelSpeed, formatWeightNumber, useMeasurements, weightUnitLabel } from '../store/measurements';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TidyVehicleSheet, type TidyVehicleSheetData } from '../tidy';
import type { TableView } from '../../../shared/ipc';
import { MAX_REGISTERED_VEHICLES, type Intent, type RegisteredVehicle } from '../../../shared/protocol';
import { SidebarSection } from './SidebarSection';
import { StockIdentification } from './InventoryIdentificationControls';
import { useInventoryLabels } from './inventory-labels';
import { vehicleOccupantRoleIntent } from './tidy-vehicle-role';

const COINS = ['cp', 'sp', 'ep', 'gp', 'pp'] as const;
type Coin = typeof COINS[number];
const positive = (raw: string) => /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw)) && Number(raw) > 0 ? Number(raw) : 0;

function useVehicleAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  async function run(intent: Intent): Promise<string | null> {
    if (pending.current) return 'Ação em andamento';
    pending.current = true; setBusy(true); setError(null);
    try {
      const result = await window.vtt.sendIntent(intent);
      const message = !result.ok ? result.error.message : result.value.status === 'rejected' ? result.value.message : null;
      setError(message); return message;
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : String(failure);
      setError(message); return message;
    } finally { pending.current = false; setBusy(false); }
  }
  return { busy, error, run };
}

export function RegisteredVehicles({ view, onOpen }: { view: TableView; onOpen: (id: string) => void }) {
  const vehicles = Object.values(view.state.vehicles ?? {});
  const gm = view.info.role === 'gm';
  const [catalog, setCatalog] = useState<readonly { id: string; name: string; mph: number }[]>([]);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [model, setModel] = useState('');
  const [name, setName] = useState('');
  const { busy, error, run } = useVehicleAction();
  useEffect(() => {
    if (!gm) return;
    let active = true;
    void window.vtt.vessels().then((r) => {
      if (!active) return;
      if (r.ok) setCatalog(r.value);
      else setCatalogError(r.error.message);
    }, (failure: unknown) => { if (active) setCatalogError(String(failure)); });
    return () => { active = false; };
  }, [gm]);
  return <SidebarSection defaultOpen={false} id="registered-vehicles" title="Veículos" badge={<span className="tag">{vehicles.length}</span>}>
    <ul>{vehicles.map((v) => <li key={v.id}><button type="button" className="link" onClick={() => { onOpen(v.id); }}>{v.name} · {v.hp}/{v.hpMax} PV</button></li>)}</ul>
    {gm && vehicles.length < MAX_REGISTERED_VEHICLES && <form className="stack" onSubmit={(e) => {
      e.preventDefault();
      if (!name.trim() || !catalog.some((v) => v.id === model)) return;
      void run({ kind: 'vehicle.create', data: { name: name.trim(), itemId: model } }).then((message) => { if (message === null) setName(''); });
    }}>
      <label>Modelo<select value={model} onChange={(e) => { setModel(e.target.value); }} required><option value="">Selecionar…</option>
        {catalog.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.mph} mph)</option>)}</select></label>
      <label>Nome<input value={name} maxLength={100} required onChange={(e) => { setName(e.target.value); }} /></label>
      <button type="submit" disabled={busy || !model || !name.trim()}>Cadastrar veículo</button>
    </form>}
    {(error || catalogError) && <p role="alert" className="error">{error ?? catalogError}</p>}
  </SidebarSection>;
}

type Action = ReturnType<typeof useVehicleAction>;
type PanelProps = { vehicle: RegisteredVehicle; view: TableView; action: Action; unlocked: boolean };

type VehicleDraft = Pick<RegisteredVehicle, 'name' | 'description' | 'occupants' | 'hiredCrew' | 'revision'>;

function VehicleDetails({ vehicle, view, action, unlocked }: PanelProps) {
  const { busy, error, run } = action;
  const [storedDraft, storeDraft] = useState<VehicleDraft | null>(null);
  const draft = storedDraft ?? { name: vehicle.name, description: vehicle.description, occupants: vehicle.occupants, hiredCrew: vehicle.hiredCrew, revision: vehicle.revision };
  const setDraft = (update: (draft: VehicleDraft) => VehicleDraft) => { storeDraft((previous) => update(previous ?? { name: vehicle.name, description: vehicle.description, occupants: vehicle.occupants, hiredCrew: vehicle.hiredCrew, revision: vehicle.revision })); };
  const conflict = draft.revision !== vehicle.revision;
  const [hpKind, setHpKind] = useState<'damage' | 'repair'>('damage');
  const [amount, setAmount] = useState('1');
  const [newId, setNewId] = useState('');
  const patch = (id: string, changes: Partial<RegisteredVehicle['occupants'][number]>) => { setDraft((d) => ({ ...d, occupants: d.occupants.map((o) => o.characterId === id ? { ...o, ...changes } : o) })); };
  const candidates = Object.values(view.state.characters).filter((c) => !draft.occupants.some((o) => o.characterId === c.id) && !Object.values(view.state.vehicles ?? {}).some((v) => v.id !== vehicle.id && v.occupants.some((o) => o.characterId === c.id)));
  const base = { vehicleId: vehicle.id, expectedRevision: vehicle.revision };
  const reset = () => { storeDraft(null); };
  return <div className="stack">
    {error && <p role="alert" className="error">{error}</p>}
    <form className="row" onSubmit={(e) => { e.preventDefault(); if (positive(amount)) void run({ kind: 'vehicle.hp', data: { ...base, kind: hpKind, amount: positive(amount) } }); }}>
      <label>Casco<select value={hpKind} onChange={(e) => { setHpKind(e.target.value === 'repair' ? 'repair' : 'damage'); }}><option value="damage">Dano</option><option value="repair">Reparo</option></select></label>
      <label>PV<input type="number" min={1} max={100000} step={1} value={amount} onChange={(e) => { setAmount(e.target.value); }} /></label>
      <button type="submit" disabled={busy || !positive(amount)}>Aplicar</button>
    </form>
    <div hidden={!unlocked}>
    <form className="stack" onSubmit={(e) => {
      e.preventDefault();
      if (conflict || !draft.name.trim()) return;
      const { revision, ...details } = draft;
      void run({ kind: 'vehicle.update', data: { vehicleId: vehicle.id, expectedRevision: revision, ...details, name: details.name.trim() } }).then((failure) => { if (failure === null) storeDraft(null); });
    }}>
      <h3>Cadastro e ocupantes</h3>
      {conflict && <p role="alert">Veículo atualizado. <button type="button" onClick={reset}>Carregar versão atual</button></p>}
      <fieldset disabled={busy || conflict}>
        <label>Nome<input value={draft.name} required maxLength={100} onChange={(e) => { setDraft((d) => ({ ...d, name: e.target.value })); }} /></label>
        <label>Descrição<textarea rows={3} value={draft.description} maxLength={4000} onChange={(e) => { setDraft((d) => ({ ...d, description: e.target.value })); }} /></label>
        <label>Tripulantes contratados<input type="number" min={0} max={1000} step={1} value={draft.hiredCrew} onChange={(e) => { setDraft((d) => ({ ...d, hiredCrew: Number(e.target.value) })); }} /></label>
        {draft.occupants.map((o) => <div key={o.characterId} className="row">
          <strong>{view.state.characters[o.characterId]?.name ?? o.characterId}</strong>
          <select aria-label="Função" value={o.role} onChange={(e) => { patch(o.characterId, { role: e.target.value === 'crew' ? 'crew' : 'passenger' }); }}>
            <option value="crew">Tripulante</option><option value="passenger">Passageiro</option>
          </select>
          <input aria-label="Estação" value={o.station} maxLength={100} placeholder="Estação" onChange={(e) => { patch(o.characterId, { station: e.target.value }); }} />
          <button type="button" onClick={() => { setDraft((d) => ({ ...d, occupants: d.occupants.filter((p) => p.characterId !== o.characterId) })); }}>Retirar</button>
        </div>)}
        <div className="row"><select aria-label="Adicionar ocupante" value={newId} onChange={(e) => { setNewId(e.target.value); }}><option value="">Personagem…</option>{candidates.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <button type="button" disabled={!candidates.some((c) => c.id === newId) || draft.occupants.length >= 50} onClick={() => {
            setDraft((d) => ({ ...d, occupants: [...d.occupants, { characterId: newId, role: 'passenger', station: '' }] })); setNewId('');
          }}>Adicionar</button></div>
      </fieldset>
      <div className="row"><button type="submit" disabled={busy || conflict || !draft.name.trim()}>Salvar veículo</button><button type="button" onClick={reset}>Descartar alterações</button>
        <button type="button" disabled={busy || vehicle.occupants.length > 0 || vehicle.hiredCrew > 0 || vehicle.cargo.items.length > 0 || Object.values(vehicle.cargo.currency).some((n) => n > 0) || view.state.travel?.vehicleId === vehicle.id}
          onClick={() => { confirmThen({ title: 'Excluir veículo vazio?', action: 'Excluir', danger: true }, () => void run({ kind: 'vehicle.remove', data: base })); }}>Excluir</button></div>
    </form>
    </div>
  </div>;
}

function VehicleCargo({ vehicle, view, action, unlocked }: PanelProps) {
  const { busy, error, run } = action;
  const [characterId, setCharacterId] = useState('');
  const [direction, setDirection] = useState<'load' | 'unload'>('load');
  const [itemId, setItemId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [coin, setCoin] = useState<Coin>('gp');
  const [coinQuantity, setCoinQuantity] = useState('1');
  const character = vehicle.occupants.some((o) => o.characterId === characterId) ? view.state.characters[characterId] : undefined;
  const source = direction === 'load' ? character?.inventory : vehicle.cargo;
  const labelItem = useInventoryLabels(source?.items ?? [], true);
  const items = (source?.items ?? []).filter((e) => !e.equipped && !e.attuned && !e.pact);
  const { weight: weightUnit } = useMeasurements();
  const unit = weightUnitLabel(weightUnit);
  const selected = items.find((e) => e.instanceId === itemId);
  const editable = !!character && !view.state.combat && !character.form && !busy;
  const base = { vehicleId: vehicle.id, expectedRevision: vehicle.revision, characterId, direction };
  return <section className="stack">
    {error && <p role="alert" className="error">{error}</p>}
    {unlocked && <StockIdentification holder={{ kind: 'vehicle', id: vehicle.id, revision: vehicle.revision }} entries={vehicle.cargo.items} disabled={busy}/>}
    <h3>Transferências de carga</h3>
    <p className="hint">Carga: {formatWeightNumber(vehicle.cargoWeight, weightUnit, 3)}{vehicle.cargoUnknown ? '+' : ''} / {formatWeightNumber(vehicle.cargoTons * 2000, weightUnit, 3)} {unit}. Apenas inventário principal dos ocupantes.</p>
    <p className="hint">Moedas: {COINS.map((c) => `${vehicle.cargo.currency[c]} ${c.toUpperCase()}`).join(' · ')}</p>
    <div className="row"><label>Ocupante<select value={characterId} onChange={(e) => { setCharacterId(e.target.value); setItemId(''); }}><option value="">Selecionar…</option>
      {vehicle.occupants.map((o) => <option key={o.characterId} value={o.characterId}>{view.state.characters[o.characterId]?.name ?? o.characterId}</option>)}</select></label>
      <label>Direção<select value={direction} onChange={(e) => { setDirection(e.target.value === 'unload' ? 'unload' : 'load'); setItemId(''); }}><option value="load">Embarcar</option><option value="unload">Desembarcar</option></select></label></div>
    <form className="row" onSubmit={(e) => { e.preventDefault(); const n = positive(quantity); if (editable && selected && n && n <= selected.quantity) void run({ kind: 'vehicle.transfer', data: { ...base, instanceId: selected.instanceId, quantity: n, expectedQuantity: selected.quantity } }); }}>
      <label>Item<select value={itemId} onChange={(e) => { setItemId(e.target.value); setQuantity('1'); }}><option value="">Selecionar…</option>{items.map((entry) => <option key={entry.instanceId} value={entry.instanceId}>{labelItem(entry)} × {entry.quantity}</option>)}</select></label>
      <label>Quantidade<input type="number" min={1} max={selected?.quantity ?? 1} value={quantity} onChange={(e) => { setQuantity(e.target.value); }} /></label>
      <button type="submit" disabled={!editable || !selected || !positive(quantity) || positive(quantity) > selected.quantity}>Transferir item</button>
    </form>
    <form className="row" onSubmit={(e) => { e.preventDefault(); const n = positive(coinQuantity); if (editable && source && n && n <= source.currency[coin]) void run({ kind: 'vehicle.coins', data: { ...base, coin, quantity: n, expectedQuantity: source.currency[coin] } }); }}>
      <label>Moeda<select value={coin} onChange={(e) => { const next = COINS.find((c) => c === e.target.value); if (next) setCoin(next); }}>{COINS.map((c) => <option key={c} value={c}>{c.toUpperCase()} ({source?.currency[c] ?? 0})</option>)}</select></label>
      <label>Quantidade<input type="number" min={1} max={source?.currency[coin] ?? 1} value={coinQuantity} onChange={(e) => { setCoinQuantity(e.target.value); }} /></label>
      <button type="submit" disabled={!editable || !source || !positive(coinQuantity) || positive(coinQuantity) > source.currency[coin]}>Transferir moedas</button>
    </form>
  </section>;
}

export function TidyVehicleSheetHost({ vehicle, view, onClose }: { vehicle: RegisteredVehicle; view: TableView; onClose: () => void }) {
  const { travel: travelUnit } = useMeasurements();
  const gm = view.info.role === 'gm';
  const action = useVehicleAction();
  const latest = useRef({ view, action });
  useLayoutEffect(() => { latest.current = { view, action }; }, [view, action]);
  const switchMemberRole = (characterId: string) => {
    const current = latest.current;
    if (current.action.busy || !current.view.state.characters[characterId]) return;
    const intent = vehicleOccupantRoleIntent(vehicle, current.view.state.vehicles?.[vehicle.id], current.view.info.role, characterId);
    if (intent) void current.action.run(intent);
  };
  const crew = vehicle.occupants.filter((o) => o.role === 'crew').length + vehicle.hiredCrew;
  const linked = view.state.travel?.vehicleId === vehicle.id;
  const ready = vehicle.hp > 0 && crew >= vehicle.crewRequired && vehicle.cargoUnknown === 0 && vehicle.cargoWeight <= vehicle.cargoTons * 2000;
  const labelItem = useInventoryLabels(vehicle.cargo.items, gm);
  const data: TidyVehicleSheetData = {
    id: vehicle.id, name: vehicle.name, vehicleType: vehicle.typeName,
    ac: vehicle.ac, hp: { value: vehicle.hp, max: vehicle.hpMax },
    speed: formatTravelSpeed(vehicle.speedMph, travelUnit), description: vehicle.description,
    ...(vehicle.damageThreshold === undefined ? {} : { damageThreshold: vehicle.damageThreshold }),
    cargoCapacity: { value: vehicle.cargoWeight, max: vehicle.cargoTons * 2000, units: 'lb' },
    crewCapacity: vehicle.crewRequired, passengerCapacity: vehicle.passengerCapacity,
    crewAndPassengers: vehicle.occupants.flatMap((o) => {
      const c = view.state.characters[o.characterId];
      return c ? [{ id: c.id, name: c.name, role: o.role, ...(o.station ? { station: o.station } : {}) }] : [];
    }),
    cargo: vehicle.cargo.items.map((e) => ({ id: e.instanceId, name: labelItem(e), quantity: e.quantity, ...((gm || e.identification?.identified !== false) && e.appearance?.artwork ? { image: `vtt-asset://${e.appearance.artwork}` } : {}) })),
  };
  const extra = {
    hiredCrew: vehicle.hiredCrew, supportsEffects: false,
    onSwitchMemberRole: gm && !action.busy ? switchMemberRole : undefined,
    statusPanel: <div className="stack"><p>CA {vehicle.ac} · Tripulação: {crew}/{vehicle.crewRequired} mínimo · {ready ? 'Condições básicas de viagem atendidas' : 'Veículo indisponível para viagem'}</p>
      <p>{linked ? 'Vinculado à viagem atual.' : 'Selecione este veículo no painel Viagem para vinculá-lo.'}</p></div>,
    crewPanel: gm ? (unlocked: boolean) => <VehicleDetails vehicle={vehicle} view={view} action={action} unlocked={unlocked} /> : undefined,
    cargoPanel: gm ? (unlocked: boolean) => <VehicleCargo vehicle={vehicle} view={view} action={action} unlocked={unlocked} /> : <p>Moedas: {COINS.map((c) => `${vehicle.cargo.currency[c]} ${c.toUpperCase()}`).join(' · ')}</p>,
  };
  return <TidyVehicleSheet floating vehicle={data} isGm={gm} onClose={onClose} {...extra} />;
}
