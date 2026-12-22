import { confirmThen } from '../store/confirm';
import { type ReactNode, useEffect, useState } from 'react';
import type { CraftPlan, DerivedSheet } from 'rules-engine';
import type { CraftChoice } from 'rules-engine/schemas';
import type { ItemSummary } from '../../../shared/ipc';
import type { ChatEntry, SessionCharacter, SessionState } from '../../../shared/protocol';
import { sendIntent, useTable } from '../store/table';

/**
 * Fabricação (SRD 5.2.1, pp. 103 e 206-207; nota 0135), no inventário: os
 * projetos em andamento, com os dias de trabalho e os ajudantes, e o
 * formulário de um projeto novo com o plano (tempo, custo e requisitos)
 * calculado pelo motor. O Host confere, cobra e rola.
 */

type Kind = CraftChoice['kind'];
const KIND_LABEL: Record<Kind, string> = { item: 'Item comum', healing_potion: 'Potion of Healing (Herbalism Kit)', scroll: 'Spell Scroll', magic: 'Item mágico' };
const gp = (cp: number): string => `${(cp / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} PO`;

/** Busca no compêndio (a partir de 2 letras), só dos itens que cabem no tipo. */
function useCraftSearch(query: string, magic: boolean): ItemSummary[] {
  const [found, setFound] = useState<{ query: string; results: ItemSummary[] }>({ query: '', results: [] });
  const active = query.trim().length >= 2;
  useEffect(() => {
    if (!active) return;
    let current = true;
    const timer = setTimeout(() => {
      void window.vtt.searchItems(query).then((r) => {
        if (current) setFound({ query, results: r.ok ? r.value : [] });
      });
    }, 150);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, active]);
  const results = active && found.query === query ? found.results : [];
  return results.filter((i) => (magic ? i.kind === 'magic_item' && i.id !== 'spell_scroll' : i.kind !== 'magic_item' && !i.service));
}

/** Os nomes das magias, pelas variantes do Spell Scroll (cada uma traz as magias do círculo). */
function useSpellNames(): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    let alive = true;
    void window.vtt.searchItems('Spell Scroll').then((r) => {
      const scroll = r.ok ? r.value.find((i) => i.id === 'spell_scroll') : undefined;
      if (alive && scroll) setNames(Object.fromEntries(scroll.variants.flatMap((v) => (v.spells ?? []).map((s) => [s.id, s.name]))));
    });
    return () => {
      alive = false;
    };
  }, []);
  return names;
}

type Plan = CraftPlan & { toolNames: string[] };

function requirementsLabel(plan: Plan, spellName: (id: string) => string): string {
  const { tools, arcana, spells } = plan.requirements;
  const toolText = tools.length > 0 ? plan.toolNames.join(' ou ') : 'nenhuma ferramenta (o mestre decide)';
  const parts = [arcana === 'or_tool' ? `Arcanismo ou ${toolText}` : arcana === 'required' ? `Arcanismo e ${toolText}` : toolText];
  if (spells.length > 0) parts.push(`${spells.map(spellName).join(', ')} preparada(s)`);
  return parts.join(' · ');
}

export function CraftingSection({ character, sheet, state, canEdit, onError }: { character: SessionCharacter; sheet: DerivedSheet; state: SessionState; canEdit: boolean; onError: (m: string | null) => void }) {
  const table = useTable();
  const isGm = table.status === 'table' && table.view.info.role === 'gm';
  const spellNames = useSpellNames();
  const spellName = (id: string): string => spellNames[id] ?? id;
  const others = Object.values(state.characters).filter((c) => c.id !== character.id);
  return (
    <div className="stack" aria-label="Fabricação">
      <h4>Fabricação</h4>
      {character.crafting.length === 0 && <p className="hint">Nenhum projeto em andamento.</p>}
      {character.crafting.map((project) => (
        <ProjectRow key={project.id} character={character} project={project} others={others} canEdit={canEdit} isGm={isGm} onError={onError} />
      ))}
      {canEdit && <NewProject character={character} sheet={sheet} isGm={isGm} spellName={spellName} onError={onError} />}
    </div>
  );
}

