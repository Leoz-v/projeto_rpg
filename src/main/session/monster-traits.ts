import { type AttacksAgainst, type ConditionRoll, type CreatureTraitRoll, creatureTraitAttacksAgainst, type NamedEffects, creatureTraitRoll, creatureTraits, isBloodied, type PredicateContext, type RollAgainst } from 'rules-engine';
import type { Token } from '../../shared/protocol';
import type { SessionContext } from './context';
import { alliedAuraEffects } from './monster-auras';

/**
 * Traços do bloco nas rolagens do Host (nota 0093): Magic Resistance, Pack
 * Tactics, Blood Frenzy, Bloodied Frenzy, Blurred Form. O `when` de cada
 * efeito é avaliado com o estado do monstro (condições, Sangrando), a rolagem
 * e, no ataque, o alvo e as posições no mapa. Funções do executor da sessão
 * (`HostSession`), sobre o `SessionContext`.
 */

/** O token está Sangrando; `undefined` sem PV conhecidos. */
export function tokenBloodied(token: Token): boolean | undefined {
  return token.hp ? isBloodied(token.hp.max, token.hp) : undefined;
}

/** O lado de um token na mesa: o dos jogadores (personagem ou token com dono) ou o do mestre. */
export const sideOf = (token: Token): 'players' | 'gm' => (token.characterId !== null || token.ownerIds.length > 0 ? 'players' : 'gm');

/**
 * Um aliado de quem ataca (o mesmo lado da mesa), sem estar Incapacitado nem
 * morto, a até 5 ft do alvo (Pack Tactics). Sem o atacante no mapa, desconhecido.
 */
export function allyNearTarget(ctx: SessionContext, attacker: Token | undefined, target: Token): boolean | undefined {
  if (!attacker || attacker.mapId !== target.mapId) return undefined;
  const side = sideOf(attacker);
  return Object.values(ctx.current.tokens).some((t) => {
    if (t.id === target.id || t.id === attacker.id || t.mapId !== target.mapId || t.dead || sideOf(t) !== side) return false;
    const distance = ctx.distanceBetween(t, target);
    return distance !== undefined && distance <= 5 && !ctx.conditionsOf(t).conditions.has('incapacitated');
  });
}

/** O alvo já perdeu PV; `undefined` sem PV conhecidos. */
export function targetInjured(ctx: SessionContext, target: Token): boolean | undefined {
  if (target.characterId !== null) return (ctx.current.characters[target.characterId]?.hp.damage ?? 0) > 0;
  return target.hp ? target.hp.damage > 0 : undefined;
}

/** O ataque que chega ou é feito: o tipo (arma ou magia) e o alcance. */
export interface IncomingAttack {
  kind: 'melee' | 'ranged' | 'spell';
  range?: 'melee' | 'ranged' | undefined;
}

/** Os traços do bloco do token, ou nenhum (personagem ou monstro fora do compêndio). */
export function traitsOf(ctx: SessionContext, token: Token): NamedEffects[] {
  const creature = token.characterId === null && token.monsterId !== null ? ctx.deps.creature(token.monsterId) : undefined;
  return creature ? creatureTraits(creature) : [];
}

/**
 * O que os traços do monstro fazem num Teste d20 dele. No ataque, `attack`
 * e o alvo dão o contexto de `attackKind`, `targetInjured` e `allyNearTarget`;
 * na salvaguarda, `against`.
 */
export function monsterTraitRoll(
  ctx: SessionContext,
  token: Token,
  roll: ConditionRoll,
  options: { against?: RollAgainst | undefined; attack?: IncomingAttack | undefined; target?: Token | undefined } = {},
): CreatureTraitRoll | undefined {
  // Os traços do monstro e as auras passivas dos aliados que o alcançam (Aura of Authority; nota 0101).
  const traits = [...traitsOf(ctx, token), ...alliedAuraEffects(ctx, token)];
  if (traits.length === 0) return undefined;
  const { target, attack, against } = options;
  const context: PredicateContext = {
    shield: false,
    conditions: ctx.conditionsOf(token).conditions,
    bloodied: tokenBloodied(token),
    roll: {
      ...(attack ? { attack: { kind: attack.kind, properties: [], range: attack.range } } : {}),
      ...(against ? { against } : {}),
      ...(target ? { target: { injured: targetInjured(ctx, target), allyNear: allyNearTarget(ctx, token, target) } } : {}),
    },
  };
  return creatureTraitRoll(traits, roll, context);
}

/** `attacks_against` dos traços do monstro alvo, contra o ataque que chega (Blurred Form, Greater Magic Resistance). */
export function monsterTraitAttacksAgainst(ctx: SessionContext, target: Token, attack: IncomingAttack | undefined): { list: AttacksAgainst[]; reminders: string[] } {
  const traits = traitsOf(ctx, target);
  if (traits.length === 0) return { list: [], reminders: [] };
  const context: PredicateContext = {
    shield: false,
    conditions: ctx.conditionsOf(target).conditions,
    bloodied: tokenBloodied(target),
    ...(attack ? { roll: { attack: { kind: attack.kind, properties: [], range: attack.range } } } : {}),
  };
  return creatureTraitAttacksAgainst(traits, context);
}
