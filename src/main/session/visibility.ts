import {
  DEFAULT_VISION_PROFILE,
  DETECTION_LEVELS,
  type TargetDetectionResult,
  type TargetVisionActor,
  type VisionProfile,
} from 'rules-engine/vision';
import {
  AreaTemplateSchema,
  type AreaTemplate,
  type ChatEntry,
  ChatEntrySchema,
  type Combat,
  CombatSchema,
  computeMapLightGrid,
  decodeFogBits,
  evaluateTokenDetectionByPlayer,
  type GameMap,
  type MapFog,
  MapFogSchema,
  type MapLightGrid,
  MapSchema,
  type PatchOp,
  resolveActiveLightSources,
  type Role,
  type SessionCharacter,
  type SessionState,
  type TerrainHeightfield,
  type Token,
  TokenSchema,
  toPointer,
  NO_MONSTER_USES,
  type WallSegment,
} from '../../shared/protocol';
import { createSessionVisionResolver, type SessionVisionResolver } from './vision';

/**
 * Visibilidade por cliente (docs/network-protocol.md, seção 2.12): o mestre vê
 * tudo. Para os outros jogadores:
 * - a rolagem secreta vira `hidden_roll` na mesma posição (quem rolou sempre vê a própria);
 * - os PV de tokens que não são personagens (monstros) chegam como `null`,
 *   a menos que o jogador seja dono do token; os usos limitados (`uses`), vazios;
 * - as filas de combate são filtradas pela detecção de cada jogador;
 * - a iniciativa de tokens que não são personagens só chega ao mestre e aos
 *   donos do token: a ordem do combate é de todos, o valor não;
 * - em `maps[id].fog.explored`, cada jogador só recebe a própria entrada;
 * - tokens ocultos pelo mestre (`hidden: true`) nunca chegam a jogadores, nem
 *   na ordem do combate, nem nas entradas do log (nota 0071);
 * - tokens que o jogador não controla só chegam quando percebidos pelo jogador
 *   (fora da névoa manual e, com névoa automática ativa, respeitando alcance da ficha,
 *   luz efetiva, sentidos como Darkvision/Blindsight/Tremorsense/Truesight e oclusão).
 */

export interface Viewer {
  playerId: string;
  role: Role;
}

const FALLBACK_VISION = createSessionVisionResolver({
  characterSheet: () => undefined,
  creature: () => undefined,
});

interface MapVisionContext {
  readonly lightGrid: MapLightGrid;
  readonly manualFogBits: Uint8Array;
  readonly heightfield: TerrainHeightfield | null;
  readonly profiles: Map<string, VisionProfile>;
  readonly targets: Map<string, TargetVisionActor>;
  readonly observerIdsByPlayer: Map<string, ReadonlySet<string>>;
}

/** Os campos de uma entrada do log que citam tokens, sejam quais forem os tipos. */
interface EntryRefs {
  id: string;
  tokenId?: string | undefined;
  targetTokenId?: string | undefined;
  target?: unknown;
  attackerName?: string | undefined;
  casterName?: string | undefined;
  actorName?: string | undefined;
  sourceName?: string | undefined;
  results?: readonly { tokenId?: string | undefined; targetTokenId?: string }[] | undefined;
}

const ACTOR_FIELDS = ['attackerName', 'casterName', 'actorName', 'sourceName'] as const;
const UNKNOWN_ACTOR = 'Desconhecido';

function targetIds(refs: Omit<EntryRefs, 'id'>): string[] {
  const target = refs.target;
  const nested = typeof target === 'object' && target !== null && 'tokenId' in target && typeof target.tokenId === 'string' ? [target.tokenId] : [];
  return [refs.tokenId, refs.targetTokenId, ...nested].filter((id) => id !== undefined);
}

/**
 * Marca as entradas novas do log que citam um token oculto (nota 0071). Vale o
 * momento em que aconteceram: revelar depois não expõe o que já passou, e
 * esconder depois não apaga o que já foi visto. Tokens de personagem ficam de
 * fora: os personagens são vistos por todos.
 */
export function concealEntries(ops: readonly PatchOp[], tokens: SessionState['tokens']): PatchOp[] {
  const hidden = Object.values(tokens).filter((t) => t.hidden && t.characterId === null);
  if (hidden.length === 0) return [...ops];
  return ops.map((op): PatchOp => {
    if (op.op !== 'add' || !op.path.startsWith('/chat/')) return op;
    const parsed = ChatEntrySchema.safeParse(op.value);
    if (!parsed.success) return op;
    const refs: EntryRefs = parsed.data;
    const ids = new Set([...targetIds(refs), ...(refs.results ?? []).flatMap(targetIds)]);
    // Quem age só vem pelo nome: na dúvida (um token visível de mesmo nome), esconde.
    const actors = new Set(ACTOR_FIELDS.map((f) => refs[f]));
    const concealed = hidden.filter((t) => ids.has(t.id) || actors.has(t.name)).map((t) => ({ tokenId: t.id, name: t.name }));
    return concealed.length > 0 ? { ...op, value: { ...parsed.data, concealed } } : op;
  });
}

/** A entrada sem os tokens ocultos: some se o alvo é um deles; quem age fica "Desconhecido". */
function withoutConcealed(entry: ChatEntry): ChatEntry {
  const { concealed, ...rest } = entry;
  if (!concealed) return entry;
  const ids = new Set(concealed.map((c) => c.tokenId));
  const names = new Set(concealed.map((c) => c.name));
  const silent: ChatEntry = { kind: 'hidden_roll', id: entry.id, at: entry.at, authorId: entry.authorId, silent: true };
  const refs: EntryRefs = rest;
  if (targetIds(refs).some((id) => ids.has(id))) return silent;
  const results = refs.results?.filter((r) => !targetIds(r).some((id) => ids.has(id)));
  if (results?.length === 0) return silent;
  const masked = Object.fromEntries(ACTOR_FIELDS.flatMap((f) => (names.has(refs[f] ?? '') ? [[f, UNKNOWN_ACTOR]] : [])));
  const visible = ChatEntrySchema.safeParse({ ...rest, ...masked, ...(results ? { results } : {}) });
  return visible.success ? visible.data : silent;
}

