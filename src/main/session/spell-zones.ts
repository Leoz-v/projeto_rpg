import { footprintInArea, placeArea } from 'rules-engine';
import { concentrationMatchesCast, type AreaTemplate, type PatchOp, type SpellEffectPart, type SpellZoneCast, type Token } from '../../shared/protocol';
import { rollSaves } from './attacks';
import { applySpellFailure } from './casting';
import type { SessionContext } from './context';
import { footprintOf } from './templates';

/**
 * As áreas de magia que ficam no mapa (nota 0146): a parte `save` com `zone`
 * (Stinking Cloud, Sleet Storm) rola sozinha a salvaguarda de quem começa o
 * turno no gabarito da magia e, com `enter`, de quem entra nele, no combate;
 * uma vez por gabarito, criatura e turno. A falha é a da parte, como pelo
 * botão. Funções do executor da sessão (`HostSession`), sobre o `SessionContext`.
 */

type SavePart = Extract<SpellEffectPart, { kind: 'save' }>;

interface Zone {
  template: AreaTemplate;
  entry: SpellZoneCast;
  partIndex: number;
  part: SavePart;
}

/** A magia ainda vale: quem conjurou segue no mapa e, se é de Concentração, concentrado nela. */
function stillActive(ctx: SessionContext, entry: SpellZoneCast): boolean {
  const spellId = entry.effect.spellId;
  if (entry.tokenId !== undefined) {
    const token = ctx.current.tokens[entry.tokenId];
    return token !== undefined && (!entry.concentration || concentrationMatchesCast(token.concentration, spellId, entry.id));
  }
  const character = entry.characterId !== undefined ? ctx.current.characters[entry.characterId] : undefined;
  return character !== undefined && (!entry.concentration || concentrationMatchesCast(character.concentration, spellId, entry.id));
}

/** Os gabaritos de magia com `zone` no mapa do token. */
function zonesOn(ctx: SessionContext, mapId: string): Zone[] {
  return Object.values(ctx.current.templates).flatMap((template) => {
    const { source } = template;
    if (template.mapId !== mapId || !template.lasting || !source || !('entryId' in source)) return [];
    const entry = template.spellZone;
    const part = entry?.effect.parts[source.part];
    if (!entry || entry.id !== source.entryId || part?.kind !== 'save' || !part.zone || !stillActive(ctx, entry)) return [];
    return [{ template, entry, partIndex: source.part, part }];
  });
}

/** O token (na posição dada) está dentro do gabarito. */
function inside(ctx: SessionContext, template: AreaTemplate, token: Token): boolean {
  if (token.dead || token.mapId !== template.mapId) return false;
  const from = template.fromTokenId !== undefined ? ctx.current.tokens[template.fromTokenId] : undefined;
  const shape = placeArea(template.area, { at: template.at, ...(from ? { from: footprintOf(from) } : {}) });
  return footprintInArea(shape, footprintOf(token));
}

/** A salvaguarda da área para o token, uma vez no turno em andamento; anota o turno no combate. */
function zoneSave(ctx: SessionContext, playerId: string, zone: Zone, tokenId: string, why: string): PatchOp[] {
  const combat = ctx.current.combat;
  const token = ctx.current.tokens[tokenId];
  const turnTokenId = combat?.combatants[combat.turn]?.tokenId;
  if (!combat || combat.preparing || !token || turnTokenId === undefined) return [];
  const done = combat.zoneSaves ?? [];
  const current = (z: (typeof done)[number]): boolean => z.round === combat.round && z.turnTokenId === turnTokenId;
  const siblings = new Set(Object.values(ctx.current.templates).filter(t => {
    const source = t.source;
    return source && 'entryId' in source && source.entryId === zone.entry.id && source.part === zone.partIndex;
  }).map(t => t.id));
  const spellOf = { entryId: zone.entry.id, part: zone.partIndex };
  if (done.some(z => current(z) && z.tokenId === tokenId &&
    (z.spellOf ? z.spellOf.entryId === spellOf.entryId && z.spellOf.part === spellOf.part : siblings.has(z.templateId)))) return [];
  const { entry, part } = zone;
  const effect = entry.effect;
  const mark = ctx.replaceCombat({ ...combat, zoneSaves: [...done.filter(current), { templateId: zone.template.id, spellOf, tokenId, round: combat.round, turnTokenId }].slice(-200) });
  const [condition] = part.onFailConditions;
  const saves = rollSaves(ctx, playerId, {
    actorName: entry.characterName,
    effect: {
      name: `${entry.spellName}: ${why}`.slice(0, 100),
      ability: part.ability,
      dc: effect.saveDc,
      damage: part.damage.flatMap((d) => (typeof d.type === 'string' ? [{ dice: d.dice, type: d.type }] : [])),
      onSuccess: part.onSuccess,
      conditions: part.onFailConditions,
    },
    targets: [token],
    against: { source: 'spell', ...(condition ? { condition } : {}) },
    visibility: 'public',
    spellOf,
    pending: { spell: { ...spellOf, zone: entry } },
  });
  const failed = saves.failed;
  return ctx.inSequence([mark, ...saves.ops], failed.length > 0 ? [() => applySpellFailure(ctx, playerId, { ...spellOf, zone: entry }, failed, saves.entryId)] : []);
}

/** No início do turno do token: as áreas em que ele está. */
export function zoneSavesAtStart(ctx: SessionContext, playerId: string, tokenId: string): PatchOp[] {
  const token = ctx.current.tokens[tokenId];
  if (!token || !ctx.current.combat) return [];
  const zones = zonesOn(ctx, token.mapId).filter((z) => inside(ctx, z.template, token));
  return ctx.inSequence(
    [],
    zones.map((z) => () => zoneSave(ctx, playerId, z, tokenId, 'começou o turno na área')),
  );
}

/** O token se moveu (`before`: onde estava): as áreas com `enter` em que ele entrou. */
export function zoneSavesOnEnter(ctx: SessionContext, playerId: string, before: Token): PatchOp[] {
  const token = ctx.current.tokens[before.id];
  if (!token || !ctx.current.combat) return [];
  const onMap = zonesOn(ctx, token.mapId);
  const zones = onMap.filter(z => z.part.zone?.enter === true && inside(ctx, z.template, token) &&
    !(before.mapId === token.mapId && onMap.some(other => other.entry.id === z.entry.id && other.partIndex === z.partIndex && inside(ctx, other.template, before))));
  return ctx.inSequence(
    [],
    zones.map((z) => () => zoneSave(ctx, playerId, z, token.id, 'entrou na área')),
  );
}
