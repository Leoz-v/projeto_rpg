import './pixi3dUnsafeEval';
import {
  Container3D,
  CubeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Material3D,
  Mesh3D,
  PlaneGeometry,
  SphereGeometry,
  View3D,
} from '@pixi/3d';
import { OrbitCamera } from '@pixi/3d/extras';
import { Application, Container, ImageSource, Texture } from 'pixi.js';
import type { MapEffect } from '../../../../shared/map-effect';
import { WORLD_UNITS_PER_CELL } from '../../../../shared/protocol';
import { CombatFx, type FxAnchor, timingOf } from '../../canvas/combat-fx';
import { isMelee, STAGE, stageEvents, type StageScene } from '../../canvas/effect-presets';
import type { EffectStageHandle, StageClock } from '../../canvas/EffectStage';
import { fxAudio } from '../../canvas/fx-sound';
import { TILE_SIZE_METERS } from '../terrain/constants';
import { FxRenderer3d } from './fxRenderer3d';

/** Silence between two loops, so each one is seen apart. */
const REST_MS = 450;
const FRAME_MS = 1000 / 60;

const METERS_PER_UNIT = TILE_SIZE_METERS / WORLD_UNITS_PER_CELL;
const FLOOR_WIDTH = STAGE.width * METERS_PER_UNIT;
const FLOOR_DEPTH = STAGE.height * METERS_PER_UNIT;
const TILE_COLS = Math.round(STAGE.width / WORLD_UNITS_PER_CELL);
const TILE_ROWS = Math.round(STAGE.height / WORLD_UNITS_PER_CELL);
const TOKEN_BODY_Y = 0.82;

interface TokenGeometries {
  rim: CylinderGeometry;
  disc: CylinderGeometry;
  body: CylinderGeometry;
  head: SphereGeometry;
}

interface TokenProp {
  root: Container3D;
  bodyMat: Material3D;
}

function createFloorTexture(bright: boolean): Texture {
  if (typeof document === 'undefined') return Texture.WHITE;
  const canvas = document.createElement('canvas');
  canvas.width = STAGE.width;
  canvas.height = STAGE.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Texture.WHITE;

  const tileW = canvas.width / TILE_COLS;
  const tileH = canvas.height / TILE_ROWS;
  const evenFill = bright ? '#d0c4a5' : '#282f38';
  const oddFill = bright ? '#c6b998' : '#232931';
  const lineColor = bright ? 'rgba(109, 98, 76, 0.34)' : 'rgba(128, 139, 153, 0.32)';
  const borderColor = bright ? 'rgba(109, 98, 76, 0.55)' : 'rgba(128, 139, 153, 0.52)';

  for (let row = 0; row < TILE_ROWS; row++) {
    for (let col = 0; col < TILE_COLS; col++) {
      ctx.fillStyle = (row + col) % 2 === 0 ? evenFill : oddFill;
      ctx.fillRect(col * tileW, row * tileH, tileW, tileH);
    }
  }

  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let col = 1; col < TILE_COLS; col++) {
    const x = col * tileW;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
  }
  for (let row = 1; row < TILE_ROWS; row++) {
    const y = row * tileH;
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
  }
  ctx.stroke();

  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);

  return new Texture({ source: new ImageSource({ resource: canvas }) });
}

function createStoneTexture(): Texture {
  if (typeof document === 'undefined') return Texture.WHITE;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Texture.WHITE;

  ctx.fillStyle = '#363c46';
  ctx.fillRect(0, 0, size, size);

  const rows = 8;
  const rowH = size / rows;
  const tones = ['#525965', '#4b525e', '#59616e', '#4f5764'];
  for (let row = 0; row < rows; row++) {
    const cols = 4;
    const colW = size / cols;
    const offset = row % 2 === 0 ? 0 : colW / 2;
    for (let col = -1; col <= cols; col++) {
      const x = col * colW + offset;
      const y = row * rowH;
      const tone = tones[(row * 5 + col + 8) % tones.length]!;
      ctx.fillStyle = tone;
      ctx.fillRect(x + 2, y + 2, colW - 4, rowH - 4);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.fillRect(x + 2, y + 2, colW - 4, 3);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
      ctx.fillRect(x + 2, y + rowH - 5, colW - 4, 3);
    }
  }

  return new Texture({ source: new ImageSource({ resource: canvas }) });
}

