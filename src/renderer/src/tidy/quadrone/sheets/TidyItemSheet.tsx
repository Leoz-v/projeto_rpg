import { spellCastingDisplay } from '../../../spell-casting-fields';
import { confirmThen } from '../../../store/confirm';
import { ItemReferenceDescription } from '../components/ItemReferenceDescription';
import { effectiveTabConfiguration } from '../settings/sheet-configuration';
import { TidyPersistentTab, tabPanelAttributes } from '../components/TidyPersistentTab';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { type ProjetoRpgTidyApi, tidy5eProjetoRpgApi, useTidyExtensions } from '../ProjetoRpgTidyApi';
import { EnrichedNpcDescription, plainNpcDescription } from '../components/NpcBiography';
import { DescriptionControls } from '../components/DescriptionControls';
import { CollapsibleSheetDescription } from '../components/CollapsibleSheetDescription';
import { SheetProseEditor } from '../components/SheetProseEditor';
import { TidyContextMenuProvider } from '../context-menu/FloatingContextMenu';
import { ItemEffectsTab } from './item/ItemEffectsTab';
import type { TidyItemActivity, TidyItemSheetData, TidyItemSubtype } from '../host-api';
import { ItemAdvancementTab } from './item/ItemAdvancementTab';
import { ItemActivitiesTab } from './item/ItemActivitiesTab';
import { ItemPresentationSidebar, ItemPresentationSubtitle, ItemPresentationUses, ItemPropertyPills, SpellSchoolEmblem, SpellClassList } from './item/ItemPresentation';
import { itemArtworkIcon } from './item/item-presentation';
import { useTidyTheme } from '../theme/engine';
import type { EmbeddedThemeParent } from '../theme/types';
import { useId } from 'react';
import type { TidyTheme } from '../types';
import { SheetWindow } from './SheetWindow';
import { ItemArtwork } from './item/ItemArtwork';
import { extensionEnabled, SafeExtension } from '../components/ExtensionBoundary';
import { useTidySettings, useTidySettingsStore } from '../settings/store';
import { SpellReferenceDetails } from './item/SpellDetailsLayout';
import { ItemSubtypeDetails } from './item/ItemSubtypeDetails';
import { itemSheetTabs } from './item/item-tab-presentation';
import { TidyTabs } from '../components/TidyTabs';
import type { ProjetoRpgTabDefinition } from '../ProjetoRpgTidyApi';

import { definitionDraftStatus, definitionSaveRequest, stageDefinitionPatch, type DefinitionDraft, type TidyItemDefinitionCommit } from './item-definition-save';

/** Host-owned native definition editing. Never reverse-map a derived preview. */
export interface NativeItemDefinitionEditor {
  label: string;
  disabled: boolean;
  controls: ReactNode;
  name: string;
  nameError?: string;
  /** Live native records can start locked or have an immutable display name. */
  initiallyUnlocked?: boolean;
  nameReadOnly?: boolean;
  artworkControls?: ReactNode;
  onChooseArtwork?: () => void;
  counts?: Partial<Record<'activities' | 'advancement' | 'effects', number>>;
  onNameChange: (name: string) => void;
  panels: Partial<Record<'description' | 'details' | 'activities' | 'advancement' | 'effects', ReactNode>>;
  /** Truthful native progression/activities summaries for preview mode. */
  previews?: Partial<Record<'details' | 'activities' | 'advancement' | 'effects', ReactNode>>;
  selectedTab?: { id: 'description' | 'details' | 'activities' | 'advancement' | 'effects'; request: number };
}

export interface TidyItemSheetProps {
  nativeDefinitionEditor?: NativeItemDefinitionEditor;
  /** Read-only host declarations (e.g. native class progression), not editor controls. */
  definitionPreview?: Pick<NativeItemDefinitionEditor, 'previews' | 'counts'>;
  /** Explicit Host-confirmed parent for embedded appearance. */
  themeParent?: EmbeddedThemeParent;
  item: TidyItemSheetData;
  canEdit?: boolean;
  onChange?: (patch: Partial<TidyItemSheetData>) => void;
  /** Optional authoritative draft/save mode. Takes precedence over onChange. */
  definitionCommit?: TidyItemDefinitionCommit;
  /** Host-owned instance controls; the definition can remain read-only. */
  instancePanel?: ReactNode;
  /** Owned-copy controls belong to Details, with a safe fallback for concealed copies. */
  instanceDetails?: ReactNode;
  canCustomizeCopy?: boolean;
  /** Native progression controls, separate from editable compendium definitions. */
  advancementPanel?: ReactNode;
  initialTab?: ItemTabId;
  onTabChange?: (id: ItemTabId) => void;
  /** Native records expose only the tabs present in their domain. */
  supportedTabs?: readonly ('description' | 'details' | 'activities' | 'advancement' | 'effects')[];
  rollMarkers?: ReadonlySet<string> | undefined;
  rollDescription?: ((marker: string) => Promise<string | null>) | undefined;
  shareDescription?: (() => Promise<string | null>) | undefined;
  onUseActivity?: (activityId: string) => void;
  /** Optional row-level host controls (targets, resource costs, rolls). Independent of definition editing. */
  renderActivityControls?: (activity: TidyItemActivity) => ReactNode;
  /** Edit local organization without granting permission to mutate a compendium definition. */
  referenceEditor?: { controls: ReactNode; onExit: () => void } | undefined;
  referencePreparation?: ReactNode;
  /** Host-owned definition access, separate from organizing this reference. */
  referenceDefinitionAction?: ReactNode;
  /** Direct Quadrone sidebar section controls; authority stays in the reference owner. */
  onReferenceSection?: (kind: 'sheet' | 'actions') => void;
  floating?: boolean;
  onClose: () => void;
  api?: ProjetoRpgTidyApi;
}

