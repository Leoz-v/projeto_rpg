import { useEffect, useRef, useState } from 'react';
import type { TidyCharacterContext } from '../types';
import type { CompendiumItem, CompendiumOption } from '../compendium';

function OptionSelect({ label, values, value, onChange }: {
  label: string; values: readonly CompendiumOption[]; value: string; onChange: (value: string) => void;
}) {
  return <label>{label}<select value={value} onChange={(e) => onChange(e.target.value)}>
    {values.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
  </select></label>;
}

/** Native fallback for hosts that do not inject their existing inventory drawer. */
export function CompendiumBrowser({ ctx }: { ctx: TidyCharacterContext }) {
  const { adapter, character, canEdit } = ctx;
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<{ query: string; items: readonly CompendiumItem[]; error: string | null } | null>(null);
  const [item, setItem] = useState<CompendiumItem | null>(null);
  const [variantId, setVariantId] = useState('');
  const [baseItemId, setBaseItemId] = useState('');
  const [spellId, setSpellId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const text = query.trim();
  const spells = item?.variants.find((variant) => variant.id === variantId)?.spells ?? [];
  const chosenSpell = spells.find((spell) => spell.id === spellId) ?? spells[0];
  const currentResult = result?.query === text ? result : null;
  useEffect(() => {
    if (!text || item || !canEdit) return;
    let current = true;
    const timer = setTimeout(() => {
      void adapter.searchCompendiumItems(text).then((response) => {
        if (current) setResult({ query: text, items: response.ok ? response.value : [], error: response.ok ? null : response.error.message });
      }, (failure: unknown) => {
        if (current) setResult({ query: text, items: [], error: String(failure) });
      });
    }, 180);
    return () => { current = false; clearTimeout(timer); };
  }, [adapter, text, item, canEdit]);
  if (!canEdit) return null;

  const choose = (found: CompendiumItem) => {
    setItem(found);
    setVariantId(found.variants[0]?.id ?? '');
    setBaseItemId(found.bases[0]?.id ?? '');
    setSpellId('');
    setQuantity('1');
    setError(null);
  };
  const submit = async () => {
    if (!item || pending.current || !canEdit) return;
    const count = /^\d+$/.test(quantity) ? Number(quantity) : NaN;
    if (!Number.isSafeInteger(count) || count < 1 || count > (item.service ? 1000 : 9999)) {
      setError('Quantidade inválida.');
      return;
    }
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const failure = await adapter.addCompendiumItem(character.id, item, {
        quantity: count,
        ...(item.variants.length ? { variantId } : {}),
        ...(item.bases.length > 1 ? { baseItemId } : {}),
        ...(chosenSpell ? { spellId: chosenSpell.id } : {}),
      });
      setError(failure);
      if (failure === null) { setItem(null); setQuery(''); setResult(null); }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally { pending.current = false; setBusy(false); }
  };
  return <section className="flexcol" aria-label="Compêndio de itens" style={{ gap: '0.5rem' }}>
    <h3>Compêndio de itens</h3>
    {!item ? <>
      <label>Buscar item<input type="search" value={query} placeholder="Nome do item" onChange={(e) => { setQuery(e.target.value); setResult(null); setError(null); }} /></label>
      {text && !currentResult && <p role="status">Buscando…</p>}
      {currentResult?.error && <p role="alert">{currentResult.error}</p>}
      {currentResult && !currentResult.error && currentResult.items.length === 0 && <p>Nenhum item encontrado.</p>}
      <ul>{currentResult?.items.map((found) => <li key={found.id}>
        <button type="button" className="button button-borderless" onClick={() => choose(found)}>{found.name}</button>
        {found.cost && <span> · {found.cost.amount} {found.cost.coin.toUpperCase()}</span>}
        {found.attunement && <span> · Sintonização</span>}
      </li>)}</ul>
    </> : <form className="flexcol" style={{ gap: '0.4rem' }} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <strong>{item.name}</strong>
      {item.cost && <span>Preço: {item.cost.amount} {item.cost.coin.toUpperCase()}</span>}
      {item.mount && <span>Montaria: {item.mount.monsterName} · Capacidade: {item.mount.carryingCapacity} lb</span>}
      <fieldset disabled={busy} className="flexcol">
        {!item.service && item.variants.length > 0 && <OptionSelect label="Variante" values={item.variants} value={variantId} onChange={(value) => { setVariantId(value); setSpellId(''); }} />}
        {!item.service && item.bases.length > 1 && <OptionSelect label="Item base" values={item.bases} value={baseItemId} onChange={setBaseItemId} />}
        {!item.service && chosenSpell && <OptionSelect label="Magia" values={spells} value={chosenSpell.id} onChange={setSpellId} />}
        <label>{item.service?.per === 'day' ? 'Dias' : item.service?.per === 'mile' ? 'Milhas' : 'Quantidade'}
          <input type="number" min="1" max={item.service ? 1000 : 9999} step="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} required />
        </label>
        <div className="flexrow">
          <button type="submit" className="button button-primary">{busy ? 'Enviando…' : item.service ? 'Pagar serviço' : 'Adicionar ao inventário'}</button>
          <button type="button" className="button button-secondary" onClick={() => { setItem(null); setError(null); }}>Trocar item</button>
        </div>
      </fieldset>
    </form>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
