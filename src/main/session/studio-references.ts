import { rollDice } from 'rules-engine';
import { MAX_JOURNAL_ENTRIES, toPointer, type PatchOp, type Role, type CharacterJournalEntry, type JournalDraft } from '../../shared/protocol';
import type { StudioReferenceIntentData } from '../../shared/protocol/studio-references';
import { type SessionContext, violation } from './context';
import { createCharacter } from './characters';

function entries(ctx:SessionContext, drafts:readonly JournalDraft[]):CharacterJournalEntry[] {
  return drafts.map(draft=>({...draft,id:ctx.deps.newId(),revision:1,updatedAt:ctx.deps.now()}));
}

/** Somente o mestre materializa referências de uma biblioteca local. Nenhum suplemento é executado. */
export function studioReferenceOps(ctx:SessionContext, playerId:string, role:Role, data:StudioReferenceIntentData):PatchOp[] {
  ctx.requireGm(role);
  if(data.action==='journal') {
    const target=data.target;
    if (target.kind==='character') {
      const actor=ctx.ownCharacter(playerId,role,target.id);
      const previous=actor.journal??[];
      if(previous.length+data.entries.length>MAX_JOURNAL_ENTRIES) throw violation('O diário não comporta todas as páginas selecionadas.');
      return [{op:'add',path:toPointer('characters',actor.id,'journal'),value:[...entries(ctx,data.entries),...previous]}];
    }
    const token=ctx.token(target.id);
    if(token.characterId!==null || token.monsterId===null) throw violation('O alvo não possui diário de NPC.');
    const previous=token.npcJournal??[];
    if(previous.length+data.entries.length>MAX_JOURNAL_ENTRIES) throw violation('O diário não comporta todas as páginas selecionadas.');
    return [{op:'add',path:toPointer('tokens',token.id,'npcJournal'),value:[...entries(ctx,data.entries),...previous]}];
  }
  if(data.action==='actor') {
    ctx.requireAsset(data.portrait);
    const ops=createCharacter(ctx,playerId,role,{name:data.name,...(data.ownerId?{ownerId:data.ownerId}:{})});
    const add=ops[0];
    if(!add || add.op!=='add' || typeof add.value!=='object' || add.value===null) throw violation('Não foi possível criar o personagem.');
    return [{...add,value:{...add.value,portrait:data.portrait??null,journal:entries(ctx,data.notes)}}];
  }
  const result=rollDice(data.table.formula,ctx.deps.rng);
  const match=data.table.rows.find(row=>result.total>=row.range[0] && result.total<=row.range[1]);
  return [ctx.appendChat({kind:'roll',...ctx.entryBase(playerId),formula:data.table.formula,label:data.table.name,
    visibility:data.visibility,rolls:result.rolls.map(die=>({sides:die.sides,value:die.value})),total:result.total,
    tableResult:match?.text??'Nenhum resultado para esta faixa.'})];
}
