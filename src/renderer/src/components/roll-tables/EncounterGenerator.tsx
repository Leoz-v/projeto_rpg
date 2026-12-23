import { useState } from 'react';
import { type CreatureType, type Environment, ENVIRONMENTS } from 'rules-engine/schemas';
import type { EncounterRequest, SessionState } from '../../../../shared/protocol';
import { sendIntent } from '../../store/table';
import { CREATURE_TYPES } from '../../tidy/quadrone/sheets/item/activity-special-configuration';
import { Icon } from '../Icon';
import { crLabel } from '../sheet-labels';
import { ENVIRONMENT_LABEL } from './draft';
import { DIFFICULTY_NAME } from './generated';
import { usePartyRequest } from './ManualParty';
import { MonsterEnvironmentsButton } from './MonsterEnvironments';
import { useArrival } from './useArrival';

const CRS = [0, 0.125, 0.25, 0.5, ...Array.from({ length: 30 }, (_, i) => i + 1)];

/** Sorteio de encontro pelo orçamento de XP (nota 0327). O Host sorteia; a janela de Preparar encontro abre com o resultado. */
export function EncounterGenerator({ state, characterIds }: { state: SessionState; characterIds: readonly string[] }) {
  const [difficulty, setDifficulty] = useState<EncounterRequest['difficulty']>('moderate');
  const [environment, setEnvironment] = useState<Environment | ''>('');
  const [type, setType] = useState<CreatureType | ''>('');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const arrival = useArrival(state.chat, 'encounter_generated');
  const { party, fields } = usePartyRequest(characterIds);
  const inverted = min !== '' && max !== '' && Number(min) > Number(max);
  const generate = async () => {
    if (!party) return;
    setBusy(true);
    setError(null);
    arrival.expect();
    const problem = await sendIntent({ kind: 'encounter.generate', data: {
      party, difficulty, ...(environment ? { environment } : {}), ...(type ? { creatureType: type } : {}), ...(min ? { minCr: Number(min) } : {}), ...(max ? { maxCr: Number(max) } : {}),
    } }).catch(() => 'Não foi possível falar com a mesa.');
    setBusy(false);
    setError(problem);
    if (problem !== null) arrival.cancel();
  };
  const crOptions = <><option value="">Automático</option>{CRS.map((cr) => <option key={cr} value={cr}>{crLabel(cr)}</option>)}</>;

  return <form className="stack encounter-generator" aria-label="Sortear encontro" onSubmit={(e) => { e.preventDefault(); void generate(); }}>
    {fields}
    <div className="row">
      <label>Dificuldade
        <select value={difficulty} onChange={(e) => { setDifficulty(e.target.value as EncounterRequest['difficulty']); }}>
          {(Object.keys(DIFFICULTY_NAME) as EncounterRequest['difficulty'][]).map((key) => <option key={key} value={key}>{DIFFICULTY_NAME[key].replace(/^./, (c) => c.toUpperCase())}</option>)}
        </select>
      </label>
      <label>Ambiente
        <select value={environment} onChange={(e) => { setEnvironment(e.target.value as Environment | ''); }}>
          <option value="">Qualquer</option>
          {ENVIRONMENTS.map((key) => <option key={key} value={key}>{ENVIRONMENT_LABEL[key]}</option>)}
        </select>
      </label>
    </div>
    <label>Tipo de criatura
      <select value={type} onChange={(e) => { setType(e.target.value as CreatureType | ''); }}>
        <option value="">Qualquer</option>
        {(Object.keys(CREATURE_TYPES) as CreatureType[]).map((key) => <option key={key} value={key}>{CREATURE_TYPES[key]}</option>)}
      </select>
    </label>
    <div className="row">
      <label>ND mínimo <select value={min} onChange={(e) => { setMin(e.target.value); }}>{crOptions}</select></label>
      <label>ND máximo <select value={max} onChange={(e) => { setMax(e.target.value); }}>{crOptions}</select></label>
    </div>
    {inverted ? <p role="alert" className="error">O ND mínimo passa do máximo.</p> : max === '' && <p className="hint">No automático, nenhuma criatura passa do nível do grupo.</p>}
    {error && <p role="alert" className="error">{error}</p>}
    <button type="submit" disabled={busy || !party || inverted}><Icon name="dice-d20" /> {busy ? 'Sorteando…' : 'Sortear encontro'}</button>
    <MonsterEnvironmentsButton state={state} />
  </form>;
}
