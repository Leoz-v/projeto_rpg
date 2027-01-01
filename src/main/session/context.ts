import { canUseSheet } from '../../shared/sheet-access';
import type { StudioArtwork } from '../../shared/protocol/studio-packages';
import type { ContentKind, ContentPayload } from '../../shared/protocol/content';
import { spellStateBlock } from '../../shared/spell-state';
import { type Compendium, type Condition, type Creature, type Defenses, type DerivedSheet, distanceFeet, effectiveConditions, type Item, type Rng, type Size, spaceSquares, type Spell, type ToolCheckTarget, withoutRevealed } from 'rules-engine';
import type { z } from 'zod';
import { applyPatch, type ChatEntry, type Combat, NO_CONDITIONS, type GameMap, type IntentRejectCode, type IntentResultSchema, type MapPing, type PatchOp, type Point, type Role, type SessionCharacter, type SessionState, type Token, type WallAssetMetricsResolver, WORLD_UNITS_PER_CELL } from '../../shared/protocol';
import { withAllyAuras } from './character-auras';
import { createSessionVisionResolver, type SessionVisionResolver } from './vision';
import { createSceneGeometryCache, type SceneGeometryCache } from './scene-geometry';
import { tokenBlock, tokenCombatDefenses } from './token-block';

export type IntentResultPayload = z.infer<typeof IntentResultSchema>['payload'];

export interface SessionDeps {
  rng: Rng;
  /** Epoch em ms. */
  now(): number;
  /** UUID para mapas, tokens e entradas do chat. */
  newId(): string;
  /** O id existe entre as criaturas do compêndio. */
  monsterExists(id: string, state?: Pick<SessionState, 'content' | 'compendiumPackages'>): boolean;
  compendium?: (state: Pick<SessionState, 'content' | 'compendiumPackages'>) => Compendium;
  packageEntries?(state: Pick<SessionState, 'compendiumPackages'>): readonly ContentPayload[];
  packageArtwork?(state: Pick<SessionState, 'compendiumPackages'>, kind: ContentKind, id: string): StudioArtwork | undefined;
  /** O Host tem o asset (imagem de fundo ou de token). */
  assetExists(sha256: string): boolean;
  /** Lê os bytes de um asset armazenado no Host (ex.: JSON de mapa 3D para extrair paredes). */
  readAsset?(sha256: string): Buffer | undefined;
  /** Resolve metadados do catálogo 3D (`rawBounds`, `unitsPerTile`, `anchor`) para extrair paredes com escala e orientação reais. */
  resolve3dAssetMetrics?: WallAssetMetricsResolver;
  /** Tira dos passos as seleções que nenhuma escolha usa mais (`pruneSelections` do motor, com o compêndio). */
  pruneSteps(steps: SessionCharacter['steps'], state?: Pick<SessionState, 'content' | 'compendiumPackages'>): SessionCharacter['steps'];
  /** Problemas de uma entrada nova do inventário (`inventoryEntryProblems` do motor); vazio = pode entrar. */
  itemProblems(entry: { itemId: string; baseItemId?: string | undefined; variantId?: string | undefined; spellId?: string | undefined }, state?: Pick<SessionState, 'content' | 'compendiumPackages'>): string[];
  /** Ficha calculada pelo motor; `undefined` sem ficha (atributos não definidos). */
  characterSheet(character: SessionCharacter, state?: Pick<SessionState, 'content' | 'compendiumPackages'>, requestedToolCheck?: ToolCheckTarget): DerivedSheet | undefined;
  /** PV médios do bloco de estatísticas de um monstro do compêndio. */
  monsterHpMax(monsterId: string, state?: Pick<SessionState, 'content' | 'compendiumPackages'>): number | undefined;
  /** Bloco de estatísticas de um monstro do compêndio. */
  creature(monsterId: string, state?: Pick<SessionState, 'content' | 'compendiumPackages'>): Creature | undefined;
  /** Item do compêndio (usar um item, nota 0074). */
  item(itemId: string, state?: Pick<SessionState, 'content' | 'compendiumPackages'>): Item | undefined;
  /** Magia do compêndio (nome, círculo, texto): Concentração e conjurar. */
  spell(spellId: string, state?: Pick<SessionState, 'content' | 'compendiumPackages'>): Spell | undefined;
  /** Falhas inesperadas, para o registro local do Host. */
  log?(message: string): void;
}

