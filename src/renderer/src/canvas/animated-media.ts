import { CanvasSource, ImageSource, Texture, VideoSource } from 'pixi.js';

/**
 * Detecta WebP animado (VP8X com flag de animação 0x02 no byte 20, ou chunk `ANIM`
 * no cabeçalho RIFF/WEBP) sem precisar decodificar a imagem inteira.
 */
export function isAnimatedWebp(bytes: Uint8Array): boolean {
  if (bytes.length < 30) return false;
  // RIFF....WEBP
  if (
    bytes[0] !== 0x52 || bytes[1] !== 0x49 || bytes[2] !== 0x46 || bytes[3] !== 0x46 ||
    bytes[8] !== 0x57 || bytes[9] !== 0x45 || bytes[10] !== 0x42 || bytes[11] !== 0x50
  ) {
    return false;
  }
  // VP8X chunk no deslocamento 12: bit 1 (0x02) do byte de flags (offset 20) indica animação.
  if (bytes[12] === 0x56 && bytes[13] === 0x50 && bytes[14] === 0x38 && bytes[15] === 0x58) {
    if (((bytes[20] ?? 0) & 0x02) !== 0) return true;
  }
  // Fallback: procura o marcador de chunk `ANIM` nos primeiros 64 bytes.
  const limit = Math.min(bytes.length - 4, 64);
  for (let i = 12; i <= limit; i++) {
    if (bytes[i] === 0x41 && bytes[i + 1] === 0x4e && bytes[i + 2] === 0x49 && bytes[i + 3] === 0x4d) {
      return true;
    }
  }
  return false;
}

interface ImageDecoderTrackLike {
  frameCount: number;
}
interface ImageDecoderResultLike {
  image: {
    displayWidth?: number;
    displayHeight?: number;
    codedWidth?: number;
    codedHeight?: number;
    duration?: number | null;
    close(): void;
  };
}
interface ImageDecoderLike {
  completed: Promise<void>;
  tracks: { ready: Promise<void>; selectedTrack: ImageDecoderTrackLike | null };
  decode(options: { frameIndex: number }): Promise<ImageDecoderResultLike>;
  close(): void;
}
interface ImageDecoderCtor {
  new (init: { data: BufferSource; type: string }): ImageDecoderLike;
}

/**
 * Decodifica WebP animado via WebCodecs `ImageDecoder` (nativo no Electron/Chromium)
 * e atualiza um `CanvasSource` em loop respeitando a duração de cada quadro.
 */
async function loadAnimatedWebpTexture(bytes: Uint8Array): Promise<Texture | null> {
  const Decoder = (globalThis as unknown as { ImageDecoder?: ImageDecoderCtor }).ImageDecoder;
  if (!Decoder || typeof document === 'undefined') return null;

  const decoder = new Decoder({ data: bytes.slice(), type: 'image/webp' });
  try {
    await decoder.tracks.ready;
    const frameCount = decoder.tracks.selectedTrack?.frameCount ?? 1;
    if (frameCount <= 1) {
      decoder.close();
      return null;
    }

    const first = await decoder.decode({ frameIndex: 0 });
    const width = first.image.displayWidth ?? first.image.codedWidth ?? 0;
    const height = first.image.displayHeight ?? first.image.codedHeight ?? 0;
    if (width <= 0 || height <= 0) {
      first.image.close();
      decoder.close();
      return null;
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      first.image.close();
      decoder.close();
      return null;
    }

    ctx.drawImage(first.image as unknown as CanvasImageSource, 0, 0, width, height);
    const firstDelayMs = Math.max(20, Math.round((first.image.duration ?? 100_000) / 1000));
    first.image.close();

    const source = new CanvasSource({ resource: canvas, scaleMode: 'linear' });
    let frameIndex = 1 % frameCount;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;

    const scheduleNext = (delayMs: number): void => {
      if (disposed) return;
      timer = setTimeout(() => {
        if (disposed) return;
        void decoder
          .decode({ frameIndex })
          .then((res) => {
            if (disposed) {
              res.image.close();
              return;
            }
            ctx.clearRect(0, 0, width, height);
            ctx.drawImage(res.image as unknown as CanvasImageSource, 0, 0, width, height);
            const nextDelay = Math.max(20, Math.round((res.image.duration ?? 100_000) / 1000));
            res.image.close();
            source.update();
            frameIndex = (frameIndex + 1) % frameCount;
            scheduleNext(nextDelay);
          })
          .catch(() => {
            frameIndex = 0;
            scheduleNext(100);
          });
      }, delayMs);
    };

    source.on('destroy', () => {
      disposed = true;
      if (timer !== undefined) clearTimeout(timer);
      try { decoder.close(); } catch { /* ignore */ }
    });

    scheduleNext(firstDelayMs);
    return new Texture({ source });
  } catch {
    try { decoder.close(); } catch { /* ignore */ }
    return null;
  }
}

