import { useState } from 'react';
import { MAX_SHARED_THROW_DICE, SHARED_DIE_EFFECTS, SHARED_DIE_FINISHES, SHARED_DIE_SIDES, InteractiveDicePolicySchema, InteractiveDicePreferenceSchema, type InteractiveDicePolicy, SharedDiceAccessSchema, SharedDieEffectSchema, SharedDieFinishSchema, type SharedDiceAccess, type SharedDieEffect, type SharedDie, type SharedDieFinish, type PendingTrayRoll, type Intent } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import type { NativeDicePreferences } from '../dice/native/table-preferences';


type TrayIntent = Extract<Intent, { kind: 'dice.interactive_policy' | 'dice.tray_effect' | 'dice.tray_finish' | 'dice.tray_access' | 'dice.place' | 'dice.restyle' | 'dice.effect' | 'dice.move' | 'dice.remove' | 'dice.throw' | 'dice.throw_group' | 'dice.tray_roll_parked' }>;
type TrayDie = SharedDie & { editable: boolean };
const finishOptions = SharedDieFinishSchema.options.map((id) =>
  <option key={id} value={id}>{SHARED_DIE_FINISHES[id].label}</option>);
const effectOptions = SharedDieEffectSchema.options.map((id) =>
  <option key={id} value={id}>{SHARED_DIE_EFFECTS[id]}</option>);

