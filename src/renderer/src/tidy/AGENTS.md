# Repository instructions

## Upstream visual and structural fidelity

This directory (`src/renderer/src/tidy/`) is the in-tree React port of [kgar/foundry-vtt-tidy-5e-sheets](https://github.com/kgar/foundry-vtt-tidy-5e-sheets) inside `projeto_rpg`, not a redesign.

- Port original Svelte markup into React faithfully, preserving hierarchy, classes, component states and responsive behavior.
- Reuse original CSS, assets, dimensions and design tokens. Prefer the original component's selectors over new styling.
- Restrict compatibility overrides to demonstrated technical necessities of the standalone host. Record the specific reason; do not tune appearance speculatively.
- Document unavoidable Foundry dependencies rather than invent visual replacements. For restricted artwork, the approved replacement collection is [Game-icons.net](https://github.com/game-icons/icons); preserve native sizing and theme behavior and record source, author, license and modifications in [ASSET_LICENSES.md](ASSET_LICENSES.md). Keep unavailable data unknown and preserve host permissions and behavior. Missing or restricted assets are explicit parity blockers.
- Reference the corresponding upstream source file(s) and commit in every PR. For changes without a corresponding upstream component, explain why and identify the integration boundary.
- Distinguish source-level alignment from actual rendered equivalence. Record what checks were run and what remains unverified; do not claim visual parity from successful compilation or source assertions alone.

For upstream comparison, pin a commit, inspect the original Svelte component and applicable CSS, and translate only the host-dependent parts. A screenshot may identify a discrepancy, but the upstream source is the implementation specification.

Run the host's `pnpm typecheck`, `pnpm test src/renderer/src/tidy`, and relevant Electron E2E tests from the repository root. These sheets are part of the renderer; do not generate or commit a separate distribution. Keep the IPC and rules boundary intact and preserve the asset license notices.
