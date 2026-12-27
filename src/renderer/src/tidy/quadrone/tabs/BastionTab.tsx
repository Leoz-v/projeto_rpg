import { confirmThen } from '../../../store/confirm';
import { useTabPanelAttributes } from '../components/TidyPersistentTab';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { buildFacilityContextMenu } from '../context-menu/builders';
import { useTidySetting } from '../settings/store';
import { TidyItemSheet } from '../sheets/TidyItemSheet';
import { TidyTooltip } from '../tooltips/TooltipPortal';
import { facilityItem, facilityOperational, FACILITY_ORDER as ORDER, FACILITY_SIZE as SIZE } from './bastion-facility-presentation';
import { BASTION_ORDERS, type BastionFacilityDetails, type BastionFacilityRecord, type BastionRecord, type ProjetoRpgIntent } from '../host-api';
import type { TidyCharacterContext, TidyTheme } from '../types';
import { BastionCatalogPanel, describeReward } from './BastionCatalogPanel';

/** Compatibility type for extensions that imported the former local-only model. */
export interface BastionFacility extends BastionFacilityDetails { id: string; order: string }
type Mutation = Extract<ProjetoRpgIntent, { kind: 'bastion.template.create' | 'bastion.template.update' | 'bastion.template.remove' | 'bastion.build.template' | 'bastion.create' | 'bastion.update' | 'bastion.remove' | 'bastion.build' | 'bastion.facility.update' | 'bastion.facility.remove' | 'bastion.order' | 'bastion.turn' }>;
type Run = (intent: Mutation) => Promise<boolean>;
const fresh = (): BastionFacilityDetails => ({ name: '', kind: 'special', size: 'roomy', hirelings: 0, defenders: 0, disabled: false, notes: '' });
const integer = (n: number, max: number) => Number.isSafeInteger(n) && n >= 0 && n <= max;
const valid = (d: BastionFacilityDetails) => !!d.name.trim() && d.name.length<=100 && d.notes.length<=2000 && integer(d.hirelings, 100) && integer(d.defenders, 100);
const baseOf = (b: BastionRecord) => ({ bastionId: b.id, expectedRevision: b.revision });
const fieldsOf = (f: BastionFacilityRecord): BastionFacilityDetails => ({ name: f.name, kind: f.kind, size: f.size, hirelings: f.hirelings, defenders: f.defenders, disabled: f.disabled, notes: f.notes });

function FacilityFields({ value, change, fixedType = false, underConstruction = false, omitName = false, omitNotes = false }: { value: BastionFacilityDetails; change: (value: BastionFacilityDetails) => void; fixedType?: boolean; underConstruction?: boolean; omitName?: boolean; omitNotes?: boolean }) {
  const update = (patch: Partial<BastionFacilityDetails>) => change({ ...value, ...patch });
  return <div className="flexcol" style={{ gap: '0.4rem' }}>
    {!omitName && <label>Nome<input required maxLength={100} value={value.name} onChange={(e) => update({ name: e.target.value })} /></label>}
    <div className="flexrow">
      <label>Tipo<select disabled={fixedType} value={value.kind} onChange={(e) => update({ kind: e.target.value === 'basic' ? 'basic' : 'special' })}><option value="basic">Básica</option><option value="special">Especial</option></select></label>
      <label>Tamanho<select disabled={fixedType} value={value.size} onChange={(e) => { const size = e.target.value; if (size === 'cramped' || size === 'roomy' || size === 'vast') update({ size }); }}><option value="cramped">Apertada</option><option value="roomy">Espaçosa</option><option value="vast">Vasta</option></select></label>
    </div>
    <div className="flexrow">
      <label>Ajudantes<input type="number" min={0} max={100} step={1} disabled={underConstruction} value={value.hirelings} onChange={(e) => update({ hirelings: Number(e.target.value) })} /></label>
      <label>Defensores<input type="number" min={0} max={100} step={1} disabled={underConstruction} value={value.defenders} onChange={(e) => update({ defenders: Number(e.target.value) })} /></label>
      <label><input type="checkbox" checked={value.disabled} onChange={(e) => update({ disabled: e.target.checked })} /> Desativada</label>
    </div>
    {!omitNotes && <label>Notas<textarea rows={3} maxLength={2000} value={value.notes} onChange={(e) => update({ notes: e.target.value })} /></label>}
  </div>;
}

