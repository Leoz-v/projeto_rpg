# Native 3D dice

This branch starts from Projeto RPG before the previous Dice So Nice import. The prior integration remains a local behavioral reference; this branch does not inherit its commits or code. All newly written code follows the VTT's MIT license. Dependencies and media require their own verified licenses. Nothing here is a legal certification or a finished feature.

## Implementation boundary

The renderer presents an explicit result supplied by the authoritative Host. It must never change the outcome, infer a missing face from a total, disclose concealed results, or replay history. Keep the existing VTT UI and normal automatic roll flow; the dice system is native, without a separate plugin or Foundry compatibility layer.

Develop independently from behavioral requirements, public mathematical material and permissive libraries. Do not read or copy the AGPL renderer implementation during replacement authoring. Maintain the provenance log as modules are added. Before publishing, review all retained content and dependencies, verify ancestry, and run the actual app on Windows and Linux.

## Milestones

- [x] M1a: mathematically generated geometry, predetermined face orientation, indexed CPU mesh and per-face UVs.
- [x] M1b: Three.js adapter, locally generated numerals including d4 tip labels and a visible preview in Sessão → Dados 3D → Aparência. Preview, live rolls and parked results use the same bevelled solids.
- [x] M2a: independent Cannon convex rigid-body physics with table walls, fixed timestep, collision counts, bounded batches and authoritative final orientation; native Three.js tray and basic live playback.
- [ ] M2b (partial): dedicated physics worker, percentile pairs, d3 geometry, bevelled hulls, directed launches, adjustable force and speed, and recorded contact audio with synthesis fallback. Remaining work includes non-standard custom geometry, GLB dice models and calibrated visual, acoustic and timing comparison.
- [x] M3a: recovered original Host rules, protocol, database, networking, chat reveal and native session/Quadrone controls (see RECOVERED-HOST.md and RECOVERED-UI.md).
- [x] M3b (initial): native projected roll, tray_throw, d20, NPC test, damage, attack and force-save records feed the tray; the chat reveal controller is connected with bounds, privacy cancellation, history/resync filtering and reduced-motion fallback.
- [ ] M3c (partial): expanded recorded roll categories, initiative masking, typed damage styles, grouped effects and persistent poses. Review remaining custom identity and reveal cases, partial redactions and reconnect behavior.
- [ ] M4 (partial): five physical materials, bundled color and bump maps, local pattern selection, pips, coin artwork, configurable outlines and edges, studio or HDR reflections, playback settings and audio previews. Quality controls remain open.
- [ ] M5 (partial): campaign custom dice on standard convex shapes with immutable signed face labels and selectable face preview. Local design library, equipment, campaign links, per-face symbols, images and colors, named appearance profiles and JSON import/export. Custom mesh authoring remains open.
- [ ] M6 (initial): persistent shared dice, local collapse, movement and directed single/group throws through the existing authorized Host intents. Review interaction and layout across clients.
- [ ] M7 (partial): recorded impacts, shared confetti and sprite sparkles, public role effects, six local face effects, optional Thormund flyby and local celebration tracks. Behavioral parity work remains.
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
Live acceptance: up to 16 standard dice per batch, queue capped at 2, explicit Host faces only, no inference from total or formula. Custom dice without an immutable valid face snapshot, unsupported shapes and oversized physical batches use immediate text. Other unimplemented chat categories remain text. The final orientation is corrected locally to the Host face. Tightly packed dice may slide during final settlement. First two-client Windows test verified three colliding dice with identical recorded faces, GM-only filtering and reduced-motion fallback. No physical/audio parity claim.

Verification for M2a/M3b: 70 native physics, mesh, preview, admission, preference and reveal tests passed; full project typecheck and touched ESLint passed. Seven Electron regression scenarios (Host/chat, native session settings, Quadrone, static preview and live physics) passed; final rebuilt live test passed again with the conservative fixed/custom damage fallback. Screenshot in the local test output verified multiple visible settled dice. The original reference checkout was not changed.


Worker and standard dice extension provenance: the typed worker protocol, handler, client and tests are independently authored under MIT on top of our own native kernel. The original mathematical geometry now includes d3 and a distinct percentile ones die. The admission adapter uses the explicit Host-recorded percentile result and counts both physical dice against the batch cap. Worker failure/cancellation releases chat and terminates the simulation; only one frame request may be outstanding. No Node worker, IPC extension, network call or additional dependency.

