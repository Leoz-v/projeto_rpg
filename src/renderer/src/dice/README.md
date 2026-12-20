# Native 3D dice

This branch starts from Projeto RPG before the previous Dice So Nice import. The prior integration remains a local behavioral reference; this branch does not inherit its commits or code. All newly written code follows the VTT's MIT license. Dependencies and media require their own verified licenses. Nothing here is a legal certification or a finished feature.

## Implementation boundary

The renderer presents an explicit result supplied by the authoritative Host. It must never change the outcome, infer a missing face from a total, disclose concealed results, or replay history. Keep the existing VTT UI and normal automatic roll flow; the dice system is native, without a separate plugin or Foundry compatibility layer.

Develop independently from behavioral requirements, public mathematical material and permissive libraries. Do not read or copy the AGPL renderer implementation during replacement authoring. Maintain the provenance log as modules are added. Before publishing, review all retained content and dependencies, verify ancestry, and run the actual app on Windows and Linux.

## Milestones

- [x] M1a: mathematically generated geometry, predetermined face orientation, indexed CPU mesh and per-face UVs.
- [x] M1b: Three.js renderer adapter, locally generated face numerals including d4 tip labels, and a visible preview in Sessão → Dados 3D → Aparência. Basic geometric preview only; bevels, materials/textures, percentile pair and live physics remain later milestones.
- [x] M2a: independent Cannon convex rigid-body physics with table walls, fixed timestep, collision counts, bounded batches and authoritative final orientation; native Three.js tray and basic live playback.
- [ ] M2b: physics worker, percentile pair, d3/custom geometry, exact contact audio, bevels/materials, force and speed controls, calibrated DSN visual and timing comparison.
- [x] M3a: recovered original Host rules, protocol, database, networking, chat reveal and native session/Quadrone controls (see RECOVERED-HOST.md and RECOVERED-UI.md).
- [x] M3b (initial): native projected roll, tray_throw, d20, NPC test, damage, attack and force-save records feed the tray; the chat reveal controller is connected with bounds, privacy cancellation, history/resync filtering and reduced-motion fallback.
- [ ] M3c: remaining actually recorded roll categories, all initiative/chat links, custom identity, grouped effects, persistent tray poses and reconnect tests.
- [ ] M4: appearance, quality, lighting, audio and local preferences.
- [ ] M5: custom dice, editor, profiles and import/export.
- [ ] M6: shared persistent tray, gestures and authorized manual rolls.
- [ ] M7: visual and audio effects, interaction and behavioral parity tests.
- [ ] M8: source and asset rights, clean distribution, two-client Windows and Linux verification.

## Source provenance

| Source path | Origin and license |
| --- | --- |
| native/geometry.ts | Independently authored mathematical construction (MIT): regular solid coordinates, convex supporting planes and quaternion alignment; no copied third-party implementation. |
| native/geometry.test.ts | Independently authored geometry and orientation assertions (MIT). |
| native/mesh.ts | Independently authored polygon triangulation, normals and per-face UV projection (MIT). |
| native/mesh.test.ts | Independently authored index, face mapping, winding, UV and buffer ownership tests (MIT). |
| native/preview.ts, native/preview.test.ts | Independently authored Three.js adapter, label textures and orientation tests (MIT); official Three.js documentation used for API reference. Three.js 0.184.0 is MIT; its full license is packaged separately. |

The geometry uses normalized convex vertices and outward polygon faces. The d4 result is associated with the vertex above its supporting base; percentile tens are 00, 10, ..., 90. The Host must normalize percentile results and account for the linked ones die. The mesh produces portable indexed buffers without an external renderer dependency. The preview and live overlay consume the same buffers. The current fixed-step kernel uses Cannon-es in the renderer; a dedicated worker remains a performance/parity gate. Verification: 26 focused tests, per-file ESLint and isolated strict typecheck; full project typecheck passed after geometry.

Preview verification: 45 native dice geometry, mesh, preference and preview tests; actual Windows Electron canvas rendered d20, d4 and percentile tens with two finishes. Closing the preview disposes the renderer and no Host chat roll is created. Captures were visually inspected; the current material is flat-shaded and not a DSN visual parity claim.

Source provenance: native/physics.ts and test were independently authored from native geometry and Cannon-es 0.20.0 API/type information (MIT); native/tray-renderer.ts and test reuse our own visual asset factory; native/roll-admission.ts, tests and React playback adapter are independently authored from the VTT Host contracts. No former DSN source or media is used. The bundled Cannon-es MIT notice is packaged separately.
Live acceptance: up to 16 standard dice per batch, queue capped at 2, explicit Host faces only, no inference from total or formula. Unsupported d3, d100 or custom physical labels and oversized batches use immediate text; all other unimplemented chat categories remain text. Collision feedback is measurable but audio is not yet connected. The final orientation is corrected locally, not a new rules roll; tightly packed dice may slide during final settlement. First two-client Windows test verified three colliding dice with identical recorded faces, GM-only filtering and reduced-motion fallback. No physical/audio parity claim.

Verification for M2a/M3b: 70 native physics, mesh, preview, admission, preference and reveal tests passed; full project typecheck and touched ESLint passed. Seven Electron regression scenarios (Host/chat, native session settings, Quadrone, static preview and live physics) passed; final rebuilt live test passed again with the conservative fixed/custom damage fallback. Screenshot in the local test output verified multiple visible settled dice. The original reference checkout was not changed.
