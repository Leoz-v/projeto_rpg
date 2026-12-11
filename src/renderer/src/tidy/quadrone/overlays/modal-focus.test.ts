import { describe, expect, it } from 'vitest';
import { canRestoreModalFocus, tabBoundaryTarget } from './modal-focus';

const element = (...children: Element[]) =>
  ({ contains: (child: Element) => children.includes(child) }) as unknown as HTMLElement;

describe('modal focus restoration', () => {
  const body = element();
  const opener = element();
  const insideClosing = element();
  const closing = element(insideClosing);
  const parent = element(opener);
  const newer = element();
  const hostControl = element();

  it('returns to the opener after removal, including inside the revealed parent', () => {
    expect(canRestoreModalFocus(body, body, closing, opener)).toBe(true);
    expect(canRestoreModalFocus(insideClosing, body, closing, opener, parent)).toBe(true);
  });

  it('does not steal focus from a host control or a newer live modal', () => {
    expect(canRestoreModalFocus(hostControl, body, closing, opener)).toBe(false);
    expect(canRestoreModalFocus(body, body, closing, opener, newer)).toBe(false);
  });
});

it('wraps at the boundaries and otherwise leaves native Tab order alone', () => {
  const stops = ['first', 'middle', 'last'];
  expect(tabBoundaryTarget(stops, 'last', 'frame', false)).toBe('first');
  expect(tabBoundaryTarget(stops, 'first', 'frame', true)).toBe('last');
  expect(tabBoundaryTarget(stops, 'middle', 'frame', false)).toBeUndefined();
  expect(tabBoundaryTarget(stops, 'frame', 'frame', true)).toBe('last');
  expect(tabBoundaryTarget([], null, 'frame', false)).toBe('frame');
});
