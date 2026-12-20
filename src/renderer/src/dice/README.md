# Native 3D dice

This branch starts from Projeto RPG before the previous Dice So Nice import. The prior integration remains a local behavioral reference; this branch does not inherit its commits or code. All newly written code follows the VTT's MIT license. Dependencies and media require their own verified licenses. Nothing here is a legal certification or a finished feature.

## Implementation boundary

The renderer presents an explicit result supplied by the authoritative Host. It must never change the outcome, infer a missing face from a total, disclose concealed results, or replay history. Keep the existing VTT UI and normal automatic roll flow; the dice system is native, without a separate plugin or Foundry compatibility layer.

Develop independently from behavioral requirements, public mathematical material and permissive libraries. Do not read or copy the AGPL renderer implementation during replacement authoring. Maintain the provenance log as modules are added. Before publishing, review all retained content and dependencies, verify ancestry, and run the actual app on Windows and Linux.

## Milestones

- [x] M1a: mathematically generated geometry, predetermined face orientation, indexed CPU mesh and per-face UVs.
- [x] M1b: Three.js renderer adapter, locally generated face numerals including d4 tip labels, and a visible preview in Sessão → Dados 3D → Aparência. Basic geometric preview; material and texture work is tracked in M4, bevels remain pending.
- [x] M2a: independent Cannon convex rigid-body physics with table walls, fixed timestep, collision counts, bounded batches and authoritative final orientation; native Three.js tray and basic live playback.
- [ ] M2b (partial): dedicated physics worker, percentile pairs and d3 geometry. Remaining: non-standard custom geometry and GLB models, exact contact audio, bevelled hulls, force and speed controls, calibrated DSN visual and timing comparison.
- [x] M3a: recovered original Host rules, protocol, database, networking, chat reveal and native session/Quadrone controls (see RECOVERED-HOST.md and RECOVERED-UI.md).
- [x] M3b (initial): native projected roll, tray_throw, d20, NPC test, damage, attack and force-save records feed the tray; the chat reveal controller is connected with bounds, privacy cancellation, history/resync filtering and reduced-motion fallback.
- [ ] M3c: remaining actually recorded roll categories, all initiative/chat links, custom identity, grouped effects, persistent tray poses and reconnect tests.
- [ ] M4 (partial): five physical material recipes, three generated texture patterns, configurable outlines and edges, studio reflections. Remaining: broader appearance controls, quality, audio and playback preferences.
- [ ] M5 (partial): campaign custom dice on standard convex shapes with immutable signed face labels and selectable face preview. Local design library, equipment, editor and campaign links for numeric standard geometry now work. Remaining: arbitrary glyph/image/mesh authoring, advanced editor, named profiles and import/export.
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

The geometry uses normalized convex vertices and outward polygon faces. The d4 result is associated with the vertex above its supporting base; percentile tens are 00, 10, ..., 90. The presentation splits an explicit Host percentile face into tens and ones (100 = 00 + 0); no protocol changes or reconstructed totals. The mesh produces portable indexed buffers without an external renderer dependency. The preview and live overlay consume the same buffers. The fixed-step Cannon-es kernel now runs inside a dedicated renderer Web Worker. Verification: 26 focused tests, per-file ESLint and isolated strict typecheck; full project typecheck passed after geometry.

Preview verification: 45 native dice geometry, mesh, preference and preview tests; actual Windows Electron canvas rendered d20, d4 and percentile tens with two finishes. Closing the preview disposes the renderer and no Host chat roll is created. Captures were visually inspected; the current material is flat-shaded and not a DSN visual parity claim.

