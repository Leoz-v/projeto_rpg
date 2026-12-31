import { Container3D, Light, Mesh3D, Model3D, type BaseMaterial3D, type Scene3DSource } from '@pixi/3d';
import type { AnimationState } from '@pixi/3d';
import { Assets, type Ticker } from 'pixi.js';
import type { TokenMiniature } from '../../../../shared/protocol';
import { TextureCache } from '../../canvas/texture-cache';
import { visionLighting3dBit } from './visionShader3d';

/** Quanto tempo leva a passagem entre parado e andando. */
const BLEND_MS = 160;

const CLIP_WORDS = {
  idle: ['idle', 'stand', 'standing', 'breathe', 'breathing', 'rest', 'parado'],
  walk: ['walk', 'walking', 'walkcycle', 'move', 'run', 'running', 'andar', 'andando'],
} as const;

const words = (name: string): string[] =>
  name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);

/**
 * Acha a animação pelo nome, na ordem de preferência das palavras. Com uma só,
 * sem nome conhecido, ela vale como a de parado: é o movimento próprio do modelo.
 */
export function pickClip(names: readonly string[], kind: keyof typeof CLIP_WORDS): string | undefined {
  for (const word of CLIP_WORDS[kind]) {
    const found = names.find((name) => words(name).includes(word));
    if (found !== undefined) return found;
  }
  return kind === 'idle' && names.length === 1 && pickClip(names, 'walk') === undefined ? names[0] : undefined;
}

/** Escala que encaixa o modelo na base do token, qualquer que seja a unidade em que foi feito. */
export function fitMiniature(size: { x: number; y: number; z: number }, sideMeters: number): number {
  const footprint = Math.max(size.x, size.z);
  const byHeight = size.y > 0 ? (sideMeters * 1.2) / size.y : Infinity;
  const byFootprint = footprint > 0 ? (sideMeters * 0.95) / footprint : Infinity;
  const scale = Math.min(byHeight, byFootprint);
  return Number.isFinite(scale) ? scale : 1;
}

function strip(node: Container3D): void {
  for (const child of [...node.children]) {
    if (child instanceof Light) {
      // Uma luz esquecida no arquivo iluminaria o mapa de todos.
      child.removeFromParent();
      child.destroy();
    } else if (child instanceof Container3D) strip(child);
  }
}

function eachMesh(node: Container3D, visit: (mesh: Mesh3D) => void): void {
  if (node instanceof Mesh3D) visit(node);
  for (const child of node.children) if (child instanceof Container3D) eachMesh(child, visit);
}

/** Uma cópia do modelo na mesa, já com materiais próprios e animações. */
export class MiniatureModel {
  readonly root = new Container3D({ label: 'token_miniature' });
  readonly materials: BaseMaterial3D[] = [];
  private readonly model: Model3D;
  private readonly size: { x: number; y: number; z: number };
  private readonly origin: { x: number; y: number; z: number };
  private readonly idle: AnimationState | undefined;
  private readonly walk: AnimationState | undefined;
  private walking = 0;
  private castsShadow = false;
  /** Altura ocupada acima da base (metros). */
  height = 0;

  constructor(source: Scene3DSource, options: { ghost: boolean; still: boolean }) {
    this.model = new Model3D({
      source, autoPlay: false, autoUpdate: false, castShadow: false, receiveShadow: true,
      materials: (material) => {
        const copy = material.clone({
          extraBits: [...material.extraBits, visionLighting3dBit],
          ...(options.ghost ? { alphaMode: 'blend' as const, alpha: 0.5 } : {}),
        });
        this.materials.push(copy);
        return copy;
      },
    });
    strip(this.model);
    const bounds = this.model.getLocalBounds();
    const size = bounds.getSize();
    const center = bounds.getCenter();
    this.size = { x: size.x, y: size.y, z: size.z };
    this.origin = { x: center.x, y: bounds.min.y, z: center.z };
    this.root.addChild(this.model);

    const names = Object.keys(source.animations);
    const play = (name: string | undefined): AnimationState | undefined => {
      if (name === undefined || !this.model.player) return undefined;
      const state = this.model.player.play(name);
      state.loop = true;
      return state;
    };
    this.idle = options.still ? undefined : play(pickClip(names, 'idle'));
    this.walk = options.still ? undefined : play(pickClip(names, 'walk'));
    // Várias cópias do mesmo monstro não se mexem em coro.
    if (this.idle) this.idle.time = Math.random() * this.idle.animation.duration;
    this.blend();
  }

  /** Encaixa na base e aplica o ajuste do mestre. Um morto fica tombado. */
  place(miniature: TokenMiniature, sideMeters: number, baseY: number, dead: boolean): void {
    const scale = fitMiniature(this.size, sideMeters) * (miniature.scale / 100);
    this.model.scale.set(scale, scale, scale);
    // O centro da base do modelo vira a origem, para girar sem sair do lugar.
    this.model.position.set(-this.origin.x * scale, -this.origin.y * scale, -this.origin.z * scale);
    const lift = (sideMeters * miniature.lift) / 100;
    const depth = this.size.z * scale;
    const height = this.size.y * scale;
    // A frente de um glTF é +Z; a do token parado em 0° é o norte (-Z).
    const yaw = Math.PI - (miniature.rotation * Math.PI) / 180;
    if (dead) {
      this.root.rotation.set(-Math.PI / 2, 0, 0);
      this.root.position.set(0, baseY + lift + depth / 2, height / 2);
      this.height = lift + depth;
    } else {
      this.root.rotation.set(0, yaw, 0);
      this.root.position.set(0, baseY + lift, 0);
      this.height = lift + height;
    }
  }

  /** Avança as animações; `moving` enquanto o token desliza. */
  tick(ticker: Ticker, moving: boolean): void {
    if (!this.idle && !this.walk) return;
    const step = ticker.deltaMS / BLEND_MS;
    const target = moving ? 1 : 0;
    if (this.walking !== target) {
      this.walking = moving ? Math.min(1, this.walking + step) : Math.max(0, this.walking - step);
      this.blend();
    }
    this.model.player?.update(ticker);
  }

  setCastShadow(cast: boolean): void {
    if (cast === this.castsShadow) return;
    this.castsShadow = cast;
    eachMesh(this.model, (mesh) => { mesh.castShadow = cast; });
  }

  destroy(): void {
    this.root.destroy({ children: true });
    for (const material of this.materials) material.destroy();
  }

  private blend(): void {
    // Sem uma das animações, a outra segura a pose inteira.
    if (this.walk) this.walk.weight = this.idle ? this.walking : 1;
    if (this.idle) this.idle.weight = this.walk ? 1 - this.walking : 1;
    if (this.walk && !this.idle) this.walk.animationSpeed = this.walking;
  }
}

/**
 * Os modelos da mesa, por hash. Um download que falha é tentado de novo. O
 * original fica no cache do PixiJS, que os mapas 3D seguintes reaproveitam.
 */
export class MiniatureSources {
  private readonly cache = new TextureCache<Scene3DSource>();

  get(sha256: string): Promise<Scene3DSource | null> {
    return this.cache.get(sha256, async () => {
      const src = `vtt-asset://${sha256}`;
      try {
        // O endereço não tem extensão: o leitor vai indicado.
        return await Assets.load<Scene3DSource>({ src, parser: 'glb' });
      } catch (err: unknown) {
        console.warn(`Miniatura ${sha256.slice(0, 12)} não carregou`, err);
        await Assets.unload(src).catch(() => undefined);
        return null;
      }
    });
  }

  destroy(): void {
    this.cache.close();
  }
}
