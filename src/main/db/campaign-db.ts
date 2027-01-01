import { z } from 'zod';
import { type ChatEntry, defaultMapFog, type PatchOp, type SessionState, SessionStateSchema } from '../../shared/protocol';
import { campaignChanges, campaignColumns } from './campaign-changes';
import { migrate, type MigrateResult } from './migrate';
import { type Database, openDatabase, openReadOnlyDatabase, transaction, userVersion } from './sqlite';
import { ActiveStudioPackagesSchema } from '../../shared/protocol/studio-packages';

/**
 * `<campanha>.db`: arquivo portátil com tudo o que é da mesa: jogadores,
 * mapas, tokens, o log do chat e os personagens (só as escolhas de
 * construção), os inventários e o combate em andamento.
 */

export const CAMPAIGN_DB_MIGRATIONS = [
  `CREATE TABLE campaign (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     active_map_id TEXT
   ) STRICT;
   CREATE TABLE players (
     id TEXT PRIMARY KEY,
     display_name TEXT NOT NULL,
     role TEXT NOT NULL CHECK (role IN ('gm', 'player'))
   ) STRICT;
   CREATE TABLE maps (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     width INTEGER NOT NULL,
     height INTEGER NOT NULL,
     background TEXT
   ) STRICT;
   CREATE TABLE tokens (
     id TEXT PRIMARY KEY,
     map_id TEXT NOT NULL REFERENCES maps (id) ON DELETE CASCADE,
     name TEXT NOT NULL,
     x INTEGER NOT NULL,
     y INTEGER NOT NULL,
     size TEXT NOT NULL,
     monster_id TEXT,
     image TEXT,
     owner_ids TEXT NOT NULL
   ) STRICT;
   -- Entradas do log (visão do mestre), imutáveis, na ordem em que entraram.
   CREATE TABLE chat (
     seq INTEGER PRIMARY KEY,
     id TEXT NOT NULL UNIQUE,
     entry TEXT NOT NULL
   ) STRICT;`,
  `ALTER TABLE maps ADD COLUMN cell_px INTEGER;`,
  // Escolhas de construção em JSON (baseScores, rolledScores, steps), validadas pelo schema ao carregar.
  `CREATE TABLE characters (
     id TEXT PRIMARY KEY,
     owner_id TEXT NOT NULL REFERENCES players (id),
     name TEXT NOT NULL,
     build TEXT NOT NULL
   ) STRICT;`,
  // Inventário do personagem em JSON (validado ao carregar) e o personagem de cada token.
  `ALTER TABLE characters ADD COLUMN inventory TEXT NOT NULL DEFAULT '{"currency":{"cp":0,"sp":0,"ep":0,"gp":0,"pp":0},"items":[]}';
   ALTER TABLE tokens ADD COLUMN character_id TEXT;`,
  // Ajustes do mestre de cada personagem, em JSON (validados ao carregar).
  `ALTER TABLE characters ADD COLUMN adjustments TEXT NOT NULL DEFAULT '[]';`,
  // PV: dano e temporários do personagem; do token, também o máximo (JSON, validados ao carregar).
  `ALTER TABLE characters ADD COLUMN hp TEXT NOT NULL DEFAULT '{"damage":0,"temp":0}';
   ALTER TABLE tokens ADD COLUMN hp TEXT;`,
  // Combate em andamento (ordem de turnos, rodada e vez), em JSON validado ao carregar; NULL sem combate.
  `ALTER TABLE campaign ADD COLUMN combat TEXT;`,
  // Condições postas na mesa (lista e nível de Exaustão), em JSON validado ao carregar.
  `ALTER TABLE characters ADD COLUMN conditions TEXT NOT NULL DEFAULT '{"active":[],"exhaustion":0}';
   ALTER TABLE tokens ADD COLUMN conditions TEXT NOT NULL DEFAULT '{"active":[],"exhaustion":0}';`,
  // Salvaguardas contra a Morte do personagem (sucessos, falhas, estável, morto), em JSON validado ao carregar.
  `ALTER TABLE characters ADD COLUMN death_saves TEXT NOT NULL DEFAULT '{"successes":0,"failures":0,"stable":false,"dead":false}';`,
  // Magia em que o personagem se concentra, em JSON validado ao carregar ('null' sem Concentração).
  `ALTER TABLE characters ADD COLUMN concentration TEXT NOT NULL DEFAULT 'null';`,
  // Dados de Vida gastos do personagem e o descanso em andamento, em JSON validado ao carregar (nota 0050).
  `ALTER TABLE characters ADD COLUMN hit_dice_spent TEXT NOT NULL DEFAULT '{}';
   ALTER TABLE campaign ADD COLUMN rest TEXT;`,
  // Espaços de magia gastos do personagem, em JSON validado ao carregar (nota 0051).
  `ALTER TABLE characters ADD COLUMN spell_slots_spent TEXT NOT NULL DEFAULT '{"byLevel":{},"pact":0}';`,
  // Usos gastos dos recursos da ficha, em JSON validado ao carregar (nota 0052).
  `ALTER TABLE characters ADD COLUMN resources_spent TEXT NOT NULL DEFAULT '{}';`,
  // SHA-256 do documento JSON de um mapa 3D (nota 0056); NULL em mapas 2D.
  `ALTER TABLE maps ADD COLUMN scene_3d TEXT;`,
  // Névoa de guerra do mapa (JSON) e alcance de visão próprio do token em pés (nota 0058).
  `ALTER TABLE maps ADD COLUMN fog TEXT;
   ALTER TABLE tokens ADD COLUMN vision_feet INTEGER;`,
  // Orientação (graus 0..359) e elevação (pés) do token (nota 0061).
  `ALTER TABLE tokens ADD COLUMN rotation INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE tokens ADD COLUMN elevation INTEGER NOT NULL DEFAULT 0;`,
  // Efeitos de magia sobre o token (JSON; nota 0062).
  `ALTER TABLE tokens ADD COLUMN spell_effects TEXT NOT NULL DEFAULT '[]';`,
  // Usos limitados do monstro (JSON; nota 0064).
  `ALTER TABLE tokens ADD COLUMN uses TEXT NOT NULL DEFAULT '{"spent":{},"lair":false}';`,
  // Concentração do monstro (JSON ou null; nota 0068).
  `ALTER TABLE tokens ADD COLUMN concentration TEXT NOT NULL DEFAULT 'null';`,
  // Tokens ocultos pelo mestre e indicação de morto (nota 0070).
  `ALTER TABLE tokens ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE tokens ADD COLUMN dead INTEGER NOT NULL DEFAULT 0;`,
  // Segmentos de parede, porta, janela e penhasco do mapa em JSON (nota 0081).
  `ALTER TABLE maps ADD COLUMN walls TEXT NOT NULL DEFAULT '[]';`,
  // Iluminação dinâmica: ambiente/horário, fontes em tempo de execução e overrides de tochas 3D (nota 0081).
  `ALTER TABLE maps ADD COLUMN lighting TEXT NOT NULL DEFAULT '{"environment":"exterior","timeOfDay":"day","ambientOverride":null}';
   ALTER TABLE maps ADD COLUMN lights TEXT NOT NULL DEFAULT '[]';
   ALTER TABLE maps ADD COLUMN prop_light_overrides TEXT NOT NULL DEFAULT '{}';`,
  // Dado de inspiração guardado pelo personagem (JSON ou null; nota 0079).
  `ALTER TABLE characters ADD COLUMN inspiration TEXT NOT NULL DEFAULT 'null';`,
  // Alvos marcados pelas características (Quivering Palm; nota 0085).
  `ALTER TABLE characters ADD COLUMN marks TEXT NOT NULL DEFAULT '{}';`,
  // Inspiração Heroica do personagem (0 ou 1; nota 0112).
  `ALTER TABLE characters ADD COLUMN heroic_inspiration INTEGER NOT NULL DEFAULT 0;`,
  // Criatura invocada: quem invocou e de onde (JSON ou null; nota 0119).
  `ALTER TABLE tokens ADD COLUMN summon TEXT NOT NULL DEFAULT 'null';`,
  // A forma ativa do personagem: Wild Shape, Shapechange (JSON ou null; nota 0121).
  `ALTER TABLE characters ADD COLUMN form TEXT NOT NULL DEFAULT 'null';`,
  // Retrato/token do personagem (SHA-256 de imagem no AssetStore, ou NULL).
  `ALTER TABLE characters ADD COLUMN portrait TEXT;`,
  // A forma ativa do monstro (JSON ou null) e a Concentração da forma do personagem com quem conjurou (nota 0124).
  `ALTER TABLE tokens ADD COLUMN form TEXT NOT NULL DEFAULT 'null';
   UPDATE characters SET form = json_set(form, '$.concentration', json_object('characterId', id, 'spellId', json_extract(form, '$.concentration')))
     WHERE form <> 'null' AND json_type(form, '$.concentration') = 'text';`,
  // A forma do próprio Shape-Shift do monstro (JSON ou null; nota 0125).
  `ALTER TABLE tokens ADD COLUMN shift TEXT NOT NULL DEFAULT 'null';`,
  // As armadilhas escondidas no mapa (JSON; nota 0128).
  `ALTER TABLE maps ADD COLUMN traps TEXT NOT NULL DEFAULT '[]';`,
  // A viagem em andamento (JSON validado ao carregar; NULL sem viagem; nota 0134).
  `ALTER TABLE campaign ADD COLUMN travel TEXT;`,
  // Os projetos de fabricação do personagem (JSON; nota 0135).
  `ALTER TABLE characters ADD COLUMN crafting TEXT NOT NULL DEFAULT '[]';`,
  // A montaria e o debaixo d'água do token (nota 0136).
  `ALTER TABLE tokens ADD COLUMN mounted TEXT NOT NULL DEFAULT 'null';
   ALTER TABLE tokens ADD COLUMN underwater INTEGER NOT NULL DEFAULT 0;`,
  // O tamanho do token mudado por efeito (Enlarge/Reduce; nota 0143).
  `ALTER TABLE tokens ADD COLUMN resized TEXT NOT NULL DEFAULT 'null';`,
  // Ajustes de fontes embutidas no mapa (nota 0150).
  `ALTER TABLE maps ADD COLUMN prop_light_settings TEXT;`,
  // Biografia e personalidade privadas, em JSON (nota 0158).
  `ALTER TABLE characters ADD COLUMN biography TEXT NOT NULL DEFAULT '{}';`,
  // Diário do personagem (nota 0159).
  `ALTER TABLE characters ADD COLUMN journal TEXT NOT NULL DEFAULT '[]';`,
  // Grupos e estoque compartilhado (nota 0161).
  `ALTER TABLE campaign ADD COLUMN groups_json TEXT NOT NULL DEFAULT '{}';`,
  // Veículos cadastrados e carga (nota 0162).
  `ALTER TABLE campaign ADD COLUMN vehicles_json TEXT NOT NULL DEFAULT '{}';`,
  // Facções e renome (nota 0163).
  `ALTER TABLE campaign ADD COLUMN factions_json TEXT NOT NULL DEFAULT '{}';`,
  // Bastiões e histórico de turnos (nota 0164).
  `ALTER TABLE campaign ADD COLUMN bastions_json TEXT NOT NULL DEFAULT '{}';`,
  `ALTER TABLE campaign ADD COLUMN bastion_catalog_json TEXT NOT NULL DEFAULT '{}';`,
  `ALTER TABLE tokens ADD COLUMN npc_journal TEXT NOT NULL DEFAULT '{"text":"","revision":0}';`,
  `ALTER TABLE campaign ADD COLUMN sheet_preferences_json TEXT NOT NULL DEFAULT '{}';`,
  `ALTER TABLE characters ADD COLUMN movement_encumbrance INTEGER NOT NULL DEFAULT 0;`,
  `ALTER TABLE campaign ADD COLUMN encounters_json TEXT NOT NULL DEFAULT '{}';`,
  // Preparação do Mago (nota 0171): null mantém campanhas anteriores no modo legado.
  `ALTER TABLE characters ADD COLUMN wizard_preparation TEXT NOT NULL DEFAULT 'null';`,
  `ALTER TABLE tokens ADD COLUMN npc_inventory TEXT NOT NULL DEFAULT 'null';`,
  `ALTER TABLE tokens ADD COLUMN npc_biography TEXT NOT NULL DEFAULT '{}';`,
  `ALTER TABLE campaign ADD COLUMN banked_inspiration_json TEXT NOT NULL DEFAULT 'null';`,
  `ALTER TABLE campaign ADD COLUMN item_definition_drafts_json TEXT NOT NULL DEFAULT 'null';`,
  `ALTER TABLE campaign ADD COLUMN published_item_definitions_json TEXT NOT NULL DEFAULT 'null';`,
  // Identidades remotas ficam fora do estado da sessão (nota 0228).
  `CREATE TABLE player_identity_keys (player_id TEXT PRIMARY KEY, public_key TEXT NOT NULL) STRICT;`,
  // Catálogo de conteúdo de todos os tipos, uma linha por entrada (nota 0232). Os itens homebrew
  // das colunas antigas viram entradas do tipo item, com o mesmo id, revisão e estado.
  `CREATE TABLE content (id TEXT PRIMARY KEY, record TEXT NOT NULL) STRICT;
   INSERT INTO content (id, record)
     SELECT entry.key, json_object('id', entry.key, 'kind', 'item', 'status', 'draft',
       'revision', json_extract(entry.value, '$.revision'), 'definition', json(json_extract(entry.value, '$.definition')))
     FROM campaign, json_each(campaign.item_definition_drafts_json) AS entry
     WHERE json_type(campaign.item_definition_drafts_json) = 'object';
   INSERT INTO content (id, record)
     SELECT entry.key, json_object('id', entry.key, 'kind', 'item', 'status', 'published',
       'revision', json_extract(entry.value, '$.revision'), 'definition', json(json_extract(entry.value, '$.definition')))
     FROM campaign, json_each(campaign.published_item_definitions_json) AS entry
     WHERE json_type(campaign.published_item_definitions_json) = 'object';
   ALTER TABLE campaign DROP COLUMN item_definition_drafts_json;
   ALTER TABLE campaign DROP COLUMN published_item_definitions_json;`,
  `ALTER TABLE campaign ADD COLUMN spell_areas_json TEXT NOT NULL DEFAULT '{}';`,
  `ALTER TABLE maps ADD COLUMN pins TEXT NOT NULL DEFAULT '[]';`,
  `ALTER TABLE campaign ADD COLUMN shared_dice_json TEXT NOT NULL DEFAULT 'null';`,
  `ALTER TABLE campaign ADD COLUMN shared_dice_access TEXT;`,
  `ALTER TABLE campaign ADD COLUMN shared_dice_default_finish TEXT;`,
  `ALTER TABLE campaign ADD COLUMN shared_dice_default_effect TEXT;`,
  `ALTER TABLE campaign ADD COLUMN custom_dice_terms_json TEXT NOT NULL DEFAULT 'null';`,
  `ALTER TABLE campaign ADD COLUMN dice_roll_finishes_json TEXT NOT NULL DEFAULT 'null';`,
  `ALTER TABLE players ADD COLUMN shared_roll_finish TEXT;`,
  `ALTER TABLE campaign ADD COLUMN dice_roll_effects_json TEXT NOT NULL DEFAULT 'null';`,
  `ALTER TABLE tokens ADD COLUMN dice_finish TEXT;`,
  `ALTER TABLE campaign ADD COLUMN dice_role_styles_json TEXT NOT NULL DEFAULT 'null';`,
  `ALTER TABLE campaign ADD COLUMN world_dice_designs_json TEXT NOT NULL DEFAULT 'null';`,
  `ALTER TABLE tokens ADD COLUMN dice_styles TEXT NOT NULL DEFAULT 'null';`,
  `ALTER TABLE campaign ADD COLUMN pending_tray_rolls_json TEXT NOT NULL DEFAULT 'null';`,
  `ALTER TABLE campaign ADD COLUMN interactive_dice_policy TEXT;`,
  `ALTER TABLE tokens ADD COLUMN npc_death_saves TEXT NOT NULL DEFAULT 'null';`,
  `ALTER TABLE tokens ADD COLUMN npc_loyalty INTEGER CHECK (npc_loyalty BETWEEN 0 AND 20);`,
  `ALTER TABLE tokens ADD COLUMN npc_portrait TEXT;`,
  `ALTER TABLE tokens ADD COLUMN npc_public_biography TEXT;`,
  `UPDATE tokens SET npc_journal = CASE
      WHEN length(json_extract(npc_journal, '$.text')) > 0
      THEN json_array(json_object('id', id, 'title', 'Diário anterior', 'content', json_extract(npc_journal, '$.text'),
           'visibility', 'private', 'revision', max(1, json_extract(npc_journal, '$.revision')), 'updatedAt', 0))
      ELSE '[]' END WHERE json_type(npc_journal) = 'object';`,
  `ALTER TABLE tokens ADD COLUMN npc_hit_dice_spent INTEGER CHECK (npc_hit_dice_spent BETWEEN 0 AND 200);`,
  `ALTER TABLE campaign ADD COLUMN map_effects_json TEXT NOT NULL DEFAULT 'null';`,
  `ALTER TABLE campaign ADD COLUMN compendium_packages_json TEXT NOT NULL DEFAULT '[]';`,
  `ALTER TABLE maps ADD COLUMN grid_offset_x INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE maps ADD COLUMN grid_offset_y INTEGER NOT NULL DEFAULT 0;`,
  `ALTER TABLE campaign ADD COLUMN roll_tables_json TEXT NOT NULL DEFAULT 'null';`,
  `ALTER TABLE campaign ADD COLUMN monster_environments_json TEXT NOT NULL DEFAULT 'null';`,
  `ALTER TABLE campaign ADD COLUMN homebrew_rules_json TEXT NOT NULL DEFAULT 'null';`,
  `ALTER TABLE tokens ADD COLUMN look TEXT;`,
  `ALTER TABLE tokens ADD COLUMN miniature TEXT;`,
  `ALTER TABLE campaign ADD COLUMN campaign_sheets_json TEXT NOT NULL DEFAULT 'null';
   ALTER TABLE campaign ADD COLUMN stored_npcs_json TEXT NOT NULL DEFAULT 'null';
   ALTER TABLE tokens ADD COLUMN sheet_access TEXT NOT NULL DEFAULT '{}';`,
] as const;

