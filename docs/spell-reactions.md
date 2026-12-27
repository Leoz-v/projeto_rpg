# P7.7a — Catalog-driven spell reactions

First increment of generalized spell reaction dispatch, using existing Host resolution and the shared combat reaction ledger.

- Counterspell (2024 & 2014): spell definitions may declare `reaction: { "kind": "counterspell" }` (2024 Constitution save) or `method: "ability_check"` (2014 spellcasting ability check, note 0325). Only instantaneous reaction counterspells without additional effects are accepted. Slot refund and concentration interruption rules apply. Canonical SRD Counterspell remains supported.
- Shield-like spells are discovered from their existing buff reaction policy, including each definition's negated spell IDs; the chat selects the actual prepared/known spell ID and slot.
- Damage retaliation (`damage_retaliation`, Hellish Rebuke; note 0320), elemental damage interception (`damage_interception`, Absorb Elements; note 0322), and successful d20 roll interruption (`successful_roll_interrupt`, Silvery Barbs; note 0323) are supported declaratively through `SpellSchema` and the Host reaction ledger (see `docs/compendium-studio.md#cobertura-das-magias`).
- Imported `1 reaction (...)` casting times cannot be resolved as ordinary initial spell effects. A Shield attack whose damage proposal was already resolved is rejected.
- The Host validates the spell capability, the event and the shared reaction budget. Existing class/monster reactions remain separate. Chat offers are advisory; the Host is authoritative.

Remaining unautomated reaction profiles: fall interception (e.g. Feather Fall) and formal multi-step reaction windows beyond the bounded recent-event window. No arbitrary script execution or name-based dispatch.

Manually adjudicated reaction spells also use the shared character reaction budget in combat, including free-use casts. Dead or incapacitated casters are rejected. Outside combat, reaction expenditure remains adjudicated. Manual spell effects are still not bound to a verified triggering event.

## P7.7b — Damage-event attribution and retaliation

Confirmed damage proposals now snapshot the originating entry and responsible token when attributable from a recorded attack, creature trait, or structured spell cast. No name-based guessing. Attribution is Host-only: player projections strip it, and the reaction intent passes just the damage event ID.

`reaction: { "kind": "damage_retaliation", "rangeFeet": 60 }` declares a single damaging-save reaction (Hellish Rebuke); built-in Hellish Rebuke also uses this path. The Host validates ownership, positive confirmed damage, source existence, same map, range, caster-specific sight/detection, shared reaction budget, and a bounded recent-event window. It chooses the recorded source, spends the cast and reaction atomically, records consumption, and invokes the regular structured save/damage path. The GM still confirms damage proposals. Unattributed damage, self damage, hidden sources, ambiguous character tokens, and replay attempts do not qualify. Player buttons are advisory because source metadata is private.

Transitional limits: the last 40 entries and the same combat turn, without a new combat event, are accepted; P7.7e will replace this with formal windows. Manual fog relies on GM-adjudicated revealed space; exceptional senses in manual mode need adjudication. Direct HP edits, anonymous saves, item/monster spell-reaction dispatch and source-less historical events are not automated. Counterspell timing during an atomic retaliatory cast remains a future window feature.
