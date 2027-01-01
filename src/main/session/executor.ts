import { setActivityUses } from './activity-uses';
import { describeError } from '../diagnostics';
import { addEvent, automateCombat, beginCombat, endCombat, prepareCombat, syncDefeat } from './combat-dock';
import { areaRestSeconds, currentHitPoints, InvalidCampaignDice, isDying, previousTurn } from 'rules-engine';
import { applyPatch, chatBefore, type ChatEntry, chatWindow, type Intent, type IntentData, type PatchOp, type Role, type SessionState, toPointer } from '../../shared/protocol';
import { opsFor, viewOf, concealEntries, invalidTargetOps, projectChatPage } from './visibility';
import { resolveMapPing } from './map-ping';
import { transferParty } from './party-transfer';
import { customDiceTermOps, worldDiceDesignOps } from './custom-dice';
import { ManualSheetRolls, type ManualSheetRollIntent } from './manual-sheet-rolls';
import { chatRollOps, expireTrayRolls, trayRollOps } from './pending-tray-rolls';
import { sharedDiceOps } from './shared-dice';
import { type Identity, type IntentOutcome, Rejection, SessionContext, type SessionDeps, type StateChange, notAllowed, violation } from './context';
import { postChecks } from './roll-advantage';
import { applyProposal, forceSave, makeAttack, proposalOf, rollDamage, rollFromSheet, useMastery } from './attacks';
import { claimEquipment } from './equipment-grants';
import { addAdjustment, setAdjustmentEnabled, updateAdjustment, addItem, createCharacter, removeCharacter, removeItem, rollScores, prepareDruidSpells, prepareWizardSpells, updateBiography, updateNpcBiography, updateNpcPublicBiography, updateCharacter, updateItem } from './characters';
import { mutatePin } from './pins';
import { mutateJournal, mutateNpcJournal } from './journal';
import { studioReferenceOps } from './studio-references';
import { mutateRollTables } from './roll-tables';
import { generateEncounterEntry, setMonsterEnvironments } from './encounter-generator';
import { generateTreasureEntry, giveTreasure } from './treasure';
import { mutateContainer } from './containers';
import { setInventoryIdentification, setInventoryAppearance } from './inventory-identification';
import { mutateNpcInventory } from './npc-inventory';
import { mutateGroup } from './groups';
import { mutateVehicle } from './vehicles';
import { mutateFaction } from './factions';
import { mutateMapEffects } from './map-effects';
import { mutateEncounter } from './encounters';
import { mutateBastion } from './bastions';
import { mutateItemDefinition } from './item-definitions';
import { mutateContent } from './content';
import { changeOrder, advanceTurn, joinCombat, leaveCombat, setInitiative, startCombat } from './combat';
import { changeConditions } from './conditions';
import { cancelRest, finishRest, spendHitDie, startRest } from './rest';
import { changeSpellSlot, convertSpellSlot } from './spell-slots';
import { changeResource } from './resources';
import { mutateBankedInspiration } from './banked-inspiration';
import { configureHomebrewRules } from './homebrew-rules';
import { castMonsterSpell, castSpell, useSpellEffect } from './casting';
import { assignSpellClassSource } from './spell-class-sources';
import { clearFogMemory, configureFog, fillManualFog, paintManualFog, rectManualFog, setTokenVision, setTokenVisionMode, setTokenVisionStatus } from './fog';
import { removeTokenEffect } from './spell-effects';
import { endTokenConcentration, rollTokenConcentration } from './monster-concentration';
import { resolvePendingSave } from './legendary';
import { discardInspiration, resolveInspirationSave, resolvePendingAttack, useInspiration } from './inspiration';
import { multiattackStep, requireMultiattack } from './multiattack';
import { changeMonsterUse, restMonster, setMonsterLair } from './monsters';
import { dismissSummon, endedSummons, placeSummons } from './summons';
import { regrowLimbs, severLimbs, splitMonster } from './monster-summons';
import { endedForms, endForm, startForm } from './forms';
import { resizedTokens } from './size-change';
import { orphanRepeats, repeatSaveNow } from './repeat-saves';
import { mistyEscapes, shiftMonster } from './monster-shifts';
import { payService } from './services';
import { armTrap, placeTrap, removeTrap, triggerTrap } from './traps';
import { rollFromDescription, rollNpcSpellDescription } from './inline-rolls';
import { answerRoll, cancelRoll, requestRoll } from './roll-requests';
import { rollNpcD20 } from './npc-rolls';
import { rollTrinket } from './trinkets';
import { advanceTravel, rollTravel, setTravel } from './travel';
import { cancelCrafting, startCrafting, workOnCrafting } from './crafting';
import { dismountToken, mountAftermath, mountToken, setUnderwater } from './mounts';
import { applyHazard, endHazard } from './hazards';
import { applyAffliction, careForAffliction, cursesOfGoneSources, endAffliction, possessionSeizes } from './afflictions';
import { campaignSheetOps, storeNpc } from './campaign-sheets';
import { createMap, createToken, moveToken, moveTokenRoute, removeToken, setPlayerTargets, setTokenDead, setTokenHidden, updateMap, updateToken } from './map-tokens';
import { castFromItem, changeCharges, dawn } from './item-charges';
import { endedFeatures, useFeature } from './features';
import { useItem } from './items';
import { readScroll } from './scrolls';
import { resetNpcHitPoints, adjustNpcTemporaryMaximum } from './npc-health';
import { configureNpcDeath, manualNpcDeath, reconcileNpcDeath, setNpcDeath } from './npc-death';
import { setNpcLoyalty } from './npc-loyalty';
import { changeHp, concentrate, concentrationBreaks, deathStateEntry, endConcentration, inCombat, rollDeathSave } from './vitality';
import { addLight, configureLighting, removeLight, setAllMapPropLights, setMapPropLight, toggleLight, updateLight, updateMapPropLight } from './lights';
import { addWalls, removeWalls, replaceWalls, setAllDoors, toggleDoor, updateWall } from './walls';
import { reactToDamage } from './damage-reactions';
import { resolveZeroHp } from './zero-hp';
import { reactToRoll } from './roll-reactions';
import { useMetamagicAfterRoll } from './metamagic';
import { monsterReact } from './monster-reactions';
import { monsterAct } from './monster-actions';
import { placeTemplate, removeTemplate, settleTemplate, settleSpellTemplates } from './templates';
import { advanceAreaTime, endedAreaLifetimes } from './template-lifetimes';

