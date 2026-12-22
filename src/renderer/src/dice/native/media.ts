import { z } from 'zod';

export const patterns = {
  auto: 'Do design', marble: 'Mármore', paper: 'Papel', cloudy: 'Nuvens', wood: 'Madeira',
  metal: 'Metal', dragon: 'Escamas de dragão', feather: 'Penas', fire: 'Fogo', glitter: 'Glitter',
  ice: 'Gelo', lizard: 'Réptil', stainedglass: 'Vitral', water: 'Água', astral: 'Astral',
  stars: 'Estrelas', skulls: 'Caveiras', tiger: 'Tigre', leopard: 'Leopardo', cheetah: 'Guepardo',
  speckles: 'Salpicado', bronze: 'Bronze de Thylea',
  alienrock: 'Rocha alienígena', brick: 'Tijolos', fiber: 'Fibra', fuel: 'Combustível', hell: 'Inferno',
  lava: 'Lava', portal: 'Portal', radial: 'Radial', stone: 'Rocha', tile: 'Mosaico', watercolor: 'Aquarela',
} as const;
export const coatings = {
  base: 'Natural', chrome: 'Cromado', resin: 'Resina', velvet: 'Veludo', iridescent: 'Iridescente',
  frosted: 'Fosco', luminous: 'Luminoso',
} as const;
export const motions = { still: 'Parada', flow: 'Correnteza', rise: 'Ascendente', spin: 'Rotação', pulse: 'Pulsação' } as const;
export const environments = {
  foyer: 'Saguão', shanghai_bund: 'Xangai', warm_restaurant_night: 'Restaurante à noite', studio: 'Estúdio',
} as const;
export const qualityLevels = {
  economy: { label: 'Econômica', minScale: 1, maxScale: 1, maxPixels: 1280, shadowSize: 512 },
  balanced: { label: 'Equilibrada', minScale: 1, maxScale: 2, maxPixels: 2048, shadowSize: 1024 },
  high: { label: 'Alta', minScale: 1.5, maxScale: 3, maxPixels: 3072, shadowSize: 2048 },
} as const;
export type DiceQuality = keyof typeof qualityLevels;
export function drawScaleFor(quality: DiceQuality, ratio: number, width: number, height: number): number {
  const { minScale, maxScale, maxPixels } = qualityLevels[quality];
  return Math.min(Math.max(minScale, ratio), maxScale, maxPixels / Math.max(width, height));
}
export const surfaces = {
  felt: 'Feltro', wood_table: 'Mesa de madeira', wood_tray: 'Bandeja de madeira', metal: 'Metal',
} as const;
export const sounds = {
  none: 'Sem som', sparkles: 'Faíscas', bright: 'Luz', darkness: 'Escuridão', doublespiral: 'Espiral dupla',
  epic_fail: 'Falha épica', epic_win: 'Vitória épica', hit_glass: 'Vidro', thormund: 'Thormund', vortex: 'Vórtice',
} as const;
const keys = <T extends object>(values: T) => z.enum(Object.keys(values) as (keyof T & string)[]);
export const FinishSchema = z.strictObject({
  spectrum: z.boolean().default(false),
  coating: keys(coatings).default('base'), pattern: keys(patterns).default('auto'),
  motion: keys(motions).default('still'), speed: z.number().min(0.25).max(3).default(1),
});
export type DieFinish = z.infer<typeof FinishSchema>;
export const defaultFinish = FinishSchema.parse({});
export const MediaSchema = z.object({
  animateTextures: z.boolean().default(true),
  quality: keys(qualityLevels).default('balanced'), shadows: z.boolean().default(true),
  pattern: keys(patterns), environment: keys(environments), surface: keys(surfaces),
  pips: z.boolean(), coin: z.boolean(), thormund: z.boolean(), sound: keys(sounds),
}).readonly();
export type DiceMedia = z.infer<typeof MediaSchema>;
export const defaultMedia: DiceMedia = Object.freeze({
  quality: 'balanced', shadows: true, animateTextures: true,
  pattern: 'auto', environment: 'foyer', surface: 'felt', pips: false, coin: true, thormund: false, sound: 'sparkles',
});

// All paths are selected by native code from the bundled media library.
export function mediaUrl(path: string): string {
  return new URL('./dice-assets/' + path, document.baseURI).href;
}

export const mediaBytes = (path: string): Promise<ArrayBuffer> => bundledBytes(mediaUrl(path));

/** XHR supports the packaged Electron file: page as well as the Vite server. */
export function bundledBytes(url: string): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('GET', url);
    request.responseType = 'arraybuffer';
    request.timeout = 8000;
    const fail = () => { reject(new Error('Unavailable asset: ' + url)); };
    request.onerror = request.ontimeout = request.onabort = fail;
    request.onload = () => {
      if ((request.status === 0 || request.status === 200) && request.response instanceof ArrayBuffer && request.response.byteLength) {
        resolve(request.response);
      } else fail();
    };
    request.send();
  });
}

// Cache decoded sources, never renderer-owned GPU resources.
const pictures = new Map<string, Promise<HTMLImageElement>>();
export function mediaImage(path: string): Promise<HTMLImageElement> {
  const existing = pictures.get(path);
  if (existing) return existing;
  const ready = new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => { resolve(image); };
    image.onerror = () => { reject(new Error('Unavailable dice map: ' + path)); };
    image.src = mediaUrl(path);
  });
  if (pictures.size >= 36) pictures.delete(pictures.keys().next().value ?? '');
  pictures.set(path, ready);
  return ready;
}
