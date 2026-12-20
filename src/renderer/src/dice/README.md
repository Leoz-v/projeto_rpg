# Native 3D dice

This branch starts from Projeto RPG before the previous Dice So Nice import. The prior integration remains a local behavioral reference; this branch does not inherit its commits or code. All newly written code follows the VTT's MIT license. Dependencies and media require their own verified licenses. Nothing here is a legal certification or a finished feature.

## Implementation boundary

The renderer presents an explicit result supplied by the authoritative Host. It must never change the outcome, infer a missing face from a total, disclose concealed results, or replay history. Keep the existing VTT UI and normal automatic roll flow; the dice system is native, without a separate plugin or Foundry compatibility layer.

Develop independently from behavioral requirements, public mathematical material and permissive libraries. Do not read or copy the AGPL renderer implementation during replacement authoring. Maintain the provenance log as modules are added. Before publishing, review all retained content and dependencies, verify ancestry, and run the actual app on Windows and Linux.

## Milestones

- [x] M1a: mathematically generated geometry, predetermined face orientation, indexed CPU mesh and per-face UVs.
- [ ] M1b: actual renderer adapter, numerals, label placement (including d4), and visible preview.
- [ ] M2: bounded physics, collision playback and visual settle; no outcome generation.
- [x] M3a: recovered original Host rules, protocol, database, networking, chat reveal and native session/Quadrone controls (see RECOVERED-HOST.md and RECOVERED-UI.md).
- [ ] M3b: connect the native renderer to Host roll lifecycle; verify graphical once-only playback and visibility in two packaged clients.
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

The geometry uses normalized convex vertices and outward polygon faces. The d4 result is associated with the vertex above its supporting base; percentile tens are 00, 10, ..., 90. The Host must normalize percentile results and account for the linked ones die. The mesh produces portable indexed buffers without an external renderer dependency. These modules are an internal foundation, not a replacement renderer. Verification: 26 focused tests, per-file ESLint and isolated strict typecheck; full project typecheck passed after geometry.
