import { itemDescriptionChatMessage } from '../features/item-description-chat';
import { ConditionSchema, CreatureSchema, type Creature } from 'rules-engine/schemas';
import { monsterProficiencyBonus, monsterSaveBonus, abilityModifier } from 'rules-engine/math';
import { npcHitDice } from 'rules-engine/rest';
import { NpcShortRestDialog } from '../components/NpcShortRestDialog';
import { effectiveConditions } from 'rules-engine/conditions';
import { confirmAction, confirmThen } from '../../../store/confirm';
import { NpcAbilityEdit, NpcNumber, type NpcDefinitionEdit } from '../components/NpcDefinitionFields';
import { NpcDefinitionSidebar } from '../components/NpcDefinitionSidebar';
import { npcDraftEffectPills } from '../components/npc-trait-draft';
import { createPortal } from 'react-dom';
import { ItemsActionBar, useItemTableControls } from '../components/TidyItemTable';
import { NPC_GEAR_SECTION, NpcGearTable, type NpcInventoryPanelOptions } from '../components/NpcGearTable';
import { NpcSpellReferenceWindow } from '../components/NpcSpellReferenceWindow';
import { npcSpellReference, npcSpellChatMessage } from '../components/npc-spell-presentation';
import { NpcSpellbookEditor, type NpcSpellEditRequest } from '../components/NpcSpellbookEditor';
import type { LoadNpcSpellCatalog } from '../components/NpcSpellCatalog';
import { Fragment, type ReactNode, type MouseEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type ProjetoRpgTidyApi, tidy5eProjetoRpgApi, useTidyExtensions } from '../ProjetoRpgTidyApi';
import { NpcTraits, npcCreatureTypeLabel, npcMovementPills, type NpcEffectiveDefenses } from '../components/NpcTraits';
import { SecondaryAbilityScore } from '../components/SecondaryAbilityScore';
import { useCharacterAbilityLayout } from '../components/character-ability-layout';
import { TidyActorPortrait } from '../components/TidyActorPortrait';
import { resolveNpcHitPoints, npcHpChange, parseNpcHpAmount } from './npc-hit-points';
import { CharacterHitPoints } from '../components/CharacterHitPoints';
import { deathSaveTrayState, deathTrayPreference, type DeathTrayPreference } from '../features/death-saves';
import { scopedStorageKey, type PersistenceScope } from '../persistence-scope';
import { TidySettingsScope, useTidySettingsStore, useTidySetting } from '../settings/store';
import { buildSkillRollContextMenu } from '../context-menu/builders';
import { TidyContextMenuProvider, useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { NpcRollDetails, NpcRollIndicator, findNpcRollPreview, npcRollTooltip, npcDisplayedModifier } from '../components/NpcRollDetails';
import { NpcSkillsCard } from '../components/NpcSkillsCard';
import { NpcToolsCard, type LoadNpcToolCatalog } from '../components/NpcToolsCard';
import { NpcStatblockContents, NpcSpellbookContents, npcSpellRows, type NpcFeature, type NpcCombatActions, type NpcSpellEffects, type NpcSpellTargetRequest } from '../components/NpcStatblockTables';
import { NpcFormControl, type NpcFormControls } from '../components/NpcFormControl';
import { NpcLegendaries } from '../components/NpcLegendaries';
import { NpcLoyaltyBadge, NpcLoyaltyTracker } from '../components/NpcLoyalty';
import { NpcConcentrationCheckDialog } from '../components/NpcConcentrationCheckDialog';
import { NpcArmorClassDetails } from '../components/NpcArmorClassDetails';
import { CONDITION_SUMMARIES } from '../../../../../shared/condition-summaries';
import { TooltipButton } from '../tooltips/TooltipButton';
import { TidyTooltip } from '../tooltips/TooltipPortal';
import type {
  MonsterBlockView,
  MonsterSpellEntry,
  CharacterBiography,
  SessionToken,
  NpcRollRequest,
  NpcRollPreview,
  NpcRollTarget,
  DeclaredRollMode,
} from '../host-api';
import {
  ABILITIES,
  ABILITY_LABEL,
  CONDITION_LABEL,
  MAX_EXHAUSTION_LEVEL,
  SKILL_LABEL,
  TABLE_CONDITIONS,
  sizeLabel,
  senseLabel,
} from '../labels';
import { tidyThemeEngine, useTidyTheme } from '../theme/engine';
import type { PortraitShape, TidyTheme } from '../types';
import { SheetWindow } from './SheetWindow';
import { extensionEnabled, SafeExtension } from '../components/ExtensionBoundary';
import { TidyTabs } from '../components/TidyTabs';
import { useActorTabs } from '../components/useActorTabs';
import { ActorSidebarToggle, useActorSidebarPreference } from '../components/ActorSidebarToggle';
import { TidyPersistentTab, tabPanelAttributes } from '../components/TidyPersistentTab';
import { NpcBiography } from '../components/NpcBiography';
import { normalizeBiography, useBiographyEditor } from '../biography';
import { JournalPages } from '../tabs/SyncedJournalTab';
import { GameIcon } from '../components/GameIcon';
import { FieldToggle } from '../components/FieldToggle';
import { conditionPresentation, canChangeCondition } from '../features/condition-presentation';
import { npcConditionImmunities } from '../features/npc-condition-immunities';

export interface TidyNpcSheetProps {
  /** Linked map token (optional for compendium-only previews). */
  token?: SessionToken;
  /** Campaign and viewer identity for local journal and settings persistence. */
  persistenceScope?: PersistenceScope;
  /** Pre-loaded `MonsterBlockView` (if omitted, loads via `api.loadMonsterBlock(token.monsterId)`). */
  block?: MonsterBlockView | null;
  /** Host-confirmed current form identity; never infer transformed data from the catalog. */
  resolvedBlockKey?: string;
  formLabel?: string;
  blockStatus?: 'loading' | 'unavailable';
  isGm?: boolean;
  canControlToken?: boolean;
  canReadNotes?: boolean;
  stored?: boolean;
  inCombat?: boolean;
  tokenInCombat?: boolean;
  /** Host-owned persistent inventory; statblock gear remains a separate reference. */
  inventoryPanel?: ((options: NpcInventoryPanelOptions) => ReactNode) | null;
  /** Names only from the viewer's filtered session projection. */
  conditionTokens?: Readonly<Record<string, { name: string }>>;
  /** Existing host-owned effects and duration controls for the linked token. */
  actorEffectsPanel?: ((options: { draft?: Creature; change: (next: Creature) => void; disabled: boolean; unlocked: boolean; active: boolean; theme: TidyTheme }) => ReactNode) | null;
  /** The creation tool editor for a homebrew creature (note 0240): an "Editar" tab, opened first. */
  editorPanel?: ReactNode;
  catalogDefinitionAction?: ReactNode;
  definitionEdit?: NpcDefinitionEdit;
  portraitEdit?: { choose: (mapArtwork?: boolean) => Promise<string | null>; remove: (mapArtwork?: boolean) => Promise<string | null> };
  loadSpellCatalog?: LoadNpcSpellCatalog;
  loadToolCatalog?: LoadNpcToolCatalog;
  createSpellScroll?: (entry: MonsterSpellEntry) => Promise<string | null>;
  renderSpellTargets?: (request: NpcSpellTargetRequest) => ReactNode;
  /** Existing host combat controls for explicitly supported action IDs. */
  combatActions?: NpcCombatActions;
  /** Host-advertised form selection/reversion, independent of block loading. */
  formControls?: NpcFormControls;
  /** Host computes the current token's modifier, effects and dice; never pass a statblock bonus. */
  onNpcRoll?: (request: NpcRollRequest) => Promise<string | null>;
  rollPreviews?: readonly NpcRollPreview[];
  /** Present only for an authorized NPC; absence is not an empty biography. */
  npcBiography?: CharacterBiography;
  /** Current token defenses, derived by the host from visible state; never used to mutate the statblock. */
  effectiveDefenses?: NpcEffectiveDefenses;
  effectiveDefensesStatus?: 'loading' | 'unavailable';
  floating?: boolean;
  onClose: () => void;
  api?: ProjetoRpgTidyApi;
}


function formatCr(cr: number): string {
  if (cr === 0.125) return '1/8';
  if (cr === 0.25) return '1/4';
  if (cr === 0.5) return '1/2';
  return String(cr);
}

function abilityMod(score: number): number {
  return Math.floor((score - 10) / 2);
}

/**
 * React port of `Tidy5eNpcSheetQuadrone` (`NpcSheet.svelte`), aligned with
 * `projeto_rpg`'s `MonsterBlockView`, `CreatureData`, and `monster.*` intents.
 */
export function TidyNpcSheet(props: TidyNpcSheetProps) {
  return props.persistenceScope
    ? <TidySettingsScope scope={props.persistenceScope}><ScopedNpcSheet {...props} /></TidySettingsScope>
    : <ScopedNpcSheet {...props} />;
}

function ScopedNpcSheet(props: TidyNpcSheetProps) {
  const { scope } = useTidySettingsStore();
  const identity = JSON.stringify([scope?.campaignId, scope?.playerId, props.token?.id, props.token?.monsterId, props.token ? undefined : props.block?.creature.id, props.isGm ?? false, props.canControlToken ?? props.isGm ?? false]);
  return <TidyContextMenuProvider key={identity}><NpcSheetInstance {...props} /></TidyContextMenuProvider>;
}

function NpcSheetInstance({
  token,
  block: providedBlock,
  resolvedBlockKey,
  formLabel,
  blockStatus,
  isGm = false,
  canControlToken = isGm,
  canReadNotes = false,
  stored = false,
  inCombat = false,
  tokenInCombat = false,
  inventoryPanel,
  actorEffectsPanel,
  conditionTokens = {},
  editorPanel,
  catalogDefinitionAction,
  definitionEdit,
  portraitEdit,
  loadSpellCatalog,
  loadToolCatalog,
  createSpellScroll,
  renderSpellTargets,
  combatActions,
  formControls,
  onNpcRoll,
  rollPreviews,
  npcBiography,
  effectiveDefenses,
  effectiveDefensesStatus,
  floating = false,
  onClose,
  api = tidy5eProjetoRpgApi,
}: TidyNpcSheetProps) {
  useTidyExtensions(api);
  const [loaded, setLoaded] = useState<{ api: ProjetoRpgTidyApi; monsterId: string; block: MonsterBlockView | null } | null>(null);
  const { scope } = useTidySettingsStore();
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [theme, setTheme] = useState<TidyTheme>(api.config.defaultTheme);
  const [definitionDraft, setDefinitionDraft] = useState<{ sourceKey: string; original: Creature; value: Creature } | null>(null);
  const [definitionBusy, setDefinitionBusy] = useState(false);
  const [featureEditRequest, setFeatureEditRequest] = useState<import('../components/npc-statblock-draft').NpcDraftFeatureRef>();
  const [spellEditRequest, setSpellEditRequest] = useState<NpcSpellEditRequest | null>(null);
  const [editSidebarExpanded, setEditSidebarExpanded] = useState(true);
  const [privateEditingTab, setPrivateEditingTab] = useState<'biography' | null>(null);
  const definitionPending = useRef(false);
  const unlocked = isGm && definitionDraft !== null;
  const draft = unlocked ? definitionDraft.value : undefined;
  const draftDirty = definitionDraft !== null && JSON.stringify(definitionDraft.original) !== JSON.stringify(definitionDraft.value);
  const draftStale = definitionDraft !== null && definitionDraft.sourceKey !== definitionEdit?.sourceKey;
  const draftDisabled = definitionBusy || draftStale || !definitionEdit?.available;
  const validation = draft ? CreatureSchema.safeParse(draft) : null;
  const latestDefinition = useRef({ active: true, draft: definitionDraft, available: definitionEdit?.available === true, sourceKey: definitionEdit?.sourceKey });
  useLayoutEffect(() => {
    latestDefinition.current = { active: true, draft: definitionDraft, available: definitionEdit?.available === true, sourceKey: definitionEdit?.sourceKey };
    return () => { latestDefinition.current = { ...latestDefinition.current, active: false }; };
  }, [definitionDraft, definitionEdit?.available, definitionEdit?.sourceKey]);
  const currentDraft = () => {
    const now = latestDefinition.current;
    return now.active && now.draft === definitionDraft && now.available && now.sourceKey === definitionDraft?.sourceKey;
  };
  const changeDefinition = (value: Creature) => {
    if (!definitionPending.current && currentDraft()) setDefinitionDraft(current => current && current === definitionDraft ? { ...current, value } : current);
  };
  const discardDefinition = () => {
    if (definitionPending.current) return;
    if (draftDirty) confirmThen({ title: 'Descartar alterações não salvas?', action: 'Descartar', danger: true }, () => { if (!definitionPending.current && latestDefinition.current.active && latestDefinition.current.draft === definitionDraft) setDefinitionDraft(null); });
    else setDefinitionDraft(null);
  };
  const closeSheet = () => {
    if (definitionPending.current) return;
    if (draftDirty) confirmThen({ title: 'Descartar alterações não salvas?', action: 'Descartar', danger: true }, () => { if (!definitionPending.current && latestDefinition.current.active && latestDefinition.current.draft === definitionDraft) onClose(); });
    else onClose();
  };
  const saveDefinition = async () => {
    if (!definitionEdit?.available || !validation?.success || draftStale || !draftDirty || definitionPending.current) return;
    definitionPending.current = true;
    setDefinitionBusy(true);
    try {
      if (!(await confirmAction({ title: 'Salvar variante da criatura?', detail: 'As alterações ficam apenas nesta ficha da campanha. O original do compêndio, os outros NPCs e os PV atuais permanecem iguais.', action: 'Salvar variante' }))) return;
      if (!currentDraft()) { setErrorBanner('O bloco ou a disponibilidade da edição mudou. Revise o estado atual.'); return; }
      const problem = await definitionEdit.save(validation.data);
      setErrorBanner(problem);
      if (!problem) setDefinitionDraft(null);
    } catch (error) {
      setErrorBanner(error instanceof Error ? error.message : String(error));
    } finally {
      definitionPending.current = false;
      setDefinitionBusy(false);
    }
  };
  const headerRef = useRef<HTMLElement>(null);
  const [deathTray, setDeathTray] = useState<DeathTrayPreference | null>(null);
  const [deathConfigOpen, setDeathConfigOpen] = useState(false);
  useEffect(() => { setDeathConfigOpen(false); }, [unlocked]);
  const [exhaustionOpen, setExhaustionOpen] = useState(false);
  const exhaustionTrigger = useRef<HTMLButtonElement>(null);
  const exhaustionSelected = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (exhaustionOpen) exhaustionSelected.current?.focus(); }, [exhaustionOpen]);
  const closeExhaustion = () => { setExhaustionOpen(false); requestAnimationFrame(() => exhaustionTrigger.current?.focus()); };
  const [showArmorDetails, setShowArmorDetails] = useState(false);
  const [swapAbilityScoreAndBonus] = useTidySetting('swapAbilityScoreAndBonus');
  const [headerCheckKey, setHeaderCheckKey] = useState<string | null>(null);
  const [shortRestOpen, setShortRestOpen] = useState(false);
  const [conditionsOpen, setConditionsOpen] = useState(true);
  const [conditionReferences] = useTidySetting('referenceTooltipCondition');
  const resourcePending = useRef(false);
  const [resourceBusy, setResourceBusy] = useState(false);
  const [secretRoll, setSecretRoll] = useState(false);
  const [spellReference, setSpellReference] = useState<{ contextKey: string | undefined; entry: MonsterSpellEntry } | null>(null);
  const [detailTarget, setDetailTarget] = useState<NpcRollTarget | null>(null);
  const [menusEnabled] = useTidySetting('useContextMenu');
  const { openMenu, closeMenu } = useTidyContextMenu();
  useEffect(() => {
    closeMenu();
    setShortRestOpen(false);
    setDetailTarget(null); setShowArmorDetails(false); setExhaustionOpen(false); setSpellReference(null);
    if (!unlocked) { setSpellEditRequest(null); setFeatureEditRequest(undefined); }
  }, [unlocked, closeMenu]);
  const sheetId = token?.id ?? providedBlock?.creature.id ?? 'npc';
  const canConfigureNpc = canControlToken && token?.id !== undefined && unlocked;
  const statblockControls = useItemTableControls(sheetId, 'statblock', 'npc', canConfigureNpc);
  const spellbookControls = useItemTableControls(sheetId, 'spellbook', 'npc', canConfigureNpc);
  const inventoryControls = useItemTableControls(sheetId, 'inventory', 'npc', !!inventoryPanel && (isGm ? canConfigureNpc : canControlToken && token?.id !== undefined));
  const themeSettings = useTidyTheme({ id: sheetId, documentName: 'Actor', type: 'npc' });
  const setPortraitShape = (shape: PortraitShape) => {
    if (!unlocked || draftDisabled || !scope || !currentDraft()) return;
    tidyThemeEngine.saveSheetThemeSettings({ id: sheetId, documentName: 'Actor', type: 'npc', scope }, {
      ...tidyThemeEngine.getRawSheetThemeSettings(sheetId, scope), portraitShape: shape,
    });
  };
  const journalKey = scope
    ? scopedStorageKey('vtt:tidy5e:npc-journal', scope, sheetId)
    : `vtt:tidy5e:npc-journal:${sheetId}`;


  const monsterId = token?.monsterId ?? null;
  const current = loaded?.api === api && loaded.monsterId === monsterId ? loaded : null;
  const transformed = !!(token?.form || token?.shift);
  const loadedBlock = transformed && !resolvedBlockKey ? null : providedBlock !== undefined ? providedBlock : current?.block ?? null;
  const loading = !loadedBlock && (blockStatus === 'loading' || (!transformed && providedBlock === undefined && monsterId !== null && current === null));

  useEffect(() => {
    if (providedBlock !== undefined || !monsterId || transformed) return;
    let alive = true;
    const finish = (block: MonsterBlockView | null, error: string | null) => {
      if (!alive) return;
      setLoaded({ api, monsterId, block });
      setErrorBanner(error);
    };
    void api.loadMonsterBlock(monsterId).then(
      (res) => res.ok
        ? finish(res.value, res.value === null ? 'Este monstro não está no compêndio.' : null)
        : finish(null, res.error.message),
      (error: unknown) => finish(null, error instanceof Error ? error.message : String(error)),
    );
    return () => { alive = false; };
  }, [api, monsterId, providedBlock, transformed]);

  const creature = loadedBlock?.creature ?? null;
  const loyaltyEligible = isGm && token?.npcDeathSaves !== undefined && token.characterId === null && !!token.monsterId && !token.summon && token.hp != null;
  const loyalty = loyaltyEligible ? token.npcLoyalty : undefined;
  const abilityLayout = useCharacterAbilityLayout(headerRef, ABILITIES.length + (loyalty !== undefined ? 1 : 0), creature !== null);
  const spells = loadedBlock?.spells ?? [];
  const spellBlockKey = resolvedBlockKey ?? creature?.id;
  const spellContextKey = token
    ? JSON.stringify([token.id, token.monsterId, token.form, token.shift, creature?.id])
    : creature?.id;
  const viewedSpell = spellReference && spellReference.contextKey === spellContextKey
    ? spells.find(entry => entry.spellId === spellReference.entry.spellId && entry.action?.id === spellReference.entry.action?.id && entry.use?.id === spellReference.entry.use?.id)
    : undefined;
  const armorClass = effectiveDefenses?.ac ?? creature?.ac;
  const tokenId = token?.id;
  const uses = token?.uses ?? { spent: {}, lair: false };
  const conditions = token?.conditions ?? { active: [], exhaustion: 0 };


  const { max: hpMax, current: hpCurrent, temp: hpTemp, tempMax: hpTempMax, baseMax: hpBaseMax } = resolveNpcHitPoints(token?.hp, creature?.hp.average ?? 0);
  const hpPct = hpMax > 0 ? Math.max(0, Math.min(100, Math.round((hpCurrent / hpMax) * 100))) : 0;

  const canEditSheet = canControlToken && tokenId !== undefined;
  const canEdit = canEditSheet && !stored;
  const canEditHp = canEdit && token?.hp != null;
  const npcDeath = token?.npcDeathSaves;
  const canConfigureDeath = isGm && canEditHp && !!token?.monsterId && token.characterId === null && !token.summon && !token.form && !token.shift && !token.dead && hpCurrent > 0 && !inCombat;
  const automaticDeath = !!npcDeath && (hpCurrent === 0 || npcDeath.dead);
  const currentDeathTray = deathTrayPreference(deathTray, sheetId, automaticDeath);
  if (currentDeathTray !== deathTray) setDeathTray(currentDeathTray);
  const showDeath = !!npcDeath && currentDeathTray.visible && !unlocked;
  const deathStatus = npcDeath ? deathSaveTrayState({ value: hpCurrent, max: hpMax }, npcDeath, tokenInCombat, canEdit) : undefined;
  const canAdjustDeath = isGm && canEditHp && hpCurrent === 0 && !!npcDeath && !npcDeath.dead;
  const resetDeath = () => {
    if (canAdjustDeath && tokenId) runResourceAction(() => api.adapter.dispatch({ kind: 'monster.death_set', data: { tokenId, successes: 0, failures: 0 } }));
  };
  const resetHpAvailable = canEditHp && !!token?.monsterId && token.characterId === null && !token.summon && !token.form && !token.shift;
  const canResetHp = resetHpAvailable && !unlocked && !(npcDeath?.dead);
  const hitDiceSpent = token?.npcHitDiceSpent ?? 0;
  const hitDicePool = token?.characterId === null && !token.summon && !token.form && !token.shift && creature ? npcHitDice(creature.hp.formula, hitDiceSpent) : undefined;
  const canRestNpc = isGm && resetHpAvailable && !unlocked && !inCombat && !token?.dead && hpCurrent > 0;
  useEffect(() => { if (!canRestNpc) setShortRestOpen(false); }, [canRestNpc]);
  const privateAccess = canEditSheet && token?.characterId === null && token.monsterId !== null;
  const committedBiography = privateAccess || canReadNotes ? npcBiography ?? token?.npcBiography : undefined;
  const committedJournal = privateAccess || canReadNotes ? token?.npcJournal : undefined;
  const biographyEditor = useBiographyEditor(journalKey + ':biography-draft', tokenId ?? '', committedBiography,
    normalizeBiography(undefined), privateAccess, api.adapter, 'npc');
  const publicBiography = token?.npcPublicBiography ?? '';
  const publicBiographyEditor = useBiographyEditor(journalKey + ':public-biography-draft', tokenId ?? '', privateAccess ? { biography: publicBiography } : undefined,
    normalizeBiography(undefined), privateAccess, api.adapter, 'npc-public');
  const resourceUses = token?.characterId === null && !!loadedBlock && (!transformed || !!resolvedBlockKey) ? token.uses : undefined;
  const portraitShape = themeSettings.portraitShape ?? api.config.defaultPortraitShape;
  const tokenPortrait = portraitShape === 'token';
  const actorPortrait = token?.npcPortrait === undefined ? token?.image ?? loadedBlock?.artwork : token.npcPortrait;
  const portraitHash = tokenPortrait ? token?.image ?? (token ? actorPortrait : loadedBlock?.tokenArtwork ?? actorPortrait) : actorPortrait;
  const portraitSrc = portraitHash ? `vtt-asset://${portraitHash}` : null;
  const title = token?.name ?? creature?.name ?? 'PdM / Monstro';

  const sheetCtx = { sheetKind: 'npc' as const, token, block: loadedBlock, isGm };
  const headerControls = api
    .getRegisteredHeaderControls()
    .filter((c) => extensionEnabled(c.id, c.visible, sheetCtx));
  const customTabs = api
    .getRegisteredNpcTabs()
    .filter((t) => extensionEnabled(t.id, t.enabled, sheetCtx));
  const tabSelection = useActorTabs([
    { id: 'statblock', title: 'Estatísticas', iconClass: 'fas fa-scroll' },
    { id: 'inventory', title: 'Equipamento', iconClass: 'fas fa-box-open' },
    { id: 'spellbook', title: 'Magias', iconClass: 'fas fa-wand-sparkles' },
    { id: 'effects', title: 'Efeitos', iconClass: 'fas fa-bolt' },
    { id: 'biography', title: 'Biografia', iconClass: 'fas fa-book-open' },
    { id: 'journal', title: 'Diário', iconClass: 'fas fa-feather' },
    { id: 'editor', title: 'Editar', iconClass: 'fas fa-pen-to-square', available: editorPanel != null },
  ], customTabs, editorPanel != null ? 'editor' : 'statblock', { documentName: 'Actor', type: 'npc', id: sheetId });
  if (privateEditingTab !== null && (!privateAccess || !tabSelection.isTabActive(privateEditingTab) || unlocked)) setPrivateEditingTab(null);
  const beginDefinitionEdit = () => {
    if (!isGm || !definitionEdit?.available || unlocked || definitionPending.current || resourcePending.current || !latestDefinition.current.active || latestDefinition.current.sourceKey !== definitionEdit.sourceKey) return;
    setFeatureEditRequest(undefined);
    setSpellEditRequest(null);
    const value = { ...structuredClone(definitionEdit.definition), name: token?.name ?? definitionEdit.definition.name };
    setDefinitionDraft({ sourceKey: definitionEdit.sourceKey, original: value, value });
    setEditSidebarExpanded(true);
    setPrivateEditingTab(null);
  };
  const beginPrivateEdit = (tab: 'biography') => {
    if (!privateAccess || !tabSelection.isTabActive(tab)) return;
    if (isGm && definitionEdit?.available) beginDefinitionEdit();
    else setPrivateEditingTab(tab);
  };
  const privateMode = (tab: 'biography') => privateAccess && (unlocked || privateEditingTab === tab);
  const finishPrivateEdit = () => setPrivateEditingTab(null);
  const sidebar = useActorSidebarPreference('npc', tabSelection.selectedTabId);
  const sidebarExpanded = unlocked ? editSidebarExpanded : sidebar.expanded;
  const conditionPermissions = { canEdit: canEdit && tabSelection.isTabActive('effects'), isGm };
  const conditionImmunities = npcConditionImmunities(effectiveDefenses?.conditionImmunities);
  const stateFor = (condition: string) => conditionPresentation(condition, conditions, conditionImmunities, conditionTokens);
  const exhaustionState = stateFor('exhaustion');
  const canIncreaseExhaustion = canChangeCondition(exhaustionState, conditionPermissions, 'add');

  const runAction = (promise: Promise<string | null>): void => {
    void promise.then((err) => {
      setErrorBanner(err);
    }, (error: unknown) => setErrorBanner(error instanceof Error ? error.message : String(error)));
  };

  // Serialize resource corrections from both sidebar and action rows.
  const runResourceAction = (action: () => Promise<string | null>): void => {
    if (resourcePending.current) return;
    resourcePending.current = true;
    setResourceBusy(true);
    void Promise.resolve().then(action).then(setErrorBanner, (error: unknown) =>
      setErrorBanner(error instanceof Error ? error.message : String(error))).finally(() => {
      resourcePending.current = false;
      setResourceBusy(false);
    });
  };
  const changeLoyalty = (value: number | null) => {
    if (!loyaltyEligible || !tokenId) return;
    runResourceAction(() => api.adapter.dispatch({ kind: 'monster.loyalty', data: { tokenId, value, expected: loyalty ?? null } }));
  };
  const contextualRoll = canEdit && !unlocked && !!loadedBlock && !!onNpcRoll;
  const previews = contextualRoll ? rollPreviews : undefined;
  const previewFor = (target: NpcRollTarget) => findNpcRollPreview(previews, target);
  const initiativePreview = previewFor({ kind: 'initiative' });
  const initiativeDisplay = npcDisplayedModifier(creature?.initiative, initiativePreview);
  useEffect(() => { if (!contextualRoll) setDetailTarget(null); }, [contextualRoll]);
  const canRoll = canEdit && !resourceBusy && !unlocked;
  const play = useRef({ active: true, canEdit, unlocked, tokenId, spellBlockKey });
  useLayoutEffect(() => {
    play.current = { active: true, canEdit, unlocked, tokenId, spellBlockKey };
    return () => { play.current = { ...play.current, active: false }; };
  }, [canEdit, unlocked, tokenId, spellBlockKey]);
  const canUseCurrentPlay = () => play.current.active && play.current.canEdit && !play.current.unlocked &&
    play.current.tokenId === tokenId && play.current.spellBlockKey === spellBlockKey;
  const requestRoll = (target: NpcRollTarget, label: string, base: number, mode: DeclaredRollMode = 'normal') => {
    if (!canRoll || !canUseCurrentPlay()) return;
    if (contextualRoll && onNpcRoll) {
      runResourceAction(() => onNpcRoll({ target, mode, visibility: secretRoll ? 'gm' : 'public' }));
    } else if (mode === 'normal') {
      // Compatibility only for older injected hosts; this is not a contextual roll.
      runResourceAction(() => api.adapter.rollAbilityCheck(title, label, base));
    }
  };
  const rollMenu = (target: NpcRollTarget, label: string, base: number) => (event: MouseEvent<HTMLButtonElement>) => {
    if (!menusEnabled || !contextualRoll || !canRoll) return;
    openMenu(event, buildSkillRollContextMenu({
      label, canRoll,
      onRollNormal: () => requestRoll(target, label, base),
      onRollAdvantage: () => requestRoll(target, label, base, 'advantage'),
      onRollDisadvantage: () => requestRoll(target, label, base, 'disadvantage'),
      onInspect: previewFor(target) ? () => setDetailTarget(target) : undefined,
    }), theme);
  };
  const changeResource = (id: string, change: 'spend' | 'restore') => {
    if (!canEdit || !tokenId || !resourceUses) return;
    runResourceAction(() => api.adapter.monsterUse(tokenId, id, change));
  };
  const setLair = (inside: boolean) => {
    if (!isGm || !tokenId || !resourceUses) return;
    runResourceAction(() => api.adapter.monsterSetLair(tokenId, inside));
  };

  const applyNpcHp = async (field: 'value' | 'max' | 'temp', raw: string): Promise<string | null> => {
    if (!canEditHp || !tokenId || resourcePending.current) { const error = 'Ação indisponível.'; setErrorBanner(error); return error; }
    const current = field === 'value' ? hpCurrent : field === 'max' ? hpBaseMax : hpTemp;
    const change = npcHpChange(field, current, raw);
    if (!change) {
      const error = 'Informe um número inteiro válido de pontos de vida.';
      setErrorBanner(error);
      return error;
    }
    resourcePending.current = true;
    setResourceBusy(true);
    try {
      const error = await api.adapter.changeTokenHitPoints(tokenId, change.kind, change.amount);
      setErrorBanner(error);
      return error;
    } finally {
      resourcePending.current = false;
      setResourceBusy(false);
    }
  };

  const concentrationBlocked = token?.dead || (token?.hp != null && hpCurrent <= 0)
    ? 'Sem PV ou morto' : effectiveConditions(conditions.active.flatMap(condition => {
      const parsed = ConditionSchema.safeParse(condition.condition);
      return parsed.success ? [parsed.data] : [];
    })).has('incapacitated') ? 'Incapacitado' : undefined;
  const castBlocked = concentrationBlocked ?? (effectiveDefenses?.armorCastBlocked ? 'Armadura sem treinamento' : undefined);
  const runSpellResource = async (action: () => Promise<string | null>, concentrationCheck = false): Promise<string | null> => {
    if (!canEdit || !tokenId || !resourceUses || unlocked || !canUseCurrentPlay() || (concentrationCheck ? concentrationBlocked : castBlocked) || resourcePending.current) return 'Ação indisponível.';
    resourcePending.current = true; setResourceBusy(true);
    try {
      const error = await action();
      setErrorBanner(error);
      return error;
    } finally {
      resourcePending.current = false; setResourceBusy(false);
    }
  };

  const resources = { renderSpellTargets, uses: resourceUses, canEdit: canEdit && !!resourceUses && !unlocked, pending: resourceBusy, onChange: changeResource,
    castBlocked, concentration: canEdit ? token?.concentration : undefined,
    concentrationModifier: previewFor({ kind: 'save', ability: 'con' })?.modifier,
    inspectConcentration: contextualRoll && previewFor({ kind: 'save', ability: 'con' }) ? () => setDetailTarget({ kind: 'save', ability: 'con' }) : undefined,
    checkConcentration: canEdit && tokenId && token?.concentration && !unlocked && !concentrationBlocked ? (dc: number, mode: DeclaredRollMode) => runSpellResource(() => {
      const current = token.concentration;
      if (!current) return Promise.resolve('Concentração indisponível.');
      return api.adapter.dispatch({ kind: 'monster.concentration_check', data: { tokenId, spellId: current.spellId, ...(current.castingId ? { castingId: current.castingId } : {}), dc, mode } });
    }, true) : undefined,
    endConcentration: canEdit && tokenId && token?.concentration && !unlocked ? () => {
      const current = token.concentration;
      if (current) runResourceAction(() => api.adapter.dispatch({ kind: 'concentration.end', data: {
        tokenId, spellId: current.spellId, ...(current.castingId ? { castingId: current.castingId } : {}),
      } }));
    } : undefined };
  const concentrationKey = token?.concentration ? JSON.stringify([token.concentration.spellId, token.concentration.castingId]) : null;
  useEffect(() => { setHeaderCheckKey(null); }, [concentrationKey, unlocked]);
  const resetHp = (mode: 'roll' | 'average') => {
    if (!canResetHp || !token?.hp || !token.monsterId) return;
    const data = { tokenId: token.id, monsterId: token.monsterId, mode, expectedHp: {
      max: hpMax, damage: token.hp.damage ?? hpMax - hpCurrent, temp: hpTemp, ...(hpTempMax !== 0 ? { tempMax: hpTempMax } : {}),
    } };
    runResourceAction(async () => {
      const accepted = await confirmAction({ title: mode === 'roll' ? 'Rolar PV máximos?' : 'Aplicar PV médios?',
        detail: mode === 'roll' ? 'Usa a fórmula do bloco. Se estiver ferido, conserva os PV atuais até o novo máximo.' : 'Usa a média publicada do bloco e restaura os PV atuais ao máximo. PV temporários são preservados.',
        action: mode === 'roll' ? 'Rolar' : 'Aplicar média' });
      return accepted && canUseCurrentPlay() ? api.adapter.dispatch({ kind: 'monster.hp_reset', data }) : null;
    });
  };
  const castSpell = (spellId: string, actionId?: string, extraSpellIds?: readonly string[], effects?: NpcSpellEffects) =>
    tokenId ? runSpellResource(() => api.adapter.monsterCast(tokenId, spellId, actionId, extraSpellIds, effects)) : Promise.resolve('Conjuração indisponível.');
  const beginSpellEdit = (entry: MonsterSpellEntry, command: NpcSpellEditRequest['command']) => {
    if (!isGm || !definitionEdit?.available || unlocked || definitionPending.current || resourcePending.current || !latestDefinition.current.active || latestDefinition.current.sourceKey !== definitionEdit.sourceKey) return;
    const source = definitionEdit.definition.actions.find(action => entry.action ? action.id === entry.action.id
      : action.kind === 'spellcasting' && action.spells.some(spell => spell.spellId === entry.spellId));
    if (!source) return;
    const value = { ...structuredClone(definitionEdit.definition), name: token?.name ?? definitionEdit.definition.name };
    setSpellEditRequest({ sourceId: source.id, spellId: entry.spellId, command });
    setDefinitionDraft({ sourceKey: definitionEdit.sourceKey, original: value, value });
    setEditSidebarExpanded(true);
    tabSelection.selectTab('spellbook');
  };
  const beginFeatureEdit = (feature: NpcFeature) => {
    if (!isGm || !definitionEdit?.available || unlocked || definitionPending.current || resourcePending.current ||
      !latestDefinition.current.active || latestDefinition.current.sourceKey !== definitionEdit.sourceKey) return;
    const collection = 'kind' in feature ? 'actions' : 'traits';
    if (!definitionEdit.definition[collection].some(row => row.id === feature.id)) return;
    beginDefinitionEdit();
    setFeatureEditRequest({ collection, id: feature.id });
    tabSelection.selectTab('statblock');
  };
  const shareSpell = (entry: MonsterSpellEntry): Promise<string | null> =>
    canUseCurrentPlay() ? api.adapter.dispatch({ kind: 'chat.message', data: { text: npcSpellChatMessage(entry) } }) :
      Promise.resolve('Compartilhamento indisponível.');
  const spellActions = {
    theme,
    inspect: (entry: MonsterSpellEntry) => setSpellReference({ contextKey: spellContextKey, entry }),
    edit: isGm && definitionEdit?.available && !unlocked ? beginSpellEdit : undefined,
    createScroll: canEdit && createSpellScroll && !unlocked ? (entry: MonsterSpellEntry) => {
      confirmThen({ title: 'Criar pergaminho de ' + entry.name + '?', detail: 'Adiciona um pergaminho do círculo original ao inventário deste NPC, sem conjurar a magia. Não é uma atividade de fabricação.', action: 'Criar pergaminho' },
        () => { if (canUseCurrentPlay()) runResourceAction(() => createSpellScroll(entry)); });
    } : undefined,
    canEndConcentration: (entry: MonsterSpellEntry) => canEdit && !unlocked && !resourceBusy && token?.concentration?.spellId === entry.spellId,
    endConcentration: (entry: MonsterSpellEntry) => {
      const concentration = token?.concentration;
      if (!canEdit || unlocked || !canUseCurrentPlay() || !tokenId || concentration?.spellId !== entry.spellId) return;
      runResourceAction(() => api.adapter.dispatch({ kind: 'concentration.end', data: { tokenId, spellId: concentration.spellId,
        ...(concentration.castingId ? { castingId: concentration.castingId } : {}) } }));
    },
    share: canEdit && !unlocked ? (entry: MonsterSpellEntry) => {
      runAction(shareSpell(entry));
    } : undefined,
  };

  const concentrationDisplay = draft ? monsterSaveBonus(draft, 'con') : resources.concentrationModifier ?? (creature ? monsterSaveBonus(creature, 'con') : 0);
  // Tidy's Important NPC trait is a shortcut to the same authoritative rest dialog.
  // The header retains the compact reserve for all supported independent NPCs.
  const hitDiceTrait = npcDeath && hitDicePool ? <div className="list-entry trait-hit-dice">
    <div className="list-label flexrow">
      <h4 className="font-weight-label"><i className="fa-solid fa-dice" aria-hidden="true" /> Dados de Vida</h4>
      <button type="button" className="flexshrink hit-dice-container button-borderless"
        aria-label="Descanso curto pelos Dados de Vida" title="Descanso curto"
        disabled={!canRestNpc || resourceBusy || !sidebarExpanded}
        onClick={() => { if (canRestNpc && canUseCurrentPlay()) setShortRestOpen(true); }}>
        <span className="value font-default-medium color-text-default">{hitDicePool.available}</span>
        <span className="separator">/</span>
        <span className="max font-default-medium color-text-default">{hitDicePool.count}</span>
      </button>
    </div>
  </div> : null;
  const headerSpeed = draft?.speed ?? effectiveDefenses?.speed ?? creature?.speed;
  const speedParts = headerSpeed ? npcMovementPills(headerSpeed).filter(speed => speed.value !== undefined) : [];
  const headerSenses = draft ? npcDraftEffectPills(draft, 'senses') :
    (effectiveDefenses?.senseEntries ?? loadedBlock?.defenses?.senseEntries ?? []).map(sense => ({
      label: senseLabel(sense.sense), value: sense.feet, units: 'ft', sign: undefined, title: undefined,
    }));
  return (
    <>
    <SheetWindow
      extensionApi={api}
      sheetClass="actor npc"
      sheetId={sheetId}
      floating={floating}
      title={title}
      compactActorHeader
      theme={theme}
      editInTitle
      canEdit={isGm && (definitionEdit?.available === true || unlocked)}
      unlocked={unlocked}
      onToggleUnlocked={() => {
        if (unlocked) discardDefinition();
        else beginDefinitionEdit();
      }}
      onToggleTheme={() => {
        setTheme((t) => (t === 'theme-dark' ? 'theme-light' : 'theme-dark'));
      }}
      headerControls={headerControls}
      extraHeaderActions={<>
        {contextualRoll && <button type="button" className="header-control" title="Modificadores contextuais" aria-label="Modificadores contextuais" aria-haspopup="dialog" onClick={() => setDetailTarget({ kind: 'initiative' })}><i className="fas fa-calculator" aria-hidden="true" /><span>Modificadores</span></button>}
        {contextualRoll && detailTarget && <NpcRollDetails previews={previews} target={detailTarget} onSelect={setDetailTarget} onClose={() => setDetailTarget(null)} />}
        {contextualRoll && <button type="button" className="header-control" aria-pressed={secretRoll}
          aria-label={secretRoll ? 'Rolagens secretas — mudar para públicas' : 'Rolagens públicas — mudar para secretas'}
          title={secretRoll ? 'Rolagens secretas para o mestre' : 'Rolagens públicas'}
          disabled={resourceBusy} onClick={() => setSecretRoll(value => !value)}>
          <i className={secretRoll ? 'fas fa-eye-slash' : 'fas fa-eye'} aria-hidden="true" /><span>{secretRoll ? 'Secreta' : 'Pública'}</span>
        </button>}
        {canEdit && !unlocked && token?.characterId === null && formControls &&
          <NpcFormControl controls={formControls} pending={resourceBusy} execute={runResourceAction} error={errorBanner} />}
      </>}
      controlContext={sheetCtx}
      errorBanner={errorBanner}
      onDismissError={() => {
        setErrorBanner(null);
      }}
      onClose={closeSheet}
    >
      {loading && (
        <div style={{ padding: '1.5rem' }}>
          <p className="color-text-lighter">Carregando bloco de criatura…</p>
        </div>
      )}

      {!loading && !creature && (
        <div style={{ padding: '1.5rem' }}>
          <p className="color-text-lighter">{transformed ? "Bloco da forma atual indisponível. O bloco original não representa este token." : "Nenhum dado de criatura disponível."}</p>
        </div>
      )}

      {creature && (
        <>
          {draft && <div className="npc-edit-toolbar theme-dark flexrow">
            <span className="flex1 font-default-small">Edição do bloco • variante deste token</span>
            {draftStale && <span role="alert">O bloco mudou no Host. Descarte e reabra a edição.</span>}
            {!draftStale && !definitionEdit?.available && <span role="status">Edição indisponível neste momento.</span>}
            {validation && !validation.success && <span role="alert">Revise os campos: {validation.error.issues[0]?.path.join('.')} — {validation.error.issues[0]?.message}</span>}
            <button type="button" className="button button-primary" disabled={draftDisabled || !draftDirty || !validation?.success} onClick={() => { void saveDefinition(); }}>Salvar variante</button>
            <button type="button" className="button button-secondary" disabled={definitionBusy} onClick={discardDefinition}>Cancelar</button>
          </div>}
          <header ref={headerRef} className="sheet-header flexcol theme-dark">
            <div className="sheet-header-content flexrow">
              <div className="actor-details-container flexcol">
                <div className="actor-context-row flexrow">
                  <div className="flexcol flex1">
                    <div className="actor-details-name-row">
                      <h1 className="actor-name flex1" title={draft?.name ?? title}>
                        {draft ? <input className="npc-edit-name" aria-label="Nome da criatura" maxLength={100} disabled={draftDisabled} value={draft.name}
                          onChange={event => changeDefinition({ ...draft, name: event.target.value })} /> : <span>{title}</span>}
                      </h1>
                      {!unlocked && isGm && tokenId !== undefined && resourceUses && (
                        <div className="sheet-header-actions flexrow">
                          <button
                            type="button"
                            className={`button button-small ${uses.lair ? 'button-primary' : 'button-secondary'}`}
                            title="Alternar modo no covil (ajusta usos lendários)"
                            disabled={resourceBusy}
                            onClick={() => {
                              setLair(!uses.lair);
                            }}
                          >
                            <i className="fas fa-dungeon" /> Covil
                          </button>
                          <TooltipButton type="button" className="button button-icon-only button-gold"
                            title="Atualizar NPC (recuperação longa)" aria-label="Atualizar NPC" disabled={resourceBusy}
                            onClick={() => runResourceAction(async () => {
                              const accepted = await confirmAction({ title: 'Atualizar este NPC?', detail: 'Aplica a recuperação longa aos recursos e PV deste token.', action: 'Atualizar' });
                              return accepted && canUseCurrentPlay() ? api.adapter.monsterRest(tokenId, 'refresh') : null;
                            })}><i className="fas fa-arrows-rotate" aria-hidden="true" /></TooltipButton>
                          <button
                            type="button"
                            className="button button-icon-only button-gold"
                            title="Descanso curto do monstro"
                            aria-label="Descanso curto"
                            disabled={resourceBusy || !canRestNpc}
                            onClick={() => {
                              if (hitDicePool) setShortRestOpen(true);
                              else runResourceAction(() => api.adapter.monsterRest(tokenId, 'short'));
                            }}
                          >
                            <i className="fas fa-utensils" />
                          </button>
                          <button
                            type="button"
                            className="button button-icon-only button-gold"
                            title="Descanso longo do monstro"
                            aria-label="Descanso longo"
                            disabled={resourceBusy || !canRestNpc}
                            onClick={() => {
                              runResourceAction(() => api.adapter.monsterRest(tokenId, 'long'));
                            }}
                          >
                            <i className="fas fa-campground" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="actor-details-subtitle-row">
                      <div className="actor-subtitle flexrow">
                        {speedParts.map((speed, index) => <Fragment key={speed.key ?? speed.label}>
                          {index > 0 && <div className="divider-dot" />}
                          <span className="npc-header-speed" title={draft ? "Deslocamento declarado do rascunho" : effectiveDefenses?.speed ? "Deslocamento efetivo do token" : "Deslocamento do bloco"}>
                            <span className="color-text-gold font-label-medium">{speed.label}</span>{' '}<span className="font-data-medium color-text-default">{speed.value}</span>{' '}<span className="font-label-medium color-text-lighter">{speed.units}</span>
                          </span>
                        </Fragment>)}
                        {headerSenses.map((sense, index) => <Fragment key={sense.label + ':' + index}>
                          <div className="divider-dot" />
                          <span className="npc-header-sense" title={draft ? sense.title ?? "Sentido declarado do rascunho" : effectiveDefenses?.senseEntries ? "Sentido efetivo do token" : "Sentido do bloco"}>
                            <span className="color-text-gold font-label-medium">{sense.label} </span><span className="font-data-medium color-text-default">{sense.sign}{sense.value}</span> <span className="font-label-medium color-text-lighter">{sense.units}</span>
                          </span>
                        </Fragment>)}
                        <div className="divider-dot" />
                        <span className="font-label-medium color-text-gold">
                          {(draft ?? creature).size.map(sizeLabel).join(' / ')} · {npcCreatureTypeLabel(draft ?? creature)}
                        </span>
                        {formLabel && <><div className="divider-dot" /><span className="font-label-medium color-text-lighter">Forma: {formLabel}</span></>}
                        {(draft ?? creature).alignment && (
                          <>
                            <div className="divider-dot" />
                            <span className="font-label-medium color-text-lighter">{(draft ?? creature).alignment}</span>
                          </>
                        )}
                        <div className="divider-dot" />
                        <span className="font-label-medium color-text-lighter">Perc. Passiva {(draft ?? creature).passivePerception}</span>
                        <div className="divider-dot" />
                        <span className="npc-header-xp font-label-medium" title={uses.lair && creature.lairXp ? 'XP no covil' : 'XP do bloco'}><span className="color-text-gold">XP </span>
                          {draft ? <NpcNumber label="XP do bloco" disabled={draftDisabled} value={draft.xp} min={0} onChange={value => changeDefinition({ ...draft, xp: value ?? -1 })} /> : <span className="color-text-default">{(uses.lair ? creature.lairXp ?? creature.xp : creature.xp).toLocaleString('pt-BR')}</span>}
                        </span>
                        {hitDicePool && <><div className="divider-dot" />
                          <span className="font-label-medium color-text-gold" aria-label={'Dados de Vida: ' + hitDicePool.available + ' de ' + hitDicePool.count + ' d' + hitDicePool.die}
                            title={'Dados de Vida disponíveis (' + creature.hp.formula + ')'}>DV <span className="color-text-default">{hitDicePool.available}/{hitDicePool.count} d{hitDicePool.die}</span></span>
                        </>}
                        <div className="divider-dot" />
                        <button type="button" className="unbutton concentration-roll-button header-control npc-header-concentration"
                          aria-label={token?.concentration ? 'Teste de concentração no cabeçalho' : 'Rolar salvaguarda de concentração'}
                          title={token?.concentration ? 'Concentrando em ' + token.concentration.name : 'Salvaguarda de Constituição para concentração'}
                          disabled={!canRoll || (!!token?.concentration && !resources.checkConcentration)}
                          onClick={() => {
                            if (token?.concentration) { if (resources.checkConcentration) setHeaderCheckKey(concentrationKey); }
                            else requestRoll({ kind: 'save', ability: 'con' }, 'Concentração', monsterSaveBonus(creature, 'con'));
                          }}
                          onContextMenu={token?.concentration && resources.inspectConcentration ? event => { event.preventDefault(); resources.inspectConcentration?.(); }
                            : rollMenu({ kind: 'save', ability: 'con' }, 'Concentração', monsterSaveBonus(creature, 'con'))}>
                          {token?.concentration && <i className="active-concentration-icon fas fa-arrow-rotate-left fa-spin fa-spin-reverse color-text-gold-emphasis" aria-hidden="true" />}
                          <span className="font-label-medium color-text-gold">{token?.concentration ? 'Concentrando' : 'Concentração'}</span>{' '}
                          <span className="font-data-medium">{concentrationDisplay >= 0 ? '+' : ''}{concentrationDisplay}</span>
                        </button>
                      </div>
                      {(draft || loadedBlock?.proficiencyBonus !== undefined) && <div className="proficiency-bonus flexrow" title={draft ? 'Bônus de proficiência do rascunho' : 'Bônus de proficiência do bloco publicado'}>
                        <span className="label font-label-medium color-text-gold">Proficiência</span>
                        <span className="modifier font-label-medium color-text-lightest">+</span>
                        <span className="value font-data-medium color-text-default">{draft ? monsterProficiencyBonus(draft.cr) : loadedBlock?.proficiencyBonus}</span>
                      </div>}
                    </div>
                  </div>

                  <div className="level-container challenge-rating flex0 flexrow" title={`Nível de Desafio — ${creature.xp} XP`}>
                    <span className="label font-label-medium color-text-gold-emphasis">ND</span>
                    {draft ? <select className="challenge-rating-input" aria-label="Nível de desafio" disabled={draftDisabled} value={draft.cr}
                      onChange={event => changeDefinition({ ...draft, cr: Number(event.target.value) as Creature['cr'] })}>
                      {[0, 0.125, 0.25, 0.5, ...Array.from({ length: 30 }, (_, i) => i + 1)].map(cr => <option key={cr} value={cr}>{formatCr(cr)}</option>)}
                    </select> : <span className="value font-data-xlarge color-text-default">{formatCr(creature.cr)}</span>}
                  </div>
                </div>

                {/* Initiative first, followed by six abilities. */}
                <div className={`abilities-container${abilityLayout ? ` ${abilityLayout}` : ''}${loyalty !== undefined ? ' with-loyalty' : ''}`}>
                  <div className="abilities-container-inner">
                    <div className="ability initiative flexcol">
                      {draft ? <div className="initiative-score-container npc-edit-initiative"><div className="ability-roll-button"><span className="ability-abbr color-text-gold">INI</span>
                        <span className="ability-label-container"><span className="modifier color-text-lightest">{draft.initiative >= 0 ? '+' : ''}</span><NpcNumber label="Iniciativa do bloco" disabled={draftDisabled} className="npc-hex-input" value={draft.initiative} onChange={value => changeDefinition({ ...draft, initiative: value ?? 0 })} /></span>
                      </div></div> :
                      <div className={`initiative-score-container${Math.abs(initiativeDisplay ?? creature.initiative) >= 10 ? ' double-digit' : ''}`}>
                        <button
                          type="button"
                          className="ability-roll-button button-borderless"
                          title={npcRollTooltip(previewFor({ kind: 'initiative' }), contextualRoll ? 'Rolar iniciativa contextual (não altera a ordem de combate) · bloco: ' + creature.initiative : 'Rolar iniciativa do bloco')}
                          disabled={!canRoll}
                          onClick={() => requestRoll({ kind: 'initiative' }, 'Iniciativa', creature.initiative)}
                          onContextMenu={rollMenu({ kind: 'initiative' }, 'Iniciativa', creature.initiative)}
                        >
                          <span className="ability-abbr color-text-gold">INI</span>
                          <span className="ability-label-container initiative-bonus">
                            <NpcRollIndicator preview={previewFor({ kind: 'initiative' })} base={creature.initiative} />
                            <span className="modifier color-text-lightest">
                              {(initiativeDisplay ?? creature.initiative) < 0 ? '-' : '+'}
                            </span>
                            <span className="bonus color-text-default">
                              {Math.abs(initiativeDisplay ?? creature.initiative)}
                            </span>
                          </span>
                        </button>
                      </div>}
                      <div className="ability-labels flexcol"><span className="label font-label-medium color-text-gold">{swapAbilityScoreAndBonus ? "Mod." : "Valor"}</span><span className="divider" /><span className="label font-label-medium color-text-gold">Salv.</span></div>
                    </div>

                    {ABILITIES.map(ab => {
                      if (draft) return <NpcAbilityEdit key={ab} draft={draft} ability={ab} change={changeDefinition} disabled={draftDisabled} swap={swapAbilityScoreAndBonus} />;
                      const score = creature.abilities[ab];
                      const mod = abilityMod(score);
                      const saveBonus = monsterSaveBonus(creature, ab);
                      return <SecondaryAbilityScore key={ab} ability={ab} score={score} save={saveBonus}
                        proficient={creature.saveProficiencies?.[ab] === true} saveMetadata={{ declared: creature.saveProficiencies?.[ab], published: creature.saves?.[ab] !== undefined }}
                        contextual={contextualRoll}
                        checkPreview={previewFor({ kind: 'ability', ability: ab })} savePreview={previewFor({ kind: 'save', ability: ab })}
                        onCheck={canRoll ? () => requestRoll({ kind: 'ability', ability: ab }, ABILITY_LABEL[ab].long, mod) : undefined}
                        onSave={canRoll ? () => requestRoll({ kind: 'save', ability: ab }, `Salvaguarda de ${ABILITY_LABEL[ab].long}`, saveBonus) : undefined}
                        onCheckMenu={rollMenu({ kind: 'ability', ability: ab }, ABILITY_LABEL[ab].long, mod)}
                        onSaveMenu={rollMenu({ kind: 'save', ability: ab }, `Salvaguarda de ${ABILITY_LABEL[ab].long}`, saveBonus)} />;
                    })}
                    {loyalty !== undefined && <NpcLoyaltyBadge value={loyalty} pending={resourceBusy} onChange={changeLoyalty} />}

                  </div>
                </div>
              </div>

              {/* Portrait + HP Bar */}
              <div className="actor-vitals-container">
                <TidyActorPortrait src={portraitSrc} name={title}
                  shape={portraitShape}
                  placeholderIcon="fas fa-dragon" dead={token?.dead ?? false}
                  editLabel={tokenPortrait ? 'Escolher imagem do token' : undefined}
                  removeLabel={tokenPortrait ? 'Remover imagem do token' : undefined}
                  onEdit={unlocked && !draftDisabled && portraitEdit ? () => runResourceAction(() => portraitEdit.choose(tokenPortrait)) : undefined}
                  onRemove={unlocked && !draftDisabled && portraitEdit && (tokenPortrait ? token?.image : actorPortrait) ? () => runResourceAction(() => portraitEdit.remove(tokenPortrait)) : undefined}
                  showDeathSaves={showDeath}
                  onShapeChange={unlocked && !draftDisabled ? setPortraitShape : undefined}>
                  {showDeath && npcDeath && tokenId && <div className="death-saves-overlay" role="group" aria-label="Salvaguardas contra a morte">
                    <div className="failures flexcol">
                      {[0, 1, 2].map(i => <TooltipButton key={i} type="button" aria-label="Falha na salvaguarda contra a morte" aria-pressed={npcDeath.failures > i}
                        className={'button button-borderless button-icon-only' + (npcDeath.failures > i ? ' checked' : '')} disabled={!canAdjustDeath || resourceBusy}
                        onClick={() => runResourceAction(() => api.adapter.dispatch({ kind: 'monster.death_set', data: { tokenId, successes: npcDeath.successes, failures: npcDeath.failures > i ? Math.max(0, npcDeath.failures - 1) : Math.min(3, npcDeath.failures + 1) } }))}><i className="fas fa-skull" /></TooltipButton>)}
                    </div>
                    {deathStatus?.canRoll ? <TooltipButton type="button" className="death-save-roll-button button button-borderless button-icon-only" aria-label="Rolar salvaguarda contra a morte" disabled={resourceBusy}
                      onClick={() => runResourceAction(() => api.adapter.dispatch({ kind: 'monster.death_roll', data: { tokenId } }))}><i className="fas fa-dice-d20" /></TooltipButton> :
                      <span className="death-tray-status font-label-medium">{deathStatus?.label}</span>}
                    <div className="successes flexcol">
                      {[0, 1, 2].map(i => <TooltipButton key={i} type="button" aria-label="Sucesso na salvaguarda contra a morte" aria-pressed={npcDeath.successes > i}
                        className={'button button-borderless button-icon-only' + (npcDeath.successes > i ? ' checked' : '')} disabled={!canAdjustDeath || resourceBusy}
                        onClick={() => runResourceAction(() => api.adapter.dispatch({ kind: 'monster.death_set', data: { tokenId, failures: npcDeath.failures, successes: npcDeath.successes > i ? Math.max(0, npcDeath.successes - 1) : Math.min(3, npcDeath.successes + 1) } }))}><i className="fas fa-heart" /></TooltipButton>)}
                    </div>
                    {canAdjustDeath && (npcDeath.stable || npcDeath.successes > 0 || npcDeath.failures > 0) && <TooltipButton type="button" className="button button-borderless button-icon-only death-tray-reset" disabled={resourceBusy}
                      aria-label="Zerar contagem de salvaguardas contra a morte" onClick={resetDeath}><i className="fas fa-rotate-left" /></TooltipButton>}
                  </div>}
                </TidyActorPortrait>

                <div className="actor-vitals npc-vitals theme-dark">
                  <CharacterHitPoints ctx={{ hp: { value: hpCurrent, max: hpMax, temp: hpTemp, pct: hpPct }, canEdit: canEditHp, isGm, unlocked, setErrorBanner,
                    actions: {
                      applyHpValue: raw => applyNpcHp('value', raw), applyTempHp: raw => applyNpcHp('temp', raw), applyMaxHp: raw => applyNpcHp('max', raw),
                    } }} maximumControl={{ hint: 'Alterar PV máximos base deste token (valor absoluto); clique direito: ajuste temporário',
                      ...(resetHpAvailable ? { temporaryMaximum: { base: hpBaseMax, value: hpTempMax, enabled: canResetHp, apply: async (raw: string) => {
                        if (!canResetHp || !canUseCurrentPlay() || resourcePending.current) return 'Ação indisponível.';
                        const value = parseNpcHpAmount(raw, 'tempMax');
                        if (value === null || !tokenId) { const error = 'Informe um ajuste inteiro válido.'; setErrorBanner(error); return error; }
                        resourcePending.current = true; setResourceBusy(true);
                        try {
                          const error = await api.adapter.dispatch({ kind: 'monster.hp_temp_max', data: { tokenId, value, expected: hpTempMax, expectedBase: hpBaseMax } });
                          setErrorBanner(error); return error;
                        } finally { resourcePending.current = false; setResourceBusy(false); }
                      } } } : {}), renderAfterRow: maxControl =>
                  (canEdit || conditions.exhaustion > 0) && <div className="actor-vitals-row npc-header-vitals-row">
                    {exhaustionOpen && canEdit && !unlocked && api.config.showExhaustionBar ? <div className="exhaustion-bar npc-header-exhaustion-select flexrow" role="group" aria-label="Definir nível de exaustão"
                      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeExhaustion(); } }}>
                      {Array.from({ length: MAX_EXHAUSTION_LEVEL + 1 }, (_, level) => <TooltipButton
                        key={level} type="button" aria-label={'Exaustão nível ' + level} aria-pressed={level === conditions.exhaustion}
                        title={'Exaustão nível ' + level} className={'button button-borderless button-icon-only button-config' + (level === conditions.exhaustion ? ' active' : '')}
                        ref={level === conditions.exhaustion ? exhaustionSelected : undefined}
                        disabled={resourceBusy || (level > conditions.exhaustion && !canChangeCondition(exhaustionState, { canEdit, isGm }, 'add'))}
                        onClick={() => {
                          if (!tokenId || !canChangeCondition(exhaustionState, { canEdit, isGm }, level > conditions.exhaustion ? 'add' : 'remove')) return;
                          closeExhaustion(); if (level !== conditions.exhaustion) runResourceAction(() => api.adapter.setTokenExhaustion(tokenId, level));
                        }}>{level}</TooltipButton>)}
                      <TooltipButton type="button" className="button button-borderless button-icon-only button-config" aria-label="Fechar exaustão" onClick={closeExhaustion}><i className="fas fa-times" aria-hidden="true" /></TooltipButton>
                    </div> : <>
                      {api.config.showExhaustionBar && <div className={'exhaustion' + (conditions.exhaustion > 0 ? ' exhausted' : '')}>
                        <button ref={exhaustionTrigger} type="button" className="button button-borderless button-icon-only" aria-expanded={exhaustionOpen} title={'Exaustão: nível ' + conditions.exhaustion} aria-label={'Exaustão: nível ' + conditions.exhaustion}
                          disabled={!canEdit || unlocked || resourceBusy} onClick={() => setExhaustionOpen(true)}><i className="fas fa-heart-pulse" aria-hidden="true" /><span className="value">{conditions.exhaustion}</span></button>
                      </div>}
                      {maxControl}
                      {resetHpAvailable && <TooltipButton type="button" className="roll-hp button button-borderless button-icon-only"
                        title={'Rolar PV (' + creature.hp.formula + ') / clique direito: média'} aria-label="Rolar PV máximos" disabled={!canResetHp || resourceBusy}
                        onClick={() => resetHp('roll')} onContextMenu={event => { event.preventDefault(); resetHp('average'); }}
                        onKeyDown={event => { if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) { event.preventDefault(); resetHp('average'); } }}><i className="fas fa-dice" aria-hidden="true" /></TooltipButton>}
                      {canEdit && api.config.showDeathSavesToggle && <div className={'death-saves aux-config' + (deathStatus?.dying ? ' dying' : '')}>
                        {unlocked ? <TooltipButton type="button" className="button button-borderless button-icon-only button-config"
                          title="Configurar salvaguardas contra a morte" aria-label="Configurar salvaguardas contra a morte"
                          disabled={!canConfigureDeath || resourceBusy} aria-expanded={deathConfigOpen} onClick={() => setDeathConfigOpen(value => !value)}>
                          <i className="fas fa-cog" aria-hidden="true" />
                        </TooltipButton> : <TooltipButton type="button" className={'button button-borderless button-icon-only button-death-saves' + (npcDeath?.dead ? ' dead' : '')}
                          title={npcDeath ? showDeath ? 'Ocultar salvaguardas contra a morte' : 'Mostrar salvaguardas contra a morte' : 'Ative PdM importante no modo edição'}
                          aria-label={showDeath ? 'Ocultar salvaguardas contra a morte' : 'Mostrar salvaguardas contra a morte'}
                          disabled={!npcDeath} aria-expanded={showDeath} onClick={() => setDeathTray({ actorId: sheetId, automatic: automaticDeath, visible: !showDeath })}
                          onContextMenu={event => { event.preventDefault(); resetDeath(); }}><i className="fas fa-skull" aria-hidden="true" /></TooltipButton>}
                        {unlocked && deathConfigOpen && canConfigureDeath && tokenId && <div className="npc-death-config" role="group" aria-label="Configuração de salvaguardas contra a morte">
                          <label><input type="checkbox" checked={!!npcDeath} disabled={resourceBusy} onChange={event => { const enabled = event.target.checked; runResourceAction(() => api.adapter.dispatch({ kind: 'monster.death_saves', data: { tokenId, enabled } })); }} /> PdM importante</label>
                          <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label="Fechar configuração de salvaguardas" onClick={() => setDeathConfigOpen(false)}><i className="fas fa-times" aria-hidden="true" /></TooltipButton>
                        </div>}
                      </div>}
                    </>}
                  </div>
                  }} />
                </div>
                {draft ? <div className="shield aux-config npc-header-ac">
                  <span className="ac-label font-label-medium color-text-gold">CA</span>
                  <NpcNumber label="Classe de Armadura do bloco" disabled={draftDisabled} className="npc-hex-input" value={draft.ac} min={0} onChange={value => changeDefinition({ ...draft, ac: value ?? -1 })} />
                </div> : <TooltipButton type="button" className="unbutton shield aux-config npc-header-ac" aria-haspopup="dialog"
                  aria-label={'Classe de Armadura: ' + String(armorClass)} title="Classe de Armadura - clique para ver a conta" onClick={() => setShowArmorDetails(true)}>
                  <span className="ac-label font-label-medium color-text-gold">CA</span>
                  <span className="ac-value color-text-default">{armorClass}</span>
                </TooltipButton>}
              </div>
            </div>
            {showArmorDetails && !unlocked && <NpcArmorClassDetails base={creature.ac} effective={effectiveDefenses} onClose={() => setShowArmorDetails(false)} />}
            {headerCheckKey !== null && headerCheckKey === concentrationKey && token?.concentration && resources.checkConcentration && <NpcConcentrationCheckDialog
              name={token.concentration.name} modifier={resources.concentrationModifier} theme={theme}
              onCheck={resources.checkConcentration} onClose={() => setHeaderCheckKey(null)} />}

            {/* Tabs Row */}
            <div className="tabs-row">
              <ActorSidebarToggle expanded={sidebarExpanded} onToggle={unlocked ? () => setEditSidebarExpanded(value => !value) : sidebar.toggle} />
              <TidyTabs tabs={tabSelection.tabs} selectedTabId={tabSelection.selectedTabId}
              extraTabs={tabSelection.extraTabs} onTabSelected={tabSelection.selectTab}
              onExtraTab={tabSelection.onExtraTab} cssClass="actor-tabs"
              label="Seções do monstro" tabContext={sheetCtx} />
            </div>
          </header>
          {catalogDefinitionAction}

          <div className="sheet-body">
            <div className="main-content">
              {/* NPC Sidebar: Skills, Defenses, Languages */}
              <div className={`sidebar flexcol${sidebarExpanded ? ' expanded' : ''}`} inert={!sidebarExpanded} data-tidy-sheet-part="sidebar-container">
                <div className="sidebar-tab-contents flexcol">
                  {draft ? <NpcDefinitionSidebar draft={draft} change={changeDefinition} visible={sidebarExpanded} disabled={draftDisabled} hitDice={hitDiceTrait} /> : <NpcTraits creature={creature} base={loadedBlock?.defenses} effective={effectiveDefenses} status={effectiveDefensesStatus} hitDice={hitDiceTrait} />}
                  {loadedBlock && <NpcSkillsCard block={loadedBlock} sheetId={sheetId} theme={theme}
                    draft={draft ? { value: draft, change: changeDefinition, visible: sidebarExpanded, disabled: draftDisabled } : undefined}
                    canRoll={canRoll} onRoll={(key, bonus) => requestRoll({ kind: 'skill', skill: key }, SKILL_LABEL[key], bonus)}
                    previews={previews} onInspect={key => setDetailTarget({ kind: 'skill', skill: key })}
                    onRollWithMode={contextualRoll ? (key, mode) => requestRoll({ kind: 'skill', skill: key }, SKILL_LABEL[key], 0, mode) : undefined} />}
                  <NpcLegendaries creature={creature} uses={resourceUses}
                    canEdit={canEdit && !!resourceUses} canSetLair={!stored && isGm && !!resourceUses}
                    pending={resourceBusy} onChange={changeResource} onLair={setLair}
                    draft={draft ? { value: draft, change: changeDefinition, visible: sidebarExpanded, disabled: draftDisabled } : undefined} />
                  {loyaltyEligible && (unlocked || loyalty !== undefined) && <NpcLoyaltyTracker value={loyalty} pending={resourceBusy} onChange={changeLoyalty} />}
                  {loadedBlock && <NpcToolsCard entries={loadedBlock.toolEntries ?? []} visible={sidebarExpanded} theme={theme}
                    draft={draft ? { value: draft, change: changeDefinition, disabled: draftDisabled } : undefined}
                    canRoll={canRoll && contextualRoll} previews={previews} loadCatalog={loadToolCatalog}
                    onRoll={(target, name, mode) => requestRoll(target, name, 0, mode)}
                    onInspect={setDetailTarget} />}

                </div>
              </div>

              {/* Main Tab Contents */}
              <div className={tabSelection.contentsClass} style={tabSelection.contentsStyle}>
                <TidyPersistentTab active={tabSelection.isTabActive('statblock')} available={tabSelection.isTabAvailable('statblock')}>
                  <div {...tabPanelAttributes('statblock', tabSelection.isTabActive('statblock'), 'tidy-tab statblock')}>
                    {draft && definitionEdit ? definitionEdit.renderAdvanced(draft, changeDefinition, draftDisabled, theme, statblockControls, featureEditRequest) : <NpcStatblockContents key={resolvedBlockKey ?? creature.id} creature={creature} spells={spells} sheetId={sheetId} controls={statblockControls} canOrganizeReference={canEdit} api={api}
                      onEditFeature={isGm && definitionEdit?.available && !unlocked ? beginFeatureEdit : undefined}
                      onShareFeature={canEdit && !unlocked ? feature => { if (canUseCurrentPlay()) runAction(api.adapter.dispatch({ kind: 'chat.message', data: { text: itemDescriptionChatMessage('Característica: ' + feature.name, creature.name, feature.description) } })); } : undefined} resources={resources} onCast={castSpell} spellActions={spellActions} canSetLair={!stored && isGm && !!resourceUses} onLair={setLair}
                      combatActions={canEdit && resourceUses ? combatActions : undefined} execute={runResourceAction} /> }
                  </div>
                </TidyPersistentTab>

                <TidyPersistentTab active={tabSelection.isTabActive('inventory')} available={tabSelection.isTabAvailable('inventory')}>
                  <div {...tabPanelAttributes('inventory', tabSelection.isTabActive('inventory'), 'tidy-tab inventory')}>
                    {(() => {
                      const reference = <NpcGearTable gear={draft?.gear ?? creature.gear ?? []} controls={inventoryControls} theme={theme} instanceInventory={!!inventoryPanel}
                        draft={draft && definitionEdit ? { value: draft, change: changeDefinition, disabled: draftDisabled,
                          renderEditor: index => definitionEdit.renderGear(draft, index, changeDefinition, draftDisabled) } : undefined} />;
                      return inventoryPanel ? inventoryPanel({ controls: inventoryControls, unlocked, draftDisabled, theme, reference }) : <>
                        <ItemsActionBar controls={inventoryControls} placeholder="Buscar equipamento." sectionKeys={[NPC_GEAR_SECTION]} />
                        <div className="tab-content">{reference}</div>
                      </>;
                    })()}
                  </div>
                </TidyPersistentTab>

                <TidyPersistentTab active={tabSelection.isTabActive('spellbook')} available={tabSelection.isTabAvailable('spellbook')}>
                  <div {...tabPanelAttributes('spellbook', tabSelection.isTabActive('spellbook'), 'tidy-tab spellbook')}>
                    {draft && loadSpellCatalog && validation?.success
                      ? <NpcSpellbookEditor draft={validation.data} change={changeDefinition} sheetId={sheetId} entries={spells} load={loadSpellCatalog} theme={theme} disabled={draftDisabled} initialRequest={spellEditRequest} playControls={spellbookControls} api={api} onShare={spellActions.share} />
                      : draft && !validation?.success ? <p role="alert">Corrija os dados inválidos do rascunho antes de editar as magias.</p> :
                        <NpcSpellbookContents key={resolvedBlockKey ?? creature.id} creature={creature} spells={spells} sheetId={sheetId} resources={resources} onCast={castSpell} spellActions={spellActions} loadCatalog={loadSpellCatalog} controls={spellbookControls} />}
                  </div>
                </TidyPersistentTab>

                <TidyPersistentTab active={tabSelection.isTabActive('effects')} available={tabSelection.isTabAvailable('effects')}>
                  <div {...tabPanelAttributes('effects', tabSelection.isTabActive('effects'), 'tidy-tab effects')}>
                    <div className="tab-content">
                      {actorEffectsPanel?.({ draft, change: changeDefinition, disabled: draftDisabled,
                        unlocked, active: tabSelection.isTabActive('effects'), theme })}
                      <section className="tidy-table" data-tidy-section-key="conditions">
                        {unlocked && <p className="hint">Condições atuais da instância; alterações são salvas imediatamente.</p>}
                        <header className="tidy-table-header-row theme-dark">
                          <div className="tidy-table-header-cell header-label-cell primary">
                            <TooltipButton type="button" className={'button button-borderless expand-button ' + (conditionsOpen ? 'expanded' : 'collapsed')}
                              aria-label={conditionsOpen ? 'Recolher condições' : 'Expandir condições'} aria-expanded={conditionsOpen}
                              onClick={() => setConditionsOpen(value => !value)}><i className="fas fa-angle-right" aria-hidden="true" /></TooltipButton>
                            <h3>Condições</h3>
                          </div>
                        </header>
                        {conditionsOpen && <ul className="conditions-list tidy-effects-conditions">
                          {(['blinded', 'charmed', 'deafened', 'exhaustion', ...TABLE_CONDITIONS.slice(3)] as const).map((cond) => {
                            const conditionTooltip = conditionReferences ? (
                              <div className="tidy-reference-tooltip">
                                <strong>{CONDITION_LABEL[cond]}</strong>
                                <p>{CONDITION_SUMMARIES[cond]}</p>
                              </div>
                            ) : null;
                            if (cond === 'exhaustion') return (
                                <li key="exhaustion" className={`condition exhaustion${conditions.exhaustion > 0 ? ' active' : ''}`} data-condition-id="exhaustion">
                                  <div className="condition-toggle-label effect-toggle" data-tidy-sheet-part="condition-toggle">
                                    <GameIcon name="exhaustion" />
                                    <TidyTooltip content={conditionTooltip} disabled={!conditionReferences} theme={theme}>
                                      <span className="flex1 truncate">{CONDITION_LABEL.exhaustion}</span>
                                    </TidyTooltip>
                                    {exhaustionState.immune && <i className="fas fa-shield-virus color-text-lighter" role="img" aria-label="Imunidade a exaustão" title={exhaustionState.immunityLabel} />}
                                    <article className={`tidy-inline-quantity-tracker${!canEdit ? ' disabled' : ''}`}>
                                      <button type="button" className="unbutton command decrementer" disabled={!conditionPermissions.canEdit || conditions.exhaustion <= 0} aria-label="Diminuir exaustão"
                                        onClick={() => { if (tokenId && conditionPermissions.canEdit && conditions.exhaustion > 0) runAction(api.adapter.setTokenExhaustion(tokenId, conditions.exhaustion - 1)); }}><i className="fa-solid fa-minus" /></button>
                                      <span className="quantity-tracker-input-wrapper"><input type="text" className="uninput quantity-tracker-input" aria-label="Exaustão" value={conditions.exhaustion} readOnly disabled={!canEdit} /></span>
                                      <button type="button" className="unbutton command incrementer" disabled={!canIncreaseExhaustion || conditions.exhaustion >= MAX_EXHAUSTION_LEVEL} aria-label="Aumentar exaustão"
                                        onClick={() => { if (tokenId && canIncreaseExhaustion && conditions.exhaustion < MAX_EXHAUSTION_LEVEL) runAction(api.adapter.setTokenExhaustion(tokenId, conditions.exhaustion + 1)); }}><i className="fa-solid fa-plus" /></button>
                                    </article>
                                  </div>
                                </li>
                            );
                            const state = stateFor(cond);
                            const isActive = state.active;
                            const canToggle = canChangeCondition(state, conditionPermissions, isActive ? 'remove' : 'add');
                            return (
                              <li key={cond} className={`condition${isActive ? ' active' : ''}`} data-condition-id={cond} title={[CONDITION_LABEL[cond], state.subtitle].filter(Boolean).join(" · ")}>
                                <div className="condition-toggle-label effect-toggle" data-tidy-sheet-part="condition-toggle">
                                  <GameIcon name={cond} />
                                  <TidyTooltip content={conditionTooltip} disabled={!conditionReferences} theme={theme}>
                                    <span className="flex1 truncate">{CONDITION_LABEL[cond]}</span>
                                  </TidyTooltip>
                                  {state.immune && <i className="fas fa-shield-virus color-text-lighter" role="img" aria-label={isGm ? 'Imunidade (mestre pode aplicar)' : 'Imunidade'} title={state.immunityLabel} />}
                                  {state.duration && <i className="fas fa-clock color-text-lighter" role="img" aria-label={state.duration} title={state.duration} />}
                                  <FieldToggle checked={isActive} disabled={!canToggle} label={CONDITION_LABEL[cond]} onChange={() => {
                                    if (tokenId && canToggle) runAction(api.adapter.toggleTokenCondition(tokenId, cond, isActive));
                                  }} />
                                </div>
                              </li>
                            );
                          })}
                        </ul>}
                      </section>
                    </div>
                  </div>
                </TidyPersistentTab>

                <TidyPersistentTab active={tabSelection.isTabActive('biography')} available={tabSelection.isTabAvailable('biography')}>
                  <div {...tabPanelAttributes('biography', tabSelection.isTabActive('biography'), 'tidy-tab biography')}>
                    <NpcBiography creature={creature} editor={biographyEditor} committed={committedBiography} publicEditor={publicBiographyEditor} publicBiography={publicBiography} canEdit={privateAccess} theme={theme}
                      unlocked={privateMode('biography')} onUnlock={() => beginPrivateEdit('biography')}
                      onFinish={privateEditingTab === 'biography' ? finishPrivateEdit : undefined}
                      definition={draft ? { value: draft, change: changeDefinition, disabled: draftDisabled } : undefined} />
                  </div>
                </TidyPersistentTab>

                <TidyPersistentTab active={tabSelection.isTabActive('journal')} available={tabSelection.isTabAvailable('journal')}>
                  <div {...tabPanelAttributes('journal', tabSelection.isTabActive('journal'), 'tidy-tab journal')}>
                    <div className="tab-content">
                      {tokenId && committedJournal !== undefined ? <JournalPages entries={committedJournal} canEdit={privateAccess}
                        theme={theme} storageKey={journalKey + ':pages-draft'}
                        createEntry={entry => api.adapter.createNpcJournalEntry(tokenId, entry)}
                        updateEntry={(id, revision, entry) => api.adapter.updateNpcJournalEntry(tokenId, id, revision, entry)}
                        removeEntry={(id, revision) => api.adapter.removeNpcJournalEntry(tokenId, id, revision)}
                        reorder={(expected, order) => api.adapter.reorderNpcJournal(tokenId, expected, order)} npc /> : <p className="color-text-lighter">Diário indisponível.</p>}
                    </div>
                  </div>
                </TidyPersistentTab>

                {editorPanel != null && <TidyPersistentTab active={tabSelection.isTabActive('editor')} available={tabSelection.isTabAvailable('editor')}>
                  <div {...tabPanelAttributes('editor', tabSelection.isTabActive('editor'), 'tidy-tab')}>
                    <div className="tidy5e-embedded-panel">{editorPanel}</div>
                  </div>
                </TidyPersistentTab>}

                {tabSelection.customTabs.map(tab => (


                  <TidyPersistentTab key={tab.id} active={tabSelection.isTabActive(tab.id)}>


                    <div {...tabPanelAttributes(tab.id, tabSelection.isTabActive(tab.id))} aria-label={tab.title}>


                      <div className="tab-content">


                        <SafeExtension id={tab.id} lifetimeKey={tab.lifetimeKey} onVisible={tab.onVisible} render={tab.render} context={sheetCtx} />


                      </div>


                    </div>


                  </TidyPersistentTab>


                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </SheetWindow>
    {shortRestOpen && canRestNpc && hitDicePool && tokenId && creature && <NpcShortRestDialog name={title}
      pool={{ ...hitDicePool, spent: hitDiceSpent }} constitutionModifier={abilityModifier(creature.abilities.con)}
      current={hpCurrent} maximum={hpMax} theme={theme} onClose={() => setShortRestOpen(false)}
      onRest={async (pool, count) => {
        if (!canRestNpc || !canUseCurrentPlay() || resourcePending.current) return 'Descanso indisponível.';
        resourcePending.current = true; setResourceBusy(true);
        try { return await api.adapter.monsterRest(tokenId, 'short', count > 0 ? { count, die: pool.die, expectedCount: pool.count, expectedSpent: pool.spent } : undefined); }
        finally { resourcePending.current = false; setResourceBusy(false); }
      }} />}
    {viewedSpell && typeof document !== 'undefined' && createPortal(
      <NpcSpellReferenceWindow castRow={npcSpellRows(spells).find(row=>row.entries.includes(viewedSpell))} resources={resources} onCast={castSpell} key={npcSpellReference(viewedSpell, sheetId).id} entry={viewedSpell} sheetId={sheetId} theme={theme} controls={spellbookControls} statblockControls={statblockControls} canOrganize={canEdit} uses={resourceUses} creature={creature??undefined}
        api={api} shareDescription={canEdit && !unlocked ? () => shareSpell(viewedSpell) : undefined} rollDescription={canEdit && tokenId && !unlocked ? marker => api.adapter.dispatch({ kind: 'dice.npc_spell_inline_roll',
          data: { tokenId, spellId: viewedSpell.spellId, ...(viewedSpell.action?.id ? { actionId: viewedSpell.action.id } : {}), marker } }) : undefined}
        onClose={() => setSpellReference(null)} />, document.body)}
    </>
  );
}