export function redactEntry(original: ChatEntry, viewer: Viewer, tokens: SessionState['tokens']): ChatEntry {
  let entry = viewer.role === 'gm' ? original : withoutConcealed(original);
  if (viewer.role !== 'gm' && entry.kind === 'damage_applied' && entry.damageSource) {
    entry = { ...entry };
    delete entry.damageSource;
  }
  if (viewer.role !== 'gm' && entry.kind === 'save_roll' && entry.failure?.spell?.zone) {
    const spell = { ...entry.failure.spell };
    delete spell.zone;
    entry = { ...entry, failure: { ...entry.failure, spell } };
  }
  if (entry.kind === 'initiative_roll') {
    if (viewer.role === 'gm') return entry;
    return { ...entry, results: entry.results.filter((r) => seesInitiative(tokens[r.tokenId], viewer)) };
  }
  if (entry.kind === 'recharge_roll' || (entry.kind === 'monster_action' && entry.privateInventory)) {
    const token = tokens[entry.tokenId];
    if (viewer.role === 'gm' || (token && seesTokenHp(token, viewer))) return entry;
    return { kind: 'hidden_roll', id: entry.id, at: entry.at, authorId: entry.authorId };
  }
  const secret =
    entry.kind === 'roll' ||
    entry.kind === 'd20_roll' ||
    entry.kind === 'npc_d20_roll' ||
    entry.kind === 'damage_roll' ||
    entry.kind === 'attack_roll' ||
    entry.kind === 'save_roll' ||
    entry.kind === 'mastery_damage' ||
    entry.kind === 'trait_damage' ||
    entry.kind === 'inspiration_roll' ||
    entry.kind === 'roll_reaction' ||
    entry.kind === 'metamagic_roll' ||
    entry.kind === 'monster_reaction'
      ? entry.visibility === 'gm'
      : false;
  if (viewer.role === 'gm' || !secret || entry.authorId === viewer.playerId) return entry;
  return { kind: 'hidden_roll', id: entry.id, at: entry.at, authorId: entry.authorId };
}

/** O jogador vê os PV deste token (mestre, dono do token; tokens de personagem não têm PV próprios). */
export function seesTokenHp(token: Pick<Token, 'ownerIds'>, viewer: Viewer): boolean {
  return viewer.role === 'gm' || token.ownerIds.includes(viewer.playerId);
}

/** O jogador vê o valor da iniciativa deste token: personagens, e os tokens em que vê os PV. Token que saiu do mapa: não. */
export function seesInitiative(token: Pick<Token, 'ownerIds' | 'characterId'> | undefined, viewer: Viewer): boolean {
  if (viewer.role === 'gm') return true;
  return token !== undefined && (token.characterId !== null || seesTokenHp(token, viewer));
}

function redactCombat(
  combat: Combat | null,
  viewer: Viewer,
  tokens: SessionState['tokens'],
  isPreciseVisible?: (tokenId: string) => boolean,
): Combat | null {
  if (!combat || viewer.role === 'gm') return combat;
  const concealed = new Set(combat.combatants.filter(c => c.hidden).map(c => c.tokenId));
  const isHidden = (id: string): boolean => {
    if (concealed.has(id)) return true;
    const token = tokens[id];
    if (token?.hidden === true) return true;
    // Combat Tracker `vision-5e`: só exibe combatentes com detecção PRECISE (combat-tracker.mjs).
    if (isPreciseVisible && token && !isPreciseVisible(id)) return true;
    return false;
  };
  if (combat.options?.hideFirst && combat.round === 1) {
    for (const [index, c] of combat.combatants.entries()) {
      const token = tokens[c.tokenId];
      const visible = c.revealed || (!combat.preparing && index === combat.turn);
      if (token && !token.characterId && !token.ownerIds.length && !visible) concealed.add(c.tokenId);
    }
  }
  const visible = combat.combatants.filter((c) => !isHidden(c.tokenId));
  if (visible.length === 0) return null;
  const current = combat.combatants[combat.turn]?.tokenId;
  const turn = visible.findIndex((c) => c.tokenId === current);
  // O que cada um já usou no turno é conta do Host (e cita o token da vez, que pode ser oculto).
  const shown = { ...combat };
  delete shown.usedRiders;
  if (combat.options?.shareParty) shown.options = { shareParty: true };
  else delete shown.options;
  if (shown.ping && !visible.some(c => c.tokenId === shown.ping?.tokenId)) delete shown.ping;
  if (shown.events) shown.events = shown.events.filter(event => !event.hidden);
  return {
    ...shown,
    turn: Math.max(0, turn),
    ...(turn < 0 ? { hiddenTurn: true } : {}),
    effects: combat.effects.filter((e) => !isHidden(e.sourceTokenId) && !isHidden(e.targetTokenId)),
    combatants: visible.map(c => {
      const copy = { ...c };
      delete copy.surprised;
      if (copy.follows && isHidden(copy.follows)) delete copy.follows;
      if (!c.event && !combat.options?.shareInitiative && !seesInitiative(tokens[c.tokenId], viewer)) {
        copy.initiative = null;
        copy.modifier = null;
      }
      return copy;
    }),
  };
}

function redactToken(token: Token, viewer: Viewer, detection?: TargetDetectionResult): Token {
  if (!seesTokenHp(token, viewer) || (viewer.role !== 'gm' && detection?.level === DETECTION_LEVELS.IMPRECISE)) {
    token = { ...token };
    delete token.npcJournal;
    delete token.npcBiography;
    delete token.npcInventory;
  }
  if (viewer.role !== 'gm' && detection && detection.level === DETECTION_LEVELS.IMPRECISE) {
    return {
      ...token,
      name: UNKNOWN_ACTOR,
      image: null,
      monsterId: null,
      characterId: null,
      hp: null,
      uses: NO_MONSTER_USES,
      conditions: { active: [], exhaustion: 0 },
      spellEffects: [],
      concentration: null,
      detectionLevel: 'imprecise',
      ...(detection.filters.length > 0 ? { detectionFilters: [...detection.filters] } : {}),
    };
  }
  const base = seesTokenHp(token, viewer) ? token : { ...token, hp: null, uses: NO_MONSTER_USES };
  if (viewer.role !== 'gm' && detection && detection.filters.length > 0) {
    return {
      ...base,
      detectionLevel: 'precise',
      detectionFilters: [...detection.filters],
    };
  }
  return base;
}

function redactExplored(explored: MapFog['explored'], playerId: string): MapFog['explored'] {
  const own = explored[playerId];
  return own !== undefined ? { [playerId]: own } : {};
}

function redactFog(fog: MapFog, playerId: string): MapFog {
  return { ...fog, explored: redactExplored(fog.explored, playerId) };
}

/** Remove metadados de uma fonte cujo portador ou conjurador não pode ser identificado. */
function anonymousLight(light: GameMap['lights'][number]): GameMap['lights'][number] {
  const anonymous = { ...light };
  delete anonymous.spell;
  delete anonymous.itemInstanceId;
  return {
    ...anonymous,
    name: light.kind === 'darkness' ? 'Escuridão' : 'Luz',
    ownerId: null,
  };
}

