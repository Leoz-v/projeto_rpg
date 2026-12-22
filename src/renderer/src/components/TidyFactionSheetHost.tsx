import { confirmThen } from '../store/confirm';
import { useRef, useState } from 'react';
import { TidyFactionSheet, type TidyFactionSheetData } from '../tidy';
import type { TableView } from '../../../shared/ipc';
import { MAX_FACTIONS, MAX_COMBATANTS, type Intent, type RegisteredFaction, type FactionRelation } from '../../../shared/protocol';
import { SidebarSection } from './SidebarSection';

const RELATION_LABEL: Record<FactionRelation, string> = { allied: 'Aliada', neutral: 'Neutra', hostile: 'Hostil' };

function useFactionAction() {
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
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run };
}

export function RegisteredFactions({ view, onOpen }: { view: TableView; onOpen: (id: string) => void }) {
  const factions = Object.values(view.state.factions ?? {});
  const [name, setName] = useState('');
  const { busy, error, run } = useFactionAction();
  return <SidebarSection defaultOpen={false} id="registered-factions" title="Facções" badge={<span className="tag">{factions.length}</span>}>
    {factions.length === 0 && <p className="hint">Nenhuma facção cadastrada.</p>}
    <ul>{factions.map((faction) => <li key={faction.id}><button type="button" className="link" onClick={() => { onOpen(faction.id); }}>{faction.name} ({faction.members.length})</button></li>)}</ul>
    {view.info.role === 'gm' && factions.length < MAX_FACTIONS && <form className="row" onSubmit={(event) => {
      event.preventDefault();
      if (!name.trim()) return;
      void run({ kind: 'faction.create', data: { name: name.trim(), motto: '', description: '', members: [] } }).then((failure) => { if (failure === null) setName(''); });
    }}>
      <input aria-label="Nome da facção" placeholder="Nome da facção" required maxLength={100} value={name} onChange={(event) => { setName(event.target.value); }} />
      <button type="submit" disabled={busy || !name.trim()}>Criar</button>
    </form>}
    {error && <p role="alert" className="error">{error}</p>}
  </SidebarSection>;
}

type Action = ReturnType<typeof useFactionAction>;
type PanelProps = { faction: RegisteredFaction; view: TableView; action: Action };

const detailsOf = (faction: RegisteredFaction) => ({
  name: faction.name, motto: faction.motto, description: faction.description,
  visibility: faction.visibility ?? 'public' as const, memberVisibility: faction.memberVisibility ?? 'all' as const,
  members: faction.members.map((member) => ({ ...member })),
});
type Details = ReturnType<typeof detailsOf>;
type Draft = { revision: number; details: Details };

