import { defaultMaxCr, type Environment, generateEncounter, SUGGESTED_ENVIRONMENTS, encounterDifficulty } from 'rules-engine';
import type { EncounterRequest, Intent, PartyRequest, PatchOp, Role } from '../../shared/protocol';
import { MAX_MONSTER_ENVIRONMENTS } from '../../shared/roll-tables';
import { type SessionContext, violation } from './context';

const environmentsOf = (ctx: SessionContext, id: string): readonly Environment[] => ctx.current.monsterEnvironments?.[id] ?? SUGGESTED_ENVIRONMENTS.get(id) ?? [];

export function partyLevels(ctx: SessionContext, party: PartyRequest): number[] {
  if ('count' in party) return Array.from({ length: party.count }, () => party.level);
  const levels = party.characterIds.flatMap((id) => {
    const character = ctx.current.characters[id];
    if (!character) throw violation('Personagem não encontrado');
    const level = ctx.deps.characterSheet(character)?.level ?? 0;
    return level > 0 ? [level] : [];
  });
  if (levels.length === 0) throw violation('Nenhum personagem escolhido tem nível; informe o tamanho e o nível do grupo');
  return levels;
}

/** Sorteia um grupo dentro do orçamento de XP (nota 0327). O resultado é uma entrada do chat só do mestre. */
export function generateEncounterEntry(ctx: SessionContext, playerId: string, role: Role, request: EncounterRequest): PatchOp[] {
  ctx.requireGm(role);
  const creatures = ctx.deps.compendium?.(ctx.current).creatures ?? [];
  const levels = partyLevels(ctx, request.party);
  const { environment, creatureType, difficulty, minCr, maxCr } = request;
  const candidates = creatures.filter((each) => (creatureType === undefined || each.type === creatureType)
    && (environment === undefined || environmentsOf(ctx, each.id).includes(environment)));
  const made = generateEncounter(candidates, levels, difficulty, ctx.deps.rng, { min: minCr, max: maxCr });
  if (!made) throw violation(maxCr === undefined
    ? `Nenhuma criatura até ND ${defaultMaxCr(levels)} serve para este pedido. Troque o ambiente ou o tipo, ou informe o ND máximo`
    : 'Nenhuma criatura serve para este pedido. Troque o ambiente, o tipo, o ND ou a dificuldade');
  const names = new Map(creatures.map((each) => [each.id, each.name.slice(0, 100)]));
  return [ctx.appendChat({
    kind: 'encounter_generated', ...ctx.entryBase(playerId), request, xp: made.xp, onTarget: encounterDifficulty(levels, made.xp) === difficulty,
    creatures: made.creatures.map(({ monsterId, count }) => ({ monsterId, name: names.get(monsterId) ?? monsterId, count })),
  })];
}

/** O mestre muda onde uma criatura aparece; `null` volta à sugestão. */
export function setMonsterEnvironments(ctx: SessionContext, role: Role, { monsterId, environments }: Extract<Intent, { kind: 'monster_environments.set' }>['data']): PatchOp[] {
  ctx.requireGm(role);
  const current = ctx.current.monsterEnvironments ?? {};
  // Voltar à sugestão vale também para uma criatura que saiu do compêndio.
  if (environments !== null && !ctx.deps.monsterExists(monsterId)) throw violation('Monstro não encontrado no compêndio');
  const next = Object.fromEntries(Object.entries(current).filter(([id]) => id !== monsterId));
  if (environments !== null) next[monsterId] = environments;
  if (Object.keys(next).length > MAX_MONSTER_ENVIRONMENTS) throw violation('Criaturas demais com ambiente próprio nesta campanha');
  return [{ op: 'add', path: '/monsterEnvironments', value: next }];
}
