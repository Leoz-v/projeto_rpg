import { AREA_ROUND_SECONDS } from 'rules-engine';
import { concentrationMatchesLink, type AreaTemplate, type Combat, type PatchOp, toPointer } from '../../shared/protocol';
import type { SessionContext } from './context';

type Lifetime = NonNullable<AreaTemplate['lifetime']>;
const remove = (template: AreaTemplate): PatchOp => ({ op: 'remove', path: toPointer('templates', template.id) });
const update = (template: AreaTemplate, lifetime: Lifetime): PatchOp => ({ op: 'replace', path: toPointer('templates', template.id), value: { ...template, lifetime } });

function elapse(template: AreaTemplate, lifetime: Lifetime, seconds: number): PatchOp {
  const remaining = lifetime.remainingSeconds;
  if (remaining === undefined) return update(template, lifetime);
  return remaining <= seconds ? remove(template) : update(template, { ...lifetime, remainingSeconds: remaining - seconds });
}

/** Tempo de jogo, nunca o relógio real ou tempo gasto pelos jogadores. */
export function advanceAreaTime(ctx: SessionContext, seconds: number): PatchOp[] {
  if (seconds <= 0) return [];
  return Object.values(ctx.current.templates).flatMap(template => {
    const lifetime = template.lifetime;
    return lifetime?.remainingSeconds !== undefined ? [elapse(template, lifetime, seconds)] : [];
  });
}

/** Conta rodadas completas a partir do turno de colocação (ou início do combate). */
export function advanceAreaRound(ctx: SessionContext, before: Combat): PatchOp[] {
  const combat = ctx.current.combat;
  const incoming = combat?.combatants[combat.turn];
  const outgoing = before.combatants[before.turn];
  if (!combat || combat.preparing || !incoming || !outgoing) return [];
  return Object.values(ctx.current.templates).flatMap(template => {
    const lifetime = template.lifetime;
    if (lifetime?.remainingSeconds === undefined) return [];
    const anchor = lifetime.anchor ?? { tokenId: outgoing.tokenId, round: before.round };
    const present = combat.combatants.some(c => c.tokenId === anchor.tokenId);
    // Se o combatente de referência saiu, use a próxima rodada e fixe nova referência.
    const due = combat.round > anchor.round && (present ? incoming.tokenId === anchor.tokenId : combat.round > before.round);
    if (due) return [elapse(template, { ...lifetime, anchor: { tokenId: present ? anchor.tokenId : incoming.tokenId, round: combat.round } }, AREA_ROUND_SECONDS)];
    return lifetime.anchor ? [] : [update(template, { ...lifetime, anchor })];
  });
}

/** Condições de término independentes do chat; não apaga áreas sem concentração. */
export function endedAreaLifetimes(ctx: SessionContext): PatchOp[] {
  return Object.values(ctx.current.templates).flatMap(template => {
    const lifetime = template.lifetime;
    if (!lifetime) return [];
    const link = lifetime.concentration;
    if (link) {
      const caster = 'tokenId' in link.caster ? ctx.current.tokens[link.caster.tokenId] : ctx.current.characters[link.caster.characterId];
      if (!concentrationMatchesLink(caster?.concentration, link)) return [remove(template)];
    }
    if (lifetime.anchor && (!ctx.current.combat || ctx.current.combat.preparing)) {
      const next = { ...lifetime };
      delete next.anchor;
      return [update(template, next)];
    }
    return [];
  });
}
