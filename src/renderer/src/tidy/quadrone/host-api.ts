/**
 * Standalone TypeScript contract for projeto_rpg's renderer IPC API (`window.vtt`),
 * derived sheet model (`DerivedSheet`), and session intents (`Intent`).
 *
 * Keeps `tidy-5e-sheets` 100% decoupled from Foundry VTT globals (`game`, `foundry`,
 * `Hooks`, `Actor`, `Item`) while also avoiding brittle relative imports outside this repo.
 */

export type Ability = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';

export type Skill =
  | 'acrobatics'
  | 'animal_handling'
  | 'arcana'
  | 'athletics'
  | 'deception'
  | 'history'
  | 'insight'
  | 'intimidation'
  | 'investigation'
  | 'medicine'
  | 'nature'
  | 'perception'
  | 'performance'
  | 'persuasion'
  | 'religion'
  | 'sleight_of_hand'
  | 'stealth'
  | 'survival';

export type TableCondition =
  | 'blinded'
  | 'charmed'
  | 'deafened'
  | 'frightened'
  | 'grappled'
  | 'incapacitated'
  | 'invisible'
  | 'paralyzed'
  | 'petrified'
  | 'poisoned'
  | 'prone'
  | 'restrained'
  | 'stunned'
  | 'unconscious';

export type Condition = TableCondition | 'exhaustion';

export type DamageType =
  | 'acid'
  | 'bludgeoning'
  | 'cold'
  | 'fire'
  | 'force'
  | 'lightning'
  | 'necrotic'
  | 'piercing'
  | 'poison'
  | 'psychic'
  | 'radiant'
  | 'slashing'
  | 'thunder';

export type Sense = 'blindsight' | 'darkvision' | 'tremorsense' | 'truesight';

export type Size = 'tiny' | 'small' | 'medium' | 'large' | 'huge' | 'gargantuan';

export type Role = 'gm' | 'player';

export type IpcError = { code: string; message: string };
export type IpcResult<T> = { ok: true; value: T } | { ok: false; error: IpcError };

export interface StatPart {
  label: string;
  value: number;
}

export interface Stat {
  total: number;
  parts: readonly StatPart[];
}

export interface Currency {
  pp: number;
  gp: number;
  ep: number;
  sp: number;
  cp: number;
}

export interface DeathSaves {
  successes: number;
  failures: number;
  stable: boolean;
  dead: boolean;
}

export interface ActiveCondition {
  condition: string;
  until?: { at: 'turn_start' | 'turn_end'; tokenId: string; round: number };
}

export interface ConditionState {
  active: readonly ActiveCondition[];
  exhaustion: number;
}

export interface HeldInspirationState {
  name: string;
  dice: string;
  giverName: string;
}

export const BIOGRAPHY_FIELDS = ['appearance', 'biography', 'trait', 'ideal', 'bond', 'flaw', 'alignment', 'gender', 'age', 'height', 'weight', 'eyes', 'skin', 'hair', 'faith'] as const;
export type BiographyField = typeof BIOGRAPHY_FIELDS[number];
export type CharacterBiography = Partial<Record<BiographyField, string>>;
export interface BiographyEdit { field: BiographyField; expected: string; value: string }

export type JournalVisibility = 'private' | 'shared';
export interface JournalDraft { title: string; content: string; visibility: JournalVisibility }
export interface CharacterJournalEntry extends JournalDraft { id: string; revision: number; updatedAt: number }

export interface SessionCharacter {
  movementEncumbrance?: boolean;
  form?: unknown;
  id: string;
  name: string;
  ownerId: string;
  portrait?: string | null;
  /** Private to the owner and GM; absent on older hosts or unauthorized views. */
  biography?: CharacterBiography;
  /** The Host filters this list for the current viewer. */
  journal?: readonly CharacterJournalEntry[];
  baseScores: { method: string; scores: Record<Ability, number> } | null;
  steps?: readonly { kind: string; classId?: string }[];
  hp: { damage: number; temp: number };
  hitDiceSpent: Readonly<Partial<Record<string, number>>>;
  deathSaves: DeathSaves;
  conditions: ConditionState;
  concentration: { spellId?: string; name: string } | null;
  spellSlotsSpent: {
    byLevel: Readonly<Partial<Record<string, number>>>;
    pact: number;
    created?: Readonly<Partial<Record<string, number>>>;
  };
  /** Revisioned wizard preparation, absent for legacy characters/hosts. */
  wizardPreparation?: { spellIds: readonly string[]; revision: number; canChange: boolean };
  druidPreparation?: { spellIds: readonly string[]; revision: number; canChange: boolean };
  spellClassSources?: Readonly<Record<string,string>>;
  resourcesSpent: Readonly<Partial<Record<string, number>>>;
  inspiration: HeldInspirationState | null;
  heroicInspiration?: boolean;
  inventory: {
    currency: Currency;
    items: readonly {
      instanceId: string;
      itemId: string;
      quantity: number;
      equipped?: boolean;
      attuned?: boolean;
      chargesSpent?: number;
    }[];
  };
  adjustments: readonly { id: string; name: string; effects: readonly unknown[] }[];
}

export interface SessionToken {
  npcDeathSaves?: DeathSaves;
  npcLoyalty?: number;
  npcHitDiceSpent?: number;
  npcPortrait?: string | null;
  npcJournal?: readonly CharacterJournalEntry[];
  dead?: boolean;
  concentration?: { spellId: string; name: string; castingId?: string } | null;
  npcBiography?: CharacterBiography;
  npcPublicBiography?: string;
  id: string;
  mapId: string;
  name: string;
  characterId: string | null;
  monsterId: string | null;
  image: string | null;
  ownerIds: readonly string[];
  /** Host stores damage, not current HP. Older bridges may supply current instead. */
  hp?: ({ max: number; temp: number; tempMax?: number } & ({ damage: number; current?: number } | { current: number; damage?: number })) | null;
  conditions?: ConditionState;
  uses?: { spent: Readonly<Record<string, number>>; lair: boolean };
  summon?: object | null;
  /** Changed forms can have different resource maxima from the catalog block. */
  form?: object | null;
  shift?: object | null;
}

export const BASTION_ORDERS = ['Craft', 'Empower', 'Harvest', 'Maintain', 'Recruit', 'Research', 'Trade'] as const;
export type BastionOrder = typeof BASTION_ORDERS[number];
export interface BastionFacilityDetails {
  name: string; kind: 'basic' | 'special'; size: 'cramped' | 'roomy' | 'vast';
  hirelings: number; defenders: number; disabled: boolean; notes: string;
}
export type BastionReward = { kind: 'manual' } | { kind: 'gold'; gp: number } | { kind: 'defenders'; count: number } | { kind: 'item'; itemId: string; quantity: number };
export interface BastionTemplateDetails {
  name: string; kind: 'basic' | 'special'; size: 'cramped' | 'roomy' | 'vast';
  minimumLevel: number; hirelings: number; costGp: number; days: number;
  order: BastionOrder | null; orderCostGp: number; reward: BastionReward;
}
export interface BastionTemplate extends BastionTemplateDetails { id: string; revision: number }
export interface BastionFacilityRecord extends BastionFacilityDetails {
  id: string; costGp: number; daysRemaining: number; order: BastionOrder | null;
  template?: BastionTemplate;
}
export interface BastionRecord {
  id: string; characterId: string; revision: number; name: string; description: string; turn: number; days: number;
  facilities: readonly BastionFacilityRecord[];
  history: readonly { turn: number; at: number; notes: string; results: readonly { facilityId: string; facilityName: string; order: BastionOrder; outcome: string }[]; completed: readonly string[] }[];
}

