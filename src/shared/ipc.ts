import type { SpellTargetPart } from './spell-target-presentation';
import type { CompendiumPage, CompendiumQuery } from './compendium-browser';
import type { HomebrewImport } from './homebrew-file';
import type { MonsterEnvironmentRow, RollTableFile } from './roll-tables';
import type { StudioReview, StudioImportResult, StudioPreview, StudioInstalledPackage, StudioLibraryQuery, StudioLibraryPage, StudioLibrarySelection, StudioLibraryDetail, StudioLibraryDetailQuery, StudioReferenceRequest, StudioActivation, StudioRevisionPreview } from './compendium-studio';
import type { AppInfo, HostTableRequest, IpcError, JoinTableRequest, Preferences, WindowDisplay, WindowDisplayPatch } from './ipc-schemas';
import type { CraftPlan, Creature, DerivedSheet, InventoryLine, SpellMaterialStatus } from 'rules-engine';
import type { ItemActivity, Ability, Affliction, Area, Condition, CraftChoice, DamageType, Hazard, Item, LootType, ConsumableType, ConsumableSubtype, Size, Skill, Spell, Trap } from 'rules-engine/schemas';
import type { VisionProfile } from 'rules-engine/vision';
import type { ContentKind, ContentPayload, GameMap, Intent, IntentResultSchema, MapPing, PatchOp, Role, SessionState, SummonOffer, Token, VoiceAudio, VoiceCommand, VoiceRoster, VoiceSignal, NpcRollTarget, SpellEffectPart } from './protocol';
import type { z } from 'zod';
import type { SpellClassOption } from './spell-class-sources';

export type { AppInfo, CampaignChoice, HostTableRequest, IpcError, JoinTableRequest, Preferences, WindowDisplay, WindowDisplayPatch, WindowStartupMode, WindowInterfaceScale } from './ipc-schemas';

/** Tamanho máximo de um erro que a tela manda ao registro local. */
export const MAX_ERROR_REPORT_CHARS = 4_000;

/** As cópias de um item publicado que mudam com a definição nova, por dono, ou o que impede a mudança (nota 0248). */
export interface ItemEditPreview {
  owners: { owner: string; changes: string[] }[];
  problem?: string | undefined;
}

export interface RecoveryPlayer {
  id: string;
  displayName: string;
  previous: string | null;
}

export interface TokenVisionPreview {
  playerId: string | null;
  map: GameMap;
  tokens: Token[];
}

