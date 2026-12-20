# Native 3D dice

This branch starts from Projeto RPG before the previous Dice So Nice import. The prior integration remains a local behavioral reference; this branch does not inherit its commits or code. All newly written code follows the VTT's MIT license. Dependencies and media require their own verified licenses. Nothing here is a legal certification or a finished feature.

## Implementation boundary

The renderer presents an explicit result supplied by the authoritative Host. It must never change the outcome, infer a missing face from a total, disclose concealed results, or replay history. Keep the existing VTT UI and normal automatic roll flow; the dice system is native, without a separate plugin or Foundry compatibility layer.

Develop independently from behavioral requirements, public mathematical material and permissive libraries. Do not read or copy the AGPL renderer implementation during replacement authoring. Maintain the provenance log as modules are added. Before publishing, review all retained content and dependencies, verify ancestry, and run the actual app on Windows and Linux.

## Milestones

- [x] M1a: mathematically generated geometry, predetermined face orientation, indexed CPU mesh and per-face UVs.
- [x] M1b: Three.js adapter, locally generated numerals including d4 tip labels and a visible preview in Sessão → Dados 3D → Aparência. Preview, live rolls and parked results use the same bevelled solids.
- [x] M2a: independent Cannon convex rigid-body physics with table walls, fixed timestep, collision counts, bounded batches and authoritative final orientation; native Three.js tray and basic live playback.
- [ ] M2b (partial): dedicated physics worker, percentile pairs, d3 geometry, bevelled hulls, directed launches, adjustable force and speed, and recorded contact audio with synthesis fallback. GLB bodies use native collision hulls. Non-standard collision geometry and calibrated visual, acoustic and timing comparison remain open.
- [x] M3a: recovered original Host rules, protocol, database, networking, chat reveal and native session/Quadrone controls (see RECOVERED-HOST.md and RECOVERED-UI.md).
- [x] M3b (initial): native projected roll, tray_throw, d20, NPC test, damage, attack and force-save records feed the tray; the chat reveal controller is connected with bounds, privacy cancellation, history/resync filtering and reduced-motion fallback.
- [ ] M3c (partial): expanded recorded roll categories, initiative masking, typed damage styles, grouped effects and persistent poses. Review remaining custom identity and reveal cases, partial redactions and reconnect behavior.
- [ ] M4 (partial): six themed sets, Spectrum face artwork, five base materials, six optional coatings, bundled color, bump, normal and roughness maps, animated patterns, pips, coin artwork, configurable outlines and edges, studio or HDR reflections, three quality presets, tray shadows, playback settings, adjustable dismissal and audio previews. Device and performance review remain open.
- [ ] M5 (partial): campaign custom dice on standard convex shapes with immutable signed face labels, interactive preview, local design library, equipment, campaign links, per-face symbols, images and colors, three body cuts, GLB templates and import, named appearance profiles and JSON import/export. Arbitrary shapes outside the supported hulls remain open.
- [ ] M6 (partial): direct pickup of settled public free dice, persistent shared dice, local collapse, on-map pending slots, keyboard controls, movement and variable-power single/group throws. Review interaction and layout across clients.
- [ ] M7 (partial): recorded impacts, shared confetti and sprite sparkles, public role effects, ten local effects with ordered result rules, optional Thormund flyby and local celebration tracks. Behavioral parity work remains.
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
Live acceptance: up to 16 standard dice per batch, queue capped at 2, explicit Host faces only, no inference from total or formula. Custom dice without an immutable valid face snapshot, unsupported shapes and oversized physical batches use immediate text. Other unimplemented chat categories remain text. The worker records each fixed-step throw before playback. A symmetry of the hull maps the Host result onto the natural resting face from the first frame, including the inverted reading direction of d4 tips. A constant world rotation levels any remaining tilt. No end-of-roll rotation is appended. Contact sounds follow the recorded timeline. Stacked dice and very short simulation budgets can still require positional separation. First two-client Windows test verified three colliding dice with identical recorded faces, GM-only filtering and reduced-motion fallback. No physical/audio parity claim.