export interface SyncedSheetPreferences {
  colorScheme: 'theme-dark' | 'theme-light';
  useContextMenu: boolean;
  swapAbilityScoreAndBonus: boolean;
  inlineActivitiesPosition: 'top' | 'bottom';
  characterSheetTabOrganization: 'default' | 'compact';
  referenceTooltipCondition: boolean;
  referenceTooltipCreatureType: boolean;
  referenceTooltipFavorite: boolean;
  referenceTooltipSkill: boolean;
  referenceTooltipTool: boolean;
  referenceTooltipMastery: boolean;
  referenceTooltipProperty: boolean;
}
export interface SyncedSheetPreferenceRecord { revision: number; settings: SyncedSheetPreferences }
export interface BankedInspiration {
  enabled: boolean;
  gmOnly: boolean;
  sources: Readonly<Record<string, string>>;
}
export interface SessionState {
  bankedInspiration?: BankedInspiration;
  homebrewRules?: {
    criticalHit?: string;
    criticalHitAppliesToMonsters?: boolean;
    zeroHpExhaustion?: string;
    zeroHpExhaustionAppliesToNpcs?: boolean;
    spellMaterials?: string;
    healingPotions?: string;
    flanking?: string;
    flankingRequiresOppositeSides?: boolean;
    flankingAppliesToMonsters?: boolean;
    flankingBlockedWhenFlanked?: boolean;
  };
  campaign: { id: string; name: string };
  players: Readonly<Record<string, { displayName: string; role: Role; connected: boolean }>>;
  characters: Readonly<Record<string, SessionCharacter>>;
  bastions?: Readonly<Record<string, BastionRecord>>;
  bastionCatalog?: Readonly<Record<string, BastionTemplate>>;
  sheetPreferences?: Readonly<Record<string, SyncedSheetPreferenceRecord>>;
  tokens: Readonly<Record<string, SessionToken>>;
  activeMapId: string | null;
  combat: { combatants: readonly { tokenId: string }[] } | null;
  rest: { kind: 'short' | 'long'; characterIds: readonly string[] } | null;
}

export interface TableView {
  info: {
    mode: 'host' | 'player';
    role: Role;
    playerId: string;
    campaignName: string;
  };
  state: SessionState;
}

export interface VisionProfile {
  blinded: boolean;
  normalRangeFeet: number | null;
  darkvisionFeet: number;
  magicalDarknessVisionFeet: number;
  blindsightFeet: number;
  tremorsenseFeet: number;
  truesightFeet: number;
}

export interface InventoryLine {
  unidentifiedDescription?: string;
  activities?: readonly { id: string; quantity: number; activation: 'carried' | 'equipped' | 'attuned'; name?: string; uses?: { available: number; max: number } }[];
  instanceId: string;
  name: string;
  kind?: 'weapon' | 'armor' | 'tool' | 'gear' | 'magic_item';
  quantity: number;
  unitWeight?: number;
  totalWeight?: number;
  equipped: boolean;
  attuned: boolean;
  requiresAttunement: boolean;
  /** Native derived activation state and summon offer; absent on older bridges. */
  active?: boolean;
  summon?: unknown;
  use?: unknown;
  charges?: unknown;
  spells?: readonly unknown[];
  scroll?: { spell?: string | null; problem?: string; checkDc?: number };
}

export interface WeaponAttack {
  instanceId: string;
  name: string;
  proficient: boolean;
  pact?: boolean;
  attack: Stat;
  damage: { dice: string; type: string; bonus: Stat };
  extraDamage: readonly { dice: string; type: string }[];
  damageTypes?: readonly string[];
  reach: number;
  range?: { normal: number; long: number };
  versatileDice?: string;
  mastery?: { available: boolean; property: string };
  riders?: readonly unknown[];
}

/** Authoritative load from the host rules engine; weights are in pounds. */
export interface InventoryLoad {
  itemWeight: number;
  coinWeight: number;
  weight: number;
  unknownItems: number;
  capacity?: number;
  pushDragLift?: number;
  melded: boolean;
  movementPenalty?: number;
  status: 'within' | 'overloaded' | 'unknown';
}

export interface InventoryContainerView {
  id: string;
  parentId: string | null;
  name: string;
  items: readonly TidyContainerItem[];
  currency: Currency;
  weightlessContents: boolean;
  contentWeight: number;
  unknownItems: number;
  carriedWeight: number;
  carriedUnknown: number;
  coinWeight: number;
  carriedCoinWeight: number;
  capacity?: number;
  description?: string;
}
export type InventoryLocation = string | null;

export interface ProjetoRpgDerivedSheet {
  level: number;
  /** Existing host eligibility, absent on older bridges. */
  complete?: boolean;
  levelUp?: readonly { classId: string; multiclass: boolean; problems: readonly string[] }[];
  speciesId?: string;
  backgroundId?: string;
  size?: string;
  proficiencyBonus: number;
  ac: Stat;
  hpMax: Stat;
  initiative: Stat;
  speed: {
    walk: Stat;
    fly: Stat;
    swim: Stat;
    climb: Stat;
    burrow: Stat;
  };
  abilities: Record<Ability, Stat & { modifier: number }>;
  saves: Record<Ability, Stat & { proficient: boolean }>;
  skills: Record<
    Skill,
    Stat & {
      ability: Ability;
      proficiency: 'none' | 'half' | 'proficient' | 'expertise';
      passive: Stat;
    }
  >;
  senses: readonly { sense: string; range: number }[];
  vision?: VisionProfile;
  classes: readonly { classId: string; subclassId?: string; level: number }[];
  hitDice: readonly { die: number; count: number }[];
  attunement: { used: number; limit: number };
  inventory: readonly InventoryLine[];
  inventoryLoad?: InventoryLoad;
  containers?: readonly InventoryContainerView[];
  attacks: readonly WeaponAttack[];
  attackAction?: { attacks: number; pactAttacks: number };
  /** Host-derived Pact of the Blade binding; absent when the character has no pact weapon feature. */
  pactWeapon?: { ability: Ability; instanceId?: string | undefined; source: { kind: string; id: string; name: string } } | undefined;
  masterySwap?: unknown;
  resources?: readonly unknown[];
  /** Native derived activities; older hosts may omit this projection. */
  featureUses?: readonly unknown[];
  slotConversion?: unknown;
  spellcasting: {
    classes: readonly {
      classId: string;
      ability: Ability;
      saveDc: Stat;
      attack: Stat;
      preparedSpells: number;
      /** Explicit host-derived preparation, absent for legacy or other classes. */
      preparedSpellIds?: readonly string[];
      cantrips: readonly string[];
      spells: readonly string[];
    }[];
    granted: readonly { spellId: string; source: { name: string; kind?: string; id?: string }; alwaysPrepared?: true; uses?: 'slot' | 'at_will' | { slots?: boolean } }[];
    concentration: readonly string[];
    slots: readonly number[];
    /** Separate host-derived Pact Magic pool; never merge it into shared slots. */
    pactSlots?: { count: number; level: number };
    /** Authoritative casting metadata from the host; absent on older bridges. */
    canCast?: boolean;
    castable?: readonly { spellId: string; level: number; ritual: boolean; concentration: boolean }[];
  };
  features: readonly {
    source: { id: string; name: string; kind?: string };
    feature: { id: string; name: string; description: string; chatDescription?: string | undefined };
  }[];
  feats: readonly { source: { name: string } }[];
  pending?: readonly { source: { name: string }; choiceId: string; count: number }[];
  issues?: readonly { severity: string; message: string }[];
  defenses: {
    /** Optional on older hosts; actual damage reduction remains host-authoritative. */
    damageReductions?: readonly { damageType: string; amount: string; source?: { name: string } }[];
    resistances: readonly { damageType: string; sources?: readonly { name: string }[] }[];
    damageImmunities: readonly { damageType: string; sources?: readonly { name: string }[] }[];
    conditionImmunities: readonly { condition: string; sources?: readonly { name: string }[] }[];
    vulnerabilities: readonly { damageType: string; sources?: readonly { name: string }[] }[];
  };
  /** Host-derived default tool checks; absent on older bridges. */
  toolChecks?: readonly TidyToolCheckStat[];
  proficiencies: {
    armor: readonly string[];
    weapons: readonly string[];
    tools: readonly { id: string; level: 'proficient' | 'expertise' }[];
    languages: readonly string[];
  };
  weaponMasteries: readonly string[];
}

