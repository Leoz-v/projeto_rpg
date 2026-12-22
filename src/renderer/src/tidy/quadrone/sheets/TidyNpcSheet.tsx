import { ConditionSchema, CreatureSchema, type Creature } from 'rules-engine/schemas';
import { effectiveConditions } from 'rules-engine/conditions';
import { confirmAction, confirmThen } from '../../../store/confirm';
import { NpcAbilityEdit, NpcDefinitionSidebar, NpcNumber, type NpcDefinitionEdit } from '../components/NpcDefinitionFields';
import { createPortal } from 'react-dom';
import { useItemTableControls } from '../components/TidyItemTable';
import { NpcSpellReferenceWindow } from '../components/NpcSpellReferenceWindow';
import { npcSpellReference } from '../components/npc-spell-presentation';
import { NpcSpellbookEditor, type NpcSpellEditRequest } from '../components/NpcSpellbookEditor';
import type { LoadNpcSpellCatalog } from '../components/NpcSpellCatalog';
import { spellChatMessage } from '../spellbook';
import { npcGearRows, type NpcGearSort } from './npc-gear';
import { Fragment, type CSSProperties, type ReactNode, type MouseEvent, useEffect, useRef, useState } from 'react';
import { type ProjetoRpgTidyApi, tidy5eProjetoRpgApi, useTidyExtensions } from '../ProjetoRpgTidyApi';
import { NpcTraits, npcCreatureTypeLabel, type NpcEffectiveDefenses } from '../components/NpcTraits';
import { SecondaryAbilityScore } from '../components/SecondaryAbilityScore';
import { useCharacterAbilityLayout } from '../components/character-ability-layout';
import { TidyActorPortrait } from '../components/TidyActorPortrait';
import { resolveNpcHitPoints, parseNpcHpAmount } from './npc-hit-points';
import { scopedStorageKey, type PersistenceScope } from '../persistence-scope';
import { TidySettingsScope, useTidySettingsStore, useTidySetting } from '../settings/store';
import { buildSkillRollContextMenu } from '../context-menu/builders';
import { TidyContextMenuProvider, useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { NpcRollDetails, NpcRollIndicator, findNpcRollPreview, npcRollTooltip, npcDisplayedModifier } from '../components/NpcRollDetails';
import { NpcSkillsCard } from '../components/NpcSkillsCard';
import { NpcStatblockContents, NpcSpellbookContents, type NpcCombatActions, type NpcSpellEffects, type NpcSpellTargetRequest } from '../components/NpcStatblockTables';
import { NpcFormControl, type NpcFormControls } from '../components/NpcFormControl';
import { NpcLegendaries } from '../components/NpcLegendaries';
import { NpcConcentrationCheckDialog } from '../components/NpcConcentrationCheckDialog';
import { NpcArmorClassDetails } from '../components/NpcArmorClassDetails';
import { TooltipButton } from '../tooltips/TooltipButton';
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
import { NpcJournalEditor } from '../components/NpcJournalEditor';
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
  inCombat?: boolean;
  tokenInCombat?: boolean;
  /** Host-owned persistent inventory; statblock gear remains a separate reference. */
  inventoryPanel?: ReactNode;
  /** Existing host-owned effects and duration controls for the linked token. */
  actorEffectsPanel?: ReactNode;
  /** The creation tool editor for a homebrew creature (note 0240): an "Editar" tab, opened first. */
  editorPanel?: ReactNode;
  definitionEdit?: NpcDefinitionEdit;
  portraitEdit?: { choose: () => Promise<string | null>; remove: () => Promise<string | null> };
  loadSpellCatalog?: LoadNpcSpellCatalog;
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
  inCombat = false,
  tokenInCombat = false,
  inventoryPanel,
  actorEffectsPanel,
  editorPanel,
  definitionEdit,
  portraitEdit,
  loadSpellCatalog,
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
  const [spellEditRequest, setSpellEditRequest] = useState<NpcSpellEditRequest | null>(null);
  const [editSidebarExpanded, setEditSidebarExpanded] = useState(true);
  const definitionPending = useRef(false);
  const unlocked = isGm && definitionDraft !== null && definitionEdit !== undefined;
  const draft = unlocked ? definitionDraft.value : undefined;
  const draftDirty = definitionDraft !== null && JSON.stringify(definitionDraft.original) !== JSON.stringify(definitionDraft.value);
  const draftStale = definitionDraft !== null && definitionDraft.sourceKey !== definitionEdit?.sourceKey;
  const validation = draft ? CreatureSchema.safeParse(draft) : null;
  const changeDefinition = (value: Creature) => { if (!definitionPending.current) setDefinitionDraft(current => current ? { ...current, value } : current); };
  const discardDefinition = () => {
    if (definitionPending.current) return;
    if (draftDirty) confirmThen({ title: 'Descartar alterações não salvas?', action: 'Descartar', danger: true }, () => setDefinitionDraft(null));
    else setDefinitionDraft(null);
  };
  const closeSheet = () => {
    if (definitionPending.current) return;
    if (draftDirty) confirmThen({ title: 'Descartar alterações não salvas?', action: 'Descartar', danger: true }, onClose);
    else onClose();
  };
  const saveDefinition = async () => {
    if (!definitionEdit?.available || !validation?.success || draftStale || !draftDirty || definitionPending.current) return;
    definitionPending.current = true;
    setDefinitionBusy(true);
    try {
      if (!(await confirmAction({ title: 'Salvar variante da criatura?', detail: 'Uma nova definição será publicada no compêndio da campanha e usada somente por este token. O bloco original, os outros tokens e os PV atuais permanecem iguais.', action: 'Salvar variante' }))) return;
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
  const [gearSearch, setGearSearch] = useState('');
  const [gearSort, setGearSort] = useState<NpcGearSort>('name');
  const headerRef = useRef<HTMLElement>(null);
  const [hpInput, setHpInput] = useState<string | null>(null);
  const [hpEdit, setHpEdit] = useState<{ kind: 'max' | 'temp'; text: string } | null>(null);
  const [exhaustionOpen, setExhaustionOpen] = useState(false);
  const exhaustionTrigger = useRef<HTMLButtonElement>(null);
  const exhaustionSelected = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (exhaustionOpen) exhaustionSelected.current?.focus(); }, [exhaustionOpen]);
  const closeExhaustion = () => { setExhaustionOpen(false); requestAnimationFrame(() => exhaustionTrigger.current?.focus()); };
  const [showArmorDetails, setShowArmorDetails] = useState(false);
  const [swapAbilityScoreAndBonus] = useTidySetting('swapAbilityScoreAndBonus');
  const [headerCheckKey, setHeaderCheckKey] = useState<string | null>(null);
  const resourcePending = useRef(false);
  const [resourceBusy, setResourceBusy] = useState(false);
  const [secretRoll, setSecretRoll] = useState(false);
  const [spellReference, setSpellReference] = useState<{ blockKey: string | undefined; entry: MonsterSpellEntry } | null>(null);
  const [detailTarget, setDetailTarget] = useState<NpcRollTarget | null>(null);
  const [menusEnabled] = useTidySetting('useContextMenu');
  const { openMenu } = useTidyContextMenu();
  const sheetId = token?.id ?? providedBlock?.creature.id ?? 'npc';
  const spellbookControls = useItemTableControls(sheetId, 'spellbook', 'npc');
  const themeSettings = useTidyTheme({ id: sheetId, documentName: 'Actor', type: 'npc' });
  const setPortraitShape = (shape: PortraitShape) => {
    if (!unlocked || !scope) return;
    tidyThemeEngine.saveSheetThemeSettings({ id: sheetId, documentName: 'Actor', type: 'npc', scope }, {
      ...tidyThemeEngine.getRawSheetThemeSettings(sheetId, scope), portraitShape: shape,
    });
  };
  const journalKey = scope
    ? scopedStorageKey('vtt:tidy5e:npc-journal', scope, sheetId)
    : `vtt:tidy5e:npc-journal:${sheetId}`;
  const [journalDraft, setJournalDraft] = useState<string>(() => {
    try {
      return globalThis.localStorage?.getItem(journalKey) ?? '';
    } catch {
      return '';
    }
  });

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
  const gearRows = npcGearRows(creature?.gear ?? [], gearSearch, gearSort);
  const abilityLayout = useCharacterAbilityLayout(headerRef, ABILITIES.length, creature !== null);
  const spells = loadedBlock?.spells ?? [];
  const spellBlockKey = resolvedBlockKey ?? creature?.id;
  const viewedSpell = spellReference?.blockKey === spellBlockKey && spellReference
    ? spells.find(entry => entry.spellId === spellReference.entry.spellId && entry.action?.id === spellReference.entry.action?.id && entry.use?.id === spellReference.entry.use?.id)
    : undefined;
  const armorClass = effectiveDefenses?.ac ?? creature?.ac;
  const tokenId = token?.id;
  const uses = token?.uses ?? { spent: {}, lair: false };
  const conditions = token?.conditions ?? { active: [], exhaustion: 0 };


  const { max: hpMax, current: hpCurrent, temp: hpTemp } = resolveNpcHitPoints(token?.hp, creature?.hp.average ?? 0);
  const hpPct = hpMax > 0 ? Math.max(0, Math.min(100, Math.round((hpCurrent / hpMax) * 100))) : 0;

  const canEdit = canControlToken && tokenId !== undefined;
  const canEditHp = canEdit && token?.hp != null;
  const npcDeath = token?.npcDeathSaves;
  const canConfigureDeath = isGm && canEditHp && !!token?.monsterId && token.characterId === null && !token.summon && !token.form && !token.shift && !token.dead && hpCurrent > 0 && !inCombat;
  const showDeath = !!npcDeath && (hpCurrent === 0 || npcDeath.dead) && !unlocked;
  const canResetHp = canEditHp && !!token?.monsterId && token.characterId === null && !token.summon && !token.form && !token.shift && !unlocked;
  const committedBiography = canEdit && token?.characterId === null && token.monsterId !== null ? npcBiography ?? token.npcBiography : undefined;
  const biographyEditor = useBiographyEditor(journalKey + ':biography-draft', tokenId ?? '', committedBiography,
    normalizeBiography(undefined), canEdit, api.adapter, 'npc');
  const resourceUses = token?.characterId === null && !!loadedBlock && (!transformed || !!resolvedBlockKey) ? token.uses : undefined;
  const portraitSrc = token?.image ? `vtt-asset://${token.image}` : null;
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
  const sidebar = useActorSidebarPreference('npc', tabSelection.selectedTabId);
  const sidebarExpanded = unlocked ? editSidebarExpanded : sidebar.expanded;
  const conditionPermissions = { canEdit: canEdit && tabSelection.isTabActive('effects'), isGm };
  const conditionImmunities = npcConditionImmunities(effectiveDefenses?.conditionImmunities);
  const stateFor = (condition: string) => conditionPresentation(condition, conditions, conditionImmunities, {});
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
  const contextualRoll = canEdit && !!loadedBlock && !!onNpcRoll;
  const previews = contextualRoll ? rollPreviews : undefined;
  const previewFor = (target: NpcRollTarget) => findNpcRollPreview(previews, target);
  const initiativePreview = previewFor({ kind: 'initiative' });
  const initiativeDisplay = npcDisplayedModifier(creature?.initiative, initiativePreview);
  useEffect(() => { if (!contextualRoll) setDetailTarget(null); }, [contextualRoll]);
  const canRoll = canEdit && !resourceBusy && !unlocked;
  const requestRoll = (target: NpcRollTarget, label: string, base: number, mode: DeclaredRollMode = 'normal') => {
    if (!canRoll) return;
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

  const commitHp = (): void => {
    const raw = hpInput?.trim() ?? '';
    setHpInput(null);
    if (!canEditHp || !tokenId || raw === '') return;
    const parsed = /^[+-]?\d+$/.test(raw) ? Number(raw) : NaN;
    const delta = /^[+-]/.test(raw) ? parsed : parsed - hpCurrent;
    if (!Number.isSafeInteger(parsed) || !Number.isSafeInteger(delta)) {
      setErrorBanner('Informe um número inteiro válido de pontos de vida.');
      return;
    }
    if (delta === 0) return;
    runAction(
      api.adapter.changeTokenHitPoints(
        tokenId,
        delta < 0 ? 'damage' : 'healing',
        Math.abs(delta),
      ),
    );
  };

  const editTokenHp = (kind: 'max' | 'temp'): void => {
    if (!canEditHp) return;
    setHpEdit({ kind, text: String(kind === 'max' ? hpMax : hpTemp) });
  };

  const commitTokenHp = (): void => {
    if (!canEditHp || !tokenId || !hpEdit) return;
    const amount = parseNpcHpAmount(hpEdit.text, hpEdit.kind);
    if (amount === null) {
      setErrorBanner('Informe um número inteiro válido de pontos de vida.');
      return;
    }
    setHpEdit(null);
    if (amount !== (hpEdit.kind === 'max' ? hpMax : hpTemp)) {
      runAction(api.adapter.changeTokenHitPoints(tokenId, hpEdit.kind, amount));
    }
  };

  const concentrationBlocked = token?.dead || (token?.hp != null && hpCurrent <= 0)
    ? 'Sem PV ou morto' : effectiveConditions(conditions.active.flatMap(condition => {
      const parsed = ConditionSchema.safeParse(condition.condition);
      return parsed.success ? [parsed.data] : [];
    })).has('incapacitated') ? 'Incapacitado' : undefined;
  const castBlocked = concentrationBlocked ?? (effectiveDefenses?.armorCastBlocked ? 'Armadura sem treinamento' : undefined);
  const runSpellResource = async (action: () => Promise<string | null>, concentrationCheck = false): Promise<string | null> => {
    if (!canEdit || !tokenId || !resourceUses || unlocked || (concentrationCheck ? concentrationBlocked : castBlocked) || resourcePending.current) return 'Ação indisponível.';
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
      max: hpMax, damage: token.hp.damage ?? hpMax - hpCurrent, temp: hpTemp,
    } };
    runResourceAction(async () => {
      const accepted = await confirmAction({ title: mode === 'roll' ? 'Rolar PV máximos?' : 'Aplicar PV médios?',
        detail: mode === 'roll' ? 'Usa a fórmula do bloco. Se estiver ferido, conserva os PV atuais até o novo máximo.' : 'Usa a média publicada do bloco e restaura os PV atuais ao máximo. PV temporários são preservados.',
        action: mode === 'roll' ? 'Rolar' : 'Aplicar média' });
      return accepted ? api.adapter.dispatch({ kind: 'monster.hp_reset', data }) : null;
    });
  };
  const castSpell = (spellId: string, actionId?: string, extraSpellIds?: readonly string[], effects?: NpcSpellEffects) =>
    tokenId ? runSpellResource(() => api.adapter.monsterCast(tokenId, spellId, actionId, extraSpellIds, effects)) : Promise.resolve('Conjuração indisponível.');
  const beginSpellEdit = (entry: MonsterSpellEntry, command: NpcSpellEditRequest['command']) => {
    if (!isGm || !definitionEdit?.available || unlocked || definitionPending.current) return;
    const source = definitionEdit.definition.actions.find(action => entry.action ? action.id === entry.action.id
      : action.kind === 'spellcasting' && action.spells.some(spell => spell.spellId === entry.spellId));
    if (!source) return;
    const value = { ...structuredClone(definitionEdit.definition), name: token?.name ?? definitionEdit.definition.name };
    setSpellEditRequest({ sourceId: source.id, spellId: entry.spellId, command });
    setDefinitionDraft({ sourceKey: definitionEdit.sourceKey, original: value, value });
    setEditSidebarExpanded(true);
    tabSelection.selectTab('spellbook');
  };
  const spellActions = {
    theme,
    inspect: (entry: MonsterSpellEntry) => setSpellReference({ blockKey: spellBlockKey, entry }),
    edit: isGm && definitionEdit?.available && !unlocked ? beginSpellEdit : undefined,
    createScroll: canEdit && createSpellScroll && !unlocked ? (entry: MonsterSpellEntry) => {
      confirmThen({ title: 'Criar pergaminho de ' + entry.name + '?', detail: 'Adiciona um pergaminho do círculo original ao inventário deste NPC, sem conjurar a magia. Não é uma atividade de fabricação.', action: 'Criar pergaminho' },
        () => runResourceAction(() => createSpellScroll(entry)));
    } : undefined,
    canEndConcentration: (entry: MonsterSpellEntry) => canEdit && !unlocked && !resourceBusy && token?.concentration?.spellId === entry.spellId,
    endConcentration: (entry: MonsterSpellEntry) => {
      const concentration = token?.concentration;
      if (!canEdit || unlocked || !tokenId || concentration?.spellId !== entry.spellId) return;
      runResourceAction(() => api.adapter.dispatch({ kind: 'concentration.end', data: { tokenId, spellId: concentration.spellId,
        ...(concentration.castingId ? { castingId: concentration.castingId } : {}) } }));
    },
    share: canEdit ? (entry: MonsterSpellEntry) => {
      runAction(api.adapter.dispatch({ kind: 'chat.message', data: { text: spellChatMessage(entry, entry.presentation, entry.presentation?.body) } }));
    } : undefined,
  };

  const speedParts: string[] = [];
  const headerSpeed = effectiveDefenses?.speed ?? creature?.speed;
  if (headerSpeed) {
    speedParts.push('Caminhada ' + headerSpeed.walk + ' ft');
    if (headerSpeed.fly !== undefined) speedParts.push(`Voo ${headerSpeed.fly} ft${headerSpeed.hover ? ' (pairar)' : ''}`);
    if (headerSpeed.swim !== undefined) speedParts.push(`Natação ${headerSpeed.swim} ft`);
    if (headerSpeed.climb !== undefined) speedParts.push(`Escalada ${headerSpeed.climb} ft`);
    if (headerSpeed.burrow !== undefined) speedParts.push(`Escavação ${headerSpeed.burrow} ft`);
  }
  const headerSenses = effectiveDefenses?.senseEntries ?? loadedBlock?.defenses?.senseEntries;
  return (
    <>
    <SheetWindow
      extensionApi={api}
      sheetClass="actor npc"
      sheetId={sheetId}
      floating={floating}
      title={title}
      subtitle={creature ? `ND ${formatCr(creature.cr)} · ${creature.xp} XP` : undefined}
      iconClass="fas fa-skull"
      theme={theme}
      editInTitle
      canEdit={isGm && (definitionEdit?.available === true || unlocked)}
      unlocked={unlocked}
      onToggleUnlocked={() => {
        if (unlocked) discardDefinition();
        else if (definitionEdit?.available) {
          setSpellEditRequest(null);
          const value = { ...structuredClone(definitionEdit.definition), name: token?.name ?? definitionEdit.definition.name };
          setDefinitionDraft({ sourceKey: definitionEdit.sourceKey, original: value, value });
          setEditSidebarExpanded(true);
          tabSelection.selectTab('statblock');
        }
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
        {canEdit && token?.characterId === null && formControls &&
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
            <button type="button" className="button button-primary" disabled={definitionBusy || !draftDirty || !validation?.success || draftStale || !definitionEdit?.available} onClick={() => { void saveDefinition(); }}>Salvar variante</button>
            <button type="button" className="button button-secondary" disabled={definitionBusy} onClick={discardDefinition}>Cancelar</button>
          </div>}
          <header ref={headerRef} className="sheet-header flexcol theme-dark">
            <div className="sheet-header-content flexrow">
              <div className="actor-details-container flexcol">
                <div className="actor-context-row flexrow">
                  <div className="flexcol flex1">
                    <div className="actor-details-name-row">
                      <h1 className="actor-name flex1">
                        {draft ? <input className="npc-edit-name" aria-label="Nome da criatura" maxLength={100} value={draft.name}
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
                              return accepted ? api.adapter.monsterRest(tokenId, 'refresh') : null;
                            })}><i className="fas fa-arrows-rotate" aria-hidden="true" /></TooltipButton>
                          <button
                            type="button"
                            className="button button-icon-only button-gold"
                            title="Descanso curto do monstro"
                            aria-label="Descanso curto"
                            disabled={resourceBusy}
                            onClick={() => {
                              runResourceAction(() => api.adapter.monsterRest(tokenId, 'short'));
                            }}
                          >
                            <i className="fas fa-utensils" />
                          </button>
                          <button
                            type="button"
                            className="button button-icon-only button-gold"
                            title="Descanso longo do monstro"
                            aria-label="Descanso longo"
                            disabled={resourceBusy}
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
                        <span className="font-label-medium color-text-gold">
                          {creature.size.map(sizeLabel).join(' / ')} · {npcCreatureTypeLabel(creature)}
                        </span>
                        {formLabel && <><div className="divider-dot" /><span className="font-label-medium color-text-lighter">Forma: {formLabel}</span></>}
                        {creature.alignment && (
                          <>
                            <div className="divider-dot" />
                            <span className="font-label-medium color-text-lighter">{creature.alignment}</span>
                          </>
                        )}
                        <div className="divider-dot" />
                        <span className="font-default-medium color-text-default" title={effectiveDefenses?.speed ? "Deslocamento efetivo do token" : "Deslocamento do bloco"}>{speedParts.join(', ')}</span>
                        <div className="divider-dot" />
                        <span className="font-label-medium color-text-lighter">
                          Perc. Passiva {creature.passivePerception}
                        </span>
                        {headerSenses?.map(sense => <Fragment key={sense.sense}>
                          <div className="divider-dot" />
                          <span className="npc-header-sense" title={effectiveDefenses?.senseEntries ? "Sentido efetivo do token" : "Sentido do bloco"}>
                            <span className="color-text-gold font-label-medium">{senseLabel(sense.sense)} </span><span className="font-data-medium color-text-default">{sense.feet}</span> <span className="font-label-medium color-text-lighter">ft</span>
                          </span>
                        </Fragment>)}
                        <div className="divider-dot" />
                        <span className="npc-header-xp font-label-medium" title={uses.lair && creature.lairXp ? 'XP no covil' : 'XP do bloco'}><span className="color-text-gold">XP </span>
                          {draft ? <NpcNumber label="XP do bloco" value={draft.xp} min={0} onChange={value => changeDefinition({ ...draft, xp: value ?? -1 })} /> : <span className="color-text-default">{(uses.lair ? creature.lairXp ?? creature.xp : creature.xp).toLocaleString('pt-BR')}</span>}
                        </span>
                        <div className="divider-dot" />
                        <button type="button" className="unbutton concentration-roll-button header-control npc-header-concentration"
                          aria-label={token?.concentration ? 'Teste de concentração no cabeçalho' : 'Rolar salvaguarda de concentração'}
                          title={token?.concentration ? 'Concentrando em ' + token.concentration.name : 'Salvaguarda de Constituição para concentração'}
                          disabled={!canRoll || (!!token?.concentration && !resources.checkConcentration)}
                          onClick={() => {
                            if (token?.concentration) { if (resources.checkConcentration) setHeaderCheckKey(concentrationKey); }
                            else requestRoll({ kind: 'save', ability: 'con' }, 'Concentração', creature.saves?.con ?? abilityMod(creature.abilities.con));
                          }}
                          onContextMenu={token?.concentration && resources.inspectConcentration ? event => { event.preventDefault(); resources.inspectConcentration?.(); }
                            : rollMenu({ kind: 'save', ability: 'con' }, 'Concentração', creature.saves?.con ?? abilityMod(creature.abilities.con))}>
                          {token?.concentration && <i className="active-concentration-icon fas fa-arrow-rotate-left color-text-gold-emphasis" aria-hidden="true" />}
                          <span className="font-label-medium color-text-gold">{token?.concentration ? 'Concentrando' : 'Concentração'}</span>{' '}
                          <span className="font-data-medium">{(resources.concentrationModifier ?? creature.saves?.con ?? abilityMod(creature.abilities.con)) >= 0 ? '+' : ''}{resources.concentrationModifier ?? creature.saves?.con ?? abilityMod(creature.abilities.con)}</span>
                        </button>
                      </div>
                      {loadedBlock?.proficiencyBonus !== undefined && <div className="proficiency-bonus flexrow" title="Bônus de proficiência do bloco publicado">
                        <span className="label font-label-medium color-text-gold">Proficiência</span>
                        <span className="modifier font-label-medium color-text-lightest">+</span>
                        <span className="value font-data-medium color-text-default">{loadedBlock.proficiencyBonus}</span>
                      </div>}
                    </div>
                  </div>

                  <div className="level-container challenge-rating flex0 flexrow" title={`Nível de Desafio — ${creature.xp} XP`}>
                    <span className="label font-label-medium color-text-gold-emphasis">ND</span>
                    {draft ? <select className="challenge-rating-input" aria-label="Nível de desafio" value={draft.cr}
                      onChange={event => changeDefinition({ ...draft, cr: Number(event.target.value) as Creature['cr'] })}>
                      {[0, 0.125, 0.25, 0.5, ...Array.from({ length: 30 }, (_, i) => i + 1)].map(cr => <option key={cr} value={cr}>{formatCr(cr)}</option>)}
                    </select> : <span className="value font-data-xlarge color-text-default">{formatCr(creature.cr)}</span>}
                  </div>
                </div>

                {/* Initiative first, followed by six abilities. */}
                <div className={`abilities-container${abilityLayout ? ` ${abilityLayout}` : ''}`}>
                  <div className="abilities-container-inner">
                    <div className="ability initiative flexcol">
                      {draft ? <div className="npc-edit-ability"><span className="ability-abbr color-text-gold">INI</span>
                        <NpcNumber label="Iniciativa do bloco" value={draft.initiative} onChange={value => changeDefinition({ ...draft, initiative: value ?? 0 })} />
                      </div> :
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
                      {!draft && <div className="ability-labels flexcol"><span className="label font-label-medium color-text-gold">{swapAbilityScoreAndBonus ? "Mod." : "Valor"}</span><span className="divider" /><span className="label font-label-medium color-text-gold">Salv.</span></div>}
                    </div>

                    {ABILITIES.map(ab => {
                      if (draft) return <NpcAbilityEdit key={ab} draft={draft} ability={ab} change={changeDefinition} />;
                      const score = creature.abilities[ab];
                      const mod = abilityMod(score);
                      const saveBonus = creature.saves?.[ab] ?? mod;
                      return <SecondaryAbilityScore key={ab} ability={ab} score={score} save={saveBonus}
                        proficient={creature.saves?.[ab] !== undefined}
                        contextual={contextualRoll}
                        checkPreview={previewFor({ kind: 'ability', ability: ab })} savePreview={previewFor({ kind: 'save', ability: ab })}
                        onCheck={canRoll ? () => requestRoll({ kind: 'ability', ability: ab }, ABILITY_LABEL[ab].long, mod) : undefined}
                        onSave={canRoll ? () => requestRoll({ kind: 'save', ability: ab }, `Salvaguarda de ${ABILITY_LABEL[ab].long}`, saveBonus) : undefined}
                        onCheckMenu={rollMenu({ kind: 'ability', ability: ab }, ABILITY_LABEL[ab].long, mod)}
                        onSaveMenu={rollMenu({ kind: 'save', ability: ab }, `Salvaguarda de ${ABILITY_LABEL[ab].long}`, saveBonus)} />;
                    })}

                  </div>
                </div>
              </div>

              {/* Portrait + HP Bar */}
              <div className="actor-vitals-container">
                <TidyActorPortrait src={portraitSrc} name={title}
                  shape={themeSettings.portraitShape ?? api.config.defaultPortraitShape}
                  placeholderIcon="fas fa-dragon" dead={token?.dead ?? false}
                  onEdit={unlocked && portraitEdit ? () => runResourceAction(portraitEdit.choose) : undefined}
                  onRemove={unlocked && portraitEdit && token?.image ? () => runResourceAction(portraitEdit.remove) : undefined}
                  showDeathSaves={showDeath}
                  onShapeChange={unlocked ? setPortraitShape : undefined}>
                  {showDeath && npcDeath && tokenId && <div className="death-saves-overlay" role="group" aria-label="Salvaguardas contra a morte">
                    <div className="failures flexcol">
                      {[0, 1, 2].map(i => <TooltipButton key={i} type="button" aria-label="Falha na salvaguarda contra a morte" aria-pressed={npcDeath.failures > i}
                        className={'button button-borderless button-icon-only' + (npcDeath.failures > i ? ' checked' : '')} disabled={!isGm || npcDeath.dead || resourceBusy}
                        onClick={() => runResourceAction(() => api.adapter.dispatch({ kind: 'monster.death_set', data: { tokenId, successes: npcDeath.successes, failures: npcDeath.failures > i ? Math.max(0, npcDeath.failures - 1) : Math.min(3, npcDeath.failures + 1) } }))}><i className="fas fa-skull" /></TooltipButton>)}
                    </div>
                    {canEdit && !npcDeath.dead && !npcDeath.stable && !tokenInCombat ? <TooltipButton type="button" className="death-save-roll-button button button-borderless button-icon-only" aria-label="Rolar salvaguarda contra a morte" disabled={resourceBusy}
                      onClick={() => runResourceAction(() => api.adapter.dispatch({ kind: 'monster.death_roll', data: { tokenId } }))}><i className="fas fa-dice-d20" /></TooltipButton> :
                      <span className="death-tray-status font-label-medium">{npcDeath.dead ? 'Morto' : npcDeath.stable ? 'Estável' : tokenInCombat ? 'Automática' : 'Morrendo'}</span>}
                    <div className="successes flexcol">
                      {[0, 1, 2].map(i => <TooltipButton key={i} type="button" aria-label="Sucesso na salvaguarda contra a morte" aria-pressed={npcDeath.successes > i}
                        className={'button button-borderless button-icon-only' + (npcDeath.successes > i ? ' checked' : '')} disabled={!isGm || npcDeath.dead || resourceBusy}
                        onClick={() => runResourceAction(() => api.adapter.dispatch({ kind: 'monster.death_set', data: { tokenId, failures: npcDeath.failures, successes: npcDeath.successes > i ? Math.max(0, npcDeath.successes - 1) : Math.min(3, npcDeath.successes + 1) } }))}><i className="fas fa-heart" /></TooltipButton>)}
                    </div>
                    {isGm && !npcDeath.dead && (npcDeath.stable || npcDeath.successes > 0 || npcDeath.failures > 0) && <TooltipButton type="button" className="button button-borderless button-icon-only death-tray-reset" disabled={resourceBusy}
                      aria-label="Zerar contagem de salvaguardas contra a morte" onClick={() => runResourceAction(() => api.adapter.dispatch({ kind: 'monster.death_set', data: { tokenId, failures: 0, successes: 0 } }))}><i className="fas fa-rotate-left" /></TooltipButton>}
                  </div>}
                </TidyActorPortrait>

                <div className="actor-vitals npc-vitals theme-dark">
                  {unlocked && canConfigureDeath && tokenId && <label className="font-label-medium" title="Aplica salvaguardas contra a morte somente a este token; não muda o bloco.">
                    <input type="checkbox" checked={!!npcDeath} disabled={resourceBusy} onChange={e => { const enabled = e.target.checked; runResourceAction(() => api.adapter.dispatch({ kind: 'monster.death_saves', data: { tokenId, enabled } })); }} /> PdM importante
                  </label>}
                  <div className="hp-row flexrow">
                    <div
                      className={`meter progress hit-points${hpPct === 0 ? ' empty' : ''}`}
                      style={{ '--bar-percentage': `${hpPct}%` } as CSSProperties}
                    >
                      {hpInput === null ? (
                        <button
                          type="button"
                          className="label pointer"
                          disabled={!canEditHp}
                          title={`PV (${creature.hp.formula})${canEditHp ? ' — clique para alterar (-N, +N ou valor)' : ''}`}
                          onClick={() => {
                            setHpInput(String(hpCurrent));
                          }}
                        >
                          <div className="value">{hpCurrent}</div>
                          <div className="separator">/</div>
                          <div className="max">{hpMax}</div>
                        </button>
                      ) : (
                        <input
                          type="text"
                          className="hp-input"
                          autoFocus
                          value={hpInput}
                          onChange={(e) => {
                            setHpInput(e.target.value);
                          }}
                          onBlur={commitHp}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitHp();
                            else if (e.key === 'Escape') { e.preventDefault(); setHpInput(null); }
                          }}
                        />
                      )}
                    </div>
                    {canEditHp ? (
                      <>
                        <button type="button" className="button button-small button-secondary temp-hp" title="Alterar PV temporários deste token" aria-label="Alterar PV temporários" onClick={() => { editTokenHp('temp'); }}>
                          Temp {hpTemp}
                        </button>
                      </>
                    ) : hpTemp > 0 ? (
                      <span className="temp-hp font-data-medium color-text-gold">+{hpTemp}</span>
                    ) : null}
                  </div>
                  {(canEdit || conditions.exhaustion > 0) && <div className="actor-vitals-row npc-header-vitals-row">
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
                      {canEditHp && <button type="button" className="button button-borderless npc-hp-max-button" title="Alterar PV máximos deste token" aria-label="Alterar PV máximos" onClick={() => editTokenHp('max')}>Max</button>}
                      {canResetHp && <>
                        <button type="button" className="roll-hp button button-borderless button-icon-only" title={'Rolar PV (' + creature.hp.formula + ') · clique direito: média'} aria-label="Rolar PV máximos" disabled={resourceBusy}
                          onClick={() => resetHp('roll')} onContextMenu={event => { event.preventDefault(); resetHp('average'); }}><i className="fas fa-dice" aria-hidden="true" /></button>
                        <button type="button" className="roll-hp button button-borderless button-icon-only" title={'Aplicar média de PV: ' + creature.hp.average} aria-label="Aplicar média de PV" disabled={resourceBusy}
                          onClick={() => resetHp('average')}><i className="fas fa-calculator" aria-hidden="true" /></button>
                      </>}
                    </>}
                  </div>}
                  {canEditHp && hpEdit && (
                    <div className="hp-overlay-bar flexrow">
                      <label>
                        {hpEdit.kind === 'max' ? 'PV máximos' : 'PV temporários'}
                        <input
                          type="text"
                          inputMode="numeric"
                          autoFocus
                          className="hp-temp-input"
                          value={hpEdit.text}
                          onChange={(e) => { setHpEdit({ ...hpEdit, text: e.target.value }); }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') { e.preventDefault(); commitTokenHp(); }
                            else if (e.key === 'Escape') { e.preventDefault(); setHpEdit(null); }
                          }}
                        />
                      </label>
                      <button type="button" className="button button-small" onClick={commitTokenHp}>Aplicar</button>
                      <button type="button" className="button button-small" onClick={() => { setHpEdit(null); }}>Cancelar</button>
                    </div>
                  )}
                </div>
                {draft ? <div className="shield aux-config npc-header-ac">
                  <span className="ac-label font-label-medium color-text-gold">CA</span>
                  <NpcNumber label="Classe de Armadura do bloco" value={draft.ac} min={0} onChange={value => changeDefinition({ ...draft, ac: value ?? -1 })} />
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

          <div className="sheet-body">
            <div className="main-content">
              {/* NPC Sidebar: Skills, Defenses, Languages */}
              <div className={`sidebar flexcol${sidebarExpanded ? ' expanded' : ''}`} inert={!sidebarExpanded} data-tidy-sheet-part="sidebar-container">
                <div className="sidebar-tab-contents flexcol">
                  {draft ? <NpcDefinitionSidebar draft={draft} change={changeDefinition} /> : <><NpcTraits creature={creature} base={loadedBlock?.defenses} effective={effectiveDefenses} status={effectiveDefensesStatus} />
                  {loadedBlock && <NpcSkillsCard block={loadedBlock} sheetId={sheetId} theme={theme}
                    canRoll={canRoll} onRoll={(key, bonus) => requestRoll({ kind: 'skill', skill: key }, SKILL_LABEL[key], bonus)}
                    previews={previews} onInspect={key => setDetailTarget({ kind: 'skill', skill: key })}
                    onRollWithMode={contextualRoll ? (key, mode) => requestRoll({ kind: 'skill', skill: key }, SKILL_LABEL[key], 0, mode) : undefined} />}
                  <NpcLegendaries creature={creature} uses={resourceUses}
                    canEdit={canEdit && !!resourceUses} canSetLair={isGm && !!resourceUses}
                    pending={resourceBusy} onChange={changeResource} onLair={setLair} /></>}

                </div>
              </div>

              {/* Main Tab Contents */}
              <div className={tabSelection.contentsClass} style={tabSelection.contentsStyle}>
                <TidyPersistentTab active={tabSelection.isTabActive('statblock')} available={tabSelection.isTabAvailable('statblock')}>
                  <div {...tabPanelAttributes('statblock', tabSelection.isTabActive('statblock'), 'tidy-tab statblock')}>
                    {draft && definitionEdit ? definitionEdit.renderAdvanced(draft, changeDefinition) : <NpcStatblockContents key={resolvedBlockKey ?? creature.id} creature={creature} spells={spells} sheetId={sheetId}
                      resources={resources} onCast={castSpell} spellActions={spellActions} canSetLair={isGm && !!resourceUses} onLair={setLair}
                      combatActions={canEdit && resourceUses ? combatActions : undefined} execute={runResourceAction} /> }
                  </div>
                </TidyPersistentTab>

                <TidyPersistentTab active={tabSelection.isTabActive('inventory')} available={tabSelection.isTabAvailable('inventory')}>
                  <div {...tabPanelAttributes('inventory', tabSelection.isTabActive('inventory'), 'tidy-tab')}>
                    <div className="action-bar flexrow" style={{ gap: '0.5rem' }}>
                      <div className="search-container flex1">
                        <i className="fas fa-search" />
                        <input type="search" className="search uninput" aria-label="Buscar equipamento" placeholder="Filtrar equipamento…" value={gearSearch} onChange={e => setGearSearch(e.target.value)} />
                      </div>
                      <select aria-label="Ordenar equipamento" value={gearSort} onChange={e => setGearSort(e.target.value === 'quantity' ? 'quantity' : 'name')}>
                        <option value="name">Nome</option><option value="quantity">Quantidade</option>
                      </select>
                    </div>
                    <div className="tab-content">
                      {inventoryPanel != null && <div className="tidy5e-embedded-panel">{inventoryPanel}</div>}
                      <section className="tidy-table">
                        <header className="tidy-table-header-row theme-dark">
                          <div className="tidy-table-header-cell header-label-cell primary">
                            <h3>{inventoryPanel != null ? 'Equipamento do bloco (referência)' : 'Equipamento'}</h3>
                            <span className="table-header-count">{gearRows.length}/{creature.gear?.length ?? 0}</span>
                          </div>
                        </header>
                        <div className="item-table-body">
                          {gearRows.length === 0 ? (
                            <div className="empty-state-container" style={{ padding: '1rem' }}>
                              <span className="color-text-lighter font-default-medium">
                                {creature.gear?.length ? 'Nenhum equipamento encontrado.' : 'Nenhum equipamento listado no bloco.'}
                              </span>
                            </div>
                          ) : (
                            gearRows.map(({ item, index }) => (
                              <div key={`${item.name}-${index}`} className="tidy-table-row flexrow" style={{ padding: '0.4rem 0.65rem' }}>
                                <span className="font-label-medium color-text-default flex1">{item.name}</span>
                                <span className="font-data-medium color-text-lighter">×{item.quantity ?? 1}</span>
                              </div>
                            ))
                          )}
                        </div>
                      </section>
                    </div>
                  </div>
                </TidyPersistentTab>

                <TidyPersistentTab active={tabSelection.isTabActive('spellbook')} available={tabSelection.isTabAvailable('spellbook')}>
                  <div {...tabPanelAttributes('spellbook', tabSelection.isTabActive('spellbook'), 'tidy-tab spellbook')}>
                    {draft && loadSpellCatalog && validation?.success
                      ? <NpcSpellbookEditor draft={validation.data} change={changeDefinition} sheetId={sheetId} entries={spells} load={loadSpellCatalog} theme={theme} disabled={definitionBusy || draftStale || !definitionEdit?.available} initialRequest={spellEditRequest} playControls={spellbookControls} api={api} onShare={spellActions.share} />
                      : draft && !validation?.success ? <p role="alert">Corrija os dados inválidos do rascunho antes de editar as magias.</p> :
                        <NpcSpellbookContents key={resolvedBlockKey ?? creature.id} creature={creature} spells={spells} sheetId={sheetId} resources={resources} onCast={castSpell} spellActions={spellActions} loadCatalog={loadSpellCatalog} controls={spellbookControls} />}
                  </div>
                </TidyPersistentTab>

                <TidyPersistentTab active={tabSelection.isTabActive('effects')} available={tabSelection.isTabAvailable('effects')}>
                  <div {...tabPanelAttributes('effects', tabSelection.isTabActive('effects'), 'tidy-tab')}>
                    <div className="tab-content">
                      {tokenId && actorEffectsPanel != null && <div className="tidy5e-embedded-panel">{actorEffectsPanel}</div>}
                      <section className="tidy-table" data-tidy-section-key="conditions">
                        <header className="tidy-table-header-row theme-dark">
                          <div className="tidy-table-header-cell header-label-cell primary">
                            <h3>Condições</h3>
                          </div>
                        </header>
                        <ul className="conditions-list">
                          {TABLE_CONDITIONS.map((cond) => {
                            const state = stateFor(cond);
                            const isActive = state.active;
                            const canToggle = canChangeCondition(state, conditionPermissions, isActive ? 'remove' : 'add');
                            return (
                              <li key={cond} className={`condition${isActive ? ' active' : ''}`} data-condition-id={cond} title={[CONDITION_LABEL[cond], state.subtitle].filter(Boolean).join(" · ")}>
                                <div className="condition-toggle-label effect-toggle" data-tidy-sheet-part="condition-toggle">
                                  <GameIcon name={cond} />
                                  <span className="flex1 truncate">{CONDITION_LABEL[cond]}</span>
                                  {state.immune && <i className="fas fa-shield-virus color-text-lighter" role="img" aria-label={isGm ? 'Imunidade (mestre pode aplicar)' : 'Imunidade'} title={state.immunityLabel} />}
                                  {state.duration && <i className="fas fa-clock color-text-lighter" role="img" aria-label={state.duration} title={state.duration} />}
                                  <FieldToggle checked={isActive} disabled={!canToggle} label={CONDITION_LABEL[cond]} onChange={() => {
                                    if (tokenId && canToggle) runAction(api.adapter.toggleTokenCondition(tokenId, cond, isActive));
                                  }} />
                                </div>
                              </li>
                            );
                          })}
                          <li className={`condition exhaustion${conditions.exhaustion > 0 ? ' active' : ''}`} data-condition-id="exhaustion">
                            <div className="condition-toggle-label effect-toggle" data-tidy-sheet-part="condition-toggle">
                              <GameIcon name="exhaustion" />
                              <span className="flex1 truncate">{CONDITION_LABEL.exhaustion}</span>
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
                        </ul>
                      </section>
                    </div>
                  </div>
                </TidyPersistentTab>

                <TidyPersistentTab active={tabSelection.isTabActive('biography')} available={tabSelection.isTabAvailable('biography')}>
                  <div {...tabPanelAttributes('biography', tabSelection.isTabActive('biography'), 'tidy-tab biography')}>
                    <NpcBiography creature={creature} editor={biographyEditor} committed={committedBiography} canEdit={canEdit} theme={theme} />
                  </div>
                </TidyPersistentTab>

                <TidyPersistentTab active={tabSelection.isTabActive('journal')} available={tabSelection.isTabAvailable('journal')}>
                  <div {...tabPanelAttributes('journal', tabSelection.isTabActive('journal'), 'tidy-tab')}>
                    <div className="tab-content">
                      {tokenId && token?.npcJournal !== undefined ? <NpcJournalEditor tokenId={tokenId} journal={token.npcJournal} canEdit={canEdit} legacy={journalDraft} storageKey={journalKey + ':draft'} save={(revision, text) => api.adapter.updateNpcJournal(tokenId, revision, text)} /> : <textarea
                        rows={14}
                        disabled={!isGm}
                        placeholder="Anotações do mestre sobre este PdM / Monstro…"
                        value={journalDraft}
                        onChange={(e) => {
                          const next = e.target.value;
                          setJournalDraft(next);
                          try {
                            globalThis.localStorage?.setItem(journalKey, next);
                          } catch {
                            // Ignore quota errors
                          }
                        }}
                        style={{
                          width: '100%',
                          resize: 'vertical',
                          background: 'rgba(0,0,0,0.2)',
                          color: 'var(--t5e-color-text-default)',
                          border: '1px solid rgba(159, 146, 117, 0.35)',
                          borderRadius: '4px',
                          padding: '0.55rem',
                          fontFamily: 'var(--t5e-font-family-longform)',
                        }}
                      />}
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
    {viewedSpell && typeof document !== 'undefined' && createPortal(
      <NpcSpellReferenceWindow key={npcSpellReference(viewedSpell, sheetId).id} entry={viewedSpell} sheetId={sheetId} theme={theme} controls={spellbookControls}
        api={api} rollDescription={canEdit && tokenId && !unlocked ? marker => api.adapter.dispatch({ kind: 'dice.npc_spell_inline_roll',
          data: { tokenId, spellId: viewedSpell.spellId, ...(viewedSpell.action?.id ? { actionId: viewedSpell.action.id } : {}), marker } }) : undefined}
        onClose={() => setSpellReference(null)} />, document.body)}
    </>
  );
}
