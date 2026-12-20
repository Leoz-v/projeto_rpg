# Recovered native Host and chat code

Original Projeto RPG project code recovered from commit 935bf412, without importing that commit or any old DSN renderer history. The listed paths come from native Host rules, campaign database, protocol, networking and native React chat code. The existing project source is MIT; these changes concern the VTT own data contracts, mechanics, authorization, rendering-independent chat state and tests. The old Dice So Nice module, bundled assets, package configuration and the module-dependent renderer integration are not copied. Review remains required for any later recovered renderer file.

## Path manifest

Exact source content (125 paths, after Git normalization):

- `packages/rules-engine/src/engine/attack.ts`
- `packages/rules-engine/src/engine/d20.ts`
- `packages/rules-engine/src/engine/dice.ts`
- `packages/rules-engine/src/engine/index.ts`
- `packages/rules-engine/src/engine/inspiration.ts`
- `packages/rules-engine/src/engine/metamagic.ts`
- `packages/rules-engine/src/engine/sheet-roll.ts`
- `packages/rules-engine/src/engine/spells.ts`
- `packages/rules-engine/src/schemas/common.ts`
- `packages/rules-engine/src/schemas/item-use.ts`
- `packages/rules-engine/src/schemas/spell.ts`
- `packages/rules-engine/tests/campaign-damage-dice.test.ts`
- `packages/rules-engine/tests/engine/own-failures.test.ts`
- `packages/rules-engine/tests/engine/roll-rules.test.ts`
- `src/main/character-sheet.ts`
- `src/main/db/campaign-changes.ts`
- `src/main/db/campaign-db.ts`
- `src/main/db/db.test.ts`
- `src/main/net/host-client.ts`
- `src/main/net/host-server.ts`
- `src/main/net/net.test.ts`
- `src/main/session/afflictions.test.ts`
- `src/main/session/afflictions.ts`
- `src/main/session/attack-reactions.test.ts`
- `src/main/session/attacks.ts`
- `src/main/session/casting.ts`
- `src/main/session/combat.ts`
- `src/main/session/conditions.ts`
- `src/main/session/context.ts`
- `src/main/session/counterspell.test.ts`
- `src/main/session/counterspell.ts`
- `src/main/session/crafting.test.ts`
- `src/main/session/crafting.ts`
- `src/main/session/custom-dice.ts`
- `src/main/session/d20-playback.ts`
- `src/main/session/damage-playback.test.ts`
- `src/main/session/damage-playback.ts`
- `src/main/session/damage-reactions.test.ts`
- `src/main/session/damage-reactions.ts`
- `src/main/session/environment-rolls.ts`
- `src/main/session/executor.test.ts`
- `src/main/session/executor.ts`
- `src/main/session/features.ts`
- `src/main/session/hazards.test.ts`
- `src/main/session/hazards.ts`
- `src/main/session/inline-rolls.ts`
- `src/main/session/inspiration.test.ts`
- `src/main/session/inspiration.ts`
- `src/main/session/item-charges.test.ts`
- `src/main/session/item-charges.ts`
- `src/main/session/item-defenses.test.ts`
- `src/main/session/item-wonders.test.ts`
- `src/main/session/item-wonders.ts`
- `src/main/session/items.test.ts`
- `src/main/session/items.ts`
- `src/main/session/legendary.ts`
- `src/main/session/manual-sheet-rolls.ts`
- `src/main/session/map-tokens.ts`
- `src/main/session/metamagic-after-roll.test.ts`
- `src/main/session/metamagic.ts`
- `src/main/session/monster-actions.test.ts`
- `src/main/session/monster-actions.ts`
- `src/main/session/monster-concentration.ts`
- `src/main/session/monster-damage.test.ts`
- `src/main/session/monster-damage.ts`
- `src/main/session/monster-traits.test.ts`
- `src/main/session/monsters.test.ts`
- `src/main/session/npc-charge-state.ts`
- `src/main/session/npc-inventory.ts`
- `src/main/session/npc-rolls.ts`
- `src/main/session/pending-tray-rolls.ts`
- `src/main/session/resource-conversions.test.ts`
- `src/main/session/rest.ts`
- `src/main/session/restoration.test.ts`
- `src/main/session/restoration.ts`
- `src/main/session/roll-reactions.test.ts`
- `src/main/session/roll-reactions.ts`
- `src/main/session/roll-rules.test.ts`
- `src/main/session/scrolls.test.ts`
- `src/main/session/scrolls.ts`
- `src/main/session/shared-dice.test.ts`
- `src/main/session/shared-dice.ts`
- `src/main/session/size-and-weapon.test.ts`
- `src/main/session/spell-defenses.test.ts`
- `src/main/session/spell-defenses.ts`
- `src/main/session/spell-effects.ts`
- `src/main/session/spell-modifiers.test.ts`
- `src/main/session/spell-modifiers.ts`
- `src/main/session/summons.test.ts`
- `src/main/session/summons.ts`
- `src/main/session/token-status.test.ts`
- `src/main/session/traps.test.ts`
- `src/main/session/traps.ts`
- `src/main/session/travel.test.ts`
- `src/main/session/travel.ts`
- `src/main/session/trinkets.ts`
- `src/main/session/visibility.ts`
- `src/main/session/vitality.ts`
- `src/main/session/zero-hp.test.ts`
- `src/main/session/zero-hp.ts`
- `src/main/table/controller.ts`
- `src/renderer/src/components/chat-command.test.ts`
- `src/renderer/src/components/chat-command.ts`
- `src/renderer/src/components/manual-sheet-throw.css`
- `src/renderer/src/components/PendingTrayRollEntry.tsx`
- `src/renderer/src/components/roll-parts.ts`
- `src/renderer/src/dice/chat-reveal-context.ts`
- `src/renderer/src/dice/chat-reveal.test.ts`
- `src/renderer/src/dice/chat-reveal.ts`
- `src/renderer/src/styles/chat.css`
- `src/shared/inventory-definition-prose.ts`
- `src/shared/ipc.ts`
- `src/shared/protocol/common.ts`
- `src/shared/protocol/custom-dice.test.ts`
- `src/shared/protocol/custom-dice.ts`
- `src/shared/protocol/index.ts`
- `src/shared/protocol/inline-rolls.test.ts`
- `src/shared/protocol/inline-rolls.ts`
- `src/shared/protocol/intents.ts`
- `src/shared/protocol/item-definitions.ts`
- `src/shared/protocol/messages.ts`
- `src/shared/protocol/shared-dice-finishes.json`
- `src/shared/protocol/shared-dice.ts`
- `src/shared/protocol/state.ts`
- `src/shared/versions.ts`

Adapted native paths:

- `src/main/index.ts`
- `src/renderer/src/components/Chat.tsx`

The main entry keeps only the campaign-aware spell lookup. Chat keeps the original pending card, custom scores, and local reveal controller, but uses immediate text reveal and does not offer to populate the absent 3D tray while the new renderer is not connected. Chat formula parsing and traditional text rolling remain available.

Verification: 1,941 tests across rules engine, Host session, networking, database and shared protocol; 12 native chat parser / reveal tests. Full project typecheck, targeted ESLint and Electron production build also passed. No graphical dice playback claim. The old renderer is still a private local behavior reference; no changes are pushed.

Two Windows Electron clients passed two additional independent E2E tests (e2e/native-dice-host.spec.ts): grouped and separate dice terms match both clients, GM-only roll hides faces/formula/total, and interactive text fallback completes two slots without revealing the total early or producing a duplicate roll. These verify the Host and chat fallback, not physical 3D playback.
