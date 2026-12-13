/** Os controles com foco têm prioridade sobre os atalhos globais do mapa. */
export function allowsMapShortcut(event: KeyboardEvent, canvas?: Node): boolean {
  if (event.defaultPrevented || event.isComposing) return false;
  const target = event.target;
  if (!(target instanceof Element)) return true;
  if (target.closest('input, textarea, select, [contenteditable], [role="listbox"], [role="tablist"]')) return false;
  // O editor 3D tem seu próprio canvas dentro de um diálogo.
  const dialog = target.closest('[role="dialog"], [role="alertdialog"], dialog');
  if (dialog && (!canvas || !dialog.contains(canvas))) return false;
  if (event.key.startsWith('Arrow') && target.closest('[role="toolbar"], [role="separator"]')) return false;
  return true;
}