Verification for M2a/M3b: 70 native physics, mesh, preview, admission, preference and reveal tests passed; full project typecheck and touched ESLint passed. Seven Electron regression scenarios (Host/chat, native session settings, Quadrone, static preview and live physics) passed; final rebuilt live test passed again with the conservative fixed/custom damage fallback. Screenshot in the local test output verified multiple visible settled dice. The original reference checkout was not changed.


Worker and standard dice extension provenance: the typed worker protocol, handler, client and tests are independently authored under MIT on top of our own native kernel. The original mathematical geometry now includes d3 and a distinct percentile ones die. The admission adapter uses the explicit Host-recorded percentile result and counts both physical dice against the batch cap. Worker failure/cancellation releases chat and terminates the simulation; only one frame request may be outstanding. No Node worker, IPC extension, network call or additional dependency.

Worker and dice-pair acceptance: 87 native/reveal tests passed, including all percentile boundary cases and the 16-physical-die limit. Production electron-vite emits a separate worker bundle. Nine Windows Electron scenarios passed, including public/private synchronized physics, an intentionally stalled worker followed by a successful roll, and ordinary d10 plus d3/d100 pairs matching the Host. The final preview controls were rebuilt and verified separately. Inspected captures show four physical dice for one percentile pair, one d3 and one d10. No Linux or installer verification yet; no visual parity claim.

Custom campaign dice: the native adapter uses the existing Host-recorded physical face index and immutable array of scores, never the effective score or a mutable campaign catalog. Values may be negative, zero or repeated; all six existing campaign shapes (d4, d6, d8, d10, d12, d20) render together with ordinary dice. Damage and modifier records retain their original labels; fixed results remain non-animated. Missing/inconsistent snapshots use text only. The preview and live tray share the same authored face-text factory, with bounded labels and cache keys incorporating the ordered label array. The appearance panel previews campaign designs by physical face without producing a roll. These additions were independently written under MIT; no Host, database, protocol, dependency or media changes.

Verification: 100 native/reveal tests, all four workspace typechecks, touched ESLint and ten production-build Windows Electron scenarios passed. Actual preview and live captures show signed and repeated custom d4 labels alongside standard dice; both clients display the same recorded physical indices and labels, and a GM-private custom throw is absent on the player. The original integration remains untouched.

Native material and local design provenance: the independent finish recipes and procedural albedo generator use no imported images. Five existing material identifiers (plastic, metal, wood, glass, stone) and four texture options (none, marble, paper, cloudy) map to the shared Three.js preview and tray. Label outlines and explicit empty edge color are retained. Transparent glass uses separate visible lettering. Studio reflections use Three.js RoomEnvironment and PMREM (the existing MIT dependency, no packaged HDR files). Local design library is validated and bounded to 32 designs per player. Campaign links are isolated by campaign and player. Equip and link operations only change local presentation. Explicit world designs, role presets and shared throws bypass personal defaults. Host faces and scores remain unchanged. Actual DSN visual parity remains open.

Material/library acceptance: 109 native/reveal tests, touched ESLint and all four workspace typechecks passed. Eleven Windows Electron scenarios passed with studio lighting; the final rebuilt personal/published/linked campaign design scenario passed again, showing local equip isolation, shared glass and cloudy texture, and preserved custom score labels. Captures of metallic marble and shared glass were inspected. No installer or Linux verification yet.

## Local motion and sound

Open **Sessão → Dados 3D → Movimento e som**. Each player can disable animation, set launch force (gentle, normal or strong), choose 1×, 1.5× or 2× playback, and adjust collision volume. New players start with the high arc, 75% volume, felt impacts and a sparkle sound on eligible celebrations. Stored playback preferences, including an explicit mute, take precedence. Force and speed apply at launch. Speed scales the time submitted to the existing fixed-step worker. Muting stops current sounds. Disabling playback also cancels queued rolls and releases pending chat immediately. Hidden windows and reduced motion suppress both sound and animation.