/** Host-supplied references are text only and never contain Foundry UUIDs or executable actions. */
export interface TidyConditionReference {
  id: string;
  name: string;
  terms: readonly string[];
  summary: string;
}

/** Optional compendium presentation metadata; no inferred rules values. */
export interface TidySpellPresentation {
  definition?: import('rules-engine/schemas').Spell;
  effectDeclarations?: NonNullable<TidySpellPresentation['definition']>['resolution'];
  npcDamage?: readonly {dice:string;type:import('rules-engine/schemas').DamageType | import('rules-engine/schemas').DamageType[]}[];
  level?: number;
  classNames?: readonly string[];
  publication?: string;
  ritual?: boolean;
  concentration?: boolean;
  image?: string | null;
  components?: string;
  school?: string;
  castingTime?: string;
  target?: string;
  range?: string;
  roll?: string;
  duration?: string;
  materials?: string;
  materialRequirements?: readonly { itemId: string; quantity: number; costGp: number; consumed: boolean }[];
  materialSupplies?: readonly { itemId: string; label: string; quantity: number; available: number; costGp: number; consumed: boolean }[];
  materialProblem?: string;
  componentNote?: string;
  damageTypes?: readonly string[];
  body?: string;
  chatDescription?: string;
  conditionReferences?: readonly TidyConditionReference[];
  areaDescription?: string | undefined;
  targetParts?: readonly import('../../../../shared/spell-target-presentation').SpellTargetPart[] | undefined;
  resolutions?: readonly { kind: string; label?: string | undefined; saveAbility?: string | undefined; formula?: string | undefined }[];
}
export type ProgressionSourceKind = 'class' | 'subclass' | 'species' | 'background';
export interface TidyProgressionSource {
  image?: string;
  kind: ProgressionSourceKind;
  id: string;
  name: string;
  description?: string;
  level: number;
  parentClassId?: string;
  advancements: readonly { id: string; level: number; title: string; type: string; summary?: string; choiceId?: string }[];
}
export interface SpellClassChoice { classId: string; ability: Ability; modes: readonly ('free'|'slots'|'ritual')[] }
export interface CharacterSheetView {
  pactClassIds?: readonly string[];
  spellClassChoices?: Readonly<Record<string,readonly SpellClassChoice[]>>;
  sheet: ProjetoRpgDerivedSheet | null;
  names: Record<string, string>;
  details?: Record<string, string>;
  spellDetails?: Readonly<Record<string, TidySpellPresentation>>;
  featureConditionReferences?: Readonly<Record<string, readonly TidyConditionReference[]>>;
  /** Existing optional Host definition projection, used only for presentation. */
  inventoryDetails?: Readonly<Record<string, { definition: unknown; base?: unknown; variantId?: string; image?: string; copyDescription?: string }>>;
  progressionSources?: readonly TidyProgressionSource[];
}

// --- NPC / Monster Sheet Types (aligned with projeto_rpg CreatureSchema & MonsterBlockView) ---

export type MonsterUseLimit =
  | { recharge: number }
  | { per: 'day' | 'short_rest' | 'long_rest' | 'turn' | 'round' | string; count: number; lairCount?: number };

export interface CreatureTrait {
  id: string;
  name: string;
  limit?: MonsterUseLimit;
  description?: string;
}

export interface CreatureAction {
  /** Existing published action metadata, not contextual combat calculations. */
  kind?: 'attack' | 'save' | 'spellcasting' | 'text';
  toHit?: number;
  dc?: number;
  ability?: Ability;
  damage?: readonly { dice: string; type: DamageType }[];
  reach?: number;
  range?: number;
  id: string;
  name: string;
  activation?: 'action' | 'bonus_action' | 'reaction' | 'legendary' | string;
  limit?: MonsterUseLimit;
  description?: string;
}

export interface CreatureSpeed {
  walk: number;
  fly?: number;
  swim?: number;
  climb?: number;
  burrow?: number;
  hover?: boolean;
  note?: string;
}

export interface CreatureData {
  id: string;
  name: string;
  size: readonly string[];
  swarmOf?: string;
  type: string;
  tags?: readonly string[];
  alignment?: string;
  ac: number;
  initiative: number;
  hp: { average: number; formula: string };
  speed: CreatureSpeed;
  abilities: Record<Ability, number>;
  saves?: Partial<Record<Ability, number>>;
  saveProficiencies?: Partial<Record<Ability, boolean>>;
  skills?: Partial<Record<Skill, number>>;
  skillProficiencies?: Partial<Record<Skill, 0 | 0.5 | 1 | 2>>;
  skillAbilities?: Partial<Record<Skill, Ability>>;
  toolTraining?: readonly { toolId: string; proficiency: 0 | 0.5 | 1 | 2; ability?: Ability | undefined }[];
  passivePerception: number;
  languages?: string;
  telepathy?: number;
  gear?: readonly { name: string; itemId?: string; quantity?: number }[];
  cr: number;
  xp: number;
  lairXp?: number;
  notes?: readonly string[];
  traits?: readonly CreatureTrait[];
  legendaryActionUses?: { count: number; lairCount?: number };
  actions?: readonly CreatureAction[];
}

export interface MonsterSpellEntry {
  spellId: string;
  name: string;
  level: number;
  effectPreview?: import('../../../../shared/ipc').MonsterBlockView['spells'][number]['effectPreview'];
  concentration?: boolean;
  structured?: boolean;
  presentation?: TidySpellPresentation;
  casting?: { ability: Ability; modifier: number; attackBonus: number; saveDc: number };
  activation?: string;
  note?: string;
  action?: { id: string; name: string; limit?: MonsterUseLimit; count?: number };
  replaces?: true;
  use?: { id: string; perDay: number };
}

export interface NpcDamageReductionView {
  damageType: string;
  amount: string;
  source: string;
}

export interface NpcDefenseTraits {
  resistances?: readonly string[];
  immunities?: readonly string[];
  conditionImmunities?: readonly string[];
  vulnerabilities?: readonly string[];
  damageReductions?: readonly NpcDamageReductionView[];
  senses?: readonly string[];
  senseEntries?: readonly { sense: string; feet: number }[];
  reminders?: readonly string[];
}

export interface NpcSkillEntry {
  key: Skill;
  ability?: Ability;
  bonus: number;
  listed: boolean;
  proficiency?: 0 | 0.5 | 1 | 2;
  passive?: number;
}

