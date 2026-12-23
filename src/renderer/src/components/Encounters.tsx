import { useEffect, useMemo, useState } from 'react';
import { encounterBudget, encounterDifficulty } from 'rules-engine/encounters';
import type { MonsterSummary } from '../../../shared/ipc';
import type { SessionState } from '../../../shared/protocol';
import { EncounterGenerator } from './roll-tables/EncounterGenerator';
import { crLabel } from './sheet-labels';

/**
 * O cálculo de encontros (SRD 5.2.1, p. 202; nota 0129), no painel do
 * mestre: o grupo pelo nível de cada personagem, os monstros do mapa ativo e
 * os planejados pela busca, e onde o XP somado cai no orçamento. Só a tela:
 * nada muda na mesa.
 */

const DIFFICULTY = { none: '—', low: 'Baixa', moderate: 'Moderada', high: 'Alta', beyond: 'Acima de alta' } as const;
const number = (n: number): string => n.toLocaleString('pt-BR');

/** Os personagens da mesa pelo nível da ficha calculada, com a opção de tirar alguém da conta. */
export function useParty(state: SessionState) {
  const [levels, setLevels] = useState<Record<string, number>>({});
  const [left, setLeft] = useState<string[]>([]);
  const characters = Object.values(state.characters);
  const characterIds = JSON.stringify(characters.map(c => [c.id, c.baseScores, c.steps]));
  // O nível de cada personagem vem da ficha calculada (IPC).
  useEffect(() => {
    let alive = true;
    void Promise.all(characters.map((c) => window.vtt.characterSheet(c.id).then((r) => [c.id, r.ok ? (r.value.sheet?.level ?? 0) : 0] as const, () => [c.id, 0] as const))).then((pairs) => {
      if (alive) setLevels(Object.fromEntries(pairs));
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recalcula quando escolhas ou lista de personagens mudam
  }, [characterIds]);
  const party = characters.filter((c) => !left.includes(c.id) && (levels[c.id] ?? 0) > 0).map((c) => levels[c.id] ?? 0);
  return { characters, levels, left, setLeft, party };
}

export function PartyFields({ group: { characters, levels, left, setLeft } }: { group: ReturnType<typeof useParty> }) {
  return (
    <fieldset className="target-list">
      <legend>Grupo</legend>
      {characters.length === 0 && <p className="hint">Nenhum personagem na mesa.</p>}
      {characters.map((c) => (
        <label key={c.id} className="check">
          <input type="checkbox" checked={!left.includes(c.id)} onChange={(e) => { setLeft(e.target.checked ? left.filter((id) => id !== c.id) : [...left, c.id]); }} />
          {c.name} <span className="hint">({(levels[c.id] ?? 0) > 0 ? `nível ${levels[c.id] ?? 0}` : 'sem ficha'})</span>
        </label>
      ))}
    </fieldset>
  );
}

export function DifficultySummary({ party, total }: { party: readonly number[]; total: number }) {
  const budget = encounterBudget(party);
  return (
    <>
      <p>
        <strong>{number(total)} XP</strong> · dificuldade <span className="tag">{DIFFICULTY[encounterDifficulty(party, total)]}</span>
      </p>
      <p className="hint">
        Orçamento do grupo ({party.length} personagem{party.length === 1 ? '' : 's'}): baixa {number(budget.low)} · moderada {number(budget.moderate)} · alta {number(budget.high)}
      </p>
    </>
  );
}

interface Planned {
  monster: MonsterSummary;
  count: number;
}

export function EncounterPanel({ state }: { state: SessionState }) {
  const group = useParty(state);
  const [xpOf, setXpOf] = useState<Record<string, { xp: number; lairXp?: number | undefined }>>({});
  const [skipped, setSkipped] = useState<string[]>([]);
  const [lair, setLair] = useState(false);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<MonsterSummary[]>([]);
  const [planned, setPlanned] = useState<Planned[]>([]);
  // Os monstros do mapa ativo: sem personagens, invocações e mortos.
  const tokens = useMemo(
    () => Object.values(state.tokens).filter((t) => t.mapId === state.activeMapId && t.characterId === null && t.monsterId !== null && t.summon === null && !t.dead),
    [state.tokens, state.activeMapId],
  );
  const monsterIds = [...new Set(tokens.flatMap((t) => (t.monsterId !== null ? [t.monsterId] : [])))].join(',');
  useEffect(() => {
    let alive = true;
    const missing = monsterIds.split(',').filter((id) => id !== '' && !(id in xpOf));
    void Promise.all(missing.map((id) => window.vtt.monsterBlock(id).then((r) => [id, r.ok && r.value ? { xp: r.value.creature.xp, lairXp: r.value.creature.lairXp } : { xp: 0 }] as const))).then((pairs) => {
      if (alive && pairs.length > 0) setXpOf((before) => ({ ...before, ...Object.fromEntries(pairs) }));
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só os blocos que ainda não vieram
  }, [monsterIds]);
  useEffect(() => {
    if (query.trim().length < 2) return;
    let alive = true;
    void window.vtt.searchMonsters(query).then((r) => {
      if (alive && r.ok) setFound(r.value);
    });
    return () => {
      alive = false;
    };
  }, [query]);

  const xp = (base: { xp: number; lairXp?: number | undefined } | undefined): number => (base ? (lair && base.lairXp !== undefined ? base.lairXp : base.xp) : 0);
  const onMap = tokens.filter((t) => !skipped.includes(t.id));
  const total = onMap.reduce((sum, t) => sum + xp(t.monsterId !== null ? xpOf[t.monsterId] : undefined), 0) + planned.reduce((sum, p) => sum + xp(p.monster) * p.count, 0);
  const toggle = (list: string[], id: string, on: boolean): string[] => (on ? list.filter((x) => x !== id) : [...list, id]);

  return (
    <div className="stack">
      <PartyFields group={group} />
      <EncounterGenerator state={state} characterIds={group.characters.filter((c) => !group.left.includes(c.id) && (group.levels[c.id] ?? 0) > 0).map((c) => c.id)} />
      <fieldset className="target-list">
        <legend>Monstros no mapa</legend>
        {tokens.length === 0 && <p className="hint">Nenhum monstro vivo no mapa ativo.</p>}
        {tokens.map((t) => (
          <label key={t.id} className="check">
            <input type="checkbox" checked={!skipped.includes(t.id)} onChange={(e) => { setSkipped(toggle(skipped, t.id, e.target.checked)); }} />
            {t.name} <span className="hint">({number(xp(t.monsterId !== null ? xpOf[t.monsterId] : undefined))} XP)</span>
          </label>
        ))}
      </fieldset>
      <label>
        Planejar com o compêndio <input type="search" placeholder="Buscar monstro…" value={query} onChange={(e) => { setQuery(e.target.value); }} />
      </label>
      {query.trim().length >= 2 && (
        <ul className="items">
          {found.slice(0, 8).map((m) => (
            <li key={m.id}>
              <button type="button" className="link" onClick={() => { setPlanned((list) => (list.some((p) => p.monster.id === m.id) ? list.map((p) => (p.monster.id === m.id ? { ...p, count: p.count + 1 } : p)) : [...list, { monster: m, count: 1 }])); }}>
                + {m.name} <span className="hint">ND {crLabel(m.cr)}, {number(m.xp)} XP</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {planned.length > 0 && (
        <ul className="items" aria-label="Monstros planejados">
          {planned.map((p) => (
            <li key={p.monster.id} className="row">
              <label>
                {p.monster.name}{' '}
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={p.count}
                  aria-label={`Quantos ${p.monster.name}`}
                  onChange={(e) => {
                    const count = Math.max(0, Math.min(50, Math.trunc(Number(e.target.value))));
                    setPlanned((list) => (count === 0 ? list.filter((x) => x.monster.id !== p.monster.id) : list.map((x) => (x.monster.id === p.monster.id ? { ...x, count } : x))));
                  }}
                />
              </label>
              <span className="hint">{number(xp(p.monster) * p.count)} XP</span>
            </li>
          ))}
        </ul>
      )}
      <label className="check">
        <input type="checkbox" checked={lair} onChange={(e) => { setLair(e.target.checked); }} />
        no covil (XP do covil, quando houver)
      </label>
      <DifficultySummary party={group.party} total={total} />
    </div>
  );
}