/** Canais de IPC. `table:event`, `window:display-event`, `asset3d:catalog-event` e `updater:event` vão do main para o renderer; os outros são `invoke`. */
export const IpcChannel = {
  getAppInfo: 'app:get-info',
  reportError: 'diagnostics:report',
  copyDiagnostics: 'diagnostics:copy',
  getPreferences: 'app:get-preferences',
  getWindowDisplay: 'window:get-display',
  setWindowDisplay: 'window:set-display',
  windowDisplayEvent: 'window:display-event',
  listCampaigns: 'campaigns:list',
  deleteCampaign: 'campaigns:delete',
  recoveryIdentity: 'identity:public',
  recoveryPlayers: 'campaigns:players',
  approvePlayerKey: 'campaigns:approve-key',
  searchMonsters: 'compendium:search-monsters',
  browseCompendium: 'compendium:browse',
  hostTable: 'table:host',
  joinTable: 'table:join',
  leaveTable: 'table:leave',
  retryPersistence: 'table:retry-persistence',
  exportRecovery: 'table:export-recovery',
  openRecovery: 'campaigns:open-recovery',
  restoreRecovery: 'campaigns:restore-recovery',
  getTable: 'table:get',
  importAsset: 'assets:import',
  importSound: 'assets:import-sound',
  importModel: 'assets:import-model',
  voiceCommand: 'voice:command',
  voiceRoster: 'voice:roster',
  effectTargets: 'compendium:effect-targets',
  save3dMapAsset: 'assets:save-3d-map',
  list3dAssetFolders: 'assets3d:list-folders',
  add3dAssetFolder: 'assets3d:add-folder',
  remove3dAssetFolder: 'assets3d:remove-folder',
  reload3dAssets: 'assets3d:reload',
  asset3dCatalogStatus: 'assets3d:status',
  asset3dCatalogEvent: 'assets3d:progress',
  characterSheet: 'table:character-sheet',
  creationOptions: 'compendium:creation-options',
  searchItems: 'compendium:search-items',
  spellCatalog: 'compendium:spell-catalog',
  contentTemplates: 'compendium:content-templates',
  contentTemplate: 'compendium:content-template',
  previewMonsterBlock: 'compendium:preview-monster-block',
  exportHomebrew: 'content:export-homebrew',
  importHomebrew: 'content:import-homebrew',
  exportRollTables: 'roll-tables:export',
  importRollTables: 'roll-tables:import',
  monsterEnvironments: 'compendium:monster-environments',
  previewStudioPackage: 'content:preview-studio-package',
  cancelStudioPreview: 'content:cancel-studio-preview',
  importStudioPackage: 'content:import-studio-package',
  installStudioPackage: 'content:install-studio-package',
  enableStudioPackage: 'content:enable-studio-package',
  previewStudioRevision: 'content:preview-studio-revision',
  listStudioPackages: 'content:list-studio-packages',
  removeStudioRevision: 'content:remove-studio-revision',
  browseStudioPackage: 'content:browse-studio-package',
  detailStudioEntry: 'content:detail-studio-entry',
  applyStudioReference: 'content:apply-studio-reference',
  importStudioSelection: 'content:import-studio-selection',
  previewItemEdit: 'content:preview-item-edit',
  inventoryLabels: 'compendium:inventory-labels',
  groupSheetSnapshot: 'table:group-sheet-snapshot',
  encounterInventorySnapshot: 'table:encounter-inventory-snapshot',
  characterHpMaxima: 'table:character-hp-maxima',
  tokenVisionProfiles: 'table:token-vision-profiles',
  tokenVisionPreview: 'table:token-vision-preview',
  monsterActions: 'compendium:monster-actions',
  monsterBlock: 'compendium:monster-block',
  npcDefenses: 'table:npc-defenses',
  traps: 'compendium:traps',
  hazards: 'compendium:hazards',
  afflictions: 'compendium:afflictions',
  vessels: 'compendium:vessels',
  craftPlan: 'compendium:craft-plan',
  sendIntent: 'table:intent',
  chatHistory: 'table:chat-history',
  tableEvent: 'table:event',
  getUpdateStatus: 'app:update-status',
  installUpdate: 'app:install-update',
  updateEvent: 'app:update-event',
} as const;

/** Resposta serializável do main: erros viram valor, nunca exceção. */
export type IpcResult<T> = { ok: true; value: T } | { ok: false; error: IpcError };

export type IntentResultPayload = z.infer<typeof IntentResultSchema>['payload'];

/** A mesa em que este app está. */
export interface TableInfo {
  /** `host`: este app hospeda (o usuário é o mestre); `player`: entrou na mesa de outro. */
  mode: 'host' | 'player';
  role: Role;
  playerId: string;
  campaignName: string;
  /** Só no modo `host`: porta e endereços para passar aos jogadores. */
  port?: number;
  addresses?: string[];
}

/** Uma campanha hospedada nesta máquina. */
export interface CampaignSummary {
  id: string;
  name: string;
  lastOpenedAt: number;
}

/** Um monstro do compêndio, para colocar como token. */
export interface MonsterSummary {
  image?: string;
  id: string;
  name: string;
  size: Size;
  /** Nível de desafio (0,125 = 1/8). */
  cr: number;
  /** XP do bloco e, quando houver, o XP no covil (o cálculo de encontros; nota 0129). */
  xp: number;
  lairXp?: number | undefined;
}

/** Um item do compêndio, para o inventário. Item mágico genérico: escolher `variants` e `bases`. */
export interface GroupInventoryRow {
  id: string;
  image?: string;
  name: string;
  quantity: number;
  kind?: 'weapon' | 'equipment' | 'tool' | 'consumable' | 'container';
  weight?: number;
  price?: { value: number; denomination: string };
  rarity?: string;
  uses?: { value: number; max: number };
}
export interface GroupInventoryView { revision: number; items: GroupInventoryRow[] }
export interface EncounterInventoryRow extends GroupInventoryRow {
  line: InventoryLine;
  detail?: InventoryItemDetail;
}
export interface EncounterInventorySnapshot {
  campaignId: string; playerId: string; encounterId: string; revision: number; items: EncounterInventoryRow[];
}
/** One local-table snapshot, with derived sheets only for authorized members. */
export interface GroupSheetSnapshot {
  campaignId: string;
  playerId: string;
  role: Role;
  groupId: string;
  viewRevision: number;
  inventory: GroupInventoryView;
  members: { id: string; snapshot: CharacterSheetView }[];
}

export interface InventoryLabelRef { itemId: string; variantId?: string; baseItemId?: string; spellId?: string }