export interface MonsterBlockView {
  artwork?: string;
  tokenArtwork?: string;
  creature: CreatureData;
  proficiencyBonus?: number;
  skillEntries?: readonly NpcSkillEntry[];
  toolEntries?: readonly import("../../../../shared/ipc").NpcToolEntry[];
  spells: readonly MonsterSpellEntry[];
  defenses?: NpcDefenseTraits;
}

// --- Item Sheet Types (all 13 Quadrone Item subtypes) ---

export type TidyItemSubtype =
  | 'background'
  | 'class'
  | 'consumable'
  | 'equipment'
  | 'facility'
  | 'feat'
  | 'loot'
  | 'renown'
  | 'species'
  | 'spell'
  | 'subclass'
  | 'tool'
  | 'weapon';

export interface TidyActivityUses {
  available: number;
  max: number;
  /** Shared item pool, not independent uses of this activity. */
  scope: 'item' | 'activity';
  recovery?: string;
}

/** Declarative configuration, not an executable activity or a live resource balance. */
export interface TidyActivityRollPart {
  formula: string;
  types: readonly string[];
  scaling?: { mode: 'whole' | 'half'; dice?: number; formula?: string };
}
export interface TidyActivityDC {
  calculation: string;
  formula?: string;
}
export type TidyActivityRollConfiguration =
  | { kind: 'attack'; ability?: string; attackType?: string; classification?: string; bonus?: string; flat?: boolean; criticalThreshold?: number; criticalBonus?: string; includeBase?: boolean; parts: readonly TidyActivityRollPart[] }
  | { kind: 'save'; abilities: readonly string[]; bonus?: string; dc?: TidyActivityDC; visible?: boolean; onSave?: string; parts: readonly TidyActivityRollPart[] }
  | { kind: 'damage'; critical?: boolean; criticalBonus?: string; parts: readonly TidyActivityRollPart[] }
  | { kind: 'heal'; part?: TidyActivityRollPart }
  | { kind: 'check'; ability?: string; associated?: readonly string[]; bonus?: string; dc?: TidyActivityDC; visible?: boolean };

/** Host-owned references are opaque identifiers, not executable documents. */
export interface TidyCreatureProfile {
  id: string;
  name: string;
  actorId?: string;
  cr?: string;
  count?: string;
  minLevel?: number;
  maxLevel?: number;
  types?: readonly string[];
  sizes?: readonly string[];
  movement?: readonly string[];
}
export type TidySpecialActivityConfiguration =
  | { kind: 'cast'; spellId?: string; ability?: string; level?: number; properties?: readonly string[]; spellbook?: boolean; challenge?: { override: boolean; attack?: string; save?: string } }
  | { kind: 'summon'; mode: 'direct' | 'cr'; profiles: readonly TidyCreatureProfile[]; sizes?: readonly string[]; types?: readonly string[]; prompt?: boolean; match?: { ability?: string; attacks?: boolean; disposition?: boolean; proficiency?: boolean; saves?: boolean }; bonuses?: Partial<Record<'ac' | 'hd' | 'hp' | 'attackDamage' | 'saveDamage' | 'healing', string>>; tempHP?: string }
  | { kind: 'transform'; mode: 'direct' | 'cr' | 'form'; profiles: readonly TidyCreatureProfile[]; preset?: string; customize?: boolean; formless?: boolean }
  | { kind: 'enchant'; self?: boolean; allowMagical?: boolean; itemType?: string; categories?: readonly string[]; properties?: readonly string[] }
  | { kind: 'teleport'; override: boolean; units?: string; value?: string };

export interface TidyActivityConfiguration {
  special?: TidySpecialActivityConfiguration;
  /** Type-specific roll declarations; never evaluated by the sheet. */
  roll?: TidyActivityRollConfiguration;
  activation?: { type: string; value?: number; condition?: string };
  range?: { units: string; value?: string; special?: string };
  target?: {
    affects?: { type: string; count?: string; special?: string };
    template?: { type: string; units: string; size: string; width?: string; height?: string };
    prompt?: boolean;
  };
  consumption?: readonly { type: string; target?: string; value: string; scaling?: { mode: string; formula?: string } }[];
  consumptionScaling?: { allowed: boolean; max?: string };
  /** A declared maximum and ordered recovery profiles, not the live uses snapshot. */
  limitedUses?: { max: string; recovery: readonly { period: string; type: string; formula?: string }[] };
  duration?: { units: string; value?: string; special?: string; concentration?: boolean; override?: boolean };
  /** Declared conditions; not an authorization decision by the renderer. */
  visibility?: { identifier?: string; minLevel?: number; maxLevel?: number; requireAttunement?: boolean; requireIdentification?: boolean; requireMagic?: boolean };
  /** References to same-item effect definitions; application is host-owned. */
  appliedEffects?: readonly { effectId: string; minLevel?: number; maxLevel?: number }[];
}

export interface TidyItemActivity {
  id: string;
  name: string;
  type: string;
  activation?: string;
  damage?: string;
  /** A spell uses its caster pool as a whole; not independent activity charges. */
  spellUsesText?: string;
  save?: string;
  description?: string;
  /** Read-only authoritative usage snapshot supplied by the host. */
  uses?: TidyActivityUses;
  /** Same-item activity ID; forwarding consumption is exclusively host-owned. */
  forwardTargetId?: string;
  configuration?: TidyActivityConfiguration;
}

export interface TidyAdvancementSpellConfiguration {
  abilities?: readonly string[];
  method?: string;
  prepared?: number;
  uses?: { max: string; per: string; requireSlot?: boolean };
}
export type TidyAdvancementConfiguration =
  | { kind: 'AbilityScoreImprovement'; points: number; cap: number; max?: number; fixed?: Readonly<Record<string, number>>; locked?: readonly string[]; recommendation?: string }
  | { kind: 'ItemChoice'; choices: readonly { level: number; count: number; replacement?: boolean }[]; pool: readonly string[]; allowDrops?: boolean; itemType?: string; restriction?: { level?: string; lists?: readonly string[]; schools?: readonly string[]; subtype?: string }; spell?: TidyAdvancementSpellConfiguration }
  | { kind: 'ItemGrant'; items: readonly { itemId: string; optional?: boolean }[]; optional?: boolean; spell?: TidyAdvancementSpellConfiguration }
  | { kind: 'ModifyItem'; changes: readonly { id: string; effectId: string; identifiers: readonly string[] }[] }
  | { kind: 'ScaleValue'; identifier: string; valueType: 'string' | 'number' | 'cr' | 'dice' | 'distance' | 'usage'; units?: string; scale: readonly { level: number; value: string; faces?: number; period?: string }[] }
  | { kind: 'Size'; sizes: readonly string[] }
  | { kind: 'Subclass'; suggested?: string; fixed?: boolean }
  | { kind: 'Trait'; mode: string; grants: readonly string[]; choices: readonly { count: number; pool: readonly string[] }[]; allowReplacements?: boolean };

export interface TidyItemAdvancement {
  id: string;
  level: number;
  title: string;
  type: string;
  summary?: string;
  /** Optional authoritative display value, projected by the host. Never derived from the declaration. */
  value?: string | number;
  /** Declaration only; actual advancement values remain host-owned. */
  configuration?: TidyAdvancementConfiguration;
}