export type InventoryEntry = SessionCharacter['inventory']['items'][number];
export const EMPTY_INVENTORY: SessionCharacter['inventory'] = { currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [] };

/** Uma revisão do estado, na visão do mestre (o transporte filtra com `patchFor`). */
export interface StateChange {
  rev: number;
  baseRev: number;
  ops: PatchOp[];
  /** Only in a player projection, to invalidate older, paginated chat. */
  chatViewChanged?: true;
}

export interface IntentOutcome {
  result: IntentResultPayload;
  /** Presente quando o estado mudou: transmitir a todos com `patchFor`. */
  change?: StateChange;
  /** `session.resync`: mandar um `StateSnapshot` só para quem pediu. */
  resync?: boolean;
  mapPing?: { ping: MapPing; recipients: ReadonlySet<string> };
}

export interface Identity {
  playerId: string;
  displayName: string;
}

export class Rejection extends Error {
  constructor(
    readonly code: IntentRejectCode,
    message: string,
  ) {
    super(message);
  }
}

export const notAllowed = (message: string): Rejection => new Rejection('not_allowed', message);
export const violation = (message: string): Rejection => new Rejection('rule_violation', message);

/**
 * Estado e auxiliares comuns do executor da sessão. A `HostSession` estende
 * esta classe; as áreas (mapa, personagens, PV, condições, combate, ataques)
 * são funções que recebem o contexto. Só a `HostSession` (e `inSequence`,
 * que devolve o estado como estava) atribui `current`.
 */
export class SessionContext {
  /** Estado completo (visão do mestre). */
  current!: SessionState;
  readonly vision: SessionVisionResolver;
  readonly sceneGeometry: SceneGeometryCache;

  readonly deps: SessionDeps;

  constructor(deps: SessionDeps) {
    // A ficha do personagem, com as auras dos aliados que o alcançam no mapa (nota 0114).
    // O cálculo sem as auras fica guardado por objeto: o estado troca o objeto quando o personagem muda.
    let cache = new WeakMap<SessionCharacter, ReturnType<SessionDeps['characterSheet']>>();
    let catalog: SessionState['content'];
    let packages: SessionState['compendiumPackages'];
    const raw = (character: SessionCharacter): ReturnType<SessionDeps['characterSheet']> => {
      if (catalog !== this.current.content || packages !== this.current.compendiumPackages) {
        catalog = this.current.content;
        packages = this.current.compendiumPackages;
        cache = new WeakMap();
      }
      if (!cache.has(character)) cache.set(character, deps.characterSheet(character, this.current));
      return cache.get(character);
    };
    this.deps = {
      ...deps,
      rng: {
        roll: sides => deps.rng.roll(sides),
        customFaces: denomination => {
          const term = this.current.customDiceTerms?.find(entry => entry.denomination === denomination);
          if (!term) throw violation('O dado d' + denomination + ' não existe nesta campanha.');
          return term.values;
        },
      },
      monsterExists: id => deps.monsterExists(id, this.current),
      monsterHpMax: id => deps.monsterHpMax(id, this.current),
      pruneSteps: steps => deps.pruneSteps(steps, this.current),
      itemProblems: entry => deps.itemProblems(entry, this.current),
      creature: id => deps.creature(id, this.current),
      item: id => deps.item(id, this.current),
      spell: id => deps.spell(id, this.current),
      characterSheet: (character, _state, requestedToolCheck) => {
        const adjusted = withAllyAuras(this.current, raw, character);
        return requestedToolCheck === undefined ? raw(adjusted) : deps.characterSheet(adjusted, this.current, requestedToolCheck);
      },
    };
    this.sceneGeometry = createSceneGeometryCache(deps);
    this.vision = createSessionVisionResolver(deps, this.sceneGeometry);
  }

  /**
   * Passos numa mudança só, cada um partindo do estado que os anteriores
   * deixaram (Multiattack, nota 0066; as opções do Cunning Strike, nota 0085).
   * O estado volta ao fim; se um passo é recusado, nada acontece.
   */
  inSequence(first: readonly PatchOp[], steps: readonly (() => PatchOp[])[]): PatchOp[] {
    const before = this.current;
    const all = [...first];
    try {
      this.current = applyPatch(this.current, all);
      for (const step of steps) {
        const ops = step();
        this.current = applyPatch(this.current, ops);
        all.push(...ops);
      }
    } finally {
      this.current = before;
    }
    return all;
  }

