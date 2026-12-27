import { confirmAction } from '../../../store/confirm';
import {GlobalSectionsEditor} from './GlobalSectionsEditor';
import { exportVisualPreferences, importVisualPreferences } from '../settings/visual-preferences';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChooseMultipleDialog, ChooseOneDialog } from './ChoiceDialogs';
import { SpecialTraitsEditor, SpellSourceAssignmentsEditor, HomebrewSettingsEditor } from './ActorSettingsEditors';
import type { TidyCharacterContext } from '../types';
import { tidy5eProjetoRpgApi, useTidyExtensions, type ProjetoRpgTidyApi } from '../ProjetoRpgTidyApi';
import { TabConfigurationEditor, HeaderControlConfigurationEditor, SidebarPreferencesEditor, WorldSheetConfiguration, settingsTabsFor } from './SettingsEditors';
import type { ConfigurableControl, ConfigurableTab } from '../settings/sheet-configuration';
import { ThemeSettingsEditor, WorldThemeEditor, validThemeDraft } from './ThemeSettingsEditor';
import { validateThemeSettings } from '../theme/validation';
import type { SyncedSheetPreferences, SyncedSheetPreferenceRecord } from '../host-api';
import { TidyToggle } from '../components/QuadronePrimitives';
import { TidyContextMenuProvider, useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { buildWorldThemeContextMenu } from '../context-menu/builders';
import { DEFAULT_TIDY_SETTINGS, TidySettingsScope, useTidySettings, useTidySettingsStore } from '../settings/store';
import { type PersistenceScope } from '../persistence-scope';
import { TidyThemeEngine, tidyThemeEngine } from '../theme/engine';
import { ThemeImportService } from '../theme/import-service';
import { parseSheetThemeChoices, sheetThemePresetChoices, makeSheetThemeExport } from '../theme/sheet-theme-workflows';
import type { ThemeDocumentTarget, ThemeSettings, WorldThemeSetting } from '../theme/types';
import { DocumentSheetDialog } from './Dialogs';

/**
 * 1-to-1 React port of `TidySheetSettingsQuadroneApplication.svelte.ts` —
 * per-sheet Theme 3.0 customization (accent color with APCA contrast check,
 * header background, portrait shape, rarity & spellcasting colors).
 */
export interface TidySheetSettingsDialogProps {
  doc: ThemeDocumentTarget;
  sheetTitle: string;
  onClose: () => void;
  api?: ProjetoRpgTidyApi;
  tabs?: readonly ConfigurableTab[];
  controls?: readonly ConfigurableControl[];
  characterContext?: TidyCharacterContext;
  initialPane?: 'theme' | 'traits';
}
export function TidySheetSettingsDialog(props: TidySheetSettingsDialogProps) {
  return props.doc.scope ? <TidySettingsScope scope={props.doc.scope}><ScopedSheetSettingsDialog {...props}/></TidySettingsScope> : <ScopedSheetSettingsDialog {...props}/>;
}
function ScopedSheetSettingsDialog(props: TidySheetSettingsDialogProps) {
  const { scope } = useTidySettingsStore();
  const doc = { ...props.doc, scope: props.doc.scope ?? scope };
  return <SheetSettingsInstance key={JSON.stringify([doc.scope?.campaignId, doc.scope?.playerId,doc.documentName,doc.type,doc.id])} {...props} doc={doc} />;
}

function SheetSettingsInstance({ doc,sheetTitle,onClose,api=tidy5eProjetoRpgApi,tabs,controls,characterContext,initialPane = 'theme' }: TidySheetSettingsDialogProps) {
  useTidyExtensions(api);
  const [draft,setDraft]=useState<Partial<ThemeSettings>>(()=>tidyThemeEngine.getRawSheetThemeSettings(doc.id,doc.scope));
  const [pane,setPane]=useState<'theme'|'tabs'|'header'|'sidebar'|'traits'|'spells'>(initialPane === 'traits' && characterContext?.character.id === doc.id && doc.type === 'character' ? 'traits' : 'theme');
  const [error,setError]=useState('');
  const settings=useTidySettings();
  const [themeChoice,setThemeChoice]=useState<{kind:'preset'|'import';options:ReturnType<typeof sheetThemePresetChoices>} | null>(null);
  const fileInput=useRef<HTMLInputElement>(null);
  const generation=useRef(0);
  const currentPane=useRef(pane);
  currentPane.current=pane;
  useEffect(()=>()=>{generation.current++;},[]);
  const invalidateImport=()=>{generation.current++;setThemeChoice(null);};
  const changeDraft=(next:Partial<ThemeSettings>)=>{invalidateImport();setDraft(next);setError('');};
  const readThemeFile=async(file:File)=>{
    invalidateImport();const request=generation.current;setError('');
    try {
      const raw=await file.text();
      if(request!==generation.current||currentPane.current!=='theme')return;
      const options=parseSheetThemeChoices(raw,file.name);
      if(!options.length){setError('Arquivo de tema inválido.');return;}
      if(options.length===1)changeDraft(options[0]!.value.settings);
      else setThemeChoice({kind:'import',options});
    }catch{if(request===generation.current&&currentPane.current==='theme')setError('Não foi possível ler o arquivo.');}
  };
  const defaults=tidyThemeEngine.getSheetThemeSettings({doc,settingsOverride:{},inheritEmbedded:settings.applyThemeToEmbeddedDocuments});
  const target={ documentName:doc.documentName??'Actor',type:doc.type??'character',id:doc.id };
  const choices=tabs??settingsTabsFor(target,api);
  const actor=target.documentName==='Actor'&&target.type==='character'&&characterContext?.character.id===doc.id ? characterContext : undefined;
  const panes: {id:typeof pane;title:string;icon:string}[]=[
    {id:'theme',title:'Tema',icon:'fa-palette'},
    ...(choices.length?[{id:'tabs' as const,title:'Abas',icon:'fa-list'}]:[]),
    {id:'header',title:'Cabeçalho',icon:'fa-ellipsis'},
    ...(target.type==='character'?[{id:'sidebar' as const,title:'Barra lateral',icon:'fa-list-ul'}]:[]),
    ...(actor?[{id:'traits' as const,title:'Traços especiais',icon:'fa-user-tag'},{id:'spells' as const,title:'Fontes das magias',icon:'fa-wand-sparkles'}]:[]),
  ];
  const save=()=>{
    if(!validThemeDraft(draft)){setError('Revise as cores e os caminhos de imagens.');return;}
    if(!Object.keys(draft).length)tidyThemeEngine.clearSheetThemeSettings(doc);
    else tidyThemeEngine.saveSheetThemeSettings(doc,validateThemeSettings(draft),settings.applyThemeToEmbeddedDocuments);
    invalidateImport();onClose();
  };
  return <DocumentSheetDialog dialogClass="tidy-sheet-settings" title="Configurações da Ficha" subtitle={sheetTitle} iconClass="fas fa-palette"
    confirmLabel={pane==='theme'?'Salvar Tema':undefined} onConfirm={pane==='theme'?save:undefined} onClose={()=>{invalidateImport();onClose();}}>
    <div className="tidy-sheet-settings settings-layout">
      <nav className="settings-nav" aria-label="Configurações da ficha"><div className="nav-group"><h3 className="nav-group-header">Ficha</h3><div className="nav-tab-list">
        {panes.map(p=><button type="button" key={p.id} className={`button nav-tab icon-start${pane===p.id?' active':''}`} aria-pressed={pane===p.id} onClick={()=>{if(p.id!==pane)invalidateImport();setPane(p.id);}}><i className={'fas '+p.icon+' nav-tab-icon'} aria-hidden="true" /><span className="nav-tab-title">{p.title}</span></button>)}
      </div></div></nav>
      <section className="settings-pane">
        {pane==='theme'&&<div className="dialog-content-container flexcol" role="region" aria-label="Tema da ficha"
          onDragOver={event=>{if(Array.from(event.dataTransfer.types).includes('Files'))event.preventDefault();}}
          onDrop={event=>{
            const files=event.dataTransfer.files;
            if(!files.length)return;
            event.preventDefault();event.stopPropagation();
            if(files.length===1&&/\.tidy5e-themes?$/i.test(files[0]!.name.trim()))void readThemeFile(files[0]!);
          }}>
          <div className="flexrow flexgap-1">
            <h2>Tema</h2>
            <button type="button" className="button flexshrink" onClick={()=>{
              invalidateImport();const options=sheetThemePresetChoices(tidyThemeEngine.getWorldThemes(doc.scope));
              if(!options.length){setError('Nenhum tema predefinido disponível.');return;}
              setError('');setThemeChoice({kind:'preset',options});
            }}><i className="fa-solid fa-sliders" aria-hidden="true" /> Aplicar predefinição</button>
            <button type="button" className="button flexshrink" onClick={()=>fileInput.current?.click()}><i className="fa-solid fa-file-import" aria-hidden="true" /> Importar</button>
            <input ref={fileInput} className="theme-import-input hidden" type="file" accept=".tidy5e-theme,.tidy5e-themes,.json" onChange={event=>{
              const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void readThemeFile(file);
            }} />
            <button type="button" className="button flexshrink" onClick={()=>{
              if(!validThemeDraft(draft)){setError('Revise as cores e os caminhos de imagens.');return;}
              ThemeImportService.downloadTheme(makeSheetThemeExport(sheetTitle,draft,crypto.randomUUID()),sheetTitle||'theme');
            }}><i className="fa-solid fa-file-export" aria-hidden="true" /> Exportar</button>
          </div>
          <ThemeSettingsEditor draft={draft} defaults={defaults} onChange={changeDraft} showActor={target.documentName==='Actor'} showItem={target.documentName==='Item'} />
          <button type="button" className="button button-secondary" onClick={()=>changeDraft({})}><i className="fas fa-rotate-left" /> Restaurar aparência herdada</button>
          {error&&<p role="alert">{error}</p>}
        </div>}
        {pane==='tabs'&&<TabConfigurationEditor target={target} tabs={choices}/>}
        {pane==='header'&&<HeaderControlConfigurationEditor target={target} controls={controls??api.getRegisteredHeaderControls()}/>}
        {pane==='sidebar'&&<SidebarPreferencesEditor characterId={doc.id}/>}
        {pane==='traits'&&actor&&<SpecialTraitsEditor ctx={actor}/>}
        {pane==='spells'&&actor&&<SpellSourceAssignmentsEditor ctx={actor}/>}
      </section>
    </div>
    {pane==='theme'&&themeChoice&&typeof document!=='undefined'&&createPortal(<ChooseOneDialog
      key={themeChoice.kind} title={themeChoice.kind==='preset'?'Escolher predefinição':'Importar tema'}
      message={themeChoice.kind==='preset'?'Escolha um tema para aplicar à ficha.':undefined}
      initialTheme={settings.colorScheme} options={themeChoice.options} onClose={()=>setThemeChoice(null)}
      onChoose={theme=>{
        if(currentPane.current!=='theme')return;
        if(themeChoice.kind==='preset'){
          const latest=Object.values(tidyThemeEngine.getWorldThemes(doc.scope)).filter(entry=>entry.id===theme.id);
          if(latest.length!==1){setError('A predefinição mudou. Escolha novamente.');return;}
          changeDraft(latest[0]!.settings);
        }else changeDraft(theme.settings);
      }} />,document.body)}
  </DocumentSheetDialog>;
}

/**
 * 1-to-1 React port of `TidyWorldSettingsQuadroneApplication.svelte.ts` —
 * global user/world settings + Theme 3.0 library management with `.tidy5e-theme` import/export.
 */
interface PreferenceSync {
  record: SyncedSheetPreferenceRecord | null;
  save: (expectedRevision: number, settings: SyncedSheetPreferences) => Promise<string | null>;
}
export interface WorldSettingsProps { onClose: () => void; persistenceScope?: PersistenceScope; preferenceSync?: PreferenceSync; homebrewPanel?: ReactNode; bankedInspirationPanel?: ReactNode }
export function TidyWorldSettingsDialog(props: WorldSettingsProps) {
  return props.persistenceScope
    ? <TidySettingsScope scope={props.persistenceScope}><ScopedWorldSettingsDialog {...props} /></TidySettingsScope>
    : <ScopedWorldSettingsDialog {...props} />;
}

function ScopedWorldSettingsDialog({ onClose, preferenceSync, homebrewPanel, bankedInspirationPanel }: WorldSettingsProps) {
  const { scope } = useTidySettingsStore();
  return <TidyContextMenuProvider key={JSON.stringify([scope?.campaignId, scope?.playerId])}><WorldSettingsInstance onClose={onClose} preferenceSync={preferenceSync} homebrewPanel={homebrewPanel} bankedInspirationPanel={bankedInspirationPanel} /></TidyContextMenuProvider>;
}

function WorldSettingsInstance({ onClose, preferenceSync, homebrewPanel, bankedInspirationPanel }: WorldSettingsProps) {
  const store = useTidySettingsStore();
  const { scope } = store;
  const settings = useTidySettings();
  const [tab, setTab] = useState<'general' | 'themes' | 'sheets' | 'sections' | 'homebrew'>('general');
  const [editingTheme,setEditingTheme]=useState<WorldThemeSetting | null>(null);
  const [themeMessage,setThemeMessage]=useState('');
  const [themeChoice,setThemeChoice]=useState<{kind:'import'|'export';themes:WorldThemeSetting[]} | null>(null);
  const importGeneration=useRef(0);
  const activeTab=useRef(tab);
  activeTab.current=tab;
  useEffect(()=>()=>{importGeneration.current++;},[]);
  useEffect(()=>{if(tab!=='themes'){importGeneration.current++;setThemeChoice(null);}},[tab]);
  const [worldThemes, setWorldThemes] = useState<WorldThemeSetting[]>(() =>
    Object.values(tidyThemeEngine.getWorldThemes(scope)).sort((a, b) => a.sort - b.sort),
  );
  const [newThemeName, setNewThemeName] = useState('');
  const [newThemeAccent, setNewThemeAccent] = useState('#741b2b');
  const { openMenu } = useTidyContextMenu();

  const refreshThemes = (): void => {
    setWorldThemes(Object.values(tidyThemeEngine.getWorldThemes(scope)).sort((a, b) => a.sort - b.sort));
  };

  const importThemes = (imported: readonly WorldThemeSetting[]): void => {
    if (!imported.length || activeTab.current !== 'themes') return;
    const all=tidyThemeEngine.getWorldThemes(scope);
    for(const theme of imported){const id=crypto.randomUUID();all[id]={...theme,id,isWorldDefault:false,sort:Object.keys(all).length};}
    tidyThemeEngine.saveWorldThemes(all,scope);refreshThemes();setThemeMessage(`${imported.length} tema(s) importado(s).`);
  };
  const moveWorldTheme = (id:string, delta:number):void => {
    const all=tidyThemeEngine.getWorldThemes(scope);
    const ordered=Object.values(all).sort((a,b)=>a.sort-b.sort);
    const i=ordered.findIndex(t=>t.id===id),j=i+delta;
    const a=ordered[i],b=ordered[j];if(!a||!b)return;
    ordered[i]=b;ordered[j]=a;
    tidyThemeEngine.saveWorldThemes(Object.fromEntries(ordered.map((t,sort)=>[t.id,{...t,sort}])),scope);
    refreshThemes();
  };
  const addWorldTheme = (): void => {
    const name = newThemeName.trim() || `Tema ${worldThemes.length + 1}`;
    const theme: WorldThemeSetting = {
      id: crypto.randomUUID(),
      name,
      isWorldDefault: worldThemes.length === 0,
      sort: worldThemes.length,
      filterMode: 'basic',
      settings: { accentColor: newThemeAccent },
    };
    setNewThemeName('');
    setEditingTheme(theme);
  };

  return (
    <DocumentSheetDialog
      dialogClass="tidy-sheet-settings"
      title="Configurações Globais Tidy 5e"
      subtitle="Mesa & Preferências"
      iconClass="fas fa-gears"
      onClose={onClose}
    >
      <div className="tidy-sheet-settings settings-layout">
        <nav className="settings-nav" aria-label="Configurações">
          <div className="nav-tab-list">
          <button
            type="button"
            className={`button nav-tab icon-start${tab === 'general' ? ' active' : ''}`}
            aria-pressed={tab === 'general'}
            onClick={() => {
              setTab('general');
            }}
          >
            <i className="fas fa-sliders nav-tab-icon" /><span className="nav-tab-title">Geral</span>
          </button>
          <button
            type="button"
            className={`button nav-tab icon-start${tab === 'themes' ? ' active' : ''}`}
            aria-pressed={tab === 'themes'}
            onClick={() => {
              setTab('themes');
            }}
          >
            <i className="fas fa-palette nav-tab-icon" /><span className="nav-tab-title">Temas da Mesa ({worldThemes.length})</span>
          </button>
          <button type="button" className={`button nav-tab icon-start${tab === 'sheets' ? ' active' : ''}`} aria-pressed={tab === 'sheets'} onClick={()=>setTab('sheets')}><i className="fas fa-list nav-tab-icon" aria-hidden="true" /><span className="nav-tab-title">Configuração das fichas</span></button>
          <button type="button" className={`button nav-tab icon-start${tab === 'sections'?' active':''}`} aria-pressed={tab==='sections'} onClick={()=>setTab('sections')}><i className="fas fa-folder-tree nav-tab-icon" aria-hidden="true"/><span className="nav-tab-title">Seções personalizadas</span></button>
          <button type="button" className={`button nav-tab icon-start${tab === 'homebrew' ? ' active' : ''}`} aria-pressed={tab === 'homebrew'} onClick={()=>setTab('homebrew')}><i className="fas fa-flask nav-tab-icon" aria-hidden="true"/><span className="nav-tab-title">Homebrew</span></button>
          </div>
        </nav>
        <div className="settings-pane">
        {tab==='sheets'&&<WorldSheetConfiguration />}
        {tab==='sections'&&<GlobalSectionsEditor/>}
        {tab==='homebrew'&&<HomebrewSettingsEditor hostPanel={homebrewPanel} bankedInspirationPanel={bankedInspirationPanel}/>}
        {tab === 'general' && (
          <div className="settings-form-section flexcol" style={{ gap: '0.6rem' }}>
            {preferenceSync && <PreferenceSyncPanel sync={preferenceSync} />}
            <TidyToggle
              checked={settings.useContextMenu}
              label="Ativar menus de contexto com botão direito"
              onChange={(v) => {
                store.set('useContextMenu', v);
              }}
            />
            <TidyToggle
              checked={settings.swapAbilityScoreAndBonus}
              label="Inverter posição de Valor e Modificador nos atributos"
              onChange={(v) => {
                store.set('swapAbilityScoreAndBonus', v);
              }}
            />
            <TidyToggle
              checked={settings.applyThemeToEmbeddedDocuments}
              label="Herdar tema da ficha para documentos embutidos (itens/magias)"
              onChange={(v) => {
                store.set('applyThemeToEmbeddedDocuments', v);
              }}
            />
            <TidyToggle
              checked={settings.referenceTooltipCondition}
              label="Exibir tooltips de referência em condições"
              onChange={(v) => {
                store.set('referenceTooltipCondition', v);
              }}
            />
            <TidyToggle
              checked={settings.referenceTooltipCreatureType}
              label="Exibir tooltips de referência em tipos de criatura"
              onChange={(value) => store.set('referenceTooltipCreatureType', value)}
            />
            <TidyToggle
              checked={settings.referenceTooltipFavorite}
              label="Exibir tooltips de referência nos favoritos"
              onChange={(value) => store.set('referenceTooltipFavorite', value)}
            />
            <TidyToggle
              checked={settings.referenceTooltipSkill}
              label="Exibir tooltips de referência em perícias"
              onChange={(value) => store.set('referenceTooltipSkill', value)}
            />
            <TidyToggle
              checked={settings.referenceTooltipTool}
              label="Exibir tooltips de referência em ferramentas"
              onChange={(value) => store.set('referenceTooltipTool', value)}
            />
            <TidyToggle
              checked={settings.referenceTooltipMastery}
              label="Exibir tooltips de referência em maestrias de arma"
              onChange={(value) => store.set('referenceTooltipMastery', value)}
            />
            <TidyToggle
              checked={settings.referenceTooltipProperty}
              label="Exibir tooltips de referência em propriedades de item"
              onChange={(value) => store.set('referenceTooltipProperty', value)}
            />
            <TidyToggle checked={settings.actionListLimitActionsToCantrips}
              label="Limitar magias na aba de Ações a truques"
              onChange={v => { store.set('actionListLimitActionsToCantrips', v); }} />
            <TidyToggle
              checked={settings.actionListIncludeConsumables}
              label="Incluir consumíveis na aba de Ações"
              onChange={(v) => {
                store.set('actionListIncludeConsumables', v);
              }}
            />
            <TidyToggle checked={settings.actionListIncludeMinuteLongSpellsAsActions}
              label="Incluir magias com tempo de conjuração de um minuto ou mais"
              onChange={v=>store.set('actionListIncludeMinuteLongSpellsAsActions',v)} />
            <TidyToggle checked={settings.characterSheetTabAutomaticallyIncludeUsableItems}
              label="Incluir automaticamente itens utilizáveis na aba de Ações"
              onChange={v=>store.set('characterSheetTabAutomaticallyIncludeUsableItems',v)} />
            <p className="hint">O Host não informa uma seleção explícita de itens para Ações. Desativar a inclusão automática oculta os itens utilizáveis dessa aba, sem alterar o inventário.</p>
            <label className="form-group"><span>Organização das abas da ficha</span><select value={settings.characterSheetTabOrganization} onChange={e=>{const value=e.target.value;if(value==='default'||value==='compact')store.set('characterSheetTabOrganization',value);}}><option value="default">Padrão</option><option value="compact">Compacta</option></select></label>
            <label className="form-group"><span>Posição dos controles de atividade</span><select value={settings.inlineActivitiesPosition} onChange={e=>{const value=e.target.value;if(value==='top'||value==='bottom')store.set('inlineActivitiesPosition',value);}}><option value="top">Antes da descrição</option><option value="bottom">Depois da descrição</option></select></label>
            <div style={{ marginTop: '0.5rem' }}>
              <button
                type="button"
                className="button button-secondary button-small"
                onClick={async () => {
                  if(!(await confirmAction({ title: 'Restaurar somente as preferências gerais exibidas?', action: 'Restaurar', danger: true })))return;
                  const defaults=DEFAULT_TIDY_SETTINGS;
                  store.update({
                    useContextMenu:defaults.useContextMenu,swapAbilityScoreAndBonus:defaults.swapAbilityScoreAndBonus,
                    applyThemeToEmbeddedDocuments:defaults.applyThemeToEmbeddedDocuments,
                    characterSheetTabOrganization:defaults.characterSheetTabOrganization,
                    referenceTooltipCondition:defaults.referenceTooltipCondition,
                    referenceTooltipCreatureType:defaults.referenceTooltipCreatureType,
                    referenceTooltipFavorite:defaults.referenceTooltipFavorite,
                    referenceTooltipSkill:defaults.referenceTooltipSkill,
                    referenceTooltipTool:defaults.referenceTooltipTool,
                    referenceTooltipMastery:defaults.referenceTooltipMastery,
                    referenceTooltipProperty:defaults.referenceTooltipProperty,
                    actionListLimitActionsToCantrips:defaults.actionListLimitActionsToCantrips,
                    actionListIncludeConsumables:defaults.actionListIncludeConsumables,
                    actionListIncludeMinuteLongSpellsAsActions:defaults.actionListIncludeMinuteLongSpellsAsActions,
                    characterSheetTabAutomaticallyIncludeUsableItems:defaults.characterSheetTabAutomaticallyIncludeUsableItems,
                    inlineActivitiesPosition:defaults.inlineActivitiesPosition,
                  });
                }}
              >
                <i className="fas fa-rotate-left" /> Restaurar padrões gerais
              </button>
            </div>
          </div>
        )}

        {tab === 'themes' && (editingTheme ? <WorldThemeEditor key={editingTheme.id} theme={editingTheme} defaults={editingTheme.isWorldDefault?TidyThemeEngine.getDefaultThemeSettings():tidyThemeEngine.getWorldTheme(undefined,scope)} onCancel={()=>setEditingTheme(null)} onSave={theme=>{tidyThemeEngine.upsertWorldTheme(theme,scope);refreshThemes();setEditingTheme(null);}} /> : (
          <div className="flexcol" style={{ gap: '0.75rem' }}>
            <div className="settings-form-section flexrow" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
              <input
                type="color"
                value={newThemeAccent}
                onChange={(e) => {
                  setNewThemeAccent(e.target.value);
                }}
                style={{ width: '2.5rem', height: '1.85rem', padding: 0 }}
              />
              <input
                type="text"
                className="flex1"
                placeholder="Nome do novo tema da mesa…"
                value={newThemeName}
                onChange={(e) => {
                  setNewThemeName(e.target.value);
                }}
                
              />
              <button type="button" className="button button-primary button-small" onClick={addWorldTheme}>
                <i className="fas fa-plus" /> Criar Tema
              </button>
              <label className="button button-secondary button-small" style={{ cursor: 'pointer' }}>
                <i className="fas fa-file-import" /> Importar
                <input
                  type="file"
                  accept=".tidy5e-theme,.tidy5e-themes,.json"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    e.currentTarget.value='';
                    const generation=++importGeneration.current;
                    setThemeChoice(null);setThemeMessage('');
                    void file.text().then(raw=>{
                      if(generation!==importGeneration.current || activeTab.current!=='themes')return;
                      const single=ThemeImportService.parseThemeJson(raw,file.name);
                      const imported=single?[single]:ThemeImportService.parseBundleJson(raw);
                      if(!imported.length){setThemeMessage('Arquivo de tema inválido.');return;}
                      if(imported.length===1)importThemes(imported);
                      else setThemeChoice({kind:'import',themes:imported});
                    }).catch(()=>{if(generation===importGeneration.current && activeTab.current==='themes')setThemeMessage('Não foi possível ler o arquivo.');});
                  }}
                />
              </label>
            </div>

            {themeMessage&&<p role="status">{themeMessage}</p>}
            <div className="controls-row"><button type="button" className="button button-secondary" disabled={!worldThemes.length} onClick={()=>{importGeneration.current++;setThemeChoice({kind:'export',themes:worldThemes});}}>Exportar temas</button></div>
            <section className="tidy-table">
              <header className="tidy-table-header-row theme-dark">
                <div className="tidy-table-header-cell header-label-cell primary">
                  <h3>Temas Configurados</h3>
                </div>
              </header>
              <div className="item-table-body">
                {worldThemes.length === 0 ? (
                  <div className="empty-state-container" style={{ padding: '0.75rem' }}>
                    <span className="color-text-lighter font-default-small">
                      Nenhum tema personalizado cadastrado.
                    </span>
                  </div>
                ) : (
                  worldThemes.map((t,index) => (
                    <div
                      key={t.id}
                      className="tidy-table-row flexrow"
                      style={{ padding: '0.4rem 0.65rem', gap: '0.5rem' }}
                      onContextMenu={(e) => {
                        openMenu(
                          e,
                          buildWorldThemeContextMenu({
                            isWorldDefault: t.isWorldDefault,
                            onEdit: () => setEditingTheme(t),
                            onExport: () => {
                              ThemeImportService.downloadTheme(t, t.name || 'theme');
                            },
                            onSetDefault: () => {
                              const all = tidyThemeEngine.getWorldThemes(scope);
                              for (const entry of Object.values(all)) {
                                entry.isWorldDefault = entry.id === t.id;
                              }
                              tidyThemeEngine.saveWorldThemes(all, scope);
                              refreshThemes();
                            },
                            onDelete: () => {
                              tidyThemeEngine.removeWorldTheme(t.id, scope);
                              refreshThemes();
                            },
                          }),
                          settings.colorScheme,
                        );
                      }}
                    >
                      <span
                        style={{
                          width: '1rem',
                          height: '1rem',
                          borderRadius: '50%',
                          background: t.settings.accentColor ?? '#741b2b',
                          border: '1px solid rgba(255,255,255,0.35)',
                        }}
                      />
                      <button type="button" className="button button-borderless font-label-medium flex1" onClick={()=>setEditingTheme(t)}>{t.name}</button>
                      {t.isWorldDefault && (
                        <span className="pill pill-small color-text-gold">Padrão</span>
                      )}
                      <button type="button" className="button button-borderless button-icon-only" aria-label="Mover tema para cima" disabled={index===0} onClick={()=>moveWorldTheme(t.id,-1)}><i className="fas fa-arrow-up" /></button>
                      <button type="button" className="button button-borderless button-icon-only" aria-label="Mover tema para baixo" disabled={index===worldThemes.length-1} onClick={()=>moveWorldTheme(t.id,1)}><i className="fas fa-arrow-down" /></button>
                      <button type="button" className="button button-borderless button-icon-only" aria-label="Duplicar tema" onClick={()=>{const copy={...structuredClone(t),id:crypto.randomUUID(),name:t.name+' (cópia)',isWorldDefault:false,sort:worldThemes.length};setEditingTheme(copy);}}><i className="fas fa-copy" /></button>
                      <button
                        type="button"
                        className="button button-borderless button-icon-only"
                        title="Exportar tema"
                        onClick={() => {
                          ThemeImportService.downloadTheme(t, t.name || 'theme');
                        }}
                      >
                        <i className="fas fa-file-export color-text-lighter" />
                      </button>
                      <button
                        type="button"
                        className="button button-borderless button-icon-only"
                        title="Excluir tema"
                        onClick={() => {
                          tidyThemeEngine.removeWorldTheme(t.id, scope);
                          refreshThemes();
                        }}
                      >
                        <i className="fas fa-trash color-text-lighter" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        ))}
      </div>
      </div>
      {tab==='themes' && themeChoice && typeof document!=='undefined' && createPortal(<ChooseMultipleDialog
        key={themeChoice.kind} title={themeChoice.kind==='import'?'Importar temas':'Exportar temas'}
        message={themeChoice.kind==='import'?'Escolha os temas a importar':'Escolha os temas a exportar'}
        initialTheme={settings.colorScheme}
        options={themeChoice.themes.map((theme,index)=>({id:themeChoice.kind==='import'?String(index):theme.id,label:theme.name,value:theme}))}
        onClose={()=>setThemeChoice(null)}
        onChoose={themes=>{
          if(activeTab.current!=='themes')return;
          if(themeChoice.kind==='import')importThemes(themes);
          else {
            const current=tidyThemeEngine.getWorldThemes(scope);
            const selected=themes.flatMap(theme=>Object.hasOwn(current,theme.id)?[current[theme.id]!]:[]);
            if(selected.length)ThemeImportService.downloadBundle(selected);
          }
        }} />,document.body)}
    </DocumentSheetDialog>
  );
}

function PreferenceSyncPanel({ sync }: { sync: PreferenceSync }) {
  const store = useTidySettingsStore();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const pending = useRef(false);
  const read = (): SyncedSheetPreferences => exportVisualPreferences(store.getSnapshot());
  async function save() {
    if (pending.current || !(await confirmAction({ title: 'Salvar as preferências visuais deste dispositivo na campanha?', action: 'Salvar' }))) return;
    pending.current = true; setBusy(true); setMessage(null);
    try {
      const error = await sync.save(sync.record?.revision ?? 0, read());
      setMessage(error ?? 'Preferências salvas na campanha.');
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
    finally { pending.current = false; setBusy(false); }
  }
  return <section className="settings-form-section flexcol">
    <h4>Preferências entre dispositivos</h4>
    <p>Perfil pessoal desta campanha: tema, menus, organização e tooltips. As alterações locais não são enviadas automaticamente.</p>
    <p>{sync.record ? `Perfil salvo · revisão ${sync.record.revision}` : 'Nenhum perfil salvo.'}</p>
    <div className="flexrow">
      <button type="button" disabled={busy} onClick={() => { void save(); }}>Salvar na campanha</button>
      <button type="button" disabled={busy || !sync.record} onClick={async () => {
        if (!sync.record || !(await confirmAction({ title: 'Substituir as preferências visuais locais pelo perfil salvo?', action: 'Substituir', danger: true }))) return;
        const profile=importVisualPreferences(sync.record.settings);
        if(!profile){setMessage('Perfil de preferências inválido ou incompleto. Nenhuma alteração foi aplicada.');return;}
        store.update(profile);
        setMessage('Preferências carregadas.');
      }}>Carregar perfil</button>
    </div>
    {message && <p role="status">{message}</p>}
  </section>;
}