export interface NpcToolDefinition {
  id: string;
  name: string;
  ability: Ability;
  utilize: string;
  checkBonus?: number;
}
export interface NpcToolEntry extends NpcToolDefinition {
  checkAbility: Ability;
  proficiency: 0 | 0.5 | 1 | 2;
  bonus: number;
  held: boolean;
}
export interface ItemSummary {
  image?: string;
  id: string;
  name: string;
  kind: 'weapon' | 'armor' | 'tool' | 'gear' | 'magic_item';
  tool?: NpcToolDefinition;
  lootType?: LootType;
  lootSubtype?: string;
  consumableType?: ConsumableType;
  consumableSubtype?: ConsumableSubtype;
  /** Raridades possíveis (as das variantes, em ordem) ou raridade narrativa do saque. */
  rarity?: string[];
  attunement: boolean;
  attunementBy?: string;
  activityMaterialIneligible?: true;
  /** Capacidades de NPC estritamente suportadas, por variante. */
  npcCapabilities?: { activities?: ItemActivity[]; requiresAttunement?: boolean; variantId?: string; baseItemId?: string; healing?: boolean; restoration?: boolean; defense?: boolean; saveBonus?: boolean; passive?: boolean; charges?: { max: number; regain?: string }; casting?: { requiresAttunement: boolean; requiresEquipped: boolean; requiresSpellcaster?: boolean; spells: { spellId: string; name: string; choices: { charges: number; level: number }[] }[] }; armor?: { category: 'light' | 'medium' | 'heavy' | 'shield'; base: number; dexterity: boolean; dexCap?: number; bonus: number; strength?: number; stealth: boolean; requiresAttunement: boolean }; weapon?: { versatile: boolean; reach?: number; range?: { normal: number; long: number }; ammunition?: string; thrown?: boolean; requiresAttunement?: boolean; manual?: boolean; attackBonus?: number; damageBonus?: number; extraDamage?: string[] } }[];
  /** `spells`: as magias que cabem, na variante de um pergaminho (nota 0076). */
  variants: { id: string; name: string; spells?: { id: string; name: string }[] }[];
  bases: { id: string; name: string }[];
  /** O preço do compêndio, quando há. */
  cost?: { amount: number; coin: 'cp' | 'sp' | 'ep' | 'gp' | 'pp' };
  /** Serviço (nota 0130): paga-se por dia, por milha ou por vez, sem ir para o inventário. */
  service?: { per?: 'day' | 'mile' };
  /** Montaria (nota 0130): o bloco do monstro e a capacidade de carga, em libras. */
  mount?: { monsterId: string; monsterName: string; carryingCapacity: number };
}

/** Ação de um monstro do compêndio que o mestre usa com o token: ataque ou salvaguarda. */
/** Bloco de um monstro com os modificadores e salvaguardas calculados pelo motor. */
export interface NpcDamageReductionView {
  damageType: string;
  amount: string;
  source: string;
}

/** Identity of the block inputs, independent of HP and spent resources. */
export function npcBlockKey(token: Pick<Token, 'id' | 'monsterId' | 'form' | 'shift' | 'size' | 'npcInventory'>): string {
  return JSON.stringify([token.id, token.monsterId, token.form, token.shift, token.size, token.npcInventory?.revision]);
}

export interface NpcResolvedBlock {
  key: string;
  block: MonsterBlockView;
  actions: MonsterAction[];
  formLabel?: string;
}

export interface NpcRollPreview {
  target: NpcRollTarget;
  label?: string;
  modifier: number;
  mode: 'normal' | 'advantage' | 'disadvantage';
  parts: { label: string; value: number }[];
  advantage: string[];
  disadvantage: string[];
  bonusDice: { dice: string; subtract: boolean; source: string }[];
  reminders: string[];
  rules: { rule: string; source: string }[];
}

export interface NpcDefenseView {
  /** Visible-snapshot predictions, never authoritative rolls. */
  rollPreviews?: NpcRollPreview[];
  /** True when equipped armor without training prohibits spellcasting. */
  armorCastBlocked?: boolean;
  /** Matched block and executable actions for the authorized visible token. */
  resolved?: NpcResolvedBlock;
  baseAc: number;
  ac: number;
  acBreakdown?: { label: string; value: number; kind: 'base' | 'bonus' | 'minimum' }[];
  speed?: Creature['speed'];
  senseEntries?: { sense: string; feet: number }[];
  resistances: string[];
  vulnerabilities: string[];
  immunities: string[];
  conditionImmunities: string[];
  damageReductions?: NpcDamageReductionView[];
  reminders: string[];
}

