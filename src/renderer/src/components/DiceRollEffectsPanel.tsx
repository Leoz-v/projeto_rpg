import { useState } from 'react';
import { DICE_ROLL_ROLES, DiceRollRoleSchema, SHARED_DIE_EFFECTS, SharedDieEffectSchema, type DiceRollEffects, type IntentData } from '../../../shared/protocol';
import { sendIntent } from '../store/table';

export function DiceRollEffectsPanel({ effects, isGm }: { effects: DiceRollEffects; isGm: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function save(data: IntentData<'dice.roll_effect'>) {
    setBusy(true);
    setError(null);
    void sendIntent({ kind: 'dice.roll_effect', data }).then(setError, () => {
      setError('Não foi possível atualizar os efeitos da mesa.');
    }).finally(() => { setBusy(false); });
  }

  return <section className="vtt-dsn-shared" aria-label="Efeitos da mesa">
    <p className="hint">Celebrações visuais e silenciosas para rolagens públicas. Não mudam a bandeja nem os efeitos locais e respeitam a preferência de movimento reduzido.</p>
    {!isGm && <p className="hint">Só o mestre pode alterar estes efeitos.</p>}
    <ul>{DiceRollRoleSchema.options.map(role => <li key={role}>
      <label>{DICE_ROLL_ROLES[role]}{' '}
        <select disabled={!isGm || busy} value={effects[role] ?? 'none'} onChange={event => {
          save({ role, effect: SharedDieEffectSchema.parse(event.currentTarget.value) });
        }}>
          {SharedDieEffectSchema.options.map(id => <option key={id} value={id}>{SHARED_DIE_EFFECTS[id]}</option>)}
        </select>
      </label>
    </li>)}</ul>
    {error && <p role="alert">{error}</p>}
  </section>;
}
