import { MAX_COMBATANTS, type Combatant, type IntentData, type PatchOp, type SavedEncounter } from '../../shared/protocol';
import { linkedMemberPlaceholders, samePlaceholderSlot, variantPlaceholderSlots } from '../../shared/encounter-placeholders';
import { ordered } from './combat';
import { eventEntry } from './combat-dock';
import { templateInitiative } from './encounter-combat-plan';
import { type SessionContext, violation } from './context';

/** Marks an individual, already identified slot (or all included unreserved slots).
 * The event representation intentionally has no token, HP, actions or map position. */
export function reserveEncounterMembers(ctx:SessionContext,source:SavedEncounter,data:IntentData<'encounter.plan.placeholders'>):PatchOp[]{
  if(ctx.current.activeMapId!==source.mapId)throw violation('Ative o mapa do encontro');
  const variant=source.blueprint?.variants.find(v=>v.name===data.variant);
  if(!variant)throw violation('Variante não encontrada');
  const slots=variantPlaceholderSlots(variant);
  if(!slots)throw violation('Pré-role as quantidades variáveis antes de criar os marcadores');
  const combat=ctx.current.combat;
  const existing=linkedMemberPlaceholders(combat,source.id,variant.name);
  const wanted=data.memberKeys?slots.filter(slot=>data.memberKeys?.includes(slot.key)):slots;
  if(data.memberKeys&&wanted.length!==data.memberKeys.length)throw violation('Membro fora da composição incluída');
  const missing=wanted.filter(slot=>!existing.some(({link})=>samePlaceholderSlot(link,source.id,variant.name,slot.key)));
  if(data.memberKeys&&missing.length!==wanted.length)throw violation('Membro já possui marcador');
  if(!missing.length)throw violation('Nenhum membro incluído sem marcador');
  const events=!combat&&!data.memberKeys?(variant.combatPlan?.events??[]).map(event=>eventEntry(ctx,1,event)):[];
  if((combat?.combatants.length??0)+missing.length+events.length>MAX_COMBATANTS)throw violation('Limite de combatentes atingido');
  // Resolve and validate all slots before rolling any initiative.
  const creatures=missing.map(slot=>{
    const creature=ctx.deps.creature(slot.monsterId);
    if(!creature||!ctx.deps.monsterExists(slot.monsterId))throw violation('Criatura indisponível no compêndio');
    return creature;
  });
  const markers:Combatant[]=missing.map((slot,i)=>{
    const creature=creatures[i];
    if(!creature)throw violation('Criatura indisponível no compêndio');
    const initiative=slot.plan?.initiative??templateInitiative(ctx,slot.monsterId,slot.plan?.surprised??false);
    const art=ctx.deps.packageArtwork?.(ctx.current,'creature',slot.monsterId);
    const image=[art?.image,art?.token,...(art?.variants??[])].find(hash=>hash!==undefined&&ctx.deps.assetExists(hash));
    const name=(creature.name+' '+String(slot.slot+1)).slice(0,100);
    return {tokenId:ctx.deps.newId(),initiative:initiative.total,modifier:initiative.modifier,
      event:{name,...(image?{image}:{})},hidden:slot.plan?.hidden??false,
      ...(slot.plan?.surprised?{surprised:true}:{}),
      placeholder:{encounterId:source.id,variant:variant.name,row:slot.row,slot:slot.slot,monsterId:slot.monsterId}};
  });
  const order=ordered(ctx,[...(combat?.combatants??[]),...markers,...events],combat?.combatants[combat.turn]?.tokenId);
  return [ctx.replaceCombat(combat?{...combat,...order}:{preparing:true,round:1,...order,effects:[]})];
}