/** Preserva a iluminação sem revelar o portador ou conjurador que o jogador não detecta precisamente. */
function visibleLights(
  map: GameMap,
  state: SessionState,
  viewer: Viewer,
  isPrecise: (tokenId: string) => boolean,
): GameMap['lights'] {
  const { tokens, characters } = state;
  let sources: Map<string, ReturnType<typeof resolveActiveLightSources>[number]> | undefined;
  let preciseCharacters: Set<string> | undefined;
  const canIdentifyCharacter = (characterId: string): boolean => {
    // O jogador conhece as próprias magias, inclusive quando seu personagem não tem token.
    const character = characters[characterId];
    if (!character) return false;
    if (character.ownerId === viewer.playerId) return true;
    // Um token visível em outro mapa não identifica o conjurador neste mapa.
    preciseCharacters ??= new Set(Object.values(tokens).flatMap((token) =>
      token.mapId === map.id && token.characterId && isPrecise(token.id) ? [token.characterId] : [],
    ));
    return preciseCharacters.has(characterId);
  };
  return map.lights.flatMap((light): GameMap['lights'] => {
    // O conjurador pode ser diferente do portador (ou a fonte pode estar fixa no mapa).
    const spell = light.spell;
    const concealedCaster = spell !== undefined && ('tokenId' in spell
      ? !isPrecise(spell.tokenId)
      : !canIdentifyCharacter(spell.characterId));
    const projected = concealedCaster ? anonymousLight(light) : light;
    if (light.attach.kind !== 'token') return [projected];
    const holder = tokens[light.attach.tokenId];
    // Tokens ocultos pelo mestre continuam sem fontes no estado do jogador.
    if (!holder || holder.hidden || holder.mapId !== map.id) return [];
    if (isPrecise(holder.id)) return [projected];

    // Usa a mesma posição/atividade que o solver 2D/3D, inclusive para tokens etéreos.
    sources ??= new Map(resolveActiveLightSources(map, Object.values(tokens)).map((source) => [source.id, source]));
    const source = sources.get(light.id);
    if (!source) return [];

    return [{
      ...anonymousLight(light),
      attach: { kind: 'point', x: source.x, y: source.y },
    }];
  });
}

/** Portas secretas fechadas aparecem como paredes comuns para jogadores (não revelam ícone nem tipo). */
function redactWalls(walls: readonly WallSegment[]): WallSegment[] {
  return walls.map((w) => (w.kind === 'secret_door' && !w.open ? { ...w, kind: 'wall', open: false, locked: false } : w));
}

function redactMap(
  map: GameMap,
  viewer: Viewer,
  state: SessionState,
  isPrecise: (tokenId: string) => boolean,
): GameMap {
  if (viewer.role === 'gm') return map;
  return {
    ...map,
    fog: redactFog(map.fog, viewer.playerId),
    walls: redactWalls(map.walls),
    lights: visibleLights(map, state, viewer, isPrecise),
    // As armadilhas escondidas são só do mestre (nota 0128).
    traps: [],
    pins: map.pins.filter(pin => pin.revealed),
  };
}

/**
 * Grades de iluminação já calculadas, por resolvedor e por estado: o estado
 * é imutável (cada patch gera outro), então todos os jogadores de um patch
 * usam a mesma (revisão de 28/11/2026). Os perfis de visão são por token, não
 * por jogador, e também se compartilham.
 */
const visionCaches = new WeakMap<SessionVisionResolver, WeakMap<SessionState, Map<string, MapVisionContext>>>();

/** Pré-calcula a grade de iluminação e contexto de visão por mapa com névoa automática ativa. */
function visionCacheFor(state: SessionState, vision: SessionVisionResolver): Map<string, MapVisionContext> {
  let byState = visionCaches.get(vision);
  if (!byState) {
    byState = new WeakMap();
    visionCaches.set(vision, byState);
  }
  const known = byState.get(state);
  if (known) return known;
  const cache = computeVisionCache(state, vision);
  byState.set(state, cache);
  return cache;
}

function computeVisionCache(state: SessionState, vision: SessionVisionResolver): Map<string, MapVisionContext> {
  const cache = new Map<string, MapVisionContext>();
  const allTokens = Object.values(state.tokens);
  for (const map of Object.values(state.maps)) {
    if (!map.fog.autoEnabled) continue;
    const scene = vision.sceneFor(map);
    const lightGrid = computeMapLightGrid(map, allTokens, {
      heightfield: scene.heightfield,
      bakedPropLights: scene.bakedPropLights,
    });
    const manualFogBits = decodeFogBits(map.fog.manual, map.width, map.height);
    cache.set(map.id, {
      lightGrid,
      manualFogBits,
      heightfield: scene.heightfield,
      profiles: new Map(),
      targets: new Map(),
      observerIdsByPlayer: new Map(),
    });
  }
  return cache;
}

const GM_PRECISE_RESULT: TargetDetectionResult = {
  visible: true,
  level: DETECTION_LEVELS.PRECISE,
  filters: [],
  matchedModes: [],
};

const HIDDEN_RESULT: TargetDetectionResult = {
  visible: false,
  level: DETECTION_LEVELS.NONE,
  filters: [],
  matchedModes: [],
};

function tokenDetectionInState(
  state: SessionState,
  allTokens: readonly Token[],
  token: Token | undefined,
  viewer: Viewer,
  visionCache: Map<string, MapVisionContext>,
  vision: SessionVisionResolver,
  previewObserverId?: string,
): TargetDetectionResult {
  if (!token) return HIDDEN_RESULT;
  if (viewer.role === 'gm') return GM_PRECISE_RESULT;
  if (token.hidden && token.id !== previewObserverId) return HIDDEN_RESULT;
  const map = state.maps[token.mapId];
  const ctx = map ? visionCache.get(map.id) : undefined;

  let observerIds: ReadonlySet<string> | undefined;
  if (previewObserverId !== undefined) {
    observerIds = new Set([previewObserverId]);
  } else if (map) {
    if (ctx) {
      observerIds = ctx.observerIdsByPlayer.get(viewer.playerId);
      if (!observerIds) {
        observerIds = vision.observerIdsFor(state, map, allTokens, viewer.playerId);
        ctx.observerIdsByPlayer.set(viewer.playerId, observerIds);
      }
    } else {
      observerIds = vision.observerIdsFor(state, map, allTokens, viewer.playerId);
    }
  }

  return evaluateTokenDetectionByPlayer(
    map,
    allTokens,
    token,
    (t) => {
      if (!map) return DEFAULT_VISION_PROFILE;
      const fullToken = state.tokens[t.id] ?? (t as Token);
      if (ctx) {
        let cached = ctx.profiles.get(fullToken.id);
        if (!cached) {
          cached = vision.profileFor(state, fullToken, map);
          ctx.profiles.set(fullToken.id, cached);
        }
        return cached;
      }
      return vision.profileFor(state, fullToken, map);
    },
    (t) => observerIds?.has(t.id) ?? false,
    (t) => {
      const fullToken = state.tokens[t.id] ?? (t as Token);
      if (!map) return { id: fullToken.id, statuses: new Set() };
      if (ctx) {
        let cached = ctx.targets.get(fullToken.id);
        if (!cached) {
          cached = vision.targetActorFor(state, fullToken, map);
          ctx.targets.set(fullToken.id, cached);
        }
        return cached;
      }
      return vision.targetActorFor(state, fullToken, map);
    },
    ctx
      ? {
          lightGrid: ctx.lightGrid,
          manualFogBits: ctx.manualFogBits,
          heightfield: ctx.heightfield,
        }
      : undefined,
  );
}