Worker and dice-pair acceptance: 87 native/reveal tests passed, including all percentile boundary cases and the 16-physical-die limit. Production electron-vite emits a separate worker bundle. Nine Windows Electron scenarios passed, including public/private synchronized physics, an intentionally stalled worker followed by a successful roll, and ordinary d10 plus d3/d100 pairs matching the Host. The final preview controls were rebuilt and verified separately. Inspected captures show four physical dice for one percentile pair, one d3 and one d10. No Linux or installer verification yet; no visual parity claim.

Custom campaign dice: the native adapter uses the existing Host-recorded physical face index and immutable array of scores, never the effective score or a mutable campaign catalog. Values may be negative, zero or repeated; all six existing campaign shapes (d4, d6, d8, d10, d12, d20) render together with ordinary dice. Damage and modifier records retain their original labels; fixed results remain non-animated. Missing/inconsistent snapshots use text only. The preview and live tray share the same authored face-text factory, with bounded labels and cache keys incorporating the ordered label array. The appearance panel previews campaign designs by physical face without producing a roll. These additions were independently written under MIT; no Host, database, protocol, dependency or media changes.

Verification: 100 native/reveal tests, all four workspace typechecks, touched ESLint and ten production-build Windows Electron scenarios passed. Actual preview and live captures show signed and repeated custom d4 labels alongside standard dice; both clients display the same recorded physical indices and labels, and a GM-private custom throw is absent on the player. The original integration remains untouched.

Native material and local design provenance: the independent finish recipes and procedural albedo generator use no imported images. Five existing material identifiers (plastic, metal, wood, glass, stone) and four texture options (none, marble, paper, cloudy) map to the shared Three.js preview and tray. Label outlines and explicit empty edge color are retained. Transparent glass uses separate visible lettering. Studio reflections use Three.js RoomEnvironment and PMREM (the existing MIT dependency, no packaged HDR files). Local design library is validated and bounded to 32 designs per player. Campaign links are isolated by campaign and player. Equip and link operations only change local presentation. Explicit world designs, role presets and shared throws bypass personal defaults. Host faces and scores remain unchanged. Actual DSN visual parity remains open.

Material/library acceptance: 109 native/reveal tests, touched ESLint and all four workspace typechecks passed. Eleven Windows Electron scenarios passed with studio lighting; the final rebuilt personal/published/linked campaign design scenario passed again, showing local equip isolation, shared glass and cloudy texture, and preserved custom score labels. Captures of metallic marble and shared glass were inspected. No installer or Linux verification yet.

## Local motion and sound

Open **Sessão → Dados 3D → Movimento e som**. Each player can disable animation, set launch force (gentle, normal or strong), choose 1×, 1.5× or 2× playback, and adjust collision volume. The initial settings preserve normal motion and silence. Force and speed apply at launch. Speed scales the time submitted to the existing fixed-step worker. Muting stops current sounds. Disabling playback also cancels queued rolls and releases pending chat immediately. Hidden windows and reduced motion suppress both sound and animation.

The worker reports the simulation time, surface, pan and summed normal impulse for each newly contacting body pair. Resting contacts and the final orientation correction never generate repeated strikes. The renderer selects an available decoded recording and falls back to a synthesized Web Audio buffer when needed. It drops quiet contacts and limits collision playback to four new strikes per frame and eight simultaneous voices. Actual output timing depends on frame delivery and the audio device. There is no acoustic parity claim.

Provenance for this step covers the native physics and preference changes, `native/contact-audio.ts`, `NativeDicePlaybackPanel.tsx`, playback and settings integration, and their tests. Independently authored under MIT using the existing Cannon-es solver and browser Web Audio API. No imported samples, new dependency, Host, IPC, network or campaign database changes. See decision 0264.

## Recorded rolls, shared tray and profiles

The admission adapter now handles projected initiative, saves, hit dice, spell and trait damage, healing, monster actions, reactions, rerolls, recharge, scrolls, items, summoning, inspiration, environmental rolls, travel, crafting, trinkets and ability scores. It skips fixed results, unused healing and duplicate redirected damage. Reactions without physical sides or recorded terms stay in text. Six ability scores use two batches of three complete sets, admitted together only when both queue slots are available. Other oversized throws still fall back to text. The combat tracker receives the previous projected roster during initiative playback.

