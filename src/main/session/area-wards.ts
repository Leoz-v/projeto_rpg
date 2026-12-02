import { type DamageType, type Defenses, footprintInArea, placeArea } from 'rules-engine';
import { type Token, WORLD_UNITS_PER_CELL } from '../../shared/protocol';
import type { SessionContext } from './context';

/**
 * As áreas de característica que protegem os aliados dentro (Nature's
 * Sanctuary; nota 0114): o gabarito posto pelo uso, com a Resistência que a
 * ficha de quem usou tem por uma fonte e um lembrete (meia cobertura). Pela
 * posição atual no mapa, a cada dano e a cada ataque.
 */

const footprint = (token: Token) => ({ x: token.position.x / WORLD_UNITS_PER_CELL, y: token.position.y / WORLD_UNITS_PER_CELL, size: token.size });
const sideOf = (token: Token): 'players' | 'gm' => (token.characterId !== null || token.ownerIds.length > 0 ? 'players' : 'gm');

export function areaWards(ctx: SessionContext, token: Token): { resistances: { damageType: DamageType; name: string }[]; reminders: string[] } {
  const resistances: { damageType: DamageType; name: string }[] = [];
  const reminders: string[] = [];
  if (sideOf(token) !== 'players' || token.dead) return { resistances, reminders };
  for (const template of Object.values(ctx.current.templates)) {
    const source = template.source;
    if (!source || !('featureId' in source) || template.mapId !== token.mapId) continue;
    const character = ctx.current.characters[source.characterId];
    const sheet = character ? ctx.deps.characterSheet(character) : undefined;
    const use = sheet?.featureUses.find((f) => f.id === source.featureId);
    if (!sheet || !use?.areaAllies) continue;
    const from = template.fromTokenId !== undefined ? ctx.current.tokens[template.fromTokenId] : undefined;
    const shape = placeArea(template.area, { at: template.at, ...(from ? { from: footprint(from) } : {}) });
    if (!footprintInArea(shape, footprint(token))) continue;
    const { resistancesFrom, reminder } = use.areaAllies;
    if (resistancesFrom !== undefined) {
      for (const r of sheet.defenses.resistances) if (r.sources.some((s) => s.id === resistancesFrom)) resistances.push({ damageType: r.damageType, name: use.name });
    }
    if (reminder !== undefined) reminders.push(`${use.name}: ${reminder}`);
  }
  return { resistances, reminders };
}

/** As defesas com as Resistências das áreas que protegem o token. */
export function withAreaWards(ctx: SessionContext, token: Token, defenses: Defenses): Defenses {
  const { resistances } = areaWards(ctx, token);
  const added = resistances.filter((r) => !defenses.resistances.some((d) => d.damageType === r.damageType));
  if (added.length === 0) return defenses;
  const unique = [...new Map(added.map((r) => [r.damageType, r])).values()];
  return { ...defenses, resistances: [...defenses.resistances, ...unique.map((r) => ({ damageType: r.damageType, sources: [{ kind: 'rule' as const, id: 'area_ward', name: r.name }] }))] };
}
