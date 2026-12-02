import { type DerivedSheet, effectiveConditions, footprintInArea, placeArea, type SheetAllyAura } from 'rules-engine';
import { type SessionCharacter, type SessionState, type Token, WORLD_UNITS_PER_CELL } from '../../shared/protocol';

/**
 * Auras dos personagens para os aliados (nota 0113): Aura of Protection, com
 * o raio do Aura Expansion e os efeitos do Aura of Courage e do Aura of
 * Devotion. Pela distância no mapa, como as auras passivas dos monstros
 * (nota 0101). Sem dependência dos módulos da sessão: o contexto usa para
 * calcular a ficha dos aliados com os efeitos que os alcançam.
 */

type RawSheet = (character: SessionCharacter) => DerivedSheet | undefined;

/** O lado da mesa: o dos jogadores (personagem ou token com dono) ou o do mestre. */
const sideOf = (token: Token): 'players' | 'gm' => (token.characterId !== null || token.ownerIds.length > 0 ? 'players' : 'gm');

const footprint = (token: Token) => ({ x: token.position.x / WORLD_UNITS_PER_CELL, y: token.position.y / WORLD_UNITS_PER_CELL, size: token.size });

/** O token está na Emanação de `radius` ft em volta do dono (o dono, não). */
export function inEmanation(owner: Token, token: Token, radius: number): boolean {
  if (token.id === owner.id || token.mapId !== owner.mapId || token.dead) return false;
  return footprintInArea(placeArea({ shape: 'emanation', radius }, { at: { x: 0, y: 0 }, from: footprint(owner) }), footprint(token));
}

export interface ActiveAura {
  owner: Token;
  character: SessionCharacter;
  aura: SheetAllyAura;
}

/** As auras ativas no mapa: o dono vivo, no mapa e sem estar Incapacitado. */
export function activeAuras(state: SessionState, rawSheet: RawSheet): ActiveAura[] {
  return Object.values(state.tokens).flatMap((owner) => {
    const character = owner.characterId !== null ? state.characters[owner.characterId] : undefined;
    if (!character || owner.dead || character.deathSaves.dead) return [];
    if (effectiveConditions(character.conditions.active.map((c) => c.condition)).has('incapacitated')) return [];
    const auras = rawSheet(character)?.allyAuras ?? [];
    return auras.map((aura) => ({ owner, character, aura }));
  });
}

/** As auras de outros personagens que alcançam um destes tokens, do mesmo lado. */
export function aurasReaching(state: SessionState, rawSheet: RawSheet, tokens: readonly Token[], exceptCharacterId?: string): ActiveAura[] {
  return activeAuras(state, rawSheet).filter(
    ({ owner, character, aura }) => character.id !== exceptCharacterId && tokens.some((t) => sideOf(t) === sideOf(owner) && inEmanation(owner, t, aura.radius)),
  );
}

/**
 * O personagem com as auras dos aliados que o alcançam, como ajustes a mais
 * (só para a ficha que o Host calcula; o estado não muda).
 */
export function withAllyAuras(state: SessionState, rawSheet: RawSheet, character: SessionCharacter): SessionCharacter {
  const tokens = Object.values(state.tokens).filter((t) => t.characterId === character.id);
  if (tokens.length === 0) return character;
  const reaching = aurasReaching(state, rawSheet, tokens, character.id).filter((a) => a.aura.effects.length > 0);
  if (reaching.length === 0) return character;
  return {
    ...character,
    adjustments: [
      ...character.adjustments,
      ...reaching.map(({ character: owner, aura }) => ({ id: `${owner.id}-${aura.id}`, name: `${aura.name} (${owner.name})`.slice(0, 100), effects: aura.effects })),
    ],
  };
}

/**
 * As auras dos personagens que alcançam um token de monstro aliado, como os
 * efeitos de magia dele (o bônus nas salvaguardas que o Host rola).
 */
export function characterAurasOnToken(state: SessionState, rawSheet: RawSheet, token: Token): Token['spellEffects'] {
  if (token.characterId !== null) return [];
  return aurasReaching(state, rawSheet, [token])
    .filter((a) => a.aura.effects.length > 0)
    .map(({ character, aura }) => ({ id: `${character.id}-${aura.id}`, name: `${aura.name} (${character.name})`.slice(0, 100), effects: aura.effects }));
}