The worker reports the simulation time, surface, pan and summed normal impulse for each newly contacting body pair. Resting contacts and the final orientation correction never generate repeated strikes. The renderer selects an available decoded recording and falls back to a synthesized Web Audio buffer when needed. It drops quiet contacts and limits collision playback to four new strikes per frame and eight simultaneous voices. Actual output timing depends on frame delivery and the audio device. There is no acoustic parity claim.

Provenance for this step covers the native physics and preference changes, `native/contact-audio.ts`, `NativeDicePlaybackPanel.tsx`, playback and settings integration, and their tests. Independently authored under MIT using the existing Cannon-es solver and browser Web Audio API. No imported samples, new dependency, Host, IPC, network or campaign database changes. See decision 0264.

## Recorded rolls, shared tray and profiles

The admission adapter handles projected initiative, saves, hit dice, spell and trait damage, healing, monster actions, reactions, rerolls, recharge, scrolls, items, summoning, inspiration, environmental rolls, travel, crafting, trinkets and ability scores. It skips fixed results, unused healing and duplicate redirected damage. Reactions without physical sides or recorded terms stay in text. Ordinary free rolls use recorded term faces when available. Shared, custom and world dice retain their individual snapshots. The combat tracker receives the previous projected roster during initiative playback.

Rolls of 17–32 physical dice use two throws when both queue slots are available. Both halves are validated before playback. Each percentile pair stays together and each half of an ability roll has three complete sets. The two throws share one chat reveal and at most one celebration. Only the final throw remains for pickup on eligible public free rolls. Larger or unsupported rolls and rolls without sufficient queue space stay in chat. If a projected entry loses dice or changes its visible presentation while queued or displayed, playback is cancelled even when the chat ID survives. This batching and projection logic is original MIT renderer code with no protocol changes.

In **Dados na mesa**, place dice as before. On the map, click to select, drag to move, or Shift-drag to throw. The selection button also supports keyboard activation. A matching pending throw uses the existing parked-dice intent. Revisions and ownership remain Host-controlled. Unrolled dice display their type. Settled miniatures follow the shared positions, including a two-die percentile display. The local collapse control leaves shared state intact. The live simulation temporarily replaces the parked view. A grouped launch uses the first recorded origin and a collision-safe formation. Confetti or sparkles use at most one eligible die per throw, with shared effects taken directly from the Host.

**Perfis** saves up to 16 named snapshots of equipped styles per player. JSON files contain a format identifier, profile name, shape, design name, validated style fields and optional body geometry, face artwork and effects. Import is limited to 2 MiB and does not equip automatically. Applying a profile replaces the local equipment selection in a single write, reusing matching designs. Existing designs and campaign links remain available.

The bevel construction, admission changes, `native/settlement-effects.ts`, `NativeSharedTray.tsx`, `NativeDiceProfiles.tsx`, and supporting renderer, library, store and panel changes are independently authored under MIT from native geometry and existing VTT contracts. Bevels join inset face polygons across paired edges and close each vertex ring. The original face order and support planes are retained. No third-party renderer code or media was imported.

Verification scope: the motion and sound step passed 113 focused tests and the new two-client Windows audio scenario. The broader run passed nine scenarios and failed three during session setup or cleanup. Later roll coverage, shared tray gestures, effects, bevels and profiles await runtime verification. Linux and installer checks remain open.

## Bundled media integration

Open **Sessão → Dados 3D → Aparência** to select a default pattern and a reflection environment. A design's explicit pattern takes priority. Wood and metal use their matching maps in automatic mode. The Foyer HDR is the initial environment, with Shanghai Bund, Warm Restaurant Night and the generated studio also available. The standard d2 initially shows coin artwork with its recorded number. Optional d6 pips leave custom face labels untouched. These settings apply to the local preview, live throws and parked dice. They are scoped to a player and campaign and excluded from portable design files.