export const CAMPAIGN_DB_SCHEMA_VERSION = CAMPAIGN_DB_MIGRATIONS.length;

export class CampaignDbError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CampaignDbError';
  }
}

const ContentRow = z.object({ id: z.string(), record: z.string() });
const CampaignRow = z.object({ campaign_sheets_json: z.string(), stored_npcs_json: z.string(), compendium_packages_json: z.string(), interactive_dice_policy: z.string().nullable(), pending_tray_rolls_json: z.string(), world_dice_designs_json: z.string(), dice_role_styles_json: z.string(), dice_roll_effects_json: z.string(), dice_roll_finishes_json: z.string(), custom_dice_terms_json: z.string(), shared_dice_default_effect: z.string().nullable(), shared_dice_default_finish: z.string().nullable(), shared_dice_access: z.string().nullable(), shared_dice_json: z.string(), id: z.string(), name: z.string(), active_map_id: z.string().nullable(), combat: z.string().nullable(), rest: z.string().nullable(), travel: z.string().nullable(), groups_json: z.string(), vehicles_json: z.string(), factions_json: z.string(), bastions_json: z.string(), bastion_catalog_json: z.string(), sheet_preferences_json: z.string(), encounters_json: z.string(), spell_areas_json: z.string(), banked_inspiration_json: z.string(), homebrew_rules_json: z.string(), map_effects_json: z.string(), roll_tables_json: z.string(), monster_environments_json: z.string() });
const PlayerRow = z.object({ id: z.string(), display_name: z.string(), role: z.string(), shared_roll_finish: z.string().nullable() });
const MapRow = z.object({ id: z.string(), name: z.string(), width: z.number(), height: z.number(), background: z.string().nullable(), cell_px: z.number().nullable(), grid_offset_x: z.number(), grid_offset_y: z.number(), scene_3d: z.string().nullable(), fog: z.string().nullable(), walls: z.string(), lighting: z.string(), lights: z.string(), prop_light_overrides: z.string(), prop_light_settings: z.string().nullable(), traps: z.string(), pins: z.string() });
const TokenRow = z.object({
  id: z.string(),
  map_id: z.string(),
  name: z.string(),
  x: z.number(),
  y: z.number(),
  size: z.string(),
  monster_id: z.string().nullable(),
  image: z.string().nullable(),
  sheet_access: z.string(),
  owner_ids: z.string(),
  character_id: z.string().nullable(),
  hp: z.string().nullable(),
  conditions: z.string(),
  vision_feet: z.number().nullable(),
  rotation: z.number(),
  elevation: z.number(),
  spell_effects: z.string(),
  uses: z.string(),
  concentration: z.string(),
  summon: z.string(),
  form: z.string(),
  shift: z.string(),
  mounted: z.string(),
  underwater: z.number(),
  resized: z.string(),
  hidden: z.number(),
  dead: z.number(),
  npc_journal: z.string(),
  npc_inventory: z.string(),
  npc_biography: z.string(),
  dice_finish: z.string().nullable(),
  dice_styles: z.string(),
  npc_death_saves: z.string(),
  npc_loyalty: z.int().nullable(),
  npc_portrait: z.string().nullable(),
  npc_public_biography: z.string().nullable(),
  npc_hit_dice_spent: z.int().nullable(),
  look: z.string().nullable(),
  miniature: z.string().nullable(),
});
const ChatRow = z.object({ entry: z.string() });
const CharacterRow = z.object({ id: z.string(), owner_id: z.string(), name: z.string(), build: z.string(), inventory: z.string(), adjustments: z.string(), hp: z.string(), conditions: z.string(), death_saves: z.string(), concentration: z.string(), hit_dice_spent: z.string(), spell_slots_spent: z.string(), resources_spent: z.string(), inspiration: z.string(), marks: z.string(), heroic_inspiration: z.number(), form: z.string(), portrait: z.string().nullable(), crafting: z.string(), biography: z.string(), journal: z.string(), movement_encumbrance: z.number(), wizard_preparation: z.string() });
const ChatTailRow = z.object({ seq: z.number(), id: z.string() }).optional();

