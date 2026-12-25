import type { ContextMenuItem } from './FloatingContextMenu';

/**
 * 1-to-1 React/TS context menu builders replacing all 12 Foundry context menus
 * in `src/context-menu/tidy5e-*-context-menu.ts`.
 */

/** Upstream common/action/customize/be-careful groups, restricted to supplied capabilities. */
export function buildItemContextMenu(params: {
  canEdit: boolean;
  equipped?: boolean;
  attuned?: boolean;
  requiresAttunement?: boolean;
  prepared?: boolean | undefined;
  isFavorite?: boolean;
  isPinned?: boolean;
  onUse?: (() => void) | undefined;
  useLabel?: string;
  useIcon?: string;
  onInspect?: (() => void) | undefined;
  onDisplayInChat?: (() => void) | undefined;
  onEdit?: (() => void) | undefined;
  onToggleEquip?: (() => void) | undefined;
  onToggleAttune?: (() => void) | undefined;
  onTogglePrepare?: (() => void) | undefined;
  onToggleFavorite?: (() => void) | undefined;
  onTogglePin?: (() => void) | undefined;
  onToggleAggregatePin?: (() => void) | undefined;
  aggregatePinned?: boolean;
  aggregatePinLabel?: string;
  onDuplicate?: (() => void) | undefined;
  duplicateLabel?: string;
  onCreateScroll?: (() => void) | undefined;
  onEndConcentration?: (() => void) | undefined;
  spendUseLabel?: string;
  onSpendUse?: (() => void) | undefined;
  onRestoreUse?: (() => void) | undefined;
  onChooseSection?: (() => void) | undefined;
  onDelete?: (() => void) | undefined;
  deleteLabel?: string;
}): ContextMenuItem[] {
  const items: ContextMenuItem[] = [];
  if (params.onInspect) items.push({id:'inspect',label:'Ver detalhes',icon:'fas fa-eye fa-fw',group:'common',onSelect:params.onInspect});
  if (params.canEdit && params.onEdit) items.push({id:'edit',label:'Editar',icon:'fa-solid fa-pen-to-square fa-fw',group:'common',onSelect:params.onEdit});
  if (params.canEdit && params.requiresAttunement && params.onToggleAttune) items.push({
    id:'attune',label:params.attuned?'Encerrar sintonia':'Sintonizar',icon:params.attuned?'fa-regular fa-sun fa-fw':'fa-solid fa-sun fa-fw',group:'common',onSelect:params.onToggleAttune,
  });
  if (params.canEdit && params.onToggleEquip) items.push({
    id:'equip',label:params.equipped?'Desequipar':'Equipar',icon:params.equipped?'fa-regular fa-hand fa-fw':'fa-solid fa-hand-fist equip-icon fa-fw',group:'common',onSelect:params.onToggleEquip,
  });
  if (params.canEdit && params.onTogglePrepare && params.prepared !== undefined) items.push({
    id:'prepare',label:params.prepared?'Despreparar magia':'Preparar magia',icon:'fas fa-book fa-fw',group:'common',onSelect:params.onTogglePrepare,
  });
  if (params.onToggleFavorite) items.push({
    id:'favorite',label:params.isFavorite?'Remover dos favoritos':'Fixar nos favoritos',icon:params.isFavorite?'fa-regular fa-star fa-fw':'fa-solid fa-star fa-fw inactive',group:'common',onSelect:params.onToggleFavorite,
  });
  if (params.canEdit && params.onSpendUse) items.push({id:'spend-use',label:params.spendUseLabel ?? 'Gastar uso sem conjurar',icon:'fas fa-minus fa-fw',group:'common',onSelect:params.onSpendUse});
  if (params.canEdit && params.onRestoreUse) items.push({id:'restore-use',label:'Recuperar uso',icon:'fas fa-plus fa-fw',group:'common',onSelect:params.onRestoreUse});
  if (params.canEdit && params.onDuplicate) items.push({id:'duplicate',label:params.duplicateLabel ?? 'Duplicar como ação',icon:'fas fa-clone fa-fw',group:'common',onSelect:params.onDuplicate});
  // Standalone use routes to existing Host controls rather than running Foundry activities.
  if (params.onUse) items.push({id:'use',label:params.useLabel ?? 'Usar / ativar',icon:params.useIcon ?? 'fas fa-dice-d20',group:'action',onSelect:params.onUse});
  if (params.onDisplayInChat) items.push({id:'display-chat',label:'Exibir no chat',icon:'fa-solid fa-comment-dots fa-fw',group:'action',onSelect:params.onDisplayInChat});
  if (params.onCreateScroll) items.push({id:'create-scroll',label:'Criar pergaminho',icon:'fas fa-scroll fa-fw',group:'action',onSelect:params.onCreateScroll});
  if (params.onEndConcentration) items.push({id:'end-concentration',label:'Encerrar concentração',icon:'fas fa-unlink fa-fw',group:'state',onSelect:params.onEndConcentration});
  if (params.canEdit && params.onChooseSection) items.push({id:'section',label:'Escolher seção…',icon:'fas fa-layer-group',group:'customize',onSelect:params.onChooseSection});
  if (params.onTogglePin) items.push({id:'pin',label:params.isPinned?'Desafixar da ficha':'Fixar na ficha',icon:params.isPinned?'fa-regular fa-thumbtack':'fa-solid fa-thumbtack',group:'customize',onSelect:params.onTogglePin});
  if (params.onToggleAggregatePin) items.push({id:'aggregate-pin',label:(params.aggregatePinned?'Desafixar de ':'Fixar em ')+(params.aggregatePinLabel??'Estatísticas'),icon:params.aggregatePinned?'fa-regular fa-thumbtack':'fa-solid fa-thumbtack',group:'customize',onSelect:params.onToggleAggregatePin});
  if (params.canEdit && params.onDelete) items.push({id:'delete',label:params.deleteLabel ?? 'Remover',icon:'fas fa-trash fa-fw',group:'be-careful',danger:true,onSelect:params.onDelete});
  return items;
}