function FacilityRow({ bastion, facility, gm, canOrder, busy, run, onOpen, theme }: { bastion: BastionRecord; facility: BastionFacilityRecord; gm: boolean; canOrder: boolean; busy: boolean; run: Run; onOpen: () => void; theme: TidyTheme }) {
  const [draft, setDraft] = useState<{ revision: number; details: BastionFacilityDetails } | null>(null);
  const { openMenu } = useTidyContextMenu();
  const [menusEnabled] = useTidySetting('useContextMenu');
  const conflict = draft !== null && draft.revision !== bastion.revision;
  const canOrderRow = canOrder && facility.kind === 'special';
  const canMenu = menusEnabled && !busy && (gm || canOrderRow);
  const removeFacility = () => {
    confirmThen({ title: 'Remover a instalação sem reembolso?', action: 'Remover', danger: true }, () => void run({ kind: 'bastion.facility.remove', data: { ...baseOf(bastion), facilityId: facility.id } }));
  };
  return <section className="tidy5e-embedded-panel flexcol" style={{ gap: '0.4rem' }} onContextMenu={canMenu ? (event) => {
    const items = buildFacilityContextMenu({
      canEdit: gm || canOrderRow,
      disabled: facility.disabled,
      ...(canOrderRow ? { onIssueOrder: onOpen } : {}),
      ...(gm && draft === null ? { onToggleDisabled: () => void run({ kind: 'bastion.facility.update', data: { ...baseOf(bastion), facilityId: facility.id, ...fieldsOf(facility), disabled: !facility.disabled } }) } : {}),
      ...(gm && facility.order === null && draft === null ? { onDelete: removeFacility } : {}),
    });
    if (items.length > 0) openMenu(event, items, theme);
  } : undefined}>
    <strong><button type="button" className="unbutton cell-name font-label-medium" aria-label={`Abrir ficha de instalação: ${facility.name}`} onClick={onOpen}>{facility.name}</button> · {facility.kind === 'basic' ? 'Básica' : 'Especial'} · {SIZE[facility.size]}</strong>
    <span className="color-text-lighter">{facility.daysRemaining > 0 ? `Em construção: ${facility.daysRemaining} dia(s)` : facility.disabled ? 'Desativada' : 'Concluída'} · Custo: {facility.costGp} PO · Ajudantes: {facility.hirelings} · Defensores: {facility.defenders}</span>
    {facility.template && <p className="color-text-lighter">Modelo: {facility.template.name} (rev. {facility.template.revision}) · {describeReward(facility.template.reward)} · Custo por ordem: {facility.template.orderCostGp} PO</p>}
    {facility.notes && <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{facility.notes}</p>}
    {facility.kind === 'special' && <FacilityOrder bastion={bastion} facility={facility} canOrder={canOrder} busy={busy} run={run} />}

    {gm && <div className="flexrow">
      <button type="button" disabled={busy || draft !== null} onClick={() => setDraft({ revision: bastion.revision, details: fieldsOf(facility) })}>Editar pessoal e notas</button>
      <button type="button" disabled={busy || facility.order !== null || draft !== null} onClick={removeFacility}>Remover</button>
    </div>}
    {gm && draft && <form onSubmit={(e) => {
      e.preventDefault();
      if (busy || conflict || !valid(draft.details)) return;
      void run({ kind: 'bastion.facility.update', data: { bastionId: bastion.id, expectedRevision: draft.revision, facilityId: facility.id, ...draft.details } }).then((ok) => { if (ok) setDraft(null); });
    }}>
      {conflict && <p role="alert">Bastião alterado. Descarte o rascunho para editar a versão atual.</p>}
      <fieldset disabled={busy || conflict}><FacilityFields value={draft.details} change={(details) => setDraft({ ...draft, details })} fixedType underConstruction={facility.daysRemaining > 0} /></fieldset>
      <button type="submit" disabled={busy || conflict || !valid(draft.details)}>Salvar</button>
      <button type="button" disabled={busy} onClick={() => setDraft(null)}>Descartar</button>
    </form>}
  </section>;
}

