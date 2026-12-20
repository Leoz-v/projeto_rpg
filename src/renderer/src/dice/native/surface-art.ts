import { CanvasTexture, type MeshPhysicalMaterial } from 'three';
import type { DieGeometry } from './geometry';
import { faceSlot, type FaceArt } from './face-art';
import type { NativeDiceMaterial, NativeDiceTexture } from './materials';
import { mediaImage, type DiceMedia } from './media';

type Artwork = {
  material: NativeDiceMaterial; texture: NativeDiceTexture; labelColor: string;
  media: DiceMedia; faceLabels?: readonly string[] | undefined; faces?: FaceArt | undefined;
};

/** Patch the material and label canvases shared by all clones of a visual.
 * The generated version stays usable while images decode. */
export function installSurfaceArt(geometry: DieGeometry, style: Artwork, surface: MeshPhysicalMaterial,
  body: CanvasTexture | null, labels: readonly (CanvasTexture | null)[], redraw: () => void) {
  let disposed = false;
  const { material, texture, media } = style;
  const pattern = texture !== 'none' ? texture : media.pattern !== 'auto' ? media.pattern
    : material === 'wood' || material === 'metal' ? material : undefined;
  function use(path: string, apply: (image: HTMLImageElement) => void) {
    void mediaImage('textures/' + path).then(image => {
      if (disposed) return;
      apply(image);
      redraw();
    }).catch(() => { /* Preserve procedural artwork. */ });
  }
  if (body && pattern) {
    const path = pattern === 'bronze' ? 'bronze/bronze01.png' : pattern + '.png';
    use(path, image => {
      const canvas = body.image as HTMLCanvasElement;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.globalCompositeOperation = pattern === 'marble' || pattern === 'stars' ? 'screen' : 'overlay';
      ctx.globalAlpha = 0.78;
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = pattern === 'bronze' || pattern === 'fire' || pattern === 'stainedglass' ? 0.55 : 0.16;
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      ctx.restore();
      body.needsUpdate = true;
    });
    if (['dragon', 'feather', 'glitter', 'lizard', 'metal', 'paper', 'stainedglass'].includes(pattern)) {
      use(pattern + '-bump.png', image => {
        surface.bumpMap = new CanvasTexture(image);
        surface.bumpScale = 0.024;
        surface.needsUpdate = true;
      });
    }
  }
  // A custom score array is authoritative even on a six-sided shape.
  if (!style.faceLabels && ((geometry.kind === 'd6' && media.pips) || (geometry.kind === 'd2' && media.coin))) {
    const coin = geometry.kind === 'd2';
    for (const [i, face] of geometry.faces.entries()) {
      const map = labels[i];
      const value = face.value;
      if (!map || value === null) continue;
      const mark = style.faces?.[faceSlot(geometry.kind, value)];
      if (mark?.glyph || mark?.pixels || mark?.color) continue;
      use(coin ? (value === 1 ? 'coin/heads.webp' : 'coin/tail.webp') : 'pips/d6-' + String(value) + '.png', image => {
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
    surface.bumpMap?.dispose();
  };
}