export type { Identity, IntentOutcome, IntentResultPayload, SessionDeps, StateChange } from './context';

/**
 * Executor da sessão do Host: recebe `Intent` de quem já passou pelo
 * handshake, confere permissões e regras, aplica a mudança e devolve o patch.
 * Não faz I/O: a rede (PR 3) e o IPC (PR 4) só entregam e transmitem.
 * Nunca lança: erro inesperado vira `internal_error` e o estado não muda.
 * As regras de cada área ficam em módulos próprios (nota 0049).
 */
export class HostSession extends SessionContext {
  private revision = 0;
  private readonly manualRolls = new ManualSheetRolls();
  private previous: SessionState | undefined;

  /**
   * `restored`: o estado salvo da campanha (`<campanha>.db`). Ninguém começa
   * conectado além do mestre, e só o mestre desta sessão tem o papel `gm`
   * (o arquivo é portátil e pode ter sido hospedado por outra pessoa).
   */
  constructor(
    campaign: SessionState['campaign'],
    private readonly gm: Identity,
    deps: SessionDeps,
    restored?: SessionState,
  ) {
    super(deps);
    const players = Object.fromEntries(
      Object.entries(restored?.players ?? {}).map(([id, p]) => [id, { ...p, role: 'player' as const, connected: false }]),
    );
    this.current = {
      campaign: restored?.campaign ?? campaign,
      players: { ...players, [gm.playerId]: { ...players[gm.playerId], displayName: gm.displayName, role: 'gm', connected: true } },
      ...(restored?.sharedDice === undefined ? {} : { sharedDice: restored.sharedDice }),
      ...(restored?.interactiveDicePolicy === undefined ? {} : { interactiveDicePolicy: restored.interactiveDicePolicy }),
      ...(restored?.sharedDiceAccess === undefined ? {} : { sharedDiceAccess: restored.sharedDiceAccess }),
      ...(restored?.sharedDiceDefaultFinish === undefined ? {} : { sharedDiceDefaultFinish: restored.sharedDiceDefaultFinish }),
      ...(restored?.sharedDiceDefaultEffect === undefined ? {} : { sharedDiceDefaultEffect: restored.sharedDiceDefaultEffect }),
      ...(restored?.customDiceTerms === undefined ? {} : { customDiceTerms: restored.customDiceTerms }),
      ...(restored?.diceRoleStyles === undefined ? {} : { diceRoleStyles: restored.diceRoleStyles }),
      ...(restored?.worldDiceDesigns === undefined ? {} : { worldDiceDesigns: restored.worldDiceDesigns }),
      ...(restored?.diceRollFinishes === undefined ? {} : { diceRollFinishes: restored.diceRollFinishes }),
      ...(restored?.diceRollEffects === undefined ? {} : { diceRollEffects: restored.diceRollEffects }),
      ...(restored?.pendingTrayRolls === undefined ? {} : { pendingTrayRolls: restored.pendingTrayRolls }),
      chat: restored?.chat ?? [],
      maps: restored?.maps ?? {},
      activeMapId: restored?.activeMapId ?? null,
      tokens: restored?.tokens ?? {},
      characters: restored?.characters ?? {},
      groups: restored?.groups ?? {},
      vehicles: restored?.vehicles ?? {},
      factions: restored?.factions ?? {},
      bastions: restored?.bastions ?? {},
      bastionCatalog: restored?.bastionCatalog ?? {},
      // Sempre presente: os patches do catálogo vão direto a /content/<id> (nota 0232).
      content: restored?.content ?? {},
      ...(restored?.mapEffects === undefined ? {} : { mapEffects: restored.mapEffects }),
      ...(restored?.campaignSheets === undefined ? {} : { campaignSheets: restored.campaignSheets }),
      ...(restored?.storedNpcs === undefined ? {} : { storedNpcs: restored.storedNpcs }),
      ...(restored?.rollTables === undefined ? {} : { rollTables: restored.rollTables }),
      ...(restored?.monsterEnvironments === undefined ? {} : { monsterEnvironments: restored.monsterEnvironments }),
      ...(restored?.compendiumPackages === undefined ? {} : { compendiumPackages: restored.compendiumPackages }),
      sheetPreferences: restored?.sheetPreferences ?? {},
      ...(restored?.bankedInspiration === undefined ? {} : { bankedInspiration: restored.bankedInspiration }),
      ...(restored?.homebrewRules === undefined ? {} : { homebrewRules: restored.homebrewRules }),
      encounters: restored?.encounters ?? {},
      proposals: {},
      pendingSaves: {},
      pendingAttacks: {}, pendingInspirations: {}, pendingZeroHp: {}, templates: restored?.templates ?? {}, targets: {},
      combat: restored?.combat ?? null,
      rest: restored?.rest ?? null,
      travel: restored?.travel ?? null,
    };
  }

  get rev(): number {
    return this.revision;
  }

  /** Estado completo (visão do mestre). */
  get state(): SessionState {
    return this.current;
  }

  roleOf(playerId: string): Role | undefined {
    return this.current.players[playerId]?.role;
  }

  isConnected(playerId: string): boolean {
    return this.current.players[playerId]?.connected === true;
  }

  /** O snapshot para um jogador. */
  viewFor(playerId: string): SessionState {
    return viewOf(this.current, { playerId, role: this.roleOf(playerId) ?? 'player' }, this.vision);
  }

  /** O `StateSnapshot` desse jogador: o estado visível com a janela do chat (nota 0047). */
  snapshotFor(playerId: string): { state: SessionState; chatFrom: number } {
    const { state, chatFrom } = chatWindow(this.current);
    const viewer = { playerId, role: this.roleOf(playerId) ?? 'player' } as const;
    // As propostas precisam consultar o log completo, sem enviá-lo ao jogador.
    return { state: viewOf(this.current, viewer, this.vision, state.chat), chatFrom };
  }

