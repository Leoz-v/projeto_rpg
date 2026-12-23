import { Sha256Schema } from '../../shared/protocol';
import { isSafeSvg } from './svg';

/**
 * Resposta do protocolo `vtt-asset://<sha256>` (registrado com
 * `protocol.handle` no main). O PixiJS carrega a imagem por essa URL, sem
 * Base64 pelo IPC. Função pura sobre `Request`/`Response` para ser testável.
 */

export const ASSET_SCHEME = 'vtt-asset';

export type AssetResolver = (sha256: string) => Promise<{ bytes: Uint8Array; mime: string } | undefined>;

/** `vtt-asset://<sha256>` → o hash; `undefined` se a URL não é desse formato. */
export function assetHashOf(url: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== `${ASSET_SCHEME}:` || (parsed.pathname !== '' && parsed.pathname !== '/') || parsed.search !== '') return undefined;
  const sha = Sha256Schema.safeParse(parsed.hostname);
  return sha.success ? sha.data : undefined;
}

export async function assetResponse(request: Request, resolve: AssetResolver): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
  const sha256 = assetHashOf(request.url);
  if (!sha256) return new Response(null, { status: 400 });
  try {
    const asset = await resolve(sha256);
    if (!asset) return new Response(null, { status: 404 });
    if (asset.mime === 'image/svg+xml' && !isSafeSvg(asset.bytes)) return new Response(null, { status: 415 });
    const baseHeaders: Record<string, string> = {
      'Content-Type': asset.mime,
      'X-Content-Type-Options': 'nosniff',
      'Accept-Ranges': 'bytes',
      ...(asset.mime === 'image/svg+xml' ? {
        'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      } : {}),
      // O conteúdo de um hash nunca muda.
      'Cache-Control': 'public, max-age=31536000, immutable',
      // A tela vem de `file://` (outra origem): sem isto, o `fetch` do PixiJS é bloqueado. O esquema só existe dentro do app.
      'Access-Control-Allow-Origin': '*',
    };
    const total = asset.bytes.byteLength;
    const rangeHeader = request.headers.get('range');
    if (rangeHeader && total > 0) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (m && (m[1] !== '' || m[2] !== '')) {
        const start = m[1] === '' ? Math.max(0, total - Number(m[2])) : Number(m[1]);
        const end = m[1] === '' || m[2] === '' ? total - 1 : Math.min(total - 1, Number(m[2]));
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= total || start > end) {
          return new Response(null, { status: 416, headers: { ...baseHeaders, 'Content-Range': `bytes */${total}` } });
        }
        const slice = new Uint8Array(asset.bytes.subarray(start, end + 1));
        return new Response(request.method === 'HEAD' ? null : slice, {
          status: 206,
          headers: {
            ...baseHeaders,
            'Content-Range': `bytes ${start}-${end}/${total}`,
            'Content-Length': String(slice.byteLength),
          },
        });
      }
    }
    return new Response(request.method === 'HEAD' ? null : new Uint8Array(asset.bytes), {
      status: 200,
      headers: {
        ...baseHeaders,
        'Content-Length': String(total),
      },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}