export function SharedDicePanel({ dice, ownerName, access, defaultFinish, defaultEffect, isGm, pending, profile, policy }: {
  dice: readonly TrayDie[]; ownerName: (id: string) => string; access: SharedDiceAccess; defaultFinish: SharedDieFinish; defaultEffect: SharedDieEffect; isGm: boolean; pending: PendingTrayRoll | undefined; profile: NativeDicePreferences; policy: InteractiveDicePolicy;
}) {
  const canUseTray = isGm || access === 'everyone';
  const [busy, setBusy] = useState(false);
  const [finish, setFinish] = useState<SharedDieFinish | undefined>();
  const [effect, setEffect] = useState<SharedDieEffect | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [interactive, setInteractive] = useState(() => profile.getInteractive());
  const [autoSpawn, setAutoSpawn] = useState(() => profile.getAutoSpawn());
  const [preferenceBusy, setPreferenceBusy] = useState(false);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const chosen = dice.filter((die) => die.editable && checked.has(die.id));

  function fits(diceToThrow: readonly TrayDie[]): boolean {
    if (!pending) return true;
    const sizes = pending.slots.filter(slot => !slot.thrown).map(slot => slot.sides);
    return diceToThrow.every(die => {
      const index = sizes.indexOf(die.sides);
      if (index < 0) return false;
      sizes.splice(index, 1);
      return true;
    });
  }

  function throwDice(diceToThrow: readonly TrayDie[]): void {
    const refs = diceToThrow.map(die => ({ id: die.id, expectedRevision: die.revision }));
    if (pending) submit({ kind: 'dice.tray_roll_parked', data: { id: pending.id, dice: refs } });
    else if (refs.length > 1) submit({ kind: 'dice.throw_group', data: { dice: refs } });
    else if (refs[0]) submit({ kind: 'dice.throw', data: refs[0] });
  }

  function submit(intent: TrayIntent): void {
    setBusy(true);
    setError(null);
    void sendIntent(intent).then((refused) => {
      setError(refused);
      if (!refused && (intent.kind === 'dice.throw_group' || intent.kind === 'dice.tray_roll_parked')) setChecked(new Set());
    }, () => { setError('Não foi possível atualizar a bandeja.'); })
      .finally(() => { setBusy(false); });
  }

  return <section className="vtt-dsn-shared" aria-label="Dados na mesa">
    {isGm && <fieldset className="vtt-dice-group">
    <legend>Configuração do mestre</legend>
    <div className="vtt-dice-playback-fields">
    <label>
      Acesso à bandeja compartilhada{' '}
      <select value={access} disabled={busy} onChange={(event) => {
        submit({ kind: 'dice.tray_access', data: { access: SharedDiceAccessSchema.parse(event.target.value) } });
      }}>
        <option value="everyone">Mestre e jogadores</option>
        <option value="gm">Somente o mestre</option>
      </select>
    </label>
    <label>
      Aparência padrão da bandeja{' '}
      <select value={defaultFinish} disabled={busy} onChange={(event) => {
        submit({ kind: 'dice.tray_finish', data: { finish: SharedDieFinishSchema.parse(event.target.value) } });
      }}>
        {finishOptions}
      </select>
    </label>
    <label>
      Efeito padrão da bandeja{' '}
      <select value={defaultEffect} disabled={busy} onChange={(event) => {
        submit({ kind: 'dice.tray_effect', data: { effect: SharedDieEffectSchema.parse(event.target.value) } });
      }}>
        {effectOptions}
      </select>
    </label>
    <label>
      Arremessos interativos da mesa{' '}
      <select value={policy} disabled={busy} onChange={(event) => {
        submit({ kind: 'dice.interactive_policy', data: { policy: InteractiveDicePolicySchema.parse(event.currentTarget.value) } });
      }}>
        <option value="disabled">Desativados</option>
        <option value="opt_in">Permitidos, sem esperar por padrão</option>
        <option value="opt_out">Permitidos, esperar por padrão</option>
      </select>
    </label>
    </div>
    </fieldset>}
    <fieldset className="vtt-dice-group"><legend>Preferências pessoais</legend>
    <label>
      Meus arremessos interativos{' '}
      <select value={interactive} disabled={preferenceBusy} onChange={(event) => {
        const value = InteractiveDicePreferenceSchema.parse(event.currentTarget.value);
        setPreferenceBusy(true);
        setError(null);
        void profile.setInteractive(value).then(() => { setInteractive(value); }, () => {
          setError('Não foi possível guardar a preferência.');
        }).finally(() => { setPreferenceBusy(false); });
      }}>
        <option value="table">Padrão da mesa</option>
        <option value="never">Nunca</option>
        <option value="requested">Só quando solicitado</option>
        <option value="always">Sempre que possível</option>
      </select>
    </label>
    {policy === 'disabled' && <p className="hint">A mesa não aguarda arremessos. As rolagens continuam funcionando.</p>}
    <label><input type="checkbox" checked={autoSpawn} disabled={preferenceBusy} onChange={event => {
      const enabled = event.currentTarget.checked;
      setPreferenceBusy(true);
      setError(null);
      void profile.setAutoSpawn(enabled).then(() => { setAutoSpawn(enabled); }, () => {
        setError('Não foi possível guardar a preferência.');
      }).finally(() => { setPreferenceBusy(false); });
    }} /> Colocar automaticamente os dados que faltam</label>
    <p className="hint">Só vale para seus próximos arremessos interativos e respeita o acesso e os limites da mesa.</p>
    </fieldset>
    {!canUseTray && <p role="status">Bandeja compartilhada reservada ao mestre. Suas outras rolagens continuam normais.</p>}
    {canUseTray && <fieldset className="vtt-dice-group"><legend>Colocar dados na mesa</legend>
    <details><summary>Como mover e arremessar</summary>
    <p className="hint">Estes dados ficam na mesa para todos. Clique para selecionar um grupo. Arraste para mover ou segure Shift para arremessar. No toque, alterne o modo de arraste na bandeja. Solte em movimento para arremessar. Um gesto rápido ou amplo dá mais impulso. Faça uma pausa para soltar de leve.</p>
    <p className="hint">Com o dado em foco, use as setas para mover, Shift + setas para arremessar, R para rolar e Esc para cancelar. Dados pendentes também podem ser arremessados direto no mapa.</p>
    </details>
    <div className="vtt-dice-playback-fields">
    <label>
      Aparência dos novos dados{' '}
      <select value={finish ?? ''} disabled={busy} onChange={(event) => {
        setFinish(event.target.value === '' ? undefined : SharedDieFinishSchema.parse(event.target.value));
      }}>
        <option value="">Padrão da bandeja ({SHARED_DIE_FINISHES[defaultFinish].label})</option>
        {finishOptions}
      </select>
    </label>
    <label>
      Efeito dos novos dados{' '}
      <select value={effect ?? ''} disabled={busy} onChange={(event) => {
        setEffect(event.target.value === '' ? undefined : SharedDieEffectSchema.parse(event.target.value));
      }}>
        <option value="">Padrão da bandeja ({SHARED_DIE_EFFECTS[defaultEffect]})</option>
        {effectOptions}
      </select>
    </label>
    </div>
    <div className="vtt-dice-add" aria-label="Colocar dado na mesa" role="group">
      {SHARED_DIE_SIDES.map((sides) => <button key={sides} type="button" disabled={busy}
        aria-label={`Colocar d${sides}`} onClick={() => { submit({ kind: 'dice.place', data: { sides, ...(finish !== undefined ? { finish } : {}), ...(effect !== undefined ? { effect } : {}) } }); }}>d{sides}</button>)}
    </div>
    </fieldset>}
    {pending && canUseTray && <p role="status">Este arremesso precisa de: {pending.slots.filter(slot => !slot.thrown).map(slot => 'd' + String(slot.sides)).join(', ')}. Escolha dados do tamanho correspondente.</p>}
    {dice.length === 0 && <p className="hint">Nenhum dado na mesa.</p>}
    {dice.filter((die) => die.editable).length > 1 && <button type="button" disabled={busy || chosen.length < 2 || !fits(chosen)}
      onClick={() => { throwDice(chosen); }}>
      {pending ? 'Arremessar selecionados' : 'Rolar selecionados'}
    </button>}
    <ul>
      {dice.map((die) => {
        const data = { id: die.id, expectedRevision: die.revision };
        return <li key={die.id}>
          {die.editable && <input type="checkbox" aria-label={`Selecionar d${die.sides}`}
            checked={checked.has(die.id)} disabled={busy || (!checked.has(die.id) && chosen.length >= MAX_SHARED_THROW_DICE)}
            onChange={(event) => {
              const next = new Set(chosen.map((entry) => entry.id));
              if (event.target.checked) next.add(die.id);
              else next.delete(die.id);
              setChecked(next);
            }} />}
          <span>d{die.sides} · {ownerName(die.ownerId)}</span>
          {die.editable ? <select aria-label={`Aparência do d${die.sides}`} disabled={busy} value={die.finish ?? 'midnight'}
            onChange={(event) => { submit({ kind: 'dice.restyle', data: { ...data, finish: SharedDieFinishSchema.parse(event.target.value) } }); }}>
            {finishOptions}
          </select> : <span>{SHARED_DIE_FINISHES[die.finish ?? 'midnight'].label}</span>}
          {die.editable && <>
            <select aria-label={`Efeito do d${die.sides}`} disabled={busy} value={die.effect ?? 'none'}
              onChange={(event) => { submit({ kind: 'dice.effect', data: { ...data, effect: SharedDieEffectSchema.parse(event.target.value) } }); }}>
              {effectOptions}
            </select>
            <button type="button" disabled={busy || !fits([die])} aria-label={(pending ? 'Arremessar d' : 'Rolar d') + String(die.sides)}
              onClick={() => { throwDice([die]); }}>{pending ? 'Arremessar' : 'Rolar'}</button>
            <button type="button" disabled={busy} aria-label={`Remover d${die.sides}`}
              onClick={() => { submit({ kind: 'dice.remove', data }); }}>Remover</button>
          </>}
        </li>;
      })}
    </ul>
    {error && <p role="alert">{error}</p>}
  </section>;
}
