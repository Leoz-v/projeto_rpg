import type { Point } from '../../../../shared/protocol';

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => x * x * (3 - 2 * x);

export const stepTiming = {
  finishStep: true,
  duration: (cells: number) => Math.min(610, 248 + 50 * cells),
  ease: (t: number) => smooth(clamp((t - 0.11) / 0.66)),
};

// Even the low edge of a tilted square base must stay above the board.
function pose(side: number, x: number, y: number, z: number, pitch: number, yaw: number, roll: number) {
  return { x, y: Math.max(y, 0.5 * side * (Math.abs(pitch) + Math.abs(roll))), z, pitch, yaw, roll };
}

export function stepPose(side: number, { from, to, t }: { from: Point; to: Point; t: number }) {
  const distance = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const dx = (to.x - from.x) / distance, dz = (to.y - from.y) / distance;
  // Vary the grip per leg, keeping the same path on every redraw.
  const grip = Math.sin(0.031 * from.x + 0.057 * from.y + 0.013 * to.x - 0.023 * to.y);
  const rise = 1 - (1 - clamp(t / (0.45 + grip * 0.055))) ** 2;
  const fall = clamp((t - 0.45) / 0.33) ** 2;
  const arc = rise * (1 - fall);
  const rock = Math.sin(2 * Math.PI * clamp((t - 0.78) / 0.22)) * (1 - t);
  const lean = 0.21 * Math.sin(2 * Math.PI * t) * arc - 0.28 * rock;
  const across = (grip * 0.11 + 0.035) * arc;
  const scale = Math.min(side, 2.3);
  return pose(side, -dz * scale * across, scale * (0.38 + grip * 0.055) * arc, dx * scale * across,
    -dz * lean - dx * across, across * 1.35, dx * lean - dz * across);
}

interface Grip {
  kind: 'hold';
  start: number;
  last: number;
  travel: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
}
type Pose = ReturnType<typeof pose>;
export type HandMotion = Grip | ({ kind: 'drop'; start: number } & Pose);

export function grabHand(now: number): Grip {
  return { kind: 'hold', start: now, last: now, travel: 0, x: 0, z: 0, vx: 0, vz: 0 };
}

// The pointer holds the top. The heavier base trails it like a damped pendulum.
// Integrate analytically so extra render frames between mouse events change nothing.
export function moveHand(hand: Grip, side: number, dx: number, dz: number, now: number): void {
  const dt = Math.max(0, now - hand.last) / 1000;
  const decay = Math.exp(-12 * dt);
  const c = decay * Math.cos(21 * dt), s = decay * Math.sin(21 * dt);
  const x = hand.x * c + hand.vx * s - dx / side;
  const z = hand.z * c + hand.vz * s - dz / side;
  const bound = Math.max(1, Math.hypot(x, z) / 0.18);
  hand.vx = hand.vx * c - hand.x * s;
  hand.vz = hand.vz * c - hand.z * s;
  hand.x = x / bound;
  hand.z = z / bound;
  hand.travel += Math.hypot(dx, dz) / side;
  hand.last = now;
}

export function handPose(side: number, hand: HandMotion, now: number) {
  const elapsed = Math.max(0, now - hand.start);
  if (hand.kind === 'hold') {
    moveHand(hand, side, 0, 0, now);
    const lift = 1 - (1 - clamp(elapsed / 135 + hand.travel * 2.4)) ** 3;
    const grip = Math.sin(elapsed * 0.006) * 0.02 + Math.sin(elapsed * 0.014) * 0.009;
    const height = lift * (0.34 + grip + 0.42 * Math.hypot(hand.x, hand.z));
    return pose(side, side * hand.x, Math.min(side, 2.4) * height, side * hand.z,
      -hand.z * 1.22 + lift * 0.035, (0.055 + grip) * lift + (hand.x - hand.z) * 0.48,
      hand.x * 1.22 + lift * (grip - 0.04));
  }

  // Only descend from the actual release pose. The first edge hits at 105 ms.
  if (elapsed >= 200) return null;
  const t = clamp(elapsed / 105);
  const carry = 1 - smooth(t);
  const impact = clamp((elapsed - 105) / 95);
  const tap = Math.sin(impact * 2 * Math.PI) * (1 - impact) * 0.056;
  return pose(side, hand.x * carry, hand.y * (1 - t * t), hand.z * carry,
    hand.pitch * carry + tap, hand.yaw * carry, hand.roll * carry - tap * 0.6);
}
