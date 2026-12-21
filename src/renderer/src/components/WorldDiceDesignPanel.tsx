import { useState } from 'react';
import { MAX_WORLD_DICE_DESIGNS, WORLD_DICE_SIDES, WorldDieDesignSchema, type Intent, type WorldDieDesign } from '../../../shared/protocol';
import { sendIntent } from '../store/table';

const initial = {
  alias: '', name: '', sides: 6, diceColor: '#263e80', labelColor: '#ffffff', material: 'plastic', texture: 'none',
};

export function WorldDiceDesignPanel({ designs, isGm }: { designs: WorldDieDesign[]; isGm: boolean }) {
  const [draft, setDraft] = useState(initial);
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  function update<K extends keyof typeof initial>(field: K, value: (typeof initial)[K]) {
    setDraft(current => ({ ...current, [field]: value }));
  }
  function reset() {
    setDraft(initial);
    setEditing(null);
    setRemoving(null);
  }
  async function submit(intent: Intent) {
    setBusy(true);
    setError(null);
    try {
      const problem = await sendIntent(intent);
      setError(problem);
      if (!problem) reset();
    } catch {
      setError('Não foi possível atualizar a biblioteca.');
    } finally {
      setBusy(false);
    }
  }
  function publish() {
    const alias = draft.alias.trim().toLowerCase();
    if (!editing && designs.some(design => design.alias === alias)) {
      setError('Esse código já está em uso. Edite o visual publicado ou escolha outro código.');
      return;
    }
    const result = WorldDieDesignSchema.safeParse({ alias, name: draft.name, sides: draft.sides, style: {
      diceColor: draft.diceColor, labelColor: draft.labelColor, material: draft.material, texture: draft.texture,
    } });
    if (!result.success) {
      setError('Informe um nome e um código (até 24 caracteres: letras, números e _, começando com letra).');
      return;
    }
    void submit({ kind: 'dice.world_design_save', data: result.data });
  }
  return <section className="vtt-dsn-shared" aria-label="Biblioteca de dados da mesa">
    <p>Use o comando ao lado do visual no chat. O visual não altera o resultado da rolagem.</p>
    {!designs.length && <p>Nenhum visual publicado nesta campanha.</p>}
    <ul>{designs.map(design => <li key={design.alias}>
      <span style={{ color: design.style.labelColor, backgroundColor: design.style.diceColor }}>{design.name}</span>{' '}
      <code>{'/r 1d' + String(design.sides) + '[die:world:' + design.alias + ']'}</code>{' '}
      {isGm && <><button type="button" disabled={busy} onClick={() => {
        setError(null);
        setRemoving(null);
        setEditing(design.alias);
        const { diceColor, labelColor, material, texture } = design.style;
        setDraft({ ...initial, ...{ alias: design.alias, name: design.name, sides: design.sides },
          diceColor: diceColor ?? initial.diceColor, labelColor: labelColor ?? initial.labelColor,
          material: material ?? initial.material, texture: texture ?? initial.texture });
      }}>Editar {design.name}</button>{' '}
      {removing === design.alias ? <>
        <button type="button" disabled={busy} onClick={() => { void submit({ kind: 'dice.world_design_remove', data: { alias: design.alias } }); }}>Confirmar remoção</button>{' '}
        <button type="button" disabled={busy} onClick={() => { setRemoving(null); }}>Cancelar remoção</button>
      </> : <button type="button" disabled={busy} onClick={() => { setRemoving(design.alias); }}>Remover {design.name}</button>}</>}
    </li>)}</ul>
    {isGm && <form onSubmit={event => { event.preventDefault(); publish(); }}>
      <fieldset disabled={busy}>
        <legend>{editing ? 'Editar visual publicado' : 'Publicar visual'}</legend>
        <label>Nome <input required maxLength={40} value={draft.name} onChange={event => { update('name', event.target.value); }} /></label>{' '}
        <label>Código <input required maxLength={24} disabled={editing !== null} value={draft.alias} onChange={event => { update('alias', event.target.value); }} /></label>{' '}
        <label>Dado <select value={draft.sides} onChange={event => { update('sides', Number(event.target.value)); }}>
          {WORLD_DICE_SIDES.map(sides => <option key={sides} value={sides}>d{sides}</option>)}
        </select></label>{' '}
        <label>Cor do dado <input type="color" value={draft.diceColor} onChange={event => { update('diceColor', event.target.value); }} /></label>{' '}
        <label>Cor dos números <input type="color" value={draft.labelColor} onChange={event => { update('labelColor', event.target.value); }} /></label>{' '}
        <label>Material <select value={draft.material} onChange={event => { update('material', event.target.value); }}>
          <option value="plastic">Plástico</option><option value="metal">Metal</option><option value="wood">Madeira</option>
          <option value="glass">Vidro</option><option value="stone">Pedra</option>
        </select></label>{' '}
        <label>Textura <select value={draft.texture} onChange={event => { update('texture', event.target.value); }}>
          <option value="none">Nenhuma</option><option value="marble">Mármore</option><option value="paper">Papel</option><option value="cloudy">Nuvens</option>
        </select></label>{' '}
        <button type="submit" disabled={!editing && designs.length >= MAX_WORLD_DICE_DESIGNS}>{editing ? 'Salvar visual' : 'Publicar visual'}</button>{' '}
        {editing && <button type="button" onClick={reset}>Cancelar edição</button>}
      </fieldset>
    </form>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
