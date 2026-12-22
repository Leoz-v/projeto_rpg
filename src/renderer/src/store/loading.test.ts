import { expect, it } from 'vitest';
import { assetProgress, isReceivingTable, reportLoading, resetLoading } from './loading';

it('tracks each file and the connection, and forgets both with the table', () => {
  expect(assetProgress('a')).toBeUndefined();
  reportLoading({ kind: 'assetProgress', sha256: 'a', received: 1, total: 4 });
  reportLoading({ kind: 'connecting' });
  expect(assetProgress('a')).toBe(0.25);
  expect(assetProgress('b')).toBeUndefined();
  expect(assetProgress(null)).toBeUndefined();
  expect(isReceivingTable()).toBe(true);
  resetLoading();
  expect(assetProgress('a')).toBeUndefined();
  expect(isReceivingTable()).toBe(false);
});