/** Host-owned change types, paths and expressions; never evaluated by Tidy. */
export interface TidyEffectChange {
  id: string;
  key: string;
  type: string;
  value: string;
  priority?: number;
  replacement?: 'origin' | 'target';
  conditions?: string;
}
export interface TidyEffectConfiguration {
  kind: 'base' | 'enchantment' | 'condition';
  description?: string;
  transfer?: boolean;
  magical?: boolean;
  statuses?: readonly string[];
  conditions?: string;
  duration?: { seconds?: number; rounds?: number; turns?: number; expiry?: string };
  changes: readonly TidyEffectChange[];
  condition?: { type: string; level?: number };
  riderStatuses?: readonly string[];
  /** Same-item activity/effect IDs and opaque host item references. */
  riders?: { activities?: readonly string[]; effects?: readonly string[]; items?: readonly string[] };
}
export interface TidyItemEffect {
  id: string;
  name: string;
  disabled?: boolean;
  summary?: string;
  /** Duração textual de uma declaração nativa, sem criar configuração Foundry. */
  durationText?: string | undefined;
  /** Proveniência visual da declaração da magia, não um vínculo de efeito autônomo. */
  sourceText?: string | undefined;
  declarationCategory?: 'condition' | undefined;
  /** Ícone nativo já distribuído, não artwork independente. */
  iconName?: string | undefined;
  configuration?: TidyEffectConfiguration;
}

export interface TidySpellCastingProfile {
  source: string;
  ability: Ability;
  saveDc: number;
  attackBonus: number;
}
export interface TidySpellResourceRow {
  label: string;
  available?: number | undefined;
  max?: number | undefined;
  recovery?: string | undefined;
  note?: string | undefined;
}
export interface TidyItemSheetData {
  inlineRollSource?: import('../../../../shared/protocol/inline-rolls').InlineRollSource;
  id: string;
  name: string;
  subtype: TidyItemSubtype;
  /**
   * A kind outside the Quadrone item subtypes (traps, hazards, afflictions in
   * the creation tool, note 0243): its label and icon replace the subtype's,
   * and the details tab shows only `details`, under this label.
   */
  customKind?: { label: string; icon: string };
  image?: string | null;
  subtitle?: string;
  description?: string;
  unidentifiedDescription?: string;
  chatDescription?: string;
  rarity?: string;
  quantity?: number;
  weight?: number;
  price?: { value: number; denomination: string };
  attunement?: 'none' | 'optional' | 'required' | 'attuned';
  equipped?: boolean;
  identified?: boolean;
  properties?: readonly string[];
  /** Subtype-specific key-value details (e.g. Weapon damage/range/mastery, Spell level/school/castingTime, Class hitDie/levels, etc.). */
  details?: Readonly<Record<string, string | number | boolean | undefined>>;
  activities?: readonly TidyItemActivity[];
  advancements?: readonly TidyItemAdvancement[];
  effects?: readonly TidyItemEffect[];
  /** Pure presentation of the resolved spell source; never a casting authority. */
  spellTargetParts?: readonly import('../../../../shared/spell-target-presentation').SpellTargetPart[] | undefined;
  spellHeader?: {
    publication?: string | undefined;
    /** Base spell damage for a definition without an actor. */
    baseDamage?: readonly {value:string}[] | undefined;
    method?: 'spell' | 'pact' | 'atwill' | 'limited' | undefined;
    preparation?: boolean | undefined;
    pactCircle?: number | undefined;
    sourceItem?: string | undefined;
    methodText?: string | undefined;
    castingProfiles?: readonly TidySpellCastingProfile[] | undefined;
    resourceRows?: readonly TidySpellResourceRow[] | undefined;
    uses?: { available?: number | undefined; max: number; recovery: string } | undefined;
    sharedUses?: { available?: number | undefined; max: number; recovery: string } | undefined;
  };
  /** Snapshot for a read-only character rule reference, not a mutable inventory item. */
  reference?: {
    conditionReferences?: readonly TidyConditionReference[];
    preparation?: string;
    preparationClass?: 'druid' | 'wizard' | undefined;
    spellIdentity?: { id: string; sourceKey?: string | undefined; grantSources?: readonly string[] | undefined };
    assignmentId?: string;
    defaultSection?: string | undefined;
    source?: string;
    sidebar: readonly { title: string; rows: readonly { label?: string; value: string }[] }[];
  };
}

// --- Container Sheet Types ---

export interface TidyContainerItem {
  id: string;
  name: string;
  image?: string;
  /** Optional host-calculated inventory display values. */
  uses?: { value: number; max: number };
  activationTime?: string;
  price?: { value: number; denomination: string };
  kind?: string;
  quantity: number;
  weight?: number;
  rarity?: string;
  equipped?: boolean;
  /** Optional authorized projection. Omit unavailable or concealed contents;
   * an explicitly empty items array denotes a known empty container. */
  containerContents?: {
    items?: readonly TidyContainerItem[];
    capacity?: TidyContainerSheetData['capacity'];
  };
}

export interface TidyContainerSheetData {
  id: string;
  name: string;
  image?: string | null;
  description?: string;
  capacity?: { type: 'weight' | 'items'; value?: number; max: number; units?: string; unknownItems?: number; coinWeight?: number };
  weightlessContents?: boolean;
  currency: Currency;
  items: readonly TidyContainerItem[];
}

// --- Group Sheet Types ---

/** Optional authoritative host values; absent fields are unknown, not zero. */
export interface TidyGroupAbility {
  score?: number;
  mod?: number;
  save?: number;
  proficient?: boolean;
}

export interface TidyGroupSkill {
  ability?: Ability;
  total?: number;
  passive?: number;
  proficient?: boolean;
}

export interface TidyGroupTrait {
  /** Stable host identifier within the trait category. */
  key: string;
  label: string;
  value?: number;
  units?: string;
  /** Comparable host-normalized value (same scale for a given trait key). */
  comparableValue?: number;
  /** Tool-specific authoritative check modifier and proficiency label. */
  modifier?: number;
  proficiency?: string;
}

export type TidyGroupTraitKind = 'languages' | 'speeds' | 'senses' | 'specials' | 'tools' | 'masteries';

export interface TidyGroupMember {
  id: string;
  /** Explicit host classification; legacy members default to character unless isCharacter is false. */
  actorType?: 'character' | 'npc' | 'vehicle';
  /** False when only member identity may be displayed. */
  canObserve?: boolean;
  /** False for members excluded from group ability/skill aggregation. */
  contributesStatistics?: boolean;
  abilities?: Partial<Record<Ability, TidyGroupAbility>>;
  skills?: Partial<Record<Skill, TidyGroupSkill>>;
  /** Absent categories are unknown; an empty array is a known empty category. */
  traits?: Partial<Record<TidyGroupTraitKind, readonly TidyGroupTrait[]>>;
  speed?: { value: number; units?: string };
  hitDice?: { value: number; max: number };
  xp?: number;
  /** Host-calculated XP progress, when available. */
  xpPercent?: number;
  /** Host-authoritative heroic inspiration or banked resource snapshot. */
  inspiration?: boolean | { value: number; max: number };
  damageThreshold?: number;
  crew?: { value: number; max: number };
  /** Host-calculated inventory sidebar values; no currency conversion inferred. */
  inventorySummary?: { wealth?: { value: number; denomination: string }; load?: { value: number; max: number; units?: string }; dead?: boolean };
  name: string;
  image?: string | null;
  subtitle?: string;
  hp: { value: number; max: number; temp?: number };
  hpKnown?: boolean;
  ac?: number;
  passivePerception?: number;
  passiveInvestigation?: number;
  passiveInsight?: number;
  isCharacter?: boolean;
}