  /** Entradas do chat antes de `before`, filtradas para esse jogador (`ChatHistoryRequest`). */
  chatHistory(playerId: string, before: number, limit: number): { from: number; entries: ChatEntry[] } {
    const { from, entries } = chatBefore(this.current.chat, before, limit);
    const viewer = { playerId, role: this.roleOf(playerId) ?? 'player' } as const;
    return { from, entries: projectChatPage(this.current, viewer, entries, this.vision) };
  }

  /** O patch para um jogador: mesmo `rev`, operações filtradas (podem ficar vazias). */
  patchFor(change: StateChange, playerId: string): StateChange {
    const projection: Pick<StateChange, 'chatViewChanged'> = {};
    const ops = opsFor(
      change.ops,
      { playerId, role: this.roleOf(playerId) ?? 'player' },
      this.current,
      change.rev === this.revision ? this.previous : undefined,
      this.vision,
      () => { projection.chatViewChanged = true; },
    );
    return { ...change, ops, ...projection };
  }

  /** Conexão aceita no handshake: registra o jogador ou o marca como conectado. */
  connect(identity: Identity): StateChange {
    const known = this.current.players[identity.playerId];
    const role: Role = identity.playerId === this.gm.playerId ? 'gm' : (known?.role ?? 'player');
    return this.commit([{ op: 'add', path: toPointer('players', identity.playerId), value: { ...known, displayName: identity.displayName, role, connected: true } }]);
  }

  /** Conexão caiu. Sem mudança se o jogador não estava conectado. */
  disconnect(playerId: string): StateChange | undefined {
    this.manualRolls.disconnect(playerId, this.deps.now());
    if (!this.isConnected(playerId)) return undefined;
    return this.commit([{ op: 'replace', path: toPointer('players', playerId, 'connected'), value: false }, ...expireTrayRolls(this, playerId)]);
  }

  settleExpiredTrayRolls(): StateChange | undefined {
    const ops = expireTrayRolls(this);
    return ops.length ? this.commit(ops) : undefined;
  }

  handle(playerId: string, intent: Intent): IntentOutcome {
    try {
      const role = this.roleOf(playerId);
      if (!role || !this.isConnected(playerId)) throw notAllowed('Jogador não está na mesa');
      if (intent.kind === 'session.resync') return { result: { status: 'applied', rev: this.revision }, resync: true };
      if (intent.kind === 'map.ping') {
        const mapPing = resolveMapPing(this, playerId, intent.data);
        return { result: { status: 'applied', rev: this.revision }, mapPing };
      }
      if (intent.kind === 'roll.manual_prepare' || intent.kind === 'roll.manual_attack_prepare' || intent.kind === 'roll.manual_damage_prepare' || intent.kind === 'roll.manual_hit_die_prepare' || intent.kind === 'roll.manual_throw' || intent.kind === 'roll.manual_cancel') {
        const ops = this.manualRolls.handle(this, playerId, role, intent);
        if (!ops) return { result: { status: 'applied', rev: this.revision } };
        const change = this.commit(ops);
        return { result: { status: 'applied', rev: change.rev }, change };
      }
      const change = this.commit(this.opsFor(playerId, role, intent));
      return { result: { status: 'applied', rev: change.rev }, change };
    } catch (err: unknown) {
      if (err instanceof InvalidCampaignDice) return { result: { status: 'rejected', code: 'rule_violation', message: err.message } };
      if (err instanceof Rejection) return { result: { status: 'rejected', code: err.code, message: err.message } };
      // Só o tipo da ação: os dados dela são da campanha.
      this.deps.log?.(`ação ${intent.kind}: ${describeError(err)}`);
      return { result: { status: 'rejected', code: 'internal_error', message: 'Erro interno do Host' } };
    }
  }

  /**
   * Multiattack (nota 0066): cada uso parte do estado que o anterior deixou (o
   * alvo derrubado pelo primeiro ataque está Caído no segundo). Tudo vai numa
   * mudança só; se um uso é recusado, nada acontece.
   */
  private multiattack(playerId: string, role: Role, data: IntentData<'attack.multi'>): PatchOp[] {
    return this.inSequence(
      requireMultiattack(this, playerId, role, data),
      data.steps.map((step) => () => multiattackStep(this, playerId, role, data, step)),
    );
  }

  private commit(raw: PatchOp[]): StateChange {
    // Aplica antes de mudar a revisão: se o patch falhar, nada muda.
    const before = this.current;
    const next = applyPatch(this.current, raw);
    // Estados que a mudança encerrou (Rage ao ficar Incapacitado; nota 0078).
    // E as criaturas invocadas que somem a 0 PV ou com a Concentração de quem invocou (nota 0119).
    const ops = concealEntries(this.inSequence([...raw, ...endedFeatures(this, this.gm.playerId, next)], [() => reconcileNpcDeath(this, this.gm.playerId, before), () => mistyEscapes(this, this.gm.playerId, before), () => endedSummons(this, this.gm.playerId), () => regrowLimbs(this, this.gm.playerId, before), () => endedForms(this, this.gm.playerId), () => possessionSeizes(this, this.gm.playerId, before, raw), () => mountAftermath(this, this.gm.playerId, before), () => cursesOfGoneSources(this, this.gm.playerId), () => resizedTokens(this), () => orphanRepeats(this), () => syncDefeat(this, before), () => {
      const automated = automateCombat(this, this.gm.playerId);
      // O início automático pode rolar a salvaguarda de um PdM antes de
      // publicar a fila. Reavalie a derrota apenas se essa rolagem mudou o estado.
      return automated.some(op => op.path.endsWith('/npcDeathSaves'))
        ? this.inSequence(automated, [() => reconcileNpcDeath(this, this.gm.playerId, before), () => syncDefeat(this, before), () => automateCombat(this, this.gm.playerId)])
        : automated;
    }, () => reconcileNpcDeath(this, this.gm.playerId, before), () => endedAreaLifetimes(this)]), before.tokens);
    // A mira precisa continuar válida depois de todas as consequências da intenção.
    const committed = applyPatch(before, ops);
    const targetOps = invalidTargetOps(committed, this.vision);
    this.current = applyPatch(committed, targetOps);
    ops.push(...targetOps);
    if (ops.some(op => op.path === '/rest')) this.manualRolls.restChanged(this.deps.now());
    this.previous = before;
    const baseRev = this.revision;
    this.revision += 1;
    return { rev: this.revision, baseRev, ops };
  }

