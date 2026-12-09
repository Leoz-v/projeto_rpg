import { createPortal } from 'react-dom';
import { TidyItemSheet, type TidyCharacterContext, type InventoryLine as TidyInventoryLine } from 'tidy5e-sheet';
import type { CharacterSheetView } from '../../../shared/ipc';
import { toTidyItemSheetData } from './tidy-item';

export function TidyInventoryItemSheet({ ctx, line, onClose }: {
  ctx: TidyCharacterContext;
  line: TidyInventoryLine;
  onClose: () => void;
}) {
  const view = ctx.sheetView as unknown as CharacterSheetView;
  if (!view.sheet) return null;
  const derived = view.sheet.inventory.find((entry) => entry.instanceId === line.instanceId);
  if (!derived) return null;
  const item = toTidyItemSheetData(
    ctx.character.id,
    derived,
    view.inventoryDetails && Object.hasOwn(view.inventoryDetails, derived.instanceId) ? view.inventoryDetails[derived.instanceId] : undefined,
    view.sheet.attacks.find((attack) => attack.instanceId === derived.instanceId),
  );
  return createPortal(<TidyItemSheet key={item.id} item={item} canEdit={false} onClose={onClose} />, document.body);
}