/** Occupancy count/capacity and roster are independently optional host facts. */
export interface TidyBastionOccupancy {
  count: number;
  max?: number;
  occupants?: readonly { id: string; name: string; role?: string }[];
}

export interface TidyGroupBastionFacility {
  id: string;
  name: string;
  kind: 'basic' | 'special';
  image?: string;
  subtitle?: string;
  disabled?: boolean;
  building?: boolean;
  order?: { key: string; label: string; craftName?: string };
  progress?: { value: number; max: number };
  hirelings?: TidyBastionOccupancy;
  defenders?: TidyBastionOccupancy;
  /** Explicit permissions; the host rechecks on each action. */
  canUse?: boolean;
  canCancelOrder?: boolean;
  canAdjustProgress?: boolean;
  canAddOccupant?: boolean;
}

export interface TidyGroupBastion {
  id: string;
  name: string;
  ownerName?: string;
  ownerId?: string;
  summary?: string;
  canObserve?: boolean;
  revision?: number;
  level?: number;
  specialCapacity?: number;
  facilities?: readonly TidyGroupBastionFacility[];
  hirelings?: TidyBastionOccupancy;
  defenders?: TidyBastionOccupancy;
}

export interface TidyGroupTravel {
  /** Host-defined ordered pace options, slowest first. */
  options: readonly { key: string; label: string }[];
  currentKey: string;
  speeds?: Partial<Record<'land' | 'air' | 'water', { value: number; units?: string }>>;
}

export interface TidyGroupSheetData {
  id: string;
  name: string;
  revision?: number;
  image?: string | null;
  imageIsVideo?: boolean;
  summary?: string;
  description?: string;
  /** Legacy read-only pace label. */
  travelPace?: string;
  travel?: TidyGroupTravel;
  averageLevel?: number;
  wealth?: { value: number; denomination: string };
  /** Omit when XP pool is unavailable or disabled. */
  xpPool?: number;
  members: readonly TidyGroupMember[];
  inventory: readonly TidyContainerItem[];
  currency: Currency;
  bastions?: readonly TidyGroupBastion[];
}

// --- Encounter Sheet Types ---

export interface TidyEncounterMember {
  id: string;
  name: string;
  image?: string | null;
  quantity: number;
  minQuantity?: number;
  quantityFormula?: string;
  monsterId?: string;
  plannedRow?: number;
  hpFormula?: string;
  hpSummary?: string;
  hpTooltip?: string;
  subtitle?: string;
  creatureType?: string;
  planned?: boolean;
  statistics?: TidyGroupMember;
  cr: number;
  xp: number;
  /** False when host metadata is unavailable or the field is not applicable. */
  crKnown?: boolean;
  xpKnown?: boolean;
  current?: boolean;
  ac?: number;
  hp?: { value: number; max: number };
  initiative?: number | null;
  tokenId?: string;
}

export interface TidyEncounterSheetData {
  id: string;
  name: string;
  summary?: string;
  image?: string | null;
  description?: string;
  difficulty?: string;
  members: readonly TidyEncounterMember[];
  combatMembers?: readonly TidyEncounterMember[];
  planned?: boolean;
  quantitiesRolled?: boolean;
  wealth?: number;
  budget?: { low: number; moderate: number; high: number; xp: number; minimumXp: number; complete: boolean };
  inventory: readonly TidyContainerItem[];
  currency: Currency;
  inCombat?: boolean;
  round?: number;
  /** False for encounters without a persisted treasure inventory. */
  supportsTreasure?: boolean;
}

// --- Vehicle Sheet Types ---

export interface TidyVehicleStation {
  id: string;
  name: string;
  activation?: string;
  crewRequired?: number;
  description?: string;
}

export interface TidyVehiclePassenger {
  id: string;
  name: string;
  role: 'crew' | 'passenger';
  station?: string;
  image?: string | null;
}

export interface TidyVehicleSheetData {
  id: string;
  name: string;
  image?: string | null;
  vehicleType?: string;
  size?: string;
  description?: string;
  ac: number;
  hp: { value: number; max: number; temp?: number };
  damageThreshold?: number;
  mishapThreshold?: number;
  speed?: string;
  cargoCapacity?: { value: number; max: number; units?: string };
  crewCapacity?: number;
  passengerCapacity?: number;
  abilities?: Partial<Record<Ability, number>>;
  /** Explicit statblock saves only; registered travel vehicles do not supply these. */
  saves?: Partial<Record<Ability, number>>;
  saveProficiencies?: readonly Ability[];
  traits?: readonly CreatureTrait[];
  actions?: readonly TidyVehicleStation[];
  crewAndPassengers?: readonly TidyVehiclePassenger[];
  cargo?: readonly TidyContainerItem[];
  conditions?: readonly string[];
}

// --- Faction & Limited Actor Sheet Types ---

export interface TidyFactionMember {
  id: string;
  name: string;
  rank?: string;
  renown?: number;
  image?: string | null;
}

export interface TidyFactionSheetData {
  id: string;
  name: string;
  image?: string | null;
  description?: string;
  motto?: string;
  members: readonly TidyFactionMember[];
}

export interface TidyActorLimitedData {
  id: string;
  name: string;
  image?: string | null;
  subtitle?: string;
  appearance?: string;
  biography?: string;
  publicBiography?: string;
  sharedJournal?: readonly CharacterJournalEntry[];
}

export interface TidyToolCheckStat extends Stat {
  toolId: string;
  instanceId?: string | undefined;
  name: string;
  ability: Ability;
  skill?: Skill | undefined;
  toolProficiency: 'none' | 'half' | 'proficient' | 'expertise';
  utilize: string;
}

export type ToolCheckTarget = { kind: 'tool'; toolId: string; instanceId?: string | undefined; ability?: Ability | undefined; skill?: Skill | undefined };

export type SheetRollTarget =
  | ToolCheckTarget
  | { kind: 'ability'; ability: Ability }
  | { kind: 'initiative' }
  | { kind: 'death_save' }
  | { kind: 'save'; ability: Ability }
  | { kind: 'skill'; skill: Skill }
  | { kind: 'attack'; instanceId: string };

export type DeclaredRollMode = 'normal' | 'advantage' | 'disadvantage';
export type NpcRollTarget =
  | { kind: 'ability'; ability: Ability }
  | { kind: 'save'; ability: Ability }
  | { kind: 'skill'; skill: Skill }
  | ToolCheckTarget
  | { kind: 'initiative' };
/** Local visible-snapshot preview, not an authoritative roll result. */
export interface NpcRollPreview {
  target: NpcRollTarget;
  label?: string;
  modifier: number;
  mode: DeclaredRollMode;
  parts: readonly { label: string; value: number }[];
  advantage: readonly string[];
  disadvantage: readonly string[];
  bonusDice: readonly { dice: string; subtract: boolean; source: string }[];
  reminders: readonly string[];
  rules: readonly { rule: string; source: string }[];
}

export interface NpcRollRequest {
  target: NpcRollTarget;
  mode: DeclaredRollMode;
  visibility: 'public' | 'gm';
}