function FactionEditor({ faction, view, action }: PanelProps) {
  const { busy, error, run } = action;
  const [stored, setStored] = useState<Draft | null>(null);
  const [candidateId, setCandidateId] = useState('');
  const draft = stored ?? { revision: faction.revision, details: detailsOf(faction) };
  const { details } = draft;
  const conflict = draft.revision !== faction.revision;
  const candidates = Object.values(view.state.characters).filter((character) => !details.members.some((member) => member.characterId === character.id));
  const patch = (changes: Partial<Details>) => {
    setStored((prev) => {
      const base = prev ?? { revision: faction.revision, details: detailsOf(faction) };
      return { ...base, details: { ...base.details, ...changes } };
    });
  };
  const patchMember = (id: string, changes: Partial<Details['members'][number]>) => {
    patch({ members: details.members.map((member) => member.characterId === id ? { ...member, ...changes } : member) });
  };
  const valid = details.name.trim().length > 0 && details.members.every((member) => Number.isSafeInteger(member.renown) && member.renown >= 0 && member.renown <= 10000);

  return <form className="stack" onSubmit={(event) => {
    event.preventDefault();
    if (!valid || conflict || busy || stored === null) return;
    void run({ kind: 'faction.update', data: { factionId: faction.id, expectedRevision: draft.revision, ...details, name: details.name.trim() } }).then((failure) => {
      if (failure === null) setStored(null);
    });
  }}>
    <h3>Cadastro e membros</h3>
    <p className="hint">A visibilidade controla quem recebe a facção e suas relações; a lista de membros pode ser restrita aos próprios personagens. Dados já recebidos por jogadores não podem ser recolhidos.</p>
    {error && <p role="alert" className="error">{error}</p>}
    {conflict && <p role="alert">A facção foi alterada. Seu rascunho não será gravado sobre a versão atual. <button type="button" onClick={() => { setStored(null); }}>Carregar versão atual</button></p>}
    <fieldset disabled={busy || conflict} className="stack">
      <label>Nome<input value={details.name} maxLength={100} required onChange={(event) => { patch({ name: event.target.value }); }} /></label>
      <label>Lema<input value={details.motto} maxLength={200} onChange={(event) => { patch({ motto: event.target.value }); }} /></label>
      <label>Descrição<textarea rows={4} value={details.description} maxLength={4000} onChange={(event) => { patch({ description: event.target.value }); }} /></label>
      <label>Visibilidade<select value={details.visibility} onChange={(event) => {
        const value = event.target.value;
        if (value === 'public' || value === 'members' || value === 'gm') patch({ visibility: value });
      }}><option value="public">Pública</option><option value="members">Somente membros e mestre</option><option value="gm">Somente mestre</option></select></label>
      <label>Lista de membros<select value={details.memberVisibility} onChange={(event) => { patch({ memberVisibility: event.target.value === 'self' ? 'self' : 'all' }); }}><option value="all">Todos que veem a facção</option><option value="self">Somente os próprios personagens (mestre vê todos)</option></select></label>
      <h4>Membros ({details.members.length}/{MAX_COMBATANTS})</h4>
      {details.members.map((member) => <div key={member.characterId} className="stack">
        <strong>{view.state.characters[member.characterId]?.name ?? 'Personagem removido'}</strong>
        <div className="row">
          <label>Patente<input value={member.rank} maxLength={100} onChange={(event) => { patchMember(member.characterId, { rank: event.target.value }); }} /></label>
          <label>Renome<input type="number" step={1} min={0} max={10000} required value={member.renown} onChange={(event) => { patchMember(member.characterId, { renown: Number(event.target.value) }); }} /></label>
          <button type="button" onClick={() => { patch({ members: details.members.filter((entry) => entry.characterId !== member.characterId) }); }}>Retirar</button>
        </div>
      </div>)}
      <div className="row">
        <select aria-label="Adicionar membro" value={candidateId} onChange={(event) => { setCandidateId(event.target.value); }}><option value="">Personagem…</option>
          {candidates.map((character) => <option key={character.id} value={character.id}>{character.name}</option>)}
        </select>
        <button type="button" disabled={details.members.length >= MAX_COMBATANTS || !candidates.some((character) => character.id === candidateId)} onClick={() => {
          if (!candidates.some((character) => character.id === candidateId)) return;
          patch({ members: [...details.members, { characterId: candidateId, rank: '', renown: 0 }] });
          setCandidateId('');
        }}>Adicionar</button>
      </div>
    </fieldset>
    <div className="row">
      <button type="submit" disabled={busy || conflict || !valid || stored === null}>Salvar facção</button>
      <button type="button" disabled={busy || stored === null} onClick={() => { setStored(null); }}>Descartar rascunho</button>
      <button type="button" disabled={busy || stored !== null} onClick={() => {
        confirmThen({ title: 'Excluir a facção e suas relações?', detail: 'Os personagens serão preservados.', action: 'Excluir', danger: true }, () => void run({ kind: 'faction.remove', data: { factionId: faction.id, expectedRevision: faction.revision } }));
      }}>Excluir facção</button>
    </div>
  </form>;
}

