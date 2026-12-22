# Tidy 5e Sheets — `projeto_rpg` Adaptation

This directory adapts **Tidy 5e Sheets (Quadrone)** for [projeto_rpg](https://github.com/Leoz-v/projeto_rpg), keeping **100% of Tidy 5e's visuals and layout** (`src/css/` + `public/images/` + `public/fonts/`) while replacing **100% of Foundry VTT's runtime and API** with `projeto_rpg`'s derived sheet & `Intent` IPC architecture.

## Architecture

| Tidy 5e (Foundry VTT) | `projeto_rpg` Replacement | Status |
| --- | --- | --- |
| `Tidy5eSheetsApi` (`src/api/Tidy5eSheetsApi.ts`) | `ProjetoRpgTidyApi` (`src/projeto-rpg/ProjetoRpgTidyApi.ts`) | Implemented (Foundry-only APIs deprecated) |
| `FoundryAdapter` (`src/foundry/foundry-adapter.ts`) | `FoundryBridgeAdapter` (`src/projeto-rpg/FoundryBridgeAdapter.ts`) | Implemented (host adjustment and compendium adapters) |
| `game` / `foundry` / `Hooks` globals | `ProjetoRpgHostBridge` (`src/projeto-rpg/host-api.ts` → `window.vtt`) | Implemented |
| `CharacterSheet.svelte` + Quadrone tabs | `TidyCharacterSheet.tsx`, `TidyHeader.tsx`, `TidySidebar.tsx`, `tabs/*.tsx` | Implemented (Character Sheet) |
| Foundry ApplicationV2 layout + FA Pro | `src/css/foundry-bridge.css` + Font Awesome Free fallbacks | Implemented |
| Foundry `systems/dnd5e` coin icons | Inline SVG coins in `src/css/sheets/forms.css` | Implemented |

## Host-backed features and remaining protocol gaps

- **Maximum HP**: NPC sheets edit their selected token via `hp.change` (`max`); character sheets create removable GM `flat_bonus` adjustments targeting `hp_max` rather than editing derived stats directly. Each character maximum edit adds an adjustment that can be removed from Effects. NPC vitals use the host's `max - damage` representation and support older bridges supplying `current`.
- **Active Effects**: the native host Adjustments panel remains preferred. Hosts without that slot receive a Tidy panel listing existing adjustments and allowing the GM to create numeric flat bonuses and remove adjustments. The adapter accepts complete host effect objects via `addAdjustment` and `removeAdjustment`; all effects are validated by the host.
- **Item compendium**: the native host inventory drawer remains preferred. Without it, Tidy searches `searchItems`, selects variants, bases and scroll spells, and sends `inventory.add` or `inventory.pay`. The old Foundry navigation stub is deprecated; use the Inventory tab or the exported browser.
- **Handlebars**: not applicable to the React adaptation; register React tabs instead.
- **Native ability checks**: dispatch `roll.d20` with `{ kind: 'ability', ability }` through the supplied host roller (or `rollCharacterAbility`). Requires the host's protocol 106 or later; no raw-dice fallback for character checks.
- **Inventory item inspection**: hosts can supply `inventoryItemSheet` to open a read-only item sheet from the item name.
- **Heroic Inspiration**: implemented through `heroic.set`; `toggleHeroicInspirationStub` is a deprecated compatibility alias.
- **Character Portrait**: defaults to unmasked actor artwork from `SessionCharacter.portrait` (`vtt-asset://...`, falling back to linked token artwork when absent). Token shape prefers a single distinct linked image from the active map and falls back to actor artwork when ambiguous. In edit mode, clicking the portrait on the character sheet opens the image picker and updates the character portrait and linked map tokens.
- **Biography & Personality tab**: synchronized through `character.biography` (host protocol 107). Owner/GM-only fields, explicit atomic saves, conflict handling and separate scoped drafts. Local legacy values are preserved and can be imported into empty fields by explicit choice; older hosts retain local-only mode.
- **Favorites / Pins**: viewer/campaign-scoped favorites persist in `localStorage`; encumbrance uses the authoritative derived load.
- **Additional sheets**: NPC, item, container, group, encounter and vehicle components are implemented; host integration and authoritative data models vary by sheet type.

- **Live encounters**: the host may provide `round`, current-member markers, known-XP/CR flags and `combatPanel` for authoritative turn controls. `supportsTreasure: false` hides the unsupported loot interface.
- **Limited actor sheets**: host decides when a viewer may inspect full or public-only data; the component never fetches a stat block itself.

- **Encumbrance**: uses host-derived `inventoryLoad` and item `unitWeight`/`totalWeight`. Unknown weights are displayed as partial totals; older hosts without the fields omit the bar. No movement penalties are calculated by Tidy.

- **Character journals**: protocol 108 adds host-owned entries with per-entry revisions, explicit create/edit/delete, private-by-default visibility and a limited-sheet reader for shared notes. Local legacy notes can be copied into private drafts without deleting the originals. NPC journals use the same React page interface (protocol 254), private per-token legacy note migration, optional shared pages for precisely visible NPCs and Host-authoritative ordering. Existing unsaved local text can be imported as a private draft. Older hosts retain the original local-only character journal.

- **Persistent containers**: protocol 109 uses host-authoritative physical containers, nested storage, atomic item/coin transfers and capacity checks. `inventoryContainers` embeds the host manager in the Inventory tab; read-only fallback displays derived contents. Adapter methods `openContainer`, `closeContainer`, `moveContainer`, `transferContainerItem` and `transferContainerCoins` dispatch the corresponding intents. Stored items must be retrieved before use. No local simulation of container rules.

- **Persistent party groups**: protocol 110 defines GM-managed group records and shared stock, with revision-aware item/coin transfer and rest intents. `TidyGroupSheet` accepts host member/inventory panels, `onGroupRest`, `restDisabled`, and `supportsBastions`; unavailable HP is displayed as unknown. The Host starts/finishes rests and owns all changes.

- **Registered vehicles**: host protocol 111 adds vessel registration, revision-aware crew/occupant edits, hull damage/repair and atomic item/coin cargo transfers. `TidyVehicleSheet` accepts `statusPanel`, `crewPanel`, `cargoPanel`, `hiredCrew` and `supportsEffects`. Host-owned travel can reference a registered vessel; no simulated vehicle combat or station actions.

- **Persistent factions**: protocol 112 supplies GM-managed public faction records, character membership, manual ranks and renown, and reciprocal allied/neutral/hostile relations. `TidyFactionSheet` accepts `managementPanel` and `relationshipsPanel` for host-authoritative controls; `mutateFaction` dispatches the corresponding intents. No automatic renown progression or faction bonuses are simulated.

- **Bastions**: protocol 113 replaces the local-only facility editor with host-owned records, paid construction, staffing, orders, seven-day turns and a bounded history. The GM specifies costs and outcomes manually; facility-specific rewards/events are not automated. Old browser data is not erased or automatically uploaded. Groups can list member bastions.

- **Bastion facility catalog**: protocol 114 adds GM-authored reusable facility templates with level/slot eligibility, construction and order costs, staffing, fixed permitted orders and manual/gold/defender/simple mundane item rewards. The host snapshots template versions, resolves costs and rewards atomically, and records outcomes. This is a campaign-configurable rules framework, not the full official DMG facility catalog.

- **NPC journals**: protocol 115 persists private token notes with revision checks and explicit legacy import. Token owners can manage HP, conditions and limited uses; rest/lair controls remain GM-only. Character refresh retains the previous derived sheet while updated data loads, preserving the active editor.

- **Item instance controls**: `TidyItemSheet.instancePanel` exposes host-owned quantity, equipment, attunement, charges, use and removal controls without allowing edits to compendium definitions. Root inventory rows can be dragged into the host container manager; the host validates identities, quantities and permissions.

- Protocol 117: world settings optionally accepts `preferenceSync` for explicit, revision-aware save/load of an allowlist of visual preferences per campaign/player. No automatic publishing or rules/authority settings.

- Protocols 118–119: optional host-calculated movement-only encumbrance penalty (displayed in the load bar); GM-only saved encounter management and loot via `managementPanel` and `lootPanel`. Secondary sheets support floating mode. Private factions are filtered by the host, not the UI. Encounter combat remains live and authoritative.

- **Item definition editors**: editable hosts can opt in using `canEdit` and `onChange`. The unlocked item sheet supports creating, editing, duplicating and removing activity and advancement display records, including basic validation and stale-entry detection. These records are not executable rules definitions; host validation, persistence and rule translation remain the host's responsibility. Inventory instance inspection in `projeto_rpg` remains read-only for definitions.

## Host-backed settings panes

The sheet settings dialog exposes derived special traits and a searchable, multi-source spell attribution matrix. Hosts may implement `TidyHostSlots.characterSettings` to edit authorized progression choices and GM adjustments in these panes. The existing Features panel is suspended while the settings window is open, so its host progression editor cannot open a competing portal. No arbitrary spell-to-class reassignment or direct derived-stat edits are synthesized. The world Homebrew pane accepts an optional `homebrewPanel` for authoritative rule controls; its local attribute-layout preference is not a game rule. Protocol 132 adds the optional banked inspiration configuration and source/change intents. The badge mirrors an existing derived resource, with host-enforced permissions and stale-count checks; it is distinct from Heroic Inspiration and Bardic Inspiration. Source selection is in Special Traits; world configuration is provided by the host via `bankedInspirationPanel`.

Protocol 133 publishes `spellClassChoices`, host-validated class options for independently acquired spells. The source editor saves a preferred class with an expected previous value, or resets to automatic. Fixed grants remain locked; the host validates class eligibility for each casting mode and logs the selected class. This does not transfer learned spells between progression choices.


### Authoritative item definition saves (opt-in)

A definition-editing host may pass `canEdit` and `definitionCommit={{ revision, save }}` to `TidyItemSheet`. This takes precedence over the legacy synchronous `onChange` prop. Name, descriptions, details, activities, advancements and effects are staged together; only the explicit save sends `{ itemId, expectedRevision, patch }`. The host must authenticate/authorize the edit, compare its current revision, translate supported fields to validated rules-engine definitions, persist atomically and publish a fresh item and revision on success. Return `{ ok: false, message }` on rejection; Tidy retains the draft. A stale draft cannot be silently rebased or saved, and successful saves cannot be repeated before the host refreshes the revision. No local rule execution or mutation of inventory instances is introduced. Hosts that do not implement this contract keep their existing behavior. This is the UI-side save boundary only; the host catalog editor and persistence/translation are separate work.

### Quadrone skill cards

Character Attributes and sidebar cards share the same skill menu; when the host exposes `roller.rollWithMode`, declared advantage/disadvantage routes through that callback with the exact skill identity. Older hosts retain normal rolling. When context menus are disabled, ability and modifier controls inspect the derived total rather than opening a dead menu. Both Attributes and sidebar use the upstream right-hand tooltip direction and omit the empty skills list. Tool modifiers and Foundry reference UUIDs remain unknown when the host does not supply them. Upstream reference: `SkillsCard.svelte`, `SkillsCardHeader.svelte`, `ToolsCard.svelte`, `CharacterAttributesTab.svelte`, `SidebarTabSkills.svelte` at `f4e01c7daae07fd1c2fd3b0f3bcf578914a75835`.

The character tool-card header now uses the native full-width configuration button with an inline cog, only when the unlocked, visible sheet has an authorized host progression panel. Otherwise it is a disabled view-only header. The configuration dialog closes with the existing tab/permission lifecycle. Tool rows use Host-derived ability and modifiers, roll modes and contextual ability/skill selection. Without Host data they remain view-only. Favorites use the same Host roll path; no local roll is simulated. Upstream `src/sheets/quadrone/actor/parts/ToolsCard.svelte`, `src/css/sheets/actors.css` and `src/css/sheets/sheet-tabs/character-attributes-tab.css`, commit `f4e01c7daae07fd1c2fd3b0f3bcf578914a75835`.

The sidebar Traits and Skills-and-Traits tabs include the native Special Traits configuration entry, routing to the existing settings Traits pane. Only a derived banked inspiration source is displayed when available; other Foundry-only special trait flags are not fabricated. The entry requires an authorized unlocked viewer for configuration, and sidebar tab configuration closes on collapse or unmount. Existing scoped preferences and CSS remain unchanged. Upstream `SidebarTabTraits.svelte`, `SidebarTabSkillsAndTraits.svelte`, `CharacterTraitPills.svelte`, `ActorTraitConfigurableListEntry.svelte`, `CharacterSidebar.svelte` and `src/css/sheets/actors.css`, commit `f4e01c7daae07fd1c2fd3b0f3bcf578914a75835`.

### Favorite item context

Favorites use the live derived charge pool (`available/max`) when valid and the uniquely identified host attack for weapon items (modifier and range). Native item context menus reuse inventory equipment/attunement eligibility and actions, and skill favorites reuse host-declared roll modes. Existing item-use and charges controls retain priority over a weapon attack; no arbitrary charge editing, guessed tool modifiers or unlinked feature resources. Unknown or ambiguous attacks remain inspection-only. Upstream `FavoriteActivity.svelte`, `FavoriteItemWeapon.svelte`, `FavoriteItemEquipment.svelte`, `FavoriteItemConsumable.svelte`, `FavoriteSkillTool.svelte` and `parts/FavoriteItemUses.svelte` at `f4e01c7daae07fd1c2fd3b0f3bcf578914a75835`.

### Favorite ordering

The sidebar now supports sorting existing live favorites with native row drag-and-drop, context-menu move actions and Alt+Up/Down on focused rows. Ordering persists through the existing campaign/viewer/character-scoped local preference; stale favorite identifiers remain intact. Drags require a source in the same mounted sidebar and use a distinct MIME type, never inventory transfer or external drop data. Foundry document/UUID drag-to-add remains unavailable; existing favorite toggles still add entries. Feature resource linkage is not exposed explicitly by the host contract and remains unmapped rather than guessed. Upstream `SidebarTabFavorites.svelte`, `FavoriteActivity.svelte`, `Tidy5eCharacterSheetQuadrone.svelte.ts` (`_onDropFavorite`, `_onSortFavorites`) and `src/css/sheets/actors.css` at `f4e01c7daae07fd1c2fd3b0f3bcf578914a75835`.

### Actions activation sections

Actions groups spells using explicit SRD casting-time labels (Action, Bonus Action, Reaction), preserving class/grant identities and custom sections. The existing consumables preference uses the Host's optional inventory definition projection or scroll metadata, and the cantrip preference excludes known higher-level spells. Known non-cantrip spells absent from a supplied castable list are excluded. Unknown metadata stays visible without inferred activation; pins remain explicit shortcuts. Action item tables display live charge balances rather than weight, and attack controls require edit authority. Feature/item timing, spell damage/duration/effect inclusion criteria and full mixed-type activation sections remain unmapped because the bridge does not expose equivalent data. Upstream `src/features/actions/actions.svelte.ts`, `src/runtime/action-list/ActionListRuntime.ts`, `src/components/table-quadrone/TidyActivityTableRow.svelte`, commit `f4e01c7daae07fd1c2fd3b0f3bcf578914a75835`.

### Feature sources and activities

Feature sections retain existing source IDs, custom sections and favorites. The Features tab adds source filters using explicit source kinds (unique progression identity on older bridges), authorized progression shortcuts and a native footer linking to the existing build panel. A separate read-only native activity table displays explicit `featureUses` activation and cost metadata and the shared resource pool balance, never inferring feature-to-resource links from names. Existing host Actions forms retain execution authority. No arbitrary feature document creation, unsupported tool rolls or direct pool mutation. Upstream `src/sheets/quadrone/actor/tabs/CharacterFeaturesTab.svelte`, `src/sheets/quadrone/shared/FeatureTable.svelte`, `FeatureTables.svelte`, `src/runtime/table-columns/FeatureColumnRuntime.ts`, commit `f4e01c7daae07fd1c2fd3b0f3bcf578914a75835`.

### Spellbook preparation and row interactions

Native preparation classes and read-only indicators distinguish known prepared/unprepared spells, cantrips and unknown preparation. Revisioned wizard draft controls remain separate from the authoritative state; other classes do not gain fabricated preparation methods. Spell rows, favorites and pins resolve the host's `spell:<id>` description with legacy fallback. Spell context menus reuse existing cast/inspect/favorite commands; the ritual filter is available from explicit metadata even on older hosts. Shared slot headers exclude hidden sections, so every pool remains reachable without duplicating resources. Upstream `src/components/table-quadrone/table-buttons/SpellButton.svelte`, `src/sheets/quadrone/shared/SpellTable.svelte`, `src/sheets/quadrone/actor/tabs/ActorSpellbookTab.svelte`, `src/css/sheets/tables.css` at `f4e01c7daae07fd1c2fd3b0f3bcf578914a75835`. Foundry-only always-prepared/method and target/roll metadata are not inferred.

### Inventory activity controls

Root inventory rows expose native use/inspect/equip/attune/favorite context actions, separate equipment and attunement indicators, explicit inactive-effect state and live charge counters. Charge and use forms open on demand and close when a row becomes hidden, collapsed or unavailable. Summon offers use the existing Host item sheet rather than simulated placement; Actions, favorites and pins recognize the same route. Container preview closes on inactive tabs; stored item and currency transfers remain owned by the native manager. Upstream `src/sheets/quadrone/shared/InventoryTable.svelte`, `InventoryTables.svelte`, `src/sheets/quadrone/container/parts/InlineContainerView.svelte`, commit `f4e01c7daae07fd1c2fd3b0f3bcf578914a75835`.

### Container capacity and navigation

A shared native CapacityBar/CapacityTracker displays host-derived capacity in the container footer, tooltip and inline preview. Known partial weight has a `+` marker and is never treated as an exact total; weight of coins is shown when supplied. Direct-child navigation uses unique host IDs, preserves unknown carried weights, rejects cycles along the visited path and allows returning to the previous preview. Standalone drop callbacks remain limited to Contents. Stored-item mutation, transfers, and compendium creation remain with native host controls; no guessed weights or capacity. Upstream `src/sheets/quadrone/container/parts/CapacityBar.svelte`, `CapacityTracker.svelte`, `InlineContainerView.svelte`, `src/sheets/quadrone/container/tabs/ContainerContentsTab.svelte`, `src/css/sheets/components/meters.css`, commit `f4e01c7daae07fd1c2fd3b0f3bcf578914a75835`.

### Condition state presentation

The existing native ActorEffectsPanel remains the owner of effect groups, duration/source summaries and mutation controls. Character condition tiles and sidebar favorites share explicit host immunity and expiry presentation; non-GM owners cannot add a known immune condition or increase immune exhaustion, but removal and reduction remain available. GM overrides are preserved. Active state is not inferred from condition dependencies and pre-existing conditions are not removed automatically. Missing expiry token names remain unknown. Upstream `src/sheets/quadrone/actor/parts/ActorConditionsQuadrone.svelte`, `ConditionToggleQuadrone.svelte`, `src/sheets/quadrone/actor/tabs/ActorEffectsTab.svelte`, `src/sheets/quadrone/actor/character-parts/favorites/FavoriteEffect.svelte` at `f4e01c7daae07fd1c2fd3b0f3bcf578914a75835`; immunity presentation is a native Host adaptation rather than a new rules engine.

### Biography and journal navigation

Character biography uses native description header controls and a singleton long-field editor; closing or hiding it retains the existing scoped draft and explicit conflict-aware save. Synchronized journal pages use the native vertical numbered selector, previous/next controls, context menu and description viewer with copy/edit controls. Navigation stays within the filtered host-authorized list and is disabled while editing; legacy search also excludes hidden matches. Existing private/shared rules, revision checks, imports and save/discard behavior are unchanged. Foundry UUID links, drag ordering and rich HTML are not inferred; the host supplies plain text and no journal reordering operation. Upstream `CharacterBiographyTab.svelte`, `ActorJournalTab.svelte`, `src/components/tabs/VerticalTabs.svelte`, `src/sheets/quadrone/shared/DescriptionControls.svelte`, `src/css/sheets/sheet-tabs/actor-biography-tab.css`, `actor-journal-tab.css`, `src/css/sheets/components/tabs.css`, commit `f4e01c7daae07fd1c2fd3b0f3bcf578914a75835`.

### NPC contextual statblock

Ability checks, saves, skills and initiative display unique finite host snapshot modifiers when available, with published block values retained in tooltips. Roll requests continue to use the existing host target contract; no effective value is submitted as a roll modifier. NPC conditions use only the supplied effective defense projection for immunity, retain GM overrides and removal, and show explicit turn expiry (token name unavailable on this sheet). Native statblock tables expose published damage and range columns with existing responsive layout, and hidden activity controls cannot spend uses or cast. Upstream `NpcStatblockTab.svelte`, `src/sheets/quadrone/shared/StatblockTables.svelte`, `src/sheets/quadrone/actor/character-parts/AbilityScore.svelte`, `src/sheets/quadrone/actor/parts/skills/SkillsCard.svelte`, `src/css/sheets/npc.css` and `ActorConditionsQuadrone.svelte` at `f4e01c7daae07fd1c2fd3b0f3bcf578914a75835`. No inferred modifiers, passive scores, or combat effects.

### Extension lifetime

The existing tab, character-content and header registration methods return an idempotent cleanup function. Register trusted callbacks outside render, and call the disposer when the owning plugin is disabled or unloaded. Sheets and settings update without reopening. Registering an identical ID in a registry does not replace the original; dispose the original before registering its replacement. Independent `ProjetoRpgTidyApi.create()` instances do not share registrations.

`api.registerSectionCommand({ id, label, onSelect, ... })` contributes to character section menus on Actions, Inventory, Spellbook and Features. Non-editors only see commands explicitly marked `requiresEdit: false`. Use the optional `visible` and `enabled` predicates to select a specific `context.tab` or `context.sectionKey`. Call the returned disposer to remove it. Callbacks receive current section metadata, not a document or an IPC bridge.

Use `api.registerRowCommand({ id, label, rowKind, onSelect, ... })` for character inventory and spell rows. `placement: 'inline'` adds a labeled icon button; the default is the row context menu. `rowKind` is `'inventory'` or `'spell'`. Use `context.rowKey` to distinguish multiple spell sources, rather than assuming the spell ID identifies a single row. The live edit check is enabled by default; set `requiresEdit: false` only for read-only behavior.

Registered tabs and character content may declare an `onVisible({ extensionId, surface, signal })` effect. Set up only while visible and return a disposer if needed. The signal aborts on hide or removal; even an asynchronous setup that resolves after hiding has its returned disposer run once. Neither this callback nor a registered section/row command can register a custom drop format or grant mutation permissions.
