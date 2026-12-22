import { WebGLRenderer } from 'three'

/**
 * React can recreate a dice renderer on the same canvas (including StrictMode).
 * Three initializes placeholder 3D/array textures before setting unpack flags,
 * and disposing the previous renderer does not reset the context's pixel store.
 */
export function createDiceWebGLRenderer(canvas: HTMLCanvasElement): WebGLRenderer {
  const context = canvas.getContext('webgl2', {
    alpha: true, antialias: true, depth: true, stencil: false, premultipliedAlpha: true,
    preserveDrawingBuffer: false, powerPreference: 'default', failIfMajorPerformanceCaveat: false,
  })
  if (!context || context.isContextLost()) throw new Error('WebGL 2 unavailable')
  context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, false)
  context.pixelStorei(context.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
  // Three configures both flags for subsequent individual texture uploads.
  return new WebGLRenderer({ canvas, context, antialias: true, alpha: true })
}