/** Native effect commands. Definition and live effect capabilities are supplied independently. */
export function buildEffectContextMenu(params: {
  canEdit: boolean;
  disabled?: boolean | undefined;
  concentration?: boolean;
  inFavorites?: boolean;
  isFavorite?: boolean;
  onViewSource?: (() => void) | undefined;
  onToggle?: (() => void) | undefined;
  onBreakConcentration?: (() => void) | undefined;
  onInspect?: (() => void) | undefined;
  onEdit?: (() => void) | undefined;
  onToggleFavorite?: (() => void) | undefined;
  onDuplicate?: (() => void) | undefined;
  onDelete?: (() => void) | undefined;
}): ContextMenuItem[] {
  const items: ContextMenuItem[] = [];
  if (params.onViewSource) items.push({id:'source',label:'Ver item de origem',icon:'fas fa-eye fa-fw',group:'common',onSelect:params.onViewSource});
  if (params.canEdit && !params.concentration && params.onToggle) items.push({id:'toggle',label:params.disabled?'Ativar efeito':'Desativar efeito',icon:params.disabled?'fas fa-check fa-fw':'fas fa-times fa-fw',group:'state',onSelect:params.onToggle});
  if (params.canEdit && params.concentration && params.onBreakConcentration) items.push({id:'concentration',label:'Encerrar concentração',icon:'fas fa-unlink fa-fw',group:'state',onSelect:params.onBreakConcentration});
  if (params.canEdit && params.onEdit) items.push({id:'edit',label:'Editar efeito',icon:'fas fa-pencil-alt fa-fw',group:'common',onSelect:params.onEdit});
  else if (params.onInspect) items.push({id:'inspect',label:'Ver efeito',icon:'fas fa-eye fa-fw',group:'common',onSelect:params.onInspect});
  if (params.onToggleFavorite) items.push({id:'favorite',label:params.isFavorite?'Remover dos favoritos':'Fixar nos favoritos',icon:params.isFavorite?'fa-regular fa-star fa-fw':'fa-solid fa-star fa-fw inactive',group:'common',onSelect:params.onToggleFavorite});
  if (params.canEdit && !params.inFavorites && params.onDuplicate) items.push({id:'duplicate',label:'Duplicar efeito',icon:'fas fa-copy fa-fw',group:'common',onSelect:params.onDuplicate});
  if (params.canEdit && !params.inFavorites && !params.concentration && params.onDelete) items.push({id:'delete',label:'Remover efeito',icon:'fas fa-trash fa-fw',group:'be-careful',danger:true,onSelect:params.onDelete});
  return items;
}

