import { parsePointer, type PatchOp, type SessionState } from '../../shared/protocol';

export const campaignColumns = {
  compendiumPackages: ['compendium_packages_json', (state: SessionState) => JSON.stringify(state.compendiumPackages ?? [])],
  diceRollEffects: ['dice_roll_effects_json', (state: SessionState) => JSON.stringify(state.diceRollEffects ?? null)],
  pendingTrayRolls: ['pending_tray_rolls_json', (state: SessionState) => JSON.stringify(state.pendingTrayRolls ?? null)],
  interactiveDicePolicy: ['interactive_dice_policy', (state: SessionState) => state.interactiveDicePolicy ?? null],
  worldDiceDesigns: ['world_dice_designs_json', (state: SessionState) => JSON.stringify(state.worldDiceDesigns ?? null)],
  diceRoleStyles: ['dice_role_styles_json', (state: SessionState) => JSON.stringify(state.diceRoleStyles ?? null)],
  diceRollFinishes: ['dice_roll_finishes_json', (state: SessionState) => JSON.stringify(state.diceRollFinishes ?? null)],
  customDiceTerms: ['custom_dice_terms_json', (state: SessionState) => JSON.stringify(state.customDiceTerms ?? null)],
  sharedDice: ['shared_dice_json', (state: SessionState) => JSON.stringify(state.sharedDice ?? null)],
  sharedDiceAccess: ['shared_dice_access', (state: SessionState) => state.sharedDiceAccess ?? null],
  sharedDiceDefaultFinish: ['shared_dice_default_finish', (state: SessionState) => state.sharedDiceDefaultFinish ?? null],
  sharedDiceDefaultEffect: ['shared_dice_default_effect', (state: SessionState) => state.sharedDiceDefaultEffect ?? null],
  campaign: ['name', (state: SessionState) => state.campaign.name],
  templates: ['spell_areas_json', (state: SessionState) => JSON.stringify(Object.fromEntries(
    Object.entries(state.templates).filter(([, t]) => t.lasting && t.source && 'entryId' in t.source),
  ))],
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
  mapEffects: ['map_effects_json', (state: SessionState) => JSON.stringify(state.mapEffects ?? null)],
  campaignSheets: ['campaign_sheets_json', (state: SessionState) => JSON.stringify(state.campaignSheets ?? null)],
  storedNpcs: ['stored_npcs_json', (state: SessionState) => JSON.stringify(state.storedNpcs ?? null)],
  rollTables: ['roll_tables_json', (state: SessionState) => JSON.stringify(state.rollTables ?? null)],
  monsterEnvironments: ['monster_environments_json', (state: SessionState) => JSON.stringify(state.monsterEnvironments ?? null)],
  bankedInspiration: ['banked_inspiration_json', (state: SessionState) => JSON.stringify(state.bankedInspiration ?? null)],
  homebrewRules: ['homebrew_rules_json', (state: SessionState) => JSON.stringify(state.homebrewRules ?? null)],
} as const;

type CampaignField = keyof typeof campaignColumns;
export type RowTable = 'players' | 'maps' | 'tokens' | 'characters' | 'content';

const transientRoots = new Set(['rollRequest', 'proposals', 'pendingSaves', 'pendingAttacks', 'pendingInspirations', 'pendingZeroHp', 'targets']);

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
    rows: { players: new Set(), maps: new Set(), tokens: new Set(), characters: new Set(), content: new Set() },
    chat: false,
  };
  for (const op of ops) {
    const [root, id, field] = parsePointer(op.path);
    if (root === undefined) return undefined;
    if (root === 'maps' || root === 'tokens' || root === 'characters' || root === 'players' || root === 'content') {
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
