import { confirmThen } from '../../../store/confirm';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { TidyItemSheet } from '../sheets/TidyItemSheet';
import { facilityTemplateItem, facilityRewardLabel, FACILITY_ORDER } from './bastion-facility-presentation';
import { BASTION_ORDERS, type BastionOrder, type BastionRecord, type BastionTemplate, type BastionTemplateDetails, type ProjetoRpgIntent } from '../host-api';

type CatalogIntent = Extract<ProjetoRpgIntent, { kind: 'bastion.template.create' | 'bastion.template.update' | 'bastion.template.remove' | 'bastion.build.template' }>;
const empty = (): BastionTemplateDetails => ({ name: '', kind: 'special', size: 'roomy', minimumLevel: 5, hirelings: 1, costGp: 0, days: 0, order: 'Research', orderCostGp: 0, reward: { kind: 'manual' } });
const integer = (value: number, min: number, max: number) => Number.isSafeInteger(value) && value >= min && value <= max;
const slots = (level: number) => level >= 17 ? 6 : level >= 13 ? 5 : level >= 9 ? 4 : level >= 5 ? 2 : 0;

export const describeReward = facilityRewardLabel;
function isValid(value: BastionTemplateDetails): boolean {
  const { reward } = value;
  return !!value.name.trim() && value.name.length<=100 && integer(value.minimumLevel, 1, 20) && integer(value.hirelings, 0, 100)
    && integer(value.costGp, 0, 1000000) && integer(value.days, 0, 3650) && integer(value.orderCostGp, 0, 1000000)
    && (value.kind === 'basic' ? value.order === null && reward.kind === 'manual' && value.orderCostGp === 0
      : value.minimumLevel >= 5 && value.hirelings > 0 && value.order !== null)
    && (reward.kind !== 'gold' || integer(reward.gp, 1, 1000000))
    && (reward.kind !== 'defenders' || (value.order === 'Recruit' && integer(reward.count, 1, 100)))
    && (reward.kind !== 'item' || (!!reward.itemId.trim() && integer(reward.quantity, 1, 9999)));
}