In **Movimento e som**, adjust the master volume and the relative volume of celebrations. Select felt, metal, wood table or wood tray and use the listening buttons to audition a recording locally. Coin, wood, metal and plastic use the supplied impact banks. Glass uses the Kenney alternatives. Stone has a synthesized die contact. A late decode can only affect future impacts. The optional nine celebration sounds and animated Thormund model follow eligible settlement effects. The GLB is a static effect asset animated by the renderer. It does not supply die geometry or a result. Thormund is off by default.

The new media loading, canvas composition, HDR filtering, sound selection and model motion in `native/media.ts`, `native/surface-art.ts`, `native/studio-lighting.ts`, `native/contact-audio.ts`, `native/thormund.ts` and the renderer adapters are independently authored MIT code. The media stays unchanged under [its own credits and terms](../../public/dice-assets/README.md) with [per-file provenance](../../public/dice-assets/manifest.json). The local integration uses the supplied assets under the maintainer's authorization. Public release review remains open. No external URLs, Host changes or new dependencies are needed.

## Personal face artwork and effects

In **Dados personalizados**, choose a physical face, add a symbol or image, set the number color and preview a settlement effect. Save and equip the design or link it under **Dados da campanha**. **Aparência** can show the local design together with the campaign's signed scores. A repeated score can have different artwork on each face. The d4 repeats the mark at the corresponding tip. A d100 design has separate tens and units. An override takes priority over coin artwork or pips on that face. The recorded value stays visible.

Local PNG, JPEG and WebP images up to 4 MiB are reduced to 42 × 42 RGBA pixels. Profiles include those pixels without file paths or remote references. Earlier profiles without face fields still load. On an eligible public throw the first matching face can trigger sparkles, confetti, a vortex, embers, frost, shattered glass, lightning, divine light, darkness or a double spiral. Table effects have priority within a batch. Shared throws retain their Host settings.

`native/face-art.ts`, `NativeFaceEditor.tsx`, the new particle motion and the extensions to the local library, preview and playback are independently authored MIT code using Canvas, Web Animations and the supplied media credited above. These edits stay in the renderer. Runtime and visual review are pending.

## Body models and graphics quality

In **Dados personalizados → Modelo 3D**, choose **Clássico**, **Arestas vivas** or **Chanfro largo**. Drag the preview or focus it and use the arrow keys. Home or **Voltar à face** restores the selected face. Selecting another face also resets the view. Inspection rotation stays in the preview.

1. Choose a shape and cut, then use **Baixar molde** to export a bare GLB. The percentile pair uses one template.
2. Edit the edges and corners inside the original hull. Keep the face centers flat, the original axes, scale and origin, and outward winding. Bake transforms into vertices. Export a single uncompressed GLB 2.0 mesh with one triangle primitive, up to 2,048 triangles and 2 MiB.
3. Use **Importar GLB**, inspect the faces, then save and equip. The importer reads the mesh's local positions and optional indices. It ignores scene transforms, materials, textures and animation. It checks the outer planes and samples the surface under each label. Inspect the result for holes and clipping. The design stores compact triangle coordinates. Native materials, decals, face values, orientation and collision hulls remain in use.

In **Aparência**, **Equilibrada** keeps the previous resolution and shadow settings. **Econômica** caps the canvas at 1× and 1,280 pixels on its longest side, uses the studio and skips bump maps. **Alta** requests 1.5–3×, capped at 3,072 pixels. Tray shadows can be switched off separately. These preferences stay local to the player and campaign.

`native/die-model.ts`, `native/model-file.ts`, `NativeModelEditor.tsx`, preview rotation and quality settings are independently authored MIT code using existing geometry and Three.js including its GLTFExporter. No new media or dependencies were added. GLB round trips, appearance and GPU performance await runtime review.

## Coatings and animated textures

