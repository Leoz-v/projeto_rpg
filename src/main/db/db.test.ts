import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultMapFog, defaultMapLighting, toPointer, type SessionState } from '../../shared/protocol';
import { APP_DB_SCHEMA_VERSION, AppDb } from './app-db';
import { CAMPAIGN_DB_MIGRATIONS, CAMPAIGN_DB_SCHEMA_VERSION, CampaignDb, CampaignDbError } from './campaign-db';
import { CampaignLibrary, CampaignNotFoundError } from './library';
import { DatabaseTooNewError, migrate } from './migrate';
import { type Database, openDatabase, userVersion } from './sqlite';
import { readRecovery, recoveryDetails } from '../recovery';
import { makeToken } from '../../shared/protocol/test-fixtures';

/** Integração das migrações e dos repositórios SQLite (CLAUDE.md: testes de migração). */

const dirs: string[] = [];
const tempDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'vtt-db-'));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const V1 = 'CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT NOT NULL) STRICT;';
const V2 = 'ALTER TABLE notes ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;';

describe('migrate', () => {
  it('applies the missing migrations in order and records user_version', () => {
    const db = openDatabase(':memory:');
    expect(migrate(db, [V1, V2])).toEqual({ from: 0, to: 2 });
    expect(userVersion(db)).toBe(2);
    db.prepare('INSERT INTO notes (text, pinned) VALUES (?, ?)').run('oi', 1);
    expect(migrate(db, [V1, V2])).toEqual({ from: 2, to: 2 });
    db.close();
  });

  it('backs up an existing database before changing its schema, but not a new one', () => {
    const path = join(tempDir(), 'campanha.db');
    const first = openDatabase(path);
    expect(migrate(first, [V1], path).backup).toBeUndefined();
    first.prepare('INSERT INTO notes (text) VALUES (?)').run('antes da migração');
    first.close();

    const second = openDatabase(path);
    const result = migrate(second, [V1, V2], path);
    second.close();
    expect(result).toEqual({ from: 1, to: 2, backup: `${path}.bak` });

    // O backup tem os dados e o esquema antigo.
    const backup = openDatabase(`${path}.bak`);
    expect(userVersion(backup)).toBe(1);
    expect(backup.prepare('SELECT text FROM notes').all()).toEqual([{ text: 'antes da migração' }]);
    backup.close();
  });

  it('refuses a database created by a newer app', () => {
    const db = openDatabase(':memory:');
    migrate(db, [V1, V2]);
    expect(() => migrate(db, [V1])).toThrow(DatabaseTooNewError);
    expect(() => migrate(db, [V1])).toThrow('Atualize o app');
    db.close();
  });

  it('leaves a new database empty when any of its migrations fails', () => {
    const db = openDatabase(':memory:');
    expect(() => migrate(db, [V1, 'SELECT * FROM tabela_que_nao_existe;'])).toThrow();
    expect(userVersion(db)).toBe(0);
    expect(db.prepare('SELECT name FROM sqlite_schema').all()).toEqual([]);
    migrate(db, [V1, V2]);
    expect(userVersion(db)).toBe(2);
    db.close();
  });

  it('builds the same campaign schema in one transaction or one migration at a time', () => {
    const schema = (db: Database) => db.prepare('SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name').all();
    const fresh = openDatabase(':memory:');
    migrate(fresh, CAMPAIGN_DB_MIGRATIONS);
    const stepped = openDatabase(':memory:');
    CAMPAIGN_DB_MIGRATIONS.forEach((_, i) => migrate(stepped, CAMPAIGN_DB_MIGRATIONS.slice(0, i + 1)));
    expect(schema(fresh)).toEqual(schema(stepped));
    expect(userVersion(fresh)).toBe(CAMPAIGN_DB_SCHEMA_VERSION);
    fresh.close();
    stepped.close();
  });

  it('rolls back a failing migration and keeps the previous version', () => {
    const db = openDatabase(':memory:');
    migrate(db, [V1]);
    expect(() => migrate(db, [V1, 'ALTER TABLE notes ADD COLUMN x INTEGER; SELECT * FROM tabela_que_nao_existe;'])).toThrow();
    expect(userVersion(db)).toBe(1);
    expect(db.prepare("SELECT name FROM pragma_table_info('notes') WHERE name = 'x'").all()).toEqual([]);
    db.close();
  });

  it('turns on WAL and foreign keys', () => {
    const db = openDatabase(join(tempDir(), 'x.db'));
    expect(db.prepare('PRAGMA journal_mode').get()).toEqual({ journal_mode: 'wal' });
    expect(db.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
    db.close();
  });
});

describe('AppDb', () => {
  it('creates the schema and keeps the player id', () => {
    const app = AppDb.open(':memory:');
    expect(app.migration.to).toBe(APP_DB_SCHEMA_VERSION);
    expect(app.playerId()).toBe(app.playerId());
    app.close();
  });

  it('merges preferences and ignores a corrupted value', () => {
    const path = join(tempDir(), 'app.db');
    const app = AppDb.open(path);
    expect(app.preferences()).toEqual({});
    app.savePreferences({ displayName: 'Ana' });
    expect(app.savePreferences({ lastAddress: '100.64.0.7:47820', lastMaxPlayers: 12 })).toEqual({ displayName: 'Ana', lastAddress: '100.64.0.7:47820', lastMaxPlayers: 12 });
    app.close();

    const raw = openDatabase(path);
    raw.prepare("UPDATE settings SET value = '{nao é json' WHERE key = 'preferences'").run();
    raw.close();
    const reopened = AppDb.open(path);
    expect(reopened.preferences()).toEqual({});
    reopened.close();
  });

  it('persists an optional native menu preference without discarding other preferences', () => {
    const path = join(tempDir(), 'app.db');
    const db = AppDb.open(path);
    expect(db.showWindowMenuBar()).toBe(false);
    expect(db.windowStartupMode()).toBe('maximized');
    db.savePreferences({ displayName: 'Ana', lastPort: 47820 });
    db.setWindowMenuBar(true);
    db.setWindowStartupMode('normal');
    db.close();
    const reopened = AppDb.open(path);
    expect(reopened.preferences()).toEqual({ displayName: 'Ana', lastPort: 47820 });
    expect(reopened.showWindowMenuBar()).toBe(true);
    expect(reopened.windowStartupMode()).toBe('normal');
    reopened.setWindowMenuBar(false);
    expect(reopened.showWindowMenuBar()).toBe(false);
    reopened.close();
  });

  it('preserves interface scale and placement independently and forgets placement when disabled', () => {
    const path = join(tempDir(), 'app.db');
    const db = AppDb.open(path);
    const placement = { displayId: 2, workArea: { x: -1920, y: 0, width: 1920, height: 1040 },
      bounds: { x: -1800, y: 100, width: 1000, height: 760 } };
    expect(db.windowInterfaceScale()).toBe(100);
    expect(db.rememberWindowPlacement()).toBe(true);
    expect(db.windowPlacement()).toBeUndefined();
    db.setWindowInterfaceScale(125);
    db.setWindowPlacement(placement);
    db.close();
    const reopened = AppDb.open(path);
    expect(reopened.windowInterfaceScale()).toBe(125);
    expect(reopened.windowPlacement()).toEqual(placement);
    reopened.setRememberWindowPlacement(false);
    expect(reopened.rememberWindowPlacement()).toBe(false);
    expect(reopened.windowPlacement()).toBeUndefined();
    expect(reopened.windowInterfaceScale()).toBe(125);
    reopened.close();
  });

  it('lists campaigns from the most recently opened', () => {
    const app = AppDb.open(':memory:');
    app.touchCampaign({ id: 'a', name: 'Antiga', file: '/a.db' }, 1);
    app.touchCampaign({ id: 'b', name: 'Nova', file: '/b.db' }, 2);
    app.touchCampaign({ id: 'a', name: 'Antiga renomeada', file: '/a.db' }, 3);
    expect(app.campaigns().map((c) => [c.id, c.name])).toEqual([
      ['a', 'Antiga renomeada'],
      ['b', 'Nova'],
    ]);
    app.close();
  });
});

describe('CampaignDb', () => {
  const GM = randomUUID();
  const ANA = randomUUID();
  const MAP = randomUUID();
  const TOKEN = randomUUID();
  const HERO = randomUUID();
  const HERO_TOKEN = randomUUID();

  const state = (overrides: Partial<SessionState> = {}): SessionState => ({
    proposals: {}, pendingSaves: {}, pendingAttacks: {}, pendingInspirations: {}, pendingZeroHp: {}, templates: {}, targets: {},
    combat: null,
    rest: null,
    travel: null,
    groups: {}, vehicles: {}, factions: {}, bastions: {}, bastionCatalog: {}, sheetPreferences: {}, encounters: {},
    campaign: { id: randomUUID(), name: 'A Mina Perdida' },
    players: { [GM]: { displayName: 'Mestre', role: 'gm', connected: true }, [ANA]: { displayName: 'Ana', role: 'player', connected: true } },
    chat: [
      { kind: 'message', id: randomUUID(), at: 1, authorId: ANA, text: 'Olá!' },
      { kind: 'roll', id: randomUUID(), at: 2, authorId: GM, formula: '1d20', visibility: 'gm', rolls: [{ sides: 20, value: 17 }], total: 17 },
      {
        kind: 'ability_roll',
        id: randomUUID(),
        at: 3,
        authorId: ANA,
        characterId: HERO,
        characterName: 'Thorin',
        sets: [
          [5, 5, 5],
          [4, 5, 5],
          [4, 4, 5],
          [4, 4, 4],
          [3, 3, 4],
          [2, 3, 3],
        ].map((kept) => ({ dice: [1, ...kept], dropped: 0, total: kept.reduce((a, b) => a + b, 0) })),
      },
    ],
    maps: { [MAP]: { id: MAP, name: 'Caverna', width: 30, height: 20, background: null, cellPx: null, scene3d: null, fog: { ...defaultMapFog(30, 20), autoEnabled: true, visionFeet: 45, rememberExplored: false }, walls: [], lighting: defaultMapLighting(), lights: [], propLightOverrides: {}, traps: [], pins: [] } },
    activeMapId: MAP,
    tokens: {
      [TOKEN]: makeToken({ id: TOKEN, mapId: MAP, name: 'Goblin 1', position: { x: 300, y: 500 }, size: 'small', monsterId: 'goblin', npcDeathSaves: { successes: 0, failures: 3, stable: false, dead: true }, npcLoyalty: 0, npcHitDiceSpent: 2, npcJournal: [], npcBiography: { biography: 'História privada', appearance: 'Capa verde' }, npcPublicBiography: 'Vigia conhecido', npcInventory: { revision: 1, inventory: { items: [{ instanceId: 'rope', itemId: 'rope', quantity: 1, equipped: false, attuned: false }], currency: { cp: 0, sp: 0, ep: 0, gp: 2, pp: 0 } } }, hp: { max: 7, damage: 2, temp: 0, tempMax: 2 }, conditions: { active: [{ condition: 'prone' }], exhaustion: 1 }, spellEffects: [{ id: HERO, name: 'Bane (Thorin)', effects: [{ type: 'd20_bonus', dice: '1d4', target: 'save.all', subtract: true }], spell: { characterId: HERO, spellId: 'bane' } }], rotation: 90, elevation: 15, hidden: true, dead: true, form: { monsterId: 'wolf', name: 'Wolf', source: { spellId: 'polymorph', entryId: HERO }, sourceName: 'Polymorph', keepItems: false, keepMental: false, spells: false, concentration: { characterId: HERO, spellId: 'polymorph' }, vanishTempHp: true, endsWithoutTempHp: true, locked: true, size: 'small' }, shift: { formId: 'wolf', size: 'small' } }),
      [HERO_TOKEN]: makeToken({ id: HERO_TOKEN, mapId: MAP, name: 'Thorin', position: { x: 0, y: 0 }, size: 'medium', ownerIds: [ANA], characterId: HERO, visionFeet: 120 }),
    },
    characters: {
      [HERO]: {
        id: HERO,
        ownerId: ANA,
        name: 'Thorin',
        baseScores: { method: 'rolled', scores: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 } },
        rolledScores: [15, 14, 13, 12, 10, 8],
        steps: [{ kind: 'class_level', classId: 'fighter', selections: [{ source: { kind: 'class', id: 'fighter' }, choiceId: 'skills', picks: ['athletics', 'perception'] }] }],
        inventory: {
          currency: { cp: 0, sp: 5, ep: 0, gp: 12, pp: 0 },
          items: [{ instanceId: randomUUID(), itemId: 'chain_mail', quantity: 1, equipped: true, attuned: false }],
        },
        hp: { damage: 3, temp: 5 },
        adjustments: [{ id: randomUUID(), name: 'Bênção do Templo', effects: [{ type: 'flat_bonus', target: 'save.all', value: 1 }] }],
        conditions: { active: [{ condition: 'poisoned' }], exhaustion: 2 },
        deathSaves: { successes: 1, failures: 2, stable: false, dead: false },
        concentration: { spellId: 'bless', name: 'Bless' },
        hitDiceSpent: { '10': 2 },
        spellSlotsSpent: { byLevel: { '1': 1 }, pact: 0 },
        resourcesSpent: { rage: 1 },
        inspiration: null,
        marks: { quivering_palm: { tokenId: TOKEN, targetName: 'Goblin 1' } },
        heroicInspiration: true,
        form: null,
        portrait: 'a'.repeat(64),
        crafting: [],
        biography: {},
        journal: [],
        movementEncumbrance: false,
        wizardPreparation: { spellIds: ['magic_missile'], revision: 2, canChange: true },
        druidPreparation: { spellIds: ['healing_word'], revision: 4, canChange: false },
      },
    },
    ...overrides,
  });

  it('saves and loads the whole session, with nobody connected', () => {
    const s = state();
    const db = CampaignDb.create(':memory:', s.campaign, 0);
    expect(db.migration.to).toBe(CAMPAIGN_DB_SCHEMA_VERSION);
    db.save(s);
    const loaded = db.load();
    expect(loaded).toEqual({
      ...s,
      players: { [GM]: { displayName: 'Mestre', role: 'gm', connected: false }, [ANA]: { displayName: 'Ana', role: 'player', connected: false } },
    });
    db.close();
  });

  it('keeps the effects of the campaign, whole or as a single change', () => {
    const s = state();
    const db = CampaignDb.create(':memory:', s.campaign, 0);
    db.save(s);
    expect(db.load().mapEffects).toBeUndefined();
    const id = randomUUID();
    const mapEffects: NonNullable<SessionState['mapEffects']> = {
      effects: { [id]: { id, revision: 3, name: 'Geada', scene: 'cone', effect: {
        motion: 'projectile', matter: 'frost', colors: { main: '#00ff80', core: '#ffffff', spark: '#ffffff', smoke: null },
        size: 1.5, speed: 1, glow: 0, particles: 1, smoke: 1, trail: 1, weight: 2, sounds: { leave: null, land: { source: `asset:${'d'.repeat(64)}`, volume: 1, pitch: 1, bass: 1, echo: 0 } },
      } } },
      uses: [{ kind: 'spell', contentId: 'fireball', effectId: id }], sounds: { ['d'.repeat(64)]: { name: 'Sino' } },
    };
    db.save({ ...s, mapEffects }, [{ op: 'add', path: '/mapEffects', value: mapEffects }]);
    expect(db.load().mapEffects).toEqual(mapEffects);
    db.close();
  });

  it('persists access, folders and off-map NPCs on incremental saves', () => {
    const s = state();
    const db = CampaignDb.create(':memory:', s.campaign, 0);
    db.save(s);
    const token = s.tokens[TOKEN];
    const character = s.characters[HERO];
    if (!token || !character) throw new Error('Missing fixtures');
    const archived = { ...token, id: randomUUID(), folder: 'Arquivo' };
    const id = randomUUID();
    const campaignSheets: SessionState['campaignSheets'] = { [id]: {
      id, name: 'Corda de Ana', notes: 'Ponte', ownerId: ANA, folder: 'Vila', readerIds: [GM], revision: 2,
      source: { kind: 'item', definition: {
        id: 'rope', name: 'Rope', kind: 'gear', weight: 1, activation: 'equipped', effects: [], consumable: false, contents: [],
      } },
    } };
    const next = { ...s, tokens: { ...s.tokens, [TOKEN]: { ...token, folder: 'Vila', readerIds: [ANA] } },
      characters: { [HERO]: { ...character, ownerId: GM, editorIds: [ANA], readerIds: [], folder: 'Grupo' } },
      campaignSheets, storedNpcs: { [archived.id]: archived } };
    db.save(next, [
      { op: 'replace', path: '/characters/' + HERO, value: next.characters[HERO] },
      { op: 'replace', path: '/tokens/' + TOKEN, value: next.tokens[TOKEN] },
      { op: 'add', path: '/storedNpcs', value: next.storedNpcs },
      { op: 'add', path: '/campaignSheets', value: campaignSheets },
    ]);
    const loaded = db.load();
    expect(loaded.storedNpcs).toEqual(next.storedNpcs);
    expect(loaded.campaignSheets).toMatchObject(campaignSheets);
    expect(loaded.tokens[TOKEN]).toMatchObject({ folder: 'Vila', readerIds: [ANA] });
    expect(loaded.characters[HERO]).toMatchObject({ ownerId: GM, editorIds: [ANA], folder: 'Grupo' });
    db.close();
  });

  it('keeps the roll tables of the campaign, whole or as a single change', () => {
    const s = state();
    const db = CampaignDb.create(':memory:', s.campaign, 0);
    db.save(s);
    expect(db.load().rollTables).toBeUndefined();
    const [id, other] = [randomUUID(), randomUUID()];
    const record = (key: string, name: string) => ({ id: key, revision: 2, table: { name, dice: '1d4', rows: [{ min: 1, max: 4, results: [{ kind: 'text' as const, text: 'Nada' }] }] } });
    const first = { [id]: record(id, 'Clima') };
    db.save({ ...s, rollTables: first }, [{ op: 'add', path: '/rollTables', value: first }]);
    expect(db.load().rollTables).toEqual(first);
    const both = { ...first, [other]: record(other, 'Rumores') };
    db.save({ ...s, rollTables: both }, [{ op: 'add', path: `/rollTables/${other}`, value: both[other] }]);
    expect(db.load().rollTables).toEqual(both);
    expect(db.load().monsterEnvironments).toBeUndefined();
    const monsterEnvironments: NonNullable<SessionState['monsterEnvironments']> = { wolf: ['arctic'], ogre: [] };
    db.save({ ...s, rollTables: both, monsterEnvironments }, [{ op: 'add', path: '/monsterEnvironments', value: monsterEnvironments }]);
    expect(db.load().monsterEnvironments).toEqual(monsterEnvironments);
    db.close();
  });

  it('enrolls and rotates only an existing player, retaining ownership across restarts', () => {
    const s = state();
    const path = join(tempDir(), 'identity.db');
    const db = CampaignDb.create(path, s.campaign, 0);
    db.save(s);
    const first = 'a'.repeat(88);
    const replacement = 'b'.repeat(88);
    expect(db.recoveryPlayers()).toEqual([{ id: ANA, displayName: 'Ana', previous: null }]);
    expect(() => { db.approvePlayerKey(GM, null, first); }).toThrow();
    expect(() => { db.approvePlayerKey(randomUUID(), null, first); }).toThrow();
    db.approvePlayerKey(ANA, null, first);
    expect(() => { db.approvePlayerKey(ANA, null, replacement); }).toThrow();
    expect(db.playerIdentityKey(ANA)).toBe(first);
    db.approvePlayerKey(ANA, first, replacement);
    db.close();
    const reopened = CampaignDb.open(path);
    expect(reopened.playerIdentityKey(ANA)).toBe(replacement);
    expect(reopened.load().characters).toEqual(s.characters);
    expect(reopened.load().tokens).toEqual(s.tokens);
    reopened.close();
  });

  it('round-trips both reusable and placed encounter combat plans through incremental save and reopen', () => {
    const path = join(tempDir(), 'encounter-plans.db');
    const initial = state();
    const db = CampaignDb.create(path, initial.campaign, 0);
    db.save(initial);
    const source = randomUUID(), placed = randomUUID();
    const events = [{ name: 'Covil', initiative: 20, duration: 2, hidden: true, image: 'a'.repeat(64) }];
    const inventory = { items: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } };
    const encounters: NonNullable<SessionState['encounters']> = {
      [source]: { id: source, revision: 3, name: 'Modelo', description: '', mapId: MAP, tokenIds: [], inventory,
        blueprint: { variants: [{ name: 'Normal', enemies: [{ monsterId: 'wolf', min: 1, positions: [{x:0,y:0}], equipment: [] }], loot: [], rolledQuantities: [1], preparedHp: [{row:0,slot:0,max:13}],
          combatPlan: { members: [{key:'0:0',include:true,surprised:true,hidden:false,initiative:{total:12,modifier:2,source:'roll'}}], events } }] } },
      [placed]: { id: placed, revision: 1, name: 'Instância', description: '', mapId: MAP, tokenIds: [TOKEN], inventory,
        combatPlan: { members: [{key:TOKEN,include:true,surprised:true,hidden:false,initiative:{total:12,modifier:2,source:'roll'}}], events } },
    };
    db.save({ ...initial, encounters }, [{ op: 'replace', path: '/encounters', value: encounters }]);
    db.close();
    const reopened = CampaignDb.open(path);
    expect(reopened.load().encounters).toEqual(encounters);
    reopened.close();
  });

  it('persists and removes active package descriptors incrementally', () => {
    const path = join(tempDir(), 'studio-active.db');
    const initial = state();
    const db = CampaignDb.create(path, initial.campaign, 0);
    db.save(initial);
    const packages = [{ revision: 'a'.repeat(64), namespace: 'fixture:module', title: 'Fixture', version: '1', records: 1, bytes: 200, shards: ['b'.repeat(64)] }];
    db.save({ ...initial, compendiumPackages: packages }, [{ op: 'add', path: '/compendiumPackages', value: packages }]);
    db.close();
    const reopened = CampaignDb.open(path);
    expect(reopened.load().compendiumPackages).toEqual(packages);
    const loaded = reopened.load();
    reopened.save({ ...loaded, compendiumPackages: [] }, [{ op: 'add', path: '/compendiumPackages', value: [] }]);
    expect(reopened.load().compendiumPackages ?? []).toEqual([]);
    reopened.close();
  });

  it('converts a legacy NPC journal into a private page without losing content', () => {
    const path = join(tempDir(), 'npc-old-journal.db');
    const former = CAMPAIGN_DB_MIGRATIONS.findIndex(sql => sql.includes('UPDATE tokens SET npc_journal = CASE'));
    const old = openDatabase(path);
    migrate(old, CAMPAIGN_DB_MIGRATIONS.slice(0, former));
    old.prepare('INSERT INTO campaign (id, name, created_at, active_map_id) VALUES (?, ?, ?, ?)').run(randomUUID(), 'Legada', 0, MAP);
    old.prepare('INSERT INTO maps (id, name, width, height, background) VALUES (?, ?, ?, ?, ?)').run(MAP, 'Mapa', 30, 20, null);
    old.prepare('INSERT INTO tokens (id, map_id, name, x, y, size, monster_id, owner_ids, npc_journal) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(TOKEN, MAP, 'Goblin', 0, 0, 'small', 'goblin', '[]', JSON.stringify({ text: 'Secret\nlegado', revision: 5 }));
    old.close();
    const migrated = CampaignDb.open(path);
    const loaded = migrated.load();
    const page = { id: TOKEN, title: 'Diário anterior', content: 'Secret\nlegado', revision: 5, updatedAt: 0, visibility: 'private' };
    expect(loaded.tokens[TOKEN]?.npcJournal).toEqual([page]);
    expect(migrated.migration).toEqual({ from: former, to: CAMPAIGN_DB_SCHEMA_VERSION, backup: path + '.bak' });
    migrated.save(loaded);
    migrated.close();
    const reopened = CampaignDb.open(path);
    expect(reopened.load().tokens[TOKEN]?.npcJournal).toEqual([page]);
    reopened.close();
  });

  it('migrates NPC portraits, retaining legacy map art and persisting explicit empty artwork', () => {
    const path = join(tempDir(), 'npc-portrait.db');
    const priorVersion = CAMPAIGN_DB_MIGRATIONS.findIndex(sql => sql.includes('ADD COLUMN npc_portrait'));
    const legacy = openDatabase(path);
    migrate(legacy, CAMPAIGN_DB_MIGRATIONS.slice(0, priorVersion));
    legacy.prepare('INSERT INTO campaign (id, name, created_at, active_map_id) VALUES (?, ?, ?, ?)').run(randomUUID(), 'Legada', 0, MAP);
    legacy.prepare('INSERT INTO maps (id, name, width, height, background) VALUES (?, ?, ?, ?, ?)').run(MAP, 'Mapa', 30, 20, null);
    const mapImage = 'a'.repeat(64);
    const portrait = 'b'.repeat(64);
    legacy.prepare('INSERT INTO tokens (id, map_id, name, x, y, size, monster_id, image, owner_ids) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(TOKEN, MAP, 'Goblin', 0, 0, 'small', 'goblin', mapImage, '[]');
    legacy.close();
    const migrated = CampaignDb.open(path);
    expect(migrated.migration).toEqual({ from: priorVersion, to: CAMPAIGN_DB_SCHEMA_VERSION, backup: path + '.bak' });
    const loaded = migrated.load();
    const token = loaded.tokens[TOKEN];
    if (!token) throw new Error('Missing token');
    expect(token.image).toBe(mapImage);
    expect(token.npcPortrait).toBeUndefined();
    expect(token.npcPublicBiography).toBeUndefined();
    migrated.save({ ...loaded, tokens: { ...loaded.tokens, [TOKEN]: { ...token, npcPortrait: portrait, npcPublicBiography: 'Biografia pública' } } });
    expect(migrated.load().tokens[TOKEN]).toMatchObject({ image: mapImage, npcPortrait: portrait, npcPublicBiography: 'Biografia pública' });
    migrated.save({ ...loaded, tokens: { ...loaded.tokens, [TOKEN]: { ...token, npcPortrait: null } } });
    migrated.close();
    const reopened = CampaignDb.open(path);
    expect(reopened.load().tokens[TOKEN]).toMatchObject({ image: mapImage, npcPortrait: null });
    reopened.close();
  });

  it('persists the token look and keeps older tokens without one', () => {
    const path = join(tempDir(), 'token-look.db');
    const priorVersion = CAMPAIGN_DB_MIGRATIONS.findIndex(sql => sql.includes('tokens ADD COLUMN look'));
    const legacy = openDatabase(path);
    migrate(legacy, CAMPAIGN_DB_MIGRATIONS.slice(0, priorVersion));
    legacy.prepare('INSERT INTO campaign (id, name, created_at, active_map_id) VALUES (?, ?, ?, ?)').run(randomUUID(), 'Legada', 0, MAP);
    legacy.prepare('INSERT INTO maps (id, name, width, height, background) VALUES (?, ?, ?, ?, ?)').run(MAP, 'Mapa', 30, 20, null);
    legacy.prepare('INSERT INTO tokens (id, map_id, name, x, y, size, monster_id, image, owner_ids) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(TOKEN, MAP, 'Barril', 0, 0, 'small', null, null, '[]');
    legacy.close();
    const db = CampaignDb.open(path);
    const loaded = db.load();
    const token = loaded.tokens[TOKEN];
    if (!token) throw new Error('Missing token');
    expect(token.look).toBeUndefined();
    const miniature = { model: 'c'.repeat(64), scale: 120, rotation: 90, lift: -5 };
    const look = { style: 'portrait', shape: 'square', frame: 'ornate', color: '#336699', zoom: 140, offsetX: -10, offsetY: 25 } as const;
    db.save({ ...loaded, tokens: { ...loaded.tokens, [TOKEN]: { ...token, look, miniature } } });
    expect(db.load().tokens[TOKEN]).toMatchObject({ look, miniature });
    db.save(loaded);
    expect(db.load().tokens[TOKEN]?.look).toBeUndefined();
    db.close();
  });

  it('round-trips optional preferred spell classes in character build data', () => {
    const s = state();
    const hero = s.characters[HERO];
    if (!hero) throw new Error('missing fixture');
    s.characters[HERO] = {...hero,spellClassSources:{fire_bolt:'wizard'}};
    const db = CampaignDb.create(':memory:',s.campaign,0);
    db.save(s);
    expect(db.load().characters[HERO]?.spellClassSources).toEqual({fire_bolt:'wizard'});
    db.close();
  });

  it('previews and restores a playable independent copy and rejects incompatible files', () => {
    const dir = tempDir();
    const app = AppDb.open(join(dir, 'app.db'));
    const library = new CampaignLibrary(app, join(dir, 'campaigns'));
    const original = library.open({ kind: 'new', name: 'Original' });
    const id = randomUUID();
    const s = state({ campaign: original.campaign,
      combat: { round: 3, turn: 0, combatants: [{ tokenId: TOKEN, initiative: 9, modifier: 2 }], effects: [] },
      content: { [id]: { id, kind: 'item', status: 'published', revision: 2, definition: {
        id: 'homebrew_rope', name: 'Corda', kind: 'gear', activation: 'carried', effects: [], consumable: false, contents: [],
      } } },
    });
    original.close();
    const file = { format: 'vtt-campaign-recovery', version: 1, exportedAt: new Date().toISOString(), rev: 4, state: s };
    expect(() => readRecovery('{')).toThrow();
    expect(() => readRecovery(JSON.stringify({ ...file, version: 2 }))).toThrow();
    expect(() => readRecovery(JSON.stringify({ ...file, state: { ...s, activeMapId: randomUUID() } }))).toThrow();
    expect(library.list()).toHaveLength(1);
    const parsed = readRecovery(JSON.stringify(file)).state;
    const preview = recoveryDetails(parsed, () => false);
    expect(preview).toContain('Ana');
    expect(preview).toContain('aaaaaaaaaaaa');
    const copy = library.restoreCopy(parsed);
    expect(copy).not.toBe(s.campaign.id);
    const restored = library.open({ kind: 'existing', id: copy });
    expect(restored.restored).toMatchObject({ maps: s.maps, characters: s.characters, combat: s.combat, content: s.content });
    expect(restored.identityKeys.get(ANA)).toBeUndefined();
    restored.close();
    const unchanged = library.open({ kind: 'existing', id: s.campaign.id });
    expect(unchanged.restored?.characters).toEqual({});
    unchanged.close();
    app.close();
  });

  it('round-trips published homebrew content, one row per entry', () => {
    const id = randomUUID();
    const s = state({ content: { [id]: { id, kind: 'item', status: 'published', revision: 2, definition: {
      id: 'homebrew_rope', name: 'Corda de teste', kind: 'gear', activation: 'carried',
      effects: [], consumable: false, contents: [],
    } } } });
    const db = CampaignDb.create(':memory:', s.campaign, 0);
    db.save(s);
    expect(db.load().content).toEqual(s.content);
    db.save(state());
    expect(db.load().content).toBeUndefined();
    db.close();
  });

  it('migrates the homebrew item columns into one content row per entry (note 0232)', () => {
    const path = join(tempDir(), 'items.db');
    const legacy = openDatabase(path);
    migrate(legacy, CAMPAIGN_DB_MIGRATIONS.slice(0, CAMPAIGN_DB_MIGRATIONS.findIndex(sql => sql.startsWith('CREATE TABLE content '))));
    const draftId = randomUUID();
    const publishedId = randomUUID();
    const rope = (id: string, name: string) => ({ id, name, kind: 'gear', activation: 'carried', effects: [], consumable: false, contents: [] });
    legacy.prepare('INSERT INTO campaign (id, name, created_at, item_definition_drafts_json, published_item_definitions_json) VALUES (?, ?, ?, ?, ?)').run(
      randomUUID(), 'Itens', 0,
      JSON.stringify({ [draftId]: { id: draftId, revision: 3, definition: rope('homebrew_draft_rope', 'Rascunho') } }),
      JSON.stringify({ [publishedId]: { id: publishedId, revision: 2, definition: rope('homebrew_public_rope', 'Publicada') } }),
    );
    legacy.close();

    const migrated = CampaignDb.open(path);
    expect(migrated.migration.to).toBe(CAMPAIGN_DB_SCHEMA_VERSION);
    expect(migrated.load().content).toEqual({
      [draftId]: { id: draftId, kind: 'item', status: 'draft', revision: 3, definition: rope('homebrew_draft_rope', 'Rascunho') },
      [publishedId]: { id: publishedId, kind: 'item', status: 'published', revision: 2, definition: rope('homebrew_public_rope', 'Publicada') },
    });
    migrated.close();
  });

  it('migrates a campaign without homebrew items to an empty catalog', () => {
    const path = join(tempDir(), 'empty.db');
    const legacy = openDatabase(path);
    migrate(legacy, CAMPAIGN_DB_MIGRATIONS.slice(0, CAMPAIGN_DB_MIGRATIONS.findIndex(sql => sql.startsWith('CREATE TABLE content '))));
    legacy.prepare('INSERT INTO campaign (id, name, created_at) VALUES (?, ?, ?)').run(randomUUID(), 'Vazia', 0);
    legacy.close();
    const migrated = CampaignDb.open(path);
    expect(migrated.load().content).toBeUndefined();
    migrated.close();
  });

  it('round-trips private content drafts and revisions', () => {
    const id = randomUUID();
    const s = state({ content: { [id]: { id, kind: 'item', status: 'draft', revision: 3, definition: {
      id: 'homebrew_rope', name: 'Corda de teste', kind: 'gear', activation: 'carried',
      effects: [], consumable: false, contents: [],
    } } } });
    const db = CampaignDb.create(':memory:', s.campaign, 0);
    db.save(s);
    expect(db.load().content).toEqual(s.content);
    db.save(state());
    expect(db.load().content).toBeUndefined();
    db.close();
  });

  it('round-trips equipment claim identities and awarded contents independently of the inventory', () => {
    const s = state();
    const hero = s.characters[HERO];
    if (!hero) throw new Error('Missing character');
    hero.equipmentClaims = [{ key: 'class:fighter:kit', sourceName: 'Guerreiro', grant: { kind: 'equipment', id: 'kit', name: 'Kit', items: [{ itemId: 'rope', quantity: 2 }], currency: { gp: 5, cp: 0, sp: 0, ep: 0, pp: 0 } }, choices: [{ key: 'class:fighter:package', picks: ['kit'] }], at: 1 }];
    const db = CampaignDb.create(':memory:', s.campaign, 0);
    db.save(s);
    expect(db.load().characters[HERO]?.equipmentClaims).toEqual(hero.equipmentClaims);
    db.close();
  });

  it('round-trips campaign banked inspiration without changing the resource pool', () => {
    const s = state({bankedInspiration:{enabled:true,gmOnly:false,sources:{[HERO]:'rage'}}});
    const db = CampaignDb.create(':memory:',s.campaign,0);
    db.save(s);
    const loaded = db.load();
    expect(loaded.bankedInspiration).toEqual(s.bankedInspiration);
    expect(loaded.characters[HERO]?.resourcesSpent).toEqual(s.characters[HERO]?.resourcesSpent);
    db.close();
  });

  it('round-trips campaign homebrew rules via full and incremental saves', () => {
    const rules = {
      criticalHit: 'max_plus_roll' as const,
      criticalHitAppliesToMonsters: false,
      zeroHpExhaustion: 'combat_only' as const,
      zeroHpExhaustionAppliesToNpcs: true,
      spellMaterials: 'priced_only' as const,
      healingPotions: 'bonus_roll_action_max' as const,
      flanking: 'bonus_2' as const,
      flankingRequiresOppositeSides: true,
      flankingAppliesToMonsters: false,
      flankingBlockedWhenFlanked: true,
    };
    const s = state();
    const db = CampaignDb.create(':memory:', s.campaign, 0);
    db.save(s);
    expect(db.load().homebrewRules).toBeUndefined();
    db.save({ ...s, homebrewRules: rules }, [{ op: 'add', path: '/homebrewRules', value: rules }]);
    expect(db.load().homebrewRules).toEqual(rules);
    db.close();
  });

  it('saves, loads and clears the combat in progress', () => {
    const effects = [{ id: randomUUID(), kind: 'sap' as const, sourceTokenId: HERO_TOKEN, targetTokenId: TOKEN, until: { at: 'turn_start' as const, tokenId: HERO_TOKEN, round: 4 } }];
    const combat = { round: 3, turn: 1, combatants: [{ tokenId: HERO_TOKEN, initiative: 18, modifier: 2 }, { tokenId: TOKEN, initiative: 9, modifier: 2 }], effects };
    const s = state({ combat });
    const db = CampaignDb.create(':memory:', s.campaign, 0);
    db.save(s);
    expect(db.load().combat).toEqual(combat);
    db.save({ ...s, combat: null });
    expect(db.load().combat).toBeNull();
    db.close();
  });

  it('loads a combat saved before timed effects existed, without effects', () => {
    const s = state();
    const db = CampaignDb.create(':memory:', s.campaign, 0);
    db.save(s);
    const legacy = { round: 2, turn: 0, combatants: [{ tokenId: TOKEN, initiative: 9, modifier: 2 }] };
    (db as unknown as { db: { prepare: (sql: string) => { run: (...args: unknown[]) => void } } }).db.prepare('UPDATE campaign SET combat = ?').run(JSON.stringify(legacy));
    expect(db.load().combat).toEqual({ ...legacy, effects: [] });
    db.close();
  });

  it('removes characters that left the state', () => {
    const s = state();
    const db = CampaignDb.create(':memory:', s.campaign, 0);
    db.save(s);
    db.save({ ...s, characters: {} });
    expect(db.load().characters).toEqual({});
    db.close();
  });

  it('round-trips a suspended GM adjustment beside older unmarked records', () => {
    const s = state();
    const old = { id: randomUUID(), name: 'Legado', effects: [{ type: 'flat_bonus' as const, target: 'ac' as const, value: 1 }] };
    const suspended = { id: randomUUID(), name: 'Bênção', gmManual: true as const, effects: [], suspendedEffects: old.effects };
    const hero = s.characters[HERO];
    if (!hero) throw new Error('Personagem ausente na mesa de teste');
    const file = join(tempDir(), 'ajuste-pausado.db');
    const db = CampaignDb.create(file, s.campaign, 0);
    db.save({ ...s, characters: { ...s.characters, [HERO]: { ...hero, adjustments: [old, suspended] } } });
    db.close();
    const reopened = CampaignDb.open(file);
    expect(reopened.load().characters[HERO]?.adjustments).toEqual([old, suspended]);
    reopened.close();
  });

  it('appends only new chat entries and removes maps and tokens that left the state', () => {
    const s = state();
    const db = CampaignDb.create(':memory:', s.campaign, 0);
    db.save(s);
    const extra = { kind: 'message' as const, id: randomUUID(), at: 3, authorId: GM, text: 'Mais uma' };
    db.save({ ...s, chat: [...s.chat, extra], tokens: {}, activeMapId: null, maps: {} });
    const loaded = db.load();
    expect(loaded.chat.map((e) => e.id)).toEqual([...s.chat.map((e) => e.id), extra.id]);
    expect(loaded.tokens).toEqual({});
    expect(loaded.maps).toEqual({});
    expect(loaded.activeMapId).toBeNull();
    db.close();
  });

  it('keeps the saved state when a save fails halfway', () => {
    const s = state();
    const db = CampaignDb.create(':memory:', s.campaign, 0);
    db.save(s);
    // Token num mapa inexistente: a chave estrangeira falha e nada da transação fica.
    const orphan = { ...s.tokens[TOKEN], id: randomUUID(), mapId: randomUUID() } as SessionState['tokens'][string];
    expect(() => {
      db.save({ ...s, campaign: { ...s.campaign, name: 'Renomeada' }, tokens: { ...s.tokens, [orphan.id]: orphan } });
    }).toThrow();
    expect(db.load().campaign.name).toBe('A Mina Perdida');
    db.close();
  });


  it('persists character and NPC dice finishes through incremental campaign saves', () => {
    const s = state();
    const path = join(tempDir(), 'actor-dice.db');
    const db = CampaignDb.create(path, s.campaign, 0);
    const hero = s.characters[HERO], npc = s.tokens[TOKEN];
    if (!hero || !npc) throw new Error('Expected a character and an NPC');
    db.save(s);
    db.save({ ...s,
      characters: { ...s.characters, [HERO]: { ...hero, diceFinish: 'jade', diceStyles: { global: { texture: 'marble' } } } },
      tokens: { ...s.tokens, [TOKEN]: { ...npc, diceFinish: 'ember', diceStyles: { d20: { diceColor: '#123456' } } } },
    }, [
      { op: 'add', path: toPointer('characters', HERO, 'diceFinish'), value: 'jade' },
      { op: 'add', path: toPointer('tokens', TOKEN, 'diceFinish'), value: 'ember' },
    ]);
    db.close();
    const reopened = CampaignDb.open(path);
    try {
      const loaded = reopened.load();
      expect(loaded.characters[HERO]?.diceFinish).toBe('jade');
      expect(loaded.characters[HERO]?.diceStyles).toEqual({ global: { texture: 'marble' } });
      expect(loaded.tokens[TOKEN]?.diceStyles).toEqual({ d20: { diceColor: '#123456' } });
      expect(loaded.tokens[TOKEN]?.diceFinish).toBe('ember');
    } finally {
      reopened.close();
    }
  });

  it('persists shared dice and restores moves through incremental campaign saves', () => {
    const s = state();
    const path = join(tempDir(), 'dice.db');
    const db = CampaignDb.create(path, s.campaign, 0);
    db.save(s);
    expect(db.load().sharedDice).toBeUndefined();
    expect(db.load().sharedDiceAccess).toBeUndefined();
    expect(db.load().sharedDiceDefaultFinish).toBeUndefined();
    expect(db.load().sharedDiceDefaultEffect).toBeUndefined();
    const die = { id: randomUUID(), ownerId: GM, sides: 6 as const, face: 4, revision: 2, position: { x: .8, y: .4 } };
    const sharedDice = [die, { ...die, id: randomUUID(), sides: 100 as const, face: 100, finish: 'jade' as const, effect: 'max_confetti' as const }];
    db.save({ ...s, sharedDice }, [{ op: 'add', path: '/sharedDice', value: sharedDice }]);
    db.save({ ...s, sharedDice, sharedDiceAccess: 'gm', sharedDiceDefaultFinish: 'jade', sharedDiceDefaultEffect: 'max_confetti' }, [
      { op: 'add', path: '/sharedDiceAccess', value: 'gm' },
      { op: 'add', path: '/sharedDiceDefaultFinish', value: 'jade' },
      { op: 'add', path: '/sharedDiceDefaultEffect', value: 'max_confetti' },
    ]);
    db.close();
    const reopened = CampaignDb.open(path);
    try {
      expect(reopened.load().sharedDice).toEqual(sharedDice);
      expect(reopened.load().sharedDiceAccess).toBe('gm');
      expect(reopened.load().sharedDiceDefaultFinish).toBe('jade');
      expect(reopened.load().sharedDiceDefaultEffect).toBe('max_confetti');
    } finally {
      reopened.close();
    }
  });

  it('round-trips a published player finish and clears it with an incremental save', () => {
    const s = state();
    const path = join(tempDir(), 'player-dice-finish.db');
    const db = CampaignDb.create(path, s.campaign, 0);
    db.save(s);
    const player = s.players[GM];
    if (!player) throw new Error('Mestre ausente');
    const field = '/players/' + GM + '/sharedRollFinish';
    db.save({ ...s, players: { ...s.players, [GM]: { ...player, sharedRollFinish: 'ivory' } } },
      [{ op: 'add', path: field, value: 'ivory' }]);
    db.close();
    const reopened = CampaignDb.open(path);
    try {
      expect(reopened.load().players[GM]?.sharedRollFinish).toBe('ivory');
      reopened.save(s, [{ op: 'remove', path: field }]);
      expect(reopened.load().players[GM]?.sharedRollFinish).toBeUndefined();
    } finally {
      reopened.close();
    }
  });

  it('persists campaign roll effects in an incremental save', () => {
    const s = state();
    const path = join(tempDir(), 'campaign-roll-effects.db');
    const db = CampaignDb.create(path, s.campaign, 0);
    db.save(s);
    expect(db.load().diceRollEffects).toBeUndefined();
    const diceRollEffects = { attack: 'max_confetti', free: 'always_sparkles' } as const;
    db.save({ ...s, diceRollEffects }, [{ op: 'add', path: '/diceRollEffects', value: diceRollEffects }]);
    db.close();
    const reopened = CampaignDb.open(path);
    try { expect(reopened.load().diceRollEffects).toEqual(diceRollEffects); }
    finally { reopened.close(); }
  });

  it('reopens published dice styles after an incremental save', () => {
    const s = state();
    const path = join(tempDir(), 'dice-role-styles.db');
    const db = CampaignDb.create(path, s.campaign, 0);
    db.save(s);
    expect(db.load().diceRoleStyles).toBeUndefined();
    const diceRoleStyles = { free: { d6: { material: 'wood', outlineColor: '' } } } as const;
    db.save({ ...s, diceRoleStyles }, [{ op: 'add', path: '/diceRoleStyles', value: diceRoleStyles }]);
    db.close();
    const reopened = CampaignDb.open(path);
    try { expect(reopened.load().diceRoleStyles).toEqual(diceRoleStyles); }
    finally { reopened.close(); }
  });

  it('persists an unfinished tray result for the Host to settle after restart', () => {
    const s = state();
    const path = join(tempDir(), 'pending-tray-rolls.db');
    const db = CampaignDb.create(path, s.campaign, 0);
    db.save(s);
    const id = randomUUID();
    const pendingTrayRolls = [{
      id, authorId: ANA, formula: '1d6', slots: [{ sides: 6, thrown: false }], expiresAt: 60_000,
      result: { id, authorId: ANA, at: 0, kind: 'roll' as const, formula: '1d6', visibility: 'public' as const, rolls: [{ sides: 6, value: 4 }], total: 4 },
    }];
    db.save({ ...s, pendingTrayRolls }, [{ op: 'add', path: '/pendingTrayRolls', value: pendingTrayRolls }]);
    db.close();
    const reopened = CampaignDb.open(path);
    try { expect(reopened.load().pendingTrayRolls).toEqual(pendingTrayRolls); }
    finally { reopened.close(); }
  });

  it('persists the interactive dice policy after an incremental save', () => {
    const s = state();
    const path = join(tempDir(), 'interactive-dice.db');
    const db = CampaignDb.create(path, s.campaign, 0);
    db.save(s);
    expect(db.load().interactiveDicePolicy).toBeUndefined();
    db.save({ ...s, interactiveDicePolicy: 'opt_out' }, [{ op: 'add', path: '/interactiveDicePolicy', value: 'opt_out' }]);
    db.close();
    const reopened = CampaignDb.open(path);
    try { expect(reopened.load().interactiveDicePolicy).toBe('opt_out'); }
    finally { reopened.close(); }
  });

  it('reopens the shared dice design library after an incremental save', () => {
    const s = state();
    const path = join(tempDir(), 'world-dice-designs.db');
    const db = CampaignDb.create(path, s.campaign, 0);
    db.save(s);
    expect(db.load().worldDiceDesigns).toBeUndefined();
    const worldDiceDesigns = [{ alias: 'sun', name: 'Sol', sides: 6 as const, style: { diceColor: '#aa4400' } }];
    db.save({ ...s, worldDiceDesigns }, [{ op: 'add', path: '/worldDiceDesigns', value: worldDiceDesigns }]);
    db.close();
    const reopened = CampaignDb.open(path);
    try { expect(reopened.load().worldDiceDesigns).toEqual(worldDiceDesigns); }
    finally { reopened.close(); }
  });

  it('reopens the campaign palette after an incremental save', () => {
    const s = state();
    const path = join(tempDir(), 'dice-roll-colors.db');
    const db = CampaignDb.create(path, s.campaign, 0);
    db.save(s);
    expect(db.load().diceRollFinishes).toBeUndefined();
    const diceRollFinishes = { attack: 'ember', save: 'jade' } as const;
    db.save({ ...s, diceRollFinishes }, [{ op: 'add', path: '/diceRollFinishes', value: diceRollFinishes }]);
    db.close();
    const reopened = CampaignDb.open(path);
    try {
      expect(reopened.load().diceRollFinishes).toEqual(diceRollFinishes);
    } finally {
      reopened.close();
    }
  });

  it('reopens campaign dice definitions and preserves zero and repeated scores', () => {
    const s = state();
    const path = join(tempDir(), 'custom-dice.db');
    const db = CampaignDb.create(path, s.campaign, 0);
    db.save(s);
    expect(db.load().customDiceTerms).toBeUndefined();
    const customDiceTerms = [{ denomination: 'w', label: 'Runas', values: [0, -2, -2, 1] }];
    db.save({ ...s, customDiceTerms }, [{ op: 'add', path: '/customDiceTerms', value: customDiceTerms }]);
    db.close();
    const reopened = CampaignDb.open(path);
    try {
      expect(reopened.load().customDiceTerms).toEqual(customDiceTerms);
    } finally {
      reopened.close();
    }
  });

  it('writes one token row for a move and skips writes for session-only changes', () => {
    const file = join(tempDir(), 'campaign.db');
    const s = state();
    const db = CampaignDb.create(file, s.campaign, 0);
    db.save(s);
    const probe = openDatabase(file);
    try {
      probe.exec(`
        CREATE TABLE writes (table_name TEXT, row_id TEXT);
        CREATE TRIGGER token_write AFTER UPDATE ON tokens BEGIN INSERT INTO writes VALUES ('tokens', new.id); END;
        CREATE TRIGGER map_write AFTER UPDATE ON maps BEGIN INSERT INTO writes VALUES ('maps', new.id); END;
        CREATE TRIGGER character_write AFTER UPDATE ON characters BEGIN INSERT INTO writes VALUES ('characters', new.id); END;
        CREATE TRIGGER player_write AFTER UPDATE ON players BEGIN INSERT INTO writes VALUES ('players', new.id); END;
        CREATE TRIGGER campaign_write AFTER UPDATE ON campaign BEGIN INSERT INTO writes VALUES ('campaign', new.id); END;
        CREATE TRIGGER chat_write AFTER INSERT ON chat BEGIN INSERT INTO writes VALUES ('chat', new.id); END;
      `);
      const token = s.tokens[TOKEN];
      if (!token) throw new Error('missing token fixture');
      const position = { x: 500, y: 600 };
      db.save({ ...s, tokens: { ...s.tokens, [TOKEN]: { ...token, position } } }, [
        { op: 'replace', path: toPointer('tokens', TOKEN, 'position', 'x'), value: position.x },
        { op: 'replace', path: toPointer('tokens', TOKEN, 'position', 'y'), value: position.y },
      ]);
      expect(db.load().tokens[TOKEN]?.position).toEqual(position);
      db.save(s, [
        { op: 'replace', path: toPointer('players', ANA, 'connected'), value: false },
        { op: 'add', path: toPointer('targets', GM), value: [TOKEN] },
      ]);
      expect(probe.prepare('SELECT * FROM writes').all()).toEqual([{ table_name: 'tokens', row_id: TOKEN }]);
    } finally {
      probe.close();
      db.close();
    }
  });

  it('commits inserts, updates, removals and chat together like a full save', () => {
    const s = state();
    const delta = CampaignDb.create(':memory:', s.campaign, 0);
    const full = CampaignDb.create(':memory:', s.campaign, 0);
    try {
      delta.save(s);
      full.save(s);
      const original = s.maps[MAP];
      const token = s.tokens[TOKEN];
      const hero = s.characters[HERO];
      if (!original || !token || !hero) throw new Error('missing fixture');
      const destination = { ...original, id: randomUUID(), name: 'Vale' };
      const migrated = { ...token, mapId: destination.id };
      const playerId = randomUUID();
      const player = { displayName: 'Bia', role: 'player' as const, connected: true };
      const character = { ...hero, id: randomUUID(), ownerId: playerId };
      const entry = { kind: 'message' as const, id: randomUUID(), at: 10, authorId: playerId, text: 'Oi' };
      // Mover um token e remover seu mapa anterior no mesmo patch preserva o token.
      const next = {
        ...s,
        maps: { [destination.id]: destination },
        activeMapId: destination.id,
        tokens: { [TOKEN]: migrated },
        players: { ...s.players, [playerId]: player },
        characters: { [character.id]: character },
        chat: [...s.chat, entry],
      };
      delta.save(next, [
        { op: 'remove', path: toPointer('maps', MAP) },
        { op: 'add', path: toPointer('maps', destination.id), value: destination },
        { op: 'replace', path: '/activeMapId', value: destination.id },
        { op: 'replace', path: toPointer('tokens', TOKEN, 'mapId'), value: migrated.mapId },
        { op: 'remove', path: toPointer('tokens', HERO_TOKEN) },
        { op: 'add', path: toPointer('players', playerId), value: player },
        { op: 'remove', path: toPointer('characters', HERO) },
        { op: 'add', path: toPointer('characters', character.id), value: character },
        { op: 'add', path: '/chat/-', value: entry },
      ]);
      full.save(next);
      expect(delta.load()).toEqual(full.load());
      expect(delta.load().chat).toHaveLength(s.chat.length + 1);
    } finally {
      delta.close();
      full.close();
    }
  });

  it('rolls back a failed incremental transaction and reconciles on the next commit', () => {
    const s = state();
    const file = join(tempDir(), 'campaign.db');
    const db = CampaignDb.create(file, s.campaign, 0);
    db.save(s);
    const probe = openDatabase(file);
    try {
      const token = s.tokens[TOKEN];
      if (!token) throw new Error('missing token fixture');
      const position = { x: 99, y: 98 };
      const next = { ...s, campaign: { ...s.campaign, name: 'Renomeada' }, tokens: { ...s.tokens, [TOKEN]: { ...token, position } } };
      probe.exec("CREATE TRIGGER fail_token BEFORE UPDATE ON tokens BEGIN SELECT RAISE(ABORT, 'test failure'); END");
      expect(() => { db.save(next, [
        { op: 'replace', path: '/campaign/name', value: next.campaign.name },
        { op: 'replace', path: toPointer('tokens', TOKEN, 'position'), value: position },
      ]); }).toThrow('test failure');
      expect(db.load().campaign.name).toBe(s.campaign.name);
      expect(db.load().tokens[TOKEN]?.position).toEqual(token.position);
      probe.exec('DROP TRIGGER fail_token');
      const entry = { kind: 'message' as const, id: randomUUID(), at: 10, authorId: GM, text: 'Depois' };
      db.save({ ...next, chat: [...next.chat, entry] }, [{ op: 'add', path: '/chat/-', value: entry }]);
      expect(db.load().campaign.name).toBe(next.campaign.name);
      expect(db.load().tokens[TOKEN]?.position).toEqual(position);
      expect(db.load().chat.at(-1)).toEqual(entry);
    } finally {
      probe.close();
      db.close();
    }
  });

  it('refuses to create a campaign over an existing one, and to load an empty file', () => {
    const path = join(tempDir(), 'c.db');
    const s = state();
    CampaignDb.create(path, s.campaign, 0).close();
    expect(() => CampaignDb.create(path, s.campaign, 0)).toThrow(CampaignDbError);
    const empty = CampaignDb.open(join(tempDir(), 'vazio.db'));
    expect(() => empty.load()).toThrow('Arquivo sem campanha');
    empty.close();
  });

  it('migrates v3 characters with an empty inventory and tokens without a character', () => {
    const path = join(tempDir(), 'v3.db');
    const legacy = openDatabase(path);
    legacy.exec(`
      CREATE TABLE campaign (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL, active_map_id TEXT) STRICT;
      CREATE TABLE players (id TEXT PRIMARY KEY, display_name TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('gm', 'player'))) STRICT;
      CREATE TABLE maps (id TEXT PRIMARY KEY, name TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, background TEXT, cell_px INTEGER) STRICT;
      CREATE TABLE tokens (id TEXT PRIMARY KEY, map_id TEXT NOT NULL REFERENCES maps (id) ON DELETE CASCADE, name TEXT NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL, size TEXT NOT NULL, monster_id TEXT, image TEXT, owner_ids TEXT NOT NULL) STRICT;
      CREATE TABLE chat (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, entry TEXT NOT NULL) STRICT;
      CREATE TABLE characters (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES players (id), name TEXT NOT NULL, build TEXT NOT NULL) STRICT;
      PRAGMA user_version = 3;
    `);
    legacy.prepare('INSERT INTO campaign (id, name, created_at, active_map_id) VALUES (?, ?, ?, ?)').run(randomUUID(), 'V3', 0, MAP);
    legacy.prepare('INSERT INTO players (id, display_name, role) VALUES (?, ?, ?)').run(ANA, 'Ana', 'player');
    legacy.prepare('INSERT INTO maps (id, name, width, height, background, cell_px) VALUES (?, ?, ?, ?, ?, ?)').run(MAP, 'Caverna', 10, 10, null, null);
    legacy.prepare('INSERT INTO tokens (id, map_id, name, x, y, size, monster_id, image, owner_ids) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(TOKEN, MAP, 'Goblin', 0, 0, 'small', 'goblin', null, '[]');
    legacy.prepare('INSERT INTO characters (id, owner_id, name, build) VALUES (?, ?, ?, ?)').run(HERO, ANA, 'Thorin', JSON.stringify({ baseScores: null, rolledScores: null, steps: [] }));
    legacy.close();

    const migrated = CampaignDb.open(path);
    expect(migrated.migration).toEqual({ from: 3, to: CAMPAIGN_DB_SCHEMA_VERSION, backup: `${path}.bak` });
    const loaded = migrated.load();
    expect(loaded.characters[HERO]?.inventory).toEqual({ currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [] });
    expect(loaded.characters[HERO]?.adjustments).toEqual([]);
    expect(loaded.characters[HERO]?.hp).toEqual({ damage: 0, temp: 0 });
    expect(loaded.characters[HERO]?.deathSaves).toEqual({ successes: 0, failures: 0, stable: false, dead: false });
    expect(loaded.characters[HERO]?.concentration).toBeNull();
    expect(loaded.characters[HERO]?.hitDiceSpent).toEqual({});
    expect(loaded.characters[HERO]?.spellSlotsSpent).toEqual({ byLevel: {}, pact: 0 });
    expect(loaded.characters[HERO]?.wizardPreparation).toBeUndefined();
    expect(loaded.characters[HERO]?.resourcesSpent).toEqual({});
    expect(loaded.tokens[TOKEN]?.hp).toBeNull();
    expect(loaded.tokens[TOKEN]?.characterId).toBeNull();
    migrated.close();
  });

  it('persists cellPx and migrates v1 campaign databases with cellPx = null', () => {
    const path = join(tempDir(), 'legacy.db');
    const legacy = openDatabase(path);
    legacy.exec(`
      CREATE TABLE campaign (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL, active_map_id TEXT) STRICT;
      CREATE TABLE players (id TEXT PRIMARY KEY, display_name TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('gm', 'player'))) STRICT;
      CREATE TABLE maps (id TEXT PRIMARY KEY, name TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, background TEXT) STRICT;
      CREATE TABLE tokens (id TEXT PRIMARY KEY, map_id TEXT NOT NULL REFERENCES maps (id) ON DELETE CASCADE, name TEXT NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL, size TEXT NOT NULL, monster_id TEXT, image TEXT, owner_ids TEXT NOT NULL) STRICT;
      CREATE TABLE chat (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, entry TEXT NOT NULL) STRICT;
      PRAGMA user_version = 1;
    `);
    const campaignId = randomUUID();
    legacy.prepare('INSERT INTO campaign (id, name, created_at, active_map_id) VALUES (?, ?, ?, ?)').run(campaignId, 'Legada', 0, MAP);
    legacy.prepare('INSERT INTO maps (id, name, width, height, background) VALUES (?, ?, ?, ?, ?)').run(MAP, 'Antigo', 20, 15, null);
    legacy.close();

    const migrated = CampaignDb.open(path);
    expect(migrated.migration).toEqual({ from: 1, to: CAMPAIGN_DB_SCHEMA_VERSION, backup: `${path}.bak` });
    const loaded = migrated.load();
    expect(loaded.maps[MAP]).toEqual({ id: MAP, name: 'Antigo', width: 20, height: 15, background: null, cellPx: null, scene3d: null, fog: defaultMapFog(20, 15), walls: [], lighting: defaultMapLighting(), lights: [], propLightOverrides: {}, traps: [], pins: [] });

    const withGrid = randomUUID();
    const with3d = randomUUID();
    const sha = 'a'.repeat(64);
    const sha3d = 'b'.repeat(64);
    const calibratedMap = { id: withGrid, name: 'Calibrado', width: 30, height: 20, background: sha, cellPx: 70, gridOffsetX: -14, gridOffsetY: 9, scene3d: null, fog: defaultMapFog(30, 20), walls: [], lighting: defaultMapLighting(), lights: [], propLightOverrides: {}, traps: [], pins: [] };
    const map3d = {
      id: with3d,
      name: 'Masmorra 3D',
      width: 32,
      height: 32,
      background: null,
      cellPx: null,
      scene3d: sha3d,
      fog: defaultMapFog(32, 32),
      walls: [
        { id: randomUUID(), x1: 2, y1: 2, x2: 10, y2: 2, kind: 'wall' as const, open: false, locked: false, layer: 'surface' as const, source: 'baked_3d' as const },
        { id: randomUUID(), x1: 10, y1: 2, x2: 11, y2: 2, kind: 'door' as const, open: true, locked: false, layer: 'surface' as const, source: 'manual' as const },
      ],
      lighting: defaultMapLighting('interior', 'night'),
      lights: [],
      propLightOverrides: {},
      traps: [], pins: [],
    };
    migrated.save({
      ...loaded,
      maps: {
        ...loaded.maps,
        [withGrid]: calibratedMap,
        [with3d]: map3d,
      },
    });
    const reloaded = migrated.load();
    expect(reloaded.maps[withGrid]).toEqual(calibratedMap);
    expect(reloaded.maps[with3d]).toEqual(map3d);
    migrated.close();
  });

  it('migrates a character form Concentration to the caster link and adds the token form and shift (notes 0124 and 0125)', () => {
    const path = join(tempDir(), 'forms.db');
    // A versão 28 é a última antes da migração de forma (nota 0124).
    // Criar o schema histórico de verdade, sem depender da versão mais recente.
    const legacyVersion = 28;
    const legacy = openDatabase(path);
    expect(migrate(legacy, CAMPAIGN_DB_MIGRATIONS.slice(0, legacyVersion))).toEqual({ from: 0, to: legacyVersion });
    const form = { monsterId: 'brown_bear', name: 'Brown Bear', source: { spellId: 'shapechange', entryId: TOKEN }, sourceName: 'Shapechange', keepItems: false, keepMental: true, spells: true, concentration: 'shapechange', vanishTempHp: true };
    legacy.prepare('INSERT INTO campaign (id, name, created_at, active_map_id) VALUES (?, ?, ?, ?)').run(randomUUID(), 'Legada', 0, MAP);
    legacy.prepare('INSERT INTO players (id, display_name, role) VALUES (?, ?, ?)').run(ANA, 'Ana', 'player');
    legacy.prepare('INSERT INTO maps (id, name, width, height, background) VALUES (?, ?, ?, ?, ?)').run(MAP, 'Caverna', 30, 20, null);
    legacy.prepare('INSERT INTO tokens (id, map_id, name, x, y, size, monster_id, owner_ids) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(TOKEN, MAP, 'Goblin 1', 300, 500, 'small', 'goblin', '[]');
    legacy.prepare('INSERT INTO characters (id, owner_id, name, build, form) VALUES (?, ?, ?, ?, ?)').run(HERO, ANA, 'Thorin', JSON.stringify({ baseScores: null, rolledScores: null, steps: [] }), JSON.stringify(form));
    legacy.close();
    const migrated = CampaignDb.open(path);
    expect(migrated.migration).toEqual({ from: legacyVersion, to: CAMPAIGN_DB_SCHEMA_VERSION, backup: `${path}.bak` });
    const loaded = migrated.load();
    expect(loaded.characters[HERO]?.form?.concentration).toEqual({ characterId: HERO, spellId: 'shapechange' });
    expect(loaded.tokens[TOKEN]?.form).toBeNull();
    expect(loaded.tokens[TOKEN]?.shift).toBeNull();
    expect(loaded.maps[MAP]?.traps).toEqual([]);
    expect(loaded.travel).toBeNull();
    expect(loaded.characters[HERO]?.crafting).toEqual([]);
    expect(loaded.tokens[TOKEN]).toMatchObject({ mounted: null, underwater: false, resized: null, npcJournal: [] });
    expect(loaded.characters[HERO]).toMatchObject({ biography: {}, journal: [], movementEncumbrance: false });
    expect(loaded).toMatchObject({ groups: {}, vehicles: {}, factions: {}, bastions: {}, bastionCatalog: {}, sheetPreferences: {}, encounters: {} });
    // A viagem em andamento vai e volta do banco (nota 0134).
    const travel = { terrainId: 'forest', mode: { kind: 'pace' as const, pace: 'normal' as const }, road: true, flying: false, slower: false, gear: false, highAltitude: false, characterIds: [HERO], hours: 9, exertion: 9, gallopHours: 1 };
    migrated.save({ ...loaded, travel });
    expect(migrated.load().travel).toEqual(travel);
    migrated.close();
  });

  it('migrates the pre-loyalty NPC vitals database without inventing loyalty scores', () => {
    const path = join(tempDir(), 'npc-loyalty.db');
    const priorVersion = CAMPAIGN_DB_MIGRATIONS.findIndex(sql => sql.includes('ADD COLUMN npc_loyalty'));
    const legacy = openDatabase(path);
    migrate(legacy, CAMPAIGN_DB_MIGRATIONS.slice(0, priorVersion));
    legacy.prepare('INSERT INTO campaign (id, name, created_at, active_map_id) VALUES (?, ?, ?, ?)').run(randomUUID(), 'Legada', 0, MAP);
    legacy.prepare('INSERT INTO maps (id, name, width, height, background) VALUES (?, ?, ?, ?, ?)').run(MAP, 'Mapa', 30, 20, null);
    const important = { successes: 0, failures: 0, stable: false, dead: false };
    legacy.prepare('INSERT INTO tokens (id, map_id, name, x, y, size, monster_id, owner_ids, npc_death_saves) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(TOKEN, MAP, 'Goblin 1', 300, 500, 'small', 'goblin', '[]', JSON.stringify(important));
    legacy.close();
    const migrated = CampaignDb.open(path);
    expect(migrated.migration).toEqual({ from: priorVersion, to: CAMPAIGN_DB_SCHEMA_VERSION, backup: `${path}.bak` });
    const loaded = migrated.load();
    const token = loaded.tokens[TOKEN];
    if (!token) throw new Error('Missing migrated token');
    expect(token.npcDeathSaves).toEqual(important);
    expect(token.npcLoyalty).toBeUndefined();
    migrated.save({ ...loaded, tokens: { ...loaded.tokens, [TOKEN]: { ...token, npcLoyalty: 0 } } });
    expect(migrated.load().tokens[TOKEN]?.npcLoyalty).toBe(0);
    migrated.close();
  });

  it('migrates v15 campaign databases to v16 with empty walls array', () => {
    const path = join(tempDir(), 'v15.db');
    const legacy = openDatabase(path);
    legacy.exec(`
      CREATE TABLE campaign (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL, active_map_id TEXT, combat TEXT, rest TEXT) STRICT;
      CREATE TABLE players (id TEXT PRIMARY KEY, display_name TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('gm', 'player'))) STRICT;
      CREATE TABLE maps (id TEXT PRIMARY KEY, name TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, background TEXT, cell_px INTEGER, scene_3d TEXT, fog TEXT) STRICT;
      CREATE TABLE tokens (id TEXT PRIMARY KEY, map_id TEXT NOT NULL REFERENCES maps (id) ON DELETE CASCADE, name TEXT NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL, size TEXT NOT NULL, monster_id TEXT, image TEXT, owner_ids TEXT NOT NULL, character_id TEXT, hp TEXT, conditions TEXT NOT NULL DEFAULT '{"active":[],"exhaustion":0}', vision_feet INTEGER) STRICT;
      CREATE TABLE chat (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, entry TEXT NOT NULL) STRICT;
      CREATE TABLE characters (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES players (id), name TEXT NOT NULL, build TEXT NOT NULL, inventory TEXT NOT NULL DEFAULT '{"currency":{"cp":0,"sp":0,"ep":0,"gp":0,"pp":0},"items":[]}', adjustments TEXT NOT NULL DEFAULT '[]', hp TEXT NOT NULL DEFAULT '{"damage":0,"temp":0}', conditions TEXT NOT NULL DEFAULT '{"active":[],"exhaustion":0}', death_saves TEXT NOT NULL DEFAULT '{"successes":0,"failures":0,"stable":false,"dead":false}', concentration TEXT NOT NULL DEFAULT 'null', hit_dice_spent TEXT NOT NULL DEFAULT '{}', spell_slots_spent TEXT NOT NULL DEFAULT '{"byLevel":{},"pact":0}', resources_spent TEXT NOT NULL DEFAULT '{}') STRICT;
      PRAGMA user_version = 15;
    `);
    legacy.prepare('INSERT INTO campaign (id, name, created_at, active_map_id) VALUES (?, ?, ?, ?)').run(randomUUID(), 'V15', 0, MAP);
    legacy.prepare('INSERT INTO maps (id, name, width, height, background, cell_px, scene_3d, fog) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(MAP, 'Sala', 12, 12, null, null, null, null);
    legacy.close();

    const migrated = CampaignDb.open(path);
    expect(migrated.migration).toEqual({ from: 15, to: CAMPAIGN_DB_SCHEMA_VERSION, backup: `${path}.bak` });
    const loaded = migrated.load();
    expect(loaded.maps[MAP]?.walls).toEqual([]);
    expect(loaded.maps[MAP]?.lighting).toEqual(defaultMapLighting());
    expect(loaded.maps[MAP]?.lights).toEqual([]);
    expect(loaded.maps[MAP]?.propLightOverrides).toEqual({});
    migrated.close();
  });

  it('migrates v15 campaign databases to the latest version and round-trips lighting, lights, and propLightOverrides', () => {
    const path = join(tempDir(), 'v15-lighting.db');
    const legacy = openDatabase(path);
    legacy.exec(`
      CREATE TABLE campaign (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL, active_map_id TEXT, combat TEXT, rest TEXT) STRICT;
      CREATE TABLE players (id TEXT PRIMARY KEY, display_name TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('gm', 'player'))) STRICT;
      CREATE TABLE maps (id TEXT PRIMARY KEY, name TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, background TEXT, cell_px INTEGER, scene_3d TEXT, fog TEXT) STRICT;
      CREATE TABLE tokens (id TEXT PRIMARY KEY, map_id TEXT NOT NULL REFERENCES maps (id) ON DELETE CASCADE, name TEXT NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL, size TEXT NOT NULL, monster_id TEXT, image TEXT, owner_ids TEXT NOT NULL, character_id TEXT, hp TEXT, conditions TEXT NOT NULL DEFAULT '{"active":[],"exhaustion":0}', vision_feet INTEGER) STRICT;
      CREATE TABLE chat (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, entry TEXT NOT NULL) STRICT;
      CREATE TABLE characters (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES players (id), name TEXT NOT NULL, build TEXT NOT NULL, inventory TEXT NOT NULL DEFAULT '{"currency":{"cp":0,"sp":0,"ep":0,"gp":0,"pp":0},"items":[]}', adjustments TEXT NOT NULL DEFAULT '[]', hp TEXT NOT NULL DEFAULT '{"damage":0,"temp":0}', conditions TEXT NOT NULL DEFAULT '{"active":[],"exhaustion":0}', death_saves TEXT NOT NULL DEFAULT '{"successes":0,"failures":0,"stable":false,"dead":false}', concentration TEXT NOT NULL DEFAULT 'null', hit_dice_spent TEXT NOT NULL DEFAULT '{}', spell_slots_spent TEXT NOT NULL DEFAULT '{"byLevel":{},"pact":0}', resources_spent TEXT NOT NULL DEFAULT '{}') STRICT;
      PRAGMA user_version = 15;
    `);
    legacy.prepare('INSERT INTO campaign (id, name, created_at, active_map_id) VALUES (?, ?, ?, ?)').run(randomUUID(), 'V15', 0, MAP);
    legacy.prepare('INSERT INTO maps (id, name, width, height, background, cell_px, scene_3d, fog) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(MAP, 'Masmorra', 20, 20, null, null, null, null);
    legacy.close();

    const migrated = CampaignDb.open(path);
    expect(migrated.migration).toEqual({ from: 15, to: CAMPAIGN_DB_SCHEMA_VERSION, backup: `${path}.bak` });
    const loaded = migrated.load();
    expect(loaded.maps[MAP]?.lighting).toEqual(defaultMapLighting('exterior', 'day'));
    expect(loaded.maps[MAP]?.lights).toEqual([]);
    expect(loaded.maps[MAP]?.propLightOverrides).toEqual({});

    const customLight = {
      id: randomUUID(),
      name: 'Tocha da Ana',
      kind: 'light' as const,
      enabled: true,
      brightFeet: 20,
      dimFeet: 20,
      darknessFeet: 0,
      spellLevel: null,
      angleDeg: 360,
      directionDeg: 0,
      color: '#ff9442',
      flicker: true,
      layer: 'surface' as const,
      elevationFeet: 5,
      attach: { kind: 'point' as const, x: 4, y: 6 },
      ownerId: null,
    };
    const existingMap = loaded.maps[MAP];
    if (!existingMap) throw new Error('Expected migrated map');
    const nextState: SessionState = {
      ...loaded,
      maps: {
        ...loaded.maps,
        [MAP]: {
          ...existingMap,
          lighting: { environment: 'interior', timeOfDay: 'night', ambientOverride: null },
          lights: [customLight],
          propLightOverrides: { 'prop:0:greyvein.standing_torch': 'off' },
          propLightSettings: { 'prop:0:greyvein.standing_torch': { color: '#123456', brightFeet: 35, dimFeet: 15, flicker: false } },
        },
      },
    };
    migrated.save(nextState);
    const reloaded = migrated.load();
    expect(reloaded.maps[MAP]?.lighting).toEqual({ environment: 'interior', timeOfDay: 'night', ambientOverride: null });
    expect(reloaded.maps[MAP]?.lights).toEqual([customLight]);
    expect(reloaded.maps[MAP]?.propLightOverrides).toEqual({ 'prop:0:greyvein.standing_torch': 'off' });
    expect(reloaded.maps[MAP]?.propLightSettings).toEqual(nextState.maps[MAP]?.propLightSettings);
    migrated.close();
  });
});

describe('CampaignLibrary', () => {
  it('checks saved Studio revisions without touching the campaign index and fails closed on unreadable saves', () => {
    const dir = tempDir();
    const app = AppDb.open(join(dir, 'app.db'));
    const library = new CampaignLibrary(app, join(dir, 'campaigns'));
    const revision = 'a'.repeat(64);
    const created = library.open({ kind: 'new', name: 'Mina' });
    created.close();
    const saved = library.open({ kind: 'existing', id: created.campaign.id });
    try {
      if (!saved.restored) throw new Error('Missing campaign');
      saved.save({ ...saved.restored, compendiumPackages: [{
        revision, namespace: 'module:fixture', title: 'Fixture', version: '1', records: 1, bytes: 100, shards: ['b'.repeat(64)],
      }] });
    } finally { saved.close(); }
    try {
      const live = library.open({ kind: 'new', name: 'Torre' });
      try {
        const before = library.list();
        expect(() => { library.assertStudioRevisionUnused(revision); }).toThrow('Mina');
        expect(() => { library.assertStudioRevisionUnused('c'.repeat(64)); }).not.toThrow();
        expect(library.list()).toEqual(before);
      } finally { live.close(); }
      const missing = join(dir, 'absent.db');
      app.touchCampaign({ id: randomUUID(), file: missing, name: 'Ausente' }, Date.now());
      expect(() => { library.assertStudioRevisionUnused('c'.repeat(64)); }).toThrow('Ausente');
      expect(existsSync(missing)).toBe(false);
    } finally { app.close(); }
  });

  it('creates one file per campaign and reopens it from the index', () => {
    const dir = tempDir();
    const app = AppDb.open(join(dir, 'app.db'));
    const library = new CampaignLibrary(app, join(dir, 'campaigns'), () => 100);

    const created = library.open({ kind: 'new', name: 'A Mina Perdida' });
    expect(created.restored).toBeUndefined();
    created.close();
    const [summary] = library.list();
    expect(summary).toMatchObject({ id: created.campaign.id, name: 'A Mina Perdida', lastOpenedAt: 100 });
    expect(existsSync(summary?.file ?? '')).toBe(true);

    const reopened = library.open({ kind: 'existing', id: created.campaign.id });
    expect(reopened.restored?.campaign).toEqual(created.campaign);
    reopened.close();
    expect(() => library.open({ kind: 'existing', id: randomUUID() })).toThrow(CampaignNotFoundError);

    rmSync(summary?.file ?? '');
    expect(() => library.open({ kind: 'existing', id: created.campaign.id })).toThrow(CampaignNotFoundError);
    app.close();
  });

  it('deletes a campaign: file and backup to the trash, SQLite side files removed, out of the index', async () => {
    const dir = tempDir();
    const app = AppDb.open(join(dir, 'app.db'));
    const trashed: string[] = [];
    const library = new CampaignLibrary(app, join(dir, 'campaigns'), () => 1, (file) => {
      trashed.push(file);
      rmSync(file);
      return Promise.resolve();
    });
    const keep = library.open({ kind: 'new', name: 'Fica' });
    keep.close();
    const gone = library.open({ kind: 'new', name: 'Sai' });
    gone.close();
    const file = library.list().find((c) => c.id === gone.campaign.id)?.file ?? '';
    copyFileSync(file, `${file}.bak`);
    writeFileSync(`${file}-wal`, '');
    writeFileSync(`${file}-shm`, '');

    await library.delete(gone.campaign.id);
    expect(trashed).toEqual([file, `${file}.bak`]);
    expect([`${file}-wal`, `${file}-shm`].some((f) => existsSync(f))).toBe(false);
    expect(library.list().map((c) => c.name)).toEqual(['Fica']);
    await expect(library.delete(gone.campaign.id)).rejects.toThrow(CampaignNotFoundError);
    app.close();
  });

  it('removes from the index a campaign whose file is already gone', async () => {
    const dir = tempDir();
    const app = AppDb.open(join(dir, 'app.db'));
    const library = new CampaignLibrary(app, join(dir, 'campaigns'));
    const lost = library.open({ kind: 'new', name: 'Perdida' });
    lost.close();
    rmSync(library.list()[0]?.file ?? '');
    await library.delete(lost.campaign.id);
    expect(library.list()).toEqual([]);
    app.close();
  });
});
