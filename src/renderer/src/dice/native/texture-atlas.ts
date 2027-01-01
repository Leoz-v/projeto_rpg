import { z } from 'zod';
import { mediaBytes, mediaImage } from './media';

export const atlasPatterns = new Set([
  'alienrock', 'brick', 'fiber', 'fuel', 'hell', 'lava', 'portal', 'radial', 'stone', 'tile', 'watercolor',
]);

/** The dice tray and the token editor use the same two passes over the base tint. */
export function paintDicePattern(ctx: CanvasRenderingContext2D, image: CanvasImageSource, pattern: string, opacity?: number) {
  const { width, height } = ctx.canvas;
  ctx.save();
  ctx.globalCompositeOperation = pattern === 'marble' || pattern === 'stars' ? 'screen' : 'overlay';
  ctx.globalAlpha = 0.78;
  ctx.drawImage(image, 0, 0, width, height);
  ctx.globalCompositeOperation = 'source-over';
  const strong = atlasPatterns.has(pattern) || pattern === 'bronze' || pattern === 'fire' || pattern === 'stainedglass';
  ctx.globalAlpha = opacity ?? (strong ? 0.55 : 0.16);
  ctx.drawImage(image, 0, 0, width, height);
  ctx.restore();
}
const size = z.number().int().nonnegative().max(4096);
const Atlas = z.object({
  frames: z.record(z.string(), z.object({
    rotated: z.boolean(), frame: z.object({ x: size, y: size, w: size, h: size }),
  })),
});
type AtlasName = 'standard' | 'pbr-maps' | 'spectrum-0' | 'spectrum-1';
const indices = new Map<AtlasName, Promise<z.infer<typeof Atlas>>>();

/** Only the requested tile becomes a GPU texture. Atlas indices are bundled media. */
export async function atlasTile(doc: Document, name: AtlasName, tile: string, resolution: number) {
  const path = 'textures/atlases/' + name;
  let index = indices.get(name);
  if (!index) {
    index = mediaBytes(path + '.json').then(bytes => Atlas.parse(JSON.parse(new TextDecoder().decode(bytes)) as unknown));
    indices.set(name, index);
  }
  const [data, image] = await Promise.all([index, mediaImage(path + '.webp')]);
  const entry = data.frames[tile + '.webp'];
  if (!entry || entry.rotated) throw new Error('Unsupported texture frame');
  const { x, y, w, h } = entry.frame;
  if (!w || !h || x + w > image.naturalWidth || y + h > image.naturalHeight) throw new Error('Invalid texture frame');
  const canvas = doc.createElement('canvas');
  canvas.width = canvas.height = resolution;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Texture canvas unavailable');
  ctx.drawImage(image, x, y, w, h, 0, 0, resolution, resolution);
  return canvas;
}

/** Spectrum is decorative. Keep the actual numeral from the native label pass,
 * including 0 on percentile units and 20 on the heart-emblem face. */
export async function spectrumArt(doc: Document, kind: string, value: number) {
  const atlas = kind === 'd100' || (kind === 'd20' && value >= 8) ? 'spectrum-1' : 'spectrum-0';
  const shape = kind === 'd10ones' ? 'd10' : kind;
  const id = shape === 'd100' ? String(value).padStart(2, '0') : String(shape === 'd10' ? value % 10 : value);
  const tile = await atlasTile(doc, atlas, shape + '-' + id, 256);
  const ctx = tile.getContext('2d');
  if (!ctx) return tile;
  // The supplied tiles are additive artwork on black. Recover a straight-alpha
  // decal so unlit pixels reveal the die material, including inside the lines.
  const image = ctx.getImageData(0, 0, tile.width, tile.height);
  const pixels = image.data;
  let peak = 1;
  for (let i = 0; i < pixels.length; i += 4) {
    peak = Math.max(peak, pixels[i] ?? 0, pixels[i + 1] ?? 0, pixels[i + 2] ?? 0);
  }
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i] ?? 0, g = pixels[i + 1] ?? 0, b = pixels[i + 2] ?? 0;
    const light = Math.max(r, g, b);
    if (light < 9) { pixels[i + 3] = 0; continue; }
    pixels[i] = r * 255 / light;
    pixels[i + 1] = g * 255 / light;
    pixels[i + 2] = b * 255 / light;
    pixels[i + 3] = (pixels[i + 3] ?? 0) * Math.min(1, 1.65 * light / peak);
  }
  ctx.putImageData(image, 0, 0);
  // Reserve the numeral for the native label pass, including 10 vs 0.
  if (shape === 'd6') {
    const mask = ctx.createRadialGradient(128, 128, 49, 128, 128, 68);
    mask.addColorStop(0, '#000');
    mask.addColorStop(1, 'transparent');
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = mask;
    ctx.fillRect(0, 0, 256, 256);
  } else if (shape === 'd10' || shape === 'd100') ctx.clearRect(52, 75, 152, 114);
  else if (shape === 'd12') ctx.clearRect(53, 73, 150, 110);
  else if (shape === 'd8') ctx.clearRect(90, 80, 76, 104);
  else if (shape === 'd20' && value !== 20) ctx.clearRect(65, 94, 126, 102);
  return tile;
}
