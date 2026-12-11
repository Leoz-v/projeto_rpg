export const CONTAINER_DRAG_TYPE = 'application/x-projeto-rpg-inventory';
export interface ContainerDrag { characterId: string; instanceId: string; sourceId: string | null; quantity: number; kind: 'item' | 'container' }
export function writeContainerDrag(data: DataTransfer, value: ContainerDrag) {
  data.effectAllowed = 'move';
  data.setData(CONTAINER_DRAG_TYPE, JSON.stringify(value));
}
export function readContainerDrag(data: DataTransfer): ContainerDrag | null {
  try {
    const raw = data.getData(CONTAINER_DRAG_TYPE);
    if (!raw || raw.length > 1024) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return null;
    const v = value as Partial<ContainerDrag>;
    const id = (s: unknown): s is string => typeof s === 'string' && s.length > 0 && s.length <= 64;
    return id(v.characterId) && id(v.instanceId) && (v.sourceId === null || id(v.sourceId)) &&
      typeof v.quantity === 'number' && Number.isSafeInteger(v.quantity) && v.quantity > 0 &&
      (v.kind === 'item' || v.kind === 'container') ? { characterId: v.characterId, instanceId: v.instanceId, sourceId: v.sourceId, quantity: v.quantity, kind: v.kind } : null;
  } catch { return null; }
}
