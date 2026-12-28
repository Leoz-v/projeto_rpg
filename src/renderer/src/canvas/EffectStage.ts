import 'pixi.js/unsafe-eval';
import { Application, Container, Graphics } from 'pixi.js';
import type { MapEffect } from '../../../shared/map-effect';
import { CombatFx, type FxAnchor, timingOf } from './combat-fx';
import { isMelee, STAGE, stageEvents, type StageScene } from './effect-presets';
import { fxAudio } from './fx-sound';

/** `land` is when the effect reaches the target. */
export interface StageClock { time: number; land: number; length: number; playing: boolean }

/** Common interface shared by the 2D and 3D Effect Studio preview stages. */
export interface EffectStageHandle {
  resize(width: number, height: number): void;
  setBright(bright: boolean): void;
  setPace(rate: number, loop: boolean): void;
  setObstacle?(visible: boolean): void;
  show(effect: MapEffect, scene: StageScene): void;
  play(): void;
  pause(): void;
  seek(time: number): void;
  step(frames: number): void;
  destroy(): void;
}

/** Silence between two loops, so each one is seen apart. */
const REST_MS = 450;
const FRAME_MS = 1000 / 60;

/** The studio's stage: one effect between two tokens, on a clock that can stop, slow down and go back. */
export class EffectStage implements EffectStageHandle {
  private readonly world = new Container();
  private readonly floor = new Graphics();
  private readonly tokens = new Graphics();
  private readonly fx: CombatFx;
  private effect: MapEffect | undefined;
  private scene: StageScene = 'token';
  private time = 0;
  private length = 1;
  private land = 0;
  private base = 0;
  private playing = false;
  private muted = true;
  private bright = false;
  private destroyed = false;
  private rate = 1;
  private loop = true;

  private constructor(private readonly app: Application, private readonly onClock: (clock: StageClock) => void) {
    // Whoever opens the studio asked to see it move; it never starts on its own with reduced motion.
    this.fx = new CombatFx((cue) => { if (!this.muted && this.rate === 1) fxAudio.play(cue); }, () => false);
    this.world.addChild(this.floor, this.tokens, this.fx.view, this.fx.labels);
    app.stage.addChild(this.world);
    app.ticker.add(({ deltaMS }) => { this.advance(Math.min(50, deltaMS)); });
  }

  static async create(host: HTMLElement, onClock: (clock: StageClock) => void): Promise<EffectStage> {
    const app = new Application();
    await app.init({ background: 0x252b33, antialias: true, autoDensity: true, resolution: window.devicePixelRatio || 1, width: 600, height: 350 });
    host.appendChild(app.canvas);
    return new EffectStage(app, onClock);
  }

  resize(width: number, height: number): void {
    if (this.destroyed || width < 1 || height < 1) return;
    this.app.renderer.resize(width, height);
    const scale = Math.min(width / STAGE.width, height / STAGE.height);
    this.world.scale.set(scale);
    this.world.position.set((width - STAGE.width * scale) / 2, (height - STAGE.height * scale) / 2);
  }

  /** A light floor shows whether an effect still reads on a bright map. */
  setBright(bright: boolean): void {
    this.bright = bright;
    this.app.renderer.background.color = bright ? 0xcbbf9f : 0x252b33;
    this.drawSet();
  }

  setPace(rate: number, loop: boolean): void {
    this.rate = rate;
    this.loop = loop;
  }

  private source(): FxAnchor { return this.effect && this.scene === 'token' && isMelee(this.effect) ? STAGE.near : STAGE.source; }
  private readonly anchor = (id: string): FxAnchor => {
    if (id === 'source') return this.source();
    // A blow needs the target within reach.
    return this.effect && this.scene === 'token' && isMelee(this.effect) ? { ...STAGE.near, x: STAGE.near.x + 105 } : STAGE.target;
  };

  private drawSet(): void {
    this.floor.clear();
    for (let x = 0; x <= STAGE.width; x += 100) this.floor.moveTo(x, 0).lineTo(x, STAGE.height);
    for (let y = 50; y <= STAGE.height; y += 100) this.floor.moveTo(0, y).lineTo(STAGE.width, y);
    this.floor.stroke({ color: this.bright ? 0x6d624c : 0x808b99, alpha: 0.25, width: 2 });
    this.tokens.clear();
    for (const [id, color] of [['source', 0x2b5d6b], ['target', 0x7a3329]] as const) {
      const { x, y, radius } = this.anchor(id);
      this.tokens.circle(x, y, radius * 0.92).fill(color).stroke({ color: 0xd9b36c, width: 4 });
    }
  }

  /** Shows another effect. Keeps the moment on the clock, so a control can be judged on a still frame. */
  show(effect: MapEffect, scene: StageScene): void {
    const moved = scene !== this.scene || !this.effect || isMelee(effect) !== isMelee(this.effect);
    this.effect = effect;
    this.scene = scene;
    const timings = stageEvents(effect, scene).map((event) => timingOf(event, this.anchor('source'), this.anchor('target')));
    this.length = Math.max(1, ...timings.map(({ end }) => end));
    this.land = timings[0]?.land ?? 0;
    if (moved) this.drawSet();
    this.seek(moved && !this.playing ? 0 : Math.min(this.time, this.length));
  }

  play(): void {
    if (this.time >= this.length) this.seek(0);
    this.playing = true;
    this.muted = false;
    if (this.time === 0) this.restart(false);
    this.report();
  }
  pause(): void { this.playing = false; this.report(); }

  /** Any moment is drawn from the start of the effect: nothing depends on what was shown before. */
  seek(time: number): void {
    this.time = Math.max(0, Math.min(this.length, time));
    this.restart(true);
    this.fx.tick('studio', this.anchor, this.base + this.time);
    this.report();
  }
  /** One screen frame back or forward. */
  step(frames: number): void {
    this.playing = false;
    this.seek(this.time + frames * FRAME_MS);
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
      if (!this.loop) { this.playing = false; this.seek(this.length); return; }
      this.time = 0;
      this.restart(false);
    }
    this.fx.tick('studio', this.anchor, this.base + this.time);
    this.report();
  }

  private report(): void { this.onClock({ time: Math.min(this.time, this.length), land: this.land, length: this.length, playing: this.playing }); }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.fx.destroy();
    this.app.destroy({ removeView: true, releaseGlobalResources: false }, { children: true });
  }
}
