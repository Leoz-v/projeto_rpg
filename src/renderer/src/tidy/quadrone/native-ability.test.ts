import { describe, expect, it, vi } from 'vitest';
import { FoundryBridgeAdapter } from './FoundryBridgeAdapter';
import { createDefaultRoller } from './adapter';
import type { ProjetoRpgHostBridge } from './host-api';

describe('native ability checks', () => {
  it('sends the character id and ability, without a client modifier', async () => {
    const bridge: ProjetoRpgHostBridge = {
      characterSheet: async () => ({ ok: false, error: { code: 'TEST', message: 'unused' } }),
      sendIntent: async () => ({ ok: true, value: { status: 'applied' } }),
    };
    const send = vi.spyOn(bridge, 'sendIntent');
    const adapter = new FoundryBridgeAdapter(bridge);
    expect(await adapter.rollCharacterAbility('pc', 'dex', 'gm')).toBeNull();
    expect(send).toHaveBeenCalledWith({ kind: 'roll.d20', data: { characterId: 'pc', target: { kind: 'ability', ability: 'dex' }, visibility: 'gm' } });
    createDefaultRoller('pc', adapter, vi.fn()).roll({ kind: 'ability', ability: 'wis' });
    expect(send).toHaveBeenCalledWith({ kind: 'roll.d20', data: { characterId: 'pc', target: { kind: 'ability', ability: 'wis' }, visibility: 'public' } });
  });
});