interface RelationDraft { otherId: string; revision: number; otherRevision: number; relation: FactionRelation | null }
function FactionRelations({ faction, view, action, onOpen }: PanelProps & { onOpen: (id: string) => void }) {
  const { busy, error, run } = action;
  const [draft, setDraft] = useState<RelationDraft | null>(null);
  const factions = view.state.factions ?? {};
  const others = Object.values(factions).filter((entry) => entry.id !== faction.id);
  const gm = view.info.role === 'gm';
  const other = draft === null ? undefined : factions[draft.otherId];
  const conflict = draft !== null && (draft.revision !== faction.revision || draft.otherRevision !== other?.revision);
  return <section className="stack">
    <h3>Relações diplomáticas</h3>
    {error && <p role="alert" className="error">{error}</p>}
    {others.length === 0 && <p className="hint">Nenhuma outra facção cadastrada.</p>}
    <ul>{others.map((entry) => {
      const relation = faction.relationships[entry.id];
      return <li key={entry.id}>
        <button type="button" className="link" onClick={() => { onOpen(entry.id); }}>{entry.name}</button>
        {' · '}{relation === undefined ? 'Não definida' : RELATION_LABEL[relation]}
      </li>;
    })}</ul>
    {gm && others.length > 0 && <form className="stack" onSubmit={(event) => {
      event.preventDefault();
      if (!draft || conflict || !other || busy) return;
      void run({ kind: 'faction.relation', data: {
        factionId: faction.id, otherId: draft.otherId, expectedRevision: draft.revision,
        otherExpectedRevision: draft.otherRevision, relation: draft.relation,
      } }).then((failure) => { if (failure === null) setDraft(null); });
    }}>
      <p className="hint">A relação vale nos dois sentidos.</p>
      <label>Facção<select disabled={busy} value={draft?.otherId ?? ''} onChange={(event) => {
        const selected = others.find((entry) => entry.id === event.target.value);
        setDraft(selected ? { otherId: selected.id, revision: faction.revision, otherRevision: selected.revision, relation: faction.relationships[selected.id] ?? null } : null);
      }}><option value="">Selecionar…</option>{others.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>
      {conflict && <p role="alert">Uma das facções mudou. Selecione novamente para editar a relação atual.</p>}
      {draft && <label>Relação<select disabled={busy || conflict} value={draft.relation ?? ''} onChange={(event) => {
        const value = event.target.value;
        setDraft({ ...draft, relation: value === 'allied' || value === 'neutral' || value === 'hostile' ? value : null });
      }}><option value="">Não definida</option><option value="allied">Aliada</option><option value="neutral">Neutra</option><option value="hostile">Hostil</option></select></label>}
      <div className="row">
        <button type="submit" disabled={busy || !draft || conflict}>Salvar relação</button>
        <button type="button" disabled={busy || !draft} onClick={() => { setDraft(null); }}>Cancelar</button>
      </div>
    </form>}
  </section>;
}

export function TidyFactionSheetHost({ faction, view, onOpenMember, onOpenFaction, onClose }: {
  faction: RegisteredFaction; view: TableView; onOpenMember: (id: string) => void; onOpenFaction: (id: string) => void; onClose: () => void;
}) {
  const gm = view.info.role === 'gm';
  const action = useFactionAction();
  const data: TidyFactionSheetData = {
    id: faction.id, name: faction.name, motto: faction.motto, description: faction.description,
    members: faction.members.flatMap((member) => {
      const character = view.state.characters[member.characterId];
      return character ? [{ id: character.id, name: character.name, rank: member.rank || '—', renown: member.renown }] : [];
    }),
  };
  const panels = {
    managementPanel: gm ? <FactionEditor faction={faction} view={view} action={action} /> : undefined,
    relationshipsPanel: <FactionRelations faction={faction} view={view} action={action} onOpen={onOpenFaction} />,
  };
  return <TidyFactionSheet {...{ floating: true }} faction={data} isGm={gm} onOpenMember={onOpenMember} onClose={onClose} {...panels} />;
}