/** Carrega vídeo animado (WebM/MP4) via `<video>` mudo em loop como `VideoSource` do PixiJS v8. */
export async function loadVideoTexture(url: string): Promise<Texture | null> {
  if (typeof document === 'undefined') return null;
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.autoplay = true;
  video.preload = 'auto';
  video.src = url;
  const loaded = await new Promise<boolean>((resolve) => {
    const cleanup = (): void => {
      video.removeEventListener('loadeddata', onLoad);
      video.removeEventListener('error', onError);
    };
    const onLoad = (): void => { cleanup(); resolve(true); };
    const onError = (): void => { cleanup(); resolve(false); };
    video.addEventListener('loadeddata', onLoad, { once: true });
    video.addEventListener('error', onError, { once: true });
    video.load();
  });
  if (!loaded || video.videoWidth === 0 || video.videoHeight === 0) {
    video.removeAttribute('src');
    video.load();
    return null;
  }
  void video.play().catch(() => undefined);
  const source = new VideoSource({ resource: video, autoPlay: true, loop: true, muted: true });
  source.on('destroy', () => {
    video.pause();
    video.removeAttribute('src');
    video.load();
  });
  return new Texture({ source });
}

async function loadStaticImageTexture(url: string): Promise<Texture | null> {
  const img = new Image();
  // `vtt-asset://` é outra origem para a tela (`file://`): sem CORS, a imagem fica "contaminada" e o WebGL a recusa.
  img.crossOrigin = 'anonymous';
  img.src = url;
  try {
    await img.decode();
    return new Texture({ source: new ImageSource({ resource: img }) });
  } catch {
    return null;
  }
}

/**
 * Carrega qualquer mídia visual suportada do protocolo `vtt-asset://`:
 * - `video/webm` e `video/mp4` → `VideoSource` em loop
 * - `image/webp` animado (VP8X/ANIM) → `CanvasSource` animado via `ImageDecoder`
 * - Imagens estáticas (PNG, JPEG, WebP estático, SVG) → `ImageSource`
 */
export async function loadMediaTexture(url: string): Promise<Texture | null> {
  try {
    const head = await fetch(url, { method: 'HEAD' });
    if (head.ok) {
      const contentType = (head.headers.get('content-type') ?? '').toLowerCase();
      if (contentType.startsWith('video/')) {
        return await loadVideoTexture(url);
      }
      if (contentType === 'image/webp') {
        const res = await fetch(url);
        if (res.ok) {
          const bytes = new Uint8Array(await res.arrayBuffer());
          if (isAnimatedWebp(bytes)) {
            const animated = await loadAnimatedWebpTexture(bytes);
            if (animated) return animated;
          }
        }
      }
    }
  } catch {
    // Fallback para carregamento direto por <img> / <video>.
  }
  const staticTex = await loadStaticImageTexture(url);
  if (staticTex) return staticTex;
  return loadVideoTexture(url);
}
