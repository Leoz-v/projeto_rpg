import { areaDurationSeconds, type Area, footprintInArea, type Footprint, itemActivities, itemUse, placeArea } from 'rules-engine';
import { concentrationMatchesCast, type AreaTemplate, type IntentData, type PatchOp, type Role, type Token, toPointer, WORLD_UNITS_PER_CELL } from '../../shared/protocol';
import { type SessionContext, notAllowed, violation } from './context';

/**
 * Gabaritos de área no mapa (nota 0099): quem conjura posiciona a área da
 * magia ou da ação do monstro, todos veem, e o Host propõe os alvos (quem tem
 * alguma célula dentro; a geometria é do motor, `rules-engine/areas`). O
 * gabarito sai quando o efeito é resolvido, menos o que dura (Fog Cloud), que
 * sai ao expirar ou pela mão de quem o pôs ou do mestre. Funções do executor da sessão
 * (`HostSession`), sobre o `SessionContext`.
 */

/** Onde o token está no grid, em quadrados. */
export const footprintOf = (token: Token): Footprint => ({ x: token.position.x / WORLD_UNITS_PER_CELL, y: token.position.y / WORLD_UNITS_PER_CELL, size: token.size });

/** As formas que partem de quem conjura. */
const fromCaster = (area: Area): boolean => area.shape === 'cone' || area.shape === 'line' || area.shape === 'emanation' || (area.shape === 'cube' && area.origin === 'self');

interface Origin {
  area: Area;
  label: string;
  lasting: boolean;
  lifetime?: AreaTemplate['lifetime'];
  spellZone?: AreaTemplate['spellZone'];
  /** De quem parte, se a origem diz (quem conjurou, o monstro). */
  caster?: Token | undefined;
}

export function placeTemplate(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'template.place'>): PatchOp[] {
  const map = ctx.current.maps[data.mapId];
  if (!map) throw violation('Mapa não encontrado');
  const origin = originOf(ctx, playerId, role, data, map.id);
  const from = data.fromTokenId !== undefined ? ctx.token(data.fromTokenId) : origin.caster;
  if (from && from.mapId !== map.id) throw violation('Quem conjura está em outro mapa');
  if (fromCaster(origin.area) && !from) throw violation('Esta área parte de quem conjura: ponha o token no mapa');
  const shape = placeArea(origin.area, { at: data.at, ...(from ? { from: footprintOf(from) } : {}) });
  const targets = Object.values(ctx.current.tokens).filter((t) => t.mapId === map.id && !t.dead && footprintInArea(shape, footprintOf(t)));
  const group = data.source !== undefined ? Object.values(ctx.current.templates).filter((t) => sameSource(t.source, data.source)) : [];
  const count = data.source && 'entryId' in data.source && 'count' in origin.area ? origin.area.count ?? 1 : 1;
  const index = data.areaIndex ?? 0;
  if (!Number.isInteger(index) || index < 0 || index >= count) throw violation('Índice de área inválido');
  if (count > 1 && group.some(t => t.mapId !== map.id)) throw violation('As áreas da mesma parte devem estar no mesmo mapa');
  const replaced = group.filter(t => (t.areaIndex ?? 0) === index);
  // Todas as áreas da parte compartilham o relógio; reposicionar não reinicia duração.
  const lifetime = group[0]?.lifetime ?? origin.lifetime;
  const template: AreaTemplate = {
    id: ctx.deps.newId(),
    mapId: map.id,
    authorId: playerId,
    label: origin.label.slice(0, 100),
    area: origin.area,
    at: data.at,
    ...(from ? { fromTokenId: from.id } : {}),
    ...(data.source ? { source: data.source } : {}),
    ...(count > 1 ? { areaIndex: index } : {}),
    targets: targets.map((t) => t.id).slice(0, 500),
    lasting: origin.lasting,
    ...(lifetime ? { lifetime } : {}),
    ...(origin.spellZone ? { spellZone: origin.spellZone } : {}),
  };
  // Posicionar de novo o mesmo índice troca somente esse gabarito.
  return [...replaced.map((t): PatchOp => ({ op: 'remove', path: toPointer('templates', t.id) })), { op: 'add', path: toPointer('templates', template.id), value: template }];
}

