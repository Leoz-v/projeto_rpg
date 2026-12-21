import { useState, type SubmitEvent } from 'react';
import { DICE_STYLE_ROLES, DiceStyleRoleSchema, DiceStyleScopeSchema, DiceStyleSchema, type DiceRoleStyles, type DiceStyle } from '../../../shared/protocol';
import { sendIntent } from '../store/table';

const colors = { diceColor: 'Cor do dado', labelColor: 'Cor dos números', outlineColor: 'Contorno', edgeColor: 'Borda' } as const;
const materials = DiceStyleSchema.shape.material.unwrap().options;
const textures = DiceStyleSchema.shape.texture.unwrap().options;

export function StyleFields({ saved, isGm, busy, publish, submitLabel = 'Publicar estilo' }: {
  saved: DiceStyle | undefined; isGm: boolean; busy: boolean; publish: (style: DiceStyle | null) => void; submitLabel?: string;
}) {
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const entries = [...fields].filter(([, value]) => value !== '').map(([key, value]) =>
      [key, value === 'sem' && (key === 'outlineColor' || key === 'edgeColor') ? '' : value]);
    if (entries.length === 0) publish(null);
    else publish(DiceStyleSchema.parse(Object.fromEntries(entries)));
  }

  return <form onSubmit={submit}>
    <fieldset disabled={!isGm || busy}>
      <legend>Aparência publicada</legend>
      <ul>{Object.entries(colors).map(([key, label]) => {
        const value = saved?.[key as keyof typeof colors];
        const optional = key === 'outlineColor' || key === 'edgeColor';
        return <li key={key}><label>{label}{' '}
          <input name={key} defaultValue={optional && value === '' ? 'sem' : value ?? ''}
            pattern={optional ? '#[0-9a-fA-F]{6}|sem' : '#[0-9a-fA-F]{6}'} maxLength={7}
            placeholder={optional ? '#rrggbb ou sem' : '#rrggbb'} />
        </label></li>;
      })}
      <li><label>Material{' '}<select name="material" defaultValue={saved?.material ?? ''}>
        <option value="">Herdar</option>{materials.map(value => <option key={value}>{value}</option>)}
      </select></label></li>
      <li><label>Textura{' '}<select name="texture" defaultValue={saved?.texture ?? ''}>
        <option value="">Herdar</option>{textures.map(value => <option key={value}>{value}</option>)}
      </select></label></li></ul>
      {isGm && <div>
        <button type="submit">{submitLabel}</button>{' '}
        <button type="button" disabled={!saved} onClick={() => { publish(null); }}>Remover estilo</button>
      </div>}
    </fieldset>
  </form>;
}

export function DiceRoleStylesPanel({ styles, isGm }: { styles: DiceRoleStyles; isGm: boolean }) {
  const [role, setRole] = useState<keyof typeof DICE_STYLE_ROLES>('free');
  const [scope, setScope] = useState<(typeof DiceStyleScopeSchema.options)[number]>('global');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const current = styles[role]?.[scope];

  function publish(style: DiceStyle | null) {
    setBusy(true);
    setError(null);
    setSaved(false);
    void sendIntent({ kind: 'dice.role_style', data: { role, scope, style } }).then(result => {
      setError(result);
      setSaved(result === null);
    }, () => { setError('Não foi possível publicar o estilo.'); }).finally(() => { setBusy(false); });
  }

  function clearMessage() { setError(null); setSaved(false); }

  return <section className="vtt-dsn-shared" aria-label="Estilos da mesa">
    <p className="hint">Afeta apenas novas rolagens públicas. O estilo do tipo de dano tem prioridade sobre o tipo de rolagem; dentro de cada papel, o dado específico tem prioridade sobre o conjunto. Campos vazios herdam o estilo mais geral.</p>
    {!isGm && <p className="hint">Só o mestre pode publicar estilos.</p>}
    <label>Papel{' '}<select value={role} disabled={busy} onChange={event => { setRole(DiceStyleRoleSchema.parse(event.currentTarget.value)); clearMessage(); }}>
      {DiceStyleRoleSchema.options.map(id => <option key={id} value={id}>{DICE_STYLE_ROLES[id]}</option>)}
    </select></label>{' '}
    <label>Dado{' '}<select value={scope} disabled={busy} onChange={event => { setScope(DiceStyleScopeSchema.parse(event.currentTarget.value)); clearMessage(); }}>
      {DiceStyleScopeSchema.options.map(id => <option key={id} value={id}>{id === 'global' ? 'Conjunto inteiro' : id}</option>)}
    </select></label>
    <StyleFields key={role + ':' + scope + ':' + JSON.stringify(current)} saved={current} isGm={isGm} busy={busy} publish={publish} />
    {error && <p role="alert">{error}</p>}
    {saved && <p role="status">Estilo da mesa atualizado.</p>}
  </section>;
}
