import { confirmThen } from '../store/confirm';
import { useEffect, useRef, useState } from 'react';
import type { GroupSheetSnapshot } from '../../../shared/ipc';
import { projectGroupBastions, groupBastionCancelIntent, groupUpdateIntent, groupAverageLevel, groupWealth, currentGroupSnapshot, isGroupRest } from './tidy-group-projection';
import { canOpenFullCharacter } from './tidy-actor-access';
import { projectGroupMember } from './tidy-group-member';
import { TidyGroupSheet, TidySettingsScope, type TidyGroupSheetData, type TidyGroupSheetProps } from '../tidy';
import type { TableView } from '../../../shared/ipc';
import { MAX_PARTY_GROUPS, type Intent, type PartyGroup } from '../../../shared/protocol';
import { SidebarSection } from './SidebarSection';
import { StockIdentification } from './InventoryIdentificationControls';
import { useInventoryLabels } from './inventory-labels';

const COINS = ['cp', 'sp', 'ep', 'gp', 'pp'] as const;
type Coin = typeof COINS[number];

function useGroupAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  async function run(intent: Intent): Promise<string | null> {
    if (pending.current) return 'Ação em andamento';
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await window.vtt.sendIntent(intent);
      const message = !result.ok ? result.error.message : result.value.status === 'rejected' ? result.value.message
        : result.value.status === 'pending_gm' ? 'Ação pendente de aprovação do mestre.' : null;
      setError(message);
      return message;
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : String(failure);
      setError(message);
      return message;
    } finally { pending.current = false; setBusy(false); }
  }
  return { busy, error, run };
}

export function PartyGroups({ view, onOpen }: { view: TableView; onOpen: (id: string) => void }) {
  const groups = Object.values(view.state.groups ?? {});
  const [name, setName] = useState('');
  const { busy, error, run } = useGroupAction();
  return <SidebarSection id="party-groups" title="Grupos" defaultOpen={groups.length > 0} autoExpandWhen={groups.length > 0} badge={<span className="tag">{groups.length}</span>}>
    {groups.length === 0 && <p className="hint">Nenhum grupo cadastrado.</p>}
    <ul>{groups.map((group) => <li key={group.id}><button type="button" className="link" onClick={() => { onOpen(group.id); }}>{group.name} ({group.memberIds.length})</button></li>)}</ul>
    {view.info.role === 'gm' && groups.length < MAX_PARTY_GROUPS && <form className="row" onSubmit={(e) => {
      e.preventDefault();
      const title = name.trim();
      if (!title) return;
      void run({ kind: 'group.create', data: { name: title, description: '', memberIds: [] } }).then((message) => { if (message === null) setName(''); });
    }}>
      <input aria-label="Nome do grupo" placeholder="Nome do grupo" value={name} maxLength={100} required onChange={(e) => { setName(e.target.value); }} />
      <button type="submit" disabled={busy || !name.trim()}>Criar</button>
    </form>}
    {error && <p role="alert" className="error">{error}</p>}
  </SidebarSection>;
}

type GroupDraft = Pick<PartyGroup, 'name' | 'description' | 'memberIds' | 'revision'>;