/** Upstream activity menu: definition configuration is distinct from instance execution. */
export function buildActivityContextMenu(params: {
  canEdit: boolean;
  configurable?: boolean;
  useLabel?: string | undefined;
  inFavorites?: boolean;
  isFavorite?: boolean;
  isPinned?: boolean;
  onUse?: (() => void) | undefined;
  onInspect?: (() => void) | undefined;
  onEdit?: (() => void) | undefined;
  onDuplicate?: (() => void) | undefined;
  onDelete?: (() => void) | undefined;
  onToggleFavorite?: (() => void) | undefined;
  onTogglePin?: (() => void) | undefined;
}): ContextMenuItem[] {
  const items: ContextMenuItem[] = [];
  const configurable = params.configurable !== false;
  const editable = configurable && params.canEdit;
  if (configurable && !editable && params.onInspect) items.push({ id:'inspect',label:'Ver atividade',icon:'fas fa-eye fa-fw',group:'common',onSelect:params.onInspect });
  if (editable && params.onEdit) items.push({ id:'edit',label:'Editar atividade',icon:'fas fa-pen-to-square fa-fw',group:'common',onSelect:params.onEdit });
  if (params.canEdit && params.onToggleFavorite) items.push({ id:'favorite',label:params.isFavorite?'Remover dos favoritos':'Fixar nos favoritos',icon:params.isFavorite?'fa-regular fa-star fa-fw':'fa-solid fa-star fa-fw inactive',group:'common',onSelect:params.onToggleFavorite });
  if (editable && !params.inFavorites && params.onDuplicate) items.push({ id:'duplicate',label:'Duplicar atividade',icon:'fas fa-copy fa-fw',group:'common',onSelect:params.onDuplicate });
  // The standalone host can supply instance controls even for read-only definitions.
  if (params.onUse) items.push({ id:'use',label:params.useLabel??'Executar atividade',icon:'fas fa-bolt',group:'action',onSelect:params.onUse });
  if (params.canEdit && params.onTogglePin) items.push({ id:'pin',label:params.isPinned?'Desafixar da ficha':'Fixar na ficha',icon:params.isPinned?'fa-regular fa-thumbtack':'fa-solid fa-thumbtack',group:'pins',onSelect:params.onTogglePin });
  if (editable && !params.inFavorites && params.onDelete) items.push({ id:'delete',label:'Remover atividade',icon:'fas fa-trash fa-fw',group:'be-careful',danger:true,onSelect:params.onDelete });
  return items;
}

