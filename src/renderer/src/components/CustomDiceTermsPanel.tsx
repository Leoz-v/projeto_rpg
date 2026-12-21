import { useState } from 'react';
import {
  CUSTOM_DIE_SIDES, CustomDiceTermSchema, type CustomDiceTerm, type Intent, MAX_CUSTOM_DICE_TERMS,
} from '../../../shared/protocol';
import { sendIntent } from '../store/table';
type CampaignVisualDesign = { id: string; name: string; dieType: string };
export interface CampaignVisualLibrary {
  list(): readonly CampaignVisualDesign[];
  getCampaignLink(denomination: string): string | undefined;
  linkCampaign(denomination: string, type: string, id: string | null): Promise<unknown>;
}

type TermIntent = Extract<Intent, { kind: 'dice.term_save' | 'dice.term_remove' }>;

function CampaignVisualLink({ term, library, designs }: {
  term: CustomDiceTerm; library: CampaignVisualLibrary;
  designs: readonly CampaignVisualDesign[];
}) {
  const type = `d${term.values.length}`;
  const available = designs.filter(die => die.dieType === type);
  const [selected, setSelected] = useState(() => library.getCampaignLink(term.denomination) ?? '');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const missing = selected !== '' && !available.some(die => die.id === selected);

  function change(value: string) {
    setStatus('');
    setBusy(true);
    void library.linkCampaign(term.denomination, type, value || null).then(() => {
      setSelected(value);
      setStatus(value ? 'Visual local vinculado.' : 'Visual padrão restaurado.');
    }, () => { setStatus('Não foi possível salvar o vínculo.'); }).finally(() => { setBusy(false); });
  }

  return <div>
    <label>Visual local de d{term.denomination}{' '}
      <select value={selected} disabled={busy || (available.length === 0 && !missing)}
        onChange={event => { change(event.currentTarget.value); }}>
        <option value="">Visual padrão</option>
        {missing && <option value={selected} disabled>Visual indisponível</option>}
        {available.map(die => <option key={die.id} value={die.id}>{die.name}</option>)}
      </select>
    </label>
    {missing ? <p className="hint">O dado usa o visual padrão até você escolher outro design.</p>
      : available.length === 0 && <p className="hint">Salve um design {type} em Dados personalizados para vinculá-lo aqui.</p>}
    {status && <p role="status">{status}</p>}
  </div>;
}

export function CustomDiceTermsPanel({ terms, isGm, library }: { terms: readonly CustomDiceTerm[]; isGm: boolean; library?: CampaignVisualLibrary }) {
  const [editing, edit] = useState<CustomDiceTerm | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const term = editing === 'new' ? undefined : editing ?? undefined;

  const designs = library?.list() ?? [];

  function submit(intent: TermIntent) {
    setBusy(true);
    setError(null);
    void sendIntent(intent).then(message => {
      setError(message);
      if (message === null) edit(null);
    }, () => {
      setError('Não foi possível atualizar os dados da campanha.');
    }).finally(() => { setBusy(false); });
  }

  return <section className="vtt-dsn-shared" aria-label="Dados da campanha">
    <p className="hint">Use <code>/r 1dw+2</code> no chat, ou <code>1dw+2</code> numa fórmula de dano ou cura de magia ou item, se a campanha tiver um dado <code>dw</code>. A bandeja 3D e o chat mostram o valor que o mestre atribuiu a cada face.</p>
    {terms.length === 0 ? <p>Nenhum dado da campanha.</p>
      : library ? <p className="hint">O vínculo muda só o visual nesta instalação. Estilos compartilhados têm prioridade; os números das faces continuam sendo os da campanha. Modelos GLB e rótulos do design não são usados.</p> : null}
    <ul>{terms.map(item => <li key={item.denomination}>
      <span><strong>{item.label}</strong> <code>d{item.denomination}</code> · {item.values.join(', ')}</span>
      {isGm && <button type="button" disabled={busy} onClick={() => { setError(null); edit(item); }}>Editar d{item.denomination}</button>}
      {library && <CampaignVisualLink key={item.values.length} term={item} library={library} designs={designs} />}
    </li>)}</ul>
    {isGm && editing === null && <button type="button" disabled={terms.length >= MAX_CUSTOM_DICE_TERMS}
      onClick={() => { setError(null); edit('new'); }}>Novo dado da campanha</button>}
    {isGm && editing !== null && <form key={term?.denomination ?? 'new'} onSubmit={event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      const values = fields.get('values');
      const letter = fields.get('term');
      const rawValues = (typeof values === 'string' ? values : '').split(',').map(value => value.trim());
      const data = CustomDiceTermSchema.safeParse({
        denomination: term?.denomination ?? (typeof letter === 'string' ? letter.trim().toLowerCase() : ''),
        label: fields.get('label'),
        values: rawValues.map(value => /^-?\d{1,4}$/u.test(value) ? Number(value) : NaN),
      });
      if (!data.success) {
        setError('Informe uma letra (exceto c, d e f), um nome e valores inteiros de −1000 a 1000 para todas as faces.');
        return;
      }
      if (!term && terms.some(item => item.denomination === data.data.denomination)) {
        setError('Esta letra já é usada por outro dado da campanha.');
        return;
      }
      submit({ kind: 'dice.term_save', data: data.data });
    }}>
      <fieldset disabled={busy}>
        <legend>{term ? 'Editar dado da campanha' : 'Criar dado da campanha'}</legend>
        <p><label>Letra <input name="term" required maxLength={1} size={3} readOnly={!!term} defaultValue={term?.denomination ?? ''} /></label></p>
        <p><label>Nome <input name="label" required maxLength={40} defaultValue={term?.label ?? ''} /></label></p>
        <p><label>Valores das faces <input name="values" required maxLength={160} defaultValue={term?.values.join(', ') ?? ''} placeholder="-1, 0, 1, 1, 2, 3" /></label></p>
        <p className="hint">Separe por vírgulas, na ordem das faces. A quantidade define o formato: {CUSTOM_DIE_SIDES.join(', ')} faces. Valores repetidos são permitidos.</p>
        <button type="submit">Salvar dado</button>{' '}
        <button type="button" onClick={() => { setError(null); edit(null); }}>Cancelar</button>{' '}
        {term && <button type="button" onClick={() => { submit({ kind: 'dice.term_remove', data: { denomination: term.denomination } }); }}>Remover d{term.denomination}</button>}
      </fieldset>
    </form>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
