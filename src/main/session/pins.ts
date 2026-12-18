import { type Intent, MAX_SCENE_PINS, type PatchOp, toPointer, WORLD_UNITS_PER_CELL } from '../../shared/protocol';
import { sniffImageMime } from '../assets/store';
import { type SessionContext, violation } from './context';

type PinIntent = Extract<Intent, { kind: 'pin.create' | 'pin.edit' | 'pin.reveal' | 'pin.remove' }>;

export function mutatePin(ctx: SessionContext, intent: PinIntent): PatchOp[] {
  const map = ctx.map(intent.data.mapId);
  const pins = [...map.pins];
  if ('content' in intent.data && intent.data.content.kind === 'image') {
    const bytes = ctx.deps.readAsset?.(intent.data.content.image);
    if (!bytes || !sniffImageMime(bytes)) throw violation('Imagem do marcador inválida ou ausente no Host');
  }
  if (intent.kind === 'pin.create') {
    const { position, content } = intent.data;
    if (pins.length >= MAX_SCENE_PINS) throw violation('Limite de marcadores atingido');
    if (position.x >= map.width * WORLD_UNITS_PER_CELL || position.y >= map.height * WORLD_UNITS_PER_CELL) {
      throw violation('Posição fora do mapa');
    }
    pins.push({ id: ctx.deps.newId(), position, content, revealed: false });
  } else {
    const { pinId } = intent.data;
    const index = pins.findIndex(pin => pin.id === pinId);
    const pin = pins[index];
    if (!pin) throw violation('Marcador não encontrado');
    if (intent.kind === 'pin.remove') pins.splice(index, 1);
    else if (intent.kind === 'pin.reveal') pins[index] = { ...pin, revealed: true };
    else {
      if (pin.revealed) throw violation('Este marcador já foi revelado');
      pins[index] = { ...pin, content: intent.data.content };
    }
  }
  return [{ op: 'replace', path: toPointer('maps', map.id, 'pins'), value: pins }];
}
