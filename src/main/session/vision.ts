import { canUseSheet } from '../../shared/sheet-access';
import type { Condition, CreatureType } from 'rules-engine/schemas';
import {
  creatureVisionProfile,
  deriveVisionProfile,
  enrichVisionProfile,
  resolveObserverTokenIdsWithSpectator,
  type ActorVisionDerivationInput,
  type TargetVisionActor,
  type VisionProfile,
  type VisionStatus,
} from 'rules-engine/vision';
import {
  DEFAULT_VISION_FEET,
  type GameMap,
  type SessionCharacter,
  type SessionState,
  type Token,
} from '../../shared/protocol';
import type { SessionDeps } from './context';
import { tokenBlock } from './token-block';
import { createSceneGeometryCache, type Scene3dGeometry } from './scene-geometry';

/** Com o Faerie Fire (nota 0142), o token não se beneficia de Invisível: os outros o veem. */
function outlined(conditions: Condition[], adjustments: readonly { effects: readonly { type: string }[] }[]): Condition[] {
  return adjustments.some((a) => a.effects.some((e) => e.type === 'revealed')) ? conditions.filter((c) => c !== 'invisible') : conditions;
}

/**
 * Resolução de `VisionProfile` e `TargetVisionActor` por token (porta 1-para-1 do `vision-5e`
 * integrada ao motor de regras) e cache imutável de documentos 3D por SHA-256 (nota 0081).
 */

export type Scene3dVisionData = Scene3dGeometry;

export interface SessionVisionResolver {
  profileFor(state: SessionState, token: Token, map: GameMap): VisionProfile;
  targetActorFor(state: SessionState, token: Token, map: GameMap): TargetVisionActor;
  observerIdsFor(state: SessionState, map: GameMap, tokens: readonly Token[], playerId: string): ReadonlySet<string>;
  sceneFor(map: GameMap): Scene3dVisionData;
}

export function isTokenControlledBy(
  token: { readonly ownerIds: readonly string[]; readonly characterId: string | null },
  characters: Readonly<Record<string, SessionCharacter>>,
  playerId: string,
): boolean {
  if (token.ownerIds.includes(playerId)) return true;
  return token.characterId !== null && canUseSheet(characters[token.characterId], playerId);
}

export function isTokenOwnedByAnyPlayer(
  token: { readonly ownerIds: readonly string[]; readonly characterId: string | null },
  characters: Readonly<Record<string, SessionCharacter>>,
): boolean {
  if (token.ownerIds.length > 0) return true;
  return token.characterId !== null && characters[token.characterId] !== undefined;
}

function collectManualTokenStatuses(
  token: Pick<Token, 'dead' | 'elevation' | 'visionStatuses'>,
): VisionStatus[] {
  const out: VisionStatus[] = [...token.visionStatuses];
  if (token.dead) out.push('defeated');
  if (token.elevation > 0 && !out.includes('flying') && !out.includes('hovering')) {
    out.push('hovering');
  }
  return out;
}

function creatureHasPoisonousAttack(creature: ReturnType<SessionDeps['creature']>): boolean {
  if (!creature) return false;
  for (const action of creature.actions) {
    if (action.kind !== 'attack') continue;
    if (action.damage.some((d) => d.type === 'poison')) return true;
  }
  return false;
}

