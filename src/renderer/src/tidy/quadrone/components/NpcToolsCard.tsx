import { type MouseEvent, useEffect, useRef, useState } from 'react';
import { ABILITIES, type Creature } from 'rules-engine/schemas';
import { monsterToolBreakdown } from 'rules-engine/math';
import type { NpcToolDefinition, NpcToolEntry } from '../../../../../shared/ipc';
import type { Ability, DeclaredRollMode, NpcRollPreview, ToolCheckTarget } from '../host-api';
import type { TidyTheme } from '../types';
import { ABILITY_LABEL, signed } from '../labels';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { buildSkillRollContextMenu } from '../context-menu/builders';
import { useTidySetting } from '../settings/store';
import { findNpcRollPreview, npcRollTooltip, NpcRollIndicator } from './NpcRollDetails';
import { ToolCheckDialog } from './ToolCheckDialog';

export type LoadNpcToolCatalog = (query: string) => Promise<NpcToolDefinition[]>;
type Training = NonNullable<Creature['toolTraining']>[number];
const training = {
  0: { icon: 'fa-regular fa-circle', label: 'Sem proficiência', next: 0.5 },
  0.5: { icon: 'fa-solid fa-circle-half-stroke', label: 'Meia proficiência', next: 1 },
  1: { icon: 'fa-solid fa-circle', label: 'Proficiente', next: 2 },
  2: { icon: 'fa-solid fa-star', label: 'Especialização', next: 0 },
} as const;

