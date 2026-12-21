# Recovered native UI and settings controls

Original VTT-authored UI and host integration changes from 935bf412. We restored native React/Quadrone controls without copying the AGPL Dice So Nice module. This is source recovery, not a claim of graphical parity.

## Exact original source paths (
35
)

- `src/renderer/src/components/ActorDicePanel.tsx`
- `src/renderer/src/components/Casting.tsx`
- `src/renderer/src/components/CombatPortrait.tsx`
- `src/renderer/src/components/CombatTracker.tsx`
- `src/renderer/src/components/DiceRoleStylesPanel.tsx`
- `src/renderer/src/components/DiceRollEffectsPanel.tsx`
- `src/renderer/src/components/DiceRollFinishesPanel.tsx`
- `src/renderer/src/components/integrated-dice.css`
- `src/renderer/src/components/ManualSheetThrow.tsx`
- `src/renderer/src/components/MetamagicAfterRoll.tsx`
- `src/renderer/src/components/PlayerDiceFinishPanel.tsx`
- `src/renderer/src/components/Rest.tsx`
- `src/renderer/src/components/SheetRollEntries.tsx`
- `src/renderer/src/components/SheetRolls.tsx`
- `src/renderer/src/components/tidy-definition.ts`
- `src/renderer/src/components/tidy-item.ts`
- `src/renderer/src/components/TidyInventoryItemSheet.tsx`
- `src/renderer/src/components/TidySheetHost.tsx`
- `src/renderer/src/components/TidyWindowManager.tsx`
- `src/renderer/src/components/Travel.tsx`
- `src/renderer/src/components/WorldDiceDesignPanel.tsx`
- `src/renderer/src/components/ZeroHp.tsx`
- `src/renderer/src/store/table.ts`
- `src/renderer/src/tidy/quadrone/components/CharacterFavorites.tsx`
- `src/renderer/src/tidy/quadrone/components/CharacterItemReferenceWindow.tsx`
- `src/renderer/src/tidy/quadrone/components/ItemReferenceDescription.tsx`
- `src/renderer/src/tidy/quadrone/components/SavingThrowsCard.tsx`
- `src/renderer/src/tidy/quadrone/components/TidyAbilityScore.tsx`
- `src/renderer/src/tidy/quadrone/context-menu/builders.ts`
- `src/renderer/src/tidy/quadrone/context-menu/character-skill-menu.ts`
- `src/renderer/src/tidy/quadrone/features/character-item-reference.ts`
- `src/renderer/src/tidy/quadrone/host-api.ts`
- `src/renderer/src/tidy/quadrone/sheets/TidyItemSheet.tsx`
- `src/renderer/src/tidy/quadrone/tabs/ActionsTab.tsx`
- `src/renderer/src/tidy/quadrone/TidySidebar.tsx`

## Adapted native paths (
5
)

- `src/renderer/src/components/Chat.tsx`
- `src/renderer/src/components/ChatComposer.tsx`
- `src/renderer/src/components/CustomDiceTermsPanel.tsx`
- `src/renderer/src/components/SharedDicePanel.tsx`
- `src/renderer/src/components/TableScreen.tsx`

## New native files

- `src/renderer/src/components/IntegratedDice.tsx`
- `src/renderer/src/dice/native/table-preferences.test.ts`
- `src/renderer/src/dice/native/table-preferences.ts`

The session settings wrapper uses the existing Host-facing panels: shared dice state and access, actor styles, world designs, campaign dice terms, role/roll finishes and effects, and personal shared finish. Chat restores public interactive preference and auto-placement independently; storage can read previous preference keys but writes only an independent native namespace, and explicit defaults override previous preferences. The custom campaign dice editor retains its original local-library linkage UI behind an optional native library interface. It does not claim that the local library is wired yet. Portable appearance profiles and the former 3D runtime are not copied or mounted.

Sheet ability, skill, save, weapon and hit-dice actions keep their original Host-mediated prepare/cancel/release semantics. Combat display and chat subscriptions retain the original native reveal interfaces. No new Foundry or DSN package is added; no 3D rendering is claimed.

Verification: 15 preference/chat tests, full project typecheck, targeted ESLint (12 pre-existing Quadrone ignore warnings, no errors), and Electron production build. See e2e/native-dice-host.spec.ts for the two-client behavior coverage.

All five two-client regression scenarios passed (final settings regression rerun after correcting the singular chat label): public groups and private visibility; pending roll fallback; GM campaign dice and roll colors, read-only players, personal finish, shared placement/roll/removal and custom negative score; local interactive preference; Quadrone cancel and exactly-once keyboard release. This is not a graphical test.