export function buildSkillRollContextMenu(params: {
  label: string;
  canRoll: boolean;
  onRollNormal: () => void;
  onRollAdvantage?: () => void;
  onRollDisadvantage?: () => void;
  onRollManual?: () => void;
  onInspect?: () => void;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
}): ContextMenuItem[] {
  const items: ContextMenuItem[] = [
    {
      id: 'roll-normal',
      label: `Rolar ${params.label}`,
      icon: 'fas fa-dice-d20',
      group: 'roll',
      disabled: !params.canRoll,
      onSelect: params.onRollNormal,
    },
  ];
  if (params.onRollAdvantage) {
    items.push({
      id: 'roll-adv',
      label: 'Rolar com Vantagem',
      icon: 'fas fa-angles-up',
      group: 'roll',
      disabled: !params.canRoll,
      onSelect: params.onRollAdvantage,
    });
  }
  if (params.onRollDisadvantage) {
    items.push({
      id: 'roll-dis',
      label: 'Rolar com Desvantagem',
      icon: 'fas fa-angles-down',
      group: 'roll',
      disabled: !params.canRoll,
      onSelect: params.onRollDisadvantage,
    });
  }
  if (params.onRollManual) items.push({
    id: 'roll-manual', label: 'Arremessar na bandeja 3D', icon: 'fas fa-dice-d20',
    group: 'roll', disabled: !params.canRoll, onSelect: params.onRollManual,
  });
  if (params.onInspect) {
    items.push({
      id: 'inspect',
      label: 'Ver Conta / Modificadores',
      icon: 'fas fa-calculator',
      group: 'info',
      onSelect: params.onInspect,
    });
  }
  if (params.onToggleFavorite) items.push({ id: 'favorite', label: params.isFavorite ? 'Remover dos Favoritos' : 'Fixar nos Favoritos', icon: params.isFavorite ? 'fas fa-star' : 'far fa-star', group: 'organize', onSelect: params.onToggleFavorite });
  return items;
}

export function buildFavoriteContextMenu(params: {
  onUse?: (() => void) | undefined;
  onInspect?: (() => void) | undefined;
  onRemoveFavorite: () => void;
  pin?: boolean;
}): ContextMenuItem[] {
  const items: ContextMenuItem[] = [];
  if (params.onInspect) items.push({id:'inspect-favorite',label:'Ver detalhes',icon:'fas fa-eye fa-fw',group:'common',onSelect:params.onInspect});
  if (params.onUse) {
    items.push({ id: 'use', label: 'Usar', icon: 'fas fa-dice-d20', group: 'action', onSelect: params.onUse });
  }
  items.push({
    id: 'unfav',
    label: params.pin ? 'Desafixar da ficha' : 'Remover dos favoritos',
    icon: params.pin ? 'fa-regular fa-thumbtack' : 'fa-regular fa-star fa-fw',
    group: 'common',
    onSelect: params.onRemoveFavorite,
  });
  return items;
}

export function buildSectionContextMenu(params: {
  canEdit: boolean;
  collapsed: boolean;
  onToggleCollapse?: (() => void) | undefined;
  onRename?: (() => void) | undefined;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onResetSort?: () => void;
}): ContextMenuItem[] {
  const items: ContextMenuItem[] = params.onToggleCollapse ? [
    {
      id: 'collapse',
      label: params.collapsed ? 'Expandir Seção' : 'Recolher Seção',
      icon: params.collapsed ? 'fas fa-chevron-down' : 'fas fa-chevron-right',
      group: 'view',
      onSelect: params.onToggleCollapse,
    },
  ] : [];
  if (params.canEdit && params.onRename) items.push({id:'rename-section',label:'Escolher seção…',icon:'fa-solid fa-layer-group',group:'customize',onSelect:params.onRename});
  if (params.canEdit && params.onMoveUp) {
    items.push({ id: 'up', label: 'Mover para Cima', icon: 'fas fa-arrow-up', group: 'sort', onSelect: params.onMoveUp });
  }
  if (params.canEdit && params.onMoveDown) {
    items.push({ id: 'down', label: 'Mover para Baixo', icon: 'fas fa-arrow-down', group: 'sort', onSelect: params.onMoveDown });
  }
  if (params.canEdit && params.onResetSort) {
    items.push({ id: 'reset', label: 'Restaurar Ordem Padrão', icon: 'fas fa-rotate-left', group: 'sort', onSelect: params.onResetSort });
  }
  return items;
}

