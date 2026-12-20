import { CanvasTexture, type MeshPhysicalMaterial } from 'three';
import type { DieGeometry } from './geometry';
import { faceSlot, type FaceArt } from './face-art';
import type { NativeDiceMaterial, NativeDiceTexture } from './materials';
import { mediaImage, type DiceMedia, type DieFinish } from './media';
import { atlasPatterns, atlasTile, spectrumArt } from './texture-atlas';
import { animateSurface, type SurfaceClock } from './surface-motion';

type Artwork = {
  material: NativeDiceMaterial; texture: NativeDiceTexture; labelColor: string;
  finish: DieFinish;
  media: DiceMedia; faceLabels?: readonly string[] | undefined; faces?: FaceArt | undefined;
};

/** Patch the material and label canvases shared by all clones of a visual.
 * The generated version stays usable while images decode. */
export function installSurfaceArt(geometry: DieGeometry, style: Artwork, surface: MeshPhysicalMaterial,
  body: CanvasTexture | null, labels: readonly (CanvasTexture | null)[], redraw: () => void, clock?: SurfaceClock) {
  let disposed = false;
  const { material, texture, media, finish } = style;
  const { coating } = finish;
  const pattern = texture !== 'none' ? texture : finish.pattern !== 'auto' ? finish.pattern : media.pattern !== 'auto' ? media.pattern
    : material === 'wood' || material === 'metal' ? material : undefined;
  const canvas = body?.image as HTMLCanvasElement | undefined;
  const detail = media.quality !== 'economy';
  function load(source: Promise<HTMLImageElement | HTMLCanvasElement>, apply: (image: HTMLImageElement | HTMLCanvasElement) => void) {
    void source.then(image => {
      if (disposed) return;
      apply(image);
      redraw();
    }).catch(() => { /* Preserve procedural artwork. */ });
  }
  switch (coating) {
    case 'chrome':
      surface.setValues({ metalness: 1, roughness: 0.23, clearcoat: 0.85, transmission: 0, envMapIntensity: 1.6 });
      break;
    case 'resin':
      surface.setValues({ metalness: 0, roughness: 0.33, clearcoat: 1, clearcoatRoughness: 0.08, transmission: 0.23, thickness: 0.9, ior: 1.53 });
      break;
    case 'velvet':
      surface.setValues({ metalness: 0, roughness: 0.96, clearcoat: 0, transmission: 0, sheen: 1, sheenRoughness: 0.55 });
      surface.sheenColor.set(0xe3d0ff);
      break;
    case 'iridescent':
      surface.setValues({ iridescence: 1, iridescenceIOR: 1.45, iridescenceThicknessRange: [180, 680],
        metalness: 0.52, roughness: 0.34, clearcoat: 0.55 });
      if (detail) load(mediaImage('textures/noise-thin-film.webp'), image => {
        surface.iridescenceThicknessMap = new CanvasTexture(image);
        surface.needsUpdate = true;
      });
      break;
    case 'frosted':
      surface.setValues({ metalness: 0, roughness: 0.88, clearcoat: 0.12, clearcoatRoughness: 0.8,
        transmission: 0.5, thickness: 0.7, ior: 1.48 });
      break;
  }
  if (coating === 'luminous' || finish.motion === 'pulse') {
    surface.emissive.set(0xffffff);
    surface.emissiveMap = body;
    surface.emissiveIntensity = coating === 'luminous' ? 1.25 : 0.86;
  }
  const stop = clock && detail && media.animateTextures && finish.motion !== 'still'
    ? animateSurface(clock, surface, finish) : undefined;
  const relief = pattern && ['dragon', 'feather', 'glitter', 'lizard', 'metal', 'paper', 'stainedglass', 'alienrock', 'hell', 'lava', 'tile'].includes(pattern);
  if (canvas && detail) {
    const pbr = coating === 'base' || coating === 'luminous' ? material : coating;
    const tile = (name: string) => atlasTile(canvas.ownerDocument, 'pbr-maps', name + '_' + pbr, media.quality === 'high' ? 512 : 256);
    load(tile('roughnessMap'), image => {
      surface.roughnessMap = new CanvasTexture(image);
      surface.needsUpdate = true;
    });
    if (!relief && ['metal', 'stone', 'wood', 'velvet'].includes(pbr)) {
      load(tile('normalMap'), image => {
        surface.normalMap = new CanvasTexture(image);
        surface.normalScale.setScalar(0.38);
        surface.needsUpdate = true;
      });
    }
  }
  if (canvas && body && pattern) {
    const path = pattern === 'bronze' ? 'bronze/bronze01.png' : pattern + '.png';
    const atlas = atlasPatterns.has(pattern);
    load(atlas ? atlasTile(canvas.ownerDocument, 'standard', pattern, 256) : mediaImage('textures/' + path), image => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.globalCompositeOperation = pattern === 'marble' || pattern === 'stars' ? 'screen' : 'overlay';
      ctx.globalAlpha = 0.78;
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = atlas || pattern === 'bronze' || pattern === 'fire' || pattern === 'stainedglass' ? 0.55 : 0.16;
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      ctx.restore();
      body.needsUpdate = true;
    });
    if (detail && relief) {
      load(atlas ? atlasTile(canvas.ownerDocument, 'standard', pattern + '_bump', 256) : mediaImage('textures/' + pattern + '-bump.png'), image => {
        surface.bumpMap = new CanvasTexture(image);
        surface.bumpScale = 0.024;
        surface.needsUpdate = true;
      });
    }
  }
  // A custom score array is authoritative even on a six-sided shape.
  if (!style.faceLabels && finish.spectrum && geometry.kind !== 'd3' && geometry.kind !== 'd4') {
    const kind = geometry.kind;
    for (const [index, face] of geometry.faces.entries()) {
      const value = face.value;
      const map = labels[index];
      if (!map || value === null) continue;
      const mark = style.faces?.[faceSlot(kind, value)];
      if (mark?.color || mark?.glyph || mark?.pixels) continue;
      const target = map.image as HTMLCanvasElement;
      load(spectrumArt(target.ownerDocument, kind, value), image => {
        const ctx = target.getContext('2d');
        if (!ctx) return;
        ctx.save();
        ctx.globalCompositeOperation = 'destination-over';
        // A destination-over shadow paints in front of its own source.
        ctx.shadowColor = 'transparent';
        if (kind === 'd20' && value === 20) ctx.drawImage(image, 76, 94, 104, 96, 95, 86, 66, 61);
        else if (kind === 'd2') ctx.drawImage(image, 56, 28, 144, 144);
        else if (kind === 'd8' || kind === 'd20') ctx.drawImage(image, 19, 32, 218, 216);
        else if (kind === 'd10' || kind === 'd10ones' || kind === 'd100') {
          // The long diagonal of the kite runs from the first UV corner
          // toward the third. The atlas points straight up.
          ctx.translate(128, 163);
          ctx.rotate(Math.atan2(-230, -112));
          ctx.drawImage(image, -123, -118, 246, 236);
        } else if (kind === 'd12') ctx.drawImage(image, 18, 23, 220, 220);
        else ctx.drawImage(image, 14, 14, 228, 228);
        ctx.restore();
        map.needsUpdate = true;
      });
    }
  } else if (!style.faceLabels && ((geometry.kind === 'd6' && media.pips) || (geometry.kind === 'd2' && media.coin))) {
    const coin = geometry.kind === 'd2';
    for (const [i, face] of geometry.faces.entries()) {
      const map = labels[i];
      const value = face.value;
      if (!map || value === null) continue;
      const mark = style.faces?.[faceSlot(geometry.kind, value)];
      if (mark?.glyph || mark?.pixels || mark?.color) continue;
      const path = coin ? (value === 1 ? 'coin/heads.webp' : 'coin/tail.webp') : 'pips/d6-' + String(value) + '.png';
      load(mediaImage('textures/' + path), image => {
        const canvas = map.image as HTMLCanvasElement;
        const art = canvas.ownerDocument.createElement('canvas');
        const n = art.width = art.height = canvas.width;
        const paint = art.getContext('2d');
        const output = canvas.getContext('2d');
        if (!paint || !output) return;
        if (coin) {
          paint.drawImage(image, n * 0.077, n * 0.077, n * 0.846, n * 0.846);
          // Retain the recorded face alongside the illustrative coin face.
          paint.font = 'bold 58px Georgia, serif';
          paint.textAlign = 'center';
          paint.lineWidth = 8;
          paint.strokeStyle = '#291806';
          paint.fillStyle = '#fff4d2';
          paint.strokeText(String(value), n / 2, n * 0.82);
          paint.fillText(String(value), n / 2, n * 0.82);
        } else {
          paint.drawImage(image, 0, 0, n, n);
          paint.globalCompositeOperation = 'source-in';
          paint.fillStyle = style.labelColor;
          paint.fillRect(0, 0, n, n);
        }
        output.save();
        output.setTransform(1, 0, 0, 1, 0, 0);
        output.clearRect(0, 0, n, n);
        output.drawImage(art, 0, 0);
        output.restore();
        map.needsUpdate = true;
      });
    }
  }
  return () => {
    disposed = true;
    stop?.();
    surface.bumpMap?.dispose();
    surface.roughnessMap?.dispose();
    surface.normalMap?.dispose();
    surface.iridescenceThicknessMap?.dispose();
  };
}