  requireGm(role: Role): void {
    if (role !== 'gm') throw notAllowed('Só o mestre pode fazer isso');
  }

  map(mapId: string): GameMap {
    const map = this.current.maps[mapId];
    if (!map) throw violation('Mapa não encontrado');
    return map;
  }

  /** Só para edições da ficha. Ações da cena continuam exigindo token(). */
  npcSheet(id: string): { root: 'tokens' | 'storedNpcs'; token: Token } {
    const stored = this.current.storedNpcs?.[id];
    return stored ? { root: 'storedNpcs', token: stored } : { root: 'tokens', token: this.token(id) };
  }

  token(tokenId: string): Token {
    const token = this.current.tokens[tokenId];
    if (!token) throw violation('Token não encontrado');
    return token;
  }

  /** O token inteiro precisa caber no mapa: canto em `p` mais o espaço do tamanho (SRD: Large ocupa 2×2). */
  requireInside(map: GameMap, p: Point, size: Size): void {
    const side = spaceSquares(size) * WORLD_UNITS_PER_CELL;
    if (p.x + side > map.width * WORLD_UNITS_PER_CELL || p.y + side > map.height * WORLD_UNITS_PER_CELL) throw violation('Posição fora do mapa');
  }

  entryBase(playerId: string): Pick<ChatEntry, 'id' | 'at' | 'authorId'> {
    return { id: this.deps.newId(), at: this.deps.now(), authorId: playerId };
  }

  private actorLook(actor: Token | SessionCharacter | undefined) {
    const finish = actor?.diceFinish;
    const styles = actor?.diceStyles;
    return { ...(finish ? { diceFinish: finish } : {}), ...(styles ? { diceStyles: structuredClone(styles) } : {}) };
  }

  private actorLookForToken(tokenId: string | undefined, fallbackCharacterId?: string) {
    const token = tokenId ? this.current.tokens[tokenId] : undefined;
    const characterId = token?.characterId ?? fallbackCharacterId;
    return this.actorLook(characterId ? this.current.characters[characterId] : token);
  }

  appendChat(entry: ChatEntry): PatchOp {
    const combat = this.current.combat;
    if (combat && !combat.preparing && (entry.kind === 'attack_roll' || entry.kind === 'save_roll' ||
      entry.kind === 'd20_roll' || entry.kind === 'npc_d20_roll')) {
      entry = { ...entry, rollTurn: { round: combat.round, turn: combat.turn } };
    }
    // Capture the finish when the Host resolves the roll, not from mutable preferences on arrival.
    if (entry.kind === 'd20_roll' || entry.kind === 'damage_roll') {
      entry = { ...entry, ...this.actorLook(this.current.characters[entry.characterId]) };
    } else if (entry.kind === 'npc_d20_roll' || entry.kind === 'attack_roll') {
      const tokenId = entry.kind === 'npc_d20_roll' ? entry.tokenId : entry.attackerTokenId;
      entry = { ...entry, ...this.actorLookForToken(tokenId, entry.kind === 'attack_roll' ? entry.weapon?.characterId : undefined) };
    } else if (entry.kind === 'initiative_roll') {
      entry = { ...entry, results: entry.results.map(result => {
        return result.dice.length > 0 ? { ...result, ...this.actorLookForToken(result.tokenId) } : result;
      }) };
    } else if (entry.kind === 'save_roll') {
      entry = { ...entry, results: entry.results.map(result => {
        return result.dice.length > 0 ? { ...result, ...this.actorLookForToken(result.targetTokenId) } : result;
      }) };
    }
    return { op: 'add', path: '/chat/-', value: entry };
  }

  requireAsset(sha256: string | undefined): void {
    if (sha256 !== undefined && !this.deps.assetExists(sha256)) throw violation('Imagem não encontrada no Host');
  }

  /** O personagem, se quem pede é o dono ou o mestre. */
  ownCharacter(playerId: string, role: Role, characterId: string): SessionCharacter {
    const character = this.current.characters[characterId];
    if (!character) throw violation('Personagem não encontrado');
    if (role !== 'gm' && !canUseSheet(character, playerId)) throw notAllowed('Este personagem não é seu');
    return character;
  }