export function buildJournalContextMenu(params: {
  canEdit: boolean;
  onOpen: () => void;
  onEdit?: (() => void) | undefined;
  onDuplicate?: (() => void) | undefined;
  onDelete?: (() => void) | undefined;
}): ContextMenuItem[] {
  const items: ContextMenuItem[] = [{id:'open',label:'Ver anotação',icon:'fas fa-eye fa-fw',group:'common',onSelect:params.onOpen}];
  if(params.canEdit && params.onEdit)items.push({id:'edit',label:'Editar',icon:'fa-solid fa-pencil-alt fa-fw',group:'common',onSelect:params.onEdit});
  if(params.canEdit && params.onDuplicate)items.push({id:'duplicate',label:'Duplicar',icon:'fa-solid fa-copy fa-fw',group:'common',onSelect:params.onDuplicate});
  if(params.canEdit && params.onDelete)items.push({id:'delete',label:'Excluir',icon:'fa-solid fa-trash',group:'be-careful',danger:true,onSelect:params.onDelete});
  return items;
}

export function buildFacilityContextMenu(params: {
  canEdit: boolean;
  disabled?: boolean;
  onIssueOrder?: () => void;
  onToggleDisabled?: () => void;
  onDelete?: () => void;
}): ContextMenuItem[] {
  const items: ContextMenuItem[] = [];
  if (params.canEdit && params.onIssueOrder) {
    items.push({ id: 'order', label: 'Emitir Ordem', icon: 'fas fa-scroll', group: 'action', onSelect: params.onIssueOrder });
  }
  if (params.canEdit && params.onToggleDisabled) {
    items.push({
      id: 'toggle',
      label: params.disabled ? 'Reativar Instalação' : 'Desativar Instalação',
      icon: 'fas fa-power-off',
      group: 'state',
      onSelect: params.onToggleDisabled,
    });
  }
  if (params.canEdit && params.onDelete) {
    items.push({ id: 'delete', label: 'Remover Instalação', icon: 'fas fa-trash', group: 'danger', danger: true, onSelect: params.onDelete });
  }
  return items;
}

export function buildGroupMemberContextMenu(params: {
  canEdit: boolean;
  onOpenSheet?: (() => void) | undefined;
  onRemoveMember?: (() => void) | undefined;
}): ContextMenuItem[] {
  const items: ContextMenuItem[]=[];
  if(params.onOpenSheet)items.push({id:'open',label:'Abrir ficha',icon:'fa-solid fa-eye fa-fw',group:'common',onSelect:params.onOpenSheet});
  if(params.canEdit&&params.onRemoveMember)items.push({id:'remove',label:'Remover do grupo',icon:'fa-solid fa-trash fa-fw',group:'be-careful',danger:true,onSelect:params.onRemoveMember});
  return items;
}
export function buildEncounterMemberContextMenu(params: {
  canEdit:boolean;
  onOpenSheet?: (()=>void)|undefined;
  onRollInitiative?: (()=>void)|undefined;
  onRollHp?: (()=>void)|undefined;
  onAverageHp?: (()=>void)|undefined;
  onRemoveMember?: (()=>void)|undefined;
}): ContextMenuItem[] {
  const items:ContextMenuItem[]=[];
  if(params.onOpenSheet)items.push({id:'open',label:'Abrir bloco',icon:'fas fa-eye fa-fw',group:'common',onSelect:params.onOpenSheet});
  if(params.canEdit&&params.onRollHp)items.push({id:'roll-hp',label:'Rolar PV máximos',icon:'fas fa-dice-d6',group:'action',onSelect:params.onRollHp});
  if(params.canEdit&&params.onAverageHp)items.push({id:'average-hp',label:'Aplicar PV médios',icon:'fas fa-heart',group:'action',onSelect:params.onAverageHp});
  if(params.canEdit&&params.onRollInitiative)items.push({id:'init',label:'Rolar iniciativa',icon:'fas fa-dice-d20',group:'action',onSelect:params.onRollInitiative});
  if(params.canEdit&&params.onRemoveMember)items.push({id:'remove',label:'Remover do encontro',icon:'fas fa-trash fa-fw',group:'be-careful',danger:true,onSelect:params.onRemoveMember});
  return items;
}
export function buildVehicleMemberContextMenu(params: {
  canEdit:boolean;
  role:'crew'|'passenger';
  onSwitchRole?: (()=>void)|undefined;
  onRemove?: (()=>void)|undefined;
}): ContextMenuItem[] {
  const items:ContextMenuItem[]=[];
  if(params.canEdit&&params.onSwitchRole)items.push({id:'switch-role',label:params.role==='crew'?'Mover para passageiros':'Designar como tripulação',icon:params.role==='crew'?'fa-solid fa-user-minus fa-fw':'fa-solid fa-user-plus fa-fw',group:'common',onSelect:params.onSwitchRole});
  if(params.canEdit&&params.onRemove)items.push({id:'remove',label:'Remover do veículo',icon:'fa-solid fa-trash fa-fw',group:'be-careful',danger:true,onSelect:params.onRemove});
  return items;
}
export function buildGroupBastionFacilityMenu(params:{
  onOpen?: (()=>void)|undefined;
  onUse?: (()=>void)|undefined;
  onCancelOrder?: (()=>void)|undefined;
}):ContextMenuItem[]{
  const items:ContextMenuItem[]=[];
  if(params.onOpen)items.push({id:'open',label:'Ver instalação',icon:'fas fa-eye fa-fw',group:'common',onSelect:params.onOpen});
  if(params.onUse)items.push({id:'order',label:'Emitir ordem',icon:'fa-solid fa-scroll fa-fw',group:'common',onSelect:params.onUse});
  if(params.onCancelOrder)items.push({id:'cancel-order',label:'Cancelar ordem',icon:'fa-solid fa-xmark fa-fw',group:'common',onSelect:params.onCancelOrder});
  return items;
}

