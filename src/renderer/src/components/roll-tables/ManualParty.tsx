import { useState } from 'react';
import type { PartyRequest } from '../../../../shared/protocol';

/** O grupo de um sorteio: os personagens da mesa ou, sem nenhum com nível, a quantidade e o nível digitados. */
export function usePartyRequest(characterIds: readonly string[]) {
  const [count, setCount] = useState('4');
  const [level, setLevel] = useState('1');
  const whole = (raw: string) => (/^\d+$/.test(raw) && Number(raw) >= 1 && Number(raw) <= 20 ? Number(raw) : undefined);
  const [people, each] = [whole(count), whole(level)];
  const party: PartyRequest | undefined = characterIds.length > 0 ? { characterIds: characterIds.slice(0, 20) } : people && each ? { count: people, level: each } : undefined;
  const fields = characterIds.length > 0 ? null : <div className="row">
    <label>Personagens <input type="number" min={1} max={20} value={count} onChange={(e) => { setCount(e.target.value); }} /></label>
    <label>Nível do grupo <input type="number" min={1} max={20} value={level} onChange={(e) => { setLevel(e.target.value); }} /></label>
  </div>;
  return { party, fields };
}