Open **Dados personalizados** and choose a base material for the physical appearance and impact sound. **Revestimento** adds chrome, resin, velvet, thin-film iridescence, a frosted finish or a luminous surface. **Textura** can inherit the local default or use a design-specific pattern. The standard atlas adds eleven patterns, including lava, portal and watercolor. Try **Iridescente** with **Portal** and **Rotação**, or **Luminoso** with **Lava** and **Ascendente**.

**Animação** supports horizontal flow, upward motion, rotation and pulsing light at 0.25× to 3×. Only the body maps and light intensity move. The face scores and symbols stay fixed to their physical facets. The design and exported profile retain these choices. Explicit role or actor material and texture overrides take precedence. **Aparência → Animar texturas** pauses animation locally. Economy mode, hidden windows and reduced motion also pause it.

The renderer extracts individual tiles from the bundled standard and PBR atlases, preserving generated material fallbacks. Balanced uses 256-pixel PBR tiles and High uses 512. Economy skips the detail maps. One animation clock per canvas advances shared textures on redraw and requests additional frames only while active. `native/texture-atlas.ts`, `native/surface-motion.ts`, the material settings and the new SVG and Web Animations effects are independently authored MIT code. Existing media retains the credits and terms linked above. The renderer type check and production build passed. Visual behavior and GPU cost await runtime review.

## Themed sets and effect rules

Open **Sessão → Dados 3D → Perfis** to preview a set on any supported shape. **Equipar conjunto** chooses a local default for your rolls. Individual equipped designs and campaign links take priority. Choosing a set uses no design slots. A saved profile includes the active theme and any individual designs. Profiles created before themes still load.

The Spectrum set and the **Faces Spectrum** checkbox in **Dados personalizados** use the supplied LyncsCwtsh artwork. Native numerals stay visible on emblem faces, including 20 and percentile units. The d3 and d4 use gradient lettering. Signed campaign labels and individual face edits retain priority. Atlas lookup failure leaves the generated labels in place.

**Dados personalizados → Regras de efeito** supports up to four ordered conditions per design. Choose minimum, maximum, exact result, lower or upper threshold, parity or any result. Use **Subir** to promote a rule. Matching uses the recorded physical roll, including the complete 1–100 result for percentile dice and the original face index for repeated or signed scores. Public rolls use at most one effect per batch. A table effect takes priority, then an explicit face effect, then the first matching rule. Shared throws keep their Host settings.

`native/dice-themes.ts`, `NativeEffectRules.tsx`, the Spectrum composition, profile updates and roll matching are independently authored MIT code. The original Spectrum atlases retain the credits and terms in the media library. The renderer type check and production build passed in the main checkout. Interactive and two-client review of this step remain pending.

## Interactive dice

Place shared dice under **Sessão → Dados 3D → Dados na mesa**. Unrolled dice show a 3D preview of their type. On the map, click to select a group or drag a die to move it. Shift-drag and release in motion to throw. The last stroke sets direction and speed. A longer sweep in that direction adds momentum, and pausing softens the release. On touch screens, switch **Arrastar para mover** to **Arrastar para arremessar**. The mode stays active through subsequent throws. Press Esc during a drag to cancel. With a die focused, arrows move, Shift + arrows throw, R rolls, and Enter or Space toggles selection.

For map throws, a damped grip pulls full-size Cannon bodies toward the pointer. These bodies continue moving for up to half a second of simulated time while the Host and worker respond. The worker starts from their release transforms and velocities and advances through any ticks already shown. Only the rotation needed to display the Host face blends into the early tumble. Grip state stays local. Other clients use the recorded gesture.

The tray walls return part of the incoming speed on impact. Glancing hits continue along the wall and corner hits can rebound on both axes. Flicking a settled die also bounces it off the edges without changing its face.

During a pending roll, drag any pending die on the map or in chat to throw all remaining dice together. A click, tap or keyboard action throws only the chosen die. The Host presents the saved faces in formula order in one animation, skipping previously thrown slots. The renderer keeps the whole group inside the tray walls. Pending previews use only the die type and visible style preferences. Chat retains its text controls. Matching parked dice can also satisfy those slots. A changed tray revision or pending selection cancels the current gesture.

