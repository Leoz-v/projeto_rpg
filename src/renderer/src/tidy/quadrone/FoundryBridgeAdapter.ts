import { validContainerTransfer } from './features/host-inventory-drag';
import ptBr from '../assets/lang/pt-BR.json';
import {
  type Ability,
  type BiographyEdit,
  type JournalDraft,
  type InventoryLocation,
  type Currency,
  type DeathSaves,
  type ImportedAsset,
  type ProjetoRpgHostBridge,
  type ProjetoRpgIntent,
  type Skill,
  createWindowVttBridge,
  callHost,
} from './host-api';

import { compendiumIntentData, isCompendiumItem, type CompendiumItem, type CompendiumSelection } from './compendium';
import type { IpcResult } from './host-api';

const SETTINGS_STORAGE_PREFIX = 'tidy5e:projeto-rpg:setting:';

/**
 * Replacement for Tidy 5e's `FoundryAdapter` (`src/foundry/foundry-adapter.ts`).
 *
 * Preserves Tidy 5e's adapter ergonomics while routing 100% of mutations, rolls,
 * settings, and localization through `projeto_rpg`'s Host Intent API and local
 * browser storage instead of Foundry VTT globals (`game`, `foundry`, `Hooks`).
 *
 * Features that do not yet exist in `projeto_rpg`'s protocol are explicitly marked
 * with `TODO(projeto_rpg)` / `STUB`.
 */
export class FoundryBridgeAdapter {
  private bridge: ProjetoRpgHostBridge;
  private isGmFlag = false;
  private readonly pendingInventory = new Map<string, object>();
  private localeMap: Record<string, string>;

  constructor(bridge: ProjetoRpgHostBridge = createWindowVttBridge()) {
    this.bridge = bridge;
    this.localeMap = flattenTranslations(ptBr);
  }

  setHostBridge(bridge: ProjetoRpgHostBridge): void {
    this.bridge = bridge;
    this.isGmFlag = false;
    this.pendingInventory.clear();
  }

  getHostBridge(): ProjetoRpgHostBridge {
    return this.bridge;
  }

  setUserIsGm(isGm: boolean): void {
    this.isGmFlag = isGm;
  }

  userIsGm(): boolean {
    try {
      const role = this.bridge.getViewerRole?.();
      return role === undefined ? this.isGmFlag : role === 'gm';
    } catch {
      return false;
    }
  }

  deepClone<T>(obj: T): T {
    return structuredClone(obj);
  }

  localize(key: string, params?: Record<string, string | number>): string {
    const raw = this.localeMap[key] ?? key;
    if (!params) return raw;
    return raw.replace(/\{(\w+)\}/g, (_, token: string) =>
      token in params ? String(params[token]) : `{${token}}`,
    );
  }

  formatNumber(value: number, locale = 'pt-BR'): string {
    return new Intl.NumberFormat(locale).format(value);
  }