  private opsFor(playerId: string, role: Role, intent: Exclude<Intent, { kind: 'session.resync' | 'map.ping' } | ManualSheetRollIntent>): PatchOp[] {
    switch (intent.kind) {
      case 'studio.reference':
        return studioReferenceOps(this, playerId, role, intent.data);
      case 'chat.clear':
        this.requireGm(role);
        if (this.current.pendingTrayRolls?.length) throw violation('Termine os arremessos pendentes antes de limpar o chat.');
        // As decisões em aberto ainda podem consultar a rolagem de origem.
        if ([this.current.proposals, this.current.pendingSaves, this.current.pendingAttacks,
          this.current.pendingInspirations, this.current.pendingZeroHp].some((pending) => Object.keys(pending).length > 0)) {
          throw violation('Resolva as ações pendentes antes de limpar o histórico.');
        }
        return [{ op: 'replace', path: '/chat', value: [] }];
      case 'chat.message':
        return [this.appendChat({ kind: 'message', ...this.entryBase(playerId), text: intent.data.text })];
      case 'dice.world_design_save':
      case 'dice.world_design_remove':
        return worldDiceDesignOps(this, role, intent);
      case 'dice.actor_style':
      case 'dice.actor_finish':
      case 'dice.player_finish':
      case 'dice.roll_effect':
      case 'dice.role_style':
      case 'dice.roll_finish':
      case 'dice.tray_effect':
      case 'dice.tray_finish':
      case 'dice.tray_access':
      case 'dice.place':
      case 'dice.restyle':
      case 'dice.effect':
      case 'dice.move':
      case 'dice.remove':
      case 'dice.throw':
      case 'dice.throw_group':
        return sharedDiceOps(this, playerId, role, intent);
      case 'dice.term_save':
      case 'dice.term_remove':
        return customDiceTermOps(this, role, intent);
      case 'dice.npc_spell_inline_roll':
        return rollNpcSpellDescription(this, playerId, role, intent.data);
      case 'dice.inline_roll':
        return rollFromDescription(this, playerId, role, intent.data);
      case 'dice.interactive_policy':
        this.requireGm(role);
        return [{ op: 'add', path: '/interactiveDicePolicy', value: intent.data.policy }];
      case 'dice.tray_roll_start':
      case 'dice.tray_roll_throw':
      case 'dice.tray_roll_parked':
      case 'dice.tray_roll_finish':
        return trayRollOps(this, playerId, role, intent);
      case 'dice.roll':
        return chatRollOps(this, playerId, intent.data);
      case 'token.route':
        return moveTokenRoute(this, playerId, role, intent.data);
      case 'token.move':
        return moveToken(this, playerId, role, intent.data);
      case 'token.update':
        return updateToken(this, playerId, role, intent.data);
      case 'token.target':
        return setPlayerTargets(this, playerId, role, intent.data);
      case 'pin.create':
      case 'pin.edit':
      case 'pin.reveal':
      case 'pin.remove':
        this.requireGm(role);
        return mutatePin(this, intent);
      case 'map.create':
        this.requireGm(role);
        return createMap(this, intent.data);
      case 'map.update':
        this.requireGm(role);
        return updateMap(this, intent.data);
      case 'map.transfer_party':
        this.requireGm(role);
        return transferParty(this, intent.data);
      case 'map.activate':
        this.requireGm(role);
        this.map(intent.data.mapId);
        return [{ op: 'replace', path: '/activeMapId', value: intent.data.mapId }];
      case 'token.create':
        this.requireGm(role);
        return createToken(this, intent.data).ops;
      case 'token.remove':
        this.requireGm(role);
        // O que a Concentração do monstro mantinha sai com ele (nota 0068).
        return [...storeNpc(this, this.token(intent.data.tokenId)), ...removeToken(this, playerId, this.token(intent.data.tokenId))];
      case 'sheet.access':
      case 'sheet.copy':
      case 'sheet.update':
      case 'sheet.remove':
      case 'sheet.place':
        return campaignSheetOps(this, playerId, role, intent);
      case 'character.create':
        return createCharacter(this, playerId, role, intent.data);
      case 'character.equipment_claim':
        return claimEquipment(this, playerId, role, intent.data);
      case 'character.update':
        return updateCharacter(this, playerId, role, intent.data);
      case 'spell.class_source':
        return assignSpellClassSource(this, playerId, role, intent.data);
      case 'spell.prepare_druid':
        return prepareDruidSpells(this, playerId, role, intent.data);
      case 'spell.prepare_wizard':
        return prepareWizardSpells(this, playerId, role, intent.data);
      case 'character.biography':
        return updateBiography(this, playerId, role, intent.data);
      case 'npc.biography':
        return updateNpcBiography(this, playerId, role, intent.data);
      case 'npc.public_biography':
        return updateNpcPublicBiography(this, playerId, role, intent.data);
      case 'npc.inventory':
        return mutateNpcInventory(this, playerId, role, intent.data);
      case 'npc.journal.create':
      case 'npc.journal.update':
      case 'npc.journal.remove':
      case 'npc.journal.reorder':
        return mutateNpcJournal(this, playerId, role, intent);
      case 'journal.create':
      case 'journal.update':
      case 'journal.remove':
        return mutateJournal(this, playerId, role, intent);
      case 'character.roll_scores':
        return rollScores(this, playerId, role, intent.data.characterId);
      case 'character.remove':
        return removeCharacter(this, playerId, role, intent.data.characterId);
      case 'inventory.add':
        return addItem(this, playerId, role, intent.data);
      case 'inventory.remove':
        return removeItem(this, playerId, role, intent.data);
      case 'inventory.appearance':
        return setInventoryAppearance(this, playerId, role, intent.data);
      case 'inventory.identification':
        return setInventoryIdentification(this, role, intent.data);
      case 'inventory.update':
        return updateItem(this, playerId, role, intent.data);
      case 'feature.use':
        return useFeature(this, playerId, role, intent.data);
      case 'item.read':
        return readScroll(this, playerId, role, intent.data);
      case 'item.cast':
        return castFromItem(this, playerId, role, intent.data);
      case 'item.activityUses':
        return setActivityUses(this, playerId, role, intent.data);
      case 'item.charges':
        return changeCharges(this, playerId, role, intent.data);
      case 'items.dawn':
        this.requireGm(role);
        return dawn(this, playerId);
      case 'item.use':
        return [...useItem(this, playerId, role, intent.data), ...settleTemplate(this, intent.data.templateId)];
      case 'adjustment.add':
        this.requireGm(role);
        return addAdjustment(this, playerId, role, intent.data);
      case 'monster.use':
        return changeMonsterUse(this, playerId, role, intent.data);
      case 'save.resolve':
        this.requireGm(role);
        return resolvePendingSave(this, playerId, intent.data);
      case 'save.repeat':
        return repeatSaveNow(this, playerId, role, intent.data);
      case 'inspiration.use':
        return useInspiration(this, playerId, role, intent.data);
      case 'inspiration.discard':
        return discardInspiration(this, playerId, role, intent.data);
      case 'banked_inspiration.configure':
      case 'banked_inspiration.source':
      case 'banked_inspiration.change':
        return mutateBankedInspiration(this, playerId, role, intent);
      case 'homebrew_rules.configure':
        return configureHomebrewRules(this, role, intent.data);
      case 'heroic.set': {
        // Inspiração Heroica: o mestre dá ou tira (nota 0112).
        this.requireGm(role);
        const character = this.current.characters[intent.data.characterId];
        if (!character) throw violation('Personagem não encontrado');
        if (character.heroicInspiration === intent.data.value) throw violation(intent.data.value ? `${character.name} já tem Inspiração Heroica` : `${character.name} não tem Inspiração Heroica`);
        return [
          { op: 'replace', path: toPointer('characters', character.id, 'heroicInspiration'), value: intent.data.value },
          this.appendChat({ kind: 'message', ...this.entryBase(playerId), text: `${character.name} ${intent.data.value ? 'ganhou' : 'perdeu'} a Inspiração Heroica` }),
        ];
      }
      case 'attack.resolve':
        return resolvePendingAttack(this, playerId, role, intent.data);
      case 'inspiration.save':
        return resolveInspirationSave(this, playerId, role, intent.data);
      case 'monster.cast':
        return castMonsterSpell(this, playerId, role, intent.data);
      case 'monster.hp_reset':
        return resetNpcHitPoints(this, playerId, role, intent.data);
      case 'monster.hp_temp_max':
        return adjustNpcTemporaryMaximum(this, playerId, role, intent.data);
      case 'monster.death_saves':
        this.requireGm(role);
        return configureNpcDeath(this, intent.data);
      case 'monster.loyalty':
        this.requireGm(role);
        return setNpcLoyalty(this, intent.data);
      case 'monster.death_roll':
        return manualNpcDeath(this, playerId, role, intent.data);
      case 'monster.death_set':
        this.requireGm(role);
        return setNpcDeath(this, playerId, intent.data);
      case 'monster.rest':
        this.requireGm(role);
        return restMonster(this, playerId, intent.data);
      case 'monster.lair':
        this.requireGm(role);
        return setMonsterLair(this, intent.data);
      case 'token.effect_remove':
        return removeTokenEffect(this, playerId, role, intent.data);
      case 'adjustment.set_enabled':
        return setAdjustmentEnabled(this, playerId, role, intent.data);
      case 'adjustment.update':
        return updateAdjustment(this, playerId, role, intent.data);
      case 'adjustment.remove': {
        const character = this.ownCharacter(playerId, role, intent.data.characterId);
        const index = character.adjustments.findIndex((a) => a.id === intent.data.adjustmentId);
        const adjustment = character.adjustments[index];
        if (!adjustment) throw violation('Ajuste não encontrado');
        // Efeito de magia (nota 0060): o dono do personagem também tira (Mage Armor ao vestir armadura).
        // O estado de uma característica (nota 0078), também.
        const own = adjustment.spell !== undefined || adjustment.feature !== undefined;
        if (!own) this.requireGm(role);
        return [
          { op: 'remove', path: toPointer('characters', character.id, 'adjustments', String(index)) },
          ...(own
            ? [this.appendChat({ kind: 'spell_effect_ended', ...this.entryBase(playerId), characterId: character.id, characterName: character.name, effectName: adjustment.name.slice(0, 100), reason: 'removed' })]
            : []),
        ];
      }
      case 'roll.request':
        return requestRoll(this, playerId, role, intent.data);
      case 'roll.answer':
        return answerRoll(this, playerId, role, intent.data.requestId);
      case 'roll.cancel':
        this.requireGm(role);
        return cancelRoll(this, intent.data.requestId);
      case 'roll.npc_d20':
        return postChecks(this, [rollNpcD20(this, playerId, role, intent.data)]);
      case 'roll.d20': {
        // Salvaguarda contra a Morte de quem está morrendo conta (fora do combate; no combate, o Host rola no início do turno).
        if (intent.data.target.kind === 'death_save') {
          const { character, sheet } = this.sheetOf(playerId, role, intent.data.characterId);
          if (isDying(currentHitPoints(sheet.hpMax.total, character.hp), character.deathSaves)) {
            if (inCombat(this, character.id)) throw violation('No combate, o Host rola a Salvaguarda contra a Morte no início do turno');
            return rollDeathSave(this, playerId, this.current, character.id);
          }
        }
        return postChecks(this, [rollFromSheet(this, playerId, role, intent.data)]);
      }
      case 'death.set': {
        this.requireGm(role);
        const character = this.current.characters[intent.data.characterId];
        if (!character) throw violation('Personagem não encontrado');
        return [
          { op: 'replace', path: toPointer('characters', character.id, 'deathSaves'), value: intent.data.deathSaves },
          deathStateEntry(this, playerId, character, 'gm', intent.data.deathSaves, ['Ajuste do mestre']),
          ...concentrationBreaks(this, playerId, character, character.conditions, intent.data.deathSaves),
        ];
      }
      case 'spell.cast':
        return castSpell(this, playerId, role, intent.data);
      case 'spell.effect': {
        const settled = settleSpellTemplates(this, intent.data);
        return [...useSpellEffect(this, playerId, role, intent.data), ...settled];
      }
      case 'spell.metamagic':
        return useMetamagicAfterRoll(this, playerId, role, intent.data);
      case 'template.place':
        return placeTemplate(this, playerId, role, intent.data);
      case 'template.remove':
        return removeTemplate(this, playerId, role, intent.data.templateId);
      case 'resource.spend':
      case 'resource.restore':
        return changeResource(this, playerId, role, intent);
      case 'spell_slot.spend':
      case 'spell_slot.restore':
        return changeSpellSlot(this, playerId, role, intent);
      case 'spell_slot.convert':
      case 'spell_slot.create':
        return convertSpellSlot(this, playerId, role, intent);
      case 'item_definition.revise':
      case 'item_definition.fork':
      case 'item_definition.create':
      case 'item_definition.patch':
      case 'item_definition.replace':
      case 'item_definition.remove':
      case 'item_definition.publish':
        return mutateItemDefinition(this, role, intent);
      case 'monster.edit_variant':
      case 'content.create':
      case 'content.override':
      case 'content.clone':
      case 'content.enable_package':
      case 'content.disable_package':
      case 'content.import_batch':
      case 'content.update':
      case 'content.publish':
      case 'content.publish_batch':
      case 'content.remove':
        return mutateContent(this, role, intent);
      case 'bastion.template.create':
      case 'bastion.template.update':
      case 'bastion.template.remove':
      case 'bastion.build.template':
      case 'bastion.create':
      case 'bastion.update':
      case 'bastion.remove':
      case 'bastion.build':
      case 'bastion.facility.update':
      case 'bastion.facility.remove':
      case 'bastion.order':
      case 'bastion.turn':
        return mutateBastion(this, playerId, role, intent);
      case 'encounter.create':
      case 'encounter.update':
      case 'encounter.description':
      case 'encounter.remove':
      case 'encounter.portrait':
      case 'encounter.blueprint.roll_hp':
      case 'encounter.blueprint.roll_quantities':
      case 'encounter.plan.save':
      case 'encounter.plan.placeholders':
      case 'encounter.plan.prepare':
      case 'encounter.blueprint.save':
      case 'encounter.reveal':
      case 'encounter.deploy':
      case 'encounter.instantiate':
      case 'encounter.start':
      case 'encounter.loot.add':
      case 'encounter.loot.update':
      case 'encounter.loot.remove':
      case 'encounter.loot.currency':
      case 'encounter.transfer':
      case 'encounter.coins.split':
      case 'encounter.coins':
        return mutateEncounter(this, playerId, role, intent);
      case 'character.encumbrance': {
        this.requireGm(role);
        const character = this.ownCharacter(playerId, role, intent.data.characterId);
        return [{ op: 'add', path: toPointer('characters', character.id, 'movementEncumbrance'), value: intent.data.enabled }];
      }
      case 'preferences.sheet.save': {
        const current = this.current.sheetPreferences ?? {};
        const revision = current[playerId]?.revision ?? 0;
        if (revision !== intent.data.expectedRevision) throw violation('Preferências alteradas em outro dispositivo');
        return [{ op: 'add', path: '/sheetPreferences', value: { ...current, [playerId]: { revision: revision + 1, settings: intent.data.settings } } }];
      }
      case 'map_effect.create':
      case 'map_effect.update':
      case 'map_effect.remove':
      case 'map_effect.use':
      case 'effect_sound.add':
      case 'effect_sound.remove':
        return mutateMapEffects(this, role, intent);
      case 'encounter.generate':
        return generateEncounterEntry(this, playerId, role, intent.data);
      case 'treasure.generate':
        return generateTreasureEntry(this, playerId, role, intent.data);
      case 'treasure.give':
        return giveTreasure(this, role, intent.data);
      case 'monster_environments.set':
        return setMonsterEnvironments(this, role, intent.data);
      case 'roll_table.create':
      case 'roll_table.update':
      case 'roll_table.remove':
      case 'roll_table.import':
      case 'roll_table.roll':
        return mutateRollTables(this, playerId, role, intent);
      case 'faction.create':
      case 'faction.update':
      case 'faction.remove':
      case 'faction.relation':
        return mutateFaction(this, role, intent);
      case 'vehicle.create':
      case 'vehicle.update':
      case 'vehicle.remove':
      case 'vehicle.hp':
      case 'vehicle.transfer':
      case 'vehicle.coins':
        return mutateVehicle(this, role, intent);
      case 'group.create':
      case 'group.update':
      case 'group.remove':
      case 'group.transfer':
      case 'group.coins':
      case 'group.rest':
      case 'group.roll':
        return mutateGroup(this, playerId, role, intent);
      case 'rest.start':
        this.requireGm(role);
        return startRest(this, playerId, intent.data);
      case 'rest.finish': {
        this.requireGm(role);
        const restSeconds = areaRestSeconds(this.current.rest?.kind ?? 'short');
        return this.inSequence(finishRest(this, playerId), [() => advanceAreaTime(this, restSeconds)]);
      }
      case 'rest.cancel':
        this.requireGm(role);
        if (!this.current.rest) throw violation('Não há descanso em andamento');
        return cancelRest(this, playerId, 'Interrompido pelo mestre');
      case 'hit_dice.spend':
        return spendHitDie(this, playerId, role, intent.data);
      case 'concentration.set':
        return concentrate(this, playerId, role, intent.data.characterId, intent.data.spellId);
      case 'monster.concentration_check': {
        const token = this.token(intent.data.tokenId);
        if (role !== 'gm' && !token.ownerIds.includes(playerId)) throw notAllowed('Você não controla este token');
        if (token.concentration?.spellId !== intent.data.spellId || token.concentration.castingId !== intent.data.castingId) throw violation('A concentração mudou');
        if (Object.values(this.current.pendingSaves).some(save => save.targetTokenId === token.id && save.concentration === intent.data.spellId)) throw violation('Resolva a salvaguarda pendente');
        if (token.dead || (token.hp && token.hp.damage >= token.hp.max) || this.conditionsOf(token).conditions.has('incapacitated')) throw violation('Concentração indisponível');
        return rollTokenConcentration(this, playerId, token, intent.data.dc, intent.data.mode);
      }
      case 'concentration.end': {
        if ('tokenId' in intent.data) {
          const token = this.token(intent.data.tokenId);
          if (role !== 'gm' && !token.ownerIds.includes(playerId)) throw notAllowed('Você não controla este token');
          if (!token.concentration) throw violation(`${token.name} não está concentrado`);
          if (intent.data.spellId !== undefined && (token.concentration.spellId !== intent.data.spellId || token.concentration.castingId !== intent.data.castingId)) throw violation('A concentração mudou');
          return endTokenConcentration(this, playerId, token, 'ended');
        }
        const character = this.ownCharacter(playerId, role, intent.data.characterId);
        if (!character.concentration) throw violation(`${character.name} não está concentrado`);
        return endConcentration(this, playerId, character, 'ended');
      }
      case 'roll.damage':
        return [this.appendChat(rollDamage(this, playerId, role, intent.data))];
      case 'attack.make':
        return makeAttack(this, playerId, role, intent.data);
      case 'attack.multi':
        return this.multiattack(playerId, role, intent.data);
      case 'save.force':
        return [...forceSave(this, playerId, role, intent.data), ...settleTemplate(this, intent.data.templateId)];
      case 'mastery.use':
        return useMastery(this, playerId, role, intent.data);
      case 'combat.prepare':
        this.requireGm(role);
        return prepareCombat(this, playerId, intent.data);
      case 'combat.begin':
        this.requireGm(role);
        return beginCombat(this, playerId);
      case 'combat.options': {
        this.requireGm(role);
        const combat = this.combat();
        const combatants = intent.data.hideFirst && !combat.preparing && combat.round === 1
          ? combat.combatants.map((c, index) => index <= combat.turn ? { ...c, revealed: true } : c)
          : combat.combatants;
        return [this.replaceCombat({ ...combat, combatants, options: { ...combat.options, ...intent.data } })];
      }
      case 'combat.mark': {
        const { tokenId, resource, spent } = intent.data;
        const combat = this.combat();
        const index = this.combatant(tokenId);
        if (combat.preparing || combat.combatants[index]?.event) throw violation('Sem ações disponíveis');
        if (role !== 'gm' && (!this.controls(playerId, this.token(tokenId)) ||
          !this.viewFor(playerId).combat?.combatants.some(c => c.tokenId === tokenId))) throw notAllowed('Sem controle do combatente');
        const combatants = combat.combatants.map((c, i) => i === index ? { ...c, spent: { ...c.spent, [resource]: spent } } : c);
        return [this.replaceCombat({ ...combat, combatants })];
      }
      case 'combat.flag': {
        this.requireGm(role);
        const { tokenId, flag, value } = intent.data;
        const combat = this.combat();
        const index = this.combatant(tokenId);
        const combatants = combat.combatants.map((c, i) => i === index ? { ...c, [flag]: value } : c);
        return [this.replaceCombat({ ...combat, combatants })];
      }
      case 'combat.ping': {
        const { tokenId } = intent.data;
        if (!this.viewFor(playerId).combat?.combatants.some(c => c.tokenId === tokenId && !c.event)) throw notAllowed('Token fora da visão');
        return [this.replaceCombat({ ...this.combat(), ping: { tokenId, id: this.deps.newId() } })];
      }
      case 'combat.add_event':
        this.requireGm(role);
        return addEvent(this, intent.data);
      case 'combat.start':
        this.requireGm(role);
        return startCombat(this, playerId, intent.data);
      case 'combat.add':
        this.requireGm(role);
        return joinCombat(this, playerId, intent.data);
      case 'combat.remove':
        this.requireGm(role);
        this.combatant(intent.data.tokenId);
        return leaveCombat(this, playerId, intent.data.tokenId);
      case 'combat.set_initiative':
        this.requireGm(role);
        return setInitiative(this, intent.data.tokenId, intent.data.initiative);
      case 'combat.roll':
        if (role !== 'gm' && !this.controls(playerId, this.token(intent.data.tokenId))) throw notAllowed('Somente o controlador pode rolar a iniciativa');
        return changeOrder(this, playerId, intent);
      case 'combat.reroll':
      case 'combat.reorder':
        this.requireGm(role);
        return changeOrder(this, playerId, intent);
      case 'combat.event': {
        this.requireGm(role);
        const combat = this.combat();
        const { name, duration } = intent.data;
        const events = (combat.events ?? []).filter(e => e.name !== name);
        if (duration) events.push({ name, expires: combat.round + duration, ...(intent.data.hidden ? { hidden: true } : {}) });
        if (events.length > 20) throw violation('No máximo 20 eventos');
        return [this.replaceCombat({ ...combat, events })];
      }
      case 'combat.round': {
        this.requireGm(role);
        const combat = this.combat();
        if (combat.preparing) throw violation('Combate ainda não iniciado');
        if (intent.data.direction === -1) {
          return [this.replaceCombat({ ...combat, turn: 0, round: Math.max(1, combat.round - 1) })];
        }
        // Execute every intervening turn so effects, saves and reminders still fire.
        return this.inSequence([], combat.combatants.slice(combat.turn).map(() => () =>
          this.inSequence(severLimbs(this, playerId), [() => advanceTurn(this, playerId, role)])));
      }
      case 'combat.next':
        // Os membros decepados no turno que acaba vêm antes (Loathsome Limbs; nota 0120).
        return this.inSequence(severLimbs(this, playerId), [() => advanceTurn(this, playerId, role)]);
      case 'combat.previous': {
        this.requireGm(role);
        const combat = this.combat();
        if (combat.preparing) throw violation('Combate ainda não iniciado');
        const position = previousTurn(combat, combat.combatants.length);
        return [this.replaceCombat({ ...combat, ...position })];
      }
      case 'combat.end':
        this.requireGm(role);
        return endCombat(this, playerId);
      case 'damage.apply':
        this.requireGm(role);
        return applyProposal(this, playerId, intent.data.proposalId, intent.data.amount);
      case 'damage.dismiss':
        this.requireGm(role);
        proposalOf(this, intent.data.proposalId);
        return [{ op: 'remove', path: toPointer('proposals', intent.data.proposalId) }];
      case 'damage.react':
        return reactToDamage(this, playerId, role, intent.data);
      case 'zero_hp.resolve':
        return resolveZeroHp(this, playerId, role, intent.data);
      case 'roll.react':
        return reactToRoll(this, playerId, role, intent.data);
      case 'monster.react':
        return monsterReact(this, playerId, role, intent.data);
      case 'monster.act':
        return monsterAct(this, playerId, role, intent.data);
      case 'hp.change':
        return changeHp(this, playerId, role, intent.data);
      case 'condition.add':
      case 'condition.remove':
      case 'exhaustion.set':
        return changeConditions(this, playerId, role, intent);
      case 'hazard.apply':
        return applyHazard(this, playerId, role, intent.data);
      case 'hazard.end':
        return endHazard(this, playerId, role, intent.data);
      case 'token.mount':
        return mountToken(this, playerId, role, intent.data);
      case 'token.dismount':
        return dismountToken(this, playerId, role, intent.data);
      case 'token.underwater':
        this.requireGm(role);
        return setUnderwater(this, intent.data);
      case 'craft.start':
        return startCrafting(this, playerId, role, intent.data);
      case 'craft.work':
        return workOnCrafting(this, playerId, role, intent.data);
      case 'craft.cancel':
        return cancelCrafting(this, playerId, role, intent.data);
      case 'travel.set':
        return setTravel(this, playerId, role, intent.data);
      case 'travel.advance':
        return this.inSequence(advanceTravel(this, playerId, role, intent.data), [() => advanceAreaTime(this, intent.data.hours * 3600)]);
      case 'travel.roll':
        return rollTravel(this, playerId, role, intent.data);
      case 'affliction.apply':
        return applyAffliction(this, playerId, role, intent.data);
      case 'affliction.end':
        return endAffliction(this, playerId, role, intent.data);
      case 'affliction.care':
        return careForAffliction(this, playerId, role, intent.data);
      case 'trinket.roll':
        return rollTrinket(this, playerId, role, intent.data.characterId);
      case 'container.open':
      case 'container.close':
      case 'container.move':
      case 'container.transfer':
      case 'container.coins':
        return mutateContainer(this, playerId, role, intent);
      case 'inventory.pay':
        return payService(this, playerId, role, intent.data);
      case 'inventory.currency':
        this.ownCharacter(playerId, role, intent.data.characterId);
        return [{ op: 'replace', path: toPointer('characters', intent.data.characterId, 'inventory', 'currency'), value: intent.data.currency }];
      case 'fog.manual.paint':
        this.requireGm(role);
        return paintManualFog(this, intent.data);
      case 'fog.manual.rect':
        this.requireGm(role);
        return rectManualFog(this, intent.data);
      case 'fog.manual.fill':
        this.requireGm(role);
        return fillManualFog(this, intent.data);
      case 'fog.config':
        this.requireGm(role);
        return configureFog(this, intent.data);
      case 'fog.memory.clear':
        this.requireGm(role);
        return clearFogMemory(this, intent.data);
      case 'token.vision':
        this.requireGm(role);
        return setTokenVision(this, intent.data);
      case 'token.visionMode':
        return setTokenVisionMode(this, playerId, role, intent.data);
      case 'token.visionStatus':
        return setTokenVisionStatus(this, playerId, role, intent.data);
      case 'token.hidden':
        this.requireGm(role);
        return setTokenHidden(this, intent.data);
      case 'token.dead':
        this.requireGm(role);
        return setTokenDead(this, playerId, intent.data);
      case 'wall.add':
        this.requireGm(role);
        return addWalls(this, intent.data);
      case 'wall.update':
        this.requireGm(role);
        return updateWall(this, intent.data);
      case 'wall.remove':
        this.requireGm(role);
        return removeWalls(this, intent.data);
      case 'wall.replace':
        this.requireGm(role);
        return replaceWalls(this, intent.data);
      case 'door.toggle':
        return toggleDoor(this, playerId, role, intent.data);
      case 'door.set_all':
        this.requireGm(role);
        return setAllDoors(this, intent.data);
      case 'lighting.config':
        this.requireGm(role);
        return configureLighting(this, intent.data);
      case 'light.add':
        return addLight(this, playerId, role, intent.data);
      case 'light.update':
        return updateLight(this, playerId, role, intent.data);
      case 'light.toggle':
        return toggleLight(this, playerId, role, intent.data);
      case 'light.remove':
        return removeLight(this, playerId, role, intent.data);
      case 'summon.place':
        return placeSummons(this, playerId, role, intent.data);
      case 'form.start':
        return startForm(this, playerId, role, intent.data);
      case 'form.end':
        return endForm(this, playerId, role, intent.data);
      case 'monster.shift':
        return shiftMonster(this, playerId, role, intent.data);
      case 'trap.trigger':
        return triggerTrap(this, playerId, role, intent.data);
      case 'trap.place':
        return placeTrap(this, role, intent.data);
      case 'trap.arm':
        return armTrap(this, role, intent.data);
      case 'trap.remove':
        return removeTrap(this, role, intent.data);
      case 'monster.split':
        return splitMonster(this, playerId, role, intent.data);
      case 'summon.dismiss':
        return dismissSummon(this, playerId, role, intent.data);
      case 'map_prop_light.update':
        return updateMapPropLight(this, role, intent.data);
      case 'map_prop_light.set':
        return setMapPropLight(this, playerId, role, intent.data);
      case 'map_prop_light.set_all':
        this.requireGm(role);
        return setAllMapPropLights(this, intent.data);
    }
  }
}
