import { useEffect, useState } from 'react';
import type { MonsterSummary } from '../../../shared/ipc';
import { EncounterBlueprintSchema, MAX_COMBATANTS, WORLD_UNITS_PER_CELL, type EncounterBlueprint, type Intent, type SavedEncounter } from '../../../shared/protocol';
import { crLabel } from './sheet-labels';
import { encounterQuantityBounds } from '../../../shared/encounter-quantities';

type Variant = EncounterBlueprint['variants'][number];
type Enemy = Variant['enemies'][number];
type Action = { busy: boolean; run: (intent: Intent) => Promise<boolean> };
const blank = (): Variant => ({ name: 'Normal', enemies: [], loot: [] });
const total = (variant: Variant) => variant.enemies.reduce((n, row) => n + row.positions.length, 0);

/** Place new slots on a conservative four-cell grid. Existing authored coordinates, gear and loot never change. */
export function resizeEncounterEnemy(variant: Variant, index: number, maximum: number): Variant {
  const row = variant.enemies[index];
  if (!row || !Number.isInteger(maximum) || maximum < 1 || total(variant) - row.positions.length + maximum > MAX_COMBATANTS) return variant;
  const positions = row.positions.slice(0, maximum);
  const occupied = variant.enemies.flatMap(enemy => enemy.positions);
  for (let slot = 0; positions.length < maximum; slot++) {
    const point = { x: (slot % 5) * 4 * WORLD_UNITS_PER_CELL, y: Math.floor(slot / 5) * 4 * WORLD_UNITS_PER_CELL };
    if (occupied.some(other => Math.abs(other.x - point.x) < 4 * WORLD_UNITS_PER_CELL && Math.abs(other.y - point.y) < 4 * WORLD_UNITS_PER_CELL)) continue;
    positions.push(point);
    occupied.push(point);
  }
  const min = row.min === row.positions.length ? maximum : Math.min(row.min, maximum);
  return { ...variant, enemies: variant.enemies.map((enemy, i) => i === index ? { ...enemy, min, positions } : enemy) };
}

export function addEncounterEnemy(variant: Variant, monsterId: string): Variant {
  if (total(variant) >= MAX_COMBATANTS) return variant;
  const index = variant.enemies.findIndex(row => row.monsterId === monsterId && row.equipment.length === 0 && row.quantityFormula === undefined);
  const existing = variant.enemies[index];
  if (existing) return resizeEncounterEnemy(variant, index, existing.positions.length + 1);
  const next = { ...variant, enemies: [...variant.enemies, { monsterId, min: 0, positions: [], equipment: [] }] };
  const resized = resizeEncounterEnemy(next, next.enemies.length - 1, 1);
  return resized;
}

const number = (raw: string, min: number, max: number): number | undefined =>
  raw.trim() !== '' && Number.isInteger(Number(raw)) && Number(raw) >= min && Number(raw) <= max ? Number(raw) : undefined;