export function buildWorldThemeContextMenu(params: {
  isWorldDefault: boolean;
  onEdit: () => void;
  onExport: () => void;
  onSetDefault?: () => void;
  onDuplicate?: () => void;
  onDelete?: () => void;
}): ContextMenuItem[] {
  const items: ContextMenuItem[] = [
    { id: 'edit', label: 'Editar Tema', icon: 'fas fa-palette', group: 'action', onSelect: params.onEdit },
    { id: 'export', label: 'Exportar (.tidy5e-theme)', icon: 'fas fa-file-export', group: 'action', onSelect: params.onExport },
  ];
  if (!params.isWorldDefault && params.onSetDefault) {
    items.push({ id: 'default', label: 'Definir como Padrão da Mesa', icon: 'fas fa-star', group: 'state', onSelect: params.onSetDefault });
  }
  if (params.onDuplicate) {
    items.push({ id: 'duplicate', label: 'Duplicar', icon: 'fas fa-copy', group: 'state', onSelect: params.onDuplicate });
  }
  if (params.onDelete) {
    items.push({ id: 'delete', label: 'Excluir Tema', icon: 'fas fa-trash', group: 'danger', danger: true, onSelect: params.onDelete });
  }
  return items;
}

/** Upstream description command order; publication needs an explicit authorized host callback. */
export function buildDescriptionContextMenu(params: {
  onEdit?: (() => void) | undefined;
  onCopy?: (() => void) | undefined;
  onCopyPlain?: (() => void) | undefined;
  onDisplayCard?: (() => void) | undefined;
}): ContextMenuItem[] {
  const items: ContextMenuItem[] = [];
  if (params.onEdit) items.push({id:'edit-description',label:'Editar descrição',icon:'fa-solid fa-feather',onSelect:params.onEdit});
  if (params.onCopy) items.push({id:'copy-description',label:'Copiar para a área de transferência',icon:'fa-solid fa-copy',onSelect:params.onCopy});
  if (params.onCopyPlain) items.push({id:'copy-plain-description',label:'Copiar sem formatação',icon:'fa-solid fa-text-slash',onSelect:params.onCopyPlain});
  if (params.onDisplayCard) items.push({id:'display-description',label:'Exibir cartão',icon:'fa-solid fa-message-arrow-up-right',onSelect:params.onDisplayCard});
  return items;
}
