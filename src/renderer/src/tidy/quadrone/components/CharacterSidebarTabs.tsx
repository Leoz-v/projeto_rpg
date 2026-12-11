import { TooltipButton } from '../tooltips/TooltipButton';
import { useEffect, useId, useRef, useState } from 'react';
import type { TidySidebarTabId } from '../types';
import { useTidySetting, useTidySettingsStore } from '../settings/store';
import { DEFAULT_SIDEBAR_TABS, isSidebarTabId, normalizeSidebarTabs, sidebarSnapshot, saveSidebarPreferences } from '../settings/sidebar-preferences';
export { normalizeSidebarTabs } from '../settings/sidebar-preferences';

export const SIDEBAR_TABS: ReadonlyArray<{ id: TidySidebarTabId; title: string; iconClass: string }> = [
  { id: 'favorites', title: 'Favoritos', iconClass: 'fa-solid fa-star' },
  { id: 'skills-and-traits', title: 'Perícias e Traços', iconClass: 'fa-solid fa-briefcase' },
  { id: 'skills', title: 'Perícias', iconClass: 'fa-solid fa-briefcase' },
  { id: 'traits', title: 'Traços', iconClass: 'fa-solid fa-user-tag' },
];

/** Preserve the selected sidebar tab across sheet reopenings. Configured tabs
 * are per actor and viewer; no unsupported Foundry document flags are written. */
export function useCharacterSidebarTabs(characterId: string) {
  const store = useTidySettingsStore();
  const [config] = useTidySetting('characterSidebarTabs');
  const [selection] = useTidySetting('characterSidebarSelection');
  const ids = normalizeSidebarTabs(Object.hasOwn(config, characterId) ? config[characterId] : undefined);
  const saved = Object.hasOwn(selection, characterId) ? selection[characterId] : undefined;
  const selectedTabId = isSidebarTabId(saved) && ids.includes(saved) ? saved : ids[0]!;
  const tabs = ids.flatMap(id => SIDEBAR_TABS.filter(tab => tab.id === id));
  const select = (id: string) => {
    if (!isSidebarTabId(id) || !ids.includes(id)) return;
    store.set('characterSidebarSelection', { ...store.get('characterSidebarSelection'), [characterId]: id });
  };
  const snapshot=sidebarSnapshot({characterSidebarTabs:config,characterSidebarSelection:selection},characterId);
  const configure=(next:readonly TidySidebarTabId[],expected=snapshot,reset=false)=>saveSidebarPreferences(store,characterId,expected,next,reset);
  return { tabs, ids, selectedTabId, select, configure, snapshot };
}

/** Foundry's sidebar tab settings action mapped onto the existing local
 * settings store. The dialog edits an ordered draft, not actor rules data. */
export function CharacterSidebarConfiguration({ ids, snapshot, onSave, visible = true }: {
  ids: readonly TidySidebarTabId[];
  snapshot?:string;
  onSave: (ids: readonly TidySidebarTabId[],expected?:string,reset?:boolean) => boolean|void;
  visible?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [draft, setDraft] = useState<TidySidebarTabId[]>([]);
  const [baseline,setBaseline]=useState(snapshot);
  const [resetPending,setResetPending]=useState(false);
  const [error,setError]=useState('');
  const reload=()=>{setDraft([...ids]);setBaseline(snapshot);setResetPending(false);setError('');};
  useEffect(() => {
    const node = dialog.current;
    if (!visible) node?.close();
    return () => node?.close();
  }, [visible]);
  const open = () => {
    if (!visible) return;
    reload();
    if (!dialog.current?.open) dialog.current?.showModal();
  };
  const move = (index: number, delta: number) => {
    setDraft(previous => {
      const next = [...previous];
      const to = index + delta;
      if (to < 0 || to >= next.length) return previous;
      const entry = next.splice(index, 1)[0];
      if (entry === undefined) return previous;
      next.splice(to, 0, entry);
      return next;
    });
  };
  return <>
    <TooltipButton type="button" className="flexshrink button button-borderless button-icon-only button-config"
      disabled={!visible} data-action="openSidebarTabConfiguration" title="Configurar abas da barra lateral"
      aria-label="Configurar abas da barra lateral" aria-haspopup="dialog" onClick={open}>
      <i className="fas fa-cog" aria-hidden="true" />
    </TooltipButton>
    <dialog ref={dialog} className="tidy-sidebar-config" aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); event.stopPropagation(); dialog.current?.close(); }}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dialog.current?.close(); }
      }}>
      <h2 id={titleId}>Abas da barra lateral</h2>
      <div className="flexcol">
        {SIDEBAR_TABS.map(tab => (
          <label key={tab.id} className="flexrow">
            <input type="checkbox" checked={draft.includes(tab.id)}
              onChange={event => setDraft(previous => event.target.checked ? [...previous, tab.id] : previous.filter(id => id !== tab.id))} />
            <span>{tab.title}</span>
          </label>
        ))}
        <h3>Ordem das abas</h3>
        {draft.map((id, index) => (
          <div className="flexrow" key={id}>
            <span className="flex1">{SIDEBAR_TABS.find(tab => tab.id === id)?.title}</span>
            <TooltipButton type="button" className="button button-borderless button-icon-only" disabled={index === 0}
              aria-label="Mover para cima" onClick={() => move(index, -1)}><i className="fas fa-arrow-up" aria-hidden="true" /></TooltipButton>
            <TooltipButton type="button" className="button button-borderless button-icon-only" disabled={index === draft.length - 1}
              aria-label="Mover para baixo" onClick={() => move(index, 1)}><i className="fas fa-arrow-down" aria-hidden="true" /></TooltipButton>
          </div>
        ))}
        <div className="flexrow">
          <button type="button" className="button button-secondary" onClick={() => {setDraft([...DEFAULT_SIDEBAR_TABS]);setResetPending(true);setError('');}}>Restaurar padrão</button>
          <button type="button" className="button button-secondary" onClick={reload}>Desfazer</button>
          <button type="button" className="button button-secondary" onClick={() => dialog.current?.close()}>Cancelar</button>
          <button type="button" className="button button-primary" disabled={!draft.length}
            onClick={() => {
              if(!visible||!draft.length)return;
              if(snapshot!==baseline||onSave(draft,baseline,resetPending&&JSON.stringify(draft)===JSON.stringify(DEFAULT_SIDEBAR_TABS))===false){setError('A configuração mudou. Desfaça para carregar a versão atual.');return;}
              dialog.current?.close();
            }}>Salvar</button>
        </div>
        {error&&<p role="alert">{error}</p>}
      </div>
    </dialog>
  </>;
}