export interface Roller {
  roll: (target: SheetRollTarget) => void;
  /** Optional one-shot declaration; the host still resolves all rules and visibility. */
  rollWithMode?: (target: SheetRollTarget, mode: DeclaredRollMode) => void;
  rollManual?: (target: Extract<SheetRollTarget, { kind: 'ability' | 'skill' | 'save' }>) => void;
  attack: (attack: WeaponAttack) => void;
  attackManual?: (attack: WeaponAttack) => void;
  damage: (instanceId: string, critical: boolean) => void;
  damageManual?: (instanceId: string, critical: boolean, name: string) => void;
}

export interface RollState {
  roller: Roller;
  error?: string | null;
  [key: string]: unknown;
}

export interface ImportedAsset {
  sha256: string;
  mime: string;
  size: number;
}

export type ProjetoRpgIntent =
  | Extract<import('../../../../shared/protocol').Intent, { kind: 'dice.inline_roll' | 'monster.hp_reset' | 'monster.hp_temp_max' | 'monster.rest' | 'monster.death_saves' | 'monster.death_roll' | 'monster.death_set' | 'monster.loyalty' }>
  | { kind: 'character.update'; data: { characterId: string; name?: string; portrait?: string | null; baseScores?: { method: 'manual' | 'point_buy'; scores: Record<Ability, number> } } }
  | { kind: 'character.biography'; data: { characterId: string; edits: readonly BiographyEdit[] } }
  | { kind: 'npc.biography'; data: { tokenId: string; edits: readonly BiographyEdit[] } }
  | { kind: 'npc.public_biography'; data: { tokenId: string; expected: string; value: string } }
  | { kind: 'npc.journal.create'; data: { tokenId: string; entry: JournalDraft } }
  | { kind: 'npc.journal.update'; data: { tokenId: string; entryId: string; expectedRevision: number; entry: JournalDraft } }
  | { kind: 'npc.journal.remove'; data: { tokenId: string; entryId: string; expectedRevision: number } }
  | { kind: 'npc.journal.reorder'; data: { tokenId: string; expectedOrder: readonly string[]; order: readonly string[] } }
  | { kind: 'journal.create'; data: { characterId: string; entry: JournalDraft } }
  | { kind: 'journal.update'; data: { characterId: string; entryId: string; expectedRevision: number; entry: JournalDraft } }
  | { kind: 'journal.remove'; data: { characterId: string; entryId: string; expectedRevision: number } }
  | { kind: 'container.open'; data: { characterId: string; instanceId: string } }
  | { kind: 'container.close'; data: { characterId: string; containerId: string } }
  | { kind: 'container.move'; data: { characterId: string; containerId: string; destinationId: InventoryLocation } }
  | { kind: 'container.transfer'; data: { characterId: string; instanceId: string; sourceId: InventoryLocation; destinationId: InventoryLocation; quantity: number; expectedQuantity: number } }
  | { kind: 'container.coins'; data: { characterId: string; sourceId: InventoryLocation; destinationId: InventoryLocation; coin: keyof Currency; quantity: number; expectedQuantity: number } }
  | { kind: 'bastion.template.create'; data: BastionTemplateDetails }
  | { kind: 'bastion.template.update'; data: { templateId: string; expectedRevision: number; definition: BastionTemplateDetails } }
  | { kind: 'bastion.template.remove'; data: { templateId: string; expectedRevision: number } }
  | { kind: 'bastion.build.template'; data: { bastionId: string; expectedRevision: number; templateId: string; templateRevision: number } }
  | { kind: 'bastion.create'; data: { characterId: string; name: string } }
  | { kind: 'bastion.update'; data: { bastionId: string; expectedRevision: number; name: string; description: string } }
  | { kind: 'bastion.remove'; data: { bastionId: string; expectedRevision: number } }
  | { kind: 'bastion.build'; data: BastionFacilityDetails & { bastionId: string; expectedRevision: number; costGp: number; days: number } }
  | { kind: 'bastion.facility.update'; data: BastionFacilityDetails & { bastionId: string; expectedRevision: number; facilityId: string } }
  | { kind: 'bastion.facility.remove'; data: { bastionId: string; expectedRevision: number; facilityId: string } }
  | { kind: 'bastion.order'; data: { bastionId: string; expectedRevision: number; facilityId: string; order: BastionOrder | null } }
  | { kind: 'bastion.turn'; data: { bastionId: string; expectedRevision: number; notes: string; results: readonly { facilityId: string; outcome: string }[] } }
  | { kind: 'character.encumbrance'; data: { characterId: string; enabled: boolean } }
  | { kind: 'encounter.create'; data: { name: string; description: string; mapId: string; tokenIds: readonly string[] } }
  | { kind: 'encounter.update'; data: { encounterId: string; expectedRevision: number; name: string; description: string; mapId: string; tokenIds: readonly string[] } }
  | { kind: 'encounter.remove' | 'encounter.start'; data: { encounterId: string; expectedRevision: number } }
  | { kind: 'encounter.loot.add'; data: { encounterId: string; expectedRevision: number; itemId: string; baseItemId?: string; variantId?: string; spellId?: string; quantity: number } }
  | { kind: 'encounter.loot.remove'; data: { encounterId: string; expectedRevision: number; instanceId: string } }
  | { kind: 'encounter.loot.currency'; data: { encounterId: string; expectedRevision: number; currency: Currency } }
  | { kind: 'encounter.transfer'; data: { encounterId: string; expectedRevision: number; characterId: string; direction: 'deposit' | 'withdraw'; instanceId: string; quantity: number; expectedQuantity: number } }
  | { kind: 'encounter.coins'; data: { encounterId: string; expectedRevision: number; characterId: string; direction: 'deposit' | 'withdraw'; coin: keyof Currency; quantity: number; expectedQuantity: number } }
  | { kind: 'preferences.sheet.save'; data: { expectedRevision: number; settings: SyncedSheetPreferences } }
  | { kind: 'faction.create'; data: { name: string; motto: string; description: string; visibility?: 'public' | 'members' | 'gm'; memberVisibility?: 'all' | 'self'; members: readonly { characterId: string; rank: string; renown: number }[] } }
  | { kind: 'faction.update'; data: { factionId: string; expectedRevision: number; name: string; motto: string; description: string; visibility?: 'public' | 'members' | 'gm'; memberVisibility?: 'all' | 'self'; members: readonly { characterId: string; rank: string; renown: number }[] } }
  | { kind: 'faction.remove'; data: { factionId: string; expectedRevision: number } }
  | { kind: 'faction.relation'; data: { factionId: string; otherId: string; expectedRevision: number; otherExpectedRevision: number; relation: 'allied' | 'neutral' | 'hostile' | null } }
  | { kind: 'vehicle.create'; data: { itemId: string; name: string } }
  | { kind: 'vehicle.update'; data: { vehicleId: string; expectedRevision: number; name: string; description: string; occupants: readonly { characterId: string; role: 'crew' | 'passenger'; station: string }[]; hiredCrew: number } }
  | { kind: 'vehicle.remove'; data: { vehicleId: string; expectedRevision: number } }
  | { kind: 'vehicle.hp'; data: { vehicleId: string; expectedRevision: number; kind: 'damage' | 'repair'; amount: number } }
  | { kind: 'vehicle.transfer'; data: { vehicleId: string; expectedRevision: number; characterId: string; direction: 'load' | 'unload'; instanceId: string; quantity: number; expectedQuantity: number } }
  | { kind: 'vehicle.coins'; data: { vehicleId: string; expectedRevision: number; characterId: string; direction: 'load' | 'unload'; coin: keyof Currency; quantity: number; expectedQuantity: number } }
  | { kind: 'group.create'; data: { name: string; description: string; memberIds: readonly string[] } }
  | { kind: 'group.update'; data: { groupId: string; expectedRevision: number; name: string; description: string; memberIds: readonly string[] } }
  | { kind: 'group.remove'; data: { groupId: string; expectedRevision: number } }
  | { kind: 'group.transfer'; data: { groupId: string; characterId: string; direction: 'deposit' | 'withdraw'; expectedRevision: number; instanceId: string; quantity: number; expectedQuantity: number } }
  | { kind: 'group.coins'; data: { groupId: string; characterId: string; direction: 'deposit' | 'withdraw'; expectedRevision: number; coin: keyof Currency; quantity: number; expectedQuantity: number } }
  | { kind: 'group.rest'; data: { groupId: string; expectedRevision: number; kind: 'short' | 'long' } }
  | { kind: 'character.remove'; data: { characterId: string } }
  | {
      kind: 'hp.change';
      data: {
        target: { characterId: string } | { tokenId: string };
        change: { kind: 'damage' | 'healing' | 'temp' | 'max'; amount: number };
      };
    }
  | {
      kind: 'exhaustion.set';
      data: { target: { characterId: string } | { tokenId: string }; level: number };
    }
  | {
      kind: 'condition.add';
      data: { target: { characterId: string } | { tokenId: string }; condition: string };
    }
  | {
      kind: 'condition.remove';
      data: { target: { characterId: string } | { tokenId: string }; condition: string };
    }
  | { kind: 'spell_slot.spend' | 'spell_slot.restore'; data: { characterId: string; slot: { level: number } | 'pact' } }
  | { kind: 'spell.class_source'; data: { characterId:string; spellId:string; classId:string|null; expectedClassId:string|null } }
  | { kind: 'spell.prepare_wizard'; data: { characterId: string; expectedRevision: number; spellIds: readonly string[] } }
  | { kind: 'spell.prepare_druid'; data: { characterId: string; expectedRevision: number; spellIds: readonly string[] } }
  | { kind: 'death.set'; data: { characterId: string; deathSaves: DeathSaves } }
  | { kind: 'heroic.set'; data: { characterId: string; value: boolean } }
  | { kind: 'banked_inspiration.source'; data: { characterId: string; resourceId: string | null } }
  | { kind: 'banked_inspiration.change'; data: { characterId: string; resourceId: string; direction: 'spend' | 'restore'; expectedAvailable: number } }
  | { kind: 'rest.start'; data: { kind: 'short' | 'long'; characterIds: readonly string[] } }
  | { kind: 'hit_dice.spend'; data: { characterId: string; die: 6 | 8 | 10 | 12 } }
  | {
      kind: 'inventory.update';
      data: {
        characterId: string;
        instanceId: string;
        equipped?: boolean;
        attuned?: boolean;
        quantity?: number;
        pact?: boolean;
      };
    }
  | { kind: 'chat.message'; data: { text: string } }
  | { kind: 'adjustment.add'; data: { characterId: string; name: string; effects: readonly unknown[] } }
  | { kind: 'adjustment.remove'; data: { characterId: string; adjustmentId: string } }
  | { kind: 'inventory.add'; data: { characterId: string; itemId: string; quantity?: number; variantId?: string; baseItemId?: string; spellId?: string } }
  | { kind: 'inventory.pay'; data: { characterId: string; itemId: string; quantity: number } }
  | { kind: 'inventory.remove'; data: { characterId: string; instanceId: string; quantity?: number } }
  | { kind: 'item.read'; data: { characterId: string; instanceId: string } }
  | { kind: 'inventory.currency'; data: { characterId: string; currency: Currency } }
  | {
      kind: 'roll.d20';
      data: {
        characterId: string;
        target: SheetRollTarget;
        visibility: 'public' | 'gm';
        advantage?: boolean;
        disadvantage?: boolean;
      };
    }
  | {
      kind: 'roll.damage';
      data: { characterId: string; instanceId: string; critical: boolean; visibility: 'public' | 'gm' };
    }
  | {
      kind: 'dice.roll';
      data: { formula: string; label?: string; visibility: 'public' | 'gm' };
    }
  | { kind: string; data: Record<string, unknown> };

