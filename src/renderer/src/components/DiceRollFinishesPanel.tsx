import { useState } from 'react';
import { DICE_ROLL_ROLES, DiceRollRoleSchema, SHARED_DIE_FINISHES, SharedDieFinishSchema, type DiceRollFinishes, type IntentData } from '../../../shared/protocol';
import { sendIntent } from '../store/table';

export function DiceRollFinishesPanel({ finishes, isGm }: { finishes: DiceRollFinishes; isGm: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function save(data: IntentData<'dice.roll_finish'>) {
    setBusy(true);
    setError(null);
    void sendIntent({ kind: 'dice.roll_finish', data }).then(setError, () => {
      setError('Não foi possível atualizar as cores da campanha.');
    }).finally(() => { setBusy(false); });
  }

  return <section className="vtt-dsn-shared" aria-label="Cores por rolagem">
    <p className="hint">Uma cor da campanha substitui o acabamento pessoal nesse tipo de rolagem. Não muda os dados colocados na bandeja.</p>
    {!isGm && <p className="hint">Só o mestre pode alterar estas cores.</p>}
    <ul>{DiceRollRoleSchema.options.map(rollRole => <li key={rollRole}>
      <label>{DICE_ROLL_ROLES[rollRole]}{' '}
        <select disabled={!isGm || busy} value={finishes[rollRole] ?? ''} onChange={event => {
          const value = event.currentTarget.value;
          save({ role: rollRole, finish: value === '' ? null : SharedDieFinishSchema.parse(value) });
        }}>
          <option value="">Sem cor da campanha</option>
          {SharedDieFinishSchema.options.map(id => <option key={id} value={id}>{SHARED_DIE_FINISHES[id].label}</option>)}
        </select>
      </label>
    </li>)}</ul>
    {error && <p role="alert">{error}</p>}
  </section>;
}