/** Projeta o mapa ativo com a mesma detecção/redação enviada aos jogadores.
 * Prioriza o dono da ficha e depois o primeiro jogador associado.
 * NPCs sem dono mantêm a prévia individual.
 */
export function previewMapForToken(state: SessionState, tokenId: string, vision: SessionVisionResolver) {
  const observer = state.tokens[tokenId];
  const map = observer && state.maps[observer.mapId];
  if (!observer || !map || map.id !== state.activeMapId) return null;
  const characterOwner = observer.characterId === null ? undefined : state.characters[observer.characterId]?.ownerId;
  const playerId = [characterOwner, ...observer.ownerIds].find((id) => id !== undefined && state.players[id]?.role === 'player') ?? null;
  const viewer: Viewer = { role: 'player', playerId: playerId ?? observer.id };
  const allTokens = Object.values(state.tokens);
  const cache = visionCacheFor(state, vision);
  const detections = new Map<string, TargetDetectionResult>();
  const tokens: Token[] = [];
  for (const token of allTokens) {
    if (token.mapId !== map.id) continue;
    const detection = tokenDetectionInState(state, allTokens, token, viewer, cache, vision, playerId === null ? observer.id : undefined);
    detections.set(token.id, detection);
    if (detection.visible) tokens.push(redactToken(token, viewer, detection));
  }
  const projectedMap = redactMap(map, viewer, state, (id) => detections.get(id)?.level === DETECTION_LEVELS.PRECISE);
  // A prévia individual usa as mesmas chaves de memória registradas em fog.ts.
  // Um NPC atribuído ao GM não possui playerId de jogador, mas sua memória
  // ainda fica sob ownerIds (não sob o ID do token).
  if (playerId === null) {
    const keys = new Set(observer.ownerIds);
    if (characterOwner) keys.add(characterOwner);
    if (keys.size === 0) keys.add(observer.id);
    projectedMap.fog = {
      ...projectedMap.fog,
      explored: Object.fromEntries([...keys].flatMap((key) => {
        const bits = map.fog.explored[key];
        return bits === undefined ? [] : [[key, bits]];
      })),
    };
  }
  return { playerId, map: projectedMap, tokens };
}

/** For a sight-dependent reaction, use only the reacting creature's observer.
 * Manual fog is a GM-adjudicated visibility mode; automatic fog requires
 * precise sight, not hearing, tremorsense or magical detection alone. */
export function reactionSourceVisible(state: SessionState, observer: Token, source: Token, vision: SessionVisionResolver): boolean {
  if (observer.mapId !== source.mapId || source.hidden) return false;
  const map = state.maps[observer.mapId];
  if (!map) return false;
  const detection = tokenDetectionInState(state, Object.values(state.tokens), source,
    { role: 'player', playerId: observer.id }, visionCacheFor(state, vision), vision, observer.id);
  if (detection.level !== DETECTION_LEVELS.PRECISE) return false;
  if (!map.fog.autoEnabled) {
    const profile = vision.profileFor(state, observer, map);
    return !profile.blinded; // GM handles exceptional senses/obstructions in manual mode.
  }
  const sightModes = new Set(['lightPerception', 'basicSight', 'devilsSight', 'seeAll', 'blindsight', 'seeInvisibility', 'witchSight', 'thermalVision', 'etherealSight']);
  return detection.matchedModes.some(mode => sightModes.has(mode));
}

/** A mesma detecção usada nos snapshots e patches, para validar a mira no Host. */
export function targetVisibilityFor(state: SessionState, viewer: Viewer, vision: SessionVisionResolver): (tokenId: string) => boolean {
  const allTokens = Object.values(state.tokens);
  return (tokenId) => {
    const token = state.tokens[tokenId];
    if (!token) return false;
    if (viewer.role === 'gm') return true;
    return tokenDetectionInState(state, allTokens, token, viewer, visionCacheFor(state, vision), vision).visible;
  };
}

/** Limpa alvos que deixaram de ser percebidos pelo jogador que os marcou. */
export function invalidTargetOps(state: SessionState, vision: SessionVisionResolver): PatchOp[] {
  const ops: PatchOp[] = [];
  for (const [playerId, ids] of Object.entries(state.targets)) {
    const role = state.players[playerId]?.role ?? 'player';
    const isVisible = targetVisibilityFor(state, { playerId, role }, vision);
    const kept = ids.filter(isVisible);
    if (kept.length === ids.length) continue;
    const path = toPointer('targets', playerId);
    ops.push(kept.length === 0 ? { op: 'remove', path } : { op: 'replace', path, value: kept });
  }
  return ops;
}

function detectionSignature(det: TargetDetectionResult): string {
  return `${det.level}:${det.filters.join(',')}`;
}

/** O estado que esse cliente pode ver. */
function redactCharacterNotes(character: SessionCharacter, viewer: Viewer): SessionCharacter {
  if (viewer.role === 'gm' || character.ownerId === viewer.playerId) return character;
  const publicCharacter = { ...character };
  delete publicCharacter.biography;
  if (character.journal !== undefined) publicCharacter.journal = character.journal.filter((entry) => entry.visibility === 'shared');
  return publicCharacter;
}

/** Compara as listas autorizadas, sem transmitir os índices privados do Host. */
function journalOps(
  characterId: string,
  before: SessionCharacter['journal'],
  after: SessionCharacter['journal'],
): PatchOp[] {
  const path = toPointer('characters', characterId, 'journal');
  if (after === undefined) return before === undefined ? [] : [{ op: 'remove', path }];
  if (before === undefined) return [{ op: 'add', path, value: after }];

  const ops: PatchOp[] = [];
  const entries = [...before];
  const ids = new Set(after.map(entry => entry.id));
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (entry && !ids.has(entry.id)) {
      ops.push({ op: 'remove', path: toPointer('characters', characterId, 'journal', i) });
      entries.splice(i, 1);
    }
  }
  for (const [i, entry] of after.entries()) {
    const entryPath = toPointer('characters', characterId, 'journal', i);
    const current = entries[i];
    if (current?.id !== entry.id) {
      const oldIndex = entries.findIndex(item => item.id === entry.id);
      if (oldIndex !== -1) {
        ops.push({ op: 'remove', path: toPointer('characters', characterId, 'journal', oldIndex) });
        entries.splice(oldIndex, 1);
      }
      ops.push({ op: 'add', path: entryPath, value: entry });
      entries.splice(i, 0, entry);
    } else if (current !== entry && (
      current.revision !== entry.revision || current.updatedAt !== entry.updatedAt ||
      current.title !== entry.title || current.content !== entry.content || current.visibility !== entry.visibility
    )) {
      ops.push({ op: 'replace', path: entryPath, value: entry });
      entries[i] = entry;
    }
  }
  return ops;
}

