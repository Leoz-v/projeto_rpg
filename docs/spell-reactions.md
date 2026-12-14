# P7.7a — Catalog-driven spell reactions

First increment of generalized spell reaction dispatch, using existing Host resolution and the shared combat reaction ledger.

- Counterspell (2024): spell definitions may declare `reaction: { "kind": "counterspell" }`. Only level-3 instantaneous reaction spells without additional effects are accepted. The existing Constitution save, slot refund and concentration interruption rules apply. Canonical SRD Counterspell remains supported.
- Shield-like spells are discovered from their existing buff reaction policy, including each definition's negated spell IDs; the chat selects the actual prepared/known spell ID and slot.
- Imported `1 reaction (...)` casting times cannot be resolved as ordinary initial spell effects. A Shield attack whose damage proposal was already resolved is rejected.
- The Host validates the spell capability, the event and the shared reaction budget. Existing class/monster reactions remain separate. Chat offers are advisory; the Host is authoritative.

Remaining P7.7: normalized damage/attack/save events with authoritative source attribution, reaction windows and expiration, before-damage resistance, after-damage retaliation, one-shot attack riders, fall interception, reroll and temporary advantage. Imported 2014 Counterspell, Absorb Elements, Hellish Rebuke event dispatch, Silvery Barbs and Feather Fall require more support. No arbitrary script execution or name-based dispatch.

Manually adjudicated reaction spells also use the shared character reaction budget in combat, including free-use casts. Dead or incapacitated casters are rejected. Outside combat, reaction expenditure remains adjudicated. Manual spell effects are still not bound to a verified triggering event.

## P7.7b — Damage-event attribution and retaliation

Confirmed damage proposals now snapshot the originating entry and responsible token when attributable from a recorded attack, creature trait, or structured spell cast. No name-based guessing. Attribution is Host-only: player projections strip it, and the reaction intent passes just the damage event ID.

`reaction: { "kind": "damage_retaliation", "rangeFeet": 60 }` declares a single damaging-save reaction (Hellish Rebuke); built-in Hellish Rebuke also uses this path. The Host validates ownership, positive confirmed damage, source existence, same map, range, caster-specific sight/detection, shared reaction budget, and a bounded recent-event window. It chooses the recorded source, spends the cast and reaction atomically, records consumption, and invokes the regular structured save/damage path. The GM still confirms damage proposals. Unattributed damage, self damage, hidden sources, ambiguous character tokens, and replay attempts do not qualify. Player buttons are advisory because source metadata is private.

Transitional limits: the last 40 entries and the same combat turn, without a new combat event, are accepted; P7.7e will replace this with formal windows. Manual fog relies on GM-adjudicated revealed space; exceptional senses in manual mode need adjudication. Direct HP edits, anonymous saves, item/monster spell-reaction dispatch and source-less historical events are not automated. Counterspell timing during an atomic retaliatory cast remains a future window feature.
