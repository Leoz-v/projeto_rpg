import { availableUses } from 'rules-engine';
import { type BankedInspiration, type Intent, type PatchOp, type Role } from '../../shared/protocol';
import { type SessionContext, violation } from './context';
import { changeResource } from './resources';

type BankedIntent = Extract<Intent, {kind: 'banked_inspiration.configure' | 'banked_inspiration.source' | 'banked_inspiration.change'}>;

/** This is a projection of a derived resource, not a new pool or a reroll.
 * The same resource spending/restoration path handles the actual rules. */
export function mutateBankedInspiration(ctx: SessionContext, playerId: string, role: Role, intent: BankedIntent): PatchOp[] {
  const config: BankedInspiration = ctx.current.bankedInspiration ?? {enabled:false,gmOnly:true,sources:{}};
  const update = (value: BankedInspiration): PatchOp[] => [{op:'add',path:'/bankedInspiration',value}];
  if(intent.kind === 'banked_inspiration.configure') {
    ctx.requireGm(role);
    return update({...config,...intent.data});
  }
  if(!config.enabled) throw violation('Inspiração acumulada está desativada');
  if(config.gmOnly) ctx.requireGm(role);
  const character = ctx.ownCharacter(playerId,role,intent.data.characterId);
  if(intent.kind === 'banked_inspiration.source') {
    const sources = Object.fromEntries(Object.entries(config.sources).filter(([id]) => id !== character.id));
    if(intent.data.resourceId !== null) {
      const resourceId = intent.data.resourceId;
      const sheet = ctx.deps.characterSheet(character);
      if(!sheet?.resources.some(resource => resource.id === resourceId && resource.max > 0)) throw violation('Fonte de inspiração sem recurso disponível na ficha');
      sources[character.id] = resourceId;
    }
    return update({...config,sources});
  }
  const {resourceId,direction,expectedAvailable} = intent.data;
  if(config.sources[character.id] !== resourceId) throw violation('A fonte de inspiração mudou');
  const sheet = ctx.deps.characterSheet(character);
  const resource = sheet?.resources.find(r => r.id === resourceId && r.max > 0);
  if(!resource) throw violation('Fonte de inspiração não está mais disponível');
  if(availableUses(resource.max,character.resourcesSpent,resource.id) !== expectedAvailable) throw violation('Os usos da fonte mudaram');
  return changeResource(ctx,playerId,role,{kind:direction==='spend'?'resource.spend':'resource.restore',data:{characterId:character.id,resourceId}});
}