  /** A ficha do personagem, se quem pede pode rolar por ele (dono ou mestre). */
  sheetOf(playerId: string, role: Role, characterId: string, requestedToolCheck?: ToolCheckTarget): { character: SessionCharacter; sheet: DerivedSheet } {
    const character = this.ownCharacter(playerId, role, characterId);
    const sheet = this.deps.characterSheet(character, undefined, requestedToolCheck);
    if (!sheet) throw violation('O personagem ainda não tem ficha (defina os atributos)');
    return { character, sheet };
  }

  combat(): Combat {
    if (!this.current.combat) throw violation('Não há combate em andamento');
    return this.current.combat;
  }

  combatant(tokenId: string): number {
    const index = this.combat().combatants.findIndex((c) => c.tokenId === tokenId);
    if (index < 0) throw violation('Este token não está no combate');
    return index;
  }

  /** O combate inteiro vai num `replace` (é pequeno, e a visibilidade filtra o valor todo, seção 2.12). */
  replaceCombat(combat: Combat | null): PatchOp {
    return { op: 'replace', path: '/combat', value: combat };
  }

  /** O jogador controla o token: dono do token ou do personagem que ele representa. */
  controls(playerId: string, token: Token): boolean {
    if (token.ownerIds.includes(playerId)) return true;
    return token.characterId !== null && canUseSheet(this.current.characters[token.characterId], playerId);
  }

  /**
   * Condições que valem para o token (as do personagem, num token de
   * personagem), com as implícitas. Com o Faerie Fire, sem o benefício de
   * Invisível (nota 0142).
   */
  conditionsOf(token: Token): { conditions: Set<Condition>; exhaustion: number } {
    const character = token.characterId !== null ? this.current.characters[token.characterId] : undefined;
    const state = token.characterId !== null ? (character?.conditions ?? NO_CONDITIONS) : token.conditions;
    const conditions = effectiveConditions(state.active.map((c) => c.condition));
    const adjustments = character ? character.adjustments : token.spellEffects;
    return { conditions: conditions.has('invisible') ? withoutRevealed(conditions, adjustments.flatMap((a) => a.effects)) : conditions, exhaustion: state.exhaustion };
  }

  /** O bloco do token de monstro, com a forma ativa por cima (nota 0124). */
  blockOf(token: Token): Creature | undefined {
    return tokenBlock((id) => this.deps.creature(id), token);
  }

  /** O bloco do monstro com as condições e os efeitos de magia do token (nota 0062). */
  creatureOf(token: Token): { creature: Creature; ac: number; defenses: Defenses; reminders: string[] } | undefined {
    const creature = this.blockOf(token);
    if (!creature) return undefined;
    return tokenCombatDefenses(creature, token, this.conditionsOf(token).conditions, id => this.deps.item(id));
  }

  /** Distância em pés entre dois tokens do mesmo mapa (motor); `undefined` sem o atacante no mapa do alvo. */
  distanceBetween(a: Token | undefined, b: Token): number | undefined {
    if (!a || a.mapId !== b.mapId) return undefined;
    const footprint = (t: Token) => ({ x: t.position.x / WORLD_UNITS_PER_CELL, y: t.position.y / WORLD_UNITS_PER_CELL, size: t.size });
    return distanceFeet(footprint(a), footprint(b));
  }

  /** Um estado impede conjurar e se concentrar (Rage; nota 0078). */
  requireCanCastNow(character: SessionCharacter): void {
    const block = spellStateBlock(character);
    if (block) throw violation(block);
  }

  /** Tira o personagem do descanso em andamento (dano interrompe; SRD 5.2.1, "Short Rest"); o último a sair encerra o descanso. */
  leaveRest(playerId: string, character: SessionCharacter, note: string): PatchOp[] {
    const rest = this.current.rest;
    if (!rest?.characterIds.includes(character.id)) return [];
    const characterIds = rest.characterIds.filter((id) => id !== character.id);
    return [
      { op: 'replace', path: '/rest', value: characterIds.length > 0 ? { ...rest, characterIds } : null },
      this.appendChat({ kind: 'rest', ...this.entryBase(playerId), event: 'interrupted', rest: rest.kind, characters: [{ characterId: character.id, name: character.name }], notes: [note] }),
    ];
  }
}