/** A lista filtrada também remove relações com facções que o jogador não conhece. */
export function visibleFactions(state: SessionState, viewer: Viewer): NonNullable<SessionState['factions']> {
  const factions = state.factions ?? {};
  if (viewer.role === 'gm') return factions;
  const owns = (characterId: string) => state.characters[characterId]?.ownerId === viewer.playerId;
  const visible = Object.values(factions).filter((faction) => {
    const visibility = faction.visibility ?? 'public';
    return visibility === 'public' || (visibility === 'members' && faction.members.some((member) => owns(member.characterId)));
  });
  const ids = new Set(visible.map((faction) => faction.id));
  return Object.fromEntries(visible.map((faction) => [faction.id, {
    ...faction,
    members: faction.memberVisibility === 'self' ? faction.members.filter((member) => owns(member.characterId)) : faction.members,
    relationships: Object.fromEntries(Object.entries(faction.relationships).filter(([id]) => ids.has(id))),
  }]));
}

/** Só as entradas publicadas do catálogo de conteúdo; rascunhos são do mestre (nota 0232). */
function publishedCatalog(catalog: SessionState['content']): SessionState['content'] {
  if (!catalog) return undefined;
  // Um catálogo vazio, e não ausente: os patches seguintes chegam a /content/<id>.
  return Object.fromEntries(Object.entries(catalog).filter(([, record]) => record.status === 'published'));
}

/** Um patch do catálogo, para um jogador: rascunhos somem e uma publicação chega como entrada nova. */
function contentOps(op: PatchOp, state: SessionState, prevState: SessionState | undefined): PatchOp[] {
  const [, root, id, ...rest] = op.path.split('/');
  if (root !== 'content') return [];
  if (id === undefined) {
    if (op.op === 'remove') return [op];
    return [{ op: 'add', path: '/content', value: publishedCatalog(state.content) ?? {} }];
  }
  const now = state.content?.[id];
  const before = prevState?.content?.[id];
  const visibleNow = now?.status === 'published';
  if (rest.length > 0) return visibleNow && before?.status === 'published' ? [op] : visibleNow ? [{ op: 'add', path: `/content/${id}`, value: now }] : [];
  if (visibleNow) return [{ op: 'add', path: `/content/${id}`, value: now }];
  return before?.status === 'published' ? [{ op: 'remove', path: `/content/${id}` }] : [];
}

function ownSheetPreferences(state: SessionState, playerId: string): NonNullable<SessionState['sheetPreferences']> {
  const record = state.sheetPreferences?.[playerId];
  return record ? { [playerId]: record } : {};
}

function redactTemplate(template: AreaTemplate, isVisible: (id: string) => boolean): AreaTemplate {
  const shown = { ...template, targets: template.targets.filter(isVisible) };
  delete shown.spellZone;
  if (shown.lifetime) {
    shown.lifetime = shown.lifetime.remainingSeconds !== undefined ? { remainingSeconds: shown.lifetime.remainingSeconds } : {};
  }
  return shown;
}

export function viewOf(
  state: SessionState,
  viewer: Viewer,
  vision: SessionVisionResolver = FALLBACK_VISION,
  chat: SessionState['chat'] = state.chat,
): SessionState {
  if (viewer.role === 'gm') return chat === state.chat ? state : { ...state, chat };
  const visionCache = visionCacheFor(state, vision);
  const allTokens = Object.values(state.tokens);
  const visibleTokens: SessionState['tokens'] = {};
  const detections = new Map<string, TargetDetectionResult>();
  for (const [id, token] of Object.entries(state.tokens)) {
    const det = tokenDetectionInState(state, allTokens, token, viewer, visionCache, vision);
    detections.set(id, det);
    if (det.visible) {
      visibleTokens[id] = redactToken(token, viewer, det);
    }
  }
  const isPreciseForCombat = (tokenId: string): boolean => {
    const tok = state.tokens[tokenId];
    if (!tok) return false;
    const map = state.maps[tok.mapId];
    if (!map?.fog.autoEnabled) return !tok.hidden;
    return detections.get(tokenId)?.level === DETECTION_LEVELS.PRECISE;
  };
  const publicState = { ...state };
  const prompt = rollPrompt(state, viewer.playerId);
  if (prompt) publicState.rollRequest = prompt; else delete publicState.rollRequest;
  const content = publishedCatalog(state.content);
  if (content) publicState.content = content; else delete publicState.content;
  return {
    ...publicState,
    chat: chat.map((e) => redactEntry(e, viewer, state.tokens)),
    maps: Object.fromEntries(Object.entries(state.maps).map(([id, m]) => [id, redactMap(m, viewer, state, (tokenId) => detections.get(tokenId)?.level === DETECTION_LEVELS.PRECISE)])),
    tokens: visibleTokens,
    characters: Object.fromEntries(Object.entries(state.characters).map(([id, character]) => [id, redactCharacterNotes(character, viewer)])),
    ...(state.factions === undefined ? {} : { factions: visibleFactions(state, viewer) }),
    ...(state.sheetPreferences === undefined ? {} : { sheetPreferences: ownSheetPreferences(state, viewer.playerId) }),
    ...(state.encounters === undefined ? {} : { encounters: {} }),
    ...combatQueuesFor(state, viewer, (id) => detections.get(id)?.level ?? DETECTION_LEVELS.NONE),
    combat: redactCombat(state.combat, viewer, state.tokens, isPreciseForCombat),
    // Os alvos do gabarito: só os tokens que o jogador vê (nota 0099).
    templates: Object.fromEntries(Object.entries(state.templates).map(([id, t]) => [id, redactTemplate(t, (tokenId) => tokenId in visibleTokens)])),
    // Alvos marcados pelos jogadores: só os tokens visíveis (nota 0122).
    targets: redactTargets(state.targets, (tokenId) => tokenId in visibleTokens),
  };
}

function rollPrompt(state: SessionState, playerId: string): SessionState['rollRequest'] {
  const request = state.rollRequest;
  const recipient = request?.recipients.find(r => r.playerId === playerId && r.status === 'pending');
  return request && recipient ? { ...request, recipients: [recipient] } : undefined;
}

function redactTargets(targets: SessionState['targets'], isVisible: (tokenId: string) => boolean): SessionState['targets'] {
  const out: SessionState['targets'] = {};
  for (const [playerId, ids] of Object.entries(targets)) {
    const kept = ids.filter(isVisible);
    if (kept.length > 0) out[playerId] = kept;
  }
  return out;
}