export function BastionCatalogPanel({ catalog, bastion, busy, combat, level, run }: {
  catalog: Readonly<Record<string, BastionTemplate>>; bastion: BastionRecord; busy: boolean; combat: boolean; level: number;
  run: (intent: CatalogIntent) => Promise<boolean>;
}) {
  const entries = Object.values(catalog);
  const [selectedId, setSelectedId] = useState('');
  const [viewing,setViewing] = useState(false);
  const selected = catalog[selectedId];
  const [draft, setDraft] = useState<{ id: string | null; revision: number | null; details: BastionTemplateDetails } | null>(null);
  const specialCount = bastion.facilities.filter((entry) => entry.kind === 'special').length;
  const conflict = !!draft && draft.id !== null && catalog[draft.id]?.revision !== draft.revision;
  const canAcquire = !!selected && level >= selected.minimumLevel && bastion.facilities.length < 24
    && (selected.kind === 'basic' || specialCount < slots(level));
  const update = (changes: Partial<BastionTemplateDetails>) => setDraft((prev) => prev && ({ ...prev, details: { ...prev.details, ...changes } }));
  const start = (template?: BastionTemplate) => {
    setViewing(false);
    if (!template) { setDraft({ id: null, revision: null, details: empty() }); return; }
    const { id, revision, ...details } = template;
    setDraft({ id, revision, details });
  };
  return <details className="tidy5e-embedded-panel"><summary>Catálogo de instalações ({entries.length}/40)</summary>
    <p className="color-text-lighter">Modelos da campanha (não catálogo oficial). Nível {level} · Instalações especiais: {specialCount}/{slots(level)}. As regras são copiadas ao adquirir uma instalação.</p>
    <label>Modelo<select value={selectedId} disabled={busy || draft !== null} onChange={(e) => setSelectedId(e.target.value)}><option value="">Selecionar…</option>
      {entries.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} · Nível {entry.minimumLevel} · {entry.costGp} PO</option>)}</select></label>
    {selected && <p>{selected.kind === 'special' ? 'Especial' : 'Básica'} · {selected.days} dia(s) · {selected.hirelings} ajudante(s) · {selected.order ?? 'Sem ordem'} · {describeReward(selected.reward)} · Custo por ordem: {selected.orderCostGp} PO</p>}
    <div className="flexrow">
      <button type="button" disabled={busy || combat || !canAcquire || draft !== null} onClick={() => {
        if (selected && canAcquire) confirmThen({ title: `Adquirir ${selected.name} por ${selected.costGp} PO?`, action: 'Adquirir' }, () => void run({ kind: 'bastion.build.template', data: { bastionId: bastion.id, expectedRevision: bastion.revision, templateId: selected.id, templateRevision: selected.revision } }));
      }}>Adquirir instalação</button>
      <button type="button" disabled={!selected || draft !== null} onClick={()=>setViewing(true)}>Abrir ficha do modelo</button>
      <button type="button" disabled={busy || draft !== null || entries.length >= 40} onClick={() => start()}>Novo modelo</button>
      <button type="button" disabled={busy || !selected || draft !== null} onClick={() => { if (selected) start(selected); }}>Editar modelo</button>
      <button type="button" disabled={busy || !selected || draft !== null} onClick={() => {
        if (selected) confirmThen({ title: 'Remover modelo do catálogo?', detail: 'Instalações já adquiridas mantêm suas regras.', action: 'Remover', danger: true }, () => void run({ kind: 'bastion.template.remove', data: { templateId: selected.id, expectedRevision: selected.revision } }).then((ok) => { if (ok) setSelectedId(''); }));
      }}>Remover modelo</button>
    </div>
    {viewing && selected && !draft && createPortal(<TidyItemSheet item={facilityTemplateItem(selected,selected.id)} supportedTabs={['description','details']} onClose={()=>setViewing(false)}/>,document.body)}
    {draft && createPortal(<TidyItemSheet item={facilityTemplateItem(draft.details,draft.id??'new-bastion-template')} initialTab="details" supportedTabs={['description','details']}
      onClose={()=>{if(!busy)confirmThen({title:'Descartar alterações do modelo?',action:'Descartar',danger:true},()=>setDraft(null));}}
      nativeDefinitionEditor={{label:'Editar modelo de instalação',name:draft.details.name,disabled:busy||conflict,onNameChange:name=>update({name}),controls:null,
        panels:{description:<p>Modelo da campanha. A aquisição copia as regras vigentes, sem alterar instalações anteriores.</p>,details:<form className="flexcol" style={{ gap: '0.4rem' }} onSubmit={(e) => {
      e.preventDefault();
      if (busy || conflict || !isValid(draft.details)) return;
      const definition = { ...draft.details, name: draft.details.name.trim() };
      const intent: CatalogIntent = draft.id !== null && draft.revision !== null
        ? { kind: 'bastion.template.update', data: { templateId: draft.id, expectedRevision: draft.revision, definition } }
        : { kind: 'bastion.template.create', data: definition };
      void run(intent).then((ok) => { if (ok) setDraft(null); });
    }}>
      {conflict && <p role="alert">Modelo alterado ou removido. Descarte o rascunho.</p>}
      <fieldset disabled={busy || conflict} className="flexcol">
        <label>Tipo<select value={draft.details.kind} onChange={(e) => update(e.target.value === 'basic'
          ? { kind: 'basic', order: null, orderCostGp: 0, reward: { kind: 'manual' }, minimumLevel: 1, hirelings: 0 }
          : { kind: 'special', order: 'Research', minimumLevel: 5, hirelings: 1 })}><option value="basic">Básica</option><option value="special">Especial</option></select></label>
        <label>Tamanho<select value={draft.details.size} onChange={(e) => { const size = e.target.value; if (size === 'cramped' || size === 'roomy' || size === 'vast') update({ size }); }}><option value="cramped">Apertada</option><option value="roomy">Espaçosa</option><option value="vast">Vasta</option></select></label>
        <label>Nível mínimo<input required type="number" min={draft.details.kind === 'special' ? 5 : 1} max={20} value={draft.details.minimumLevel} onChange={(e) => update({ minimumLevel: Number(e.target.value) })} /></label>
        <label>Ajudantes<input required type="number" min={draft.details.kind === 'special' ? 1 : 0} max={100} value={draft.details.hirelings} onChange={(e) => update({ hirelings: Number(e.target.value) })} /></label>
        <label>Custo da construção (PO)<input required type="number" min={0} max={1000000} value={draft.details.costGp} onChange={(e) => update({ costGp: Number(e.target.value) })} /></label>
        <label>Duração (dias)<input required type="number" min={0} max={3650} value={draft.details.days} onChange={(e) => update({ days: Number(e.target.value) })} /></label>
        {draft.details.kind === 'special' && <>
          <label>Ordem<select value={draft.details.order ?? ''} onChange={(e) => { const order: BastionOrder | undefined = BASTION_ORDERS.find((value) => value === e.target.value); if (order) update({ order, ...(order !== 'Recruit' && draft.details.reward.kind === 'defenders' ? { reward: { kind: 'manual' as const } } : {}) }); }}>
            {BASTION_ORDERS.map((order) => <option key={order} value={order}>{FACILITY_ORDER[order]}</option>)}
          </select></label>
          <label>Custo por ordem (PO)<input required type="number" min={0} max={1000000} value={draft.details.orderCostGp} onChange={(e) => update({ orderCostGp: Number(e.target.value) })} /></label>
          <label>Recompensa<select value={draft.details.reward.kind} onChange={(e) => {
            const kind = e.target.value;
            update({ reward: kind === 'gold' ? { kind, gp: 1 } : kind === 'defenders' ? { kind, count: 1 } : kind === 'item' ? { kind, itemId: '', quantity: 1 } : { kind: 'manual' } });
          }}><option value="manual">Manual</option><option value="gold">Ouro</option>{draft.details.order === 'Recruit' && <option value="defenders">Defensores</option>}<option value="item">Item mundano</option></select></label>
          {draft.details.reward.kind === 'gold' && <label>PO recebidas<input required type="number" min={1} max={1000000} value={draft.details.reward.gp} onChange={(e) => update({ reward: { kind: 'gold', gp: Number(e.target.value) } })} /></label>}
          {draft.details.reward.kind === 'defenders' && <label>Defensores recrutados<input required type="number" min={1} max={100} value={draft.details.reward.count} onChange={(e) => update({ reward: { kind: 'defenders', count: Number(e.target.value) } })} /></label>}
          {draft.details.reward.kind === 'item' && <>
            <label>ID do item no compêndio<input required maxLength={100} value={draft.details.reward.itemId} onChange={(e) => { if (draft.details.reward.kind === 'item') update({ reward: { ...draft.details.reward, itemId: e.target.value } }); }} /></label>
            <label>Quantidade<input required type="number" min={1} max={9999} value={draft.details.reward.quantity} onChange={(e) => { if (draft.details.reward.kind === 'item') update({ reward: { ...draft.details.reward, quantity: Number(e.target.value) } }); }} /></label>
          </>}
        </>}
        <button type="submit" disabled={!isValid(draft.details)}>Salvar modelo</button>
      </fieldset>
      <button type="button" disabled={busy} onClick={() => setDraft(null)}>Descartar</button>
    </form>}}}/>,document.body)}
  </details>;
}
