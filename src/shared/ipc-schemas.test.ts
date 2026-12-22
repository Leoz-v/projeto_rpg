import { describe, expect, it } from 'vitest';
import { AppInfoSchema, HostTableRequestSchema } from './ipc-schemas';

describe('AppInfoSchema', () => {
  it('accepts a valid payload', () => {
    expect(
      AppInfoSchema.safeParse({ appVersion: '0.1.0', protocolVersion: 1, rulesEngineVersion: '0.1.0' })
        .success,
    ).toBe(true);
  });

  it('rejects a non-integer protocol version', () => {
    expect(
      AppInfoSchema.safeParse({ appVersion: '0.1.0', protocolVersion: 1.5, rulesEngineVersion: '0.1.0' })
        .success,
    ).toBe(false);
  });
});

describe('HostTableRequestSchema', () => {
  it('limits the number of players from 1 to 20', () => {
    const accepts = (maxPlayers?: number): boolean => HostTableRequestSchema.safeParse({ campaign: { kind: 'new', name: 'Mina' }, displayName: 'Mestre', maxPlayers }).success;
    expect([undefined, 1, 20].map(accepts)).toEqual([true, true, true]);
    expect([0, 1.5, 21].map(accepts)).toEqual([false, false, false]);
  });
});