/** Vision for an already resolved NPC, shared by Host visibility and sheet vitals. */
export function resolveNpcVisionProfile(creature: NonNullable<ReturnType<SessionDeps['creature']>>, token: Pick<Token, 'conditions' | 'visionFeet' | 'dead' | 'elevation'> & {
  readonly visionMode?: Token['visionMode']; readonly visionStatuses?: Token['visionStatuses']; readonly spellEffects?: Token['spellEffects'];
}): VisionProfile {
  const tokenConditions = outlined(token.conditions.active.map(c => c.condition), token.spellEffects ?? []);
  const manualStatuses = collectManualTokenStatuses({ dead: token.dead, elevation: token.elevation, visionStatuses: token.visionStatuses ?? [] });
  const preferredVisionMode = token.visionMode ?? null;
  const raw = creatureVisionProfile(creature, tokenConditions);
  const base =
    token.visionFeet !== null && !raw.blinded ? { ...raw, normalRangeFeet: token.visionFeet } : raw;
  const actorExtras: ActorVisionDerivationInput = {
    kind: 'npc',
    passivePerception: creature.passivePerception,
    features: creature.traits.map((t) => ({ name: t.name, description: t.description })),
    activeEffects: (token.spellEffects ?? []).map((a) => ({ name: a.name })),
    hasActiveSpellEffect: (token.spellEffects ?? []).some((a) => a.spell !== undefined),
    hasPoisonousAttack: creatureHasPoisonousAttack(creature),
    speaksLanguageOrTelepathy: typeof creature.languages === 'string' && creature.languages.trim().length > 0 && creature.languages.trim() !== '—',
  };
  return enrichVisionProfile({
    base,
    activeConditions: tokenConditions,
    manualStatuses,
    preferredVisionMode,
    actorExtras,
  });
}

export function resolveTokenVisionProfile(
  state: Pick<SessionState, 'characters' | 'content' | 'compendiumPackages'>,
  token: Pick<Token, 'characterId' | 'monsterId' | 'form' | 'shift' | 'conditions' | 'visionFeet' | 'dead' | 'elevation'> & {
    readonly visionMode?: Token['visionMode'];
    readonly visionStatuses?: Token['visionStatuses'];
    readonly spellEffects?: Token['spellEffects'];
  },
  deps: Pick<SessionDeps, 'characterSheet' | 'creature'>,
  defaultVisionFeet: number,
): VisionProfile {
  const manualStatuses = collectManualTokenStatuses({
    dead: token.dead,
    elevation: token.elevation,
    visionStatuses: token.visionStatuses ?? [],
  });
  const preferredVisionMode = token.visionMode ?? null;

  if (token.characterId !== null) {
    const character = state.characters[token.characterId];
    if (character) {
      const sheet = deps.characterSheet(character, state);
      const activeConditions = outlined(character.conditions.active.map((c) => c.condition), character.adjustments);
      if (sheet) {
        const base =
          token.visionFeet !== null && !sheet.vision.blinded
            ? { ...sheet.vision, normalRangeFeet: token.visionFeet }
            : sheet.vision;
        const actorExtras: ActorVisionDerivationInput = {
          kind: 'character',
          passivePerception: sheet.skills.perception.passive.total,
          features: [
            ...sheet.features.map((f) => ({ name: f.feature.name, description: f.feature.description })),
            ...sheet.feats.map((f) => ({ name: f.source.name })),
          ],
          activeEffects: character.adjustments.filter((a) => !a.suspendedEffects).map((a) => ({ name: a.name })),
          hasVisibleMagicItem: character.inventory.items.some((i) => i.equipped && i.attuned),
          hasActiveSpellEffect: character.adjustments.some((a) => a.spell !== undefined),
          speaksLanguageOrTelepathy: sheet.proficiencies.languages.length > 0,
        };
        return enrichVisionProfile({
          base,
          activeConditions,
          manualStatuses,
          preferredVisionMode,
          actorExtras,
        });
      }
      const base = deriveVisionProfile([], activeConditions);
      const withRange = !base.blinded ? { ...base, normalRangeFeet: token.visionFeet ?? defaultVisionFeet } : base;
      return enrichVisionProfile({
        base: withRange,
        activeConditions,
        manualStatuses,
        preferredVisionMode,
      });
    }
  }

  const tokenConditions = outlined(token.conditions.active.map((c) => c.condition), token.spellEffects ?? []);
  if (token.monsterId !== null) {
    const creature = tokenBlock((id) => deps.creature(id, state), token);
    if (creature) {
      return resolveNpcVisionProfile(creature, token);
    }
  }

  const fallback = deriveVisionProfile([], tokenConditions);
  const withRange = !fallback.blinded ? { ...fallback, normalRangeFeet: token.visionFeet ?? defaultVisionFeet } : fallback;
  return enrichVisionProfile({
    base: withRange,
    activeConditions: tokenConditions,
    manualStatuses,
    preferredVisionMode,
  });
}