const TEMPLATE_PATH = /^\/templates\/([^/]+)$/;

const COMBAT_QUEUES = ['pendingAttacks', 'pendingSaves', 'pendingInspirations', 'proposals'] as const;

type CombatQueues = Pick<SessionState, (typeof COMBAT_QUEUES)[number]>;

function combatQueuePath(path: string): (typeof COMBAT_QUEUES)[number] | undefined {
  return COMBAT_QUEUES.find((key) => path === `/${key}` || path.startsWith(`/${key}/`));
}

/** Mesma projeção para snapshots e transições. O mestre nunca passa por este filtro. */
function combatQueuesFor(
  state: SessionState,
  viewer: Viewer,
  detectionLevel: (id: string) => TargetDetectionResult['level'],
): CombatQueues {
  const precise = (id: string): boolean => detectionLevel(id) === DETECTION_LEVELS.PRECISE;
  const visibleRolls = new Map<string, boolean>();
  const seesRoll = (id: string): boolean => {
    const cached = visibleRolls.get(id);
    if (cached !== undefined) return cached;
    // A rolagem original pode ter saído da janela enviada ao jogador.
    const source = state.chat.findLast((e) => e.id === id);
    const visible = source !== undefined && redactEntry(source, viewer, state.tokens).kind !== 'hidden_roll';
    visibleRolls.set(id, visible);
    return visible;
  };
  const pendingAttacks: SessionState['pendingAttacks'] = {};
  for (const [id, attack] of Object.entries(state.pendingAttacks)) {
    const detected = detectionLevel(attack.targetTokenId);
    if (detected === DETECTION_LEVELS.PRECISE) {
      pendingAttacks[id] = attack;
    } else if (
      detected === DETECTION_LEVELS.IMPRECISE &&
      (attack.authorId === viewer.playerId || state.characters[attack.characterId]?.ownerId === viewer.playerId)
    ) {
      // O jogador ainda decide a inspiração contra o sinal impreciso que já vê no mapa.
      pendingAttacks[id] = { ...attack, targetName: UNKNOWN_ACTOR, roll: { ...attack.roll, notes: [] } };
    }
  }

  const pendingInspirations: SessionState['pendingInspirations'] = {};
  for (const [id, pending] of Object.entries(state.pendingInspirations)) {
    if (pending.wait.kind !== 'save') {
      pendingInspirations[id] = pending;
      continue;
    }
    const { save } = pending.wait;
    if (!precise(save.targetTokenId)) continue;
    const privateSource = !seesRoll(save.entryId) || (save.impose !== undefined && !precise(save.impose.actorTokenId)) ||
      (save.item?.until !== undefined && !precise(save.item.until.tokenId));
    if (privateSource && state.characters[pending.characterId]?.ownerId !== viewer.playerId) continue;
    // A decisão usa só o UUID pendente. As consequências completas ficam no Host.
    const label = privateSource ? 'Salvaguarda' : pending.label;
    pendingInspirations[id] = {
      ...pending,
      label,
      roll: privateSource ? { ...pending.roll, notes: [] } : pending.roll,
      wait: { kind: 'save', save: { entryId: save.entryId, targetTokenId: save.targetTokenId, targetName: save.targetName, label } },
    };
  }

  const proposals = Object.fromEntries(Object.entries(state.proposals).filter(
    ([, proposal]) => precise(proposal.targetTokenId) && seesRoll(proposal.entryId),
  ));

  return { pendingAttacks, pendingSaves: {}, pendingInspirations, proposals };
}

function combatQueueOps(key: (typeof COMBAT_QUEUES)[number], before: CombatQueues, after: CombatQueues): PatchOp[] {
  const ops: PatchOp[] = [];
  const prev = before[key];
  const next = after[key];
  for (const id of Object.keys(prev)) {
    if (!(id in next)) ops.push({ op: 'remove', path: toPointer(key, id) });
  }
  for (const [id, value] of Object.entries(next)) {
    const old = prev[id];
    if (old === undefined) ops.push({ op: 'add', path: toPointer(key, id), value });
    else if (old !== value && JSON.stringify(old) !== JSON.stringify(value)) ops.push({ op: 'replace', path: toPointer(key, id), value });
  }
  return ops;
}

/** `/tokens/<id>/hp` ou `/uses`, ou abaixo: o id do token. */
const TOKEN_HP_PATH = /^\/tokens\/([^/]+)\/(?:hp|uses|npcJournal|npcInventory|npcBiography)(?:\/|$)/;
const TOKEN_PATH = /^\/tokens\/([^/]+)$/;
const TOKEN_ANY_PATH = /^\/tokens\/([^/]+)(?:\/|$)/;
const MAP_PATH = /^\/maps\/([^/]+)$/;
const MAP_WALLS_PATH = /^\/maps\/([^/]+)\/walls$/;
const MAP_PINS_PATH = /^\/maps\/([^/]+)\/pins(?:\/|$)/;
const MAP_TRAPS_PATH = /^\/maps\/([^/]+)\/traps(?:\/|$)/;
const MAP_LIGHTS_PATH = /^\/maps\/([^/]+)\/lights(?:\/|$)/;
const MAP_FOG_PATH = /^\/maps\/([^/]+)\/fog$/;
const MAP_EXPLORED_PATH = /^\/maps\/([^/]+)\/fog\/explored$/;
const MAP_EXPLORED_PLAYER_PATH = /^\/maps\/([^/]+)\/fog\/explored\/([^/]+)$/;

/**
 * As operações de um patch que esse cliente pode ver. `state` é o estado
 * depois do patch e `prevState` (quando informado) é o estado imediatamente
 * anterior, usado para emitir `add`/`remove` quando tokens entram ou saem da névoa.
 */
