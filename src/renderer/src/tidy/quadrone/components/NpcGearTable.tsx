import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Creature } from 'rules-engine/schemas';
import type { CreatureData } from '../host-api';
import type { TidyTheme } from '../types';
import { npcGearRows } from '../sheets/npc-gear';
import { TidyItemRow, TidyItemTable, type ItemColumn, type ItemTableControls } from './TidyItemTable';
import { TooltipButton } from '../tooltips/TooltipButton';
import { TidyMenuButton } from '../context-menu/TidyMenuButton';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { buildItemContextMenu } from '../context-menu/builders';
import { useTidySetting } from '../settings/store';
import { useTabPanelActive } from './TidyPersistentTab';
import { confirmThen } from '../../../store/confirm';

export const NPC_CONTAINER_SECTION = 'inventory:npc:containers';
export const NPC_GEAR_SECTION = 'inventory:npc:gear-reference';
export const NPC_INVENTORY_GROUPS = [
  ['weapon', 'Armas'], ['armor', 'Armaduras & Escudos'], ['magic_item', 'Itens Mágicos'],
  ['tool', 'Ferramentas'], ['gear', 'Equipamentos'], ['other', 'Outros itens'],
] as const;
export const npcInventorySectionKey = (kind: string) => 'inventory:npc:' + kind;
export type NpcInventoryPanelOptions = {
  controls: ItemTableControls; unlocked: boolean; draftDisabled: boolean; theme: TidyTheme; reference: ReactNode;
};
const columns: readonly ItemColumn[] = [{ key: 'quantity', label: 'Qtd.', widthRems: 4, priority: 1 }];

/** A published Gear entry is a reference, never a Host inventory instance. */
export function NpcGearTable({ gear, controls, theme, draft, instanceInventory }: {
  gear: NonNullable<CreatureData['gear']>; controls: ItemTableControls; theme: TidyTheme; instanceInventory: boolean;
  draft?: { value: Creature; change: (next: Creature) => void; disabled: boolean; renderEditor: (index: number) => ReactNode };
}) {
  const active = useTabPanelActive();
  const mutable = !!draft && !draft.disabled && active;
  const [menusEnabled] = useTidySetting('useContextMenu');
  const { openMenu } = useTidyContextMenu();
  const [editing, setEditing] = useState<number>();
  const latest = useRef({ draft, active });
  latest.current = { draft, active };
  useEffect(() => { if (!mutable) setEditing(undefined); }, [mutable]);
  useEffect(() => { latest.current.active = active; return () => { latest.current.active = false; }; }, [active]);
  const rows = npcGearRows(gear, controls.search, controls.sort);
  const selected = editing === undefined ? undefined : gear[editing];
  // Keep the edited row visible even while its name no longer matches the search.
  if (selected && editing !== undefined && !rows.some(row => row.index === editing)) rows.push({ item: selected, index: editing });
  const current = () => latest.current.active && !latest.current.draft?.disabled ? latest.current.draft : undefined;
  const append = (item: Creature['gear'][number]) => {
    const now = current();
    if (!now) return;
    const index = now.value.gear.length;
    now.change({ ...now.value, gear: [...now.value.gear, item] });
    controls.setSearch('');
    if (controls.collapsed.has(NPC_GEAR_SECTION)) controls.toggle(NPC_GEAR_SECTION);
    setEditing(index);
  };
  const remove = (index: number, item: Creature['gear'][number]) => {
    if (current()?.value.gear[index] !== item) return;
    confirmThen({ title: 'Remover ' + item.name + ' do rascunho?', action: 'Remover', danger: true }, () => {
      const now = current();
      if (!now || now.value.gear[index] !== item) return;
      now.change({ ...now.value, gear: now.value.gear.filter((_, i) => i !== index) });
      setEditing(undefined);
    });
  };
  const width = mutable ? (menusEnabled ? 4.5 : 3) : 0;
  return <TidyItemTable sectionKey={NPC_GEAR_SECTION} title={instanceInventory ? 'Equipamento do bloco (referência)' : 'Equipamento do bloco'}
    rows={rows} controls={controls} columns={columns} actionWidthRems={width}
    empty={<p className="npc-edit-empty color-text-lighter">{gear.length ? 'Nenhum equipamento encontrado.' : 'Nenhum equipamento listado no bloco.'}</p>}
    headerActions={mutable && <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label="Adicionar referência de equipamento"
      onClick={() => append({ name: 'Novo equipamento', quantity: 1 })}><i className="fas fa-plus" aria-hidden="true" /></TooltipButton>}
    renderRow={({ item, index }, visible) => {
      const open = mutable && editing === index;
      const liveItem = draft?.value.gear[index];
      const edit = () => { if (current()?.value.gear[index] === liveItem) setEditing(index); };
      const menu = mutable && menusEnabled && liveItem ? (event: Parameters<typeof openMenu>[0]) => openMenu(event,
        buildItemContextMenu({ canEdit: true, onEdit: edit, onDuplicate: () => {
          if (current()?.value.gear[index] === liveItem) append({ ...liveItem });
        }, onDelete: () => remove(index, liveItem) }), theme) : undefined;
      return <TidyItemRow key={index} id={'gear-reference-' + String(index)} kind="gear" name={item.name} icon="gear"
        expanded={open} onExpand={mutable ? () => { if (open) setEditing(undefined); else edit(); } : undefined}
        iconExpands={false} columns={visible} onContextMenu={menu} cell={() => <span>x {item.quantity ?? 1}</span>}
        actionWidthRems={width} actions={mutable && liveItem && <>
          <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label={'Editar referência: ' + item.name} onClick={edit}><i className="fas fa-pen-to-square" /></TooltipButton>
          <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label={'Remover referência: ' + item.name} onClick={() => remove(index, liveItem)}><i className="fas fa-trash" /></TooltipButton>
          {menu && <TidyMenuButton tooltip className="button button-borderless button-icon-only" aria-label={'Opções de referência: ' + item.name} onClick={menu}><i className="fas fa-ellipsis-vertical" /></TidyMenuButton>}
        </>}
        summary={open && draft && <div className="npc-gear-editor"><p className="hint">Apenas a referência do bloco; não cria itens na instância.</p>{draft.renderEditor(index)}
          <button type="button" className="button" onClick={() => setEditing(undefined)}>Concluir edição de equipamento</button></div>} />;
    }} />;
}
