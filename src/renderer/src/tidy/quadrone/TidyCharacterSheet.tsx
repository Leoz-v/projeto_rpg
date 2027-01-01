import { canUseSheet } from '../../../../shared/sheet-access';
import { confirmThen } from '../../store/confirm';
import { useMeasurements } from '../../store/measurements';
import { SheetModeToggle } from './components/SheetModeToggle';
import { TooltipButton } from './tooltips/TooltipButton';
import { createPortal } from 'react-dom';
import { CharacterItemReferenceWindow } from './components/CharacterItemReferenceWindow';
import type { TidyItemSheetData } from './host-api';
import { useConfiguredTabs } from './settings/sheet-configuration';
import { SectionCommandScope } from './extensions/section-command-scope';
import { type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import '../css/foundry-bridge.css';
import { useSheetEscape } from './sheets/window-escape';
import { useModalFocus } from './overlays/modal-focus';
import { extensionEnabled, SafeExtension } from './components/ExtensionBoundary';
import { ConfiguredHeaderControls } from './components/ConfiguredHeaderControls';
import { SheetSettingsButton } from './applications/SheetSettingsButton';
import {
  type ProjetoRpgTidyApi,
  tidy5eProjetoRpgApi,
  useTidyExtensions,
} from './ProjetoRpgTidyApi';
import { CHARACTER_TABS, TidyHeader } from './TidyHeader';
import { TidyPersistentTab, tabPanelAttributes } from './components/TidyPersistentTab';
import { useActorSidebarPreference } from './components/ActorSidebarToggle';
import { TidySidebar } from './TidySidebar';
import {
  EMPTY_BIO_STUB,
  buildAbilities,
  buildSenses,
  buildSkills,
  buildSpeeds,
  buildSubtitleClasses,
  computeHitDiceSummary,
  computeHpSummary,
  createDefaultRoller,
  createTidyActions,
  resolveCharacterPortrait,
  resolveHeaderMetadata,
  splitModifier,
} from './adapter';
import type { CharacterSheetView, RollState, TableView } from './host-api';
import { currentHitPoints, signed } from './labels';
import { deathTrayPreference, type DeathTrayPreference } from './features/death-saves';
import { scopedStorageKey, themeScopeAttribute } from './persistence-scope';
import { moveFavorite } from './features/favorite-order';
import { TidySettingsScope, useTidySetting } from './settings/store';
import { TidyContextMenuProvider, useTidyContextMenu } from './context-menu/FloatingContextMenu';
import { cancelTidyDrags } from './features/drag-lifecycle';
import { sheetStyleClasses, tidyThemeEngine, useTidyTheme } from './theme/engine';
import { ActionsTab } from './tabs/ActionsTab';
import { AttributesTab } from './tabs/AttributesTab';
import { BastionTab } from './tabs/BastionTab';
import { BiographyTab } from './tabs/BiographyTab';
import { normalizeBiography, useBiographyEditor } from './biography';
import { EffectsTab } from './tabs/EffectsTab';
import { FeaturesTab } from './tabs/FeaturesTab';
import { InventoryTab } from './tabs/InventoryTab';
import { JournalTab } from './tabs/JournalTab';
import { SpellbookTab } from './tabs/SpellbookTab';
import type {
  PortraitShape,
  ProgressionRequest,
  SheetDetail,
  TidyBiographyStub,
  TidyCharacterContext,
  TidyHostSlots,
  TidyTabId,
  TidyTheme,
} from './types';

function CloseCharacterEditInteractions({ unlocked }: { unlocked: boolean }) {
  const { closeMenu } = useTidyContextMenu();
  useEffect(() => {
    if (!unlocked) {
      closeMenu();
      cancelTidyDrags();
    }
  }, [unlocked, closeMenu]);
  return null;
}

export interface TidyCharacterSheetProps {
  view: TableView;
  characterId: string;
  /** Published definitions can change without altering the character record. */
  catalogRevision?: string;
  onClose: () => void;
  /** When true, omits the full-screen modal backdrop so the sheet fits inside a floating window manager. */
  floating?: boolean;
  /** Optional `ProjetoRpgTidyApi` instance (defaults to the `tidy5eProjetoRpgApi` singleton). */
  api?: ProjetoRpgTidyApi;
  /** Optional host-injected React sub-panels (BuildPanel, RollToolbar, CastSpellForm, etc.). */
  slots?: TidyHostSlots;
  /** Optional host roll state (e.g. from `projeto_rpg`'s `useRoller`). Defaults to a `FoundryBridgeAdapter`-backed roller. */
  rollState?: RollState;
}

type Load =
  | { status: 'loading' }
  | { status: 'ready'; view: CharacterSheetView; refreshing?: boolean; refreshError?: string }
  | { status: 'error'; message: string };

const EMPTY_SLOTS: TidyHostSlots = {};

function useSheet(api: ProjetoRpgTidyApi, characterId: string, revision: string): Load {
  const [loaded, setLoaded] = useState<{
    api: ProjetoRpgTidyApi;
    characterId: string;
    revision: string;
    load: Load;
  } | null>(null);
  useEffect(() => {
    let alive = true;
    const publish = (load: Load) => {
      if (!alive) return;
      setLoaded((previous) => ({
        api, characterId, revision,
        load: load.status === 'error' && previous?.api === api && previous.characterId === characterId && previous.load.status === 'ready'
          ? { status: 'ready', view: previous.load.view, refreshError: load.message }
          : load,
      }));
    };
    void api.loadCharacterSheet(characterId).then(
      (result) => publish(result.ok
        ? { status: 'ready', view: result.value }
        : { status: 'error', message: result.error.message }),
      (error: unknown) => publish({
        status: 'error',
        message: error instanceof Error ? error.message : String(error),
      }),
    );
    return () => { alive = false; };
  }, [api, characterId, revision]);
  if (loaded?.api !== api || loaded.characterId !== characterId) return { status: 'loading' };
  if (loaded.revision === revision) return loaded.load;
  return loaded.load.status === 'ready' && loaded.load.view.sheet !== null
    ? { status: 'ready', view: loaded.load.view, refreshing: true }
    : { status: 'loading' };
}

function readLocalSet(key: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((x): x is string => typeof x === 'string'))
      : new Set();
  } catch {
    return new Set();
  }
}

