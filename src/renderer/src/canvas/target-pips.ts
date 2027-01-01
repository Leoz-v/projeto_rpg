import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { computePipOrigin, type TargetingSettings, targetingVisualSignature, type TargetPipEntry } from './targeting';

/**
 * Quem mais está mirando um token: uma bolinha ou um retrato por pessoa (nota
 * 0122). Desenhado num quadrado de `side`, igual no mapa 2D e no 3D (nota 0403).
 */
export class TargetPips {
  readonly view = new Container();
  private signature = '';

  constructor(private readonly texture: (sha256: string) => Promise<Texture | null>, private readonly changed: () => void) {}

  update(side: number, pips: readonly TargetPipEntry[], targeting: TargetingSettings): void {
    const signature = `${String(side)}|${targetingVisualSignature(targeting)}|${pips.map((p) => `${p.playerId}:${String(p.color)}:${p.imageSha ?? ''}`).join(',')}`;
    if (signature === this.signature) return;
    this.signature = signature;
    this.view.removeChildren().forEach((child) => { child.destroy({ children: true }); });

    const origin = computePipOrigin(side, side, pips.length, targeting);
    const r = targeting.pipSize;
    const borderW = targeting.borderThickness;
    for (const [i, { color, imageSha }] of pips.entries()) {
      const cx = origin.x + r + i * targeting.pipOffset + targeting.pipOffsetX;
      const cy = origin.y + r + targeting.pipOffsetY;
      const pip = new Container();
      this.view.addChild(pip);
      if (!targeting.portraitPips || imageSha === null) {
        pip.addChild(new Graphics().circle(cx, cy, Math.max(4, r * 0.65)).fill(color).stroke({ width: Math.max(1, borderW), color: 0x000000 }));
        continue;
      }
      pip.addChild(new Graphics().circle(cx, cy, r).fill(color));
      void this.texture(imageSha).then((texture) => {
        if (!texture || pip.destroyed) return;
        const sprite = new Sprite(texture);
        sprite.anchor.set(0.5);
        sprite.position.set(cx, cy);
        sprite.setSize(r * 2 * targeting.pipImgScale);
        const mask = new Graphics().circle(cx, cy, r).fill(0xffffff);
        sprite.mask = mask;
        pip.addChildAt(mask, 1);
        pip.addChildAt(sprite, 2);
        this.changed();
      });
      if (borderW > 0) {
        pip.addChild(new Graphics().circle(cx, cy, r).stroke({ width: borderW, color: 0x000000 })
          .circle(cx, cy, r).stroke({ width: Math.max(1, borderW / 2), color }));
      }
    }
  }
}