export type ProjetoRpgIntentOutcome =
  | { status: 'applied'; rev?: number }
  | { status: 'rejected'; code?: string; message?: string }
  | { accepted: boolean; reason?: string };

export interface ProjetoRpgHostBridge {
  /** Fetches the derived character sheet from projeto_rpg's main process. */
  characterSheet(characterId: string): Promise<IpcResult<CharacterSheetView>>;
  /** Optional: fetches a creature statblock view from projeto_rpg's main process. */
  monsterBlock?(monsterId: string): Promise<IpcResult<MonsterBlockView | null>>;
  /** Dispatches an authoritative Intent to projeto_rpg's Host session executor. */
  sendIntent(intent: ProjetoRpgIntent): Promise<IpcResult<ProjetoRpgIntentOutcome>>;
  /** Optional: searches compendium items for inventory addition. */
  searchItems?(query: string): Promise<IpcResult<readonly unknown[]>>;
  /** Optional: opens the native image picker and imports/uploads the image to the Host AssetStore. */
  importAsset?(): Promise<IpcResult<ImportedAsset | null>>;
  /** Optional: returns the current table viewer role (`gm` | `player`). */
  getViewerRole?(): Role | undefined;
}

/** Normalize synchronous preload failures and rejected IPC promises. */
export async function callHost<T>(operation: () => Promise<IpcResult<T>>): Promise<IpcResult<T>> {
  try {
    return await operation();
  } catch (error) {
    return { ok: false, error: { code: 'HOST_ERROR', message: error instanceof Error ? error.message : String(error) } };
  }
}

/**
 * Default host bridge that delegates to window.vtt exposed by projeto_rpg's Electron preload.
 */
export function createWindowVttBridge(): ProjetoRpgHostBridge {
  const getVtt = (): ProjetoRpgHostBridge | undefined =>
    (globalThis as unknown as { vtt?: ProjetoRpgHostBridge }).vtt;

  const missing = <T>(method: string): IpcResult<T> => ({
    ok: false,
    error: { code: 'NO_HOST', message: 'window.vtt.' + method + ' not available' },
  });

  return {
    characterSheet(characterId) {
      return callHost(async () => {
        const vtt = getVtt();
        return vtt?.characterSheet ? vtt.characterSheet(characterId) : missing<CharacterSheetView>('characterSheet');
      });
    },
    monsterBlock(monsterId) {
      return callHost(async () => {
        const vtt = getVtt();
        return vtt?.monsterBlock ? vtt.monsterBlock(monsterId) : missing<MonsterBlockView | null>('monsterBlock');
      });
    },
    sendIntent(intent) {
      return callHost(async () => {
        const vtt = getVtt();
        return vtt?.sendIntent ? vtt.sendIntent(intent) : missing<ProjetoRpgIntentOutcome>('sendIntent');
      });
    },
    searchItems(query) {
      return callHost(async () => {
        const vtt = getVtt();
        return vtt?.searchItems ? vtt.searchItems(query) : missing<readonly unknown[]>('searchItems');
      });
    },
    importAsset() {
      return callHost(async () => {
        const vtt = getVtt();
        return vtt?.importAsset ? vtt.importAsset() : missing<ImportedAsset | null>('importAsset');
      });
    },
    getViewerRole() {
      return getVtt()?.getViewerRole?.();
    },
  };
}
