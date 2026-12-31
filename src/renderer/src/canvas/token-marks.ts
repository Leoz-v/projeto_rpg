import { ImageSource, Texture } from 'pixi.js';
import type { Condition } from 'rules-engine/schemas';
import { CONDITION_ICONS } from '../tidy/quadrone/assets/condition-icons';

/** Uma marca acima do token: uma condição, ou os outros efeitos reunidos (`effects`). */
export interface TokenMark {
  icon: Condition | 'effects' | 'more';
  /** Nomes em pt-BR, para a dica do mouse. */
  labels: readonly string[];
  /** Nível de Exaustão ou quantidade. */
  badge?: string;
}

/** Cabe numa fila sobre o token; o que sobra vira "+N", sem esconder nomes da dica. */
export function fitMarks(marks: readonly TokenMark[], max: number): readonly TokenMark[] {
  if (marks.length <= max) return marks;
  const rest = marks.slice(max - 1);
  return [...marks.slice(0, max - 1), { icon: 'more', labels: rest.flatMap((mark) => mark.labels), badge: `+${String(rest.length)}` }];
}

/** Dica do mouse: o nome do token e, embaixo, tudo o que pesa sobre ele. */
export function tokenTitle(name: string, marks: readonly TokenMark[]): string {
  const labels = marks.flatMap((mark) => mark.labels);
  return labels.length === 0 ? name : `${name}\n${labels.join(', ')}`;
}

const TEXTURE_PX = 96;
const ICON_VIEW = 512;
const SPARK = 'M256 40 L304 208 L472 256 L304 304 L256 472 L208 304 L40 256 L208 208 Z';

function drawMark(mark: Pick<TokenMark, 'icon' | 'badge'>): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = TEXTURE_PX;
  canvas.height = TEXTURE_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const tone = mark.icon === 'effects' ? '#8fdbff' : mark.icon === 'more' ? '#f4eee0' : '#ffd166';
  ctx.beginPath();
  ctx.arc(TEXTURE_PX / 2, TEXTURE_PX / 2, TEXTURE_PX / 2 - 4, 0, Math.PI * 2);
  ctx.fillStyle = '#14121c';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = tone;
  ctx.stroke();
  ctx.fillStyle = tone;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (mark.icon === 'more') {
    ctx.font = '700 44px system-ui, sans-serif';
    ctx.fillText(mark.badge ?? '', TEXTURE_PX / 2, TEXTURE_PX / 2 + 2);
    return canvas;
  }
  ctx.save();
  const size = TEXTURE_PX * 0.64;
  ctx.translate((TEXTURE_PX - size) / 2, (TEXTURE_PX - size) / 2);
  ctx.scale(size / ICON_VIEW, size / ICON_VIEW);
  for (const path of mark.icon === 'effects' ? [SPARK] : CONDITION_ICONS[mark.icon].paths) ctx.fill(new Path2D(path));
  ctx.restore();
  if (mark.badge !== undefined) {
    ctx.beginPath();
    ctx.arc(TEXTURE_PX - 22, TEXTURE_PX - 22, 21, 0, Math.PI * 2);
    ctx.fillStyle = tone;
    ctx.fill();
    ctx.fillStyle = '#14121c';
    ctx.font = '700 34px system-ui, sans-serif';
    ctx.fillText(mark.badge, TEXTURE_PX - 22, TEXTURE_PX - 20);
  }
  return canvas;
}

/** As texturas das marcas de um palco, criadas uma vez por ícone e número. */
export class MarkTextures {
  private readonly textures = new Map<string, Texture>();

  get(mark: TokenMark): Texture {
    const key = `${mark.icon}:${mark.badge ?? ''}`;
    let texture = this.textures.get(key);
    if (!texture) {
      texture = new Texture({ source: new ImageSource({ resource: drawMark(mark), autoGenerateMipmaps: true }) });
      this.textures.set(key, texture);
    }
    return texture;
  }

  destroy(): void {
    for (const texture of this.textures.values()) texture.destroy(true);
    this.textures.clear();
  }
}