export function EncounterBlueprintEditor({ selected, action, onDirty, onOpenReference }: { selected: SavedEncounter; action: Action; onDirty?: (dirty: boolean) => void; onOpenReference?: ((monsterId: string, name: string) => void) | undefined }) {
  const [stored, setStored] = useState<{ revision: number; value: EncounterBlueprint } | null>(null);
  const [json, setJson] = useState<string | null>(null);
  useEffect(() => { onDirty?.(stored !== null || json !== null); }, [stored, json, onDirty]);
  const [index, setIndex] = useState(0);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<MonsterSummary[]>([]);
  const [catalog, setCatalog] = useState<Record<string, MonsterSummary>>({});
  const [error, setError] = useState('');
  const draft = stored?.value ?? selected.blueprint ?? { variants: [blank()] };
  const variant = draft.variants[index] ?? draft.variants[0] ?? blank();
  const activeIndex = Math.min(index, draft.variants.length - 1);
  const conflict = stored !== null && stored.revision !== selected.revision;
  const disabled = action.busy || conflict || json !== null;
  const change = (value: EncounterBlueprint) => { setStored(old => ({ revision: old?.revision ?? selected.revision, value: { variants: value.variants.map(({ name, enemies, loot }) => ({ name, enemies, loot })) } })); setError(''); };
  const changeVariant = (next: Variant) => { change({ variants: draft.variants.map((entry, i) => i === activeIndex ? next : entry) }); };
  const changeEnemy = (i: number, next: Enemy) => { changeVariant({ ...variant, enemies: variant.enemies.map((entry, j) => i === j ? next : entry) }); };
  const applyFormula = (i: number, raw: string): string | null => {
    const row = variant.enemies[i];
    if (!row) return 'Criatura indisponível.';
    if (!raw.trim()) {
      const rest = { ...row };
      delete rest.quantityFormula;
      changeEnemy(i, rest);
      return null;
    }
    const bounds = encounterQuantityBounds(raw);
    if (!bounds || total(variant) - row.positions.length + bounds.max > MAX_COMBATANTS) return 'Use uma fórmula de dados válida, com resultados de 0 a 50 e dentro do limite da variante.';
    const resized = resizeEncounterEnemy(variant, i, bounds.max);
    changeVariant({ ...resized, enemies: resized.enemies.map((enemy, j) => j === i ? { ...enemy, min: bounds.min, quantityFormula: bounds.formula } : enemy) });
    return null;
  };
  const monsterIds = JSON.stringify([...new Set(draft.variants.flatMap(v => v.enemies.map(row => row.monsterId)))].sort());
  useEffect(() => {
    let live = true;
    const ids = JSON.parse(monsterIds) as string[];
    void Promise.allSettled(ids.map(async id => {
      const r = await window.vtt.monsterBlock(id);
      if (!r.ok || !r.value) return null;
      const { creature, artwork } = r.value;
      const size = creature.size[0];
      return size ? { id, name: creature.name, size, cr: creature.cr, xp: creature.xp, ...(artwork ? { image: artwork } : {}) } : null;
    })).then(rows => {
      if (!live) return;
      const entries = rows.flatMap(row => row.status === 'fulfilled' && row.value ? [[row.value.id, row.value] as const] : []);
      setCatalog(Object.fromEntries(entries));
    });
    return () => { live = false; };
  }, [monsterIds]);
  useEffect(() => {
    if (query.trim().length < 2) return;
    let alive = true;
    const timer = setTimeout(() => { void window.vtt.searchMonsters(query).then(r => { if (alive) setFound(r.ok ? r.value : []); }, () => { if (alive) setFound([]); }); }, 150);
    return () => { alive = false; clearTimeout(timer); };
  }, [query]);
  const reset = () => { setStored(null); setJson(null); setError(''); setIndex(0); };
  const save = async () => {
    if (conflict || action.busy) return;
    try {
      const parsed = EncounterBlueprintSchema.safeParse(json === null ? draft : JSON.parse(json));
      if (!parsed.success) { setError(parsed.error.issues.map(i => i.path.join('.') + ': ' + i.message).join('; ')); return; }
      if (await action.run({ kind: 'encounter.blueprint.save', data: { encounterId: selected.id, expectedRevision: stored?.revision ?? selected.revision, blueprint: parsed.data } })) reset();
    } catch { setError('JSON inválido.'); }
  };
  const addVariant = () => {
    const used = new Set(draft.variants.map(v => v.name));
    let n = 2; while (used.has('Variante ' + String(n))) n++;
    change({ variants: [...draft.variants, { ...blank(), name: 'Variante ' + String(n) }] });
    setIndex(draft.variants.length);
  };
  return <section className="encounter-blueprint-editor stack" aria-label="Editar composição do encontro">
    <div className="encounter-edit-toolbar">
      <label>Variante <select value={activeIndex} disabled={disabled} onChange={e => { setIndex(Number(e.target.value)); }}>{draft.variants.map((v, i) => <option key={i} value={i}>{v.name || 'Sem nome'}</option>)}</select></label>
      <button type="button" className="button button-small" disabled={disabled || draft.variants.length >= 6} onClick={addVariant}><i className="fas fa-plus" /> Variante</button>
      <button type="button" className="button button-small" disabled={disabled || draft.variants.length <= 1} onClick={() => { change({ variants: draft.variants.filter((_, i) => activeIndex !== i) }); setIndex(0); }}>Remover variante</button>
    </div>
    <label>Nome da variante <input value={variant.name} maxLength={100} disabled={disabled} onChange={e => { changeVariant({ ...variant, name: e.target.value }); }} /></label>
    <label>Buscar criatura no compêndio <input type="search" value={query} disabled={disabled} onChange={e => { setQuery(e.target.value); setFound([]); }} /></label>
    {query.trim().length >= 2 && <ul className="encounter-search-results">{found.slice(0, 8).map(m => <li key={m.id}><button type="button" className="button button-small" disabled={disabled || total(variant) >= MAX_COMBATANTS} onClick={() => { changeVariant(addEncounterEnemy(variant, m.id)); setQuery(''); }}><i className="fas fa-plus" /> {m.name} · ND {crLabel(m.cr)}</button></li>)}</ul>}
    <section className="tidy-table encounter-planned-table">
      <header className="tidy-table-header-row theme-dark"><div className="tidy-table-header-cell primary"><h3>Criaturas planejadas</h3><span>{total(variant)}/{MAX_COMBATANTS}</span></div><div className="tidy-table-header-cell">Mín.</div><div className="tidy-table-header-cell">Máx.</div><div className="tidy-table-header-cell">ND</div><div className="tidy-table-header-cell">XP máx.</div><div className="tidy-table-header-cell" /></header>
      {variant.enemies.length === 0 && <p className="hint">Adicione criaturas do compêndio para preparar o encontro antes de colocar os tokens.</p>}
      {variant.enemies.map((row, i) => {
        const monster = catalog[row.monsterId];
        const name = monster?.name ?? row.monsterId;
        return <div key={i} className="encounter-planned-entry">
          <div className="tidy-table-row">
            <div className="tidy-table-cell primary encounter-planned-name">{monster?.image && <img src={'vtt-asset://' + monster.image} alt="" />}{onOpenReference && monster ? <button type="button" className="unbutton cell-name" onClick={() => { onOpenReference(row.monsterId,name); }}>{name}</button> : <span>{name}</span>}</div>
            <div className="tidy-table-cell"><input aria-label={'Quantidade mínima de ' + name} type="number" min={0} max={row.positions.length} value={row.min} disabled={disabled || row.quantityFormula !== undefined} onChange={e => { const n = number(e.target.value, 0, row.positions.length); if (n !== undefined) changeEnemy(i, { ...row, min: n }); }} /></div>
            <div className="tidy-table-cell"><input aria-label={'Quantidade máxima de ' + name} type="number" min={1} max={MAX_COMBATANTS - total(variant) + row.positions.length} value={row.positions.length} disabled={disabled || row.quantityFormula !== undefined} onChange={e => { const n = number(e.target.value, 1, MAX_COMBATANTS - total(variant) + row.positions.length); if (n !== undefined) changeVariant(resizeEncounterEnemy(variant, i, n)); }} /></div>
            <div className="tidy-table-cell">{monster ? crLabel(monster.cr) : '—'}</div>
            <div className="tidy-table-cell">{monster ? (monster.xp * row.positions.length).toLocaleString('pt-BR') : '—'}</div>
            <div className="tidy-table-cell"><button type="button" className="button button-borderless" aria-label={'Remover ' + name + ' da variante'} disabled={disabled} onClick={() => { changeVariant({ ...variant, enemies: variant.enemies.filter((_, j) => i !== j) }); }}><i className="fas fa-trash" /></button></div>
          </div>
          <QuantityFormulaEditor key={row.monsterId + ':' + (row.quantityFormula ?? '')} name={name} formula={row.quantityFormula} disabled={disabled} apply={raw => applyFormula(i, raw)} />
          <details className="encounter-positions"><summary>Posições ({row.positions.length}){row.equipment.length ? ' · Equipamentos: ' + String(row.equipment.length) : ''}</summary>
            <div className="encounter-position-grid">{row.positions.map((point, j) => <div key={j}><span>{j + 1}</span>{(['x','y'] as const).map(axis => <label key={axis}>{axis.toUpperCase()} <input type="number" step="1" value={point[axis] / WORLD_UNITS_PER_CELL} disabled={disabled} aria-label={name + ' ' + String(j + 1) + ' posição ' + axis.toUpperCase()} onChange={e => { const n = Number(e.target.value); if (!Number.isFinite(n) || e.target.value.trim() === '') return; changeEnemy(i, { ...row, positions: row.positions.map((other,k) => j === k ? { ...other, [axis]: Math.round(n * WORLD_UNITS_PER_CELL) } : other) }); }} /></label>)}</div>)}</div>
            {row.equipment.length > 0 && <p className="hint">Equipamentos existentes são preservados. Ajustes avançados pelo JSON.</p>}
          </details>
        </div>;
      })}
    </section>
    <p className="hint">O Host usa a fórmula ou sorteia entre o mínimo e o máximo. Role antes de colocar, ou deixe o Host sortear na colocação. As posições são relativas à origem escolhida, em células; o Host valida espaço e limites. Saque da variante: {variant.loot.length} entrada(s).</p>
    <details className="encounter-json"><summary>Configuração avançada (equipamentos, saque e JSON)</summary>
      <label>Configuração do modelo (JSON)<textarea rows={10} value={json ?? JSON.stringify(draft, null, 2)} disabled={action.busy || conflict} onChange={e => { if (!stored) setStored({ revision: selected.revision, value: draft }); setJson(e.target.value); }} /></label>
      {json !== null && <button type="button" disabled={action.busy || conflict} onClick={() => { setJson(null); }}>Descartar edição JSON</button>}
    </details>
    {conflict && <p role="alert">Encontro alterado. Descarte o rascunho para editar a versão atual.</p>}
    {error && <p role="alert">{error}</p>}
    <div className="row"><button type="button" className="button button-primary" disabled={action.busy || conflict} onClick={() => { void save(); }}>Salvar modelo</button><button type="button" disabled={action.busy || (stored === null && json === null)} onClick={reset}>Descartar modelo</button></div>
  </section>;
}

function QuantityFormulaEditor({ name, formula, disabled, apply }: { name: string; formula: string | undefined; disabled: boolean; apply: (raw: string) => string | null }) {
  const [raw, setRaw] = useState(formula ?? '');
  const [error, setError] = useState<string | null>(null);
  return <div className="encounter-formula-row">
    <label>Fórmula de quantidade <input aria-label={'Fórmula de quantidade de ' + name} value={raw} maxLength={100} placeholder="2d4+1" disabled={disabled} onChange={e => { setRaw(e.target.value); setError(null); }} /></label>
    <button type="button" disabled={disabled || raw === (formula ?? '')} onClick={() => { setError(apply(raw)); }}>Aplicar fórmula</button>
    {error && <span role="alert">{error}</span>}
  </div>;
}