  getTidySetting<T = unknown>(settingName: string, fallback?: T): T | undefined {
    try {
      const raw = globalThis.localStorage?.getItem(`${SETTINGS_STORAGE_PREFIX}${settingName}`);
      if (raw == null) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  setTidySetting(key: string, value: unknown): void {
    try {
      globalThis.localStorage?.setItem(`${SETTINGS_STORAGE_PREFIX}${key}`, JSON.stringify(value));
    } catch {
      // Ignore storage quota errors
    }
  }

  async dispatch(intent: ProjetoRpgIntent): Promise<string | null> {
    let res: Awaited<ReturnType<ProjetoRpgHostBridge['sendIntent']>>;
    try {
      res = await this.bridge.sendIntent(intent);
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    if (!res.ok) return res.error.message;
    const outcome = res.value;
    if ('status' in outcome) {
      if (outcome.status === 'pending_gm') return 'Ação pendente de aprovação do Mestre.';
      return outcome.status === 'rejected' ? (outcome.message ?? 'Ação recusada pelo Host.') : null;
    }
    if (!outcome.accepted) return outcome.reason ?? 'Ação recusada pelo Host.';
    return null;
  }

  // --- Character & Vitals Intents ---

  renameCharacter(characterId: string, name: string): Promise<string | null> {
    return this.dispatch({ kind: 'character.update', data: { characterId, name: name.trim() } });
  }

  /** Existing host character.update contract; the host validates score method, ownership and allocation. */
  updateBaseScores(characterId: string, baseScores: { method: 'manual' | 'point_buy'; scores: Record<Ability, number> }): Promise<string | null> {
    return this.dispatch({ kind: 'character.update', data: { characterId, baseScores } });
  }

  updateBiography(characterId: string, edits: readonly BiographyEdit[]): Promise<string | null> {
    return this.dispatch({ kind: 'character.biography', data: { characterId, edits } });
  }

  updateNpcBiography(tokenId: string, edits: readonly BiographyEdit[]): Promise<string | null> {
    return this.dispatch({ kind: 'npc.biography', data: { tokenId, edits } });
  }

  updateNpcPublicBiography(tokenId: string, expected: string, value: string): Promise<string | null> {
    return this.dispatch({ kind: 'npc.public_biography', data: { tokenId, expected, value } });
  }

  createNpcJournalEntry(tokenId: string, entry: JournalDraft): Promise<string | null> {
    return this.dispatch({ kind: 'npc.journal.create', data: { tokenId, entry } });
  }
  updateNpcJournalEntry(tokenId: string, entryId: string, expectedRevision: number, entry: JournalDraft): Promise<string | null> {
    return this.dispatch({ kind: 'npc.journal.update', data: { tokenId, entryId, expectedRevision, entry } });
  }
  removeNpcJournalEntry(tokenId: string, entryId: string, expectedRevision: number): Promise<string | null> {
    return this.dispatch({ kind: 'npc.journal.remove', data: { tokenId, entryId, expectedRevision } });
  }

  reorderNpcJournal(tokenId: string, expectedOrder: readonly string[], order: readonly string[]): Promise<string | null> {
    return this.dispatch({ kind: 'npc.journal.reorder', data: { tokenId, expectedOrder, order } });
  }

  createJournalEntry(characterId: string, entry: JournalDraft): Promise<string | null> {
    return this.dispatch({ kind: 'journal.create', data: { characterId, entry } });
  }

  updateJournalEntry(characterId: string, entryId: string, expectedRevision: number, entry: JournalDraft): Promise<string | null> {
    return this.dispatch({ kind: 'journal.update', data: { characterId, entryId, expectedRevision, entry } });
  }

  removeJournalEntry(characterId: string, entryId: string, expectedRevision: number): Promise<string | null> {
    return this.dispatch({ kind: 'journal.remove', data: { characterId, entryId, expectedRevision } });
  }

  /** Host-owned faction management; the Host validates revisions and permissions. */
  mutateBastion(intent: Extract<ProjetoRpgIntent, { kind: 'bastion.template.create' | 'bastion.template.update' | 'bastion.template.remove' | 'bastion.build.template' | 'bastion.create' | 'bastion.update' | 'bastion.remove' | 'bastion.build' | 'bastion.facility.update' | 'bastion.facility.remove' | 'bastion.order' | 'bastion.turn' }>): Promise<string | null> {
    return this.dispatch(intent);
  }

  mutateFaction(intent: Extract<ProjetoRpgIntent, { kind: 'faction.create' | 'faction.update' | 'faction.remove' | 'faction.relation' }>): Promise<string | null> {
    return this.dispatch(intent);
  }

  /** Host-owned vessel management. */
  mutateVehicle(intent: Extract<ProjetoRpgIntent, { kind: 'vehicle.create' | 'vehicle.update' | 'vehicle.remove' | 'vehicle.hp' | 'vehicle.transfer' | 'vehicle.coins' }>): Promise<string | null> {
    return this.dispatch(intent);
  }

  /** Host-owned party management. The Host enforces permissions and revisions. */
  mutateGroup(intent: Extract<ProjetoRpgIntent, { kind: 'group.create' | 'group.update' | 'group.remove' | 'group.transfer' | 'group.coins' | 'group.rest' }>): Promise<string | null> {
    return this.dispatch(intent);
  }

  openContainer(characterId: string, instanceId: string): Promise<string | null> {
    return this.dispatch({ kind: 'container.open', data: { characterId, instanceId } });
  }

  closeContainer(characterId: string, containerId: string): Promise<string | null> {
    return this.dispatch({ kind: 'container.close', data: { characterId, containerId } });
  }

  moveContainer(characterId: string, containerId: string, destinationId: InventoryLocation): Promise<string | null> {
    return this.dispatch({ kind: 'container.move', data: { characterId, containerId, destinationId } });
  }

  transferContainerItem(data: Extract<ProjetoRpgIntent, { kind: 'container.transfer' }>['data']): Promise<string | null> {
    if(!validContainerTransfer(data))return Promise.resolve('Transferência inválida. Verifique a origem, o destino e a quantidade.');
    return this.dispatch({ kind: 'container.transfer', data });
  }

  transferContainerCoins(data: Extract<ProjetoRpgIntent, { kind: 'container.coins' }>['data']): Promise<string | null> {
    return this.dispatch({ kind: 'container.coins', data });
  }

  setCharacterPortrait(characterId: string, portrait: string | null): Promise<string | null> {
    return this.dispatch({ kind: 'character.update', data: { characterId, portrait } });
  }

  async importAsset(): Promise<{ ok: true; asset: ImportedAsset | null } | { ok: false; error: string }> {
    if (!this.bridge.importAsset) {
      return { ok: false, error: 'Importação de imagens indisponível neste ambiente.' };
    }
    const bridge = this.bridge;
    const res = await callHost(() => bridge.importAsset!());
    if (!res.ok) return { ok: false, error: res.error.message };
    return { ok: true, asset: res.value };
  }

  removeCharacter(characterId: string): Promise<string | null> {
    return this.dispatch({ kind: 'character.remove', data: { characterId } });
  }

  changeHitPoints(
    characterId: string,
    kind: 'damage' | 'healing' | 'temp',
    amount: number,
  ): Promise<string | null> {
    if (!Number.isSafeInteger(amount) || amount < 0) return Promise.resolve('Quantidade de pontos de vida inválida.');
    return this.dispatch({
      kind: 'hp.change',
      data: { target: { characterId }, change: { kind, amount: Math.max(0, Math.floor(amount)) } },
    });
  }

  /** Apply a removable flat bonus to the derived maximum; never overwrite the base sheet. */
  addMaxHpAdjustment(characterId: string, delta: number): Promise<string | null> {
    if (!Number.isSafeInteger(delta) || Math.abs(delta) > 100_000) return Promise.resolve('Ajuste de PV máximos inválido.');
    if (delta === 0) return Promise.resolve(null);
    return this.addAdjustment(characterId, 'Ajuste de PV máximos (Tidy)', [{ type: 'flat_bonus', target: 'hp_max', value: delta }]);
  }

  /** @deprecated Use addMaxHpAdjustment with an explicit signed modifier. */
  setTempMaxHpStub(characterId: string, tempMax: number): Promise<string | null> {
    return this.addMaxHpAdjustment(characterId, tempMax);
  }

  setExhaustion(characterId: string, level: number): Promise<string | null> {
    if (!Number.isFinite(level)) return Promise.resolve('Nível de exaustão inválido.');
    const clamped = Math.max(0, Math.min(6, Math.round(level)));
    return this.dispatch({ kind: 'exhaustion.set', data: { target: { characterId }, level: clamped } });
  }

  toggleCondition(characterId: string, condition: string, currentlyActive: boolean): Promise<string | null> {
    return this.dispatch({
      kind: currentlyActive ? 'condition.remove' : 'condition.add',
      data: { target: { characterId }, condition },
    });
  }

  setDeathSaves(characterId: string, deathSaves: DeathSaves): Promise<string | null> {
    return this.dispatch({ kind: 'death.set', data: { characterId, deathSaves } });
  }

  startRest(characterId: string, kind: 'short' | 'long'): Promise<string | null> {
    return this.dispatch({ kind: 'rest.start', data: { kind, characterIds: [characterId] } });
  }

  spendHitDie(characterId: string, die: 6 | 8 | 10 | 12): Promise<string | null> {
    return this.dispatch({ kind: 'hit_dice.spend', data: { characterId, die } });
  }

  // --- Inventory Intents ---

  private async dispatchInventory(characterId: string, instanceId: string | null, intent: ProjetoRpgIntent): Promise<string | null> {
    const key = JSON.stringify([characterId, instanceId]);
    if (this.pendingInventory.has(key)) return 'Aguarde a conclusão da ação anterior.';
    const operation = {};
    this.pendingInventory.set(key, operation);
    try {
      return await this.dispatch(intent);
    } finally {
      if (this.pendingInventory.get(key) === operation) this.pendingInventory.delete(key);
    }
  }

  updateInventoryItem(
    characterId: string,
    instanceId: string,
    change: { equipped?: boolean; attuned?: boolean; quantity?: number; pact?: boolean },
  ): Promise<string | null> {
    if (change.quantity !== undefined && (!Number.isSafeInteger(change.quantity) || change.quantity < 1)) {
      return Promise.resolve('Quantidade de itens inválida.');
    }
    return this.dispatchInventory(characterId, instanceId, { kind: 'inventory.update', data: { characterId, instanceId, ...change } });
  }

  readInventoryItem(characterId: string, instanceId: string): Promise<string | null> {
    return this.dispatchInventory(characterId, instanceId, {
      kind: 'item.read',
      data: { characterId, instanceId },
    });
  }

  removeInventoryItem(characterId: string, instanceId: string, quantity?: number): Promise<string | null> {
    if (quantity !== undefined && (!Number.isSafeInteger(quantity) || quantity < 1)) {
      return Promise.resolve('Quantidade de itens inválida.');
    }
    return this.dispatchInventory(characterId, instanceId, {
      kind: 'inventory.remove',
      data: { characterId, instanceId, ...(quantity !== undefined ? { quantity } : {}) },
    });
  }

  updateCurrency(characterId: string, currency: Currency): Promise<string | null> {
    const keys = ['pp', 'gp', 'ep', 'sp', 'cp'] as const;
    if (keys.some((key) => !Number.isSafeInteger(currency[key]) || currency[key] < 0)) {
      return Promise.resolve('Quantidade de moedas inválida.');
    }
    return this.dispatchInventory(characterId, null, { kind: 'inventory.currency', data: { characterId, currency } });
  }

  // --- Rolls ---

  rollSave(characterId: string, ability: Ability, visibility: 'public' | 'gm' = 'public'): Promise<string | null> {
    return this.dispatch({ kind: 'roll.d20', data: { characterId, target: { kind: 'save', ability }, visibility } });
  }

  rollSkill(characterId: string, skill: Skill, visibility: 'public' | 'gm' = 'public'): Promise<string | null> {
    return this.dispatch({ kind: 'roll.d20', data: { characterId, target: { kind: 'skill', skill }, visibility } });
  }

  rollInitiative(characterId: string, visibility: 'public' | 'gm' = 'public'): Promise<string | null> {
    return this.dispatch({ kind: 'roll.d20', data: { characterId, target: { kind: 'initiative' }, visibility } });
  }

  rollDeathSave(characterId: string, visibility: 'public' | 'gm' = 'public'): Promise<string | null> {
    return this.dispatch({ kind: 'roll.d20', data: { characterId, target: { kind: 'death_save' }, visibility } });
  }

  /** Native character ability check. The Host derives the modifier and rolls the dice. */
  rollCharacterAbility(characterId: string, ability: Ability, visibility: 'public' | 'gm' = 'public'): Promise<string | null> {
    return this.dispatch({ kind: 'roll.d20', data: { characterId, target: { kind: 'ability', ability }, visibility } });
  }

  /** @deprecated For generic dice rolls only; use rollCharacterAbility for character checks. */
  rollAbilityCheck(
    characterName: string,
    abilityLabel: string,
    modifier: number,
    visibility: 'public' | 'gm' = 'public',
  ): Promise<string | null> {
    const formula = modifier === 0 ? '1d20' : modifier > 0 ? `1d20+${modifier}` : `1d20${modifier}`;
    return this.dispatch({
      kind: 'dice.roll',
      data: { formula, label: `${characterName} · ${abilityLabel}`, visibility },
    });
  }

  rollAttack(characterId: string, instanceId: string, visibility: 'public' | 'gm' = 'public'): Promise<string | null> {
    return this.dispatch({
      kind: 'roll.d20',
      data: { characterId, target: { kind: 'attack', instanceId }, visibility },
    });
  }

  rollDamage(
    characterId: string,
    instanceId: string,
    critical: boolean,
    visibility: 'public' | 'gm' = 'public',
  ): Promise<string | null> {
    return this.dispatch({ kind: 'roll.damage', data: { characterId, instanceId, critical, visibility } });
  }

  // --- NPC / Monster Token Intents ---

  changeTokenHitPoints(
    tokenId: string,
    kind: 'damage' | 'healing' | 'temp' | 'max',
    amount: number,
  ): Promise<string | null> {
    if (!Number.isSafeInteger(amount) || amount < (kind === 'max' ? 1 : 0) || amount > 100_000) return Promise.resolve('Quantidade de pontos de vida inválida.');
    return this.dispatch({
      kind: 'hp.change',
      data: { target: { tokenId }, change: { kind, amount: Math.max(0, Math.floor(amount)) } },
    });
  }

  toggleTokenCondition(
    tokenId: string,
    condition: string,
    currentlyActive: boolean,
  ): Promise<string | null> {
    return this.dispatch({
      kind: currentlyActive ? 'condition.remove' : 'condition.add',
      data: { target: { tokenId }, condition },
    });
  }

  setTokenExhaustion(tokenId: string, level: number): Promise<string | null> {
    if (!Number.isFinite(level)) return Promise.resolve('Nível de exaustão inválido.');
    const clamped = Math.max(0, Math.min(6, Math.round(level)));
    return this.dispatch({ kind: 'exhaustion.set', data: { target: { tokenId }, level: clamped } });
  }

  monsterUse(
    tokenId: string,
    featureId: string,
    change: 'spend' | 'restore',
  ): Promise<string | null> {
    return this.dispatch({
      kind: 'monster.use',
      data: { tokenId, featureId, change },
    });
  }

  monsterCast(tokenId: string, spellId: string, actionId?: string, extraSpellIds?: readonly string[], effects?: import('../../../../shared/protocol').IntentData<'monster.cast'>['effects']): Promise<string | null> {
    return this.dispatch({
      kind: 'monster.cast',
      data: { tokenId, spellId, ...(actionId ? { actionId } : {}), ...(extraSpellIds?.length ? { extraSpellIds: [...extraSpellIds] } : {}), ...(effects !== undefined ? { effects } : {}) },
    });
  }

  monsterSetLair(tokenId: string, lair: boolean): Promise<string | null> {
    return this.dispatch({
      kind: 'monster.lair',
      data: { tokenId, lair },
    });
  }

  monsterRest(tokenId: string, kind: 'short' | 'long' | 'refresh', hitDice?: Extract<ProjetoRpgIntent, { kind: 'monster.rest' }>['data']['hitDice']): Promise<string | null> {
    return this.dispatch({
      kind: 'monster.rest',
      data: { tokenId, kind, ...(hitDice ? { hitDice } : {}) },
    });
  }

  startGroupRest(characterIds: readonly string[], kind: 'short' | 'long'): Promise<string | null> {
    return this.dispatch({
      kind: 'rest.start',
      data: { kind, characterIds },
    });
  }

  // --- Host adjustments and compendium ---

  addAdjustment(characterId: string, name: string, effects: readonly unknown[]): Promise<string | null> {
    const label = name.trim();
    if (!label || label.length > 100 || effects.length < 1 || effects.length > 20 ||
        effects.some((effect) => typeof effect !== 'object' || effect === null || Array.isArray(effect))) {
      return Promise.resolve('Ajuste inválido: informe um nome e de 1 a 20 efeitos.');
    }
    // The host validates the complete EffectSchema and viewer permissions.
    return this.dispatch({ kind: 'adjustment.add', data: { characterId, name: label, effects } });
  }

  removeAdjustment(characterId: string, adjustmentId: string): Promise<string | null> {
    return this.dispatch({ kind: 'adjustment.remove', data: { characterId, adjustmentId } });
  }

  /** @deprecated Pass explicit host effect objects to addAdjustment. */
  addEffectStub(effectType: string, characterId: string): Promise<string | null> {
    try {
      const effect: unknown = JSON.parse(effectType);
      return this.addAdjustment(characterId, 'Efeito (Tidy)', [effect]);
    } catch {
      return Promise.resolve('Informe um efeito JSON completo ou use addAdjustment.');
    }
  }

  async searchCompendiumItems(query: string): Promise<IpcResult<readonly CompendiumItem[]>> {
    const bridge = this.bridge;
    const text = query.trim();
    if (!text) return { ok: true, value: [] };
    if (!bridge.searchItems) return { ok: false, error: { code: 'NO_HOST', message: 'Busca do compêndio indisponível.' } };
    const result = await callHost(() => bridge.searchItems!(text));
    if (!result.ok) return result;
    if (!Array.isArray(result.value) || !result.value.every(isCompendiumItem)) {
      return { ok: false, error: { code: 'INVALID_ITEMS', message: 'Resposta inválida do compêndio.' } };
    }
    return { ok: true, value: result.value };
  }

  addCompendiumItem(characterId: string, item: CompendiumItem, selection: CompendiumSelection): Promise<string | null> {
    const intent = compendiumIntentData(item, selection);
    if (!intent) return Promise.resolve('Seleção ou quantidade inválida.');
    return this.dispatchInventory(characterId, null, { kind: intent.kind, data: { characterId, ...intent.data } });
  }

  setHeroicInspiration(characterId: string, value: boolean): Promise<string | null> {
    return this.dispatch({ kind: 'heroic.set', data: { characterId, value } });
  }

  /** @deprecated Use `setHeroicInspiration(characterId, value)` instead. */
  toggleHeroicInspirationStub(characterId: string, currentValue = false): Promise<string | null> {
    return this.setHeroicInspiration(characterId, !currentValue);
  }

  /** @deprecated Render CompendiumBrowser or use searchCompendiumItems; Foundry tab IDs are not host navigation targets. */
  openCompendiumStub(tabId: string): void {
    console.warn('Use CompendiumBrowser or the inventory drawer instead of the Foundry compendium tab:', tabId);
  }
}

function flattenTranslations(
  obj: Record<string, unknown>,
  prefix = '',
  out: Record<string, string> = {},
): Record<string, string> {
  for (const [k, v] of Object.entries(obj)) {
    const nextKey = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') {
      out[nextKey] = v;
    } else if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      flattenTranslations(v as Record<string, unknown>, nextKey, out);
    }
  }
  return out;
}