/** Dados do estado final: várias operações da mesma linha resultam numa gravação. */
function* affectedRows<T>(rows: Record<string, T>, ids: ReadonlySet<string> | undefined): Generator<[string, T]> {
  if (ids === undefined) {
    yield* Object.entries(rows);
    return;
  }
  for (const id of ids) {
    if (Object.hasOwn(rows, id)) {
      const row = rows[id];
      if (row !== undefined) yield [id, row];
    }
  }
}

export class CampaignDb {
  private needsFullSave = false;

  private constructor(
    private readonly db: Database,
    readonly migration: MigrateResult,
  ) {}

  /** Cria o arquivo de uma campanha nova. */
  static create(path: string, campaign: SessionState['campaign'], now: number): CampaignDb {
    const store = CampaignDb.open(path);
    if (store.hasCampaign()) {
      store.close();
      throw new CampaignDbError('Já existe uma campanha neste arquivo');
    }
    store.db.prepare('INSERT INTO campaign (id, name, created_at, active_map_id) VALUES (?, ?, ?, NULL)').run(campaign.id, campaign.name, now);
    return store;
  }

  /** Consulta só os descritores, sem migrar ou alterar a data de abertura da campanha. */
  static usesStudioRevision(path: string, campaignId: string, revision: string): boolean {
    const db = openReadOnlyDatabase(path);
    try {
      const version = userVersion(db);
      if (version < 1 || version > CAMPAIGN_DB_SCHEMA_VERSION) throw new CampaignDbError('Versão de campanha desconhecida.');
      const hasPackages = db.prepare('PRAGMA table_info(campaign)').all().some(column => column.name === 'compendium_packages_json');
      if (!hasPackages && version === CAMPAIGN_DB_SCHEMA_VERSION) throw new CampaignDbError('Campanha incompleta.');
      const row = db.prepare(hasPackages ? 'SELECT id, compendium_packages_json FROM campaign' : 'SELECT id FROM campaign').get();
      if (row?.id !== campaignId) throw new CampaignDbError('Identidade de campanha divergente.');
      if (!hasPackages) return false;
      const raw = z.string().parse(row.compendium_packages_json);
      return ActiveStudioPackagesSchema.parse(JSON.parse(raw)).some(pkg => pkg.revision === revision);
    } finally { db.close(); }
  }

