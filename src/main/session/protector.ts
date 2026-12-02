import { availableUses } from 'rules-engine';
import { type PatchOp, toPointer } from '../../shared/protocol';
import type { SessionContext } from './context';

/**
 * Gift of the Protectors (nota 0112): quem tem a marca de um personagem com o
 * `zero_hp_ward` e cai a 0 PV sem morrer fica com os PV do efeito, gastando o
 * uso dele. Sem dependência dos outros módulos da sessão (a vitalidade e o
 * dano dos monstros usam).
 */

/** As chaves das marcas de vários: `<id>_1`, `<id>_2`... */
export const manyMarkKeys = (marks: Readonly<Record<string, unknown>>, id: string): string[] =>
  Object.keys(marks).filter((k) => k.startsWith(`${id}_`) && /^\d+$/.test(k.slice(id.length + 1)));

export interface Ward {
  hp: number;
  /** Gasta o uso de quem protege e registra no chat. */
  ops: (playerId: string, targetName: string) => PatchOp[];
}

/** O primeiro personagem que protege um destes tokens, com o uso à mão. */
export function zeroHpWard(ctx: SessionContext, tokenIds: readonly string[]): Ward | undefined {
  for (const character of Object.values(ctx.current.characters)) {
    const sheet = ctx.deps.characterSheet(character);
    const ward = sheet?.zeroHpWard;
    if (!sheet || !ward || character.deathSaves.dead) continue;
    const resource = sheet.resources.find((r) => r.id === ward.resourceId);
    if (!resource || availableUses(resource.max, character.resourcesSpent, resource.id) < 1) continue;
    const keys = [ward.mark, ...manyMarkKeys(character.marks, ward.mark)];
    if (!keys.some((k) => { const m = character.marks[k]; return m !== undefined && tokenIds.includes(m.tokenId); })) continue;
    return {
      hp: ward.hp,
      ops: (playerId, targetName) => [
        { op: 'replace', path: toPointer('characters', character.id, 'resourcesSpent'), value: { ...character.resourcesSpent, [resource.id]: Math.min(character.resourcesSpent[resource.id] ?? 0, resource.max) + 1 } },
        ctx.appendChat({
          kind: 'feature_used',
          ...ctx.entryBase(playerId),
          characterId: character.id,
          characterName: character.name,
          featureName: ward.name.slice(0, 100),
          featureId: ward.mark,
          notes: [`${targetName} cai a ${ward.hp} PV em vez de 0`.slice(0, 200), `${resource.name}: ${availableUses(resource.max, character.resourcesSpent, resource.id) - 1}/${resource.max}`],
        }),
      ],
    };
  }
  return undefined;
}
