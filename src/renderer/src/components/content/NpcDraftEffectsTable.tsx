import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Creature } from 'rules-engine/schemas';
import { confirmThen } from '../../store/confirm';
import { npcDeclaredEffects } from '../npc-declared-effects';
import { ActorEffectSummary } from '../ActorEffectSummary';
import { ActiveEffectIcon } from '../active-effects-icons';
import { TidyItemRow, TidyItemTable, useItemTableControls, type ItemColumn } from '../../tidy/quadrone/components/TidyItemTable';
import { TooltipButton } from '../../tidy/quadrone/tooltips/TooltipButton';
import { useTabPanelActive } from '../../tidy/quadrone/components/TidyPersistentTab';
import { useTidyContextMenu, useTidySetting, TidyMenuButton } from '../../tidy';
import { buildItemContextMenu } from '../../tidy/quadrone/context-menu/builders';
import type { TidyTheme } from '../../tidy/quadrone/types';

const SECTION = 'effect:npc:declarations';
const columns: readonly ItemColumn[] = [{ key: 'source', label: 'Fonte', widthRems: 7, priority: 1 }];
export function NpcDraftEffectsTable({ draft, change, disabled, sheetId, theme, renderEditor }: {
  draft: Creature; change: (next: Creature) => void; disabled: boolean; sheetId: string; theme: TidyTheme;
  renderEditor: (index: number) => ReactNode;
}) {
  const active = useTabPanelActive();
  const mutable = active && !disabled;
  const controls = useItemTableControls(sheetId, 'effects-edit', 'npc', false);
  const [menusEnabled] = useTidySetting('useContextMenu');
  const { openMenu } = useTidyContextMenu();
  const [editing, setEditing] = useState<number | undefined>();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  if (!mutable && editing !== undefined) setEditing(undefined);
  const latest = useRef({ draft, change, mutable });
  useLayoutEffect(() => {
    latest.current = { draft, change, mutable };
    return () => { latest.current = { ...latest.current, mutable: false }; };
  }, [draft, change, mutable]);
  const append = (effect: Creature['effects'][number]) => {
    const now = latest.current;
    if (!now.mutable) return;
    now.change({ ...now.draft, effects: [...now.draft.effects, effect] });
    if (controls.collapsed.has(SECTION)) controls.toggle(SECTION);
    setEditing(now.draft.effects.length);
  };
  const valid = (index: number, expected: Creature['effects'][number]) => latest.current.mutable && latest.current.draft.effects[index] === expected;
  const remove = (index: number, expected: Creature['effects'][number], name: string) => {
    if (!valid(index, expected)) return;
    confirmThen({ title: 'Remover ' + name + ' do rascunho?', action: 'Remover', danger: true }, () => {
      const now = latest.current;
      if (!valid(index, expected)) return;
      now.change({ ...now.draft, effects: now.draft.effects.filter((_, i) => i !== index) });
      setEditing(undefined); setExpanded(new Set());
    });
  };
  const width = mutable ? menusEnabled ? 4.5 : 3 : 0;
  return <section className="npc-draft-effects flexcol" data-npc-draft-effects="">
    <p className="hint">Declarações do rascunho. Só entram em vigor ao salvar a variante; efeitos de traços são editados na linha do traço.</p>
    <TidyItemTable sectionKey={SECTION} title="Efeitos declarados do bloco" rows={npcDeclaredEffects(draft)} controls={controls}
      columns={columns} actionWidthRems={width} empty={<p className="npc-edit-empty color-text-lighter">Nenhum efeito declarado.</p>}
      headerActions={mutable && <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label="Adicionar efeito ao bloco"
        onClick={() => { append({ type: 'resistance', damageType: 'fire' }); }}><i className="fas fa-plus" aria-hidden="true" /></TooltipButton>}
      renderRow={({ row, index }, visible) => {
        const effect = index === undefined ? undefined : draft.effects[index];
        const editable = mutable && index !== undefined && effect !== undefined;
        const open = expanded.has(row.id) || (editing !== undefined && editing === index);
        const edit = () => { if (index !== undefined && effect && valid(index, effect)) setEditing(index); };
        const menu = editable && menusEnabled ? (event: Parameters<typeof openMenu>[0]) => { openMenu(event, buildItemContextMenu({ canEdit: true, onEdit: edit, onDuplicate: () => {
            if (valid(index, effect)) append(structuredClone(effect));
          }, onDelete: () => { remove(index, effect, row.name); } }), theme); } : undefined;
        return <TidyItemRow key={row.id} id={row.id} kind="effect" name={row.name}
          icon="effect" artwork={<span className="item-image"><ActiveEffectIcon icon={row.icon} color={row.tint} /></span>}
          iconExpands={false} expanded={open} onExpand={() => {
            const wasEditing = editing !== undefined && editing === index;
            if (wasEditing) setEditing(undefined);
            setExpanded(previous => {
              const next = new Set(previous);
              if (wasEditing || next.has(row.id)) next.delete(row.id); else next.add(row.id);
              return next;
            });
          }} columns={visible} cell={() => row.sourceLabel} actionWidthRems={width} onContextMenu={menu}
          actions={editable ? <>
            <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label={'Editar efeito: ' + row.name} onClick={edit}><i className="fas fa-pen-to-square" /></TooltipButton>
            <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label={'Remover efeito: ' + row.name} onClick={() => { remove(index, effect, row.name); }}><i className="fas fa-trash" /></TooltipButton>
            {menu && <TidyMenuButton tooltip className="button button-borderless button-icon-only" aria-label={'Opções de efeito: ' + row.name} onClick={menu}><i className="fas fa-ellipsis-vertical" /></TidyMenuButton>}
          </> : <i className="fas fa-lock color-text-lighter" title="Regra do traço (edite na linha do traço)" aria-hidden="true" />}
          summary={editing !== undefined && index === editing ? <div className="npc-effect-editor tidy5e-embedded-panel">
            {renderEditor(index)}<button type="button" className="button" onClick={() => { setEditing(undefined); }}>Concluir edição de efeito</button>
          </div> : <ActorEffectSummary row={row} showDuration={false} />} />;
      }} />
  </section>;
}