function createTokenProp(
  color: number,
  geometries: TokenGeometries,
  rimMat: Material3D,
  label: string,
): TokenProp {
  const root = new Container3D({ label });
  const bodyMat = new Material3D({ baseColor: color, roughness: 0.56, metallic: 0.1 });

  const rim = new Mesh3D({
    geometry: geometries.rim,
    material: rimMat,
    position: { x: 0, y: 0.07, z: 0 },
    castShadow: true,
    receiveShadow: true,
  });
  const disc = new Mesh3D({
    geometry: geometries.disc,
    material: bodyMat,
    position: { x: 0, y: 0.08, z: 0 },
    castShadow: true,
    receiveShadow: true,
  });
  const body = new Mesh3D({
    geometry: geometries.body,
    material: bodyMat,
    position: { x: 0, y: 0.58, z: 0 },
    castShadow: true,
    receiveShadow: true,
  });
  const head = new Mesh3D({
    geometry: geometries.head,
    material: bodyMat,
    position: { x: 0, y: 1.14, z: 0 },
    castShadow: true,
    receiveShadow: true,
  });

  root.addChild(rim, disc, body, head);
  return { root, bodyMat };
}

/** Interactive 3D preview stage for the Effect Studio, matching `EffectStage` clock semantics. */
export class EffectStage3d implements EffectStageHandle {
  private readonly view: View3D;
  private readonly hudLayer: Container;
  private readonly sun: DirectionalLight;
  private readonly orbit: OrbitCamera;
  private readonly floorGeo: PlaneGeometry;
  private readonly floorMat: Material3D;
  private floorTex: Texture;
  private readonly tokenGeos: TokenGeometries;
  private readonly tokenRimMat: Material3D;
  private readonly sourceToken: TokenProp;
  private readonly targetToken: TokenProp;
  private readonly obstacleGeo: CubeGeometry;
  private readonly obstacleMat: Material3D;
  private readonly obstacleTex: Texture;
  private readonly obstacleMesh: Mesh3D;
  private readonly fx3d: FxRenderer3d;
  private readonly fx: CombatFx;

  private effect: MapEffect | undefined;
  private scene: StageScene = 'token';
  private time = 0;
  private length = 1;
  private land = 0;
  private base = 0;
  private playing = false;
  private muted = true;
  private destroyed = false;
  private rate = 1;
  private loop = true;
  private viewWidth = 600;
  private viewHeight = 350;

