import { Box3, Group, Mesh, Texture, Vector3, type Scene, type OrthographicCamera } from 'three';
import type { Vec3 } from './geometry';
import { mediaBytes } from './media';

function release(group: Group) {
  group.removeFromParent();
  const textures = new Set<{ dispose(): void; image: unknown }>();
  group.traverse(object => {
    if (!(object instanceof Mesh)) return;
    const mesh = object as Mesh;
    mesh.geometry.dispose();
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      for (const value of Object.values(material)) if (value instanceof Texture) textures.add(value);
      material.dispose();
    }
  });
  for (const texture of textures) {
    texture.dispose();
    if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) texture.image.close();
  }
}

/** A local flyby in camera space. The bundled mesh has no animation clips. */
export function createThormund(scene: Scene, camera: OrthographicCamera, draw: () => void) {
  let model: Group | undefined;
  let loading = false;
  let disposed = false;
  let frame = 0;
  const isDisposed = () => disposed;
  function prepare() {
    if (model || loading || disposed) return;
    loading = true;
    void Promise.all([import('three/addons/loaders/GLTFLoader.js'), mediaBytes('effects/models/dsn/thormund.glb')])
      .then(async ([{ GLTFLoader }, bytes]) => {
        if (isDisposed()) return;
        const { scene: asset } = await new GLTFLoader().parseAsync(bytes, '');
        if (isDisposed()) { release(asset); return; }
        const bounds = new Box3().setFromObject(asset);
        asset.position.sub(bounds.getCenter(new Vector3()));
        model = new Group();
        model.add(asset);
        model.scale.setScalar(3.8 / Math.max(1, bounds.getSize(new Vector3()).z));
      }).catch(() => { /* The regular effect remains available. */ })
      .finally(() => { loading = false; });
  }
  function stop() {
    cancelAnimationFrame(frame);
    model?.removeFromParent();
  }
  function play(position: Vec3) {
    const object = model;
    if (!object || disposed) return;
    stop();
    const anchor = new Vector3(...position).project(camera);
    const center = Math.max(-0.65, Math.min(0.65, anchor.x));
    const y = anchor.y + (anchor.y > 0.45 ? -1 : 1) * 1.95 / camera.top;
    const start = performance.now();
    scene.add(object);
    function animate(now: number) {
      if (!object || disposed) return;
      const t = Math.min(1, (now - start) / 860);
      if (t >= 1) { stop(); draw(); return; }
      const travel = (t - 0.5) * 2;
      const x = center + travel * 0.23 + travel ** 3 * 1.75;
      object.position.set(x, y + 0.045 * Math.sin(Math.PI * t), -0.87).unproject(camera);
      object.quaternion.copy(camera.quaternion);
      object.rotateZ(0.08 * Math.sin(2 * Math.PI * t));
      object.rotateX(0.18);
      object.rotateY(1.03 + t * 0.33);
      draw();
      frame = requestAnimationFrame(animate);
    }
    frame = requestAnimationFrame(animate);
  }
  return { prepare, play, stop, dispose() { disposed = true; stop(); if (model) release(model); } };
}
