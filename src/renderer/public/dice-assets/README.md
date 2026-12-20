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
[Kenney Impact Sounds](https://kenney.nl/assets/impact-sounds).
`effects/audio/music-jingles/`: 17 short hit jingles from
[Kenney Music Jingles](https://kenney.nl/assets/music-jingles).
They are CC0 audition candidates for glass impact, magical sounds and
critical success/failure. The included pack license texts retain full credits.
They are not asserted to match the original nine DSN effect recordings, and
should be auditioned before assigning defaults.

## Not imported into the MIT source tree

- Original DSN special-effect MP3s: source credits ZapSplat, and two files
  expose Adobe Soundbooth metadata. [ZapSplat's terms](https://www.zapsplat.com/license-type/standard-license/)
  permit embedded software use but prohibit sharing raw assets; the public
  source repository is a separate distribution concern.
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