function ProjectRow({
  character,
  project,
  others,
  canEdit,
  isGm,
  onError,
}: {
  character: SessionCharacter;
  project: SessionCharacter['crafting'][number];
  others: SessionCharacter[];
  canEdit: boolean;
  isGm: boolean;
  onError: (m: string | null) => void;
}) {
  const [days, setDays] = useState('1');
  const [helpers, setHelpers] = useState<string[]>([]);
  const n = Math.trunc(Number(days));
  const work = (): void => {
    void sendIntent({ kind: 'craft.work', data: { characterId: character.id, projectId: project.id, days: n, ...(helpers.length > 0 ? { helperIds: helpers } : {}) } }).then(onError);
  };
  return (
    <div className="stack">
      <p>
        <strong>{project.name}</strong>
        {project.quantity > 1 ? ` × ${project.quantity}` : ''} · {project.daysDone}/{project.daysTotal} dia(s)
        {project.override ? <span className="hint"> (liberado pelo mestre)</span> : null}
      </p>
      <progress value={project.daysDone} max={project.daysTotal} aria-label={`Progresso de ${project.name}`} />
      {canEdit && (
        <div className="row">
          <label>
            Dias{' '}
            <input type="number" min={1} max={365} value={days} onChange={(e) => { setDays(e.target.value); }} />
          </label>
          {others.length > 0 && (
            <label title={isGm ? 'O mestre pode deixar mais de um ajudar' : 'Normalmente, só um ajudante'}>
              Ajudante{' '}
              <select
                multiple={isGm}
                value={isGm ? helpers : (helpers[0] ?? '')}
                onChange={(e) => {
                  setHelpers(isGm ? Array.from(e.target.selectedOptions, (o) => o.value) : e.target.value === '' ? [] : [e.target.value]);
                }}
              >
                {!isGm && <option value="">ninguém</option>}
                {others.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="button" className="secondary small" disabled={!(n >= 1 && n <= 365)} onClick={work}>
            Trabalhar
          </button>
          <button
            type="button"
            className="link"
            onClick={() => {
              confirmThen({ title: `Desistir de ${project.name}?`, detail: `A matéria-prima (${gp(project.paidCp)}) não volta.`, action: 'Desistir', danger: true },
                () => void sendIntent({ kind: 'craft.cancel', data: { characterId: character.id, projectId: project.id } }).then(onError));
            }}
          >
            desistir
          </button>
        </div>
      )}
    </div>
  );
}

function NewProject({ character, sheet, isGm, spellName, onError }: { character: SessionCharacter; sheet: DerivedSheet; isGm: boolean; spellName: (id: string) => string; onError: (m: string | null) => void }) {
  const [kind, setKind] = useState<Kind>('item');
  const [query, setQuery] = useState('');
  const [item, setItem] = useState<ItemSummary | null>(null);
  const [variantId, setVariantId] = useState('');
  const [baseId, setBaseId] = useState('');
  const [spellId, setSpellId] = useState('');
  const [place, setPlace] = useState<'city' | 'settlement'>('city');
  const [baseFromPack, setBaseFromPack] = useState(false);
  const [override, setOverride] = useState(false);
  const [plan, setPlan] = useState<Plan | { problem: string } | null>(null);
  const results = useCraftSearch(item ? '' : query, kind === 'magic');
  // As magias que o personagem conjura (as preparadas e os truques), para o pergaminho.
  const spells = sheet.spellcasting.castable.filter((s) => s.casters.length > 0).map((s) => s.spellId);
  const scrollSpell = spells.includes(spellId) ? spellId : spells[0];
  const choice: CraftChoice | undefined =
    kind === 'healing_potion'
      ? { kind }
      : kind === 'scroll'
        ? scrollSpell
          ? { kind, spellId: scrollSpell }
          : undefined
        : item
          ? kind === 'item'
            ? { kind, itemId: item.id }
            : { kind, itemId: item.id, ...(item.variants.length > 0 ? { variantId: variantId || (item.variants[0]?.id ?? '') } : {}), ...(item.bases.length > 0 ? { baseItemId: baseId || (item.bases[0]?.id ?? '') } : {}) }
          : undefined;
  const key = JSON.stringify(choice ?? null);
  // O plano vem do motor no processo main (o compêndio não entra na tela).
  useEffect(() => {
    let alive = true;
    const parsed = JSON.parse(key) as CraftChoice | null;
    if (!parsed) return;
    void window.vtt.craftPlan(parsed).then((r) => {
      if (alive) setPlan(r.ok ? r.value : { problem: r.error.message });
    });
    return () => {
      alive = false;
    };
  }, [key]);
  const shown = choice ? plan : null;
  const ready = shown && !('problem' in shown) ? shown : undefined;
  const packBase = ready?.baseItemId !== undefined ? character.inventory.items.find((e) => e.itemId === ready.baseItemId && !e.equipped && !e.attuned) : undefined;
  const price = ready ? ready.costCp + (baseFromPack && packBase ? 0 : ready.baseCostCp) : 0;
  const reset = (): void => {
    setItem(null);
    setQuery('');
    setPlan(null);
  };
  const start = (): void => {
    if (!choice) return;
    void sendIntent({
      kind: 'craft.start',
      data: {
        characterId: character.id,
        choice,
        ...(choice.kind === 'magic' ? { place } : {}),
        ...(baseFromPack && packBase ? { baseInstanceId: packBase.instanceId } : {}),
        ...(override && isGm ? { override: true as const } : {}),
      },
    }).then((refused) => {
      onError(refused);
      if (!refused) reset();
    });
  };
  return (
    <details>
      <summary>Novo projeto</summary>
      <div className="stack">
        <label>
          Tipo{' '}
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as Kind);
              reset();
            }}
          >
            {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        {(kind === 'item' || kind === 'magic') &&
          (item ? (
            <p>
              <strong>{item.name}</strong>{' '}
              <button type="button" className="link" onClick={reset}>
                trocar
              </button>
            </p>
          ) : (
            <>
              <input type="search" placeholder={kind === 'magic' ? 'Buscar item mágico…' : 'Buscar item…'} aria-label="Buscar item para fabricar" value={query} onChange={(e) => { setQuery(e.target.value); }} />
              {results.length > 0 && (
                <ul className="results">
                  {results.slice(0, 20).map((found) => (
                    <li key={found.id}>
                      <button
                        type="button"
                        className="link"
                        onClick={() => {
                          setItem(found);
                          setVariantId(found.variants[0]?.id ?? '');
                          setBaseId(found.bases[0]?.id ?? '');
                        }}
                      >
                        {found.name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ))}
        {kind === 'magic' && item && item.variants.length > 0 && (
          <label>
            Variante{' '}
            <select value={variantId} onChange={(e) => { setVariantId(e.target.value); }}>
              {item.variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind === 'magic' && item && item.bases.length > 1 && (
          <label>
            Item base{' '}
            <select value={baseId} onChange={(e) => { setBaseId(e.target.value); }}>
              {item.bases.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind === 'scroll' &&
          (spells.length === 0 ? (
            <p className="hint">{character.name} não conjura magias.</p>
          ) : (
            <label>
              Magia{' '}
              <select value={scrollSpell} onChange={(e) => { setSpellId(e.target.value); }}>
                {spells.map((id) => (
                  <option key={id} value={id}>
                    {spellName(id)}
                  </option>
                ))}
              </select>
            </label>
          ))}
        {shown && 'problem' in shown && <p className="hint" role="status">{shown.problem}</p>}
        {ready && (
          <p className="hint">
            {ready.days} dia(s) de 8 horas · matéria-prima {gp(ready.costCp)}
            {ready.baseCostCp > 0 ? ` + item base ${gp(ready.baseCostCp)}` : ''} · {requirementsLabel(ready, spellName)}
          </p>
        )}
        {ready?.kind === 'magic' && (
          <div className="row">
            <label>
              Materiais{' '}
              <select value={place} onChange={(e) => { setPlace(e.target.value === 'settlement' ? 'settlement' : 'city'); }}>
                <option value="city">na cidade (75%)</option>
                <option value="settlement">noutro povoado (25%)</option>
              </select>
            </label>
            {packBase && (
              <label className="check">
                <input type="checkbox" checked={baseFromPack} onChange={(e) => { setBaseFromPack(e.target.checked); }} />
                usar o item base da mochila
              </label>
            )}
          </div>
        )}
        {isGm && (
          <label className="check">
            <input type="checkbox" checked={override} onChange={(e) => { setOverride(e.target.checked); }} />o mestre libera os requisitos{ready?.kind === 'magic' ? ' e os materiais' : ''}
          </label>
        )}
        <button type="button" className="secondary small" disabled={!ready} onClick={start}>
          Começar{ready ? ` (paga ${gp(price)})` : ''}
        </button>
      </div>
    </details>
  );
}

const EVENT_LABEL: Record<Extract<ChatEntry, { kind: 'crafting' }>['event'], string> = {
  started: 'começou a fabricar',
  worked: 'trabalhou em',
  completed: 'terminou',
  cancelled: 'desistiu de',
  unavailable: 'não achou os materiais de',
};

export function CraftingBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'crafting' }>; header: ReactNode }) {
  return (
    <li className="entry condition-event">
      {header}
      <p>
        <span className="roll-label">Fabricação</span> {entry.characterName} {EVENT_LABEL[entry.event]} {entry.itemName}
        {entry.progress ? ` (${entry.progress.done}/${entry.progress.total} dias)` : ''}
      </p>
      {entry.notes.map((n, i) => (
        <p key={i} className="hint">
          {n}
        </p>
      ))}
    </li>
  );
}