function GroupDetails({ group, view, busy, run }: {
  group: PartyGroup; view: TableView; busy: boolean; run: (intent: Intent) => Promise<string | null>;
}) {
  const [storedDraft, storeDraft] = useState<GroupDraft | null>(null);
  const draft = storedDraft ?? { name: group.name, description: group.description, memberIds: group.memberIds, revision: group.revision };
  const setDraft = (update: (draft: GroupDraft) => GroupDraft) => { storeDraft((previous) => update(previous ?? { name: group.name, description: group.description, memberIds: group.memberIds, revision: group.revision })); };
  const conflict = draft.revision !== group.revision;
  const reset = () => { storeDraft(null); };
  return <form className="stack" onSubmit={(e) => {
    e.preventDefault();
    if (conflict || !draft.name.trim()) return;
    void run({ kind: 'group.update', data: { groupId: group.id, expectedRevision: draft.revision, name: draft.name.trim(), description: draft.description, memberIds: draft.memberIds } }).then((failure) => { if (failure === null) storeDraft(null); });
  }}>
    <h3>Cadastro do grupo</h3>
    {conflict && <p role="alert">Grupo atualizado. <button type="button" onClick={reset}>Carregar versão atual</button></p>}
    <label>Nome<input value={draft.name} maxLength={100} required onChange={(e) => { setDraft((d) => ({ ...d, name: e.target.value })); }} /></label>
    <label>Descrição<textarea rows={4} value={draft.description} maxLength={4000} onChange={(e) => { setDraft((d) => ({ ...d, description: e.target.value })); }} /></label>
    <fieldset disabled={busy || conflict}>
      <legend>Membros</legend>
      {Object.values(view.state.characters).map((character) => <label key={character.id} className="check">
        <input type="checkbox" checked={draft.memberIds.includes(character.id)} onChange={(e) => {
          const checked = e.target.checked;
          setDraft((d) => ({ ...d, memberIds: checked ? [...d.memberIds, character.id] : d.memberIds.filter((id) => id !== character.id) }));
        }} /> {character.name}
      </label>)}
    </fieldset>
    <div className="row">
      <button type="submit" disabled={busy || conflict || !draft.name.trim()}>Salvar grupo</button>
      <button type="button" disabled={busy} onClick={reset}>Descartar alterações</button>
      <button type="button" className="danger" disabled={busy || group.inventory.items.length > 0 || Object.values(group.inventory.currency).some((n) => n > 0)} onClick={() => {
        confirmThen({ title: 'Excluir grupo vazio?', action: 'Excluir', danger: true }, () => void run({ kind: 'group.remove', data: { groupId: group.id, expectedRevision: group.revision } }));
      }}>Excluir grupo</button>
    </div>
  </form>;
}

function GroupStock({ group, view, busy, run }: {
  group: PartyGroup; view: TableView; busy: boolean; run: (intent: Intent) => Promise<string | null>;
}) {
  const [member, setMember] = useState('');
  const [direction, setDirection] = useState<'deposit' | 'withdraw'>('deposit');
  const [item, setItem] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [coin, setCoin] = useState<Coin>('gp');
  const [coinQuantity, setCoinQuantity] = useState('1');
  const character = group.memberIds.includes(member) ? view.state.characters[member] : undefined;
  const source = direction === 'deposit' ? character?.inventory : group.inventory;
  const itemLabel = useInventoryLabels(source?.items ?? [], true);
  const items = (source?.items ?? []).filter((entry) => !entry.equipped && !entry.attuned && !entry.pact);
  const selected = items.find((entry) => entry.instanceId === item);
  const amount = /^\d+$/.test(quantity) ? Number(quantity) : NaN;
  const coins = /^\d+$/.test(coinQuantity) ? Number(coinQuantity) : NaN;
  const editable = !!character && !view.state.combat && !character.form && !busy;
  return <div className="stack">
    <StockIdentification holder={{ kind: 'group', id: group.id, revision: group.revision }} entries={group.inventory.items} disabled={busy}/>
    <h3>Transferências de estoque</h3>
    <p className="hint">Estoque coletivo não atribuído a um portador. Apenas itens do inventário principal; fora de combate e transformação.</p>
    <div className="row">
      <label>Membro<select value={member} disabled={busy} onChange={(e) => { setMember(e.target.value); setItem(''); }}>
        <option value="">Selecionar…</option>{group.memberIds.map((id) => <option key={id} value={id}>{view.state.characters[id]?.name ?? id}</option>)}
      </select></label>
      <label>Direção<select value={direction} disabled={busy} onChange={(e) => { setDirection(e.target.value === 'withdraw' ? 'withdraw' : 'deposit'); setItem(''); }}>
        <option value="deposit">Membro → grupo</option><option value="withdraw">Grupo → membro</option>
      </select></label>
    </div>
    <form className="row" onSubmit={(e) => {
      e.preventDefault();
      if (!editable || !selected || !Number.isSafeInteger(amount) || amount < 1 || amount > selected.quantity) return;
      void run({ kind: 'group.transfer', data: { groupId: group.id, characterId: member, direction, expectedRevision: group.revision, instanceId: selected.instanceId, quantity: amount, expectedQuantity: selected.quantity } });
    }}>
      <label>Item<select value={item} disabled={busy} onChange={(e) => { setItem(e.target.value); setQuantity('1'); }}>
        <option value="">Selecionar…</option>{items.map((entry) => <option key={entry.instanceId} value={entry.instanceId}>{itemLabel(entry)} × {entry.quantity}</option>)}
      </select></label>
      <label>Quantidade<input type="number" min={1} max={selected?.quantity ?? 1} step={1} value={quantity} onChange={(e) => { setQuantity(e.target.value); }} /></label>
      <button type="submit" disabled={!editable || !selected || !Number.isSafeInteger(amount) || amount < 1 || amount > selected.quantity}>Transferir item</button>
    </form>
    <form className="row" onSubmit={(e) => {
      e.preventDefault();
      if (!editable || !source || !Number.isSafeInteger(coins) || coins < 1 || coins > source.currency[coin]) return;
      void run({ kind: 'group.coins', data: { groupId: group.id, characterId: member, direction, expectedRevision: group.revision, coin, quantity: coins, expectedQuantity: source.currency[coin] } });
    }}>
      <label>Moeda<select value={coin} onChange={(e) => { const next = COINS.find((c) => c === e.target.value); if (next) setCoin(next); }}>
        {COINS.map((c) => <option key={c} value={c}>{c.toUpperCase()} ({source?.currency[c] ?? 0})</option>)}
      </select></label>
      <label>Quantidade<input type="number" min={1} max={source?.currency[coin] ?? 0} step={1} value={coinQuantity} onChange={(e) => { setCoinQuantity(e.target.value); }} /></label>
      <button type="submit" disabled={!editable || !source || !Number.isSafeInteger(coins) || coins < 1 || coins > source.currency[coin]}>Transferir moedas</button>
    </form>
  </div>;
}

