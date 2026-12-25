import { isDeepStrictEqual } from 'node:util';
import { sniffImageMime } from '../assets/store';
import type { Inventory, InventoryEntry } from 'rules-engine';
import { toPointer, type IntentData, type PatchOp, type Role } from '../../shared/protocol';
import { type SessionContext, violation } from './context';

/** Uma única mutação revisionada de apresentação para qualquer estoque. */
function updatePresentation(ctx: SessionContext, role: Role, playerId: string | undefined, holder: IntentData<'inventory.identification'>['holder'], instanceId: string, change: (entry: InventoryEntry) => void): PatchOp[] {
  // Só a aparência cosmética de uma cópia de personagem pode ser alterada pelo dono.
  if (playerId === undefined || holder.kind !== 'character') ctx.requireGm(role);
  function next(original: Inventory): Inventory {
    const inventory = structuredClone(original);
    const matches = [...inventory.items, ...(inventory.containers ?? []).flatMap(c => [c.shell, ...c.items])].filter(entry => entry.instanceId === instanceId);
    const entry = matches[0];
    if (matches.length !== 1 || !entry) throw violation('Item não encontrado neste estoque');
    change(entry);
    return inventory;
  }
  switch (holder.kind) {
    case 'character': {
      const character = playerId === undefined ? ctx.current.characters[holder.id] : ctx.ownCharacter(playerId, role, holder.id);
      if (!character) throw violation('Personagem não encontrado');
      return [{ op: 'replace', path: toPointer('characters', holder.id, 'inventory'), value: next(character.inventory) }];
    }
    case 'npc': {
      const token = ctx.token(holder.id);
      const stock = token.npcInventory;
      if (!stock || token.characterId !== null || token.monsterId === null || token.summon !== null || token.form || token.shift || stock.revision !== holder.revision) throw violation('Inventário do NPC alterado ou indisponível');
      return [{ op: 'replace', path: toPointer('tokens', holder.id, 'npcInventory'), value: { ...stock, revision: stock.revision + 1, inventory: next(stock.inventory) } }];
    }
    case 'group': {
      const stock = ctx.current.groups?.[holder.id];
      if (!stock || stock.revision !== holder.revision) throw violation('Grupo alterado ou removido');
      return [{ op: 'replace', path: toPointer('groups', holder.id), value: { ...stock, revision: stock.revision + 1, inventory: next(stock.inventory) } }];
    }
    case 'vehicle': {
      const stock = ctx.current.vehicles?.[holder.id];
      if (!stock || stock.revision !== holder.revision) throw violation('Veículo alterado ou removido');
      return [{ op: 'replace', path: toPointer('vehicles', holder.id), value: { ...stock, revision: stock.revision + 1, cargo: next(stock.cargo) } }];
    }
    case 'encounter': {
      const stock = ctx.current.encounters?.[holder.id];
      if (!stock || stock.revision !== holder.revision) throw violation('Encontro alterado ou removido');
      return [{ op: 'replace', path: toPointer('encounters', holder.id), value: { ...stock, revision: stock.revision + 1, inventory: next(stock.inventory) } }];
    }
  }
}

export function setInventoryIdentification(ctx: SessionContext, role: Role, data: IntentData<'inventory.identification'>): PatchOp[] {
  return updatePresentation(ctx, role, undefined, data.holder, data.instanceId, entry => {
    if (!isDeepStrictEqual(entry.identification ?? null, data.expectedIdentification)) throw violation('A identificação mudou; revise antes de salvar');
    entry.identification = data.identification;
  });
}

export function setInventoryAppearance(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'inventory.appearance'>): PatchOp[] {
  return updatePresentation(ctx, role, playerId, data.holder, data.instanceId, entry => {
    if (entry.identification?.identified === false) throw violation('Identifique o item antes de personalizá-lo');
    if (!isDeepStrictEqual(entry.appearance ?? null, data.expectedAppearance)) throw violation('A aparência mudou; revise antes de salvar');
    if (data.appearance?.artwork && data.appearance.artwork !== entry.appearance?.artwork) {
      const bytes = ctx.deps.readAsset?.(data.appearance.artwork);
      if (!bytes || !sniffImageMime(bytes)) throw violation('Arte da cópia inválida ou ausente no Host');
    }
    if (data.appearance === null) delete entry.appearance;
    else entry.appearance = data.appearance;
  });
}
