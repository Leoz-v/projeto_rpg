import type { ProjetoRpgTidyApi } from '../ProjetoRpgTidyApi';
import { extensionEnabled, invokeExtension } from '../components/ExtensionBoundary';
import type { ContextMenuItem } from '../context-menu/FloatingContextMenu';

export type ProjetoRpgRowCommandPlacement = 'menu' | 'inline';
export type ProjetoRpgRowCommandContext = Readonly<{
  sheetKind: 'character';
  documentId: string;
  tab: 'inventory' | 'spellbook' | 'actions';
  sectionKey: string;
  rowKind: 'inventory' | 'spell';
  /** Host-projected item instance ID or spell definition ID. */
  rowId: string;
  /** Source-qualified identity of the rendered row. */
  rowKey: string;
  label: string;
  canEdit: boolean;
}>;

export interface ProjetoRpgRowCommand {
  id: string;
  label: string;
  icon?: string;
  rowKind: ProjetoRpgRowCommandContext['rowKind'];
  placement?: ProjetoRpgRowCommandPlacement;
  /** Explicitly false for commands that are useful in read-only views. */
  requiresEdit?: boolean;
  visible?: (context: ProjetoRpgRowCommandContext) => boolean;
  enabled?: (context: ProjetoRpgRowCommandContext) => boolean;
  onSelect: (context: ProjetoRpgRowCommandContext) => void | Promise<void>;
}

export type RegisteredRowCommand = ProjetoRpgRowCommand & { readonly registration: symbol };

type LiveRow = {
  api: ProjetoRpgTidyApi;
  context: ProjetoRpgRowCommandContext;
  onError?: (message: string) => void;
};
export type RowExtensionItems = Readonly<{
  menu: readonly ContextMenuItem[];
  inline: readonly ContextMenuItem[];
}>;
export const emptyRowExtensionItems: RowExtensionItems = { menu: [], inline: [] };

export function characterRowCommandContext(
  documentId: string, canEdit: boolean, tab: string, sectionKey: string,
  rowKind: ProjetoRpgRowCommandContext['rowKind'], rowId: string, rowKey: string, label: string,
): ProjetoRpgRowCommandContext | undefined {
  if (tab !== 'actions' && !((tab === 'inventory' && rowKind === 'inventory') || (tab === 'spellbook' && rowKind === 'spell'))) return;
  if (!documentId || !sectionKey || !rowId || !rowKey) return;
  return Object.freeze({ sheetKind: 'character', documentId, canEdit, tab, sectionKey, rowKind, rowId, rowKey, label });
}

function sameRow(first: ProjetoRpgRowCommandContext, second: ProjetoRpgRowCommandContext): boolean {
  return first.documentId === second.documentId && first.tab === second.tab &&
    first.sectionKey === second.sectionKey && first.rowKind === second.rowKind &&
    first.rowId === second.rowId && first.rowKey === second.rowKey;
}

function shows(command: RegisteredRowCommand, context: ProjetoRpgRowCommandContext): boolean {
  return command.rowKind === context.rowKind && (context.canEdit || command.requiresEdit === false) &&
    extensionEnabled(command.id, command.visible && (() => command.visible!(context)), context);
}

function enabled(command: RegisteredRowCommand, context: ProjetoRpgRowCommandContext): boolean {
  return extensionEnabled(command.id, command.enabled && (() => command.enabled!(context)), context);
}

export function buildRowExtensionItems(
  initial: LiveRow,
  readLive: (placement: ProjetoRpgRowCommandPlacement) => LiveRow | undefined,
): RowExtensionItems {
  const placements: Record<ProjetoRpgRowCommandPlacement, ContextMenuItem[]> = { menu: [], inline: [] };
  for (const command of initial.api.getRegisteredRowCommands()) {
    if (!shows(command, initial.context)) continue;
    const placement = command.placement ?? 'menu';
    placements[placement].push({
      id: 'row-extension:' + command.id,
      group: 'row-extensions',
      label: command.label,
      icon: command.icon,
      disabled: !enabled(command, initial.context),
      onSelect: () => {
        const live = readLive(placement);
        if (!live || live.api !== initial.api || !sameRow(live.context, initial.context)) return;
        const current = live.api.getRegisteredRowCommands().find(entry => entry.registration === command.registration);
        if (!current || !shows(current, live.context) || !enabled(current, live.context)) return;
        invokeExtension(current.id, () => current.onSelect(live.context), live.context, live.onError);
      },
    });
  }
  return placements;
}
