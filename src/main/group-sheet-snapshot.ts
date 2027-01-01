import { canReadSheet } from '../shared/sheet-access';
import type { Compendium } from 'rules-engine';
import type { GroupSheetSnapshot, TableView } from '../shared/ipc';
import type { PartyGroup } from '../shared/protocol';
import { characterSheet, presentItemIdentification } from './character-sheet';
import { groupInventoryView } from './group-inventory';

/** Derive only the authorized group members from the same table snapshot as
 * collective stock. The main process, not caller-supplied member IDs, decides. */
export function groupSheetSnapshot(view: TableView, group: PartyGroup, compendium: Compendium): GroupSheetSnapshot {
  const members: GroupSheetSnapshot['members'] = [];
  for (const id of group.memberIds) {
    const character = view.state.characters[id];
    if (!character || (view.info.role !== 'gm' && !canReadSheet(character, view.info.playerId))) continue;
    try {
      const full = characterSheet(character, compendium);
      const snapshot = view.info.role === 'gm' ? full : presentItemIdentification(full, character);
      if (snapshot.sheet) members.push({ id, snapshot });
    } catch (error) {
      console.warn('Ficha de membro do grupo indisponível', error);
    }
  }
  return {
    campaignId: view.state.campaign.id, playerId: view.info.playerId, role: view.info.role,
    groupId: group.id, viewRevision: view.rev, inventory: groupInventoryView(group, compendium, view.info.role === 'gm'), members,
  };
}
