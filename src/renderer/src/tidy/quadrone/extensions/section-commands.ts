import type { ProjetoRpgTidyApi } from '../ProjetoRpgTidyApi';
import { extensionEnabled, invokeExtension } from '../components/ExtensionBoundary';
import type { ContextMenuItem } from '../context-menu/FloatingContextMenu';

export const CHARACTER_SECTION_COMMAND_TABS = ['actions', 'inventory', 'spellbook', 'features'] as const;
export type CharacterSectionCommandTab = typeof CHARACTER_SECTION_COMMAND_TABS[number];

export type ProjetoRpgSectionCommandContext = Readonly<{
  sheetKind: 'character';
  documentId: string;
  tab: CharacterSectionCommandTab;
  sectionKey: string;
  /** Number of rows in the currently filtered section model. No rows are exposed. */
  rowCount: number;
  collapsed: boolean;
  canEdit: boolean;
}>;

export interface ProjetoRpgSectionCommand {
  id: string;
  label: string;
  icon?: string;
  /** Explicitly false for commands that are useful in read-only views. */
  requiresEdit?: boolean;
  visible?: (context: ProjetoRpgSectionCommandContext) => boolean;
  enabled?: (context: ProjetoRpgSectionCommandContext) => boolean;
  onSelect: (context: ProjetoRpgSectionCommandContext) => void | Promise<void>;
}

export type RegisteredSectionCommand = ProjetoRpgSectionCommand & { readonly registration: symbol };

type LiveSection = {
  api: ProjetoRpgTidyApi;
  context: ProjetoRpgSectionCommandContext;
  onError?: (message: string) => void;
};

export function characterSectionContext(
  documentId: string, canEdit: boolean, tab: string, sectionKey: string, rowCount: number, collapsed: boolean,
): ProjetoRpgSectionCommandContext | undefined {
  if (!CHARACTER_SECTION_COMMAND_TABS.includes(tab as CharacterSectionCommandTab) || !sectionKey) return;
  return Object.freeze({ sheetKind: 'character', documentId, tab: tab as CharacterSectionCommandTab, sectionKey, rowCount, collapsed, canEdit });
}

function sameSection(first: ProjetoRpgSectionCommandContext, second: ProjetoRpgSectionCommandContext): boolean {
  return first.documentId === second.documentId && first.tab === second.tab && first.sectionKey === second.sectionKey;
}

function shows(command: RegisteredSectionCommand, context: ProjetoRpgSectionCommandContext): boolean {
  return (context.canEdit || command.requiresEdit === false) &&
    extensionEnabled(command.id, command.visible && (() => command.visible!(context)), context);
}

function enabled(command: RegisteredSectionCommand, context: ProjetoRpgSectionCommandContext): boolean {
  return extensionEnabled(command.id, command.enabled && (() => command.enabled!(context)), context);
}

export function buildSectionExtensionItems(
  initial: LiveSection,
  readLive: () => LiveSection | undefined,
): ContextMenuItem[] {
  return initial.api.getRegisteredSectionCommands().flatMap(command => {
    if (!shows(command, initial.context)) return [];
    return [{
      id: 'section-extension:' + command.id,
      group: 'section-extensions',
      label: command.label,
      icon: command.icon,
      disabled: !enabled(command, initial.context),
      onSelect: () => {
        const live = readLive();
        if (!live || live.api !== initial.api || !sameSection(live.context, initial.context)) return;
        const current = live.api.getRegisteredSectionCommands().find(entry => entry.registration === command.registration);
        if (!current || !shows(current, live.context) || !enabled(current, live.context)) return;
        invokeExtension(current.id, () => current.onSelect(live.context), live.context, live.onError);
      },
    }];
  });
}