export function npcDraftToolRows(draft: Creature, original: readonly NpcToolEntry[], added: readonly NpcToolDefinition[]): NpcToolEntry[] {
  const definitions = new Map<string, NpcToolDefinition>([...original, ...added].map(item => [item.id, item]));
  const held = new Set(original.filter(row => row.held).map(row => row.id));
  const ids = new Set([...held, ...(draft.toolTraining ?? []).map(row => row.toolId)]);
  return [...ids].flatMap(id => {
    const item = definitions.get(id);
    if (!item) return [];
    const check = monsterToolBreakdown(draft, item);
    return [{ ...item, held: held.has(id), checkAbility: check.ability, proficiency: check.toolProficiency, bonus: check.total }];
  }).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

/** Tidy ToolsCard: draft-only training, contextual checks resolved exclusively by Host. */
export function NpcToolsCard({ entries, draft, visible, theme, canRoll, previews, loadCatalog, onRoll, onInspect }: {
  entries: readonly NpcToolEntry[];
  draft?: { value: Creature; change: (value: Creature) => void; disabled: boolean };
  visible: boolean;
  theme: TidyTheme;
  canRoll: boolean;
  previews?: readonly NpcRollPreview[];
  loadCatalog?: LoadNpcToolCatalog;
  onRoll: (target: ToolCheckTarget, name: string, mode: DeclaredRollMode) => void;
  onInspect: (target: ToolCheckTarget) => void;
}) {
  const [added, setAdded] = useState<readonly NpcToolDefinition[]>([]);
  const [configure, setConfigure] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ query: string; items: NpcToolDefinition[] }>();
  const [error, setError] = useState<string>();
  const [rollToolId, setRollToolId] = useState<string>();
  const dialog = useRef<HTMLDialogElement>(null);
  const [menusEnabled] = useTidySetting('useContextMenu');
  const { openMenu, closeMenu } = useTidyContextMenu();
  const editable = !!draft && !draft.disabled && visible;
  const rows = draft ? npcDraftToolRows(draft.value, entries, added) : entries;
  const available = canRoll && visible && !draft;
  const latest = useRef({ available, rows, previews });
  latest.current = { available, rows, previews };
  const currentRoll = (id: string) => {
    const now = latest.current;
    return now.available && now.previews?.some(row => row.target.kind === 'tool' && row.target.toolId === id)
      ? now.rows.find(row => row.id === id) : undefined;
  };
  useEffect(() => {
    if (!editable) setConfigure(false);
    const node = dialog.current;
    if (configure && editable && node && !node.open) node.showModal();
    else if ((!configure || !editable) && node?.open) node.close();
  }, [configure, editable]);
  useEffect(() => {
    const node = dialog.current;
    return () => { node?.close(); };
  }, []);
  useEffect(() => {
    if (!configure || !editable || !loadCatalog) return;
    let active = true;
    const timer = setTimeout(() => {
      void loadCatalog(query).then(items => {
        if (active) { setResults({ query, items }); setError(undefined); }
      }, () => { if (active) { setResults({ query, items: [] }); setError('Catálogo de ferramentas indisponível.'); } });
    }, 150);
    return () => { active = false; clearTimeout(timer); };
  }, [configure, editable, loadCatalog, query]);
  useEffect(() => {
    if (!available) setRollToolId(undefined);
  }, [available]);
  const selected = rollToolId ? currentRoll(rollToolId) : undefined;
  const update = (id: string, replacement?: Training) => {
    if (!draft || !editable) return;
    const other = (draft.value.toolTraining ?? []).filter(row => row.toolId !== id);
    const next = { ...draft.value };
    if (replacement && other.length >= 100) return;
    if (replacement) other.push(replacement);
    if (other.length) next.toolTraining = other;
    else delete next.toolTraining;
    draft.change(next);
  };
  const changeTraining = (row: NpcToolEntry, proficiency: Training['proficiency'], ability = row.checkAbility) => {
    update(row.id, { toolId: row.id, proficiency, ...(ability === row.ability ? {} : { ability }) });
  };
  const roll = (target: ToolCheckTarget, mode: DeclaredRollMode) => {
    const row = currentRoll(target.toolId);
    if (row) onRoll(target, row.name, mode);
  };
  if (!draft && !rows.length) return null;
  return <div className="tools card" data-npc-tools>
    <div className="use-ability-header flexrow">
      <button type="button" className={'button button-borderless skill-expand-button' + (draft ? '' : ' view-only')}
        disabled={!editable || !loadCatalog} aria-label="Configurar ferramentas do NPC" onClick={() => { setQuery(''); setConfigure(true); }}>
        <i className="fa-solid fa-hammer" aria-hidden="true" /><h3 className="font-label-medium">Ferramentas {draft && <i className="fa-solid fa-gear button-config" aria-hidden="true" />}</h3>
        <span className="modifier-label color-text-lightest font-default-medium">Mod.</span>
      </button>
    </div>
    {rows.length > 0 ? <ul className="tool-list unlist use-ability-list">
      {rows.map(row => {
        const state = training[row.proficiency];
        const target: ToolCheckTarget = { kind: 'tool', toolId: row.id };
        const preview = findNpcRollPreview(previews, target);
        const allowed = !!currentRoll(row.id);
        const title = npcRollTooltip(preview, row.utilize);
        const menu = (event: MouseEvent) => {
          if (!menusEnabled || !allowed) return;
          const items = buildSkillRollContextMenu({ label: row.name, canRoll: allowed,
            onRollNormal: () => roll(target, 'normal'), onRollAdvantage: () => roll(target, 'advantage'),
            onRollDisadvantage: () => roll(target, 'disadvantage'), onInspect: () => { if (currentRoll(row.id)) onInspect(target); } });
          items.push({ id: 'tool-configure-roll', label: 'Configurar teste de ferramenta', icon: 'fas fa-cog', group: 'roll',
            onSelect: () => { if (currentRoll(row.id)) setRollToolId(row.id); } });
          openMenu(event, items, theme);
        };
        return <li key={row.id} className="aux-config" data-key={row.id} data-tooltip-direction="RIGHT">
          {draft ? <button type="button" disabled={!editable} className="button button-borderless button-icon-only proficiency" data-proficiency={row.proficiency}
            title={state.label} aria-label={row.name + ': ' + state.label} onClick={() => changeTraining(row, state.next)}><i className={state.icon} aria-hidden="true" /></button>
            : <span className="proficiency color-text-lighter" role="img" aria-label={row.name + ': ' + state.label} title={state.label}><i className={state.icon} aria-hidden="true" /></span>}
          {draft ? <select className="skill-ability" aria-label={'Atributo: ' + row.name} value={row.checkAbility} disabled={!editable}
            onChange={event => changeTraining(row, row.proficiency, event.target.value as Ability)}>{ABILITIES.map(ability => <option key={ability} value={ability}>{ABILITY_LABEL[ability].short}</option>)}</select>
            : <span className="skill-ability font-label-medium color-text-gold-emphasis" title={ABILITY_LABEL[row.checkAbility].long}>{ABILITY_LABEL[row.checkAbility].short}</span>}
          {draft ? <span className="use-ability-roll-button" title={row.utilize}>{row.name}</span>
            : <button type="button" className="button button-borderless use-ability-roll-button" data-tidy-sheet-part="tool-roller" disabled={!allowed}
              aria-label={'Rolar ' + row.name} title={title} onClick={() => roll(target, 'normal')} onContextMenu={menu}>{row.name} <NpcRollIndicator preview={preview} base={row.bonus} /></button>}
          <span className="modifier color-text-lighter" title={title} onContextMenu={menu}>{signed(preview?.modifier ?? row.bonus)}</span>
          {draft ? <button type="button" className="button button-borderless button-icon-only" disabled={!editable || !draft.value.toolTraining?.some(item => item.toolId === row.id)}
            aria-label={'Remover treinamento: ' + row.name} onClick={() => update(row.id)}><i className="fa-solid fa-trash" aria-hidden="true" /></button>
            : <button type="button" className="button button-borderless button-icon-only" disabled={!allowed} aria-label={'Configurar teste: ' + row.name}
              onClick={() => { closeMenu(); if (currentRoll(row.id)) setRollToolId(row.id); }}><i className="fa-solid fa-gear" aria-hidden="true" /></button>}
        </li>;
      })}
    </ul> : <div className="tools-empty">Nenhuma ferramenta conhecida.</div>}
    {draft && <dialog ref={dialog} className="tidy-sidebar-config npc-trait-config" aria-label="Configurar ferramentas do NPC"
      onCancel={event => { event.preventDefault(); event.stopPropagation(); setConfigure(false); }} onClose={() => setConfigure(false)}>
      <h2>Configurar ferramentas do NPC</h2>
      <p className="hint">O treinamento altera o rascunho do bloco, não o inventário.</p>
      <input type="search" aria-label="Buscar ferramenta" value={query} onChange={event => setQuery(event.target.value)} placeholder="Buscar no compêndio" />
      {error && <p role="alert">{error}</p>}
      <ul className="unlist">{results?.query === query && results.items.map(item => <li key={item.id} className="flexrow">
        <span className="flex1">{item.name}</span>
        <button type="button" className="button" disabled={!editable || (draft.value.toolTraining?.length ?? 0) >= 100 || draft.value.toolTraining?.some(row => row.toolId === item.id)}
          aria-label={'Adicionar treinamento: ' + item.name} onClick={() => {
            setAdded(previous => [...previous.filter(row => row.id !== item.id), item]);
            update(item.id, { toolId: item.id, proficiency: 1 });
          }}><i className="fa-solid fa-plus" aria-hidden="true" /></button>
      </li>)}</ul>
      <button type="button" className="button button-primary" onClick={() => setConfigure(false)}>Concluir</button>
    </dialog>}
    {selected && <ToolCheckDialog key={selected.id} tool={{ toolId: selected.id, name: selected.name, ability: selected.checkAbility, utilize: selected.utilize }}
      roller={{ roll: target => { if (target.kind === 'tool') roll(target, 'normal'); },
        rollWithMode: (target, mode) => { if (target.kind === 'tool') roll(target, mode); } }} onClose={() => setRollToolId(undefined)} />}
  </div>;
}