  private constructor(
    private readonly app: Application,
    private readonly onClock: (clock: StageClock) => void,
  ) {
    this.view = new View3D({
      autoResize: true,
      toneMapping: 'none',
      shadowQuality: 'low',
      environment: { skyColor: 0xc2d8f0, groundColor: 0x3b3630, intensity: 0.7 },
    });
    app.stage.addChild(this.view);

    this.hudLayer = new Container();
    this.hudLayer.eventMode = 'none';
    this.hudLayer.interactiveChildren = false;
    app.stage.addChild(this.hudLayer);

    const stageRoot = new Container3D({ label: 'effectStage3dRoot' });
    this.view.root.addChild(stageRoot);

    this.sun = new DirectionalLight({
      color: 0xfff4e0,
      intensity: 2.5,
      castShadow: true,
    });
    this.sun.position.set(4, 16, 14);
    this.sun.lookAt({ x: FLOOR_WIDTH / 2, y: 0, z: FLOOR_DEPTH / 2 });
    this.view.root.addChild(this.sun);

    // Floor: 18m x 10.5m (12x7 tiles) centered at (9, 0, 5.25).
    this.floorTex = createFloorTexture(false);
    this.floorGeo = new PlaneGeometry({ width: FLOOR_WIDTH, height: FLOOR_DEPTH, flipV: true });
    this.floorMat = new Material3D({
      baseColorTexture: this.floorTex,
      roughness: 0.92,
      metallic: 0,
    });
    const floorMesh = new Mesh3D({
      geometry: this.floorGeo,
      material: this.floorMat,
      position: { x: FLOOR_WIDTH / 2, y: 0, z: FLOOR_DEPTH / 2 },
      rotation: { x: -Math.PI / 2, y: 0, z: 0 },
      castShadow: false,
      receiveShadow: true,
      label: 'effectStageFloor',
    });
    stageRoot.addChild(floorMesh);

    // Miniature 3D token props: teal source and crimson target with gold bases.
    this.tokenGeos = {
      rim: new CylinderGeometry({ radiusTop: 0.69, radiusBottom: 0.72, height: 0.14, radialSegments: 32 }),
      disc: new CylinderGeometry({ radiusTop: 0.62, radiusBottom: 0.63, height: 0.16, radialSegments: 32 }),
      body: new CylinderGeometry({ radiusTop: 0.24, radiusBottom: 0.36, height: 0.88, radialSegments: 24 }),
      head: new SphereGeometry({ radius: 0.23, widthSegments: 20, heightSegments: 14 }),
    };
    this.tokenRimMat = new Material3D({ baseColor: 0xd9b36c, roughness: 0.36, metallic: 0.55 });
    this.sourceToken = createTokenProp(0x2b5d6b, this.tokenGeos, this.tokenRimMat, 'sourceToken');
    this.targetToken = createTokenProp(0x7a3329, this.tokenGeos, this.tokenRimMat, 'targetToken');
    stageRoot.addChild(this.sourceToken.root, this.targetToken.root);

    // Optional stone wall obstacle in front of the target/blast to test 3D depth occlusion.
    this.obstacleTex = createStoneTexture();
    this.obstacleGeo = new CubeGeometry({ width: 1.5, height: 2.6, depth: 2.8 });
    this.obstacleMat = new Material3D({
      baseColorTexture: this.obstacleTex,
      roughness: 0.88,
      metallic: 0.02,
    });
    this.obstacleMesh = new Mesh3D({
      geometry: this.obstacleGeo,
      material: this.obstacleMat,
      position: { x: 11.2, y: 1.3, z: 7.4 },
      castShadow: true,
      receiveShadow: true,
      visible: false,
      label: 'effectStageObstacle',
    });
    stageRoot.addChild(this.obstacleMesh);

    // Default perspective framing the 12x7 arena at ~42 deg elevation.
    this.view.camera.fov = 44;
    this.view.camera.near = 0.2;
    this.view.camera.far = 120;
    this.view.camera.position.set(10.5, 10.5, 16.2);
    this.view.camera.lookAt({ x: 8.6, y: 0.4, z: 5.25 });

    this.orbit = new OrbitCamera({
      view: this.view,
      target: { x: 8.6, y: 0.4, z: 5.25 },
      enableDamping: true,
      dampingFactor: 0.14,
      minDistance: 5,
      maxDistance: 35,
      minPolarAngle: 0.12,
      maxPolarAngle: Math.PI / 2 - 0.08,
      mouseButtons: { left: 'rotate', middle: 'pan', right: 'rotate' },
      autoUpdate: false,
    });

    this.fx3d = new FxRenderer3d({
      parent: this.view.root,
      camera: this.view.camera,
      sampleGroundY: () => 0,
    });
    this.fx = new CombatFx(
      (cue) => {
        if (!this.muted && this.rate === 1) fxAudio.play(cue);
      },
      () => false,
      this.fx3d,
    );
    this.hudLayer.addChild(this.fx.labels);

    this.updateTokenPositions();

    app.ticker.add((ticker) => {
      if (this.destroyed) return;
      const moved = this.orbit.update(ticker);
      if (this.playing) {
        this.advance(Math.min(50, ticker.deltaMS));
      } else if (moved) {
        this.renderFrame();
      }
    });
  }