By default, your ordinary public free-roll dice remain available for 6 seconds after settling. Grab a die or focus it to keep it visible. Drag or flick to slide it locally, or use the arrow keys. Both parts of a percentile die travel together. **Rolar novo** requests a fresh public roll of one die of the selected type. It leaves the previous entry and modifiers alone. **Dispensar**, Esc while focused, a pending throw or the next animation clears the pickup controls. Private, sheet and custom rolls have no free-roll pickup controls. Chat release still happens at settlement.

`NativeSettledRoll.tsx`, the shared tray gestures, projection helpers and variable-strength launch changes are independently authored MIT code. They use existing Host intents and recorded playback data. The renderer never supplies a new face or changes a saved result. Pointer, touch and multi-client behavior await runtime review.

## Playback controls

The tray uses a straight overhead orthographic camera. The physical stage defines
the walls and pointer coordinates. Measure that stage when resizing, since the
map canvas extends two world units past each edge to draw lifted dice and shadows.
Camera padding never changes the throw distance or the position of a wall.

**Restaurar padrões** restores the local playback, media and interactive preferences and equips Céu astral across this player's campaigns. It keeps saved designs, profiles, campaign links and shared settings. The default enables visual celebrations, animated textures and shadows. Reduced motion still takes priority.

Spectrum decorations use the bundled atlas. The native renderer converts the black backing to transparency and fits the artwork to each shape while drawing its own numeric labels. Custom scores and individual face artwork retain priority.

**Sessão → Dados 3D** opens on **Aparência**. Personal settings, shared tray controls and campaign tools are grouped in the sidebar or a compact selector on narrow screens. A new local library starts with **Céu astral**. Selecting the table finish explicitly removes the theme. Existing designs, equipped profiles and campaign overrides retain their priority.

**Bandeja no mapa** controls local size (75–200%, default 150%), position and layer. The default area is centered at 90% of map width and 80% of map height. Drag the rectangle to position it, choose a preset or adjust the four sliders. Each dimension accepts 35–100%. The camera fits the die size to the available area when a full tray would otherwise clip. The throw preview uses equipped designs and sample values. These settings do not change the Host's dice, positions or results. The settings UI and local sizing changes are original MIT renderer code.

In **Movimento e som**, choose **Estilo de lançamento**. The default **Dispersão central** scatters dice from the center. **Rolagem lateral** rolls them inward from either side with forward spin. **Arco alto** tosses them from the near edge. **Queda vertical** drops them from varied heights. Aimed throws retain their recorded gesture. Each style uses the same collision simulation, time budget and Host face presentation.

**Testar lançamento** previews a fixed d20, d6 and d12 locally. Changing style, force or speed repeats the sample. The preview is silent and sends no messages to the table. The launch presets in `native/physics.ts` and `NativeThrowPreview.tsx` are independently authored MIT code using the existing worker and renderer.

Under **Sessão → Dados 3D → Movimento e som → Após a rolagem**, adjust the time dice stay visible after landing. **Tempo na mesa** defaults to 3.5 seconds and **Minhas rolagens livres** defaults to 6 seconds for dice you can pick up. Both accept 0–15 seconds. Disable **Ocultar automaticamente** to keep dice visible until dismissal or the next animation.

Use **Dispensar** or click the map to clear a result. Map clicks are enabled by default and can be disabled separately. Panning leaves dice in place. **Desaparecimento gradual** adds up to 1.5 seconds of fade after automatic or manual dismissal and defaults to 0.4 seconds. Chat and queued throws never wait for these delays. Preferences are local to the player and campaign.

`native/roll-dismissal.ts` and the playback panel and tray integration are independently authored MIT code using browser timers, pointer events and Web Animations. They add no dependencies or Host messages.
