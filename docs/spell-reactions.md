# P7.7a — Catalog-driven spell reactions

First increment of generalized spell reaction dispatch, using existing Host resolution and the shared combat reaction ledger.

- Counterspell (2024): spell definitions may declare `reaction: { "kind": "counterspell" }`. Only level-3 instantaneous reaction spells without additional effects are accepted. The existing Constitution save, slot refund and concentration interruption rules apply. Canonical SRD Counterspell remains supported.
- Shield-like spells are discovered from their existing buff reaction policy, including each definition's negated spell IDs; the chat selects the actual prepared/known spell ID and slot.
- Imported `1 reaction (...)` casting times cannot be resolved as ordinary initial spell effects. A Shield attack whose damage proposal was already resolved is rejected.
- The Host validates the spell capability, the event and the shared reaction budget. Existing class/monster reactions remain separate. Chat offers are advisory; the Host is authoritative.

Remaining P7.7: normalized damage/attack/save events with authoritative source attribution, reaction windows and expiration, before-damage resistance, after-damage retaliation, one-shot attack riders, fall interception, reroll and temporary advantage. Imported 2014 Counterspell, Absorb Elements, Hellish Rebuke event dispatch, Silvery Barbs and Feather Fall require more support. No arbitrary script execution or name-based dispatch.

Manually adjudicated reaction spells also use the shared character reaction budget in combat, including free-use casts. Dead or incapacitated casters are rejected. Outside combat, reaction expenditure remains adjudicated. Manual spell effects are still not bound to a verified triggering event.