  static async create(host: HTMLElement, onClock: (clock: StageClock) => void): Promise<EffectStage3d> {
    const app = new Application();
    await app.init({
      antialias: true,
      preference: 'webgl',
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      width: 600,
      height: 350,
      background: 0x252b33,
    });
    host.appendChild(app.canvas);
    return new EffectStage3d(app, onClock);
  }

  resize(width: number, height: number): void {
    if (this.destroyed || width < 1 || height < 1) return;
    this.viewWidth = width;
    this.viewHeight = height;
    this.app.renderer.resize(width, height);
    if (!this.playing && this.effect) this.renderFrame();
  }

  /** A light floor shows whether an effect still reads on a bright map. */
  setBright(bright: boolean): void {
    if (this.destroyed) return;
    this.app.renderer.background.color = bright ? 0xcbbf9f : 0x252b33;
    this.view.environment = {
      skyColor: 0xc2d8f0,
      groundColor: bright ? 0x85785f : 0x3b3630,
      intensity: bright ? 0.85 : 0.7,
    };
    const nextTex = createFloorTexture(bright);
    const prevTex = this.floorTex;
    this.floorTex = nextTex;
    this.floorMat.textures.baseColor = nextTex;
    if (prevTex !== Texture.WHITE) prevTex.destroy(true);
  }

  setPace(rate: number, loop: boolean): void {
    this.rate = rate;
    this.loop = loop;
  }

  setObstacle(visible: boolean): void {
    if (this.destroyed) return;
    this.obstacleMesh.visible = visible;
    this.sun.fitShadowBounds();
  }

  private mapAnchor(id: string): FxAnchor {
    if (id === 'source') {
      return this.effect && this.scene === 'token' && isMelee(this.effect) ? STAGE.near : STAGE.source;
    }
    return this.effect && this.scene === 'token' && isMelee(this.effect)
      ? { ...STAGE.near, x: STAGE.near.x + 105 }
      : STAGE.target;
  }

  private pixelsPerMeter(x: number, y: number, z: number, center: { x: number; y: number }): number {
    const right = this.view.worldToScreen({ x: x + 0.5, y, z });
    const down = this.view.worldToScreen({ x, y, z: z + 0.5 });
    if (!right || !down) return 0;
    const a = right.x - center.x;
    const b = right.y - center.y;
    const c = down.x - center.x;
    const d = down.y - center.y;
    const sum = a * a + b * b + c * c + d * d;
    return 2 * Math.sqrt((sum + Math.sqrt(Math.max(0, sum * sum - 4 * (a * d - b * c) ** 2))) / 2);
  }

  private readonly anchor = (id: string): FxAnchor => {
    const base = this.mapAnchor(id);
    const wx = base.x * METERS_PER_UNIT;
    const wz = base.y * METERS_PER_UNIT;
    const map = { x: base.x, y: base.y, radius: base.radius, groundY: 0, bodyY: TOKEN_BODY_Y };
    const screen = this.view.worldToScreen({ x: wx, y: TOKEN_BODY_Y, z: wz });
    if (!screen || !Number.isFinite(screen.x) || !Number.isFinite(screen.y)) {
      return { x: this.viewWidth / 2, y: this.viewHeight / 2, radius: 24, square: 48, map };
    }
    const ppm = this.pixelsPerMeter(wx, TOKEN_BODY_Y, wz, screen);
    const radiusMeters = base.radius * METERS_PER_UNIT;
    return {
      x: screen.x,
      y: screen.y,
      radius: Math.max(8, radiusMeters * ppm),
      square: Math.max(20, TILE_SIZE_METERS * ppm),
      map,
    };
  };

