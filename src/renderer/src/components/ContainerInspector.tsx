import { useState } from 'react';
import { CopyAppearanceControls, IdentificationControls } from './InventoryIdentificationControls';
import type { InventoryIdentificationHolder } from '../../../shared/protocol';
import { createPortal } from 'react-dom';
import type { Inventory } from 'rules-engine';
import { TidyContainerSheet, TidyItemSheet, TidySettingsScope, type TidyContainerSheetData, type TidyItemSheetData } from '../tidy';
import { containedTransfer, type ContainerTransfer } from './contained-transfer';
import { containerThemeReference, type EmbeddedThemeParent } from './tidy-embedded-theme';

interface Props {
  scope: { campaignId: string; playerId: string };
  container: TidyContainerSheetData;
  inventory: Inventory;
  sourceId: string;
  identificationOwner?: InventoryIdentificationHolder | undefined;
  appearanceOwner?: Extract<InventoryIdentificationHolder, {kind:'character'}> | undefined;
  themeParent?: EmbeddedThemeParent;
  editable: boolean;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onOpenContainer: (id: string) => void;
  onTransfer: (data: ContainerTransfer) => void;
}

/** One native sheet at a time. Stored items cannot execute root inventory
 * activities. Moving them uses the same host transfer operation as the manager.
 */
export function ContainerInspector(props: Props) {
  const { scope, container, inventory, sourceId, editable, busy, error, onClose, onOpenContainer, onTransfer } = props;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ expected: number; text: string } | null>(null);
  const [destination, setDestination] = useState('');
  const matchingSources = inventory.containers?.filter(c => c.shell.instanceId === sourceId);
  const source = matchingSources?.length === 1 ? matchingSources[0] : undefined;
  const selected = source?.items.find(item => item.instanceId === selectedId);
  const display = container.items.find(item => item.id === selectedId);
  const children = inventory.containers ?? [];
  const open = (id: string): void => {
    if (children.some(child => child.parentId === sourceId && child.shell.instanceId === id)) {
      onOpenContainer(id);
      return;
    }
    const entry = source?.items.find(item => item.instanceId === id);
    if (!entry) return;
    setSelectedId(id);
    setDraft({ expected: entry.quantity, text: '1' });
    setDestination('');
  };
  const back = (): void => { setSelectedId(null); setDraft(null); setDestination(''); };
  const transfer = selected && draft ? containedTransfer(inventory, sourceId, selected.instanceId, destination === '' ? null : destination, draft.expected, draft.text) : undefined;
  const appearance = selected?.identification?.identified === false ? selected.identification : undefined;
  const item: TidyItemSheetData | undefined = selected && display ? {
    id: JSON.stringify([container.id, selected.instanceId]), name: appearance?.name ?? selected.appearance?.name ?? display.name,
    subtype: display.kind === 'weapon' ? 'weapon' : display.kind === 'tool' ? 'tool' : 'equipment',
    description: appearance?.description ?? selected.appearance?.description ?? 'Item guardado. Retire para o inventário principal antes de usar, equipar ou sintonizar.',
    ...(appearance ? { identified: false } : selected.appearance?.artwork ? { image: `vtt-asset://${selected.appearance.artwork}` } : {}),
    quantity: selected.quantity,
    equipped: false,
    attunement: 'none',
    ...(display.weight === undefined ? {} : { weight: display.weight / selected.quantity }),
  } : undefined;
  const panel = item && selected && draft ? <section className="stack">
    <h3>Transferir item guardado</h3>
    {error && <p className="error" role="alert">{error}</p>}
    {editable ? <form className="stack" onSubmit={event => {
      event.preventDefault();
      if (!busy && transfer) onTransfer(transfer);
    }}>
      <label>Destino<select value={destination} onChange={event => { setDestination(event.target.value); }} disabled={busy}>
        <option value="">Inventário principal</option>
        {children.filter(child => child.shell.instanceId !== sourceId).map(child => <option key={child.shell.instanceId} value={child.shell.instanceId}>{child.shell.identification?.identified === false ? child.shell.identification.name : child.shell.appearance?.name ?? child.shell.itemId.replaceAll('_', ' ')} · {child.shell.instanceId.slice(0, 8)}</option>)}
      </select></label>
      <label data-item-field="quantity">Quantidade<input type="number" min={1} max={selected.quantity} step={1} value={draft.text} disabled={busy} onChange={event => { setDraft({ ...draft, text: event.target.value }); }} /></label>
      {draft.expected !== selected.quantity && <div className="stack"><p role="alert">Quantidade alterada. Revise a pilha atual antes de transferir.</p>
        <button type="button" disabled={busy} onClick={() => { setDraft({ expected: selected.quantity, text: '1' }); }}>Revisar quantidade</button></div>}
      <button type="submit" disabled={busy || !transfer}>Transferir item</button>
    </form> : <p className="hint">Organização indisponível no momento.</p>}
    <button type="button" onClick={back}>Voltar ao recipiente</button>
  </section> : undefined;
  if (!source) return null;
  const shellConcealed = source.shell.identification?.identified === false && !props.identificationOwner ? source.shell.identification : undefined;
  const displayedContainer = {
    ...container,
    ...(shellConcealed ? { name: shellConcealed.name, description: shellConcealed.description, image: null } : {
      ...(source.shell.appearance?.name ? { name: source.shell.appearance.name } : {}),
      ...(source.shell.appearance?.description !== undefined ? { description: source.shell.appearance.description } : {}),
      ...(source.shell.appearance?.artwork ? { image: `vtt-asset://${source.shell.appearance.artwork}` } : {}),
    }),
  };
  const appearancePanel = (entry: typeof source.shell) => props.identificationOwner
    ? <IdentificationControls key={entry.instanceId} entry={entry} holder={props.identificationOwner} disabled={busy}/>
    : props.appearanceOwner ? <CopyAppearanceControls key={entry.instanceId} entry={entry} holder={props.appearanceOwner} disabled={busy}/> : undefined;
  const extra = {
    canCustomizeCopy: !!selected && selected.identification?.identified !== false && !!(props.identificationOwner || props.appearanceOwner),
    instanceDetails: <>{panel}{selected && appearancePanel(selected)}</>,
  };
  return createPortal(<TidySettingsScope scope={scope}>
    {item ? <TidyItemSheet key={item.id} item={item} themeParent={containerThemeReference(container.id)} canEdit={false} onClose={back} {...extra} />
      : <TidyContainerSheet key={container.id} container={displayedContainer} themeParent={props.themeParent} canEdit={false} onOpenItem={open} onClose={onClose} identificationPanel={appearancePanel(source.shell)} />}
  </TidySettingsScope>, document.body);
}