export interface MonsterBlockView {
  artwork?: string;
  tokenArtwork?: string;
  creature: Creature;
  proficiencyBonus?: number;
  /** Published block only, without token equipment or situational effects. */
  defenses?: Pick<NpcDefenseView, 'resistances' | 'vulnerabilities' | 'immunities' | 'conditionImmunities' | 'damageReductions' | 'reminders'> & {
    senseEntries: { sense: string; feet: number }[];
  };
  abilities: Record<Ability, { modifier: number; save: number }>;
  /** Published totals or base ability modifiers, not contextual token checks. */
  toolEntries?: NpcToolEntry[];
  skillEntries?: { key: Skill; ability: Ability; bonus: number; listed: boolean; proficiency?: 0 | 0.5 | 1 | 2; passive?: number }[];
  /** Magias do bloco (nota 0067), com o nome e o que a mesa resolve. */
  spells: {
    spellId: string;
    name: string;
    level: number;
    concentration: boolean;
    structured: boolean;
    presentation?: SpellPresentation;
    effectPreview?: { parts: SpellEffectPart[]; initialParts: number[]; area?: Spell['area'] };
    casting?: { ability: Ability; modifier: number; attackBonus: number; saveDc: number };
    activation?: Creature['actions'][number]['activation'];
    note?: string;
    use?: { id: string; perDay: number };
    /** A ação que conjura (nota 0096), com o limite dela; `count`: quantas magias de uma vez (Hellfire Spellcasting; nota 0138). */
    action?: { id: string; name: string; limit?: ActionLimit; count?: number };
    /** Na ação de várias magias, esta troca uma das outras, uma vez (nota 0138). */
    replaces?: true;
  }[];
}

/** Limite de uso publicado no bloco. */
type ActionLimit = NonNullable<Creature['actions'][number]['limit']>;

export type MonsterAction =
  | {
      kind: 'attack';
      id: string;
      name: string;
      toHit: number;
      /** Dano como publicado: a expressão e o tipo (id do motor; a tela traduz). */
      damage: { dice: string; type: DamageType }[];
      reach?: number;
      range?: number;
      limit?: ActionLimit;
    }
  | {
      kind: 'save';
      id: string;
      name: string;
      ability: Ability;
      dc: number;
      damage: { dice: string; type: DamageType }[];
      onSuccess: 'half' | 'none';
      conditions: Condition[];
      limit?: ActionLimit;
      /** A área de efeito (o sopro em Cone; nota 0098), para o gabarito no mapa. */
      area?: Area;
    }
  | {
      /** Efeito direto (nota 0097): no próprio monstro, em outra criatura ou num dos dois; `swallow`, engolir quem ele agarra. */
      kind: 'act';
      id: string;
      name: string;
      target: 'self' | 'other' | 'self_or_other';
      summary: string;
      limit?: ActionLimit;
    }
  | {
      /** Cria criaturas no mapa (Animate Trees, Create Specter; nota 0120). */
      kind: 'summon';
      id: string;
      name: string;
      offer: SummonOffer;
      limit?: ActionLimit;
    };

/** Um asset importado ou salvo: use `vtt-asset://<sha256>` para exibir/carregar e o `sha256` nos `Intent`. */
export interface ImportedSound { sha256: string; name: string }
export interface ImportedModel { sha256: string; name: string }
export interface EffectTargets { spells: { id: string; name: string }[]; weapons: { id: string; name: string }[] }

export interface ImportedAsset {
  sha256: string;
  mime: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/svg+xml' | 'video/webm' | 'video/mp4' | 'application/json';
  size: number;
}

/**
 * Ficha calculada de um personagem da mesa. `sheet` é `null` enquanto os
 * atributos não foram definidos. `names`: nome no compêndio dos ids que a
 * ficha cita (espécie, classes, magias, ferramentas).
 */
/** Definições do compêndio de uma entrada válida do inventário, indexadas por instanceId. */
export interface InventoryItemDetail {
  image?: string;
  copyDescription?: string;
  definition: Item;
  base?: Item;
  variantId?: string;
}

/** Read-only, typed dictionary entry for local sheet presentation. */
export interface SheetConditionReference {
  id: Condition;
  name: string;
  terms: readonly string[];
  summary: string;
}