export function opsFor(
  ops: readonly PatchOp[],
  viewer: Viewer,
  state: SessionState,
  prevState?: SessionState,
  vision: SessionVisionResolver = FALLBACK_VISION,
): PatchOp[] {
  if (viewer.role === 'gm') return [...ops];

  const nextTokens = Object.values(state.tokens);
  const prevTokens = prevState ? Object.values(prevState.tokens) : nextTokens;
  const nextVision = visionCacheFor(state, vision);
  const prevVision = prevState ? visionCacheFor(prevState, vision) : nextVision;
  // Cada token é conferido várias vezes (nas operações e nas transições): uma conta por patch.
  const detBefore = new Map<string, TargetDetectionResult>();
  const detAfter = new Map<string, TargetDetectionResult>();
  const memoDet = (
    cache: Map<string, TargetDetectionResult>,
    id: string,
    compute: () => TargetDetectionResult,
  ): TargetDetectionResult => {
    const known = cache.get(id);
    if (known !== undefined) return known;
    const value = compute();
    cache.set(id, value);
    return value;
  };
  const getDetBefore = (id: string): TargetDetectionResult =>
    memoDet(detBefore, id, () =>
      prevState
        ? tokenDetectionInState(prevState, prevTokens, prevState.tokens[id], viewer, prevVision, vision)
        : tokenDetectionInState(state, nextTokens, state.tokens[id], viewer, nextVision, vision),
    );
  const getDetAfter = (id: string): TargetDetectionResult =>
    memoDet(detAfter, id, () => tokenDetectionInState(state, nextTokens, state.tokens[id], viewer, nextVision, vision));
  const wasVisible = (id: string): boolean => getDetBefore(id).visible;
  const isVisible = (id: string): boolean => getDetAfter(id).visible;
  const wasPreciseForCombat = (id: string): boolean => {
    const st = prevState ?? state;
    const tok = st.tokens[id];
    if (!tok) return false;
    const map = st.maps[tok.mapId];
    if (!map?.fog.autoEnabled) return !tok.hidden;
    return getDetBefore(id).level === DETECTION_LEVELS.PRECISE;
  };
  const isPreciseForCombat = (id: string): boolean => {
    const tok = state.tokens[id];
    if (!tok) return false;
    const map = state.maps[tok.mapId];
    if (!map?.fog.autoEnabled) return !tok.hidden;
    return getDetAfter(id).level === DETECTION_LEVELS.PRECISE;
  };

  const projectedJournals = new Set<string>();
  const filtered = ops.flatMap((op): PatchOp[] => {
    if (op.path === '/rollRequest' || op.path.startsWith('/rollRequest/')) {
      const before = prevState && rollPrompt(prevState, viewer.playerId);
      const after = rollPrompt(state, viewer.playerId);
      if (after && after.id !== before?.id) return [{ op: 'add', path: '/rollRequest', value: after }];
      return before && !after ? [{ op: 'remove', path: '/rollRequest' }] : [];
    }
    // Nunca transmitir operações brutas de facções (incluindo IDs ocultos).
    if (op.path === '/factions' || op.path.startsWith('/factions/')) return [];
    if (op.path === '/sheetPreferences' || op.path.startsWith('/sheetPreferences/')) return [];
    if (op.path === '/encounters' || op.path.startsWith('/encounters/')) return [];
    if (op.path === '/content' || op.path.startsWith('/content/')) return contentOps(op, state, prevState);
    // Não transmitir a biografia privada nem em um patch de personagem inteiro.
    if (op.path === '/characters' && op.op !== 'remove') {
      return [{ ...op, value: Object.fromEntries(Object.entries(state.characters).map(([id, character]) => [id, redactCharacterNotes(character, viewer)])) }];
    }
    const characterPath = /^\/characters\/([^/]+)(?:\/(.*))?$/.exec(op.path);
    if (characterPath?.[1] !== undefined) {
      const character = state.characters[characterPath[1]];
      const field = characterPath[2];
      if (field === undefined && op.op !== 'remove') {
        return character ? [{ ...op, value: redactCharacterNotes(character, viewer) }] : [];
      }
      if (field === 'biography' || field?.startsWith('biography/')) {
        return character?.ownerId === viewer.playerId ? [op] : [];
      }
      if (field === 'journal' || field?.startsWith('journal/')) {
        if (!character) return [];
        if (character.ownerId === viewer.playerId) return [op];
        if (projectedJournals.has(character.id)) return [];
        projectedJournals.add(character.id);
        const after = redactCharacterNotes(character, viewer).journal;
        const beforeCharacter = prevState?.characters[character.id];
        const before = beforeCharacter ? redactCharacterNotes(beforeCharacter, viewer).journal : undefined;
        // Sem estado anterior, mantém o fallback de lista pública.
        return journalOps(character.id, before, after);
      }
    }
    // Com o estado anterior, o combate e os alvos são comparados inteiros no fim: esconder um token também os muda.
    if (prevState && (op.path === '/combat' || op.path === '/targets' || op.path.startsWith('/targets/'))) return [];
    if (!prevState && (op.path === '/targets' || op.path.startsWith('/targets/'))) {
      return [{ op: 'replace', path: '/targets', value: redactTargets(state.targets, isVisible) }];
    }
    if (op.op === 'add' && op.path.startsWith('/chat/')) {
      const entry = ChatEntrySchema.safeParse(op.value);
      return [entry.success ? { ...op, value: redactEntry(entry.data, viewer, state.tokens) } : op];
    }
    if (op.path === '/combat' && op.op !== 'remove') {
      const combat = CombatSchema.nullable().safeParse(op.value);
      return [combat.success ? { ...op, value: redactCombat(combat.data, viewer, state.tokens, isPreciseForCombat) } : op];
    }
    // Não repasse valores nem caminhos brutos de itens fora da visão do jogador.
    if (combatQueuePath(op.path) !== undefined) return [];
    if (TEMPLATE_PATH.test(op.path) && op.op !== 'remove') {
      const template = AreaTemplateSchema.safeParse(op.value);
      return [template.success ? { ...op, value: redactTemplate(template.data, isVisible) } : op];
    }

    // Memória de exploração por jogador: só a do próprio viewer passa.
    const exploredPlayer = MAP_EXPLORED_PLAYER_PATH.exec(op.path);
    if (exploredPlayer?.[2] !== undefined) {
      return exploredPlayer[2] === viewer.playerId ? [op] : [];
    }
    if (MAP_EXPLORED_PATH.test(op.path) && op.op !== 'remove') {
      const parsed = MapFogSchema.shape.explored.safeParse(op.value);
      return [parsed.success ? { ...op, value: redactExplored(parsed.data, viewer.playerId) } : op];
    }
    if (MAP_FOG_PATH.test(op.path) && op.op !== 'remove') {
      const parsed = MapFogSchema.safeParse(op.value);
      return [parsed.success ? { ...op, value: redactFog(parsed.data, viewer.playerId) } : op];
    }
    const isPreciseForLights = (id: string): boolean => getDetAfter(id).level === DETECTION_LEVELS.PRECISE;
    if (op.path === '/maps' && op.op !== 'remove') {
      return [{ ...op, value: Object.fromEntries(Object.entries(state.maps).map(([id, map]) => [id, redactMap(map, viewer, state, isPreciseForLights)])) }];
    }
    if (MAP_PATH.test(op.path) && op.op !== 'remove') {
      const parsed = MapSchema.safeParse(op.value);
      return parsed.success ? [{ ...op, value: redactMap(parsed.data, viewer, state, isPreciseForLights) }] : [];
    }
    // As armadilhas escondidas são só do mestre (nota 0128).
    if (MAP_TRAPS_PATH.test(op.path)) return [];
    // Os índices do mestre incluem segredos. Envie apenas a lista pública quando ela mudar.
    const pinMapId = MAP_PINS_PATH.exec(op.path)?.[1];
    if (pinMapId) {
      const after = state.maps[pinMapId]?.pins.filter(pin => pin.revealed);
      if (!after) return [];
      const before = prevState?.maps[pinMapId]?.pins.filter(pin => pin.revealed);
      if (before && JSON.stringify(before) === JSON.stringify(after)) return [];
      return [{ op: 'replace', path: toPointer('maps', pinMapId, 'pins'), value: after }];
    }
    const wallsPath = MAP_WALLS_PATH.exec(op.path);
    if (wallsPath?.[1] !== undefined && op.op !== 'remove') {
      const map = state.maps[wallsPath[1]];
      return map ? [{ ...op, value: redactWalls(map.walls) }] : [];
    }
    // Luzes: a lista projetada substitui operações brutas (inclusive caminhos de anexos).
    const lights = MAP_LIGHTS_PATH.exec(op.path);
    if (lights?.[1] !== undefined) {
      if (prevState) return [];
      const map = state.maps[lights[1]];
      return map ? [{ op: 'replace', path: toPointer('maps', map.id, 'lights'), value: visibleLights(map, state, viewer, isPreciseForLights) }] : [];
    }

    const tokenAny = TOKEN_ANY_PATH.exec(op.path);
    if (tokenAny?.[1] !== undefined) {
      const tokenId = tokenAny[1];
      const beforeDet = getDetBefore(tokenId);
      const afterDet = getDetAfter(tokenId);
      // Quando temos prevState, transições de visibilidade ou nível/filtros são emitidas abaixo via add/remove/replace.
      if (prevState && (!beforeDet.visible || !afterDet.visible || detectionSignature(beforeDet) !== detectionSignature(afterDet))) {
        return [];
      }
      if (!prevState && !afterDet.visible) return [];
      // Se o token é detectado de forma imprecisa, só mudanças de posição/tamanho chegam (o resto fica oculto).
      if (afterDet.level === DETECTION_LEVELS.IMPRECISE && !TOKEN_PATH.test(op.path)) {
        const isSpatial = op.path.endsWith('/position') || op.path.endsWith('/size') || op.path.endsWith('/elevation');
        if (!isSpatial) return [];
      }
      if (op.op !== 'remove' && TOKEN_PATH.test(op.path)) {
        const token = TokenSchema.safeParse(op.value);
        return [token.success ? { ...op, value: redactToken(token.data, viewer, afterDet) } : op];
      }
      const hp = TOKEN_HP_PATH.exec(op.path);
      if (hp?.[1] !== undefined) {
        const token = state.tokens[hp[1]];
        return token && seesTokenHp(token, viewer) ? [op] : [];
      }
      return [op];
    }
    return [op];
  });

  if (ops.some((op) => op.path === '/sheetPreferences' || op.path.startsWith('/sheetPreferences/'))) {
    const after = ownSheetPreferences(state, viewer.playerId);
    if (!prevState || JSON.stringify(ownSheetPreferences(prevState, viewer.playerId)) !== JSON.stringify(after)) filtered.push({ op: 'add', path: '/sheetPreferences', value: after });
  }
  const factionOps = ops.some((op) => op.path === '/factions' || op.path.startsWith('/factions/'));
  if (state.factions !== undefined && (factionOps || (prevState && JSON.stringify(visibleFactions(prevState, viewer)) !== JSON.stringify(visibleFactions(state, viewer))))) {
    const after = visibleFactions(state, viewer);
    if (!prevState || prevState.factions === undefined || JSON.stringify(visibleFactions(prevState, viewer)) !== JSON.stringify(after)) filtered.push({ op: 'add', path: '/factions', value: after });
  }
  const queueChanges = prevState ? undefined : new Set(ops.flatMap((op) => combatQueuePath(op.path) ?? []));
  if (prevState || queueChanges?.size) {
    const after = combatQueuesFor(state, viewer, (id) => getDetAfter(id).level);
    if (prevState) {
      const before = combatQueuesFor(prevState, viewer, (id) => getDetBefore(id).level);
      for (const key of COMBAT_QUEUES) filtered.push(...combatQueueOps(key, before, after));
    } else {
      for (const key of COMBAT_QUEUES) {
        if (queueChanges?.has(key)) filtered.push({ op: 'replace', path: toPointer(key), value: after[key] });
      }
    }
  }
  if (!prevState) return filtered;

  const combatBefore = redactCombat(prevState.combat, viewer, prevState.tokens, wasPreciseForCombat);
  const combatAfter = redactCombat(state.combat, viewer, state.tokens, isPreciseForCombat);
  if (JSON.stringify(combatBefore) !== JSON.stringify(combatAfter)) filtered.push({ op: 'replace', path: '/combat', value: combatAfter });

  const targetsBefore = redactTargets(prevState.targets, wasVisible);
  const targetsAfter = redactTargets(state.targets, isVisible);
  if (JSON.stringify(targetsBefore) !== JSON.stringify(targetsAfter)) filtered.push({ op: 'replace', path: '/targets', value: targetsAfter });

  // A projeção muda também com movimento, névoa, sentidos ou oclusão, sem edição da luz.
  for (const map of Object.values(state.maps)) {
    const before = prevState.maps[map.id];
    if (!before) continue;
    const after = visibleLights(map, state, viewer, (id) => getDetAfter(id).level === DETECTION_LEVELS.PRECISE);
    if (JSON.stringify(visibleLights(before, prevState, viewer, (id) => getDetBefore(id).level === DETECTION_LEVELS.PRECISE)) !== JSON.stringify(after)) filtered.push({ op: 'replace', path: toPointer('maps', map.id, 'lights'), value: after });
  }

  // Emite `add`/`remove`/`replace` para tokens que entraram, saíram ou mudaram de nível/filtros de detecção.
  const allTokenIds = new Set([...Object.keys(prevState.tokens), ...Object.keys(state.tokens)]);
  for (const id of allTokenIds) {
    const before = getDetBefore(id);
    const after = getDetAfter(id);
    if (!before.visible && after.visible) {
      const token = state.tokens[id];
      if (token) filtered.push({ op: 'add', path: toPointer('tokens', id), value: redactToken(token, viewer, after) });
    } else if (before.visible && !after.visible) {
      filtered.push({ op: 'remove', path: toPointer('tokens', id) });
    } else if (before.visible && after.visible && (detectionSignature(before) !== detectionSignature(after) || (prevState.tokens[id] && state.tokens[id] && seesTokenHp(prevState.tokens[id], viewer) !== seesTokenHp(state.tokens[id], viewer)))) {
      const token = state.tokens[id];
      if (token) filtered.push({ op: 'replace', path: toPointer('tokens', id), value: redactToken(token, viewer, after) });
    }
  }
  return filtered;
}
