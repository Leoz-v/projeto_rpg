import { describe, expect, it } from 'vitest';
import { measureRulerPath } from './ruler';
import { RulerPath } from './ruler-path';

const map = { width: 12, height: 12 };
const at = (x: number, y = 150) => ({ x, y });
const token = { id: 'a', mapId: 'm', position: at(100, 100), size: 'medium' as const };
const path = () => new RulerPath(() => undefined);

describe('ruler movement', () => {
  it('tracks a drag from a token without accumulating pointer samples as stops', () => {
    const ruler = path();
    ruler.begin(at(150), map, 'line', false, token);
    expect(ruler.snapshot()?.waypoints).toEqual([]);
    ruler.move(at(250), map);
    ruler.move(at(450), map);
    expect(ruler.snapshot()?.waypoints).toEqual([at(400, 100)]);
    expect(measureRulerPath(ruler.points).feet).toBe(15);
    ruler.begin(at(450, 350), map, 'line', true);
    ruler.begin(at(150, 350), map, 'line', true);
    expect(measureRulerPath(ruler.points).feet).toBe(40);
    ruler.undo();
    expect(measureRulerPath(ruler.points).feet).toBe(25);
    expect(ruler.snapshot()?.waypoints).toEqual([at(400, 100), at(400, 300)]);
  });

  it('keeps ordinary lines, lines ending on a token and radii measurement-only', () => {
    const ruler = path();
    ruler.begin(at(450), map, 'line', false);
    ruler.begin(at(150), map, 'line', true, token);
    expect(ruler.snapshot()).toBeNull();
    ruler.begin(at(150), map, 'radius', false, token);
    ruler.move(at(450), map);
    expect(ruler.snapshot()).toBeNull();
    expect(ruler.points).toEqual([at(1, 1), at(4, 1)]);
  });

  it('anchors a plan to the original position even if the token moves', () => {
    const ruler = path();
    const moving = { ...token, position: { ...token.position } };
    ruler.begin(at(150), map, 'line', false, moving);
    moving.position.x = 400;
    expect(ruler.snapshot()?.token.position).toEqual(at(100, 100));
  });

  it('allows click then click, removes duplicate dots and retains a return to the start', () => {
    const ruler = path();
    ruler.begin(at(150), map, 'line', false, token);
    ruler.begin(at(250), map, 'line', false);
    ruler.begin(at(250), map, 'line', true);
    ruler.begin(at(150), map, 'line', true, token);
    expect(ruler.snapshot()?.waypoints).toEqual([at(200, 100), token.position]);
    expect(measureRulerPath(ruler.points).feet).toBe(10);
    ruler.clear();
    expect(ruler.snapshot()).toBeNull();
    expect(ruler.points).toEqual([]);
  });

  it('measures from the actual center of a large piece and clamps to the map edge', () => {
    const ruler = path();
    ruler.begin(at(280), map, 'line', false, { ...token, size: 'large' });
    ruler.move(at(1190, 200), map);
    expect(ruler.snapshot()?.waypoints).toEqual([at(1000, 100)]);
    expect(ruler.points).toEqual([at(1.5, 1.5), at(10.5, 1.5)]);
    expect(measureRulerPath(ruler.points).feet).toBe(45);
  });
});