In **Dados na mesa**, place dice as before. On the map, click to select, drag to move, or Shift-drag to throw. The selection button also supports keyboard activation. A matching pending throw uses the existing parked-dice intent. Revisions and ownership remain Host-controlled. Unrolled dice display their type. Settled miniatures follow the shared positions, including a two-die percentile display. The local collapse control leaves shared state intact. The live simulation temporarily replaces the parked view. A grouped launch uses the first recorded origin and a collision-safe formation. Confetti or sparkles use at most one eligible die per throw, with shared effects taken directly from the Host.

**Perfis** saves up to 16 named snapshots of equipped styles per player. JSON files contain a format identifier, profile name, shape, design name, validated style fields and optional face artwork and effects. Import is limited to 1 MiB and does not equip automatically. Applying a profile replaces the local equipment selection in a single write, reusing matching designs. Existing designs and campaign links remain available.

The bevel construction, admission changes, `native/settlement-effects.ts`, `NativeSharedTray.tsx`, `NativeDiceProfiles.tsx`, and supporting renderer, library, store and panel changes are independently authored under MIT from native geometry and existing VTT contracts. Bevels join inset face polygons across paired edges and close each vertex ring. The original face order and support planes are retained. No third-party renderer code or media was imported.

Verification scope: the motion and sound step passed 113 focused tests and the new two-client Windows audio scenario. The broader run passed nine scenarios and failed three during session setup or cleanup. Later roll coverage, shared tray gestures, effects, bevels and profiles await runtime verification. Linux and installer checks remain open.

## Bundled media integration

Open **Sessão → Dados 3D → Aparência** to select a default pattern and a reflection environment. A design's explicit pattern takes priority. Wood and metal use their matching maps in automatic mode. The Foyer HDR is the initial environment, with Shanghai Bund, Warm Restaurant Night and the generated studio also available. The standard d2 initially shows coin artwork with its recorded number. Optional d6 pips leave custom face labels untouched. These settings apply to the local preview, live throws and parked dice. They are scoped to a player and campaign and excluded from portable design files.

In **Movimento e som**, raise the volume to enable recordings. Select felt, metal, wood table or wood tray and use the listening buttons to audition a recording locally. Coin, wood, metal and plastic use the supplied impact banks. Glass uses the Kenney alternatives. Stone has a synthesized die contact. A late decode can only affect future impacts. The optional nine celebration sounds and animated Thormund model follow eligible settlement effects. The GLB is a static effect asset animated by the renderer. It does not supply die geometry or a result. Both extras default to off.

The new media loading, canvas composition, HDR filtering, sound selection and model motion in `native/media.ts`, `native/surface-art.ts`, `native/studio-lighting.ts`, `native/contact-audio.ts`, `native/thormund.ts` and the renderer adapters are independently authored MIT code. The media stays unchanged under [its own credits and terms](../../public/dice-assets/README.md) with [per-file provenance](../../public/dice-assets/manifest.json). The local integration uses the supplied assets under the maintainer's authorization. Public release review remains open. No external URLs, Host changes or new dependencies are needed.

## Personal face artwork and effects

In **Dados personalizados**, choose a physical face, add a symbol or image, set the number color and preview a settlement effect. Save and equip the design or link it under **Dados da campanha**. **Aparência** can show the local design together with the campaign's signed scores. A repeated score can have different artwork on each face. The d4 repeats the mark at the corresponding tip. A d100 design has separate tens and units. An override takes priority over coin artwork or pips on that face. The recorded value stays visible.

Local PNG, JPEG and WebP images up to 4 MiB are reduced to 42 × 42 RGBA pixels. Profiles include those pixels without file paths or remote references. Earlier profiles without face fields still load. On an eligible public throw the first matching face can trigger sparkles, confetti, a vortex, embers, frost or shattered glass. Table effects have priority within a batch. Shared throws retain their Host settings.

`native/face-art.ts`, `NativeFaceEditor.tsx`, the new particle motion and the extensions to the local library, preview and playback are independently authored MIT code using Canvas, Web Animations and the supplied media credited above. These edits stay in the renderer. Runtime and visual review are pending.
