import { parsePointer, type PatchOp, type SessionState } from '../../shared/protocol';

export const campaignColumns = {
  campaign: ['name', (state: SessionState) => state.campaign.name],
  activeMapId: ['active_map_id', (state: SessionState) => state.activeMapId],
  combat: ['combat', (state: SessionState) => state.combat === null ? null : JSON.stringify(state.combat)],
  rest: ['rest', (state: SessionState) => state.rest === null ? null : JSON.stringify(state.rest)],
  travel: ['travel', (state: SessionState) => state.travel === null ? null : JSON.stringify(state.travel)],
  groups: ['groups_json', (state: SessionState) => JSON.stringify(state.groups ?? {})],
  vehicles: ['vehicles_json', (state: SessionState) => JSON.stringify(state.vehicles ?? {})],
  factions: ['factions_json', (state: SessionState) => JSON.stringify(state.factions ?? {})],
  bastions: ['bastions_json', (state: SessionState) => JSON.stringify(state.bastions ?? {})],
  bastionCatalog: ['bastion_catalog_json', (state: SessionState) => JSON.stringify(state.bastionCatalog ?? {})],
  sheetPreferences: ['sheet_preferences_json', (state: SessionState) => JSON.stringify(state.sheetPreferences ?? {})],
  encounters: ['encounters_json', (state: SessionState) => JSON.stringify(state.encounters ?? {})],
  bankedInspiration: ['banked_inspiration_json', (state: SessionState) => JSON.stringify(state.bankedInspiration ?? null)],
  itemDefinitionDrafts: ['item_definition_drafts_json', (state: SessionState) => JSON.stringify(state.itemDefinitionDrafts ?? null)],
  publishedItemDefinitions: ['published_item_definitions_json', (state: SessionState) => JSON.stringify(state.publishedItemDefinitions ?? null)],
} as const;

type CampaignField = keyof typeof campaignColumns;
export type RowTable = 'players' | 'maps' | 'tokens' | 'characters';

const transientRoots = new Set(['proposals', 'pendingSaves', 'pendingAttacks', 'pendingInspirations', 'pendingZeroHp', 'templates', 'targets']);

interface CampaignChanges {
  fields: Set<CampaignField>;
  rows: Record<RowTable, Set<string>>;
  chat: boolean;
}

function isCampaignField(root: string): root is CampaignField {
  return Object.hasOwn(campaignColumns, root);
}

/** Usa o patch completo do Host, não o patch filtrado para um jogador.
 * Uma troca de coleção inteira recorre à gravação completa. */
export function campaignChanges(ops: readonly PatchOp[]): CampaignChanges | undefined {
  const changes: CampaignChanges = {
    fields: new Set(),
    rows: { players: new Set(), maps: new Set(), tokens: new Set(), characters: new Set() },
    chat: false,
  };
  for (const op of ops) {
    const [root, id, field] = parsePointer(op.path);
    if (root === undefined) return undefined;
    if (root === 'maps' || root === 'tokens' || root === 'characters' || root === 'players') {
      if (id === undefined) return undefined;
      if (root === 'players' && field === 'connected') continue;
      changes.rows[root].add(id);
    } else if (root === 'chat') {
      changes.chat = true;
    } else if (isCampaignField(root)) {
      changes.fields.add(root);
    } else if (!transientRoots.has(root)) {
      return undefined;
    }
  }
  return changes;
}