  /** Abre (e migra, se preciso) o arquivo de uma campanha. */
  static open(path: string): CampaignDb {
    const db = openDatabase(path);
    try {
      return new CampaignDb(db, migrate(db, CAMPAIGN_DB_MIGRATIONS, path === ':memory:' ? undefined : path));
    } catch (err: unknown) {
      db.close();
      throw err;
    }
  }

  close(): void {
    this.db.close();
  }

  playerIdentityKey(playerId: string): string | undefined {
    const row = this.db.prepare('SELECT public_key FROM player_identity_keys WHERE player_id = ?').get(playerId);
    return row ? z.object({ public_key: z.string().regex(/^[0-9a-f]{88}$/) }).parse(row).public_key : undefined;
  }

  registerPlayerIdentityKey(playerId: string, publicKey: string): void {
    this.db.prepare('INSERT INTO player_identity_keys (player_id, public_key) VALUES (?, ?)').run(playerId, publicKey);
  }

  recoveryPlayers() {
    const rows = this.db.prepare("SELECT id, display_name FROM players WHERE role = 'player' ORDER BY display_name").all();
    return rows.map(row => {
      const { id, display_name: displayName } = z.object({ id: z.uuid(), display_name: z.string() }).parse(row);
      return { id, displayName, previous: this.playerIdentityKey(id) ?? null };
    });
  }