function readLocalBio(key: string): TidyBiographyStub {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return EMPTY_BIO_STUB;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return EMPTY_BIO_STUB;
    return normalizeBiography(parsed);
  } catch {
    return EMPTY_BIO_STUB;
  }
}

export function TidyCharacterSheet(props: TidyCharacterSheetProps) {
  const scope = { campaignId: props.view.state.campaign.id, playerId: props.view.info.playerId };
  return (
    <TidySettingsScope scope={scope}>
      <CharacterSheetInstance key={scopedStorageKey('character-sheet', scope, props.characterId, props.view.info.role, props.view.state.characters[props.characterId]?.ownerId ?? '')} {...props} />
    </TidySettingsScope>
  );
}

function CharacterSheetInstance({
  view,
  characterId,
  catalogRevision = "",
  onClose,
  floating = false,
  api = tidy5eProjetoRpgApi,
  slots = EMPTY_SLOTS,
  rollState,
}: TidyCharacterSheetProps) {
  const record = view.state.characters[characterId];
  const isGm = view.info.role === 'gm';
  const canEdit = record !== undefined && (isGm || canUseSheet(record, view.info.playerId));
  const spellMaterialsRule = view.state.homebrewRules?.spellMaterials ?? 'srd';
  const revision = useMemo(() => JSON.stringify([record ?? null, catalogRevision, spellMaterialsRule]), [record, catalogRevision, spellMaterialsRule]);
  useTidyExtensions(api);
  const load = useSheet(api, characterId, revision);

  const [activeTab, setActiveTab] = useState<TidyTabId>('actions');
  const [truesight] = useTidySetting('truesight');
  const [extraTabs, setExtraTabs] = useState<ReadonlySet<string>>(() => new Set());
  const [progressionRequest, setProgressionRequest] = useState<ProgressionRequest>();
  const [editMode, setUnlocked] = useState(false);
  const unlocked = canEdit && editMode;
  const selectTab = useCallback((id: TidyTabId) => {
    setProgressionRequest(undefined);
    setActiveTab(id);
    setExtraTabs(new Set());
  }, []);
  const openProgression = useCallback((request: ProgressionRequest) => {
    if (!canEdit || !unlocked || !slots.buildPanel) return;
    selectTab('features');
    setProgressionRequest({ ...request });
  }, [canEdit, unlocked, slots.buildPanel, selectTab]);
  const onProgressionRequestHandled = useCallback((request: ProgressionRequest) => {
    setProgressionRequest(previous => previous === request ? undefined : previous);
  }, []);
  const addExtraTab = useCallback((id: TidyTabId) => {
    setExtraTabs(previous => previous.has(id) ? previous : new Set([...previous, id]));
  }, []);
  useEffect(() => {
    if (!truesight) setExtraTabs(previous => previous.size === 0 ? previous : new Set());
  }, [truesight]);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [requestedSettingsPane, setRequestedSettingsPane] = useState<'traits' | null>(null);
  useEffect(() => {
    if (unlocked) return;
    if (!canEdit) setUnlocked(false);
    setSettingsOpen(false);
    setRequestedSettingsPane(null);
    setProgressionRequest(undefined);
  }, [unlocked, canEdit]);
  const openAttributesTraitSettings = () => {
    if (!canEdit || !unlocked || settingsOpen) return;
    setRequestedSettingsPane('traits');
    setSettingsOpen(true);
  };
  const openTraitSettings = () => {
    if (!canEdit || !unlocked || settingsOpen) return;
    openAttributesTraitSettings();
  };
  const [theme, setTheme] = useState<TidyTheme>(api.config.defaultTheme);
  const themeSettings = useTidyTheme({
    id: characterId,
    documentName: 'Actor',
    type: 'character',
  });
  const portraitShape = themeSettings.portraitShape ?? api.config.defaultPortraitShape;
  const campaignId = view.state.campaign.id;
  const playerId = view.info.playerId;
  const setPortraitShape = useCallback((shape: PortraitShape) => {
    if (!canEdit || !unlocked) return;
    const scope = { campaignId, playerId };
    const doc = { id: characterId, documentName: 'Actor', type: 'character', scope };
    tidyThemeEngine.saveSheetThemeSettings(doc, {
      ...tidyThemeEngine.getRawSheetThemeSettings(characterId, scope),
      portraitShape: shape,
    });
  }, [canEdit, unlocked, characterId, campaignId, playerId]);
  const [editingScores, setEditingScores] = useState(false);
  const [detail, setDetail] = useState<SheetDetail | null>(null);
  const [itemReference, setItemReference] = useState<{ scope: string; item: TidyItemSheetData } | null>(null);
  const itemReferenceScope = JSON.stringify([view.state.campaign.id, view.info.playerId, characterId]);
  const openItemReference = useCallback((item: TidyItemSheetData) => {
    setDetail(null);
    setItemReference({ scope: itemReferenceScope, item });
  }, [itemReferenceScope]);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const scope = { campaignId: view.state.campaign.id, playerId: view.info.playerId };
  const favStorageKey = scopedStorageKey('vtt:tidy5e:favorites', scope, characterId);
  const bioStorageKey = scopedStorageKey('vtt:tidy5e:bio', scope, characterId);
  const [favorites, setFavorites] = useState<ReadonlySet<string>>(() => readLocalSet(favStorageKey));
  const [bioStub, setBioStub] = useState<TidyBiographyStub>(() => readLocalBio(bioStorageKey));
  const biographyEditor = useBiographyEditor(scopedStorageKey('vtt:tidy5e:biography-draft', scope, characterId), characterId, record?.biography, bioStub, canEdit, api.adapter);

  useEffect(() => {
    api.adapter.setUserIsGm(isGm);
  }, [api, isGm]);

  const fallbackRollState = useMemo<RollState>(
    () => ({
      roller: createDefaultRoller(characterId, api.adapter, setErrorBanner),
      error: errorBanner,
    }),
    [characterId, api.adapter, errorBanner],
  );
  const rolls = rollState ?? fallbackRollState;
  const roller = canEdit ? rolls.roller : undefined;

  useEffect(() => {
    if (!record) onClose();
  }, [record, onClose]);

  const titleId = useId();
  const root = useRef<HTMLDivElement>(null);
  useModalFocus(root, !floating && !!record);
  useSheetEscape(root, floating, () => {
    if (detail !== null) setDetail(null);
    else onClose();
  });

  const toggleFavorite = useCallback(
    (id: string): void => {
      setFavorites((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        try {
          window.localStorage.setItem(favStorageKey, JSON.stringify([...next]));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
    },
    [favStorageKey],
  );

  const reorderFavorite = useCallback((id: string, targetId: string, position: 'before' | 'after') => {
    setFavorites(previous => {
      const next = moveFavorite(previous, id, targetId, position);
      if (next === previous) return previous;
      try { window.localStorage.setItem(favStorageKey, JSON.stringify([...next])); } catch { /* local preference only */ }
      return next;
    });
  }, [favStorageKey]);

  const setBioStubField = useCallback(
    (field: keyof TidyBiographyStub, value: string): void => {
      setBioStub((prev) => {
        const next = { ...prev, [field]: value };
        try {
          window.localStorage.setItem(bioStorageKey, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
    },
    [bioStorageKey],
  );

  const sheetView = load.status === 'ready' ? load.view : null;
  const sheet = sheetView?.sheet ?? null;
  const automaticDeathTray = !!record && (!!record.deathSaves.dead ||
    (!!sheet && sheet.hpMax.total > 0 && currentHitPoints(sheet.hpMax.total, record.hp) === 0));
  const [deathTray, setDeathTray] = useState<DeathTrayPreference | null>(null);
  const currentDeathTray = deathTrayPreference(deathTray, characterId, automaticDeathTray);
  if (deathTray !== currentDeathTray) setDeathTray(currentDeathTray);
  const showDeathSaves = currentDeathTray.visible;
  const setShowDeathSaves = useCallback((visible: boolean) => {
    setDeathTray({ actorId: characterId, automatic: automaticDeathTray, visible });
  }, [characterId, automaticDeathTray]);


  const measurements = useMeasurements();

  const ctx: TidyCharacterContext | null = useMemo(() => {
    if (!record || !sheetView || !sheet) return null;
    const hp = computeHpSummary(sheet, record);
    const hd = computeHitDiceSummary(sheet, record);
    const meta = resolveHeaderMetadata(sheetView, sheet);
    const actions = createTidyActions({
      character: record,
      sheet,
      adapter: api.adapter,
      roller,
      onError: setErrorBanner,
    });
    return {
      api,
      adapter: api.adapter,
      slots,
      view,
      character: record,
      sheetView,
      sheet,
      ownerName: view.state.players[record.ownerId]?.displayName ?? 'Desconhecido',
      isGm,
      canEdit,
      unlocked,
      setUnlocked,
      selectTab,
      progressionRequest,
      openProgression,
      onProgressionRequestHandled,
      theme,
      setTheme,
      portraitSrc: resolveCharacterPortrait(view, characterId, portraitShape),
      portraitShape,
      setPortraitShape,
      showDeathSaves,
      setShowDeathSaves,
      hp,
      hd,
      exhaustion: record.conditions.exhaustion,
      isConcentrating: record.concentration !== null,
      concentrationSave: splitModifier(sheet.saves.con.total),
      initiative: splitModifier(sheet.initiative.total),
      proficiencyBonus: splitModifier(sheet.proficiencyBonus),
      abilities: buildAbilities(sheet),
      skills: buildSkills(sheet),
      speeds: buildSpeeds(sheet),
      senses: buildSenses(sheet),
      classes: buildSubtitleClasses(sheet, sheetView.names),
      speciesName: meta.speciesName,
      backgroundName: meta.backgroundName,
      sizeLabel: meta.sizeLabel,
      rolls,
      roller,
      actions,
      detail,
      setDetail,
      openItemReference,
      errorBanner,
      setErrorBanner,
      favorites,
      toggleFavorite,
      moveFavorite: reorderFavorite,
      biographyEditor,
      bioStub: biographyEditor.supported ? biographyEditor.values : canEdit ? bioStub : EMPTY_BIO_STUB,
      setBioStubField: biographyEditor.supported ? biographyEditor.change : setBioStubField,
    };
  }, [
    openItemReference,
    api,
    slots,
    record,
    sheetView,
    sheet,
    view,
    characterId,
    isGm,
    canEdit,
    unlocked,
    selectTab,
    progressionRequest,
    openProgression,
    measurements,
    onProgressionRequestHandled,
    theme,
    portraitShape,
    setPortraitShape,
    showDeathSaves,
    setShowDeathSaves,
    rolls,
    roller,
    detail,
    errorBanner,
    favorites,
    toggleFavorite,
    reorderFavorite,
    bioStub,
    setBioStubField,
    biographyEditor,
  ]);

  const registeredHeaderControls = ctx
    ? api.getRegisteredHeaderControls().filter((c) => extensionEnabled(c.id, c.visible, ctx))
    : [];
  const registeredTabs = ctx
    ? api.getRegisteredCharacterTabs().filter((t) => extensionEnabled(t.id, t.enabled, ctx))
    : [];
  const registeredContent = ctx
    ? api.getRegisteredCharacterContent().filter((c) => extensionEnabled(c.id, c.enabled, ctx))
    : [];
  const builtInIds = new Set<string>(CHARACTER_TABS.map(tab => tab.id));
  const customTabs = registeredTabs.filter(tab => !builtInIds.has(tab.id));
  const configuredTabs = useConfiguredTabs([...CHARACTER_TABS.map(tab => ({ id: tab.id, title: tab.label, iconClass: tab.icon })), ...customTabs], { documentName: 'Actor', type: 'character', id: characterId });
  const tabIds = configuredTabs.map(tab => tab.id);
  const selectedTabId = tabIds.includes(activeTab) ? activeTab : tabIds[0] ?? 'actions';
  if (activeTab !== selectedTabId) {
    setActiveTab(selectedTabId);
    setExtraTabs(new Set());
  } else if ([...extraTabs].some(id => !tabIds.includes(id))) {
    setExtraTabs(new Set([...extraTabs].filter(id => tabIds.includes(id))));
  }
  const { expanded: sidebarExpanded, toggle: toggleSidebar } = useActorSidebarPreference('character', selectedTabId);
  const visibleExtraTabs = new Set(truesight && selectedTabId === activeTab ? tabIds.filter(id => id !== selectedTabId && extraTabs.has(id)) : []);
  const isTabActive = (id: string) => id === selectedTabId || visibleExtraTabs.has(id);

  if (!record) return null;

  const ownerName = view.state.players[record.ownerId]?.displayName ?? 'Desconhecido';
  const showScoreEditor =
    canEdit && slots.abilityScoresEditor !== undefined && (record.baseScores === null || editingScores);

  const handleDelete = (): void => {
    if (!unlocked || !canEdit) return;
    confirmThen({ title: `Excluir ${record.name}?`, detail: 'Isso não pode ser desfeito.', action: 'Excluir', danger: true }, () => void ctx?.actions.remove());
  };

  const sheetElement = (
    <div
      className={`tidy5e-sheet application quadrone actor character themed ${theme}${sheetStyleClasses(themeSettings)}${floating ? ' floating' : ''}`}
      data-tidy-sheet-id={characterId}
      data-tidy-theme-scope={themeScopeAttribute(scope)}
      ref={root}
      data-tidy-window=""
      role="dialog"
      tabIndex={floating ? undefined : -1}
      aria-modal={!floating}
      aria-labelledby={titleId}
    >
        {/* Foundry ApplicationV2-style Window Header */}
        <div className="window-header">
          <div className="window-header-left" title={`${record.name} (${ownerName})`}>
            <h2 id={titleId} className="window-title character-window-title">{record.name}</h2>
            {canEdit && (
              <SheetModeToggle
                unlocked={unlocked}
                useTooltip
                className="character-mode-toggle"
                label={unlocked ? 'Alternar para Modo Jogo' : 'Alternar para Modo Edição'}
                title={unlocked ? 'Modo Edição — bloquear edição' : 'Modo Jogo — desbloquear edição'}
                onToggle={() => setUnlocked((value) => !value)}
              />
            )}
          </div>

          <div className="window-controls">
            <ConfiguredHeaderControls controls={registeredHeaderControls} target={{documentName:'Actor',type:'character',id:characterId}} context={ctx} onError={setErrorBanner}/>
            {unlocked && <SheetSettingsButton doc={{documentName:'Actor',type:'character',id:characterId,scope}} sheetTitle={record.name} api={api} characterContext={ctx??undefined} requestedPane={requestedSettingsPane} onOpenChange={open => { setSettingsOpen(open); if (!open) setRequestedSettingsPane(null); }} controls={registeredHeaderControls} tabs={[...CHARACTER_TABS.map(tab=>({id:tab.id,title:tab.label,iconClass:tab.icon})),...customTabs]}/>}


            <TooltipButton
              type="button"
              className="header-control"
              aria-label={theme === 'theme-dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
              title={theme === 'theme-dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
              onClick={() => {
                setTheme((t) => (t === 'theme-dark' ? 'theme-light' : 'theme-dark'));
              }}
            >
              <i className={`fas fa-${theme === 'theme-dark' ? 'sun' : 'moon'}`} />
            </TooltipButton>

            {unlocked && (
              <TooltipButton
                type="button"
                className="header-control danger"
                title="Excluir personagem"
                aria-label="Excluir personagem"
                onClick={handleDelete}
              >
                <i className="fas fa-trash" />
              </TooltipButton>
            )}

            <TooltipButton
              type="button"
              className="header-control"
              aria-label="Fechar ficha"
              title="Fechar ficha (Esc)"
              onClick={onClose}
            >
              <i className="fas fa-times" />
            </TooltipButton>
          </div>
        </div>

        {/* Window Content */}
        <div className="window-content">
          {/* Na aba Ações a barra de rolagem já mostra a recusa; nas outras (favoritos), ela se perdia. */}
          {rollState?.error && !isTabActive('actions') && <p className="error" role="alert">{rollState.error}</p>}
          {errorBanner && (
            <div
              className="flexrow"
              role="alert"
              style={{
                padding: '0.4rem 0.85rem',
                background: 'rgba(154, 42, 48, 0.35)',
                borderBottom: '1px solid rgba(255, 120, 120, 0.35)',
                color: '#ffd5d7',
                gap: '0.5rem',
              }}
            >
              <i className="fas fa-triangle-exclamation" />
              <span className="flex1 font-default-small">{errorBanner}</span>
              <TooltipButton
                type="button"
                className="unbutton"
                aria-label="Dispensar aviso"
                onClick={() => {
                  setErrorBanner(null);
                }}
              >
                <i className="fas fa-times" />
              </TooltipButton>
            </div>
          )}

          {showScoreEditor && slots.abilityScoresEditor && (
            <div style={{ padding: '0.75rem 1rem', overflowY: 'auto' }}>
              <div className="tidy5e-embedded-panel">
                {slots.abilityScoresEditor({
                  character: record,
                  isGm,
                  onDone: () => {
                    setEditingScores(false);
                  },
                })}
              </div>
            </div>
          )}

          {load.status === 'ready' && (load.refreshing || load.refreshError) && <p role="status" className="color-text-lighter">{load.refreshError ? `Falha ao atualizar: ${load.refreshError}` : 'Atualizando ficha…'}</p>}
          {load.status === 'loading' && (
            <div style={{ padding: '1.5rem' }}>
              <p className="color-text-lighter">Calculando a ficha…</p>
            </div>
          )}

          {load.status === 'error' && (
            <div style={{ padding: '1.5rem' }}>
              <p className="error">{load.message}</p>
            </div>
          )}

          {load.status === 'ready' && load.view.sheet === null && !canEdit && (
            <div style={{ padding: '1.5rem' }}>
              <p className="color-text-lighter">Os atributos ainda não foram definidos.</p>
            </div>
          )}

          {ctx && (
            <>
              <TidyHeader
                ctx={ctx}
                basicTheme={themeSettings.useBasicTheme}
                activeTab={selectedTabId}
                configuredTabs={configuredTabs}
                onSelectTab={selectTab}
                extraTabs={visibleExtraTabs}
                onExtraTab={truesight ? addExtraTab : undefined}
                customTabs={customTabs}
                sidebarExpanded={sidebarExpanded}
                onToggleSidebar={toggleSidebar}
                onOpenScoreEditor={() => {
                  setEditingScores(true);
                }}
              />

              <div className="sheet-body">
                <div className="main-content">
                  <TidySidebar ctx={ctx} expanded={sidebarExpanded} onConfigureTraits={openTraitSettings} />

                  <div className={`tidy-tab-contents${isTabActive('attributes') ? ' attributes' : ''}${visibleExtraTabs.size > 0 ? ' tidy-multi-tab-contents' : ''}`}
                    style={visibleExtraTabs.size > 0 ? { gridTemplateColumns: `repeat(${visibleExtraTabs.size + 1}, minmax(0, 1fr))` } : undefined}>
                    <SectionCommandScope.Provider value={{ api, documentId: characterId, canEdit, onError: setErrorBanner }}>
                    <TidyPersistentTab active={isTabActive('actions')} available={tabIds.includes('actions')}><ActionsTab ctx={ctx} /></TidyPersistentTab>
                    <TidyPersistentTab active={isTabActive('attributes')} available={tabIds.includes('attributes')}><AttributesTab ctx={ctx} onConfigureTraits={openAttributesTraitSettings} /></TidyPersistentTab>
                    <TidyPersistentTab active={isTabActive('inventory')} available={tabIds.includes('inventory')}><InventoryTab ctx={ctx} /></TidyPersistentTab>
                    <TidyPersistentTab active={isTabActive('spellbook')} available={tabIds.includes('spellbook')}><SpellbookTab ctx={ctx} /></TidyPersistentTab>
                    <TidyPersistentTab active={isTabActive('features') && !settingsOpen} available={tabIds.includes('features')}><FeaturesTab ctx={ctx} /></TidyPersistentTab>
                    </SectionCommandScope.Provider>
                    <TidyPersistentTab active={isTabActive('effects')} available={tabIds.includes('effects')}><EffectsTab ctx={ctx} /></TidyPersistentTab>
                    <TidyPersistentTab active={isTabActive('biography')} available={tabIds.includes('biography')}><BiographyTab ctx={ctx} /></TidyPersistentTab>
                    <TidyPersistentTab active={isTabActive('journal')} available={tabIds.includes('journal')}><JournalTab ctx={ctx} /></TidyPersistentTab>
                    <TidyPersistentTab active={isTabActive('bastion')} available={tabIds.includes('bastion')}><BastionTab ctx={ctx} /></TidyPersistentTab>
                    {customTabs.filter(tab => tabIds.includes(tab.id)).map(tab => (
                      <TidyPersistentTab key={tab.id} active={isTabActive(tab.id)}>
                        <div {...tabPanelAttributes(tab.id, isTabActive(tab.id))} aria-label={tab.title}>
                          <div className="tab-content">
                            <SafeExtension id={tab.id} lifetimeKey={tab.lifetimeKey} onVisible={tab.onVisible} render={tab.render} context={ctx} />
                          </div>
                        </div>
                      </TidyPersistentTab>
                    ))}
                    {registeredContent.length > 0 && (
                      <div className="tidy5e-custom-content">
                        {registeredContent.map((entry) => (
                          <div key={entry.id} data-tidy-custom-content={entry.id}>
                            <SafeExtension id={entry.id} lifetimeKey={entry.lifetimeKey} onVisible={entry.onVisible} surface="content" render={entry.render} context={ctx} />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Stat Breakdown / Feature Description Popover */}
        {detail && (
          <aside className="tidy5e-detail-drawer" aria-label="Detalhes">
            <div className="tidy5e-detail-drawer-header">
              <h4>{detail.title}</h4>
              <TooltipButton
                type="button"
                className="unbutton"
                aria-label="Fechar detalhes"
                onClick={() => {
                  setDetail(null);
                }}
              >
                <i className="fas fa-times" />
              </TooltipButton>
            </div>
            {'text' in detail ? (
              <p className="font-default-longform" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
                {detail.text}
              </p>
            ) : (
              <table className="breakdown">
                <tbody>
                  {detail.stat.parts.map((part, i) => (
                    <tr key={i}>
                      <td>{part.label}</td>
                      <td>{signed(part.value)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Total</td>
                    <td>{detail.signedTotal ? signed(detail.stat.total) : detail.stat.total}</td>
                  </tr>
                </tfoot>
              </table>
            )}
          </aside>
        )}
    </div>
  );

  return (
    <TidyContextMenuProvider>
      <CloseCharacterEditInteractions unlocked={unlocked} />
      {floating ? (
        sheetElement
      ) : (
        <div
          className="tidy5e-modal-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
        >
          {sheetElement}
        </div>
      )}
      {ctx && itemReference?.scope === itemReferenceScope && typeof document !== 'undefined' && createPortal(
        <CharacterItemReferenceWindow key={itemReference.item.id} ctx={ctx} item={itemReference.item}
          onClose={() => setItemReference(null)} onOpenPreparation={() => {
            if (!ctx.canEdit) return;
            setItemReference(null);
            selectTab('spellbook');
          }} />,
        document.body,
      )}
    </TidyContextMenuProvider>
  );
}
