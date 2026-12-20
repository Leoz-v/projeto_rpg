# Native dice media library

This is a **media-only** collection for the independent MIT VTT dice renderer.
No Dice So Nice JavaScript, runtime, module manifest, or Foundry branding is
included. Vite serves these files from its public directory; use
`./dice-assets/<path>` relative to the renderer page (not a network URL).
`manifest.json` records every media file, its source, grant, SHA-256 and, for
historical DSN material, Git blob. The renderer code must explicitly load these
resources. Their presence does not enable an effect or alter a roll.

## Original historical assets

- `audio/dicehit/`: 45 exact original collision samples (6 coin, 15 plastic,
  12 metal, 12 wood). `audio/{felt,metal,wood_table,wood_tray}/`: 30 exact
  original surface recordings. These are the 75 source WAVs used to construct
  the original DSN sound atlases, not synthesized replacements. They remain
  individual, unchanged WAVs; select appropriate, short variations by material
  and surface rather than queueing whole atlases. Glass/stone may need additional
  separate recordings; do not claim an original material variant that is absent.
- `textures/`: 34 exact historical DSN/3DDiceRoller PNGs (including color/bump
  maps, clouds, marble, wood, paper, fire, glitter and coin faces) plus 18
  classic d6 pip PNGs in `textures/pips/`. Individual maps are intentionally
  used rather than mixed modern texture atlases whose complete rights are unclear.
- `environments/`: two original 1K RGBE maps, Shanghai Bund by Greg Zaal and Warm
  Restaurant Night by Greg Zaal and Jarod Guest, matched against the Poly Haven
  published MD5s (682071576d231d9ed36309cbe511309f and
  484f0fe0ce07ae50b9374e0481c617ca).
- `fonts/`: VTT Dice Symbols, an independently modified Signika numeric subset
  with our own compass glyph. See the included OFL text; no Foundry font or logo.

## Third-party grants and attribution

51 original WAVs and 34 textures match MajorVictory's [3DDiceRoller repository
at the pinned commit](https://github.com/MajorVictory/3DDiceRoller/tree/6cfd2191e18b02997a78495b6b301bc72fac9e85),
whose [Unlicense](https://github.com/MajorVictory/3DDiceRoller/blob/6cfd2191e18b02997a78495b6b301bc72fac9e85/LICENSE)
is preserved here. The historical repository grant is evidence of permission;
individual recording ownership was not otherwise documented.

24 metal/wood WAVs and 18 pip maps are from Dice So Nice by Simone and JDW,
commit [d8d7322 (2020)](https://gitlab.com/riccisi/foundryvtt-dice-so-nice/-/tree/d8d7322bbfbc3855f61fcda63e20820648fcbb2e).
The [README at that revision](https://gitlab.com/riccisi/foundryvtt-dice-so-nice/-/blob/d8d7322bbfbc3855f61fcda63e20820648fcbb2e/README.md)
expressly declared [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/),
alongside a reference to Foundry's limited module-development license. These
files are unmodified, non-branded binary media, not derived code. This grant
is relied on only for the contributors' own material, not third-party IP;
specific recording ownership is not independently documented. Preserve attribution,
license links and provenance. The public-release rights review remains open.

The two HDRIs are [CC0](https://polyhaven.com/license) from
[Poly Haven](https://polyhaven.com/). No change to the VTT's code license.

## Compatible SFX alternatives (not original DSN assets)

`effects/particles/`: 41 CC0 transparent particle sprites from
[Kenney Particle Pack](https://kenney.nl/assets/particle-pack) 1.1:
glow, magic, sparks, stars, twirls, smoke, and impact marks. Use tinting and
a blend mode in the native Three.js effects. These are alternative art.

`effects/audio/impact-sounds/`: 5 light glass and 5 bell impact recordings from
[Kenney Impact Sounds](https://kenney.nl/assets/impact-sounds), CC0 optional
alternatives. User rejected Kenney Music Jingles; all 17 were removed rather
than assigned as defaults.

## Original special-effect audio (local evaluation)

`effects/audio/dsn/` contains all nine byte-identical original MP3s from
Dice So Nice 6.4.6 by Simone and JDW, pinned at
[4a580b875fadd7022934d903cc114ed5160e5beb](https://gitlab.com/riccisi/foundryvtt-dice-so-nice/-/tree/4a580b875fadd7022934d903cc114ed5160e5beb/module/sfx/sounds).
The [historical SFX commit](https://gitlab.com/riccisi/foundryvtt-dice-so-nice/-/commit/16f74d5e53e98a928be16c9fdb1b1e4aafad7a35)
introduced the nine sounds and additional audio credit to ZapSplat. The
current source does not identify which sound is from which contributor;
hit_glass and sparkles carry Adobe Soundbooth copyright metadata. Files are
unmodified. Retain credit to Dice So Nice (Simone and JDW) and ZapSplat
(https://www.zapsplat.com/). No claim of MIT/CC0 relicensing is made.

[ZapSplat standard terms](https://www.zapsplat.com/license-type/standard-license/)
allow embedded use in completed software, but restrict raw redistribution
and automated acquisition. The user requested the original media in this
local checkout for parity. Public Git distribution and release authorization
remain unresolved; do not publish this commit or a release containing these
files until the necessary recording rights are established.

## Not imported into the MIT source tree

- Foyer HDRI by Joost Vanhoutte, the Thormund animated GLB, original four SFX
  textures, the bronze theme, current mixed-content texture atlases and
  modern cubemap/noise maps: an adequate independently redistributable grant
  for every component was not established. Originals remain in the older
  evaluation checkout. Source replacements or permission are still needed.
- Foundry-branded maps and font, obsolete authoring images, language JSON,
  third-party JS/decoder binaries, and artwork not relevant to the VTT.
  Use the existing native VTT/Three loaders where needed.

Nothing here changes Host authority, the MIT code boundary, or live roll
behavior. Assets are kept separate from code so other work can proceed without
a merge conflict. Use the manifest and actual file paths for integration.
