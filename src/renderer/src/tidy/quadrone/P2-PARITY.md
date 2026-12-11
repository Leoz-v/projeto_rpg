# P2 advanced Quadrone parity — initial gap inventory

Baseline: [React main 1e9c8c4](https://github.com/MOTHblank/tidy-5e-sheets/commit/1e9c8c47bbb4b0c5c62fe37171387c5814eb106e); [pinned upstream](https://github.com/kgar/foundry-vtt-tidy-5e-sheets/tree/f4e01c7daae07fd1c2fd3b0f3bcf578914a75835). No open pull requests returned at inspection; group roll PR #147 was already merged. This is a source-tree and selected component review, not exhaustive behavioral or rendered validation.

| Workstream | Existing React surface | Remaining review / implementation |
| --- | --- | --- |
| P2.1 Applications | applications/Dialogs.tsx, SettingsDialogs.tsx, ActorSettingsEditors.tsx, item editors | Section selector native sizing/focus/footer (first increment); maximum prepared spells upstream formula examples and save boundary; audit settings and selection/confirmation workflows; distinguish Foundry core dialogs from Tidy applications. |
| P2.2 Commands | context-menu/builders.ts, FloatingContextMenu.tsx | Compare upstream item, activity, effect, description, section, keyed-favorite and secondary actor menus; audit conditions and grouping, keyboard opening, stale authorization and focus. |
| P2.3 Interactions | features/drag-and-drop.ts, inventory-drag-api.test.ts, custom sections and favorites | Audit drop targets and stable identity, cross-document transfer and revision handling. Local section/favorite presentation is not an inventory mutation. |
| P2.4 Configuration | settings/store.ts, sheet-configuration.ts, persistence-scope.ts, ThemeSettingsEditor.tsx | Verify document/campaign/player isolation, tab and column order, header controls, world vs personal theme and portrait settings. |
| P2.5 Overlays | TooltipPortal.tsx, SheetWindow.tsx, window-escape.ts, TidyPersistentTab.tsx | Compare native tooltips, stack/focus restoration, inactive-tab portal lifecycle, clipping and resize. |
| P2.6 Extensions | ProjetoRpgTidyApi.ts, ExtensionBoundary.tsx | Existing tab/content/header registration; audit section, context menu, action and lifecycle extension contracts. Do not implement Foundry Svelte/Handlebars globals. |
| P2.7 Host | host-api.ts, FoundryBridgeAdapter.ts, README.md | Review actual VTT protocol/rules and callbacks per workflow before adding contracts. Missing host data or permissions must not become synthetic controls. |
| P2.8 Audit | Existing parity and regression suites | Compare remaining upstream files, inspect exports, state isolation, accessibility, dead code and deviations; runtime and visual checks remain separate. |

## Sequence

Start with supporting applications shared across sheets, then command and interaction contracts, configuration, overlay lifecycle and extensions. Integrate authoritative Host capabilities as each dependency becomes clear, then audit. Avoid group-specific work until the P1 handoff is clear.

## First increment

Upstream `src/applications/section-selector/SectionSelector.svelte`, `SectionSelectorApplication.svelte.ts` and `src/css/sheets/dialogs.css`: preserve the native section picker hierarchy and default 360 × 560 size, autofocus, current selection indicators and in-content controls. Retain the standalone modal frame and viewport bounds; calling sheet light/dark mode is inherited when launched from the shared row action. Section assignments remain scoped presentation preferences, not Foundry document flags or authoritative inventory changes. Full per-document accent inheritance, floating/resizable application management, and rendered parity are unverified/deferred. No distribution or VTT lockfile changes.

## P2.1b — maximum prepared spells

The exported formula editor follows `src/applications/max-prepared-spells-config/MaxPreparedSpellsConfig.svelte` and `MaxPreparedSpellsConfigFormApplication.svelte.ts` (500px wide, labeled field, example buttons and explicit save bar). The existing host contract exposes revisioned wizard spell selection, not arbitrary formula edits. Do not mount the editor until a caller supplies an authorized, revision-aware persistence callback. Example expressions must be host supplied: upstream `src/utils/formula.ts` uses Foundry roll-data paths and functions, which are not assumed valid for the VTT. The Foundry-specific formula help link is deliberately omitted. No local evaluation. Await save acknowledgement, retain rejected drafts, block repeat submissions and prevent saving against a changed current formula. Host integration remains open; no new intent or rules change.

## P2.1c — Header control configuration

`src/applications/settings/header-control-configuration/SheetHeaderControlConfig.svelte` and `src/components/table-quadrone/{TidyTable,TidyTableHeaderRow,TidyTableHeaderCell,TidyTableRow,TidyTableCell}.svelte`: native table selectors, menu-before-header column order, header preview and bulk move controls. The preview is inert rather than exposing no-op buttons. Explicit save/reset remains the scoped presentation preference boundary; unavailable control IDs are preserved from the latest stored configuration and cannot grant authorization. Mandatory host controls remain outside the configuration. Rendered equivalence and browser interaction are unverified.

## P2.1d — Tab configuration list interactions

Pinned upstream `src/applications/settings/tab-configuration/parts/{SortableListbox,TabConfigurationSortableListbox,SortableListboxSnippets}.svelte`: use the native FieldToggle, insertion-gap drop indicator and drag styling, stable row IDs, keyboard selection and Alt+Arrow reorder shortcuts. Retain independently focusable row labels and switches rather than placing interactive controls inside ARIA listbox options. Foundry viewer levels remain omitted; only host-authorized tabs supplied to the editor can be shown. Explicit save/reset remain unchanged. Browser drag and focus behavior unverified.

## P2.1e — Shared section/column/action configuration

Pinned `src/applications/settings/sheet-tab-options/SheetTabOptions.svelte` and `src/applications/settings/tab-configuration/parts/SortableListbox.svelte`: tab settings and table section/column/action settings now share the same React sortable list, insertion indicator, keyboard shortcuts and native visibility control. Unknown layout IDs are preserved when reordering known rows. Column/action ordering is a standalone presentation adapter; no rule mutation or permission changes. Browser behavior remains unverified.

## P2.1f — Choice dialogs and theme bundle workflows

Pinned `src/features/dialog/{ChooseOneDialog,ChooseMultipleDialog,TidyDialog}.svelte*` and `src/settings/editors/world-themes-settings-editor.svelte.ts`: native searchable choice dialogs, default-all multi-selection, partial selection, explicit confirmation and cancellation without mutation. Multi-theme imports and exports now use the shared selector. Imports allocate fresh scoped identities and never replace defaults; exports resolve selected IDs against the latest scoped records. Single-file import behavior retained. Foundry's imperative promise-based application manager is not recreated; React callers own dialog lifecycle. Single-choice component exported for later consumers. Runtime behavior unverified.

## P2.1g — Sheet theme applications and supporting application audit

Pinned `src/applications/settings/theme/SheetThemeSettings.svelte`, `parts/ImportButton.svelte`, `src/settings/editors/theme-settings-editor.svelte.ts` and `world-themes-settings-editor.svelte.ts`: restore per-sheet preset selection, file/drop import, single-choice selection for bundles and export of current explicit overrides. Import/preset changes are staged until explicit Save; stale reads are invalidated on edits, pane changes and unmount. No automatic world theme modification. Remaining supporting application deviations: Foundry folder/compendium/advanced theme filters and visibility levels are not simulated; actor trait/spell-source mutations depend on Host panels; prepared formula editing awaits a Host contract; general/default preferences and live theme presentation remain P2.4; window stack, resize, preview and focus restoration remain P2.5; document-specific confirmation workflows remain subject to P2.2/P2.7. This closes the initial supporting-application increment sequence, not an exhaustive visual or functional parity certification.

## P2.2a — Shared context-menu invocation and lifecycle

Pinned `src/context-menu/FloatingContextMenu.ts` and `src/css/sheets/components/floating-context-menu.css`: preserve fixed menu positioning and scrolling while adapting Foundry's global singleton to React portals. Keyboard-activated controls with zero pointer coordinates anchor to their invoking control; all-disabled menus receive focus; focus restoration requires a connected, visible invoking element; stale selections from removed or hidden/inert tab owners are blocked and closed. Regression coverage for pointer/keyboard anchoring. No claim that every row has a keyboard trigger; command-specific audit remains open. Host callbacks still own authorization and revisions.

## P2.2b — Description commands

Pinned `src/context-menu/tidy5e-descriptions-context-menu.ts`: shared edit/copy/copy-without-formatting command ordering and icons, native controls reused for character/NPC biographies and item descriptions. Plain-text NPC copy removes only emphasis syntax supported by its renderer. Clipboard is invoked synchronously during user activation; stale values and revoked edit callbacks are rejected. Item edit opens existing definition draft mode rather than inventing an independent mutation. Display-card publication is not exposed: no authorized description publication callback is present; private biographies must never be implicitly shared. Other document descriptions and row-level right-click bindings remain to be audited. Browser clipboard and visual behavior are unverified.

## P2.2c — Item commands

Pinned `src/context-menu/tidy5e-item-context-menu.ts`: restore common/action/customize/be-careful grouping, inspect/attunement/equipment/preparation ordering and icons; add inventory removal confirmation and wizard preparation draft command. Revalidate current row identity, visibility, current state and permission at invocation. Shared item rows support ContextMenu and Shift+F10 via the same right-click handler. Existing Host callbacks remain authoritative; the wizard draft still requires explicit revisioned save. Split-stack, identify, duplicate, recharge, scroll creation, chat-card publication and concentration mutations require supported Host capabilities and are not synthesized. Local section/pin and other item-surface integration remain open. Tests and rendered behavior unverified.

## P2.2d — Activity commands

Pinned `src/context-menu/tidy5e-activities-context-menu.ts`: separate configurable activity inspection/editing from Host-controlled execution, restore common/pins/be-careful groups, and suppress duplicate/delete commands in favorite contexts. Read-only item activity rows expose their supplied summary rather than a writable editor. Keyboard ContextMenu/Shift+F10 routes through the same menu; missing/duplicate IDs and stale definitions cannot execute commands. Facility orders remain non-configurable; existing dependency checks and confirmed removal are preserved. Favorite/pin builder entries require explicit callbacks: item sheets do not fabricate actor-relative activity IDs or pin state. Runtime and rendered equivalence remain unverified.

## P2.2e — Active effect commands

Pinned `src/context-menu/tidy5e-active-effect-context-menu.ts`: consolidate item definition effects into the shared command builder with upstream icons and grouping, read-only inspection and keyboard invocation. Resolve the parent/item and unique current effect snapshot before opening or mutating; recheck activity/rider/advancement dependencies and confirm deletion. Do not translate concentration into generic toggle/delete; source, concentration and favorite actions require explicit callbacks. Runtime actor effects/adjustments remain Host-owned; no synthetic effect mutation or favorite identities. Read-only inspection uses existing inline summaries. Tests added; runtime/rendered parity unverified.

## P2.2f — Section, favorite and pin commands

Pinned `src/context-menu/tidy5e-section-context-menu.ts`, `tidy5e-keyed-favorite-context-menu.ts` and `src/features/sections/SectionActions.ts`: shared section header menu and local custom-section reassignment across all matching stored assignments in that domain, including filtered rows. Favorite and pin menus resolve current command capabilities before invocation, expose separate inspect/use commands, and support keyboard invocation. Unpin uses existing favorite-backed state; it is not a document deletion. Independent tab pins, section creation/browse, default-section bulk assignment, skill/tool configuration and slot editing require later integration. Section layout keys are not migrated on rename. No Host rules or mutations added. Runtime and rendered parity unverified.

## P2.2g — Secondary actor and journal commands

Pinned `src/context-menu/tidy5e-group-context-menu.ts`, `tidy5e-encounter-context.menu.ts`, `tidy5e-vehicle-member-context-menu.ts`, `tidy5e-group-bastion-context-menu.ts`, `tidy5e-facility-context-menu.ts` and `tidy5e-journal-context-menu.ts`: native menu grouping, keyboard entry, menu-setting enforcement, current member/facility snapshot guards and passenger menu coverage. Journal duplication creates an explicitly saved private draft; existing revisioned remove/update and sharing confirmation remain. Group-bastion commands reuse authorized open and use callbacks; no new order semantics. Foundry HP formula rolls, group member section assignment, vehicle mountable/occupant management, bastion order completion/cancellation, facility occupant commands and legacy local journal parity remain unimplemented or host-dependent. Runtime/rendered parity unverified.

## P2.2h — Closing command audit

Pinned upstream context-menu inventory (18 files including FloatingContextMenu). P2.2a–g cover shared lifecycle, description, item, activity, effect, section/favorite and secondary actor commands. This closing increment retains original keyboard owner/target references, rejects replaced invocations within the same provider, stabilizes the fallback controller, and closes inactive section selectors. The audit is a source-level implementation checkpoint, not a claim of full native behavioral parity.

| Outstanding area | Disposition |
| --- | --- |
| Description chat cards, item splitting/identification/duplication/recharge/scrolls, live effects, concentration, prepared formula | P2.7 Host capability review; no inferred rules or authorization |
| Independent tab pins, section creation/browse, default-section assignment, skill/tool/slot configuration, legacy journal | P2.4/P2.7 presentation and host workflow audit |
| Encounter placeholder commands and HP formula, advanced vehicle/facility occupant assignments, bastion order completion/cancellation | P2.7 authoritative Host review; existing exposed callbacks remain available |
| Group skill roll, skill roll, world theme commands | Existing React surfaces retained; finer visual/behavioral verification pending |
| Foundry hook-based commands, runtime section commands and dynamic registration | P2.6 extension contracts |
| Portal stack, focus and clipping | P2.5 overlay lifecycle; runtime and visual testing still pending |

P2.2 initial increment sequence is complete. Next: P2.3 document interactions and drag-and-drop. Tests added, not executed; no dist/lockfile changes.

## P2.3a — Typed drag payloads and drop eligibility

Pinned `src/features/drag-and-drop/drag-and-drop.ts`: preserve upstream drag-zone feedback across descendant movement; only typed Tidy MIME payloads are accepted as document drops. Optional kind marker permits early routing in protected DataTransfer mode, with marker/payload agreement checked on drop. Legacy Tidy MIME producers remain supported; arbitrary text-only drags are no longer accepted. Bound opaque IDs and reject malformed identities without normalization. Compendium drags advertise copy, existing document drags move. Root container target checks apply during hover and drop; read-only nested projections cannot advertise acceptance, and stale same-container transfers are rejected. Separate `application/x-projeto-rpg-inventory` producers are unchanged: their revision, transfer and permission semantics need a Host contract audit before integration. Kind markers and identity validation are not authorization; Host remains authoritative. Browser/runtime checks deferred.

## P2.3b — Host inventory transfer source contract

Host reference `MOTHblank/projeto_rpg@cfba0db816b1e84a56cacc2c270bc4dc734cc902`: `src/renderer/src/components/container-drag.ts`, `ContainerManager.tsx`, `ContainerInspector.tsx`, `src/main/session/containers.ts`. Pinned upstream `src/features/drag-and-drop/drag-and-drop.ts` and native inventory row drag interactions. Keep the distinct inventory MIME, 64-character identity bound, explicit root location and full-stack quantity. Revalidate current source row, permissions, combat/form, equipped/attuned/pact state before writing. Adapter rejects malformed transfer quantities/locations before dispatch; the Host still validates ownership, source membership, capacity, containment and atomic transfer against expected quantity. Protocol 109 does not expose a separate container revision; do not invent one. Export wire helpers for future native recipient integration; standalone container sheet cannot infer character/source IDs from its opaque display key. Host manager remains the mounted transfer recipient; no host code or locked package snapshot changed. Runtime/browser behavior unverified.

## P2.3c — Custom section interactions

Pinned upstream `src/sheets/quadrone/shared/InventoryTable.svelte`, `src/components/table-quadrone/TidyItemTable.svelte`, `src/sheets/quadrone/Tidy5eCharacterSheetQuadrone.svelte.ts` document-drop routing. The existing section picker button doubles as a distinct local drag handle for current item/spell/feature/attack assignments. Existing custom headers accept same-domain drops, and an explicit action-bar target restores the original derived section. A mounted table controller, scoped preference key, live source element and expected assignment are required. Compare-and-set persistence prevents overwriting a changed assignment; the picker uses the same guard. No inventory MIME, Host mutation, feature advancement origin reassignment or guessed default-section classification. Spell assignment continues to group all rows sharing its existing spell ID. Creating new sections still uses the picker; drag to an empty/nonexistent section is unsupported. Runtime/browser verification remains pending.

## P2.3d — Favorite and pin ordering

Pinned upstream `src/sheets/quadrone/actor/tabs/SidebarTabFavorites.svelte`, `src/sheets/quadrone/shared/SheetPins.svelte`, `src/features/sheet-pins/SheetPinsProvider.ts` and `Tidy5eCharacterSheetQuadrone.svelte.ts` favorite drop routing. Both React surfaces now use the same mounted-surface reorder controller with distinct MIME types, scope/connected-source/visible-order/full-order snapshots, native row feedback and current-neighbor keyboard/menu movement. Hidden and unavailable persisted favorites are retained; no cross-surface or cross-sheet drops. Pin reorder changes the shared favorite order (and therefore other tabs/sidebar), not independent Foundry tab flags. No membership additions from arbitrary document drags, no aliases or resource-type editing, no Host mutations. Tests added; runtime/browser parity unverified.

## P2.3e — Activity and advancement definition ordering

Pinned upstream `src/components/table-quadrone/TidyActivityTableRow.svelte`, `TidyAdvancementTableRow.svelte`, `src/sheets/quadrone/item/tabs/ItemActivitiesTab.svelte`, `ItemAdvancementTab.svelte`: native row drag affordances adapted to the existing draft patch boundary. Distinct MIME types, connected source, document/subtype and full definition snapshot checks; row insertion feedback, context commands and Alt+Arrow ordering. Facility orders retain fixed slots, advancements reorder only within a known level, all identity references and non-target slots remain intact. Reordering disabled during active definition editors or executable activity controls. No direct Host mutation, level changes, forward/rider rewrites, inferred UUIDs or journal ordering; actual persistence follows the supplied definition-save callback. Runtime and rendered parity unverified.

## P2.3f — Secondary actor assignment drops

Pinned upstream `src/sheets/quadrone/Tidy5eVehicleSheetQuadrone.svelte.ts` (`_onDragStart`, `_onDropActor`), `Tidy5eGroupSheetQuadrone.svelte.ts`, `Tidy5eEncounterSheetQuadrone.svelte.ts`. Vehicle crew/passenger sections accept a distinct local same-vehicle occupant drag, including empty destinations, only while the GM's crew tab is active and a Host role-switch callback is supplied. Validate unique member, unchanged full occupant snapshot, vehicle identity, connected visible source and opposite role before invoking the callback. An explicit role-switch button provides keyboard access without context menus. No local capacity, station assignment, creature/UUID conversion, external actor intake, group/encounter membership or bastion occupant mutation inferred. VTT `MOTHblank/projeto_rpg@cfba0db816b1e84a56cacc2c270bc4dc734cc902` currently uses a revisioned vehicle details form and does not provide `onSwitchMemberRole`; the drop feature remains opt-in until P2.7 Host wiring. No Host source, lockfile or distribution changes. Runtime/browser verification deferred.

## P2.3g — Drag feedback and cancellation lifecycle

Pinned upstream `src/features/drag-and-drop/drag-and-drop.ts` dropzone attachment: share a single lazily subscribed native cancellation listener across React reorder, section assignment, vehicle and container surfaces. Capture dragend, new dragstart, Escape, window blur and hidden-document transitions; defer capture-phase drop cleanup until synchronous recipient handlers finish, even when bubbling is stopped. Scope/eligibility changes and source unmount invalidate local snapshots; descendant transitions preserve hover, while canceled/foreign drops remove it. Generic typed dragover stops propagation only after accepting the target and ignores already handled events. No transfer or rule semantics changed. Browser behavior unverified; tests cover listener ordering and teardown.

## P2.3h — Closing interaction audit

Pinned upstream `src/applications/settings/tab-configuration/parts/SortableListbox.svelte`, `src/sheets/quadrone/Tidy5eMultiActorSheetQuadroneBase.svelte.ts`, `src/features/drag-and-drop/drag-and-drop.ts`: close the remaining settings-list drag gap with a dedicated MIME, unique identity and unchanged-order guards, shared cancellation, descendant tracking and no-op rejection. Favorite/definition targets decline already handled events. This is a source-level completion of the eight planned increments, not a full behavioral parity claim.

| Outstanding interaction | Disposition |
| --- | --- |
| Host inventory recipient integration, cross-document transfers, external compendium or actor intake | P2.7 explicit source/recipient and revision contract |
| Independent tab pins, alias and resource selection, section creation/empty targets | P2.4 preferences and P2.7 capability review |
| Drag-to-add favorites, group/encounter membership and ordering, facility occupant and station assignment | P2.7 Host validation; no synthetic mutations |
| Cross-level advancement changes, feature origin reassignment, journal sorting | Host definition semantics and authorization review |
| Extension drop registrations and lifecycle | P2.6 extension contracts |
| Native drag rendering, focus and browser behavior | Runtime/visual regression phase |

No VTT, dist or lockfile changes. Tests added, not executed. Next P2.4 advanced configuration and preferences.

## P2.4a — Configuration inventory and preference boundaries

Pinned `src/settings/settings.svelte.ts`, `src/settings/settings-data-models.ts`, `src/settings/editors/default-sheet-preferences-settings-editor.svelte.ts`: registry comparison and local persistence hardening. The store now validates writes as well as loads, clones accepted drafts and default containers, and suppresses no-op notifications. Campaign profile import/export is restricted to the existing protocol 117 visual allowlist; incomplete or invalid profiles are rejected atomically. The upstream world/client/user scopes are not equivalent to Host permissions; scoped campaign/player local storage remains the presentation boundary. No implicit world setting writes, permission changes or migration of unscoped records.

| P2.4 increment | Scope |
| --- | --- |
| a | Registry inventory and persistence boundaries |
| b | Default sheet preferences, tab/header inheritance and reset |
| c | Global/custom sections and table organization |
| d | Actions, inline activities and advanced presentation options |
| e | Sheet pins and per-tab presentation preferences |
| f | Theme settings and embedded appearance |
| g | Host-owned special traits, spell source and homebrew configuration contracts |
| h | Closing settings parity audit |

Upstream `notifications`, migration tally, Foundry core sheet-class defaults, security/identification, scroll flags, roll visibility, homebrew and advanced filters must not be reproduced as local authority. Default death save roll semantics differ (Foundry visibility vs React roll mode); performance mode uses a numeric local adapter rather than Foundry's debug flag. World themes use the separate scoped theme engine. Remaining default and live consumer differences are assigned to b–h. No default behavior changed in this increment. Runtime verification pending.

## P2.4b — Default preferences, inheritance and reset

Pinned upstream `src/settings/editors/sheet-tabs-configuration-settings-editor.svelte.ts`, `shared/tab-configuration-functions.ts`, `world-header-control-configuration-settings-editor.svelte.ts`: empty document tab maps now inherit subtype defaults; new registered tabs append after configured order. Tab/header resets stage inherited defaults until explicit save; Undo reloads the current saved state. Compare the target and inherited preference snapshot before saving to reject stale editors. Reset removes only the target override, normal save preserves unavailable IDs, no-op saves avoid unnecessary overrides. The subtype defaults are player/campaign-local; Foundry core sheet-class selection, ownership/visibility levels and per-tab sidebar expansion editing are not implemented here. No Host mutation or migration of unscoped state; browser verification pending.

## P2.4c — Global custom sections and visibility

Pinned `src/features/sections/SheetSections.ts`, `CharacterSheetSections.ts`, `SectionVisibility.ts`, `src/applications/section-selector/SectionSelectorApplication.svelte.ts`, `src/applications/settings/sheet-tab-options/SheetTabOptions.svelte`. Add local campaign/player global section definitions editor with explicit save, reload/undo and stale snapshot rejection. Section picker includes global names; character inventory, features and spellbook append configured empty sections after normal filtering only when no search/category filter is active. Match upstream empty filter semantics and use existing domain-specific custom section keys and table layout visibility/order. No authoritative assignment, document creation, access changes or migration of existing assignments when editing/deleting definitions. Empty global sections on other surfaces and bulk table organization remain pending; runtime/browser verification deferred.

## P2.4d — Advanced action presentation preferences

Pinned `src/settings/settings.svelte.ts`, `src/settings/tab-options/CharacterSheetTabOptions.ts`, `src/sheets/quadrone/actor/tabs/CharacterSheetTab.svelte`, `src/components/table-quadrone/TidyItemSummary.svelte`. Wire the minute-or-longer casting filter to canonical Host casting-time labels only (unknown and mixed labels remain included); set its new-store default to upstream true, without migrating stored false values. Automatic usable inventory inclusion now respects its setting; no Host explicit inclusion flag, so disabled means no automatically included inventory rows, not removal of ownership or spells/attacks. Inline activity panels honor top/bottom placement relative to expanded descriptions with stable keyed React children. General reset is restricted to displayed settings and confirmed, preserving scoped tabs/headers/sections and non-general settings. Active-effect-based spell inclusion, per-document action inclusion overrides, origin/action organization and unknown casting times require further metadata/contract work. Tests added, not executed; browser behavior unverified. No VTT, dist or lockfile changes.

## P2.4e — Independent tab pin preferences

Pinned `src/features/sheet-pins/SheetPinsProvider.ts`, `src/sheets/quadrone/shared/SheetPins.svelte`: persist explicit tab pin lists in the scoped settings store, with missing overrides inheriting legacy favorites and explicit empty lists remaining empty. Add a local membership/alias/counter editor and return-to-inheritance control. Tab pin removal and reordering no longer alter sidebar favorites. Resolve current Host candidates, reject ambiguous non-spell identities, retain unavailable stored IDs and use only reported quantities/charge balances; aliases do not modify document names. Counter selections are display-only, no rule or resource mutation. Activity-specific identities, spell-slot resource routing, per-document Foundry flags and sidebar-specific layout enhancements remain deferred. Tests added, not executed; runtime/browser behavior unverified. No VTT, dist or lockfile changes.

## P2.4f — Embedded appearance inheritance

Pinned `src/theme/theme.ts`, `src/theme/theme-styles-provider.ts`, `src/applications/settings/theme/SheetThemeSettings.svelte`: honor `applyThemeToEmbeddedDocuments` reactively and resolve explicitly supplied same-scope parent world theme plus its saved override before the child override. Item/container sheets accept optional `themeParent` metadata; settings preview uses the same resolver. Each rendered item/container gets its own CSS selector and declaration lifecycle to prevent shared definition IDs from overwriting another instance's inherited appearance. Reject direct self-parent; legacy parentId only inherits raw overrides. No automatic ownership inference, parent-chain recursion or cross-campaign theme lookup. VTT must provide confirmed parent metadata during P2.7; no Host source changes. Tests added, not executed; runtime/browser verification pending.

## P2.4g — Actor setting transactions and homebrew boundaries

Pinned `src/settings/editors/{special-traits,spell-source-item-assignments,homebrew}-settings-editor.svelte.ts`; VTT `MOTHblank/projeto_rpg@cfba0db816b1e84a56cacc2c270bc4dc734cc902` `src/main/session/spell-class-sources.ts`, `banked-inspiration.ts`, `src/renderer/src/components/BankedInspirationSettings.tsx`. Stage one spell source change at a time, explicit Save/Undo, validate current row and explicit class choices plus expected source before dispatch, and wait for the authoritative projection after acknowledgment. Clear stale sources only through the Host. Guard banked inspiration source/counter actions against stale render scope, source and reported balance, duplicate resource IDs, and rejected promises. Homebrew presentation preference has staged save/reset/undo; rules and special trait source fields remain Host-owned. No bulk atomic spell assignment endpoint or revisioned banked source/configure intent exists; cross-client banked source conflicts remain a Host limitation. Derived traits are not saved back to source values. Tests added, not executed. No VTT, dist or lockfile changes.

## P2.4h — Closing settings audit

Pinned upstream `src/settings/editors/default-sheet-preferences-settings-editor.svelte.ts`, `src/settings/settings.svelte.ts`: shared sidebar preference transaction for both character settings entry points, explicit staged reset/undo, stale baseline rejection, no-op suppression, unavailable registrations retained on ordinary saves, and selected tab reconciled atomically. Reset removes the character override only. All eight planned P2.4 increments have an initial implementation; this is not a claim of full behavioral or visual parity.

| Outstanding settings | Disposition |
| --- | --- |
| Foundry sheet-class registration, ownership/visibility level, group security, item identification, scroll flags, death save visibility | Host capability review P2.7; no local rules authority |
| Effect-based action inclusion, origin/action organization, explicit usable-item inclusion, unknown casting metadata | P2.7 Host projections |
| Activity pin IDs, spell slot/resource counters, embedded parent metadata | P2.7 Host integration |
| Per-tab sidebar expansion editor, other sheet empty-section targets, bulk section operations | P2.8 parity review; existing local toggle and supported tabs remain |
| Advanced Foundry filter expressions, multi-level parent themes | P2.8 review; no evaluation of Foundry expressions |
| Bulk spell source transactions, revisioned banked source/configure, special-trait source/bonus edits | Host-owned P2.7 contracts |
| Reference tooltip setting consumers and focus | P2.5 |
| Runtime, accessibility, visual checks and cross-client persistence | Final runtime verification |

No VTT, dist or lockfile changes. Regression coverage added, not executed. Next P2.5 tooltips, overlays and focus.

## P2.5a — Tooltip ownership and retained-tab lifecycle

Pinned upstream `src/tooltips/Tooltip.ts` and `src/css/sheets/tooltips.css`: adapt the single Foundry tooltip manager to a shared standalone ownership contract. A new trigger supersedes both pending and visible tooltips, and stale cleanup cannot release the successor. Guard activation and reposition against detached, hidden, inert and unrendered anchors; cancel on retained-tab Activity cleanup, disabled state, window blur and hidden document. Retain viewport clamping, existing non-interactive portal behavior, focused Escape handling and context-menu priority; use the upstream Quadrone class. Add regression coverage for ownership, anchor guards and positioning.

| P2.5 increment | Scope |
| --- | --- |
| a | Tooltip ownership and retained-tab lifecycle |
| b | Reference tooltip setting consumers and native content |
| c | Overlay stack and Escape routing |
| d | Dialog focus restoration and inactive-tab popup boundaries |
| e | Clipping, resize and overlay theme inheritance |
| f | Closing overlay and accessibility audit |

Standalone React ownership is not the Foundry tooltip service; arbitrary UUID lookup, interactive tooltip behavior, nested control description association and per-instance theme inheritance remain open. Tests added, not executed; browser behavior and visual parity unverified. No VTT, dist or lockfile changes.

## P2.5b — Favorite reference tooltips

Pinned `src/sheets/quadrone/Tidy5eCharacterSheetQuadrone.svelte.ts` (`_prepareFavorites`), `src/sheets/quadrone/actor/character-parts/favorites/FavoriteEffect.svelte`, `src/tooltips/Tooltip.ts`, and `src/css/sheets/tooltips.css`: respect the scoped Favorite reference preference for current Host-provided spell, feature and active-effect descriptions. Keep the native favorite action button, associate the visible overlay with that button, and fall back to its original title when the preference is off or the description is blank/missing. No wrapper that changes favorite row sizing, no HTML interpretation or UUID lookup, and no change to inspection, roll, or edit permissions.

The VTT integration at `cfba0db816b1e84a56cacc2c270bc4dc734cc902` already projects these descriptions; no changes in the VTT. Condition, creature type, skill, tool, weapon mastery, item property, and other favorite reference content still require authorized Host projections. The current names, rules details and document links are not inferred from Foundry identifiers. No distribution or lockfile changes.

Validation: typecheck and build pass after repairing a pre-existing JSX typo and adding an explicit type for the global-section test fixture. Targeted reference/lifecycle tests pass; the full suite retains the same seven unrelated failures reproduced on the baseline after the JSX fix. A standalone Chromium smoke test verified focus, hover, Escape, the button's description association, preference-off cleanup, and unchanged click behavior. VTT rendering and visual equivalence are not verified. Next: P2.5c overlay stack and Escape routing.

## P2.5c — Shared overlay Escape routing

Pinned `src/applications/DocumentSheetDialog.svelte.ts`, `src/context-menu/FloatingContextMenu.ts` and `src/tooltips/Tooltip.ts`: Foundry delegates dismissal to its ApplicationV2, context-menu and tooltip services. Standalone React now uses one Escape router per window, with menu, focused tooltip and visible sheet in decreasing priority. Equal-z-index standalone modals follow document paint order rather than stale focus; without a modal, only the targeted floating sheet is eligible. Native modal dialogs remain browser-owned. Editors and Host controls retain first refusal; held keys, IME composition and disconnected/hidden owners do not close multiple layers.

Typecheck, build and focused tests pass. Standalone Chromium exercised nested dismissal, context-menu focus restoration, native dialogs, inline editors and Host-owned controls. The full suite still has the same seven baseline failures. This does not replace the Host window manager, change theme/resize behavior, or implement general modal focus restoration (P2.5d–e). No VTT, distribution or lockfile changes.

## P2.5d — Modal focus restoration and retained-tab popup boundaries

Pinned `src/applications/DocumentSheetDialog.svelte.ts`: standalone modal sheets focus their frame on entry unless a child already holds focus, then restore the live opener after dismissal without displacing a newer modal, a native dialog or a focused Host control. Sheet settings now use that shared path. Host-managed floating windows are unchanged. Nested retained tabs inherit their parent's visibility; Inventory's compendium drawer and the Spellbook/Actions casting forms close on deactivation instead of reappearing with stale state. Persistent filters and ordinary tab state are unaffected.

Typecheck, build and focused regression tests pass. Standalone Chromium verified initial and explicit child focus, nested Escape and opener restoration under React Strict Mode, and portaled content below nested retained tabs. The full suite retains seven baseline failures. General Tab containment, assistive-technology and live VTT validation remain separate; no Host, distribution or lockfile changes.

## P2.5e — Viewport bounds, clipping and portal themes

Pinned `src/css/sheets/tooltips.css`, `src/css/sheets/components/floating-context-menu.css` and `src/theme/theme-styles-provider.ts`: body portals retain Quadrone dimensions and styling while respecting the visible viewport, including viewport offsets. Tooltips dismiss when their anchor exits a clipped scrollport; long menus remain scrollable and their normal minimum width yields only on narrow viewports. Portals inherit the source sheet's resolved color tokens without duplicating selector IDs or copying background images, and respond to live accent updates. Explicit light/dark requests retain precedence. Resize and movement of Host-managed windows remain the Host's responsibility.

Typecheck and build pass. Chromium verified independent sheet accents, live theme updates, clipping inside a scrollport and menu bounds/scrollability after resize. Unit coverage includes visual viewport offsets and token filtering; pinch zoom and live VTT visuals were not exercised. The full suite has the same seven baseline failures. No Host, distribution or lockfile changes.

## P2.5f — Closing overlay accessibility audit

Pinned `src/applications/DocumentSheetDialog.svelte.ts`, `src/tooltips/Tooltip.ts`, and `src/css/sheets/tooltips.css`: standalone modals own Tab boundaries without replacing ordinary browser tab order, native modal handling or Host floating-window behavior. Hidden, inert and disabled targets are excluded, and only the top visible standalone modal can wrap focus. Favorites expose the current plain-text reference on the actual action button before the visual hover/focus delay. The read-only group HP, container capacity and vehicle crew summaries also have a keyboard trigger.

Typecheck and build pass. Chromium verified forward/backward wrapping, skipped disabled/hidden controls, stable Favorites text in the accessibility tree before and after tooltip dismissal, the keyboard-only static summary, and opener restoration. The full suite still reports the same seven baseline failures. P2.5's first implementation is complete; this audit is not an accessibility certification or visual equivalence claim.

| Remaining overlay follow-up | Disposition |
| --- | --- |
| Reference kinds the VTT does not currently project, including conditions, creature types, and mastery/property references | P2.7 Host provenance and permissions; no synthetic rule content |
| Composite tooltip controls not yet described on the precise focused element, touch/hover persistence, and embedded/native window interaction | P2.8 live usability and assistive-technology review; passive overlays still allow pointer click-through |
| Actual Host floating-window stacking/resizing and real VTT visual parity | P2.7/P2.8 integration and runtime checks; do not replace the host window manager |

No VTT, distribution or lockfile changes. Next: P2.6 extension contracts.

## P2.6a — Live extension registration and disposal

Pinned `src/api/Tidy5eSheetsApi.ts`, `src/runtime/tab/TabManager.ts`, `src/runtime/content/CustomContentManager.ts`, and `src/runtime/header-controls/HeaderControlsRuntime.ts`. Mounted React sheets and settings subscribe to the registry of their own API instance. Tab, character-content and header registrations return a disposer; duplicate IDs do not override existing entries, stale disposers cannot remove replacements, and snapshot reads remain defensive. An unloaded active tab falls back to a valid tab; open settings add/remove registrations without discarding the order and visibility draft for surviving rows. Authorization, reserved tab IDs and extension error handling retain their existing boundaries.

Chromium verified dynamic registration and removal across two separately scoped API instances, a mounted sheet and open settings. Build and typecheck passed; the full suite retains the same seven baseline failures. No VTT, distribution or lockfile changes. The Host baseline is `MOTHblank/projeto_rpg@cfba0db816b1e84a56cacc2c270bc4dc734cc902` on `feat/tidy-host-integration`; its pinned package must be refreshed separately to exercise this code in the live VTT.

| Next P2.6 increments | Scope |
| --- | --- |
| b | Typed registration for section header commands on known React surfaces |
| c | Context-menu and row-action contributions with live visibility/identity checks |
| d | Extension lifecycle, drag-and-drop boundaries, documentation and audit |

Foundry Hooks, automatic overriding of built-ins, Svelte/Handlebars registration and direct Host rule mutations are not simulated.

## P2.6b — Section header command extensions

Pinned `src/features/sections/SectionActions.ts`, `src/runtime/ActorItemRuntime.ts` and `src/context-menu/tidy5e-section-context-menu.ts`. The React API adds disposable section commands to the existing Characters' Actions, Inventory, Spellbook and Features table menus, after the native commands. Extensions receive frozen metadata for the current section, not document instances, row data or a Host dispatcher. Commands require edit access by default. Explicitly read-only commands remain subject to live visibility/predicate checks. Invocation revalidates the active surface, same API/document/tab/section, registration identity, edit access and predicates; disposal/re-registration invalidates stale menu items.

Typecheck and build pass; the full suite retains the same seven baseline failures. Chromium verified native and extension commands coexist, read-only commands remain usable, already-open edit actions cannot execute after permission revocation, and menus close when the tab deactivates. No Host contracts or generated output changed. Container and secondary-sheet section extensions and other command surfaces remain outside this increment.

## P2.6c — Row action and context-menu extensions

Pinned `src/runtime/table-row-actions/RowActionRuntimeBase.ts` and `src/context-menu/tidy5e-item-context-menu.ts`. The React port adds disposable row extensions for the character inventory and spellbook tables, including their reuse on Actions. A command may appear in the existing action column or the row menu, after native controls. The same eligible inline list determines column width and actual rendering. Context contains a frozen summary and source-qualified spell-row identity, not an item record or a Host dispatcher. Clicks re-check the live API, current row and section, projection identity, permission, registration and predicates; read-only, inline and menu-only behavior remain distinct.

Typecheck and build pass. A Chromium inventory-table fixture verified the real inline and menu surfaces and rejected a stale action after edit permission changed. Focused tests cover spell source identity, placements and stale disposal/re-registration. The full suite retains seven baseline failures. Extensions for other row kinds and user ordering of plugin actions remain outside this increment. No Host or generated output changes.

## P2.6d — Visibility lifecycle and drag boundary audit

Pinned `src/api/tab/CustomTabBase.ts`, `src/runtime/tab/TabManager.ts`, and `src/runtime/content/CustomContentManager.ts`. Registered React views can now start an `onVisible` effect with an abort signal and optional disposer, without receiving document handles or the dispatcher. Hiding a retained tab, unmounting content, or replacing a registration aborts that visibility lifetime. A late disposer is run once for its old lifetime, not carried over to the replacement. Render, setup and cleanup failures stay local to the extension.

Audited standalone drag routing against the VTT's `feat/tidy-host-integration` branch at `cfba0db816b1e84a56cacc2c270bc4dc734cc902`. Local section/favorite reorder drags stay distinct from Host inventory/container/vehicle transfers. Those transfers are handled by the Host's typed intents and authoritative session code; there is no generic plugin-accepted drop or permission override. Do not register an arbitrary MIME handler as a substitute. Fixed drag cancellation cleanup so a detached observer cannot reset a later drag.

Build and typecheck pass. Chromium verified visibility entry, inactive retained-tab cleanup, same-ID replacement, and disposal on a mounted sheet. Focused tests cover late async cleanup and drag observer disposal. The prior drag lifecycle failure now passes; six unrelated baseline failures remain. The P2.6 first pass closes here; remaining gaps are broader row/section targets and custom drop authorization if the Host designs such a capability. No Host, distribution or lockfile changes. Next: P2.7 Host API integration.

## P2.7a — Revisioned Host vehicle role switches

Pinned upstream `src/sheets/quadrone/Tidy5eVehicleSheetQuadrone.svelte.ts` (crew/passenger workflow). Host `MOTHblank/projeto_rpg@f5b18734dcf1d1c151e1cdfa7fc54e3554e058b4` on `feat/tidy-host-integration` now supplies `onSwitchMemberRole` to Tidy. It resolves the visible occupant against the latest Host projection, requires a GM and the same vehicle revision, then submits the existing `vehicle.update` intent while preserving every other occupant and field. Host session code owns capacity, trip membership and revision validation. No new protocol, local mutation, or inferred station changes.

Host focused tests and lint for the touched files pass. Chromium verified that the VTT's currently pinned Tidy bundle reaches the callback through the GM's context menu and omits the command for players. The newer drag/keyboard switches use the same callback after a package refresh. Host web typecheck exposed stale group types with the existing lockfile and passed against a locally rebuilt Tidy package. The dependency pin was not changed in this increment.

| Next P2.7 increments | Scope |
| --- | --- |
| b | Build and consume the current Tidy distribution on the Host branch, verify and pin the revision |
| c | Wire explicit embedded appearance metadata and other already-authoritative Host projections |
| d | Capabilities/provenance audit for uncovered commands and reference kinds; add only real Host contracts |

## P2.7b — Rebuild and pin the actual Host package

Tidy `953e546843ac89236055059e3f24f87ee9fee6ca` regenerates the tracked React JavaScript, styles, source map, and declarations from the P2.7a source checkpoint. Host `MOTHblank/projeto_rpg@f20f8011315554a79cdec0a6539dfdce8209bff8` consumes exactly that revision on `feat/tidy-host-integration`. The package manifest still targets Tidy main; only the lockfile's Tidy revision and matching archive integrity changed. Verified the downloaded and installed files match the local build, not a local workspace override.

Frozen installation, full Host typecheck, focused group/vehicle tests, and Electron compilation all pass. The stale group-type errors seen with the previous pin are resolved. The packaged Electron app and multiplayer workflows have not been driven end-to-end. No release or protocol changes.

## P2.7c — Explicit embedded theme provenance

Pinned `src/theme/theme.ts` and `src/theme/theme-styles-provider.ts` (embedded sheet appearance). Host `MOTHblank/projeto_rpg@1b4cc282f77da4a2393cdff6db94ea47ffb6e520` on `feat/tidy-host-integration` supplies the projected character or NPC-token identity for root inventory items and containers. Nested containers and contained items use the confirmed immediate container instance, with separate character/NPC key namespaces. Missing, duplicate or cyclic containment does not supply a parent. The existing campaign/viewer scope and inherit-theme preference still apply; independent sheets do not gain a synthetic parent. Tidy inherits the immediate parent's saved appearance, not a recursive theme chain. No permission, protocol or dependency changes.

Host typecheck, focused tests, lint on changed files, and Electron compilation pass. Chromium exercised actor-to-container and container-to-stored-item theme application using the actual Host inspector and pinned Tidy build. No full packaged-app end-to-end run was performed. Next: the remaining Host capability and reference-provenance audit.

## P2.7d — Inventory references and Host capability audit

Pinned upstream `src/sheets/quadrone/Tidy5eCharacterSheetQuadrone.svelte.ts` (`_prepareFavorites`) and `src/tooltips/Tooltip.ts`. Inventory Favorites now use the exact current instance's own description from the VTT inventory projection, and only when the Host supplies that item's inspection surface. Tidy does not search the catalog, fall back to a base definition, or restore text when the projection no longer supplies it. The reference remains plain text and follows the scoped Favorites preference.

Host baseline: `MOTHblank/projeto_rpg@1b4cc282f77da4a2393cdff6db94ea47ffb6e520`. Checked `src/main/character-sheet.ts`, `src/renderer/src/components/TidySheetHost.tsx`, `src/shared/protocol/intents.ts`, and the rules-engine condition/mastery sources.

| Surface | Verified Host boundary and next work |
| --- | --- |
| Item, feature, spell, effect reference | Current projection and inspection capability suffice. Conditions/masteries currently expose mechanics or IDs, not a supported per-reference prose projection; no Foundry UUID resolution or text synthesized from rules. Skill, creature type and property reference contracts remain open. |
| Preparation, spell-source, concentration, active effects | Keep the revisioned wizard selection and existing Host panels. Arbitrary prepared-formula edits are not supported by the selection intent. Do not treat the current banked-inspiration configure/source intents as revisioned transactions. |
| Item identification/splitting/duplication, drag-to-add, chat description cards | Current inventory quantity/transfer and text-chat intents are not substitutes for separate item identity, sharing or structured card contracts. No new command exposed on that basis. |
| Vehicle/containers, bastion orders | Crew role and embedded-theme provenance are wired. The Host has a revisioned `bastion.order` intent. The group-level facility and order callbacks still need wiring; see P2.8c for the verified character-level path. Do not infer station, order completion or capacity changes in the sheet. |
| Remaining Host data and app runtime | Action inclusion has no authoritative general override yet; richer activity pin/resource identities and end-to-end app validation remain open. |

Typecheck and build pass; focused tests and Chromium verified per-instance separation and removal of stale description text. The full suite retains six baseline failures. No VTT source or package pin change in this increment. The VTT retains the verified P2.7b bundle until the audit fixes are rebuilt and repinned. This closes the initial P2.7 audit sequence, not all outstanding Host workflows. Next: P2.8 regression, live integration and gap reconciliation.

## P2.8a — Baseline regression recovery

Fixed a real group XP edit bug: the presentation validator now recognizes nonnegative decimal digits at the current revision, including zero, while rejecting nondecimal and unsafe values. The character modal also uses the same focus entry, Tab containment, and opener restoration as the other standalone sheets. Floating sheets remain Host-managed.

Reconciled the five stale test expectations with current behavior, retaining the actual guard checks: effect identity is delegated to the tested snapshot helper; container drop scope checks use the live container; sidebar defaults and save guards reflect the scoped preferences; item context-menu assertions check the pinned upstream groups and actual invocation. No test was skipped or marked expected to fail.

Tidy typecheck and build pass, and all 478 tests in 107 files pass. Chromium exercised the actual character modal's keyboard entry, wrap and restore, plus native sidebar settings dismissal on hide. This is not packaged VTT or multiplayer validation. Next: rebuild/repin the latest package and run the VTT integration smoke, then reconcile outstanding P2 gaps against the runnable app.

## P2.8b — Reproducible distribution and Host integration smoke

A clean rebuild reproduced the checked-in distribution at `e9253ef372a1d1ab3eee8a0e2068f9804b212583` byte-for-byte. The [Host integration branch](https://github.com/MOTHblank/projeto_rpg/commit/098c402e0f2f251c8e777409b059bf99f06c14eb) pins that archive (lockfile only, no package version or release), with a frozen install, matching installed JS/CSS/source map/types, full Host typecheck, 14 focused tests and a production Electron build.

Three Playwright tests passed in headless Electron: a GM hosted a table and a player joined and exchanged chat messages; a native Tidy item sheet applied healing and consumed the intended instance through the Host; and a GM renamed a group through the Tidy header and the Host accepted the revisioned update. The cloud test launcher substituted an empty advertised interface list only when the sandbox denied local network-interface discovery. Loopback transport, Electron IPC, session state and sheet rendering were real; LAN address discovery and physical Windows/visual review were not covered. Group XP validation is covered in Tidy; the Host does not expose XP editing through this group workflow.

Next: reconcile the remaining P2 differences against the pinned upstream and separate unfinished Host contracts from visual fidelity work.

## P2.8c — Final P2 audit and remaining port work

Compared the checked-in React package and Host integration with upstream `f4e01c7daae07fd1c2fd3b0f3bcf578914a75835`. React has entry points for all eight upstream document sheet types (character, NPC, item, container, group, encounter, vehicle and faction), plus a limited actor sheet for the VTT. An exported component or callback is not evidence that the Host wires it, and one smoke per workflow is not visual or behavioral equivalence. Source review did not find direct Foundry runtime globals in the React route; legacy public adapter setting methods are still unscoped and have no built-in callers. Don't remove these exported methods without a compatibility decision.

### Bastions: character workflow verified; group commands still open

Upstream `CharacterBastionTab.svelte` and `GroupBastionsTab.svelte` are distinct. The upstream group action bar and `tidy5e-group-bastion-context-menu.ts` expose facility inspection, use and cancellation, plus group turn actions. React `BastionTab` already dispatches to the real revisioned Host through the character sheet. `GroupBastionsTab` displays the projected orders and facilities, but `TidyGroupSheetHost` does not supply its optional facility/turn callbacks; owners can still open their character sheet and work there.

The [Host Bastion regression](https://github.com/MOTHblank/projeto_rpg/commit/bda4e21a68b2f21dbcc39905731ca940c0dc589f) exercised two Electron clients: the owner queued, canceled and requeued the order; the GM saw it on the group sheet; the GM recorded a manual outcome from the character sheet; the Host advanced seven days, cleared the order, and published its history and the cleared order to both clients. The test uses real Electron IPC, Host rules and loopback transport. LAN address enumeration and the visual native confirm prompt were isolated in the headless harness; no application behavior or package pin changed.

### Implementation and verification queue

| Priority | Remaining work | Acceptance boundary |
| --- | --- | --- |
| 1 · Group-level Bastion workflow | Add the upstream cancel command first. The nullable `bastion.order` already supports it; do not map “Execute” to “Cancel” or to advancing time. Facility inspection should use a Host-owned route for a specific record, not an inventory item. | Resolve the current group member, authorized character, bastion, unique facility and expected revision before dispatch. A successful cancel clears only that order with no payout or time advance. Verify revoked, stale, different-group and foreign-facility cases. |
| 2 · Other Host contracts | Arbitrary prepared-spell formulas, group XP editing, source-backed skill/tool/mastery/property references, action inclusion overrides, richer activity/resource identities, and selected item commands (identify, split, duplicate, structured sharing) remain absent or incomplete. | Introduce one authoritative workflow at a time. Persist through revision/permission checks; never substitute a local preference, guessed rules text or an unrelated existing intent. Group-wide Bastion turn and arbitrary progress/occupant edits are separate capabilities; avoid looping single-bastion turns and leaving partial updates. |
| 3 · Rendered and interaction parity | Compare actual GM and player windows for the eight sheet types, including narrow/normal sizes, light/dark and low-contrast themes. Cover retained tabs, tooltips at viewport edges, window stacking, keyboard menus, accessible trigger descriptions and full drag cancellation. | Record upstream/React captures at matched content and viewport; test keyboard and pointer with a real desktop app, not just CSS or snapshots. Keep missing Host data distinct from layout differences. |
| 4 · Extension breadth and migration cleanup | Extend commands to more row/section types only where they have stable keys and a supported Host callback. Audit obsolete exports and storage contracts instead of restoring Foundry document/global hooks. | Prove scope isolation and disposal/replacement, preserve consumer compatibility, and keep the distribution reproducible and Host pinned. |

Tidy typecheck and all 478 tests pass. The P2 audit is complete as a gap reconciliation for the runnable baseline; full Quadrone parity is not complete. There are no distribution changes, version bumps or releases in this increment.

## Follow-up 1a — Cancel Bastion orders from the group sheet

The order and facility row menus show **Cancelar ordem** only for a unique visible queued order with the Host's explicit cancellation capability. Pointer and keyboard commands revalidate the live row and selection before invoking the Host integration. The [Host branch](https://github.com/MOTHblank/projeto_rpg/commit/bd992a7c7b67ff0637b6cfafb5163d1ff8dd252c) rechecks the active campaign/viewer, current group membership, owner access, exact order and bastion revision, then uses the existing `bastion.order` with `order: null`. The Host still validates ownership and the bastion revision on write. No protocol change. This does not execute an order, advance a turn, or publish a reward. Facility inspection and group-turn semantics remain open.

Tidy typecheck/build and all 480 tests passed. The exact published-in-repository archive was installed with the frozen Host lockfile and matched the local distribution byte-for-byte. Two headless Electron tests passed on that pin: the owner canceled via the keyboard menu without changing the clock, history or purse, then the GM resolved a requeued order through the character sheet; the group rename regression also passed. LAN interface discovery and the native confirmation UI were isolated in the test harness. No release or package version change.
