# Contributing to the Quadrone sheets

These sheets are part of the VTT renderer. Follow the [VTT contribution guide](../../../../CONTRIBUTING.md) and run commands from the repository root. There is no separate package or build.

```sh
pnpm typecheck
pnpm lint
pnpm test src/renderer/src/tidy
```

Run the relevant Electron end-to-end tests when changing sheet interactions. Keep rules, permissions and persistence in the host, and preserve the [asset](ASSET_LICENSES.md) and [font](assets/fonts/LICENSES.md) notices.