function FacilityOrder({bastion, facility, canOrder, busy, run}: {bastion: BastionRecord; facility: BastionFacilityRecord; canOrder: boolean; busy: boolean; run: Run}) {
  const operational = facilityOperational(facility);
  if (facility.kind !== 'special') return <p>Instalações básicas não recebem ordens.</p>;
  return <div className="flexcol">
    <TidyTooltip content="A instalação precisa estar concluída, ativa e ter os ajudantes exigidos. Uma ordem pendente pode ser cancelada." accessibleDescription="Requisitos para executar uma ordem" focusable><span>{operational ? 'Pronta para receber ordens' : 'Indisponível para nova ordem'}</span></TidyTooltip>
    <label>Ordem<select aria-label={`Ordem de ${facility.name}`} disabled={!canOrder || busy || (!operational && facility.order === null)} value={facility.order ?? ''} onChange={(e) => {
      const order = BASTION_ORDERS.find(entry => entry === e.target.value) ?? null;
      if (order !== null && !operational) return;
      void run({kind:'bastion.order',data:{...baseOf(bastion),facilityId:facility.id,order}});
    }}><option value="">Sem ordem</option>{BASTION_ORDERS.filter(order => !facility.template || facility.template.order === order).map(order => <option key={order} value={order}>{ORDER[order]}</option>)}</select></label>
    {facility.template && <p>{describeReward(facility.template.reward)} · Custo por ordem: {facility.template.orderCostGp} PO</p>}
  </div>;
}

function FacilitySheet({ bastion, facility, canAdminister, canOrder, busy, run, characterId, error, onClose }: {
  bastion: BastionRecord; facility: BastionFacilityRecord; canAdminister: boolean; canOrder: boolean; busy: boolean; run: Run; characterId: string; error: string|null; onClose: () => void;
}) {
  const [stored,setStored] = useState<{revision:number; details:BastionFacilityDetails}|null>(null);
  const draft = stored ?? {revision:bastion.revision,details:fieldsOf(facility)};
  const conflict = draft.revision !== bastion.revision;
  const blocked = busy || conflict;
  const update = (patch: Partial<BastionFacilityDetails>) => setStored({revision:draft.revision,details:{...draft.details,...patch}});
  const close = () => {
    if (busy) return;
    if (stored) confirmThen({title:'Descartar alterações da instalação?',action:'Descartar',danger:true},onClose);
    else onClose();
  };
  const save = () => {
    if (!canAdminister || !stored || blocked || !valid(draft.details)) return;
    void run({kind:'bastion.facility.update',data:{bastionId:bastion.id,expectedRevision:draft.revision,facilityId:facility.id,...draft.details}}).then(ok => {if(ok)setStored(null);});
  };
  const order = <>{error&&<p role="alert">{error}</p>}<FacilityOrder bastion={bastion} facility={facility} canOrder={canOrder&&!stored} busy={busy} run={run}/></>;
  const controls = stored ? <div className="flexrow">
    {error&&<p role="alert">{error}</p>}
    {conflict && <p role="alert">Bastião alterado. Descarte o rascunho.</p>}
    <button type="button" disabled={blocked||!valid(draft.details)} onClick={save}>Salvar instalação</button>
    <button type="button" disabled={busy} onClick={()=>setStored(null)}>Descartar</button>
  </div> : null;
  const details = <fieldset disabled={blocked}><FacilityFields value={draft.details} change={details=>setStored({revision:draft.revision,details})} fixedType underConstruction={facility.daysRemaining>0} omitName omitNotes/></fieldset>;
  const description = <fieldset disabled={blocked}><label>Notas<textarea maxLength={2000} rows={8} value={draft.details.notes} onChange={e=>update({notes:e.target.value})}/></label></fieldset>;
  const item = facilityItem(facility);
  return <TidyItemSheet item={item} themeParent={{id:characterId,documentName:'Actor',type:'character'}} onClose={close} supportedTabs={['description','details','activities']}
    definitionPreview={{previews:{activities:order}}}
    {...(canAdminister ? {nativeDefinitionEditor:{label:'Editar instalação',disabled:blocked,name:draft.details.name,initiallyUnlocked:false,onNameChange:(name:string)=>update({name}),controls,panels:{description,details,activities:order},previews:{activities:order}}} : {})} />;
}

