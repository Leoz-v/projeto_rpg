/**
 * Sem aceleração de vídeo (driver ausente ou bloqueado, máquina virtual, CI), o
 * Chromium desenha o WebGL no processador, e cada quadro 3D custa centenas de ms.
 */

const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render/i;

export function isSoftwareRenderer(name: string): boolean {
  return SOFTWARE_RENDERER.test(name);
}

let detected: boolean | undefined;

/** Confere uma vez por janela, num contexto descartável: a suavização é escolhida antes de criar o da cena. */
export function usesSoftwareRendering(): boolean {
  if (detected !== undefined) return detected;
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return false;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name: unknown = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  detected = typeof name === 'string' && isSoftwareRenderer(name);
  return detected;
}
