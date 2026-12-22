import { Container3D, CylinderGeometry, Mesh3D } from '@pixi/3d';
import type { GizmoWorldPoint, LightAxis } from '../../canvas/map-hud';
import { GIZMO_AXES, createGizmoMaterial } from './transformGizmoStyle';

const axisMap = { x: 'x', y: 'elevationFeet', z: 'y' } as const;
const colorHex = (color: readonly number[]) => color.reduce((hex, channel) => hex * 256 + Math.round(channel * 255), 0);

/** Same native overlay/material and world-axis colors as the editor rotation gizmo. */
export class LightTranslationGizmo {
  private destroyed = false;
  private readonly root = new Container3D({ label: 'light_translation_gizmo' });
  private readonly shaft = new CylinderGeometry({ radiusTop: 0.018, radiusBottom: 0.018, height: 0.78, radialSegments: 12 });
  private readonly tip = new CylinderGeometry({ radiusTop: 0, radiusBottom: 0.075, height: 0.22, radialSegments: 16 });
  private readonly axes = GIZMO_AXES.map(spec => {
    const group = new Container3D({ label: 'light_axis_' + spec.axis });
    const material = createGizmoMaterial(false);
    const shaft = new Mesh3D({ geometry: this.shaft, material, castShadow: false, receiveShadow: false });
    const tip = new Mesh3D({ geometry: this.tip, material, castShadow: false, receiveShadow: false });
    shaft.position.set(0, 0.39, 0);
    tip.position.set(0, 0.89, 0);
    if (spec.axis === 'x') group.rotation.set(0, 0, -Math.PI / 2);
    if (spec.axis === 'z') group.rotation.set(Math.PI / 2, 0, 0);
    group.addChild(shaft, tip);
    this.root.addChild(group);
    return { axis: axisMap[spec.axis], group, material, color: colorHex(spec.color) };
  });

  constructor(private readonly overlay: Container3D) {
    this.root.visible = false;
    overlay.addChild(this.root);
  }

  set(center: GizmoWorldPoint, scale: number, visible: ReadonlySet<LightAxis>, active: LightAxis | null, hovered: LightAxis | null): void {
    if (this.destroyed) return;
    this.root.visible = true;
    this.root.position.set(center.x, center.y, center.z);
    this.root.scale.set(scale, scale, scale);
    for (const axis of this.axes) {
      axis.group.visible = visible.has(axis.axis);
      axis.material.baseColor = axis.axis === (active ?? hovered) ? 0xfff26b : axis.color;
      axis.material.alpha = active !== null && axis.axis !== active ? 0.28 : 0.96;
    }
  }

  hide(): void { if (!this.destroyed) this.root.visible = false; }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.overlay.removeChild(this.root);
    this.root.destroy({ children: true });
    this.shaft.destroy(true);
    this.tip.destroy(true);
    for (const axis of this.axes) axis.material.destroy();
  }
}