Source provenance: native/physics.ts and test were independently authored from native geometry and Cannon-es 0.20.0 API/type information (MIT); native/tray-renderer.ts and test reuse our own visual asset factory; native/roll-admission.ts, tests and React playback adapter are independently authored from the VTT Host contracts. No former DSN source or media is used. The bundled Cannon-es MIT notice is packaged separately.
Live acceptance: up to 16 standard dice per batch, queue capped at 2, explicit Host faces only, no inference from total or formula. Custom dice without an immutable valid face snapshot, unsupported shapes and oversized physical batches use immediate text; all other unimplemented chat categories remain text. Collision feedback is measurable but audio is not yet connected. The final orientation is corrected locally, not a new rules roll; tightly packed dice may slide during final settlement. First two-client Windows test verified three colliding dice with identical recorded faces, GM-only filtering and reduced-motion fallback. No physical/audio parity claim.

Verification for M2a/M3b: 70 native physics, mesh, preview, admission, preference and reveal tests passed; full project typecheck and touched ESLint passed. Seven Electron regression scenarios (Host/chat, native session settings, Quadrone, static preview and live physics) passed; final rebuilt live test passed again with the conservative fixed/custom damage fallback. Screenshot in the local test output verified multiple visible settled dice. The original reference checkout was not changed.


Worker and standard dice extension provenance: the typed worker protocol, handler, client and tests are independently authored under MIT on top of our own native kernel. The original mathematical geometry now includes d3 and a distinct percentile ones die. The admission adapter uses the explicit Host-recorded percentile result and counts both physical dice against the batch cap. Worker failure/cancellation releases chat and terminates the simulation; only one frame request may be outstanding. No Node worker, IPC extension, network call or additional dependency.

Worker and dice-pair acceptance: 87 native/reveal tests passed, including all percentile boundary cases and the 16-physical-die limit. Production electron-vite emits a separate worker bundle. Nine Windows Electron scenarios passed, including public/private synchronized physics, an intentionally stalled worker followed by a successful roll, and ordinary d10 plus d3/d100 pairs matching the Host. The final preview controls were rebuilt and verified separately. Inspected captures show four physical dice for one percentile pair, one d3 and one d10. No Linux or installer verification yet; no visual parity claim.

Custom campaign dice: the native adapter uses the existing Host-recorded physical face index and immutable array of scores, never the effective score or a mutable campaign catalog. Values may be negative, zero or repeated; all six existing campaign shapes (d4, d6, d8, d10, d12, d20) render together with ordinary dice. Damage and modifier records retain their original labels; fixed results remain non-animated. Missing/inconsistent snapshots use text only. The preview and live tray share the same authored face-text factory, with bounded labels and cache keys incorporating the ordered label array. The appearance panel previews campaign designs by physical face without producing a roll. These additions were independently written under MIT; no Host, database, protocol, dependency or media changes.

Verification: 100 native/reveal tests, all four workspace typechecks, touched ESLint and ten production-build Windows Electron scenarios passed. Actual preview and live captures show signed and repeated custom d4 labels alongside standard dice; both clients display the same recorded physical indices and labels, and a GM-private custom throw is absent on the player. The original integration remains untouched.

Native material and local design provenance: the independent finish recipes and procedural albedo generator use no imported images. Five existing material identifiers (plastic, metal, wood, glass, stone) and four texture options (none, marble, paper, cloudy) map to the shared Three.js preview and tray. Label outlines and explicit empty edge color are retained; transparent glass uses separate visible lettering. Studio reflections use Three.js RoomEnvironment and PMREM (the existing MIT dependency, no packaged HDR files). Local design library is validated and bounded to 32 designs per player; campaign links are isolated by campaign and player. Equip and link operations only change local presentation; explicit world designs, role presets and shared throws bypass personal defaults. Host faces and scores remain unchanged. Actual DSN visual parity and bevels remain open.

Material/library acceptance: 109 native/reveal tests, touched ESLint and all four workspace typechecks passed. Eleven Windows Electron scenarios passed with studio lighting; the final rebuilt personal/published/linked campaign design scenario passed again, showing local equip isolation, shared glass and cloudy texture, and preserved custom score labels. Captures of metallic marble and shared glass were inspected. No installer or Linux verification yet.