export interface SpellPresentation {
  image?: string;
  /** Declared catalog class lists, independent of the actor's source. */
  classNames?: readonly string[];
  publication?: string;
  /** Definição usada somente para pré-visualizar escolhas; o Host recalcula a magia. */
  definition?: Spell;
  /** Declarações de resolução para a ficha de referência NPC, sem conceder conjuração. */
  effectDeclarations?: Spell['resolution'];
  level: number;
  ritual: boolean;
  concentration: boolean;
  components: string;
  school: string;
  castingTime: string;
  range: string;
  duration?: string;
  target?: string;
  materials?: string;
  materialRequirements?: readonly NonNullable<Spell['materialRequirements']>[number][];
  materialSupplies?: readonly SpellMaterialStatus[];
  materialProblem?: string;
  componentNote?: string;
  damageTypes?: readonly string[];
  /** Damage components resolved at the NPC block's effective circle. */
  npcDamage?: readonly { dice: string; type: DamageType | DamageType[] }[];
  body?: string;
  chatDescription?: string;
  conditionReferences?: readonly SheetConditionReference[];
  areaDescription?: string | undefined;
  targetParts?: readonly SpellTargetPart[] | undefined;
  resolutions?: readonly { kind: string; label?: string | undefined; saveAbility?: string | undefined; formula?: string | undefined }[];
}

/** Progressão do compêndio selecionada pelo personagem, sem editar as definições. */
export interface ProgressionSource {
  image?: string;
  kind: 'class' | 'subclass' | 'species' | 'background';
  id: string;
  name: string;
  description?: string;
  /** Nível na escala da fonte: classe ou personagem. */
  level: number;
  parentClassId?: string;
  advancements: { id: string; level: number; title: string; type: string; summary?: string; choiceId?: string }[];
}

export interface CharacterSheetView {
  pactClassIds?: readonly string[];
  sheet: DerivedSheet | null;
  names: Record<string, string>;
  /** Texto de apoio dos candidatos de talento, magia e subclasse nas escolhas pendentes, por id. */
  details: Record<string, string>;
  inventoryDetails?: Record<string, InventoryItemDetail>;
  spellDetails?: Record<string, SpellPresentation>;
  featureConditionReferences?: Record<string, readonly SheetConditionReference[]>;
  spellClassChoices?: Record<string, SpellClassOption[]>;
  progressionSources?: ProgressionSource[];
}

/** Entrada pública do compêndio, sem estado ou permissões do personagem. */
export interface SpellCatalogEntry {
  presentation?: SpellPresentation;
  id: string;
  name: string;
  level: number;
  castingTime: string;
  range: string;
  description: string;
}

/** Primeiros passos da criação: o que cada espécie, antecedente e classe oferece, para escolher. */
export interface CreationOptions {
  species: { id: string; name: string; sizes: Size[]; speed: number; traits: string[] }[];
  backgrounds: { id: string; name: string; abilityOptions: [Ability, Ability, Ability]; traits: string[] }[];
  classes: { id: string; name: string; hitDie: number; primaryAbilities: Ability[]; traits: string[] }[];
  /** Para o antecedente próprio (nota 0131): os talentos de Origem e as ferramentas. */
  originFeats: { id: string; name: string }[];
  tools: { id: string; name: string }[];
}

/** O que o renderer precisa para desenhar a mesa. */
/**
 * A mesa na tela. `state.chat` traz só as últimas entradas (janela do chat,
 * nota 0047); `chatFrom` é a posição da primeira no log completo, e as
 * anteriores vêm por `chatHistory`.
 */
export interface CampaignPersistence {
  status: 'saved' | 'unsaved' | 'failed';
  /** Rede já encerrada; mantenha a mesa disponível apenas para recuperação. */
  recoveryOnly: boolean;
}

export interface TableView {
  info: TableInfo;
  /** Exclusivo do Host local, não faz parte do protocolo de rede. */
  persistence?: CampaignPersistence;
  rev: number;
  state: SessionState;
  chatFrom: number;
  chatEpoch?: number;
}

/** A mesa inteira, com o número do estado (nota 0267): as mudanças seguintes partem dele. */
export interface SyncedTableView extends TableView {
  sync: number;
}

/** O que acontece na mesa, com o estado completo. À tela chega como `TableFeedEvent`. */
export type TableEvent =
  | { kind: 'mapPing'; ping: MapPing }
  | { kind: 'voice'; event: { kind: 'roster'; roster: VoiceRoster } | { kind: 'signal'; signal: VoiceSignal } | { kind: 'audio'; audio: VoiceAudio } }
  | { kind: 'state'; rev: number; state: SessionState; chatFrom: number; chatEpoch?: number; persistence?: CampaignPersistence }
  | { kind: 'persistence'; campaignId: string; persistence: CampaignPersistence }
  | { kind: 'closed'; message: string }
  /** O Host aceitou a entrada e começou a mandar a mesa. */
  | { kind: 'connecting' }
  /** Pedaços já recebidos de um arquivo que vem do Host. */
  | { kind: 'assetProgress'; sha256: string; received: number; total: number };