  private updateTokenPositions(): void {
    const source = this.mapAnchor('source');
    const target = this.mapAnchor('target');
    this.sourceToken.root.position.set(source.x * METERS_PER_UNIT, 0, source.y * METERS_PER_UNIT);
    this.targetToken.root.position.set(target.x * METERS_PER_UNIT, 0, target.y * METERS_PER_UNIT);
    this.sun.fitShadowBounds();
  }

  /** Shows another effect. Keeps the moment on the clock, so a control can be judged on a still frame. */
  show(effect: MapEffect, scene: StageScene): void {
    if (this.destroyed) return;
    const moved = scene !== this.scene || !this.effect || isMelee(effect) !== isMelee(this.effect);
    this.effect = effect;
    this.scene = scene;
    const timings = stageEvents(effect, scene).map((event) =>
      timingOf(event, this.mapAnchor('source'), this.mapAnchor('target')),
    );
    this.length = Math.max(1, ...timings.map(({ end }) => end));
    this.land = timings[0]?.land ?? 0;
    if (moved) this.updateTokenPositions();
    this.seek(moved && !this.playing ? 0 : Math.min(this.time, this.length));
  }

  play(): void {
    if (this.destroyed) return;
    if (this.time >= this.length) this.seek(0);
    this.playing = true;
    this.muted = false;
    if (this.time === 0) this.restart(false);
    this.report();
  }

  pause(): void {
    if (this.destroyed) return;
    this.playing = false;
    this.report();
  }

  /** Any moment is drawn from the start of the effect: nothing depends on what was shown before. */
  seek(time: number): void {
    if (this.destroyed) return;
    this.time = Math.max(0, Math.min(this.length, time));
    this.renderFrame();
    this.report();
  }

  /** One screen frame back or forward. */
  step(frames: number): void {
    if (this.destroyed) return;
    this.playing = false;
    this.seek(this.time + frames * FRAME_MS);
  }

  private renderFrame(): void {
    if (!this.effect || this.destroyed) return;
    this.restart(true);
    this.fx.tick('studio', this.anchor, this.base + this.time);
  }

  private restart(muted: boolean): void {
    if (!this.effect) return;
    this.muted = muted;
    this.base += 100_000;
    this.fx.clear();
    this.fx.play(stageEvents(this.effect, this.scene));
    this.fx.tick('studio', this.anchor, this.base);
  }

  private advance(elapsed: number): void {
    if (!this.playing || this.destroyed) return;
    this.time += elapsed * this.rate;
    if (this.time >= this.length + (this.loop ? REST_MS * this.rate : 0)) {
      if (!this.loop) {
        this.playing = false;
        this.seek(this.length);
        return;
      }
      this.time = 0;
      this.restart(false);
    }
    this.fx.tick('studio', this.anchor, this.base + this.time);
    this.report();
  }

  private report(): void {
    this.onClock({
      time: Math.min(this.time, this.length),
      land: this.land,
      length: this.length,
      playing: this.playing,
    });
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.app.ticker.stop();
    this.orbit.destroy();
    this.fx.destroy();
    this.floorGeo.destroy(true);
    this.floorMat.destroy();
    if (this.floorTex !== Texture.WHITE) this.floorTex.destroy(true);
    this.tokenGeos.rim.destroy(true);
    this.tokenGeos.disc.destroy(true);
    this.tokenGeos.body.destroy(true);
    this.tokenGeos.head.destroy(true);
    this.tokenRimMat.destroy();
    this.sourceToken.bodyMat.destroy();
    this.targetToken.bodyMat.destroy();
    this.obstacleGeo.destroy(true);
    this.obstacleMat.destroy();
    if (this.obstacleTex !== Texture.WHITE) this.obstacleTex.destroy(true);
    this.app.destroy({ removeView: true, releaseGlobalResources: false }, { children: true });
  }
}