/** Resolve os atributos de alvo (`TargetVisionActor`) para testes de detecção `vision-5e`. */
export function resolveTargetVisionActor(
  state: Pick<SessionState, 'characters' | 'content' | 'compendiumPackages'>,
  token: Token,
  profile: VisionProfile,
  deps: Pick<SessionDeps, 'creature'>,
): TargetVisionActor {
  let creatureType: CreatureType | null = null;
  if (token.characterId !== null) {
    creatureType = 'humanoid';
  } else if (token.monsterId !== null) {
    creatureType = tokenBlock((id) => deps.creature(id, state), token)?.type ?? null;
  }
  return {
    id: token.id,
    statuses: new Set(profile.statuses ?? []),
    creatureType,
  };
}

/**
 * Resolve quais tokens atuam como observadores para `playerId` no mapa, aplicando o Modo Espectador
 * (`vision-5e`): se todos os tokens do jogador estão mortos/petrificados/inconscientes, compartilha
 * a visão dos tokens dos demais jogadores.
 */
export function resolvePlayerObserverTokenIds(
  state: Pick<SessionState, 'characters' | 'content' | 'compendiumPackages'>,
  map: Pick<GameMap, 'id' | 'fog'>,
  tokens: readonly Token[],
  playerId: string,
  getProfile: (token: Token) => VisionProfile,
): ReadonlySet<string> {
  const mapTokens = tokens.filter((t) => t.mapId === map.id);
  const candidates = mapTokens.map((t) => {
    const profile = getProfile(t);
    return {
      id: t.id,
      hidden: t.hidden,
      hasSight: true,
      isOwnedByViewer: isTokenControlledBy(t, state.characters, playerId),
      isOwnedByAnyPlayer: isTokenOwnedByAnyPlayer(t, state.characters),
      statuses: new Set<VisionStatus>(profile.statuses ?? []),
    };
  });
  return resolveObserverTokenIdsWithSpectator(candidates, map.fog.spectatorMode);
}

/** Cria um resolvedor que compartilha a geometria imutável das cenas da sessão. */
export function createSessionVisionResolver(
  deps: Pick<SessionDeps, 'characterSheet' | 'creature' | 'readAsset'>,
  sceneGeometry = createSceneGeometryCache(deps),
): SessionVisionResolver {
  const sceneFor = (map: Pick<GameMap, 'scene3d'>): Scene3dVisionData => sceneGeometry.sceneFor(map);

  const profileFor = (state: SessionState, token: Token, map: GameMap): VisionProfile =>
    resolveTokenVisionProfile(state, token, deps, map.fog.visionFeet);

  const targetActorFor = (state: SessionState, token: Token, map: GameMap): TargetVisionActor =>
    resolveTargetVisionActor(state, token, profileFor(state, token, map), deps);

  const observerIdsFor = (
    state: SessionState,
    map: GameMap,
    tokens: readonly Token[],
    playerId: string,
  ): ReadonlySet<string> =>
    resolvePlayerObserverTokenIds(state, map, tokens, playerId, (t) => profileFor(state, t, map));

  return { profileFor, targetActorFor, observerIdsFor, sceneFor };
}

/** Resolve os perfis de visão atuais de todos os tokens presentes no estado (para IPC e tela). */
export function resolveAllTokenVisionProfiles(
  state: SessionState,
  deps: Pick<SessionDeps, 'characterSheet' | 'creature'>,
): Record<string, VisionProfile> {
  const out: Record<string, VisionProfile> = {};
  for (const token of Object.values(state.tokens)) {
    const map = state.maps[token.mapId];
    const fallbackFeet = map?.fog.visionFeet ?? DEFAULT_VISION_FEET;
    out[token.id] = resolveTokenVisionProfile(state, token, deps, fallbackFeet);
  }
  return out;
}
