# Tidy 5e Sheets — React/TypeScript Edition for `projeto_rpg`

A complete **1-to-1 React 19 + TypeScript port** of **Tidy 5e Sheets (Quadrone)** packaged as a standalone ESM library (`tidy5e-sheet`) for [**projeto_rpg**](https://github.com/Leoz-v/projeto_rpg), a desktop Virtual Tabletop for D&D 5e (Electron + React + PixiJS).

All upstream Foundry VTT and Svelte 5 code has been retired and replaced by native React components, TypeScript services, and an Electron CSP-compliant CSS bundle while preserving Tidy 5e's Quadrone visual design, layout, and Theme 3.0 engine.

---

## What's Included

- **Full Quadrone Sheet Suite:**
  - `TidyCharacterSheet` — all 9 Quadrone tabs (`Actions`, `Attributes`, `Inventory`, `Spellbook`, `Features`, `Effects`, `Biography`, `Journal`, `Bastion`), 4-mode collapsible sidebar (`Skills`, `Traits`, `All`, `Favorites`), Heroic Inspiration, Death Saves overlay, HP/Temp HP/Hit Dice/Exhaustion controls, and `floating` mode for multi-window managers.
  - `TidyNpcSheet` — statblock, traits, journal, and GM/owner controls.
  - `TidyItemSheet` — dedicated editable detail views for all **13 D&D 5e item subtypes** (`background`, `class`, `consumable`, `equipment`, `facility`, `feat`, `loot`, `renown`, `species`, `spell`, `subclass`, `tool`, `weapon`), plus Main/Unidentified/Chat descriptions and Activity/Effect context menus.
  - `TidyContainerSheet`, `TidyGroupSheet`, `TidyEncounterSheet`, `TidyVehicleSheet`, `TidyFactionSheet`, and `TidyActorLimitedSheet`.
- **Theme 3.0 & Settings:**
  - Full OKLCH/APCA perceptual contrast engine powered by `chroma-js`, supporting v1/v2/v3 theme import/export.
  - Persistent settings store (`useTidySettings`, `useTidySetting`) and configuration dialogs (`TidySheetSettingsDialog`, `TidyWorldSettingsDialog`, `DocumentSheetDialog`, `JournalEntryDialog`, `SectionSelectorDialog`, `MaxPreparedSpellsDialog`).
- **Quadrone Primitives & Interaction Systems:**
  - Floating context menus, rich hover tooltip portal, filtering/sorting/column/pin registries, and drag-and-drop helpers.
  - Typed host-slot system (`TidyHostSlots`) and `FoundryBridgeAdapter` so `projeto_rpg`'s `rules-engine` and Host-authoritative intents remain the single source of truth.
- **Electron CSP-Compliant Styling:**
  - The VTT build emits Quadrone art and fonts as local static files compatible with its Content Security Policy.
  - Scoped host isolation (`src/css/host-isolation.css`) prevents host stylesheets from bleeding into `.tidy5e-sheet` while leaving `.tidy5e-embedded-panel` untouched.
  - Uses `@fortawesome/fontawesome-free` (FA 7 Free) with CSS fallbacks for Pro-only glyphs.

---

## Using in `projeto_rpg`

`projeto_rpg` consumes this private workspace package from source. It was imported from [MOTHblank/tidy-5e-sheets at `30104cc`](https://github.com/MOTHblank/tidy-5e-sheets/commit/30104cc16db72e1992e1a1df212a418cdb2e1993). No separate checkout or generated package is needed.

### Importing in the Host App

```tsx
import 'tidy5e-sheet/styles.css';
import {
  TidyCharacterSheet,
  TidyNpcSheet,
  TidyWorldSettingsDialog,
} from 'tidy5e-sheet';
```

### Campaign-scoped preferences

Character sheets derive their storage scope from `view.state.campaign.id` and `view.info.playerId`. For NPC sheets and world settings dialogs, pass the same scope from the host:

```tsx
const persistenceScope = {
  campaignId: view.state.campaign.id,
  playerId: view.info.playerId,
};

<TidyNpcSheet token={token} persistenceScope={persistenceScope} onClose={closeNpc} />
<TidyWorldSettingsDialog persistenceScope={persistenceScope} onClose={closeSettings} />
```

Alternatively, wrap the host sheet tree in `TidySettingsScope` with that scope. Theme-engine callers can pass the scope to world-theme methods and as `doc.scope` for sheet overrides. Legacy unscoped data is preserved but not imported automatically because ownership is unknown.

## Development

From the VTT repository root:

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test --project tidy
pnpm dev
```

Edit this package directly; the VTT's Electron/Vite build uses its TypeScript, CSS and assets. The normal `pnpm test` also includes the Tidy suite. The checked-in translation catalogs are Brazilian Portuguese (`public/lang/pt-BR.json`) and US English (`public/lang/en.json`); retaining both does not imply runtime language switching.

## Repository Structure

```text
src/
├── projeto-rpg/
│   ├── TidyCharacterSheet.tsx   # Main 9-tab Quadrone character sheet
│   ├── TidyHeader.tsx           # Banner header, vitals, abilities, tabs
│   ├── TidySidebar.tsx          # Skills, traits, combined, favorites sidebar
│   ├── ProjetoRpgTidyApi.ts     # Sheet/tab/header registration API
│   ├── FoundryBridgeAdapter.ts  # Intent & roller bridge to projeto_rpg
│   ├── host-api.ts              # Host data & IPC type contracts
│   ├── adapter.ts               # DerivedSheet -> Quadrone view-model mappers
│   ├── tabs/                    # 9 character sheet tabs
│   ├── sheets/                  # NPC, Item (13 subtypes), Container, Group, Vehicle, Faction, Encounter, Limited
│   ├── theme/                   # Theme 3.0 engine (OKLCH/APCA, import/export, CSS variables)
│   ├── settings/                # Reactive settings store & hooks
│   ├── context-menu/            # Floating context menu & builders
│   ├── tooltips/                # Hover tooltip portal & Quadrone tooltips
│   ├── features/                # Filtering, sorting, sections/columns, drag-and-drop
│   ├── components/              # Shared Quadrone UI primitives
│   └── applications/            # Sheet/World Settings & auxiliary dialogs
└── css/
    ├── foundry-bridge.css       # Entry stylesheet (FA 7 Free + isolation + Quadrone + bridge)
    ├── host-isolation.css       # Zero-specificity host element resets
    └── tidy5e.css & sheets/     # Quadrone stylesheet suite
public/                          # Fonts, banners, badges, and imagery
```

---

## Upstream Attribution

Based on [Tidy 5e Sheets by kgar](https://github.com/kgar/foundry-vtt-tidy-5e-sheets), which builds on earlier Tidy5e Sheet work by [sdenec](https://github.com/sdenec) and [p4535992](https://github.com/p4535992).

This repository is an independent adaptation for `projeto_rpg`. It is not an official Tidy 5e Sheets release, is not affiliated with the Foundry VTT team, and is not endorsed by Wizards of the Coast.

## License

Licensed under the [MIT License](LICENSE.txt). Preserve copyright and license notices when redistributing covered source.