/** A área, o nome e se dura, pela origem: a parte da magia conjurada, a ação do monstro, ou a área livre. */
function originOf(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'template.place'>, mapId: string): Origin {
  const { source } = data;
  if (source && 'entryId' in source) {
    const cast = ctx.current.chat.find((e) => e.id === source.entryId);
    if (cast?.kind !== 'spell_cast' || !cast.effect) throw violation('A magia não está no chat');
    if (role !== 'gm' && cast.authorId !== playerId) throw notAllowed('Só quem conjurou posiciona a área');
    if (!cast.effect.parts[source.part]) throw violation('Parte da magia não encontrada');
    const area = cast.effect.area;
    if (!area) throw violation(`${cast.spellName} não tem área de efeito`);
    const caster =
      cast.tokenId !== undefined
        ? ctx.current.tokens[cast.tokenId]
        : Object.values(ctx.current.tokens).find((t) => t.characterId !== null && t.characterId === cast.characterId && t.mapId === mapId);
    const lasting = !/^instant/i.test(cast.duration);
    const seconds = lasting ? areaDurationSeconds(cast.duration) : undefined;
    const owner: NonNullable<NonNullable<AreaTemplate['lifetime']>['concentration']>['caster'] | undefined =
      cast.tokenId !== undefined ? { tokenId: cast.tokenId } : cast.characterId !== undefined ? { characterId: cast.characterId } : undefined;
    const activeCaster = owner ? ('tokenId' in owner ? ctx.current.tokens[owner.tokenId] : ctx.current.characters[owner.characterId]) : undefined;
    if (cast.concentration && !concentrationMatchesCast(activeCaster?.concentration, cast.effect.spellId, cast.id)) throw violation('A concentração desta conjuração terminou');
    const castingId = activeCaster?.concentration?.castingId;
    const concentration = lasting && cast.concentration && owner
      ? { spellId: cast.effect.spellId, caster: owner, ...(castingId !== undefined ? { castingId } : {}) }
      : undefined;
    const combat = ctx.current.combat;
    const turn = combat && !combat.preparing ? combat.combatants[combat.turn] : undefined;
    const lifetime = lasting ? {
      ...(seconds !== undefined ? { remainingSeconds: seconds } : {}),
      ...(seconds !== undefined && combat && turn ? { anchor: { tokenId: turn.tokenId, round: combat.round } } : {}),
      ...(concentration ? { concentration } : {}),
    } : undefined;
    const part = cast.effect.parts[source.part];
    const spellZone: AreaTemplate['spellZone'] = lasting && part?.kind === 'save' && part.zone ? {
      id: cast.id,
      ...(cast.characterId !== undefined ? { characterId: cast.characterId } : {}),
      ...(cast.tokenId !== undefined ? { tokenId: cast.tokenId } : {}),
      characterName: cast.characterName,
      spellName: cast.spellName,
      concentration: cast.concentration,
      effect: cast.effect,
    } : undefined;
    return { area, label: cast.spellName, lasting, caster, lifetime, ...(spellZone ? { spellZone } : {}) };
  }
  if (source && 'featureId' in source) {
    // A área de uma característica usada (Nature's Sanctuary; nota 0114): dura até alguém tirar.
    const { character, sheet } = ctx.sheetOf(playerId, role, source.characterId);
    const use = sheet.featureUses.find((f) => f.id === source.featureId);
    if (!use?.area) throw violation('Característica sem área de efeito');
    const caster = Object.values(ctx.current.tokens).find((t) => t.characterId === character.id && t.mapId === mapId);
    return { area: use.area, label: use.name, lasting: true, caster };
  }
  if (source && 'characterId' in source) {
    // Um item do inventário com área no uso (Horn of Blasting; nota 0102).
    const character = ctx.ownCharacter(playerId, role, source.characterId);
    const entry = character.inventory.items.find((i) => i.instanceId === source.instanceId);
    const item = entry ? ctx.deps.item(entry.itemId) : undefined;
    const area = item && entry ? itemUse(item, entry.variantId, source.activityId)?.area : undefined;
    if (!item || !entry || !area) throw violation('Item sem área de efeito');
    const caster = Object.values(ctx.current.tokens).find((t) => t.characterId === character.id && t.mapId === mapId);
    return { area, label: itemActivities(item, entry.variantId).find(a => a.id === source.activityId)?.name ?? item.name, lasting: false, caster };
  }
  if (source) {
    const token = ctx.token(source.tokenId);
    if (role !== 'gm' && !token.ownerIds.includes(playerId)) throw notAllowed('Você não controla este token');
    const action = ctx.blockOf(token)?.actions.find((a) => a.id === source.actionId);
    if (action?.kind !== 'save' || !action.area) throw violation('Ação sem área de efeito no bloco do monstro');
    return { area: action.area, label: `${action.name} (${token.name})`, lasting: false, caster: token };
  }
  if (!data.area) throw violation('Informe a área');
  return { area: data.area, label: data.label ?? 'Área', lasting: true };
}

const sameSource = (a: AreaTemplate['source'], b: AreaTemplate['source']): boolean => a !== undefined && b !== undefined && JSON.stringify(a) === JSON.stringify(b);

export function removeTemplate(ctx: SessionContext, playerId: string, role: Role, templateId: string): PatchOp[] {
  const template = ctx.current.templates[templateId];
  if (!template) throw violation('O gabarito já saiu');
  if (role !== 'gm' && template.authorId !== playerId) throw notAllowed('Só quem pôs o gabarito, ou o mestre, o tira');
  return [{ op: 'remove', path: toPointer('templates', templateId) }];
}

/** As áreas instantâneas da mesma parte saem juntas, sem aplicar o efeito novamente. */
export function settleSpellTemplates(ctx: SessionContext, data: IntentData<'spell.effect'>): PatchOp[] {
  if (data.templateId === undefined) return [];
  const template = ctx.current.templates[data.templateId];
  const source = { entryId: data.entryId, part: data.part };
  if (!template || !sameSource(template.source, source)) throw violation('Gabarito não pertence a esta parte da magia');
  return Object.values(ctx.current.templates)
    .filter(t => !t.lasting && sameSource(t.source, source))
    .map(t => ({ op: 'remove', path: toPointer('templates', t.id) }));
}

/** Depois de resolver o efeito com os alvos do gabarito: ele sai, se não dura. */
export function settleTemplate(ctx: SessionContext, templateId: string | undefined): PatchOp[] {
  if (templateId === undefined) return [];
  const template = ctx.current.templates[templateId];
  return template && !template.lasting ? [{ op: 'remove', path: toPointer('templates', templateId) }] : [];
}
