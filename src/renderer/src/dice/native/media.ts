import { z } from 'zod';

export const patterns = {
  auto: 'Do design', marble: 'Mármore', paper: 'Papel', cloudy: 'Nuvens', wood: 'Madeira',
  metal: 'Metal', dragon: 'Escamas de dragão', feather: 'Penas', fire: 'Fogo', glitter: 'Glitter',
  ice: 'Gelo', lizard: 'Réptil', stainedglass: 'Vitral', water: 'Água', astral: 'Astral',
  stars: 'Estrelas', skulls: 'Caveiras', tiger: 'Tigre', leopard: 'Leopardo', cheetah: 'Guepardo',
  speckles: 'Salpicado', bronze: 'Bronze de Thylea',
} as const;
export const environments = {
  foyer: 'Saguão', shanghai_bund: 'Xangai', warm_restaurant_night: 'Restaurante à noite', studio: 'Estúdio',
} as const;
export const surfaces = {
  felt: 'Feltro', wood_table: 'Mesa de madeira', wood_tray: 'Bandeja de madeira', metal: 'Metal',
} as const;
export const sounds = {
  none: 'Sem som', sparkles: 'Faíscas', bright: 'Luz', darkness: 'Escuridão', doublespiral: 'Espiral dupla',
  epic_fail: 'Falha épica', epic_win: 'Vitória épica', hit_glass: 'Vidro', thormund: 'Thormund', vortex: 'Vórtice',
} as const;
const keys = <T extends object>(values: T) => z.enum(Object.keys(values) as (keyof T & string)[]);
export const MediaSchema = z.object({
  pattern: keys(patterns), environment: keys(environments), surface: keys(surfaces),
  pips: z.boolean(), coin: z.boolean(), thormund: z.boolean(), sound: keys(sounds),
}).readonly();
export type DiceMedia = z.infer<typeof MediaSchema>;
export const defaultMedia: DiceMedia = Object.freeze({
  pattern: 'auto', environment: 'foyer', surface: 'felt', pips: false, coin: true, thormund: false, sound: 'none',
});

// All paths are selected by native code from the bundled media library.
export function mediaUrl(path: string): string {
  return new URL('./dice-assets/' + path, document.baseURI).href;
}

/** XHR supports the packaged Electron file: page as well as the Vite server. */
export function mediaBytes(path: string): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('GET', mediaUrl(path));
    request.responseType = 'arraybuffer';
    request.timeout = 8000;
    const fail = () => { reject(new Error('Unavailable dice asset: ' + path)); };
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
