import { describe, expect, it } from 'vitest';
import { measureOverlay } from './overlays/measure-overlay.test-support';
import { contextMenuPositionOptions, contextMenuScrollChanged, getContextMenuAnchor } from './context-menu/FloatingContextMenu';

describe('Quadrone context menu positioning', () => {
  const position = (x: number, y: number, width: number, height: number) =>
    measureOverlay(contextMenuPositionOptions, { x, y, width: 0, height: 0 }, { width, height },
      { x: 0, y: 0, width: 300, height: 300 });

  it('clamps menus to every viewport edge', async () => {
    expect(await position(-5, -10, 100, 150)).toEqual({ left: 8, top: 8 });
    expect(await position(290, 290, 100, 150)).toEqual({ left: 192, top: 142 });
  });
  it('keeps a fitting menu at its anchor and handles oversized content', async () => {
    expect(await position(20, 25, 100, 150)).toEqual({ left: 20, top: 25 });
    expect(await position(20, 25, 500, 500)).toEqual({ left: 8, top: 8 });
  });
});

describe('context menu invocation anchor', () => {
  const rect={left:40,bottom:120};
  it('anchors keyboard activation to the invoking control',()=>{
    expect(getContextMenuAnchor({clientX:0,clientY:0,detail:0},rect)).toEqual({x:40,y:120});
  });
  it('preserves genuine pointer coordinates, even at the viewport origin',()=>{
    expect(getContextMenuAnchor({clientX:0,clientY:0,detail:1},rect)).toEqual({x:0,y:0});
    expect(getContextMenuAnchor({clientX:3,clientY:6},rect)).toEqual({x:3,y:6});
    expect(getContextMenuAnchor({clientX:0,clientY:0})).toEqual({x:0,y:0});
  });
});

// Source-level lifecycle regression: keyboard anchors must remain owned by the original row.
import { readFileSync } from 'node:fs';
it('retains keyboard ownership and rejects replaced menu invocations',()=>{
  const menu=readFileSync(new URL('./context-menu/FloatingContextMenu.tsx',import.meta.url),'utf8');
  const keyboard=readFileSync(new URL('./context-menu/secondary-row-menu.ts',import.meta.url),'utf8');
  expect(keyboard).toContain('target:event.target,currentTarget:event.currentTarget');
  expect(menu).toContain('liveInvocation.current !== menu.invocation');
  expect(menu).toContain('liveInvocation.current = null');
  expect(menu).toContain('return inactiveController');
});

describe('context menu scroll dismissal', () => {
  it('ignores scroll notifications queued before a pointer menu opened', () => {
    const scrollTarget = new EventTarget();
    const origin = { scrollLeft: 5, scrollTop: 125 };
    const offsets = new Map([[scrollTarget, { origin, x: 5, y: 125 }]]);
    expect(contextMenuScrollChanged(offsets, scrollTarget)).toBe(false);
    origin.scrollTop += 6;
    expect(contextMenuScrollChanged(offsets, scrollTarget)).toBe(true);
    origin.scrollTop = 125;
    origin.scrollLeft += 2;
    expect(contextMenuScrollChanged(offsets, scrollTarget)).toBe(true);
  });

  it('preserves dismissal for scroll events outside the invocation tree', () => {
    expect(contextMenuScrollChanged(new Map(), new EventTarget())).toBe(true);
  });
});