  approvePlayerKey(id: string, previous: string | null, publicKey: string): void {
    transaction(this.db, () => {
      const player = this.recoveryPlayers().find(p => p.id === id);
      if (!player || player.previous !== previous) throw new CampaignDbError('Vínculo desatualizado');
      if (previous === null) this.registerPlayerIdentityKey(id, publicKey);
      else this.db.prepare('UPDATE player_identity_keys SET public_key = ? WHERE player_id = ?').run(publicKey, id);
    });
  }

  private hasCampaign(): boolean {
    return this.db.prepare('SELECT 1 FROM campaign').get() !== undefined;
  }

  /**
   * O estado salvo, validado pelo schema do protocolo. Ninguém está conectado
   * num estado carregado: as conexões são da sessão, não da campanha.
   */
  load(): SessionState {
    const campaignRow = this.db.prepare('SELECT id, name, active_map_id, combat, rest, travel, interactive_dice_policy, pending_tray_rolls_json, world_dice_designs_json, dice_role_styles_json, dice_roll_effects_json, dice_roll_finishes_json, custom_dice_terms_json, shared_dice_default_effect, shared_dice_default_finish, shared_dice_access, shared_dice_json, groups_json, vehicles_json, factions_json, bastions_json, bastion_catalog_json, sheet_preferences_json, encounters_json, spell_areas_json, banked_inspiration_json, homebrew_rules_json, map_effects_json, roll_tables_json, monster_environments_json, compendium_packages_json, campaign_sheets_json, stored_npcs_json FROM campaign').get();
    if (!campaignRow) throw new CampaignDbError('Arquivo sem campanha');
    const campaign = CampaignRow.parse(campaignRow);

    const players = Object.fromEntries(
      this.db
        .prepare('SELECT id, display_name, role, shared_roll_finish FROM players')
        .all()
        .map((row) => {
          const p = PlayerRow.parse(row);
          return [p.id, { displayName: p.display_name, role: p.role, connected: false, ...(p.shared_roll_finish === null ? {} : { sharedRollFinish: p.shared_roll_finish }) }];
        }),
    );
    const maps = Object.fromEntries(
      this.db
        .prepare('SELECT id, name, width, height, background, cell_px, grid_offset_x, grid_offset_y, scene_3d, fog, walls, lighting, lights, prop_light_overrides, prop_light_settings, traps, pins FROM maps')
        .all()
        .map((row) => {
          const m = MapRow.parse(row);
          const fog: unknown = m.fog === null ? defaultMapFog(m.width, m.height) : JSON.parse(m.fog);
          const walls: unknown = JSON.parse(m.walls);
          const lighting: unknown = JSON.parse(m.lighting);
          const lights: unknown = JSON.parse(m.lights);
          const propLightOverrides: unknown = JSON.parse(m.prop_light_overrides);
          return [m.id, { id: m.id, name: m.name, width: m.width, height: m.height, background: m.background, cellPx: m.cell_px, ...(m.grid_offset_x !== 0 ? { gridOffsetX: m.grid_offset_x } : {}), ...(m.grid_offset_y !== 0 ? { gridOffsetY: m.grid_offset_y } : {}), scene3d: m.scene_3d, fog, walls, lighting, lights, propLightOverrides, ...(m.prop_light_settings === null ? {} : { propLightSettings: JSON.parse(m.prop_light_settings) as unknown }), traps: JSON.parse(m.traps) as unknown, pins: JSON.parse(m.pins) as unknown }];
        }),
    );
    const tokens = Object.fromEntries(
      this.db
        .prepare('SELECT id, map_id, name, x, y, size, monster_id, image, owner_ids, character_id, hp, conditions, vision_feet, rotation, elevation, spell_effects, uses, concentration, summon, form, shift, mounted, underwater, resized, hidden, dead, npc_journal, npc_inventory, npc_biography, dice_finish, dice_styles, npc_death_saves, npc_loyalty, npc_portrait, npc_public_biography, npc_hit_dice_spent, look, miniature, sheet_access FROM tokens')
        .all()
        .map((row) => {
          const t = TokenRow.parse(row);
          const ownerIds: unknown = JSON.parse(t.owner_ids);
          return [
            t.id,
            {
              id: t.id,
              mapId: t.map_id,
              name: t.name,
              position: { x: t.x, y: t.y },
              size: t.size,
              monsterId: t.monster_id,
              image: t.image,
              ...z.strictObject({ readerIds: z.array(z.string()).optional(), folder: z.string().optional() }).parse(JSON.parse(t.sheet_access)),
              ownerIds,
              characterId: t.character_id,
              hp: t.hp === null ? null : (JSON.parse(t.hp) as unknown),
              conditions: JSON.parse(t.conditions) as unknown,
              visionFeet: t.vision_feet,
              rotation: t.rotation,
              elevation: t.elevation,
              spellEffects: JSON.parse(t.spell_effects) as unknown,
              uses: JSON.parse(t.uses) as unknown,
              concentration: JSON.parse(t.concentration) as unknown,
              summon: JSON.parse(t.summon) as unknown,
              form: JSON.parse(t.form) as unknown,
              shift: JSON.parse(t.shift) as unknown,
              mounted: JSON.parse(t.mounted) as unknown,
              underwater: t.underwater === 1,
              resized: JSON.parse(t.resized) as unknown,
              hidden: t.hidden !== 0,
              dead: t.dead !== 0,
              ...(t.dice_finish === null ? {} : { diceFinish: t.dice_finish }),
              ...(t.npc_loyalty === null ? {} : { npcLoyalty: t.npc_loyalty }),
              ...(t.look === null ? {} : { look: JSON.parse(t.look) as unknown }),
              ...(t.miniature === null ? {} : { miniature: JSON.parse(t.miniature) as unknown }),
              ...(t.npc_portrait === null ? {} : { npcPortrait: JSON.parse(t.npc_portrait) as unknown }),
              ...(t.npc_public_biography === null ? {} : { npcPublicBiography: t.npc_public_biography }),
              ...(t.npc_hit_dice_spent === null ? {} : { npcHitDiceSpent: t.npc_hit_dice_spent }),
              ...(t.npc_death_saves === 'null' ? {} : { npcDeathSaves: JSON.parse(t.npc_death_saves) as unknown }),
              ...(t.dice_styles === 'null' ? {} : { diceStyles: JSON.parse(t.dice_styles) as unknown }),
              ...(t.character_id === null && t.monster_id !== null ? { npcJournal: JSON.parse(t.npc_journal) as unknown, npcBiography: JSON.parse(t.npc_biography) as unknown, ...(t.npc_inventory === 'null' ? {} : { npcInventory: JSON.parse(t.npc_inventory) as unknown }) } : {}),
            },
          ];
        }),
    );
    const characters = Object.fromEntries(
      this.db
        .prepare('SELECT id, owner_id, name, build, inventory, adjustments, hp, conditions, death_saves, concentration, hit_dice_spent, spell_slots_spent, resources_spent, inspiration, marks, heroic_inspiration, form, portrait, crafting, biography, journal, movement_encumbrance, wizard_preparation FROM characters')
        .all()
        .map((row) => {
          const c = CharacterRow.parse(row);
          const build: unknown = JSON.parse(c.build);
          const inventory: unknown = JSON.parse(c.inventory);
          const adjustments: unknown = JSON.parse(c.adjustments);
          const hp: unknown = JSON.parse(c.hp);
          const conditions: unknown = JSON.parse(c.conditions);
          const deathSaves: unknown = JSON.parse(c.death_saves);
          const concentration: unknown = JSON.parse(c.concentration);
          const hitDiceSpent: unknown = JSON.parse(c.hit_dice_spent);
          const spellSlotsSpent: unknown = JSON.parse(c.spell_slots_spent);
          const resourcesSpent: unknown = JSON.parse(c.resources_spent);
          const inspiration: unknown = JSON.parse(c.inspiration);
          const marks: unknown = JSON.parse(c.marks);
          return [c.id, { id: c.id, ownerId: c.owner_id, name: c.name, ...(typeof build === 'object' ? build : {}), inventory, hp, adjustments, conditions, deathSaves, concentration, hitDiceSpent, spellSlotsSpent, resourcesSpent, inspiration, marks, heroicInspiration: c.heroic_inspiration === 1, form: JSON.parse(c.form) as unknown, portrait: c.portrait, crafting: JSON.parse(c.crafting) as unknown, biography: JSON.parse(c.biography) as unknown, journal: JSON.parse(c.journal) as unknown, movementEncumbrance: c.movement_encumbrance !== 0, ...(c.wizard_preparation === 'null' ? {} : { wizardPreparation: JSON.parse(c.wizard_preparation) as unknown }) }];
        }),
    );
    const chat = this.db
      .prepare('SELECT entry FROM chat ORDER BY seq')
      .all()
      .map((row): unknown => JSON.parse(ChatRow.parse(row).entry));

    const contentRows = this.db.prepare('SELECT id, record FROM content').all().map((row) => ContentRow.parse(row));
    const content = contentRows.length === 0 ? undefined
      : Object.fromEntries(contentRows.map((row) => [row.id, JSON.parse(row.record) as unknown]));
    const parsed = SessionStateSchema.safeParse({ ...(campaign.interactive_dice_policy === null ? {} : { interactiveDicePolicy: campaign.interactive_dice_policy }), ...(campaign.pending_tray_rolls_json === 'null' ? {} : { pendingTrayRolls: JSON.parse(campaign.pending_tray_rolls_json) as unknown }), ...(campaign.world_dice_designs_json === 'null' ? {} : { worldDiceDesigns: JSON.parse(campaign.world_dice_designs_json) as unknown }), ...(campaign.dice_role_styles_json === 'null' ? {} : { diceRoleStyles: JSON.parse(campaign.dice_role_styles_json) as unknown }), ...(campaign.dice_roll_effects_json === 'null' ? {} : { diceRollEffects: JSON.parse(campaign.dice_roll_effects_json) as unknown }), ...(campaign.dice_roll_finishes_json === 'null' ? {} : { diceRollFinishes: JSON.parse(campaign.dice_roll_finishes_json) as unknown }), ...(campaign.custom_dice_terms_json === 'null' ? {} : { customDiceTerms: JSON.parse(campaign.custom_dice_terms_json) as unknown }), ...(campaign.shared_dice_default_effect === null ? {} : { sharedDiceDefaultEffect: campaign.shared_dice_default_effect }), ...(campaign.shared_dice_default_finish === null ? {} : { sharedDiceDefaultFinish: campaign.shared_dice_default_finish }), ...(campaign.shared_dice_access === null ? {} : { sharedDiceAccess: campaign.shared_dice_access }), ...(campaign.shared_dice_json === 'null' ? {} : { sharedDice: JSON.parse(campaign.shared_dice_json) as unknown }), campaign: { id: campaign.id, name: campaign.name }, players, chat, maps, activeMapId: campaign.active_map_id, tokens, characters, groups: JSON.parse(campaign.groups_json) as unknown, vehicles: JSON.parse(campaign.vehicles_json) as unknown, factions: JSON.parse(campaign.factions_json) as unknown, bastions: JSON.parse(campaign.bastions_json) as unknown, bastionCatalog: JSON.parse(campaign.bastion_catalog_json) as unknown, sheetPreferences: JSON.parse(campaign.sheet_preferences_json) as unknown, encounters: JSON.parse(campaign.encounters_json) as unknown, ...(content === undefined ? {} : { content }), ...(campaign.compendium_packages_json === '[]' ? {} : { compendiumPackages: JSON.parse(campaign.compendium_packages_json) as unknown }), ...(campaign.banked_inspiration_json === 'null' ? {} : {bankedInspiration: JSON.parse(campaign.banked_inspiration_json) as unknown}), ...(campaign.homebrew_rules_json === 'null' ? {} : { homebrewRules: JSON.parse(campaign.homebrew_rules_json) as unknown }), ...(campaign.map_effects_json === 'null' ? {} : { mapEffects: JSON.parse(campaign.map_effects_json) as unknown }), ...(campaign.campaign_sheets_json === 'null' ? {} : { campaignSheets: JSON.parse(campaign.campaign_sheets_json) as unknown }), ...(campaign.stored_npcs_json === 'null' ? {} : { storedNpcs: JSON.parse(campaign.stored_npcs_json) as unknown }), ...(campaign.roll_tables_json === 'null' ? {} : { rollTables: JSON.parse(campaign.roll_tables_json) as unknown }), ...(campaign.monster_environments_json === 'null' ? {} : { monsterEnvironments: JSON.parse(campaign.monster_environments_json) as unknown }), proposals: {}, pendingSaves: {}, pendingAttacks: {}, pendingInspirations: {}, pendingZeroHp: {}, templates: JSON.parse(campaign.spell_areas_json) as unknown, combat: campaign.combat === null ? null : (JSON.parse(campaign.combat) as unknown), rest: campaign.rest === null ? null : (JSON.parse(campaign.rest) as unknown), travel: campaign.travel === null ? null : (JSON.parse(campaign.travel) as unknown) });
    if (!parsed.success) throw new CampaignDbError(`Arquivo da campanha inválido: ${parsed.error.issues[0]?.message ?? 'erro desconhecido'}`);
    return parsed.data;
  }

