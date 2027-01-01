import type { TokenBaseFinish } from '../../../shared/protocol';
import { makeFinishPixels, type NativeDiceMaterial } from '../dice/native/materials';
import { mediaImage, patterns } from '../dice/native/media';
import { atlasPatterns, atlasTile, paintDicePattern } from '../dice/native/texture-atlas';

export const defaultBaseAccent = (owned: boolean): string => owned ? '#8f7cf7' : '#c0504d';

type Finish = [group: string, label: string, material: NativeDiceMaterial, tint: string];
const NATURAL = 'Madeiras e fibras';
const METAL = 'Metais';
const STONE = 'Pedras';
const WILD = 'Criaturas';
const MAGIC = 'Elementos e magia';
const ART = 'Decorativos';

export const BASE_FINISHES: Record<TokenBaseFinish, Finish> = {
  walnut: [NATURAL, 'Nogueira escura', 'wood', '#472815'],
  wood: [NATURAL, 'Madeira dos dados', 'wood', '#81492b'],
  leather: [NATURAL, 'Couro', 'stone', '#773919'],
  paper: [NATURAL, patterns.paper, 'stone', '#cfb18a'],
  fiber: [NATURAL, patterns.fiber, 'stone', '#8f6b4e'],
  metal: [METAL, 'Metal escovado', 'metal', '#8294a1'],
  bronze: [METAL, 'Bronze antigo', 'metal', '#643c24'],
  bronze02: [METAL, 'Bronze dourado', 'metal', '#b87732'],
  bronze03: [METAL, 'Bronze escuro', 'metal', '#57352a'],
  bronze03a: [METAL, 'Bronze avermelhado', 'metal', '#9c3721'],
  bronze03b: [METAL, 'Bronze envelhecido', 'metal', '#48675b'],
  bronze04: [METAL, 'Bronze polido', 'metal', '#cb894a'],
  stone: [STONE, 'Ardósia', 'stone', '#4e5454'],
  marble: [STONE, 'Mármore negro', 'stone', '#26232a'],
  brick: [STONE, patterns.brick, 'stone', '#92543c'],
  tile: [STONE, patterns.tile, 'stone', '#999383'],
  alienrock: [STONE, patterns.alienrock, 'stone', '#575567'],
  dragon: [WILD, patterns.dragon, 'metal', '#8a3022'],
  feather: [WILD, patterns.feather, 'stone', '#367576'],
  lizard: [WILD, patterns.lizard, 'stone', '#4e7436'],
  skulls: [WILD, patterns.skulls, 'stone', '#998770'],
  tiger: [WILD, patterns.tiger, 'stone', '#ce7324'],
  leopard: [WILD, patterns.leopard, 'stone', '#c0954b'],
  cheetah: [WILD, patterns.cheetah, 'stone', '#d6a969'],
  ice: [MAGIC, patterns.ice, 'glass', '#80cfea'],
  fire: [MAGIC, patterns.fire, 'plastic', '#cd401c'],
  water: [MAGIC, patterns.water, 'glass', '#247da3'],
  lava: [MAGIC, patterns.lava, 'stone', '#b0421b'],
  hell: [MAGIC, patterns.hell, 'stone', '#942020'],
  fuel: [MAGIC, patterns.fuel, 'metal', '#5466a9'],
  portal: [MAGIC, patterns.portal, 'glass', '#6f428a'],
  astral: [MAGIC, patterns.astral, 'glass', '#554277'],
  stars: [MAGIC, patterns.stars, 'glass', '#141932'],
  cloudy: [MAGIC, patterns.cloudy, 'stone', '#7399ae'],
  cloudyAlt: [MAGIC, 'Nuvens de tempestade', 'stone', '#494e63'],
  stainedglass: [ART, patterns.stainedglass, 'glass', '#87588a'],
  glitter: [ART, patterns.glitter, 'metal', '#bd7f31'],
  speckles: [ART, patterns.speckles, 'stone', '#977762'],
  radial: [ART, patterns.radial, 'metal', '#85979a'],
  watercolor: [ART, patterns.watercolor, 'stone', '#c49ba3'],
};

const SIZE = 256;

export function basePattern(id: TokenBaseFinish): string {
  if (id === 'walnut') return 'wood';
  if (id === 'leather') return 'paper';
  if (id === 'cloudyAlt') return 'cloudy.alt';
  if (id.startsWith('bronze')) return 'bronze/' + (id === 'bronze' ? 'bronze01' : id);
  return id;
}

/** Paint the local tint immediately, then layer the bundled artwork when decoded. */
export function createBaseSurface(id: TokenBaseFinish) {
  const [, , material, tint] = BASE_FINISHES[id];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { canvas, ready: Promise.resolve() };
  if (id === 'walnut') {
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, SIZE, SIZE);
  } else {
    const pixels = ctx.createImageData(SIZE, SIZE);
    pixels.data.set(makeFinishPixels(SIZE, tint, material, id === 'leather' ? 'paper' : 'none'));
    ctx.putImageData(pixels, 0, 0);
  }
  const pattern = basePattern(id);
  const source = atlasPatterns.has(pattern)
    ? atlasTile(document, 'standard', pattern, SIZE)
    : mediaImage('textures/' + pattern + '.png');
  const ready = source.then(image => {
    const opacity = id === 'walnut' ? 0.055 : id === 'leather' ? 0.035 : undefined;
    paintDicePattern(ctx, image, id.startsWith('bronze') ? 'bronze' : pattern, opacity);
  }).catch(() => { /* The local tint remains usable if the image cannot be decoded. */ });
  return { canvas, ready };
}