type GroupHostProps = { group: PartyGroup; view: TableView; onOpenMember: (id: string) => void; onClose: () => void };

export function TidyGroupSheetHost(props: GroupHostProps) {
  const { group, view } = props;
  const scope = { campaignId: view.state.campaign.id, playerId: view.info.playerId };
  const key = JSON.stringify([scope.campaignId, scope.playerId, view.info.role, group.id]);
  return <TidySettingsScope scope={scope}><GroupHostInstance key={key} {...props} /></TidySettingsScope>;
}

function GroupHostInstance({ group, view, onOpenMember, onClose }: GroupHostProps) {
  const gm = view.info.role === 'gm';
  const [loaded, setLoaded] = useState<GroupSheetSnapshot | null>(null);
  const { busy, error, run } = useGroupAction();
  const campaignId = view.state.campaign.id;
  const playerId = view.info.playerId;
  const role = view.info.role;
  useEffect(() => {
    let alive = true;
    void window.vtt.groupSheetSnapshot(group.id).then(result => {
      if (alive) setLoaded(result.ok ? result.value : null);
    }).catch(() => { if (alive) setLoaded(null); });
    return () => { alive = false; };
  }, [campaignId, playerId, role, group.id, group.revision, view.rev]);
  const snapshot = currentGroupSnapshot(group, view, loaded);
  const sheets = snapshot ? new Map(snapshot.members.map(entry => [entry.id, entry.snapshot])) : undefined;
  const members = group.memberIds.flatMap(id => {
    const c = view.state.characters[id];
    return c ? [projectGroupMember(c, canOpenFullCharacter(view, c), sheets?.get(id))] : [];
  });
  const itemLabel = useInventoryLabels(group.inventory.items, gm);
  const inventory = snapshot?.inventory.items ?? group.inventory.items.map(entry => ({ id: entry.instanceId, name: itemLabel(entry), quantity: entry.quantity }));
  const averageLevel = groupAverageLevel(group.memberIds, sheets);
  const data: TidyGroupSheetData = {
    id: group.id, name: group.name, revision: group.revision, description: group.description, members,
    inventory, currency: group.inventory.currency, wealth: groupWealth(group.inventory.currency),
    ...(averageLevel === undefined ? {} : { averageLevel }),
    bastions: projectGroupBastions(group, view, sheets),
  };
  const rest = view.state.rest;
  const groupRest = rest && isGroupRest(group.memberIds, rest.characterIds);
  const start = (kind: 'short' | 'long') => gm && !busy && !view.state.combat && !rest && group.memberIds.length > 0
    ? run({ kind: 'group.rest', data: { groupId: group.id, expectedRevision: group.revision, kind } })
    : Promise.resolve('Descanso indisponível.');
  const presentationActions: TidyGroupSheetProps['presentationActions'] = gm ? {
    editableFields: ['name', 'description'],
    onUpdateField: async request => {
      const intent = groupUpdateIntent(group, request, gm);
      return intent ? run(intent) : 'Alteração inválida ou grupo atualizado.';
    },
  } : undefined;
  const removeMember = gm ? (id: string) => {
    if (busy || !group.memberIds.includes(id)) return;
    void run({ kind: 'group.update', data: { groupId: group.id, expectedRevision: group.revision,
      name: group.name, description: group.description, memberIds: group.memberIds.filter(memberId => memberId !== id) } });
  } : undefined;
  const onGroupRoll: TidyGroupSheetProps['onGroupRoll'] = gm ? async request => {
    if (busy || request.groupId !== group.id || request.expectedRevision !== group.revision || !request.memberIds.length ||
        new Set(request.memberIds).size !== request.memberIds.length || request.memberIds.some(id => !group.memberIds.includes(id))) return 'Seleção inválida ou grupo atualizado.';
    const target = request.target.kind === 'skill' ? { kind: 'skill' as const, skill: request.target.skill }
      : request.target.kind === 'save' ? { kind: 'save' as const, ability: request.target.ability } : { kind: 'ability' as const, ability: request.target.ability };
    return run({ kind: 'group.roll', data: { groupId: group.id, expectedRevision: request.expectedRevision, memberIds: [...request.memberIds], target, mode: request.mode, visibility: request.visibility } });
  } : undefined;
  const bastionActions: NonNullable<TidyGroupSheetProps['bastionActions']> = {
    onCancelOrder: async request => {
      if (request.groupId !== group.id) return 'O grupo desta ordem não está mais disponível.';
      const latest = await window.vtt.getTable();
      const current = latest.ok ? latest.value : null;
      if (!current || current.state.campaign.id !== campaignId ||
          current.info.playerId !== playerId || current.info.role !== role) return 'A mesa mudou; abra o grupo novamente.';
      const intent = groupBastionCancelIntent(current, request);
      return intent ? run(intent) : 'A ordem mudou ou não está mais disponível neste grupo.';
    },
  };
  const extra = {
    onGroupRoll,
    bastionActions,
    presentationActions,
    onRemoveMember: removeMember,
    supportsBastions: true, restDisabled: busy || !!view.state.combat || !!rest,
    onGroupRest: start,
    memberPanel: gm ? (unlocked: boolean) => <div className="tab-content" hidden={!unlocked && !error && !rest}><div className="tidy5e-embedded-panel"><div className="stack">
      {error && <p role="alert" className="error">{error}</p>}
      {rest && <div><p>{rest.kind === 'short' ? 'Descanso curto' : 'Descanso longo'} em andamento. {rest.characterIds.map((id) => view.state.characters[id]?.name ?? id).join(', ')}</p>
        {groupRest && <div className="row"><button disabled={busy} onClick={() => void run({ kind: 'rest.finish', data: {} })}>Terminar</button><button disabled={busy} onClick={() => void run({ kind: 'rest.cancel', data: {} })}>Interromper</button></div>}
      </div>}
      <div hidden={!unlocked}><GroupDetails group={group} view={view} busy={busy} run={run} /></div>
    </div></div></div> : undefined,
    inventoryPanel: gm ? <div>{error && <p role="alert" className="error">{error}</p>}<GroupStock group={group} view={view} busy={busy} run={run} /></div> : undefined,
  };
  return <TidyGroupSheet {...{ floating: true }} group={data} isGm={gm} onOpenMember={onOpenMember} onClose={onClose} {...extra} />;
}
