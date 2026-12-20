import { DataTexture, LinearFilter, LinearSRGBColorSpace, PMREMGenerator, RGBAFormat, type Scene, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { mediaBytes, type DiceMedia } from './media';

/** Show the generated studio immediately, then swap in a filtered local reflection map. */
export function installDiceStudioLighting(renderer: WebGLRenderer, scene: Scene, redraw: () => void) {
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
  let current: DiceMedia['environment'] = 'studio';
  let generation = 0;
  let environment: WebGLRenderTarget | undefined;
  function select(name: DiceMedia['environment']) {
    if (name === current) return;
    current = name;
    const request = ++generation;
    scene.environment = target?.texture ?? null;
    environment?.dispose();
    environment = undefined;
    if (name === 'studio') return;
    void mediaBytes('environments/' + name + '_1k.hdr').then(bytes => {
      if (request !== generation) return;
      const hdr = new HDRLoader().parse(bytes);
      const texture = new DataTexture(hdr.data, hdr.width, hdr.height, RGBAFormat, hdr.type);
      texture.colorSpace = LinearSRGBColorSpace;
      texture.flipY = true;
      texture.minFilter = texture.magFilter = LinearFilter;
      texture.needsUpdate = true;
      const pmrem = new PMREMGenerator(renderer);
      try {
        environment = pmrem.fromEquirectangular(texture);
        scene.environment = environment.texture;
        redraw();
      } finally {
        pmrem.dispose();
        texture.dispose();
      }
    }).catch(() => { /* Keep the studio on unsupported devices or missing assets. */ });
  }
  function dispose() {
    generation++;
    scene.environment = null;
    environment?.dispose();
    target?.dispose();
    target = undefined;
  }
  return { select, dispose };
}
