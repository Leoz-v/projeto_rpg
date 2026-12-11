# Quadrone character sheet fidelity

Reference: [pinned upstream character sheet](https://github.com/kgar/foundry-vtt-tidy-5e-sheets/blob/f4e01c7daae07fd1c2fd3b0f3bcf578914a75835/src/sheets/quadrone/actor/CharacterSheet.svelte) and native table and quantity tracker styles at the same commit. The projeto_rpg integration branch is the runtime target. Compare matching character state and use Host-authoritative controls; do not extrapolate complete visual parity from source or invent unsupported mechanics.

## Pass 1: action workspace and inventory rows

Compared Actions, Inventory and Attributes in Electron using the Host's level-5 dwarf fighter fixture. The native table makes names a leading label beside the icon; the VTT's reset was centering them. Inventory quantity wrapped between its buttons, and the Host's full-width next-roll hint forced its own line, pinning the whole toolbar above an already short action list.

- Align names and subtitles next to the icon without changing row actions or columns.
- Keep the quantity readout and stepper on one line in both the table and fallback summary.
- Put the compact Host toolbar inside the Actions scroll region, keeping action filters above it and retaining the same target, roll mode, secret roll and optional controls.

On the 920px sheet used in the Electron fixture, the basic toolbar dropped from 106px to 58px; before/after screenshots verified leading labels and single-line quantities. Also checked frontend navigation/rendering at 742px. The Host regression exercises expanding an attack and changing an exact inventory quantity. No protocol or rules change.

## Next passes

1. **Narrow workspace and header hierarchy.** At 742px, the expanded sidebar still occupies about 276px and the Actions search field hardly fits. Compare pinned upstream sidebar and header breakpoint behavior; give search and labels usable room while preserving a deliberate per-tab sidebar choice. Recheck 740px and below, high zoom, keyboard tab navigation and long localized labels.
2. **Actions and spells organization.** Compare sections and row hierarchy per class/character, including prepared vs always-prepared/unprepared spell filters, on-turn attacks vs reactions, and a visibly identifiable selected target. Validate attacks/spells through real Host intents. Expose activation details only when the Host projection supports them.
3. **Attributes, editing and visual finish.** Compare portrait, vitals, traits and progression controls for martial and spellcaster fixtures in light/dark and play/edit modes and verify repeated updates do not lose focus or drafts. Keep VTT-specific controls where supported, but lay them out around the core Quadrone sheet rather than over it.

## Pass 2: narrow action filters and search

The open Foundry actor used the stock D&D 5e sheet, not Tidy, so it was not used as a Quadrone visual comparator. Instead this change follows pinned upstream `shared/ItemsActionBar.svelte` and `components/action-bar.css`: filters use full labels at regular widths and shorter labels when their action bar (not the application viewport) is below 30rem. The React buttons retain full spoken names, keyboard activation and pressed states. Search has a usable minimum width and controls can wrap at smaller widths without changing their order. Sidebar expansion remains the viewer's existing per-tab choice.

The VTT test opens a 742px character sheet with the sidebar left open; it checks the abbreviated label, search width, keyboard selection and the filtered attack. This does not yet cover the visual parity of the header or portraits.

### Live Foundry follow-up

After Tidy was enabled, the visible Foundry Quadrone character sheet at regular and compact widths confirmed the top identity/vitals grid and horizontal tabs. The installed sheet is a visual reference; code contracts still use the pinned commit. Comparing it with the VTT screenshots shows a concrete next header gap: the VTT supplies a default round mask, while the pinned upstream `src/theme/theme.ts` defaults to `transparent` and the Foundry reference showed rectangular artwork without a forced round crop. Match the default fallback, keep explicit portrait overrides, and test an actual portrait as well as the no-image placeholder. Do not treat user-selected theme colors, character data or different window sizes as regressions.

The [Host branch](https://github.com/MOTHblank/projeto_rpg/commit/df06eca5eb96e4b93a145b3700fa6a20fcb3e00e) pins the compact-controls build. A frozen install, byte-for-byte package comparison and headless Electron layout/keyboard regression passed. No protocol or release changes.

## Pass 3: source-driven portrait parity

| Pinned Svelte / Foundry source | React / Host source | What was lost or intentionally differs |
| --- | --- | --- |
| `src/theme/theme.ts`: `DEFAULT_PORTRAIT_SHAPE` is `transparent`; a per-document choice wins over the world theme and then the fallback. `src/css/sheets/header.css` masks only the round variant. | `src/projeto-rpg/ProjetoRpgTidyApi.ts` supplied `round` after `useTidyTheme` had already resolved explicit overrides. | The port changed the fallback, not the CSS. Restore `transparent` without writing or migrating any saved choice. |
| `src/sheets/quadrone/Tidy5eActorSheetQuadroneBase.svelte.ts`, `_preparePortrait`: Token mode chooses the token texture instead of actor artwork. | `src/projeto-rpg/TidyCharacterSheet.tsx` computed shape independently and `adapter.ts` always preferred the actor portrait, even with Token selected. | Pass the resolved shape to the adapter. Token mode now uses a single distinct linked image from the active map, or an unambiguous linked image if no token is on the active map. Competing images fall back to actor art instead of depending on record order. |
| `src/sheets/quadrone/actor/parts/ActorPortrait.svelte`: edits image or prototype-token settings according to source and random-art configuration, uses separate artwork viewing and pauses video when dead. | `TidyActorPortrait.tsx` implements viewing/edit mode and dead-video behavior. The VTT sheet opens by character ID, not a selected token document, and its portrait editor edits the character. | Keep existing Host-authoritative editing and the no-image placeholder. Don't simulate prototype-token/random-art selection or a token editor without an explicit Host route. |
| `src/sheets/quadrone/actor/character-parts/CharacterSubtitle.svelte`: optional creature type, secondary senses, antimagic indicator, theme-gated size/alignment and configuration-gated XP. | `TidyHeader.tsx` renders size, species, senses, alignment and per-class DC. `host-api.ts` lacks character creature type and an editable XP workflow; the Host rules engine species schema already has creature type. | Next: audit the subtitle projection before adding conditions. Carry canonical creature type from Host data when available, restore the basic-theme visibility conditions, and leave XP/antimagic hidden until their capability and data are verified. Don't infer creature type from the species name. |

Regression tests reproduced both portrait mismatches before the fix. Tidy typecheck/build and 481 tests passed. The VTT Electron check uses real imported actor and token PNGs and covers the no-art placeholder, default unmasked artwork, an explicit round choice restored on reopen, and switching to the linked Token artwork without mutating the saved actor portrait. The native picker itself is supplied a test file by the harness.

## Pass 4: subtitle context and visibility (source only)

Pinned `Tidy5eActorSheetQuadroneBase.svelte.ts` sorts walking first when nonzero, then other speeds by magnitude, and keeps a zero walking entry only for a character with no movement. `Tidy5eCharacterSheetQuadrone.svelte.ts` splits the first two movement modes into the header and leaves the rest in the full traits list. Its sense preparation places darkvision first and flags other senses as secondary. `CharacterSubtitle.svelte` also hides size and alignment in Basic Theme, keeps species and class, and adjusts the alignment breakpoint when extra movement modes exist.

The React header previously mapped the unsplit projection directly, displaying every speed (including zero walking alongside effective movement), labeling all senses as primary, and never receiving the resolved Basic Theme setting. `CharacterSubtitle.tsx` now applies those display rules, retaining the full speed list in `TidySidebar.tsx`. A speed is only interactive when the VTT supplied a derived breakdown; no dead inspection trigger is rendered. It still does not infer creature type, special movement, a hover flag, XP or antimagic that the Host has not projected.

Source render regressions cover movement and sense ordering, absent movement, Basic Theme, and availability of inspection. No distribution build, Host branch or VTT pin change.

## Pass 5: independent Spellbook filters (source only)

Pinned upstream `ItemFilterService.svelte.ts` composes the active predicates with AND; `components/buttons/FilterToggle.svelte` supports independent include/ignore and exclude/ignore choices. The React `SpellbookTab.tsx` used one exclusive filter enum, so selecting concentration discarded an existing prepared or ritual filter. The new Spellbook controls compose those choices: primary activation includes, secondary click or Shift+F10 excludes Ritual or Concentration, and Todas clears the selection. Prepared and Not Prepared share one explicit choice rather than forming a contradiction. The underlying grouping keeps class/grant identities and prepared state separate from eligibility to cast. Negative filters require an explicit negative fact; missing older-Host metadata is not evidence that a property is absent.

The adjacent Actions source is different: `CharacterSheetTab.svelte` and `Tidy5eCharacterSheetQuadrone.svelte.ts` switch the entire sheet between actor origin and action activation. React currently derives activation for spells from known casting-time labels while inventory and features retain type/origin sections. A full switch must use authoritative activation across inventory and features rather than guess from descriptions or treat a spell-only switch as equivalent. This pass does not change that organization or any casting intent.

Render and projection tests cover combined filters, source identity, excluding only known metadata and clearing active choices with legacy data. No distribution build or VTT pin change.

## Pass 6: Actions spell organization (source only)

Pinned upstream `CharacterSheetTab.svelte` changes organization from its footer and resets the tab scroll. `Tidy5eCharacterSheetQuadrone.svelte.ts` uses `createSheetTabOriginSections` for source/type tables or `getCharacterSheetTabActionSectionsQuadrone` for timing. In `features/actions/actions.svelte.ts`, direct custom sections take precedence and timing comes from the first Foundry activity, not from an item description.

React's `ActionsTab.tsx` only offered timing for spells, even though it already receives class and grant sections before grouping. Players can now switch those spell rows between casting time and origin from the Actions footer. Timing remains the default. This is a viewer preference scoped to player, campaign and character, not a shared actor mutation. Both organizations preserve custom assignments, long-cast and castability policy, and class/grant identity. Regrouping closes the active inline cast form instead of silently remounting a draft under another section.

On the Host branch, `src/main/character-sheet.ts` supplies `SpellPresentation.castingTime` from the compendium. Its inventory definition's `activation` is a carried/equipped/attuned condition (`packages/rules-engine/src/schemas/item.ts`), not an action cost. `ItemUseSchema` has effect duration but no timing. The descriptive feature rows lack a timing field; actual `featureUses` are separate modeled operations and their optional display text is not an authoritative join to those rows. Thus attacks, inventory and features retain their existing groups. Full mixed grouping, per-item inclusion overrides and Foundry's distinct handling of container members still need explicit contracts. No description parsing, distribution build or Host pin change.

## Pass 7: readable weapon and reaction-spell rows (source only)

Pinned `components/table-quadrone/TidyItemTable.svelte` separates image activation from name expansion and displays weapon mastery as a state indicator outside the name. React had the two click targets but labeled the image generically, gave an inline spell form the dice glyph, and buried mastery in the potentially truncated subtitle. The React name still expands details, while the icon explicitly names the Host roll or cast action. Spell casting reports the form's expanded state separately. The weapon mastery badge is backed by the existing derived property, and keyboard focus now shows the same action glyph as hover.

Pinned `sheets/quadrone/item/columns/ItemDamageFormulasColumn.svelte` stacks the first two damage formulas and offers a count that expands the complete profile. React concatenated everything into one fixed-width attack cell. The port now presents two entries with the remaining count and shows all typed damage lines on expansion. Damage inspection and rolling remain separate. `ItemTimeColumn.svelte` uses a short activation caption with the condition in its tooltip. The React port now does the same for explicit Host casting labels, keeps mixed or unknown timing literal, and makes timing available in the expanded summary. The adjacent `ItemSpellComponentsColumn.svelte` renders structured pills; React's contiguous-VSM regex missed the real Host's comma-separated metadata (`src/main/character-sheet.ts`). Both input shapes now produce individual pills without parsing unknown prose.

No Foundry activity IDs, item secrets, or automatic reaction execution are inferred. This change preserves the Host roll and cast callbacks and leaves the VTT package pin alone.

## Pass 8: HP presentation and safe editing (source only)

Pinned `sheets/quadrone/actor/parts/ActorHealthBar.svelte` presents current/effective maximum in one meter and temporary HP separately. Its `components/inputs/TextInputQuadrone.svelte` selects on focus and saves through the change event. React implemented save on both blur and Enter and tested dirtiness against the latest value, not the value that opened the editor. A live damage update could therefore turn an untouched field into an unintended heal when the user left it. The replacement records the initial field value, leaves the draft alone on refresh, skips untouched and already-matching values, rejects stale absolute edits, and lets an explicit signed delta act on the latest displayed value. A synchronous pending guard prevents Enter followed by blur from sending the same intent twice.

Current, maximum and temporary HP are distinguishable in play and edit mode. The overlay edits one chosen value at a time, leaving room for Apply and Close without having to fit two fields into the header. Only the GM sees the maximum adjustment gear. Temp values retain their separate control and are visible to read-only viewers. The rules and write routes are unchanged: `hp.change` still applies damage, healing or temporary HP, and the GM's maximum edit creates a removable Host adjustment. In particular a numeric reduction goes through damage, including temporary-HP absorption and effects; the sheet does not invent a direct-current-HP setter or a Foundry-style independent temp-max override.

Source tests cover display permissions, unchanged inputs across refreshes and stale absolute vs deliberate delta decisions. No VTT rebuild, pin, or live layout claim in this pass.

## Pass 9: narrow Attributes and keyboard order (source only)

Pinned `CharacterAttributesTab.svelte` has separate skills/tools and saves/traits columns. The native `components/tabs.css` names the tab itself as the query container; `sheet-tabs/character-attributes-tab.css` rearranges the same cards below 40rem and stacks them below 30rem. React applied a second named container to the padded content, so the breakpoint fired early, and let long roll labels compete with the modifier and configuration buttons. The bridge now queries the tab box and wraps long skills, tools and save labels only in the compact layout. Host-only pins also cannot force a 12rem minimum inside a narrower column.

Foundry's sidebar is fixed at 17.25rem, and the native Attributes preference defaults to closed. The standalone window can be narrower; below 36rem, an explicitly open Attributes sidebar gets a bounded scroll region above the cards instead of taking almost half the tab width. Wider layouts and the saved sidebar choice remain unchanged. This is a host-window adaptation, not a claim that the pinned Foundry sheet stacks its sidebar.

Pinned `SavingThrowsCard.svelte` uses alternating CSS `order` values to lay out the two halves. React copied the visual order but inherited the nonmatching keyboard order when the list stacks. The same visible sequence is now emitted directly in the DOM; concentration remains after the ability saves, and roll and inspection callbacks are unchanged. No distribution or Host pin change.

A Chromium fixture loaded the React Attributes and skills components directly from source. At an 850px viewport it stayed side by side; at 730px the cards stacked within the space left by the open sidebar. At 520px the floating layout moved the open sidebar above the cards and gave Attributes a 504px pane in the fixture. The original bridge failed the label-wrap assertion. Enter/Space toggled the open sidebar, and Tab traversed the save controls in visible order. This was a standalone source fixture rather than a VTT integration run.

## Pass 10: portrait death-save control and Host eligibility

Pinned `sheets/quadrone/actor/CharacterSheet.svelte` treats the skull as the portrait-tray toggle and the edit-mode cog as a separate Foundry configuration action. The React header reused the cog for the tray in edit mode and permanently forced the tray open at 0 HP, making the advertised Hide action ineffective. The port now uses a visible skull in both modes with disclosure semantics and keyboard focus. The tray opens automatically when downed, but closing it works; the next downing can reopen it. The dead styling follows the authoritative flag, including deaths without three failed rolls. The read-only tray can be opened without any write permission.

Pinned `DeathSavesOverlay.svelte` delegates the roll to the Foundry actor. The standalone Host uses `src/main/session/executor.ts` and `vitality.ts`: a dying actor in initiative is rolled at the start of their turn and a manual intent is rejected, while not-dying requests may resolve as generic d20 rolls. Unlike the VTT Actions panel, the portrait had only checked edit permission. It now offers a manual roll only for an editable, dying character outside initiative, and shows an explicit automatic/stable/dead/status label otherwise. A GM can adjust a non-dead downed actor or explicitly reset a count; the portrait no longer resets or revives someone through an ambiguous right-click. The Host retains the revival path, rules, and chat outcomes.

The upstream default death-save roll mode is not copied into the Host-owned dying workflow: the current Host engine chooses its authoritative mode and the executor does not forward a UI-declared mode to that workflow. The standalone renderer does not pretend it can override this rule.

A Chromium fixture exercised the real React header and stylesheet with the skull in Play and Edit modes, Space/Enter to open and close, and 0-HP manual versus tracked-turn automatic, stable and dead states. The Host's deterministic death-save suite also passed, including natural 1/20, three successes/failures, recovery, and refusal of an in-combat manual roll. The VTT pin and distributed bundle were left unchanged; the Chromium fixture is not a live VTT test.

## Pass 11: Aria Portinari, matched reference in the live VTT

Recreated the supplied 885×949 Foundry reference in an isolated running projeto_rpg campaign. The comparison used the visible portrait from the supplied screenshot and a dark header theme, not modified screenshots of the running app. The Host derives level-5 Circle of the Land Druid, Rock Gnome lineage, AC 11, 33/33 HP, scores 9/13/13/12/19/12 and saves −1/+1/+1/+4/+7/+1. A test-campaign adjustment matches the reference's walking distance, Fire/Radiant vulnerabilities and Survival proficiency. The screenshot presents distance in metres while this Host displays feet.

Two gaps were visible at the exact comparison width. Pinned `src/css/sheets/actors.css` hides icons on the `sheet-tabs` container below 53.75rem if eight or more tabs are installed. React reserved room for the sidebar toggle as padding on that same container, triggering the icon-hide rule prematurely. The allowance now sits on the child tab strip, leaving the native query width intact. Pinned `CharacterTraits.svelte` offers an editable actor a Special Traits button in the Attributes header, while React only exposed that route through the sidebar in Edit mode. The Attributes header now opens the existing Host-backed traits settings in Play mode for authorized editors, and the decorative divider fills the remaining space. The sidebar's own permission and edit-mode gate is unchanged.

Locally rebuilt Tidy and opened that build in Electron on the integration branch. The real app showed tab icons and opened Special Traits with the keyboard, kept a live 33→32 HP change when an untouched editor blurred, and opened/closed the death tray at 0 HP before sending and recording a real manual death-save intent outside combat. The test launch overlays the built package locally; no Host-branch pin edit or test character assets were pushed.

Still not pixel-identical: Foundry uses Modesto Condensed rather than the distributable Girassol fallback and different tab labels/accents. The VTT compendium does not have Far Traveler, and the integration does not expose the Foundry creature-type/lineage presentation or exact icon art on this view. These were not faked by substituting another background or guessing the type.

## Pass 12: death-save segment and an Inventory comparison

The outline around the skull in the previous Electron screenshot was not keyboard focus. Pinned `CharacterSheet.svelte` uses the `.death-saves` wrapper inside the compact vitals strip. In projeto_rpg, `src/renderer/src/styles.css` uses the same global selector for the large Actions death-save panel (1px error border, 8px vertical margin, 8px/12px padding). That padded the header wrapper to 50×42 pixels around a 24×24 button. The bridge now resets only the direct header wrapper. Electron verified a 24×24 segment within the 26px row both resting and keyboard-focused; the focus outline remains inset. Opening/closing the tray from Inventory still works.

Compared the supplied Inventory screenshot to the updated live projeto_rpg. Aria keeps the reference portrait, dark header and 5 gold, with the real Host Backpack and Pouch. The VTT's backed-by-catalog Padded Armor is a stand-in for the reference Quiton. The reference's container values use Foundry's metric setup; the VTT's item and capacity labels report the pounds provided by the Host. A real Backpack was opened, its nested Rations appeared, and a quantity change persisted through the Host.

Pinned `ActorInventoryTab.svelte` puts one compact `CharacterEncumbranceRow.svelte` immediately above the item tables. React `InventoryTab.tsx` inserts a tall `EncumbranceBar.tsx` followed by the Host's equipment-management controls, including GM transfer and encumbrance configuration. Those move the first inventory section down to about y620 versus y370 in the reference; the next fidelity win is a compact default load row and moving management controls behind an explicit expansion, not removing capabilities. The paired pinned/inline currency footer is already present in both. Foundry's visible pinned action filters rely on Foundry activity metadata; React currently offers Equipped and Attuned and should not invent item timing. Its compact container summary currently puts weight/capacity under the name rather than using the same visible capacity columns and artwork. No Inventory behavior or Host pin was changed in this comparison.

## Pass 13: compact Inventory load and management

Pinned `ActorInventoryTab.svelte` puts the `CharacterEncumbranceRow.svelte` pills and `ActorEncumbranceBar.svelte` directly over the item tables. The previous React layout used the verbose `EncumbranceBar.tsx`, a full line for pin settings, and the Host's entire `inventoryContainers` slot in the default scroll flow. The new compact row reuses native meter styling and displays Host Strength, size, weight and capacity. Its disclosure retains the item/coin breakdown, push/drag/lift, optional encumbrance rule, transfers and container management, and the pin configuration sits in the same strip. The structured warnings remain visible without opening management. Unit choice and thresholds stay Host-authoritative; no size multiplier or activity timing is inferred.

In the live Aria test campaign, the load strip is 28px tall and the first Inventory section begins at y372, down from about y620 and close to y370 in the Foundry reference. Electron verified keyboard disclosure, a saved Host encumbrance setting, access to pin settings, opening the Backpack and changing a real item quantity. The local VTT package was rebuilt for this check; the remote Host pin was not changed.

## Pass 14: keep sheet setup out of Play mode

The Foundry lock separates editing from normal play. Pinned `CharacterSheetTab.svelte` hides the organization switch when locked; `CharacterBiographyTab.svelte` gates editable fields; `CharacterBastionTab.svelte` separates facility use from unlocked administration. Some pinned controls depend only on `editable`: `ItemQuantityColumn.svelte` permits quantity changes, `SpellSlotManagementQuadrone.svelte` supports slot use, and `ActorJournalTab.svelte` supports taking notes. Those are intentional Play workflows, not access to character construction. For this VTT, the user requested setup UI behind the lock even where native Foundry exposes a settings shortcut to owners.

| Surface | Edit mode only | Still usable in Play |
| --- | --- | --- |
| Sheet header | Sheet settings, delete character, direct maximum-HP adjustment | Current/temporary HP, rests, portrait tray display, death and other rolls, theme switch |
| Actions / Attributes | Tab layout, custom assignments, spell organization, pin configuration, Special Traits and origin-edit entries | Search/sort, favorites, attack/damage, saves, skills, core Host play actions and inspection |
| Inventory / Spellbook | Add/remove inventory instances, item organization and GM/container management, tab layout and pin setup | Equip/attune, use, quantity and coins, open/read containers and item details, spellcasting, preparation and slots |
| Features / Effects | Progression inputs and adjustment creation; the fallback adjustment editor respects Edit mode | Feature/condition browsing, legal effect ending and gameplay conditions; the Host effects panel already honors its lock |
| Biography / Journal | Biography write/import/rebase/save, legacy local-note import | Read/search/copy; ordinary journal note-taking, as in Foundry |
| Bastion | Initial record creation and facility construction/details/removal | Facility orders, history, and the GM's normal turn resolution |

The shared tables now receive an explicit configuration capability instead of inferring it from document ownership. Relocking closes layout/dialog state and clears setup interactions; existing customized views, favorites, and biography/journal drafts are not deleted. Non-character and separately hosted sheets keep their own mode policies.

Rebuilt and opened the test VTT with Aria. Checked all nine main character tabs in both modes, including inventory drawers and container management, progression, Special Traits, adjustments and Bastion creation. Verified the relevant Play controls stayed available and relocking restored the Play view. The test used a local build; the remote Host package pin was not changed.

### Spellbook: slot counters and preparation labels

Pinned Foundry `src/features/sections/SheetSections.ts` puts the pool on its matching level/method section, and `src/sheets/quadrone/shared/SpellTable.svelte` uses the primary header for its tracker. The React fallback previously rendered a full-width empty spell table for every unmatched pool. Grants and custom sections do not establish a unique slot-consuming class section. Keep the existing inline attachment when unambiguous; otherwise render distinct counters in one wrapping resource strip. Pact remains separately labeled, favorites retain their keys, and spend/restore still use one Host-validated delta. These are character resources, not spaces shared across the party.

The class footer previously labeled a limit alone as “Preparadas”. The Host rules engine (`packages/rules-engine/src/engine/sheet.ts`) projects a prepared ID list only for classes with a modeled selection workflow (currently wizard). Show “Limite de preparo” when that list is absent; keep the actual count/limit when it is present, including zero. Do not infer prepared state or change spell rules from a screenshot.

### Spellbook: default circle sections and inline slots

Pinned `SheetSections.ts` registers available slot levels by method before inserting spells; `SpellTables.svelte` keeps a slot section rendered even when search finds no spell. The React character Spellbook now follows that arrangement: cantrips first, one section per regular circle, and a distinct Pact pool. The slot balance remains visible when a circle is empty because of search, filters, or custom assignments; deliberately hidden circle trackers remain reachable via the compact strip. Sorting changes row order without moving the pool. Actions keeps its existing grouping.

Preserve individual class/grant source keys and labels for display, row identity, and wizard preparation. A leveled grant joins its circle only when the Host includes a slot route on that specific grant (rules-engine `sheet.ts`, `GrantedSpell.uses`); aggregate castability by spell ID cannot establish this. Free-only and legacy unknown grants retain source grouping. A circle indicates base spell level, not a limit on upcasting or ownership of a spell.

### Spellbook: casting-time filters and compact column

Pinned `runtime/item/default-item-filters.ts` tests explicit activity activation types; `sheets/quadrone/item/columns/ItemTimeColumn.svelte` uses short labels while keeping the full conditional timing in a tooltip. In the Host, `src/main/character-sheet.ts` projects canonical `castingTime` text, not activity objects. Reuse the parser already used for Actions and expose separate A / AB / R filters with the existing include/exclude interaction. Exclusion treats explicit long timings as known nonmatches, but does not guess about missing or mixed text. Compact spell rows keep the reaction trigger in the tooltip and detail; Actions and nonstandard time strings stay unchanged. Section counters are not part of the filter.

### Spellbook: recognizable row controls

Pinned `registry/features/row-actions.ts` and `SpellButton.svelte` distinguish preparation/state, tab inclusion, and a visible row menu. The React port reused wand sparkles both for a static cantrip and for cast options, and only exposed its row menu through secondary click. Use a feather for the cantrip marker, retain the wand for Host casting options, use book states for the authorized wizard preparation draft, and expose the same guarded menu through an ellipsis button, secondary click, or keyboard. Details and favorites do not require a casting route. Actual preparation still requires saving the revisioned draft. Edit-only section placement and extension gates still apply. Foundry's bookmark switches inclusion on the Sheet tab; it is not the same as a Favorite. Keep the star for Favorites and do not fake a bookmark, a per-spell document editor, or deletion of a derived spell/grant.

### Spellbook: druid preparation via Host

Remove the repeated “Concedidas” text; preserve the underlying source names, keys, and search. A Host that projects the druid's prepared IDs now gets the same draft/save interaction as the wizard, but with an independent revision, class list and rest window. A book marks each choice; always-prepared grants have a read-only state and remain visible under the prepared filter. Selecting a draft entry does not unlock casting until the Host accepts the whole list. A separate route for the same spell does not turn an unprepared druid class row into a casting source. Older Hosts without druid preparation metadata keep their existing behavior.

### Spellbook: preparation position and dark-theme contrast

Pinned `registry/features/row-actions.ts` assigns the spell method/preparation glyph to the row-action area. The React renderer now reserves that same position for editable books and passive states (including always-prepared spells and cantrips), instead of placing the passive state between spell name and columns. Keep casting in the ellipsis menu and on the existing spell artwork shortcut, so removing the extra wand button does not hide the action even when context menus are disabled. The white rows were not a preparation status badge: `tables.css` defined a light default for prepared spells but only overrode the *expanded* prepared state in dark mode. Use the dark card surface in both states. For narrow tables, favor the same four columns shown by default in the Foundry reference (components, timing, range and roll) and reserve more space for the circle heading and counters before accommodating optional school and target columns.

### Spellbook circle header controls

Pinned `TidyItemTable.svelte` delegates the trailing header cell to `SectionActionsColumnHeader.svelte`; `SectionActions.ts` routes creation and browse actions to the host document, not the global sheet search. The React Spellbook exposes the equivalent host catalog per numbered circle, including cantrips. Search is read-only; the plus button requires a supported GM grant action and Edit mode. This host uses catalog definitions and explicit grants instead of Foundry actor-owned spell documents; creating arbitrary spell definitions is not simulated. Pact and custom headings are not catalog circles.

### Compact spellcasting footer

Pinned `ActorSpellbookFooter.svelte` swaps to compact cards when the end of the spell list is out of view; `SpellcastingClassSummaryCard.svelte` keeps the class left, primary marker and short ability, attack/DC and prep count at right. In React the compact card is the default sticky summary, with the class name toggling the expanded card. Show the original class marker only if the Host's first class is that caster; keep attack and save breakdowns available. Use the real prepared count and limit, or show only a labeled limit if the Host does not project preparation.

### Spellbook contextual chat and section selection

Pinned `context-menu/tidy5e-item-context-menu.ts` dispatches a display card independently of use and invokes the sheet's section selector for organization. The port sends the spell name, known metadata and description through the Host's ordinary 2,000-character `chat.message` in table chat; it does not open a cast form, spend a slot, set concentration or create spell effects. Validate current row/character and edit authority before sharing. The menu's Choose Section uses the same scoped, conditional assignment picker as the inline drag handle and is gated by Edit mode. It does not edit derived spell definitions or grant a spell.

### Features icon versus description

Pinned `TidyItemTable.svelte` separates image use from the expandable item summary. In the port, the name continues expanding the description. The icon opens the selected Host activity controls inline, just like spell icons; passive features render non-interactive artwork. Match activity ownership only by the Host's enclosing feature ID and source, never by a display name or a shared pool. Attacks that trigger an activity on hit and short-rest-only actions outside a short rest do not open an ordinary activation. Wild Shape goes to the Host's existing form picker. No icon spends resources by itself.

### Features: Uses, Time and Recovery

The pinned Foundry feature table resolves item columns through `FeatureColumnRuntime.ts`: `ItemUsesColumn.svelte` reads item counters, `ItemTimeColumn.svelte` reads a visible activity's timing, and `ItemRecoveryColumn.svelte` reads the derived item recovery label. Projeto RPG has no Foundry feat documents. In the Features tab, derive these columns from the matching native activity IDs and the live resource balance. Preserve distinct activity values; a short-rest-only action and a resource that recharges on a short rest are separate facts. A balance is the pool's balance, not the number of uses of an individual action. Read Wild Shape's explicit native pool and leave timing blank while the Host does not project it. Only unmatched or ambiguous activity ownership needs the separate table; the Actions tab is unchanged. Artwork and Action/Bonus Action/Reaction/Can Use filtering are separate parity work.

### Features row context menu

Pinned `tidy5e-item-context-menu.ts` groups view, favorite, chat, section and pins separately; its edit, duplicate and delete routes depend on actor-owned Foundry items. Replace the redundant Features info button with the shared context menu, available via ellipsis, secondary click and keyboard. Names still expand the inline description and art still opens existing activation options. Use the live Host feature and scope for commands. Table chat is plain text, section changes are local in Edit mode, and the two pin targets use the existing independent Features and Actions lists. Do not offer Foundry document mutations or conflate pinning with the separate Add to Sheet tab inclusion flag. Reset the host-wide button background for floating menu rows and use the Free layer-group glyph for section commands.

### Spell and feature View opens a real item sheet

Pinned `SpellSheet.svelte` uses two columns: `parts/Sidebar.svelte` for artwork, preparation/state, `parts/SpellBlock.svelte`, attack/save and sections; the right column has the title, item tabs and `tabs/ItemDescriptionsTab.svelte`. `FeatSheet.svelte` uses the same window/description structure. The React item window already existed but row View, favorites and pins sent spell/feature text to the actor stat drawer. Route those commands to the standalone read-only item window instead; maintain inline description on the name and Host activation on the artwork. Use the projected spell description and duration, explicit area and modeled resolutions; show a class save DC only for a specific spell source. Feature uses come exclusively from origin IDs and the relevant shared pool. No invented artwork, book/page, Foundry module automation, mutable preparation switch, or effects that the Host did not report.

The reference window uses the pinned item header/Description spacing, compact text tabs, separated paragraphs and the lock next to the item type. The lock reveals the actual sidebar section editor for existing character entries; the same saved assignment is reflected in the actor tab. Preparing a spell is still the existing revisioned class workflow, reached from the reference editor when applicable. Revealing reference controls is not permission to change an SRD compendium definition, and foreign or ambiguous features have no Edit mode. Section assignments publish one scoped snapshot so an open actor tab and its item window update together.

### Effects (character)

Compared the running Host with pinned `ActorEffectsTab.svelte`, `EffectsTables.svelte`, `TidyEffectTableRow.svelte`, `ActorConditionsQuadrone.svelte` and the user's Foundry reference. First removed the enclosing adjustment card, moved preferences into a header control, retained the empty category headers without placeholder rows, and made the conditions a collapsible two-column grid. In the second pass removed redundant source/duration text from expanded rows when the same columns are visible, aligned the chevrons, and included real passive saves/resources from the Host's resolved feature sources. An engine rule is read-only, not a disableable Foundry document. The Host does not implement Midi-QOL flags or preserved inactive adjustments; the inactive heading does not fabricate disabled records or creation buttons. Conditions and numeric exhaustion continue to use authoritative Host commands. The condition switches retain a focusable labeled checkbox, so keyboard users can change conditions and open the favorite menu.

### Live Can Cast / Can Use filters

Pinned `runtime/item/default-item-filters.ts` and `utils/ItemUtils.ts` check available activities and consumption, not merely known items. The Spellbook now asks the Host whether the specific class/grant row has a usable cast route from the same picker that handles ordinary/upcast slots, Pact slots, free uses, rituals and casting restrictions. Another source cannot make an unprepared class row eligible. Features use the exact origin/activity link and Host preflight for available charges (including fallback costs), rest, conditions relevant to Wild Shape, marks and spell-slot costs. The explicit Action/Bonus Action/Reaction labels join these filters without guessing timing from a description. Target and choice validation stays with the normal Host action; this is not an execution grant. Older Hosts can still render both tabs without the live filter buttons.

### Condition references in read-only spell and feature descriptions

At upstream `f4e01c7daae07fd1c2fd3b0f3bcf578914a75835`, Quadrone's
`ItemDescriptionsTab.svelte` delegates to `SoloItemDescription.svelte` /
`ItemDescriptions.svelte` with already-enriched Foundry item text.
`Enrichers.ts` generates Foundry document references (e.g. `@UUID`); the
standalone host cannot resolve those documents. React instead renders only
condition references supplied by the host's typed spell and feature metadata.
Exact terms in the description open a local read-only rules summary; references
without an exact term are listed below the text. Ordinary prose, Foundry UUIDs,
and terrain without typed metadata remain plain text. This doesn't change
casting, activation, or the name-click row description.