type StateEvent = Extract<TableEvent, { kind: 'state' }>;

/** Os eventos como cruzam o IPC (nota 0267): o estado inteiro ou só o que mudou desde o estado `base`. */
export type TableFeedEvent =
  | Exclude<TableEvent, { kind: 'state' }>
  | (StateEvent & { sync: number })
  | (Omit<StateEvent, 'kind' | 'state'> & { kind: 'patch'; base: number; sync: number; ops: PatchOp[] });

/** Entradas antigas do chat, com a posição da primeira no log completo. */
export interface ChatHistoryPage {
  from: number;
  entries: SessionState['chat'];
}

/** Situação da atualização automática (nota 0048). */
export type UpdateStatus =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'none' }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'ready'; version: string }
  | { state: 'error'; message: string }
  /** Sem atualização automática (app de desenvolvimento). */
  | { state: 'unavailable'; reason: string };

export type Asset3dCatalogStatus =
  | { phase: 'idle' | 'discovering' | 'failed' }
  | { phase: 'indexing'; processed: number; total: number; reused: number };

/** Uma pasta local de modelos 3D (`.glb`) adicionada pelo usuário. */
export interface Asset3dFolder {
  path: string;
  name: string;
  exists: boolean;
}

/** Um arquivo de recuperação aberto, à espera da confirmação. */
export interface RecoveryPreview {
  id: string;
  campaignName: string;
  details: string;
}