type ItemTabId = 'description' | 'details' | 'activities' | 'advancement' | 'effects' | (string & {});

const SUBTYPE_META: Record<TidyItemSubtype, { label: string; icon: string; hasAdvancement?: boolean }> = {
  background: { label: 'Antecedente', icon: 'fas fa-scroll', hasAdvancement: true },
  class: { label: 'Classe', icon: 'fas fa-shield-halved', hasAdvancement: true },
  consumable: { label: 'Consumível', icon: 'fas fa-flask' },
  equipment: { label: 'Equipamento', icon: 'fas fa-vest' },
  facility: { label: 'Instalação (Bastião)', icon: 'fas fa-chess-rook' },
  feat: { label: 'Talento / Característica', icon: 'fas fa-star', hasAdvancement: true },
  loot: { label: 'Tesouro / Saque', icon: 'fas fa-coins' },
  renown: { label: 'Renome', icon: 'fas fa-award' },
  species: { label: 'Espécie', icon: 'fas fa-dna', hasAdvancement: true },
  spell: { label: 'Magia', icon: 'fas fa-wand-sparkles' },
  subclass: { label: 'Subclasse', icon: 'fas fa-chess-knight', hasAdvancement: true },
  tool: { label: 'Ferramenta', icon: 'fas fa-hammer' },
  weapon: { label: 'Arma', icon: 'fas fa-sword' },
};

/**
 * Unified React port of `Tidy5eItemSheetQuadrone`, covering all 13 Quadrone item subtypes
 * (`background`, `class`, `consumable`, `equipment`, `facility`, `feat`, `loot`, `renown`,
 * `species`, `spell`, `subclass`, `tool`, `weapon`).
 */
export function TidyItemSheet(props: TidyItemSheetProps) {
  const { scope } = useTidySettingsStore();
  const key = JSON.stringify([scope?.campaignId, scope?.playerId, props.item.id, props.nativeDefinitionEditor ? "native-definition" : props.item.subtype, props.canEdit ?? false, props.definitionCommit !== undefined]);
  return <TidyContextMenuProvider key={key}>{props.definitionCommit ? <AuthoritativeItemSheet {...props} definitionCommit={props.definitionCommit} /> : <ItemSheetInstance {...props} />}</TidyContextMenuProvider>;
}

