import { useState } from 'react';
import { SHARED_DIE_FINISHES, SharedDieFinishSchema, type SharedDieFinish } from '../../../shared/protocol';
import { sendIntent } from '../store/table';

export function PlayerDiceFinishPanel({ finish }: { finish: SharedDieFinish | undefined }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function update(value: string) {
    setBusy(true);
    setError(null);
    void sendIntent({ kind: 'dice.player_finish', data: { finish: value === '' ? null : SharedDieFinishSchema.parse(value) } })
      .then(setError, () => { setError('Não foi possível compartilhar o acabamento.'); })
      .finally(() => { setBusy(false); });
  }

  return <section className="vtt-dsn-shared" aria-label="Meu acabamento">
    <p className="hint">Compartilhe um acabamento predefinido com quem pode ver as suas rolagens. Suas imagens, modelos, sons e efeitos locais continuam privados.</p>
    <p className="hint">As cores da campanha e do personagem têm prioridade. Os dados da bandeja mantêm sua própria aparência.</p>
    <label>Acabamento compartilhado{' '}
      <select disabled={busy} value={finish ?? ''} onChange={event => { update(event.currentTarget.value); }}>
        <option value="">Não compartilhar</option>
        {SharedDieFinishSchema.options.map(id => <option key={id} value={id}>{SHARED_DIE_FINISHES[id].label}</option>)}
      </select>
    </label>
    {error && <p role="alert">{error}</p>}
  </section>;
}
