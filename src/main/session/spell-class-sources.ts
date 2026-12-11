import { type IntentData, type PatchOp, type Role, toPointer } from '../../shared/protocol';
import { spellClassOptions } from '../../shared/spell-class-sources';
import { type SessionContext, violation } from './context';

export function assignSpellClassSource(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'spell.class_source'>): PatchOp[] {
  const character=ctx.ownCharacter(playerId,role,data.characterId);
  const previous=character.spellClassSources?.[data.spellId]??null;
  if(previous!==data.expectedClassId) throw violation('A fonte da magia mudou; atualize a ficha');
  if(data.classId!==null) {
    const sheet=ctx.deps.characterSheet(character);
    if(!sheet || !spellClassOptions(sheet.spellcasting,data.spellId).some(option=>option.classId===data.classId)) {
      throw violation('Esta classe não é uma fonte válida da magia');
    }
  }
  const sources=Object.fromEntries(Object.entries(character.spellClassSources??{}).filter(([id])=>id!==data.spellId));
  if(data.classId!==null) sources[data.spellId]=data.classId;
  return [{op:'add',path:toPointer('characters',character.id,'spellClassSources'),value:sources}];
}