function BastionManagement({ bastion, ctx, busy, run }: { bastion: BastionRecord; ctx: TidyCharacterContext; busy: boolean; run: Run }) {
  const [details, setDetails] = useState<{ revision: number; name: string; description: string } | null>(null);
  const [build, setBuild] = useState(fresh);
  const [cost, setCost] = useState(0);
  const [days, setDays] = useState(0);
  const [turn, setTurn] = useState<{ revision: number; notes: string; results: Record<string, string> } | null>(null);
  const combat = ctx.view.state.combat !== null;
  const canAdminister = ctx.canEdit && ctx.unlocked && ctx.isGm;
  const pendingOrders = bastion.facilities.filter((f) => f.order !== null && !f.disabled && f.daysRemaining === 0);
  const manualOrders = pendingOrders.filter((f) => !f.template || f.template.reward.kind === 'manual');
  const automatedOrders = pendingOrders.filter((f) => f.template && f.template.reward.kind !== 'manual');
  const draft = details ?? { revision: bastion.revision, name: bastion.name, description: bastion.description };
  const conflict = draft.revision !== bastion.revision;
  const turnConflict = turn !== null && turn.revision !== bastion.revision;
  const canBuild = valid(build) && integer(cost, 1000000) && integer(days, 3650) && (days === 0 || (build.hirelings === 0 && build.defenders === 0));
  return <div className="flexcol" style={{ gap: '0.8rem' }}>
    {canAdminister && <><details className="tidy5e-embedded-panel"><summary>Cadastro do bastião</summary>
      <form className="flexcol" onSubmit={(e) => {
        e.preventDefault();
        if (!details || conflict || busy || !draft.name.trim()) return;
        void run({ kind: 'bastion.update', data: { bastionId: bastion.id, expectedRevision: draft.revision, name: draft.name.trim(), description: draft.description } }).then((ok) => { if (ok) setDetails(null); });
      }}>
        {conflict && <p role="alert">Bastião alterado. Descarte o rascunho.</p>}
        <fieldset disabled={busy || conflict}>
          <label>Nome<input required maxLength={100} value={draft.name} onChange={(e) => setDetails({ ...draft, name: e.target.value })} /></label>
          <label>Descrição<textarea maxLength={4000} rows={4} value={draft.description} onChange={(e) => setDetails({ ...draft, description: e.target.value })} /></label>
        </fieldset>
        <div className="flexrow"><button type="submit" disabled={busy || conflict || details === null || !draft.name.trim()}>Salvar</button><button type="button" disabled={busy || details === null} onClick={() => setDetails(null)}>Descartar</button>
        <button type="button" disabled={busy || bastion.facilities.length > 0 || details !== null} onClick={() => { confirmThen({ title: 'Excluir o bastião e seu histórico?', action: 'Excluir', danger: true }, () => void run({ kind: 'bastion.remove', data: baseOf(bastion) })); }}>Excluir bastião</button></div>
      </form>
    </details>
    {ctx.view.state.bastionCatalog !== undefined && <BastionCatalogPanel catalog={ctx.view.state.bastionCatalog} bastion={bastion} busy={busy} combat={combat} level={ctx.sheet.level} run={run} />}
    <details className="tidy5e-embedded-panel"><summary>Construção manual (exceção do mestre)</summary>
      <p className="color-text-lighter">O mestre define custo, duração e requisitos. O custo será debitado da bolsa principal do personagem. Use zero para uma instalação já existente.</p>
      <form className="flexcol" onSubmit={(e) => {
        e.preventDefault();
        if (!canBuild || busy || combat || bastion.facilities.length >= 24) return;
        confirmThen({ title: `Cadastrar instalação por ${cost} PO e ${days} dia(s)?`, action: 'Cadastrar' },
          () => void run({ kind: 'bastion.build', data: { ...baseOf(bastion), ...build, costGp: cost, days } }).then((ok) => { if (ok) { setBuild(fresh()); setCost(0); setDays(0); } }));
      }}>
        <fieldset disabled={busy || combat || bastion.facilities.length >= 24}>
          <div className="flexrow"><label>Custo (PO)<input type="number" min={0} max={1000000} step={1} value={cost} onChange={(e) => setCost(Number(e.target.value))} /></label>
            <label>Dias de obra<input type="number" min={0} max={3650} step={1} value={days} onChange={(e) => { const n = Number(e.target.value); setDays(n); if (n > 0) setBuild((p) => ({ ...p, hirelings: 0, defenders: 0 })); }} /></label></div>
          <FacilityFields value={build} change={setBuild} underConstruction={days > 0} />
          <button type="submit" disabled={!canBuild}>Cadastrar instalação</button>
        </fieldset>
      </form>
    </details></>}
    <section className="tidy5e-embedded-panel flexcol">
      <h3>Turno do bastião</h3>
      <p>{pendingOrders.length} ordem(ns) aguardando resolução. Cada turno avança sete dias de construção; o Host aplica recompensas configuradas e o mestre registra os demais resultados.</p>
      {!turn ? <button type="button" disabled={busy || combat} onClick={() => setTurn({ revision: bastion.revision, notes: '', results: {} })}>Preparar próximo turno</button> : <form className="flexcol" onSubmit={(e) => {
        e.preventDefault();
        if (turnConflict || busy || combat) return;
        const results = manualOrders.map((f) => ({ facilityId: f.id, outcome: turn.results[f.id]?.trim() ?? '' }));
        if (results.some((result) => !result.outcome)) return;
        confirmThen({ title: 'Resolver ordens e avançar sete dias?', action: 'Resolver turno' },
          () => void run({ kind: 'bastion.turn', data: { bastionId: bastion.id, expectedRevision: turn.revision, notes: turn.notes, results } }).then((ok) => { if (ok) setTurn(null); }));
      }}>
        {turnConflict && <p role="alert">Bastião alterado durante a preparação. Cancele e revise as ordens.</p>}
        <fieldset disabled={busy || combat || turnConflict}>
          {manualOrders.map((f) => <label key={f.id}>{f.name} — {f.order === null ? '' : ORDER[f.order]}<textarea required maxLength={500} value={turn.results[f.id] ?? ''} onChange={(e) => setTurn({ ...turn, results: { ...turn.results, [f.id]: e.target.value } })} /></label>)}
          {automatedOrders.map((f) => <p key={f.id}>{f.name}: {f.template ? describeReward(f.template.reward) : '—'} · Custo: {f.template?.orderCostGp ?? 0} PO (automático)</p>)}
          <label>Eventos e observações<textarea maxLength={1000} rows={3} value={turn.notes} onChange={(e) => setTurn({ ...turn, notes: e.target.value })} /></label>
          <button type="submit" disabled={manualOrders.some((f) => !turn.results[f.id]?.trim())}>Resolver turno</button>
        </fieldset>
        <button type="button" disabled={busy} onClick={() => setTurn(null)}>Cancelar</button>
      </form>}
    </section>
  </div>;
}

