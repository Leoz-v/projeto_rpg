import { useState } from 'react';
import type { StudioLibraryDetail, StudioReferenceRequest } from '../../../../shared/compendium-studio';
import type { TableView } from '../../../../shared/ipc';
import { confirmAction } from '../../store/confirm';

export function StudioReferenceActions({ detail,revision,view }: {detail:StudioLibraryDetail;revision:string;view:TableView}) {
  const capability=detail.nativeAction;
  const [target,setTarget]=useState('');
  const [shared,setShared]=useState(false);
  const [publicRoll,setPublicRoll]=useState(false);
  const [ownerId,setOwnerId]=useState(view.info.playerId);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  if(!capability) return null;
  if(capability.kind==='unsupported') return <p className="hint">Somente referência: {capability.reason}</p>;
  const targets=[
    ...Object.values(view.state.characters).map(actor=>({kind:'character' as const,id:actor.id,label:actor.name+' (personagem)'})),
    ...Object.values(view.state.tokens).filter(token=>token.characterId===null && token.monsterId!==null).map(token=>({kind:'npc' as const,id:token.id,label:token.name+' (NPC)'})),
  ];
  const selected=targets.find(entry=>entry.id===target);
  async function apply(action:StudioReferenceRequest['action'],confirmation:string,result:string) {
    if(busy) return;
    setBusy(true);setMessage('');setError('');
    try {
      if(!await confirmAction({title:'Usar referência na campanha?',detail:confirmation,action:'Confirmar'})) return;
      const response=await window.vtt.applyStudioReference({revision,id:detail.id,action});
      if(response.ok) setMessage(result); else setError(response.error.message);
    } catch {setError('Não foi possível aplicar a referência.');}
    finally{setBusy(false);}
  }
  return <section className="stack" aria-label="Usar na campanha">
    {capability.kind==='journal' && <>
      <p className="hint">{capability.pages} páginas de texto para copiar como anotações nativas. Imagens e páginas especiais continuam na referência.</p>
      <label>Diário de destino<select value={target} onChange={event=>{setTarget(event.target.value);}}>
        <option value="">Escolher ficha</option>{targets.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}
      </select></label>
      <label className="check"><input type="checkbox" checked={shared} onChange={event=>{setShared(event.target.checked);}} /> Compartilhar páginas</label>
      <button type="button" disabled={busy||!selected} onClick={()=>{if(selected) void apply(
        {kind:'journal',target:{kind:selected.kind,id:selected.id},visibility:shared?'shared':'private'},
        'Copiar todas as páginas de texto para '+selected.label+'. '+(shared?'As páginas serão compartilhadas.':'As páginas ficarão acessíveis ao mestre e ao dono da ficha.'),
        'Páginas copiadas para o diário nativo.');}}>Copiar páginas para a ficha</button>
    </>}
    {capability.kind==='table' && <>
      <p className="hint">{capability.formula} · {capability.rows} resultados · rolagem pelo Host</p>
      <label className="check"><input type="checkbox" checked={publicRoll} onChange={event=>{setPublicRoll(event.target.checked);}} /> Resultado público</label>
      <button type="button" disabled={busy} onClick={()=>{void apply({kind:'table',visibility:publicRoll?'public':'gm'},'Rolar a tabela e publicar o resultado '+(publicRoll?'para a mesa.':'somente para o mestre.'),'Resultado registrado no chat.');}}>Rolar tabela</button>
    </>}
    {capability.kind==='actor' && <>
      <p className="hint">Cria um personagem em branco com retrato e diário de origem. Escolhas, atributos-base e itens precisam ser revisados e reconstruídos.</p>
      <label>Dono do personagem<select value={ownerId} onChange={event=>{setOwnerId(event.target.value);}}>
        {Object.entries(view.state.players).map(([id,player])=><option key={id} value={id}>{player.displayName}</option>)}
      </select></label>
      <button type="button" disabled={busy} onClick={()=>{void apply({kind:'actor',ownerId},'Criar um novo personagem editável com as anotações de origem, sem copiar regras calculadas ou permissões Foundry.','Rascunho de personagem criado.');}}>Criar personagem a partir do modelo</button>
    </>}
    {message && <p role="status">{message}</p>}{error && <p role="alert" className="error">{error}</p>}
  </section>;
}