/** The host remains authoritative; local edits are drafts until explicitly accepted. */
function AuthoritativeItemSheet({ definitionCommit, ...props }: TidyItemSheetProps & { definitionCommit: TidyItemDefinitionCommit }) {
  const [draft, setDraft] = useState<DefinitionDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const status = definitionDraftStatus(draft, definitionCommit.revision);
  const blocked = busy || status === 'conflict' || status === 'awaiting-refresh';
  const item = status === 'clean' ? props.item : { ...props.item, ...draft?.patch };
  const change = (patch: Partial<TidyItemSheetData>) => {
    if (!props.canEdit || pending.current) return;
    setError('');
    setDraft(current => stageDefinitionPatch(current, definitionCommit.revision, patch));
  };
  async function save() {
    if (!props.canEdit || pending.current) return;
    const request = definitionSaveRequest(props.item.id, draft, definitionCommit.revision);
    if (!request) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await definitionCommit.save(request);
      if (!result.ok) { setError(result.message); return; }
      setDraft(current => current === draft && current ? { ...current, acknowledged: true } : current);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  const close = () => {
    if (pending.current) return;
    if (status === 'dirty' || status === 'conflict') confirmThen({ title: 'Descartar alterações não salvas da definição?', action: 'Descartar', danger: true }, props.onClose);
    else props.onClose();
  };
  return <ItemSheetInstance {...props} item={item} canEdit={props.canEdit && !blocked} onChange={change} onClose={close}
    definitionStatusPanel={props.canEdit && status !== 'clean' ? <div className="inline-content-view flexcol" aria-label="Alterações da definição">
      {status === 'conflict' && <p role="alert">A definição mudou no Host. Descarte o rascunho antes de editar a versão atual.</p>}
      {status === 'awaiting-refresh' && <p role="status">Alterações aceitas. Aguardando a definição atualizada do Host.</p>}
      {error && <p role="alert">{error}</p>}
      {(status === 'dirty' || status === 'conflict') && <div className="flexrow">
        <button type="button" className="button button-primary" disabled={blocked} onClick={() => void save()}>{busy ? 'Salvando…' : 'Salvar definição'}</button>
        <button type="button" className="button button-secondary" disabled={busy} onClick={() => { if (!pending.current) { setDraft(null); setError(''); } }}>Descartar alterações</button>
      </div>}
    </div> : undefined} />;
}

function ItemSheetInstance({
  item,themeParent, nativeDefinitionEditor, definitionPreview,
  canEdit = false,
  onChange,
  instancePanel,
  instanceDetails,
  canCustomizeCopy = false,
  advancementPanel,
  initialTab = 'description',
  onTabChange,
  supportedTabs,
  rollDescription,
  shareDescription,
  rollMarkers,
  onUseActivity,
  renderActivityControls,
  referenceEditor,
  referencePreparation,
  referenceDefinitionAction,
  onReferenceSection,
  floating = false,
  onClose,
  api = tidy5eProjetoRpgApi,
  definitionStatusPanel,
}: TidyItemSheetProps & { definitionStatusPanel?: ReactNode }) {
  useTidyExtensions(api);
  const [activeTab, setActiveTab] = useState<ItemTabId>(initialTab);
  const [jump, setJump] = useState<{ field: 'price' | 'weight' | 'quantity' | 'appearance'; serial: number } | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const contentRef = useRef<HTMLElement>(null);
  const [copyStatus, setCopyStatus] = useState('');
  const [handledRequest, setHandledRequest] = useState<number | undefined>();
  const requested = nativeDefinitionEditor?.selectedTab;
  const [theme, setTheme] = useState<TidyTheme>(api.config.defaultTheme);
  const [editMode, setUnlocked] = useState(nativeDefinitionEditor !== undefined && nativeDefinitionEditor.initiallyUnlocked !== false);
  if (requested && requested.request !== handledRequest) { setHandledRequest(requested.request); setActiveTab(requested.id); setUnlocked(true); }
  const nativeUnlocked = !!nativeDefinitionEditor && editMode;
  const [descriptionCopyError,setDescriptionCopyError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const shareBusy = useRef(false);
  async function share(): Promise<void> {
    if (!shareDescription || shareBusy.current) return;
    shareBusy.current = true; setSharing(true); setDescriptionCopyError(null);
    try { setDescriptionCopyError(await shareDescription()); }
    catch (error) { setDescriptionCopyError(error instanceof Error ? error.message : String(error)); }
    finally { shareBusy.current = false; setSharing(false); }
  }
  const unlocked = canEdit && onChange !== undefined && editMode;
  const referenceUnlocked = !!referenceEditor && editMode;
  const sheetElementId=useId();
  const themeTarget={id:item.id,documentName:'Item',type:item.subtype,parent:themeParent,sheetElementId};
  useTidyTheme(themeTarget);

  const meta = item.customKind ? { ...SUBTYPE_META[item.subtype], ...item.customKind } : SUBTYPE_META[item.subtype];
  const isSpell = item.subtype === 'spell' && !item.customKind;
  const spellDefinitionLayout = isSpell && !!nativeDefinitionEditor;
  const headerType = item.reference && item.subtype === 'feat' ? 'Característica' : meta.label;
  const showAdvancement = !item.reference && Boolean(meta.hasAdvancement || (item.advancements && item.advancements.length > 0) || advancementPanel != null || nativeDefinitionEditor?.panels.advancement != null || definitionPreview?.previews?.advancement != null);

  const sheetCtx = { sheetKind: 'item' as const, item, canEdit: canEdit || !!nativeDefinitionEditor, unlocked: unlocked || nativeUnlocked };
  const headerControls = api
    .getRegisteredHeaderControls()
    .filter((c) => extensionEnabled(c.id, c.visible, sheetCtx));
  const customTabs = api
    .getRegisteredItemTabs()
    .filter((t) => extensionEnabled(t.id, t.enabled, sheetCtx));
  const builtInTabs: ProjetoRpgTabDefinition[] = [
    { id: 'description', title: 'Descrição', iconClass: 'fas fa-book-open' },
    { id: 'details', title: 'Detalhes', iconClass: 'fas fa-sliders' },
    { id: 'activities', title: 'Atividades', iconClass: 'fas fa-dice-d20', itemCount: () => nativeDefinitionEditor?.counts?.activities ?? definitionPreview?.counts?.activities ?? item.activities?.length ?? 0 },
    ...(showAdvancement ? [{ id: 'advancement', title: 'Progressão', iconClass: 'fas fa-arrow-up-right-dots', itemCount: () => nativeDefinitionEditor?.counts?.advancement ?? definitionPreview?.counts?.advancement ?? item.advancements?.length ?? 0 }] : []),
    { id: 'effects', title: 'Efeitos', iconClass: 'fas fa-bolt', itemCount: () => nativeDefinitionEditor?.counts?.effects ?? definitionPreview?.counts?.effects ?? item.effects?.length ?? 0 },
  ];
  const availableTabs = (nativeDefinitionEditor
    ? builtInTabs.filter(tab => !!nativeDefinitionEditor.panels[tab.id as keyof NativeItemDefinitionEditor['panels']])
    : [...builtInTabs, ...customTabs.filter(tab => tab.id !== 'advancement' && !builtInTabs.some(builtIn => builtIn.id === tab.id))])
    .filter(tab => !supportedTabs || supportedTabs.some(id => id === tab.id))
    .filter(tab => !definitionPreview || tab.id==='description' || tab.id==='details' || (isSpell && tab.id==='effects') ||
      !builtInTabs.some(builtIn=>builtIn.id===tab.id) ||
      !!definitionPreview.previews?.[tab.id as keyof NonNullable<typeof definitionPreview.previews>]);
  const tabs = itemSheetTabs(availableTabs, effectiveTabConfiguration(useTidySettings(), { documentName: 'Item', type: item.subtype, id: item.id }), {
    editMode: nativeUnlocked, requireDetails: showDetails || instanceDetails != null,
  });
  const selectedTab = tabs.some(tab => tab.id === activeTab) ? activeTab : tabs[0]?.id ?? 'description';
  if (activeTab !== selectedTab) setActiveTab(selectedTab);
  const detailsAvailable = availableTabs.some(tab => tab.id === 'details');
  const jumpTo = (field: 'price' | 'weight' | 'quantity' | 'appearance') => {
    if (!detailsAvailable) return;
    setShowDetails(true);
    setActiveTab('details');
    onTabChange?.('details');
    setJump(previous => ({ field, serial: (previous?.serial ?? 0) + 1 }));
  };
  useEffect(() => {
    if (!jump || selectedTab !== 'details') return;
    const root = contentRef.current;
    const panel = root?.querySelector<HTMLElement>('[data-tab-contents-for="details"]');
    const field = panel?.querySelector<HTMLElement>(jump.field === 'appearance' ? '.tidy-copy-appearance' : '[data-item-field="' + jump.field + '"]') ?? panel;
    if (!field) return;
    if (field instanceof HTMLDetailsElement) field.open = true;
    field.scrollIntoView({ block: 'nearest', behavior: 'auto' });
    const focus = field.querySelector<HTMLElement>('input:not(:disabled),select:not(:disabled),button:not(:disabled)') ?? field;
    if (focus === field) focus.tabIndex = -1;
    focus.focus({ preventScroll: true });
  }, [jump, selectedTab, nativeUnlocked]);
  const copyName = async () => {
    try { await navigator.clipboard.writeText(item.name); setCopyStatus('Nome copiado.'); }
    catch { setCopyStatus('Não foi possível copiar o nome.'); }
  };
  const availableCustomTabs = tabs.filter(tab => !builtInTabs.some(builtIn => builtIn.id === tab.id));
  const renderReferenceBlock = (group: NonNullable<TidyItemSheetData['reference']>['sidebar'][number]) => {
    const spellFacts = isSpell && group.title === 'Magia';
    const sections = isSpell && group.title === 'Seções';
    return <section key={group.title} className={`tidy-item-reference-block${spellFacts ? ' tidy-spell-facts' : ''}`} aria-label={group.title}>
      <h4>{group.title}</h4>
      {sections ? <ul className="pills stacked tidy-spell-section-pills">{group.rows.map(({label,value},index) => <li key={label ?? index}>
        {onReferenceSection ? <button type="button" className="pill interactive centered" aria-label={`Alterar seção: ${label ?? value}`} onClick={()=>onReferenceSection(label === 'Ações' ? 'actions' : 'sheet')}><span className="text-normal">{label}</span> <strong>{value}</strong></button>
          : <span className="pill centered"><span className="text-normal">{label}</span> <strong>{value}</strong></span>}
      </li>)}</ul> : <dl>{group.rows.map(({ label, value }, index) => {
        const display = spellFacts ? label === 'Tempo de conjuração' ? spellCastingDisplay('castingTime',value,{ritual:item.details?.ritual===true}) :
          label === 'Alcance' ? spellCastingDisplay('range',value) : label === 'Duração' ? spellCastingDisplay('duration',value,{concentration:item.details?.concentration===true}) : value : value;
        return <div key={label ?? index}>
          {label && <dt>{label}: </dt>}<dd title={display!==value?value:undefined}>{display}{spellFacts && label === 'Componentes' && typeof item.details?.materials === 'string' && item.details.materials && <> <em className="materials">({item.details.materials})</em></>}</dd>
        </div>;
      })}</dl>}
    </section>;
  };
  const headerIdentity = <>
        <div className="item-name-wrapper flexrow">
          {nativeUnlocked && nativeDefinitionEditor && !nativeDefinitionEditor.nameReadOnly ? (
            <input type="text" className="document-name" aria-label="Nome do item"
              disabled={nativeDefinitionEditor.disabled} value={nativeDefinitionEditor.name}
              aria-invalid={nativeDefinitionEditor.nameError ? true : undefined} aria-describedby={nativeDefinitionEditor.nameError ? sheetElementId+'-name-error' : undefined}
              onChange={e => nativeDefinitionEditor.onNameChange(e.target.value)} />
          ) : unlocked && onChange ? (
            <input type="text" className="document-name" aria-label="Nome do item"
              value={item.name} onChange={(e) => onChange({ name: e.target.value })} />
          ) : (
            <h1 className="document-name" aria-label={item.name}><button type="button" className="unbutton tidy-item-name-copy" title="Copiar nome do item" aria-label={'Copiar nome: ' + item.name} onClick={() => { void copyName(); }}>{item.name}</button></h1>
          )}
        </div>
        <span className="sr-only" role="status">{copyStatus}</span>
        {nativeUnlocked && nativeDefinitionEditor?.nameError && <p className="error" id={sheetElementId+'-name-error'}>{nativeDefinitionEditor.nameError}</p>}
        <div className="subtitle">{item.identified === false && <span className="color-text-gold">Não identificado · </span>}<ItemPresentationSubtitle item={item} fallback={meta.label}/>{!isSpell && item.reference?.source && <span> · {item.reference.source}</span>}</div>
  </>;

  return (
    <SheetWindow
      extensionApi={api}
      floating={floating}
      itemLayout
      sheetClass={`item ${item.subtype}${item.reference ? " reference-item" : ""}`}
      sheetId={item.id}
      themeTarget={themeTarget}
      title={item.name}
      subtitle={headerType}
      iconClass={meta.icon}
      theme={theme}
      onToggleTheme={() => {
        setTheme((t) => (t === 'theme-dark' ? 'theme-light' : 'theme-dark'));
      }}
      canEdit={canEdit && onChange !== undefined || !!referenceEditor || !!nativeDefinitionEditor}
      unlocked={item.reference ? referenceUnlocked : unlocked || nativeUnlocked}
      editInSidebar={!!item.reference || isSpell}
      {...(isSpell && item.reference && referenceEditor ? { modeLabels: { locked: "Organizar referência", unlocked: "Encerrar organização da referência" } } : {})}
      itemHeaderLabel={isSpell && item.spellHeader?.publication ? <div className="tidy-spell-publication" title={item.spellHeader.publication}>{item.spellHeader.publication}</div> : undefined}
      onToggleUnlocked={() => {
        if (editMode) referenceEditor?.onExit();
        setUnlocked((u) => !u);
      }}
      headerControls={headerControls}
      extraHeaderActions={isSpell ? referenceDefinitionAction : undefined}
      controlContext={sheetCtx}
      onClose={onClose}
    >
      <aside className="sidebar theme-dark">
        <ItemArtwork image={item.image} name={item.name} icon={meta.icon} gameIcon={itemArtworkIcon(item)} rarity={item.rarity} spellMethod={item.spellHeader?.method}
          {...(isSpell && nativeUnlocked && nativeDefinitionEditor?.onChooseArtwork ? { onEdit: nativeDefinitionEditor.onChooseArtwork, editDisabled: nativeDefinitionEditor.disabled } : {})} />
        {nativeUnlocked && nativeDefinitionEditor?.artworkControls}
        {!isSpell && referenceDefinitionAction}
        {canCustomizeCopy && item.identified !== false && detailsAvailable && <button type="button" className="button button-secondary tidy-item-customize-copy" title="Editar nome, descrição e arte desta cópia" onClick={() => jumpTo('appearance')}><i className="fas fa-pen" aria-hidden="true"/> Personalizar cópia</button>}
        <ul className="pills stacked">
          {item.equipped !== undefined && (
            <li className="pill centered"><i className={item.equipped ? 'fas fa-hand-fist' : 'far fa-hand'} /> {item.equipped ? 'Equipado' : 'Desequipado'}</li>
          )}
          {item.attunement && item.attunement !== 'none' && (
            <li className="pill centered"><i className="fas fa-sun" /> {item.attunement === 'attuned' ? 'Sintonizado' : 'Requer Sintonia'}</li>
          )}
        </ul>
        {/* Sidebar.svelte: portrait, item state, subtype block, offense, and section assignment. */}
        {item.reference && <div className="tidy-item-reference-summary">
          {referencePreparation ?? (item.reference.preparation && <div className="pill tidy-item-reference-pill"><i className="fa-solid fa-book" aria-hidden="true" /> {item.reference.preparation}</div>)}
          {item.reference.sidebar.filter(group => !isSpell || group.title !== 'Seções').map(renderReferenceBlock)}
          {isSpell && item.reference.source && !item.reference.sidebar.some(group => group.rows.some(row => row.label === 'Origem')) && <section className="tidy-spell-source" aria-label="Origem da magia">
            <h4>{item.spellHeader?.sourceItem ? 'Item de origem' : 'Origem'}</h4><ul className="pills stacked"><li className="pill centered">{item.reference.source}</li></ul>
          </section>}
          {item.reference.sidebar.filter(group => isSpell && group.title === 'Seções').map(renderReferenceBlock)}
          {referenceUnlocked && <div className="tidy-item-reference-editor" role="group" aria-label="Edição da referência">{referenceEditor?.controls}</div>}
        </div>}
        <ItemPresentationSidebar item={item} />
        {isSpell && !item.reference && !!item.spellHeader?.baseDamage?.length && renderReferenceBlock({title:'Ataque / Dano',rows:item.spellHeader.baseDamage})}
        <ItemPropertyPills properties={item.properties}/>
      </aside>

      <main ref={contentRef} className={'item-content'+(spellDefinitionLayout?' spell-definition-layout':'')} {...(nativeDefinitionEditor ? { role: 'region', 'aria-label': nativeDefinitionEditor.label } : {})}>
        <SpellDefinitionScroll active={spellDefinitionLayout}>
        {isSpell ? <div className="sheet-header tidy-spell-header">
          <div className="identity-info">{headerIdentity}</div>
          {!nativeUnlocked && !referenceUnlocked && !unlocked && <SpellSchoolEmblem item={item}/>}
        </div> : headerIdentity}
        <div className="item-header-summary">
          <ItemPresentationUses item={item}/>
          {isSpell && item.spellHeader?.uses && <div className="tidy-spell-resources" aria-label="Usos da magia" title={item.spellHeader.uses.recovery}><i className="fas fa-bolt color-text-gold" aria-hidden="true"/><span className="font-data-medium">{item.spellHeader.uses.available ?? '—'}/{item.spellHeader.uses.max}</span><span className="font-label-medium">{item.spellHeader.uses.recovery}</span></div>}
          {isSpell && item.spellHeader?.sharedUses && <div className="tidy-spell-resources" aria-label="Reserva compartilhada" title={item.spellHeader.sharedUses.recovery}><i className="fas fa-bolt color-text-gold" aria-hidden="true"/><span className="font-data-medium">{item.spellHeader.sharedUses.available ?? '—'}/{item.spellHeader.sharedUses.max}</span><span className="font-label-medium">{item.spellHeader.sharedUses.recovery}</span></div>}
          {item.price && (
            <ItemHeaderSummary field="price" label="Valor" onJump={detailsAvailable ? jumpTo : undefined}>
              <i className="fas fa-coins color-text-gold" />
              <span className="font-data-medium">{item.price.value}</span>
              <span className="item-price-denomination font-label-medium color-text-lighter">{item.price.denomination}</span>
            </ItemHeaderSummary>
          )}
          {item.weight !== undefined && (
            <ItemHeaderSummary field="weight" label="Peso" onJump={detailsAvailable ? jumpTo : undefined}>
              <i className="fas fa-weight-hanging color-text-gold" />
              <span className="font-data-medium">{item.weight}</span>
              <span className="font-label-medium color-text-lighter">lb</span>
            </ItemHeaderSummary>
          )}
          {item.quantity !== undefined && (
            <ItemHeaderSummary field="quantity" label="Quantidade" onJump={detailsAvailable ? jumpTo : undefined}>
              <i className="fas fa-boxes-stacked color-text-gold" />
              <span className="font-data-medium">{item.quantity}</span>
            </ItemHeaderSummary>
          )}
        </div>
        {isSpell && <SpellClassList item={item}/>}
          <TidyTabs tabs={tabs} selectedTabId={selectedTab} onTabSelected={id => { setShowDetails(false); setJump(null); setActiveTab(id); onTabChange?.(id); }}
            cssClass="item-tabs" label="Seções do item" tabContext={sheetCtx} showIcons={!item.reference && !isSpell} />
        <hr className="golden-fade" />
        {definitionStatusPanel}
        {!spellDefinitionLayout&&nativeDefinitionEditor?.controls}
        <div className="tidy-tab-contents">
            <TidyPersistentTab active={selectedTab === 'description'} available={tabs.some(tab => tab.id === 'description')}>
              <div {...tabPanelAttributes('description', selectedTab === 'description', 'tidy-tab description')}>
                <div className={`tab-content item-descriptions${item.reference ? ' tidy-item-reference-description' : ''}`}>
                  {descriptionCopyError && <p role="alert">{descriptionCopyError}</p>}
                  {nativeUnlocked && nativeDefinitionEditor?.panels.description != null ? <><div className="flexrow">
                    <span className="flex1" />
                    <DescriptionControls label="Descrição" value={item.description ?? ''} plainText={plainNpcDescription(item.description ?? '')}
                      theme={theme} active={selectedTab==='description'} onError={setDescriptionCopyError}/>
                  </div>{nativeDefinitionEditor.panels.description}</> : <><CollapsibleSheetDescription label="Descrição" editing={unlocked} controls={<>
                        {shareDescription && !unlocked && <button type="button" className="button button-borderless button-icon-only" title="Enviar descrição visível ao chat (usa o texto alternativo quando definido)" aria-label="Compartilhar descrição no chat" disabled={sharing || selectedTab !== 'description'} onClick={() => { void share(); }}><i className="fas fa-comment" aria-hidden="true"/></button>}
                        <DescriptionControls label="Descrição" value={item.description ?? ''} plainText={plainNpcDescription(item.description ?? '')} theme={theme} active={selectedTab === 'description'} onError={setDescriptionCopyError}
                          onEdit={(canEdit && onChange && !unlocked) || (nativeDefinitionEditor && !nativeUnlocked) ? () => setUnlocked(true) : undefined} />
                      </>}>
                    {unlocked && onChange ? (
                      <SheetProseEditor aria-label="Descrição" rows={8} className="item-description-editor" value={item.description ?? ''} onValueChange={description => onChange({ description })}/>
                    ) : (
                      <div className="font-default-longform color-text-default" style={{ whiteSpace: 'pre-wrap' }}>
                        {item.reference || rollDescription
                          ? <ItemReferenceDescription key={item.id} lineParagraphs={isSpell} text={item.description ?? ''} conditions={item.reference?.conditionReferences} rollDescription={rollDescription} rollMarkers={rollMarkers} />
                          : item.description?.trim() ? <EnrichedNpcDescription value={item.description} lineParagraphs={isSpell}/> : 'Sem descrição cadastrada.'}
                      </div>
                    )}
                  </CollapsibleSheetDescription>

                  {(unlocked || (item.unidentifiedDescription && item.unidentifiedDescription.trim() !== '')) && (
                    <CollapsibleSheetDescription label="Descrição Não-Identificada" defaultOpen={false} editing={unlocked} controls={<>
                        <DescriptionControls label="Descrição Não-Identificada" value={item.unidentifiedDescription ?? ''} plainText={plainNpcDescription(item.unidentifiedDescription ?? '')} theme={theme} active={selectedTab === 'description'} onError={setDescriptionCopyError}
                          onEdit={canEdit && onChange && !unlocked ? () => setUnlocked(true) : undefined} />
                      </>}>
                      {unlocked && onChange ? (
                        <SheetProseEditor aria-label="Descrição Não-Identificada" rows={3} className="item-description-editor" value={item.unidentifiedDescription ?? ''} onValueChange={unidentifiedDescription => onChange({ unidentifiedDescription })}/>
                      ) : (
                        <div className="font-default-longform color-text-lighter" style={{ whiteSpace: 'pre-wrap' }}>
                          {item.unidentifiedDescription && <EnrichedNpcDescription value={item.unidentifiedDescription}/>}
                        </div>
                      )}
                    </CollapsibleSheetDescription>
                  )}

                  {(unlocked || (item.chatDescription && item.chatDescription.trim() !== '')) && (
                    <CollapsibleSheetDescription label="Descrição de Chat" defaultOpen={false} editing={unlocked} controls={<>
                        <DescriptionControls label="Descrição de Chat" value={item.chatDescription ?? ''} plainText={plainNpcDescription(item.chatDescription ?? '')} theme={theme} active={selectedTab === 'description'} onError={setDescriptionCopyError}
                          onEdit={canEdit && onChange && !unlocked ? () => setUnlocked(true) : undefined} />
                      </>}>
                      {unlocked && onChange ? (
                        <SheetProseEditor aria-label="Descrição de Chat" rows={2} className="item-description-editor" value={item.chatDescription ?? ''} onValueChange={chatDescription => onChange({ chatDescription })}/>
                      ) : (
                        <div className="font-default-longform color-text-lighter" style={{ whiteSpace: 'pre-wrap' }}>
                          {item.chatDescription && <EnrichedNpcDescription value={item.chatDescription} lineParagraphs={isSpell}/>}
                        </div>
                      )}
                    </CollapsibleSheetDescription>
                  )}</>}
                  {instancePanel != null && <div className="tidy5e-embedded-panel">{instancePanel}</div>}
                  {!detailsAvailable && instanceDetails != null && <div className="tidy-owned-details">{instanceDetails}</div>}
                </div>
              </div>
            </TidyPersistentTab>

            <TidyPersistentTab active={selectedTab === 'details'} available={tabs.some(tab => tab.id === 'details')}>
              <div {...tabPanelAttributes('details', selectedTab === 'details', 'tidy-tab details')}>
                <div className="tab-content">
                  {instanceDetails != null && <div className="tidy-owned-details">{instanceDetails}</div>}
                  {nativeUnlocked && nativeDefinitionEditor?.panels.details != null ? nativeDefinitionEditor.panels.details : isSpell && !unlocked ? (nativeDefinitionEditor?.previews?.details ?? definitionPreview?.previews?.details ?? <SpellReferenceDetails item={item}/>) : <><ItemSubtypeDetails
                    subtype={item.subtype}
                    physicalSummary={item}
                    knownOnly={!!nativeDefinitionEditor || !!definitionPreview || instanceDetails != null}
                    details={item.details ?? {}}
                    {...(item.customKind ? { customKind: item.customKind.label } : {})}
                    editable={unlocked && canEdit && onChange !== undefined}
                    onChangeDetail={
                      canEdit && onChange
                        ? (key, val) => {
                            onChange({ details: { ...(item.details ?? {}), [key]: val } });
                          }
                        : undefined
                    }
                  />{nativeDefinitionEditor?.previews?.details ?? definitionPreview?.previews?.details}</>}
                </div>
              </div>
            </TidyPersistentTab>

            <TidyPersistentTab active={selectedTab === 'activities'} available={tabs.some(tab => tab.id === 'activities')}>
              {nativeDefinitionEditor?.panels.activities != null || definitionPreview?.previews?.activities != null ? <div {...tabPanelAttributes('activities', selectedTab === 'activities', 'tidy-tab activities')}><div className="tab-content">
                {nativeUnlocked ? nativeDefinitionEditor?.panels.activities : nativeDefinitionEditor?.previews?.activities ?? definitionPreview?.previews?.activities}
              </div></div> : <ItemActivitiesTab itemId={item.id} entries={item.activities ?? []} effects={item.effects ?? []}
                unlocked={unlocked} theme={theme} onChange={onChange} onUseActivity={onUseActivity}
                renderActivityControls={renderActivityControls} compactSpell={isSpell} />}
            </TidyPersistentTab>

            <TidyPersistentTab active={selectedTab === 'advancement'} available={tabs.some(tab => tab.id === 'advancement')}>
              <div {...tabPanelAttributes('advancement', selectedTab === 'advancement', 'tidy-tab advancement')}>
                <div className="tab-content">
                  {advancementPanel != null && <div className="tidy5e-embedded-panel">{advancementPanel}</div>}
                  {nativeDefinitionEditor?.panels.advancement != null || definitionPreview?.previews?.advancement != null ? nativeUnlocked ? nativeDefinitionEditor?.panels.advancement : nativeDefinitionEditor?.previews?.advancement ?? definitionPreview?.previews?.advancement : <ItemAdvancementTab itemId={item.id} subtype={item.subtype} hitDie={item.details?.hitDie} entries={item.advancements ?? []} unlocked={unlocked} theme={theme} onChange={onChange} />}
                </div>
              </div>
            </TidyPersistentTab>

            <TidyPersistentTab active={selectedTab === 'effects'} available={tabs.some(tab => tab.id === 'effects')}>
              <div {...tabPanelAttributes('effects', selectedTab === 'effects', 'tidy-tab effects')}>
                <div className="tab-content">
                  {(nativeUnlocked ? nativeDefinitionEditor?.panels.effects : nativeDefinitionEditor?.previews?.effects ?? definitionPreview?.previews?.effects) ?? <ItemEffectsTab item={item} unlocked={unlocked && !isSpell} theme={theme} onChange={onChange} />}
                </div>
              </div>
            </TidyPersistentTab>

            {availableCustomTabs.map(tab => (
              <TidyPersistentTab key={tab.id} active={selectedTab === tab.id}>
              <div {...tabPanelAttributes(tab.id, selectedTab === tab.id)} aria-label={tab.title}>
                <div className="tab-content">
                  <SafeExtension id={tab.id} lifetimeKey={tab.lifetimeKey} onVisible={tab.onVisible} render={tab.render} context={sheetCtx} />
                </div>
              </div>
              </TidyPersistentTab>
            ))}
        </div>
        </SpellDefinitionScroll>
        {spellDefinitionLayout&&nativeDefinitionEditor?.controls}
      </main>
    </SheetWindow>
  );
}

/** A native spell retains its scrolling sheet, with explicit save controls in
 * a separate footer. Other sheet types retain the existing scroll frame. */
function SpellDefinitionScroll({active,children}:{active:boolean;children:ReactNode}) {
  return active ? <div className="spell-definition-scroll">{children}</div> : <>{children}</>;
}

/** Header facts are navigable only when the authorized details tab exists. */
function ItemHeaderSummary({ field, label, onJump, children }: {
  field: 'price' | 'weight' | 'quantity'; label: string; onJump: ((field: 'price' | 'weight' | 'quantity') => void) | undefined; children: ReactNode;
}) {
  const className = 'item-' + field;
  return onJump ? <button type="button" className={className + ' unbutton tidy-item-header-link'} title={'Ver ' + label.toLowerCase() + ' nos detalhes'}
    aria-label={'Ver ' + label.toLowerCase() + ' nos detalhes'} onClick={() => onJump(field)}>{children}</button>
    : <div className={className} title={label}>{children}</div>;
}
