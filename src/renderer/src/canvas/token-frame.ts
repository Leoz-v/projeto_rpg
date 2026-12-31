import type { TokenLook } from '../../../shared/protocol';
import { artworkKindOf, artworkSize, type TokenArtworkKind } from './token-artwork';

/** Aparência de um token sem ajustes (nota 0394). */
export const DEFAULT_TOKEN_LOOK: TokenLook = {
  style: 'auto', shape: 'circle', frame: 'classic', color: null, zoom: 100, offsetX: 0, offsetY: 0,
};

/** Cor padrão do fundo: token de jogador ou dos demais. */
export const TOKEN_ACCENTS = { player: 0x347286, other: 0x9f4032 } as const;

export type FrameTone = 'ink' | 'accent' | 'gold';

/** Medidas em frações do lado do token, a partir do centro. */
export interface TokenFrame {
  /** Meia largura do fundo colorido. */
  base: number;
  /** Meia largura da janela onde a imagem aparece. */
  picture: number;
  /** Contornos por baixo da imagem. */
  under: readonly { radius: number; width: number; tone: FrameTone }[];
  /** Contornos por cima da imagem. */
  over: readonly { radius: number; width: number; tone: FrameTone }[];
  /** Distância dos quatro cravos ao centro, se houver. */
  studs?: number;
}

export const STUD_RADIUS = 0.022;
export const GOLD = 0xffe3ac;
/** Arredondamento dos cantos da forma quadrada, como fração da meia largura. */
export const SQUARE_CORNER = 0.16;

export const TOKEN_FRAMES: Record<TokenLook['frame'], TokenFrame> = {
  classic: { base: 0.46, picture: 0.42, under: [{ radius: 0.46, width: 0.04, tone: 'ink' }], over: [] },
  thin: {
    base: 0.48, picture: 0.48, under: [],
    over: [{ radius: 0.475, width: 0.05, tone: 'ink' }, { radius: 0.475, width: 0.026, tone: 'accent' }],
  },
  ornate: {
    base: 0.465, picture: 0.39, under: [{ radius: 0.465, width: 0.03, tone: 'ink' }],
    over: [{ radius: 0.39, width: 0.026, tone: 'ink' }, { radius: 0.393, width: 0.012, tone: 'gold' }, { radius: 0.452, width: 0.01, tone: 'gold' }],
    studs: 0.424,
  },
  none: { base: 0.48, picture: 0.48, under: [], over: [] },
};

export interface ArtworkPlacement { width: number; height: number; x: number; y: number }

/** Tamanho e centro da imagem, em relação ao centro do token, com zoom e deslocamento. */
export function placeArtwork(kind: TokenArtworkKind, look: TokenLook, width: number, height: number, side: number): ArtworkPlacement {
  const window = kind === 'ready' ? side : side * TOKEN_FRAMES[look.frame].picture * 2;
  const size = artworkSize(kind, width, height, window);
  const zoom = look.zoom / 100;
  return { width: size.width * zoom, height: size.height * zoom, x: (side * look.offsetX) / 100, y: (side * look.offsetY) / 100 };
}

/** Quanto a arte pronta passa da área do token (1 = cabe nela), para quem desenha numa textura quadrada. */
export function artworkSpan(kind: TokenArtworkKind, look: TokenLook): number {
  if (kind === 'portrait') return 1;
  return Math.max(1, look.zoom / 100 + (Math.max(Math.abs(look.offsetX), Math.abs(look.offsetY)) * 2) / 100);
}

/** O estilo escolhido, ou o reconhecido pela transparência da imagem. */
export function resolveArtworkKind(look: TokenLook, resource: unknown): TokenArtworkKind {
  return look.style === 'auto' ? artworkKindOf(resource) : look.style;
}

export interface ArtworkPaint {
  look: TokenLook;
  kind: TokenArtworkKind;
  image: HTMLImageElement | null;
  accent: string;
  ink: string;
}

function traceShape(ctx: CanvasRenderingContext2D, look: TokenLook, center: number, radius: number): void {
  ctx.beginPath();
  if (look.shape === 'square') ctx.roundRect(center - radius, center - radius, radius * 2, radius * 2, radius * SQUARE_CORNER);
  else ctx.arc(center, center, radius, 0, Math.PI * 2);
}

/** Desenha fundo, imagem e moldura num canvas quadrado: usado no mapa 3D e na prévia. */
export function paintTokenArtwork(ctx: CanvasRenderingContext2D, side: number, { look, kind, image, accent, ink }: ArtworkPaint): void {
  const center = side / 2;
  const frame = TOKEN_FRAMES[look.frame];
  const tones: Record<FrameTone, string> = { ink, accent, gold: `#${GOLD.toString(16)}` };
  const rings = (list: TokenFrame['over']): void => {
    for (const ring of list) {
      traceShape(ctx, look, center, ring.radius * side);
      ctx.lineWidth = ring.width * side;
      ctx.strokeStyle = tones[ring.tone];
      ctx.stroke();
    }
  };
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  if (kind === 'portrait') {
    traceShape(ctx, look, center, frame.base * side);
    ctx.fillStyle = accent;
    ctx.fill();
    rings(frame.under);
  }
  if (image) {
    const place = placeArtwork(kind, look, image.naturalWidth, image.naturalHeight, side);
    ctx.save();
    if (kind === 'portrait') {
      traceShape(ctx, look, center, frame.picture * side);
      ctx.clip();
    }
    ctx.drawImage(image, center + place.x - place.width / 2, center + place.y - place.height / 2, place.width, place.height);
    ctx.restore();
  }
  if (kind === 'portrait') {
    rings(frame.over);
    if (frame.studs !== undefined) {
      ctx.fillStyle = tones.gold;
      for (const [x, y] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
        ctx.beginPath();
        ctx.arc(center + x * frame.studs * side, center + y * frame.studs * side, STUD_RADIUS * side, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}