  /**
   * Grava as linhas e colunas afetadas numa transação. Sem patch (ou após
   * uma falha), sincroniza a campanha inteira. O histórico só recebe novas entradas.
   */
  save(state: SessionState, ops?: readonly PatchOp[]): void {
    const changes = !this.needsFullSave && ops !== undefined ? campaignChanges(ops) : undefined;
    if (changes && changes.fields.size === 0 && !changes.chat &&
        Object.values(changes.rows).every((ids) => ids.size === 0)) return;
    try {
      this.write(state, changes);
      this.needsFullSave = false;
    } catch (err: unknown) {
      // A sessão segue em memória. O próximo patch sozinho não cobre estas escritas.
      this.needsFullSave = true;
      throw err;
    }
  }

  private write(state: SessionState, changes: ReturnType<typeof campaignChanges>): void {
    const { db } = this;
    transaction(db, () => {
      const columns = changes ? [...changes.fields].map((field) => campaignColumns[field]) : Object.values(campaignColumns);
      if (columns.length > 0) {
        // Os identificadores SQL vêm só da tabela estática campaignColumns.
        db.prepare(`UPDATE campaign SET ${columns.map(([column]) => `${column} = ?`).join(', ')}`)
          .run(...columns.map(([, value]) => value(state)));
      }

      if (!changes || changes.rows.players.size > 0) {
        const upsertPlayer = db.prepare(
          'INSERT INTO players (id, display_name, role, shared_roll_finish) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET display_name = excluded.display_name, role = excluded.role, shared_roll_finish = excluded.shared_roll_finish',
        );
        for (const [id, p] of affectedRows(state.players, changes?.rows.players)) upsertPlayer.run(id, p.displayName, p.role, p.sharedRollFinish ?? null);
      }

      if (!changes || changes.rows.maps.size > 0) {
        const upsertMap = db.prepare(
          `INSERT INTO maps (id, name, width, height, background, cell_px, grid_offset_x, grid_offset_y, scene_3d, fog, walls, lighting, lights, prop_light_overrides, prop_light_settings, traps, pins) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET name = excluded.name, width = excluded.width, height = excluded.height, background = excluded.background, cell_px = excluded.cell_px, grid_offset_x = excluded.grid_offset_x, grid_offset_y = excluded.grid_offset_y, scene_3d = excluded.scene_3d, fog = excluded.fog, walls = excluded.walls, lighting = excluded.lighting, lights = excluded.lights, prop_light_overrides = excluded.prop_light_overrides, prop_light_settings = excluded.prop_light_settings, traps = excluded.traps, pins = excluded.pins`,
        );
        for (const [, m] of affectedRows(state.maps, changes?.rows.maps)) upsertMap.run(m.id, m.name, m.width, m.height, m.background, m.cellPx, m.gridOffsetX ?? 0, m.gridOffsetY ?? 0, m.scene3d, JSON.stringify(m.fog), JSON.stringify(m.walls), JSON.stringify(m.lighting), JSON.stringify(m.lights), JSON.stringify(m.propLightOverrides), m.propLightSettings === undefined ? null : JSON.stringify(m.propLightSettings), JSON.stringify(m.traps), JSON.stringify(m.pins));
      }

      if (!changes || changes.rows.tokens.size > 0) {
        this.removeDeleted('tokens', state.tokens, changes?.rows.tokens);
        const upsertToken = db.prepare(
          `INSERT INTO tokens (id, map_id, name, x, y, size, monster_id, image, owner_ids, character_id, hp, conditions, vision_feet, rotation, elevation, spell_effects, uses, concentration, summon, form, shift, mounted, underwater, resized, hidden, dead, npc_journal, npc_inventory, npc_biography, dice_finish, dice_styles, npc_death_saves, npc_loyalty, npc_portrait, npc_public_biography, npc_hit_dice_spent, look, miniature, sheet_access) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET map_id = excluded.map_id, name = excluded.name, x = excluded.x, y = excluded.y, size = excluded.size,
             monster_id = excluded.monster_id, image = excluded.image, owner_ids = excluded.owner_ids, character_id = excluded.character_id, hp = excluded.hp,
             conditions = excluded.conditions, vision_feet = excluded.vision_feet, rotation = excluded.rotation, elevation = excluded.elevation, spell_effects = excluded.spell_effects, uses = excluded.uses, concentration = excluded.concentration, summon = excluded.summon, form = excluded.form, shift = excluded.shift, mounted = excluded.mounted, underwater = excluded.underwater, resized = excluded.resized, hidden = excluded.hidden, dead = excluded.dead, npc_journal = excluded.npc_journal, npc_inventory = excluded.npc_inventory, npc_biography = excluded.npc_biography, dice_finish = excluded.dice_finish, dice_styles = excluded.dice_styles, npc_death_saves = excluded.npc_death_saves, npc_loyalty = excluded.npc_loyalty, npc_portrait = excluded.npc_portrait, npc_public_biography = excluded.npc_public_biography, npc_hit_dice_spent = excluded.npc_hit_dice_spent, look = excluded.look, miniature = excluded.miniature, sheet_access = excluded.sheet_access`,
        );
        for (const [, t] of affectedRows(state.tokens, changes?.rows.tokens)) {
          upsertToken.run(t.id, t.mapId, t.name, t.position.x, t.position.y, t.size, t.monsterId, t.image, JSON.stringify(t.ownerIds), t.characterId, t.hp === null ? null : JSON.stringify(t.hp), JSON.stringify(t.conditions), t.visionFeet, t.rotation, t.elevation, JSON.stringify(t.spellEffects), JSON.stringify(t.uses), JSON.stringify(t.concentration), JSON.stringify(t.summon), JSON.stringify(t.form), JSON.stringify(t.shift), JSON.stringify(t.mounted), t.underwater ? 1 : 0, JSON.stringify(t.resized), t.hidden ? 1 : 0, t.dead ? 1 : 0, JSON.stringify(t.npcJournal ?? []), JSON.stringify(t.npcInventory ?? null), JSON.stringify(t.npcBiography ?? {}), t.diceFinish ?? null, JSON.stringify(t.diceStyles ?? null), JSON.stringify(t.npcDeathSaves ?? null), t.npcLoyalty ?? null, t.npcPortrait === undefined ? null : JSON.stringify(t.npcPortrait), t.npcPublicBiography ?? null, t.npcHitDiceSpent ?? null, t.look === undefined ? null : JSON.stringify(t.look), t.miniature === undefined ? null : JSON.stringify(t.miniature), JSON.stringify({ readerIds: t.readerIds, folder: t.folder }));
        }
      }

      // Remover mapas só após mover os tokens: a FK apaga os tokens restantes em cascata.
      this.removeDeleted('maps', state.maps, changes?.rows.maps);

      if (!changes || changes.rows.content.size > 0) {
        this.removeDeleted('content', state.content ?? {}, changes?.rows.content);
        const upsertContent = db.prepare('INSERT INTO content (id, record) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET record = excluded.record');
        for (const [id, record] of affectedRows(state.content ?? {}, changes?.rows.content)) upsertContent.run(id, JSON.stringify(record));
      }

      if (!changes || changes.rows.characters.size > 0) {
        this.removeDeleted('characters', state.characters, changes?.rows.characters);
        const upsertCharacter = db.prepare(
          `INSERT INTO characters (id, owner_id, name, build, inventory, adjustments, hp, conditions, death_saves, concentration, hit_dice_spent, spell_slots_spent, resources_spent, inspiration, marks, heroic_inspiration, form, portrait, crafting, biography, journal, movement_encumbrance, wizard_preparation) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET owner_id = excluded.owner_id, name = excluded.name, build = excluded.build, inventory = excluded.inventory,
             adjustments = excluded.adjustments, hp = excluded.hp, conditions = excluded.conditions, death_saves = excluded.death_saves, concentration = excluded.concentration, hit_dice_spent = excluded.hit_dice_spent, spell_slots_spent = excluded.spell_slots_spent, resources_spent = excluded.resources_spent, inspiration = excluded.inspiration, marks = excluded.marks, heroic_inspiration = excluded.heroic_inspiration, form = excluded.form, portrait = excluded.portrait, crafting = excluded.crafting, biography = excluded.biography, journal = excluded.journal, movement_encumbrance = excluded.movement_encumbrance, wizard_preparation = excluded.wizard_preparation`,
        );
        for (const [, c] of affectedRows(state.characters, changes?.rows.characters)) {
          upsertCharacter.run(c.id, c.ownerId, c.name, JSON.stringify({ editorIds: c.editorIds, readerIds: c.readerIds, folder: c.folder, baseScores: c.baseScores, rolledScores: c.rolledScores, steps: c.steps, equipmentClaims: c.equipmentClaims, spellClassSources: c.spellClassSources, druidPreparation: c.druidPreparation, diceFinish: c.diceFinish, diceStyles: c.diceStyles }), JSON.stringify(c.inventory), JSON.stringify(c.adjustments), JSON.stringify(c.hp), JSON.stringify(c.conditions), JSON.stringify(c.deathSaves), JSON.stringify(c.concentration), JSON.stringify(c.hitDiceSpent), JSON.stringify(c.spellSlotsSpent), JSON.stringify(c.resourcesSpent), JSON.stringify(c.inspiration), JSON.stringify(c.marks), c.heroicInspiration ? 1 : 0, JSON.stringify(c.form), c.portrait, JSON.stringify(c.crafting), JSON.stringify(c.biography ?? {}), JSON.stringify(c.journal ?? []), c.movementEncumbrance ? 1 : 0, JSON.stringify(c.wizardPreparation ?? null));
        }
      }

      if (!changes || changes.chat) {
        // O histórico pode ter sido limpo e recebido novas mensagens entre gravações.
        const tail = ChatTailRow.parse(db.prepare('SELECT seq, id FROM chat ORDER BY seq DESC LIMIT 1').get());
        let saved = 0;
        if (tail && state.chat[tail.seq]?.id === tail.id) saved = tail.seq + 1;
        else if (tail) db.exec('DELETE FROM chat');
        const insertEntry = db.prepare('INSERT INTO chat (seq, id, entry) VALUES (?, ?, ?)');
        state.chat.slice(saved).forEach((entry: ChatEntry, i) => insertEntry.run(saved + i, entry.id, JSON.stringify(entry)));
      }
    });
  }

  private removeDeleted(table: 'maps' | 'tokens' | 'characters' | 'content', rows: object, ids: ReadonlySet<string> | undefined): void {
    if (ids === undefined) {
      this.removeMissing(table, Object.keys(rows));
    } else if (ids.size > 0) {
      const remove = this.db.prepare(`DELETE FROM ${table} WHERE id = ?`);
      for (const id of ids) if (!Object.hasOwn(rows, id)) remove.run(id);
    }
  }

  private removeMissing(table: 'maps' | 'tokens' | 'characters' | 'content', keep: readonly string[]): void {
    const existing = this.db
      .prepare(`SELECT id FROM ${table}`)
      .all()
      .map((row) => z.object({ id: z.string() }).parse(row).id);
    const keepSet = new Set(keep);
    const remove = this.db.prepare(`DELETE FROM ${table} WHERE id = ?`);
    for (const id of existing) if (!keepSet.has(id)) remove.run(id);
  }
}
