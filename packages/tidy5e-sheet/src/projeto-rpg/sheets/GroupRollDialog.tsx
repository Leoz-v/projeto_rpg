import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DocumentSheetDialog } from '../applications/Dialogs';
import { ABILITY_LABEL, SKILL_LABEL } from '../labels';
import type { TidyGroupSheetData } from '../host-api';
import { eligibleGroupRollMembers, type GroupRollRequest, type GroupRollTarget } from './group-rolls';

export function GroupRollDialog({ group, target, onRoll, onClose }: {
  group: TidyGroupSheetData; target: GroupRollTarget;
  onRoll: (request: GroupRollRequest) => Promise<string | null>; onClose: () => void;
}) {
  const eligible = eligibleGroupRollMembers(group.members, target);
  const [revision] = useState(group.revision);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(eligible.map(m => m.id)));
  const [mode, setMode] = useState<GroupRollRequest['mode']>('normal');
  const [secret, setSecret] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const ids = eligible.filter(m => selected.has(m.id)).map(m => m.id);
  const stale = revision !== group.revision || !Number.isSafeInteger(revision) || ids.length !== selected.size;
  const title = target.kind === 'skill' ? SKILL_LABEL[target.skill] : ABILITY_LABEL[target.ability].long;
  const kind = target.kind === 'skill' ? 'Teste de perícia' : target.kind === 'save' ? 'Salvaguarda' : 'Teste de atributo';
  const submit = async () => {
    if (lock.current || stale || !ids.length || revision === undefined) return;
    lock.current = true; setBusy(true); setError(null);
    try {
      const result = await onRoll({groupId:group.id, expectedRevision:revision, memberIds:ids, target, mode, visibility:secret?'gm':'public'});
      if (result === null) onClose(); else setError(result);
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { lock.current = false; setBusy(false); }
  };
  return typeof document === 'undefined' ? null : createPortal(
    <DocumentSheetDialog title={title} subtitle={kind + ' · ' + group.name} iconClass="fas fa-dice-d20" dialogClass="group-roll-dialog" onClose={() => { if (!lock.current) onClose(); }}>
      <form className="flexcol" onSubmit={event => { event.preventDefault(); void submit(); }}>
        <fieldset disabled={busy || stale}>
          <legend>Membros</legend>
          <div className="flexrow">
            <button type="button" className="button" onClick={() => setSelected(new Set(eligible.map(m=>m.id)))}>Todos</button>
            <button type="button" className="button" onClick={() => setSelected(new Set())}>Nenhum</button>
          </div>
          {eligible.map(member => <label key={member.id} className="flexrow">
            <input type="checkbox" checked={selected.has(member.id)} onChange={event => setSelected(previous => {
              const next = new Set(previous); if (event.target.checked) next.add(member.id); else next.delete(member.id); return next;
            })}/><span>{member.name}</span>
          </label>)}
          {!eligible.length && <p>Nenhum membro com estatísticas disponíveis.</p>}
        </fieldset>
        <fieldset disabled={busy || stale}><legend>Rolagem</legend>
          <label>Modo<select value={mode} onChange={event => {
            const value = event.target.value;
            if(value==='normal'||value==='advantage'||value==='disadvantage')setMode(value);
          }}><option value="normal">Normal</option><option value="advantage">Vantagem</option><option value="disadvantage">Desvantagem</option></select></label>
          <label className="flexrow"><input type="checkbox" checked={secret} onChange={event=>setSecret(event.target.checked)}/> Somente mestre</label>
        </fieldset>
        {stale && <p role="alert">O grupo foi alterado. Feche e abra a rolagem novamente.</p>}
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="button button-primary" disabled={busy||stale||!ids.length}>Rolar ({ids.length})</button>
      </form>
    </DocumentSheetDialog>, document.body);
}