export function BastionTab({ ctx }: { ctx: TidyCharacterContext }) {
  const panel = useTabPanelAttributes('bastion');
  const { view, character, adapter, isGm, canEdit } = ctx;
  const canAdminister = canEdit && ctx.unlocked && isGm;
  const [name, setName] = useState('');
  const [openFacilityId,setOpenFacilityId] = useState<string|null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const records = view.state.bastions;
  const bastion = Object.values(records ?? {}).find((entry) => entry.characterId === character.id);
  const openFacility = bastion?.facilities.find(facility=>facility.id===openFacilityId);
  async function run(intent: Mutation, fromFacilitySheet = false): Promise<boolean> {
    const allowed = fromFacilitySheet && intent.kind === 'bastion.facility.update' ? canEdit && isGm : intent.kind === 'bastion.order' ? canEdit || isGm : intent.kind === 'bastion.turn' ? isGm : canAdminister;
    if (pending.current || !allowed) return false;
    pending.current = true; setBusy(true); setError(null);
    try {
      const result = await adapter.mutateBastion(intent);
      setError(result);
      return result === null;
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); return false; }
    finally { pending.current = false; setBusy(false); }
  }
  return <div {...panel}><div className="tab-content flexcol" style={{ gap: '0.6rem' }}>
    {error && <p role="alert" className="color-text-warning">{error}</p>}
    {records === undefined ? <p>Este Host ainda não oferece bastiões sincronizados. As anotações locais antigas não foram apagadas.</p> : !bastion ? <>
      <p>Nenhum bastião cadastrado para este personagem.</p>
      {canAdminister && <form className="flexrow" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void run({ kind: 'bastion.create', data: { characterId: character.id, name: name.trim() } }); }}>
        <label>Nome<input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} /></label><button type="submit" disabled={busy || !name.trim()}>Cadastrar bastião</button>
      </form>}
    </> : <>
      <h3>{bastion.name}</h3><p style={{ whiteSpace: 'pre-wrap' }}>{bastion.description}</p>
      <p>Turno {bastion.turn} · {bastion.days} dias · {bastion.facilities.length}/24 instalações · {bastion.facilities.filter((f) => f.daysRemaining === 0 && !f.disabled).reduce((sum, f) => sum + f.hirelings, 0)} ajudantes ativos · {bastion.facilities.filter((f) => f.daysRemaining === 0 && !f.disabled).reduce((sum, f) => sum + f.defenders, 0)} defensores ativos</p>
      <p className="color-text-lighter">Dados compartilhados com a mesa. Modelos configurados pelo mestre automatizam os benefícios suportados; as demais instalações exigem arbitragem.</p>
      {bastion.facilities.map((facility) => <FacilityRow key={facility.id} bastion={bastion} facility={facility} gm={canAdminister} canOrder={canEdit || isGm} busy={busy} run={run} onOpen={()=>setOpenFacilityId(facility.id)} theme={ctx.theme} />)}
      {openFacility && createPortal(<FacilitySheet key={openFacility.id} bastion={bastion} facility={openFacility} canAdminister={canEdit&&isGm} canOrder={canEdit||isGm} busy={busy} run={intent=>run(intent,true)} characterId={character.id} error={error} onClose={()=>setOpenFacilityId(null)}/>,document.body)}
      {isGm && <BastionManagement key={bastion.id} bastion={bastion} ctx={ctx} busy={busy} run={run} />}
      <details className="tidy5e-embedded-panel"><summary>Histórico dos últimos 12 turnos</summary>
        {[...bastion.history].reverse().map((entry) => <article key={entry.turn}><h4>Turno {entry.turn}</h4>
          {entry.completed.length > 0 && <p>Obras concluídas: {entry.completed.join(', ')}</p>}
          {entry.results.map((result) => <p key={result.facilityId}><strong>{result.facilityName} — {ORDER[result.order]}:</strong> {result.outcome}</p>)}
          <p style={{ whiteSpace: 'pre-wrap' }}>{entry.notes}</p></article>)}
        {bastion.history.length === 0 && <p>Nenhum turno resolvido.</p>}
      </details>
    </>}
  </div></div>;
}
