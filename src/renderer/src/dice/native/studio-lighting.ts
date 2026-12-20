import { PMREMGenerator, type Scene, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/** A small, generated studio reflection map. No HDR asset or external file. */
export function installDiceStudioLighting(renderer: WebGLRenderer, scene: Scene): () => void {
  let target: WebGLRenderTarget | undefined;
  let room: RoomEnvironment | undefined;
  let generator: PMREMGenerator | undefined;
  try {
    room = new RoomEnvironment();
    generator = new PMREMGenerator(renderer);
    target = generator.fromScene(room, 0.04, 0.1, 100, { size: 64 });
    scene.environment = target.texture;
    scene.environmentIntensity = 0.55;
  } catch {
    // Direct lighting still provides a usable preview on limited GPUs.
    target?.dispose();
    target = undefined;
    scene.environment = null;
  } finally {
    generator?.dispose();
    room?.dispose();
  }
  return () => {
    scene.environment = null;
    target?.dispose();
    target = undefined;
  };
}