/** API exposta pelo preload em `window.vtt`. */
export interface VttApi {
  getAppInfo(): Promise<IpcResult<AppInfo>>;
  /** Põe um erro da tela no registro local (nota 0272). */
  reportError(text: string): Promise<IpcResult<null>>;
  /** Copia o registro local de erros para a área de transferência. */
  copyDiagnostics(): Promise<IpcResult<null>>;
  getPreferences(): Promise<IpcResult<Preferences>>;
  getWindowDisplay(): Promise<IpcResult<WindowDisplay>>;
  setWindowDisplay(change: WindowDisplayPatch): Promise<IpcResult<WindowDisplay>>;
  onWindowDisplay(listener: (state: WindowDisplay) => void): () => void;
  /** Campanhas hospedadas aqui, da mais recente para a mais antiga. */
  listCampaigns(): Promise<IpcResult<CampaignSummary[]>>;
  /** Exclui uma campanha hospedada aqui (o arquivo vai para a Lixeira). */
  deleteCampaign(id: string): Promise<IpcResult<null>>;
  recoveryIdentity(): Promise<IpcResult<{ playerId: string; publicKey: string }>>;
  recoveryPlayers(campaignId: string): Promise<IpcResult<RecoveryPlayer[]>>;
  approvePlayerKey(request: { campaignId: string; playerId: string; previous: string | null; publicKey: string }): Promise<IpcResult<boolean>>;
  hostTable(request: HostTableRequest): Promise<IpcResult<SyncedTableView>>;
  joinTable(request: JoinTableRequest): Promise<IpcResult<SyncedTableView>>;
  leaveTable(): Promise<IpcResult<null>>;
  retryPersistence(): Promise<IpcResult<null>>;
  exportRecovery(mode?: 'with-packages'): Promise<IpcResult<boolean>>;
  /** Escolhe e confere um arquivo de recuperação, sem gravar nada. `null` se a pessoa desistir. */
  openRecovery(): Promise<IpcResult<RecoveryPreview | null>>;
  /** Cria a cópia do último arquivo aberto e devolve o id da campanha nova. */
  restoreRecovery(id: string): Promise<IpcResult<string>>;
  /** A mesa atual, ou `null` (ex.: depois de recarregar a janela). */
  getTable(): Promise<IpcResult<SyncedTableView | null>>;
  sendIntent(intent: Intent): Promise<IpcResult<IntentResultPayload>>;
  /** Até `limit` entradas do chat antes da posição `before` do log. */
  chatHistory(before: number, limit: number): Promise<IpcResult<ChatHistoryPage>>;
  /** Monstros do compêndio cujo nome contém o texto (até 20). */
  searchMonsters(query: string): Promise<IpcResult<MonsterSummary[]>>;
  browseCompendium(query: CompendiumQuery): Promise<IpcResult<CompendiumPage>>;
  /** Ficha calculada de um personagem da mesa atual. */
  characterSheet(characterId: string): Promise<IpcResult<CharacterSheetView>>;
  /** Itens do compêndio cujo nome contém o texto (até 30). */
  searchItems(query: string): Promise<IpcResult<ItemSummary[]>>;
  inventoryLabels(entries: readonly InventoryLabelRef[]): Promise<IpcResult<string[]>>;
  groupSheetSnapshot(groupId: string): Promise<IpcResult<GroupSheetSnapshot>>;
  encounterInventorySnapshot(encounterId: string): Promise<IpcResult<EncounterInventorySnapshot>>;
  /** Ações de ataque e de salvaguarda do bloco de estatísticas de um monstro. */
  monsterActions(monsterId: string): Promise<IpcResult<MonsterAction[]>>;
  /** Bloco de estatísticas inteiro de um monstro; `null` se não existe. */
  monsterBlock(monsterId: string): Promise<IpcResult<MonsterBlockView | null>>;
  /** Defesas do NPC controlado no snapshot visível da mesa. */
  npcDefenses(tokenId: string): Promise<IpcResult<NpcDefenseView | null>>;
  /** As armadilhas de exemplo do compêndio (nota 0128), para o painel do mestre. */
  traps(): Promise<IpcResult<Trap[]>>;
  /** Os perigos, o ambiente e o medo do compêndio (nota 0132), para o painel do mestre. */
  hazards(): Promise<IpcResult<Hazard[]>>;
  /** As maldições e os contágios do compêndio (nota 0133), para o painel do mestre e as condições. */
  afflictions(): Promise<IpcResult<Affliction[]>>;
  /** Os navios do equipamento, com a velocidade, para a viagem (nota 0134). */
  vessels(): Promise<IpcResult<{ id: string; name: string; mph: number }[]>>;
  /** O plano de fabricação de uma escolha (nota 0135): o tempo, o custo e os requisitos, ou o motivo de não dar. */
  craftPlan(choice: CraftChoice): Promise<IpcResult<(CraftPlan & { toolNames: string[] }) | { problem: string }>>;
  /** PV máximos da ficha de cada personagem da mesa atual (os sem atributos ficam de fora). */
  characterHpMaxima(): Promise<IpcResult<Record<string, number>>>;
  /** Perfis de visão derivados para cada token visível na mesa atual (ficha, monstro e condições). */
  tokenVisionProfiles(): Promise<IpcResult<Record<string, VisionProfile>>>;
  tokenVisionPreview(tokenId: string): Promise<IpcResult<TokenVisionPreview | null>>;
  /** Espécies, antecedentes e classes do compêndio. */
  creationOptions(): Promise<IpcResult<CreationOptions>>;
  spellCatalog(level: number): Promise<IpcResult<SpellCatalogEntry[]>>;
  /** As entradas do SRD de um tipo, para começar um conteúdo homebrew a partir delas (nota 0234). */
  contentTemplates(kind: ContentKind): Promise<IpcResult<{ id: string; name: string }[]>>;
  /** A definição completa de uma entrada do SRD, ou `null` se ela não existe. */
  contentTemplate(request: { kind: ContentKind; id: string }): Promise<IpcResult<ContentPayload | null>>;
  /** O bloco de estatísticas de uma criatura em edição, para a prévia do editor (nota 0240); `null` se a definição for inválida. */
  previewMonsterBlock(definition: unknown): Promise<IpcResult<MonsterBlockView | null>>;
  /** Grava num arquivo as entradas escolhidas do catálogo da campanha (nota 0247); a quantidade gravada, ou `null` se cancelou. Só o mestre. */
  exportHomebrew(contentIds: readonly string[]): Promise<IpcResult<number | null>>;
  /** Lê e valida um arquivo de homebrew escolhido pelo mestre (nota 0247), sem alterar a campanha; `null` se cancelou. */
  importHomebrew(): Promise<IpcResult<HomebrewImport | null>>;
  /** Grava as tabelas aleatórias escolhidas num arquivo (nota 0324); `null` se o mestre cancelou. */
  exportRollTables(ids: readonly string[]): Promise<IpcResult<number | null>>;
  /** Lê e valida um arquivo de tabelas, sem alterar a campanha; `null` se cancelou. */
  importRollTables(): Promise<IpcResult<RollTableFile | null>>;
  /** Todas as criaturas da campanha com o ambiente sugerido pelo app (nota 0327). */
  monsterEnvironments(): Promise<IpcResult<MonsterEnvironmentRow[]>>;
  previewStudioPackage(mode?: 'directory' | StudioReview): Promise<IpcResult<StudioPreview | null>>;
  cancelStudioPreview(): Promise<IpcResult<null>>;
  importStudioPackage(id: string): Promise<IpcResult<StudioImportResult>>;
  installStudioPackage(id: string): Promise<IpcResult<StudioInstalledPackage | null>>;
  enableStudioPackage(request: StudioActivation): Promise<IpcResult<StudioRevisionPreview>>;
  previewStudioRevision(request: StudioActivation): Promise<IpcResult<StudioRevisionPreview>>;
  listStudioPackages(): Promise<IpcResult<StudioInstalledPackage[]>>;
  removeStudioRevision(revision: string): Promise<IpcResult<StudioInstalledPackage[]>>;
  browseStudioPackage(query: StudioLibraryQuery): Promise<IpcResult<StudioLibraryPage>>;
  detailStudioEntry(query: StudioLibraryDetailQuery): Promise<IpcResult<StudioLibraryDetail>>;
  applyStudioReference(request: StudioReferenceRequest): Promise<IpcResult<null>>;
  importStudioSelection(selection: StudioLibrarySelection): Promise<IpcResult<StudioImportResult>>;
  /** O que a mecânica nova de um item publicado muda nas cópias da mesa (nota 0248), sem alterar nada. Só o mestre. */
  previewItemEdit(request: { contentId: string; definition: unknown } | { sourceItemId: string; definition: unknown }): Promise<IpcResult<ItemEditPreview>>;
  /** Abre o seletor de arquivos e importa uma imagem ou vídeo (PNG, JPEG, WebP, SVG estático, WebM, MP4); `null` se o usuário cancelou. */
  importAsset(): Promise<IpcResult<ImportedAsset | null>>;
  /** Escolhe e guarda um áudio para os efeitos (nota 0290); `name` vem do arquivo. `null` se o usuário cancelou. Só o mestre. */
  importSound(): Promise<IpcResult<ImportedSound | null>>;
  /** Escolhe e guarda um modelo GLB para a miniatura de um token (nota 0397). `null` se cancelou. Só o mestre. */
  importModel(): Promise<IpcResult<ImportedModel | null>>;
  /** Entra, sai, silencia ou repassa um sinal na sala de voz da mesa (nota 0398). */
  voiceCommand(command: VoiceCommand): Promise<IpcResult<null>>;
  /** A sala de voz agora, para a tela que acabou de abrir. */
  voiceRoster(): Promise<IpcResult<VoiceRoster>>;
  /** As magias e armas da campanha que podem ter um efeito próprio. */
  effectTargets(): Promise<IpcResult<EffectTargets>>;
  /** Grava o JSON de um mapa 3D no armazenamento de assets (por SHA-256) para uso em `map.create` / `map.update`. */
  save3dMapAsset(json: string): Promise<IpcResult<ImportedAsset>>;
  /** Lista as pastas locais de modelos 3D adicionadas pelo usuário. */
  list3dAssetFolders(): Promise<IpcResult<Asset3dFolder[]>>;
  /** Abre o seletor de pastas e adiciona uma pasta de modelos 3D; `null` se o usuário cancelou. */
  add3dAssetFolder(): Promise<IpcResult<Asset3dFolder[] | null>>;
  /** Remove uma pasta local de modelos 3D da biblioteca. */
  remove3dAssetFolder(folderPath: string): Promise<IpcResult<Asset3dFolder[]>>;
  /** Atualiza o catálogo 3D no worker, reaproveitando os modelos que não mudaram. */
  reload3dAssets(): Promise<IpcResult<null>>;
  get3dAssetCatalogStatus(): Promise<IpcResult<Asset3dCatalogStatus>>;
  on3dAssetCatalogStatus(listener: (status: Asset3dCatalogStatus) => void): () => void;
  /** Avisa a cada mudança e quando a mesa fecha. Devolve a função que cancela. */
  onTableEvent(listener: (event: TableFeedEvent) => void): () => void;
  getUpdateStatus(): Promise<IpcResult<UpdateStatus>>;
  /** Reinicia e instala a versão baixada (recusa numa mesa). */
  installUpdate(): Promise<IpcResult<null>>;
  onUpdateStatus(listener: (status: UpdateStatus) => void): () => void;
}
