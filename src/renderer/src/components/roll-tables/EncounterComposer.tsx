import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { MonsterSummary, TableView } from '../../../../shared/ipc';
import { type ChatEntry, type Intent, MAX_COMBATANTS, WORLD_UNITS_PER_CELL } from '../../../../shared/protocol';
import type { MapStageHandle } from '../../canvas/MapStage';
import { openEncounterDraft, useEncounterDraft } from '../../store/encounter-draft';
import { sendIntent } from '../../store/table';
import { DifficultySummary, PartyFields, useParty } from '../Encounters';
import { Icon } from '../Icon';
import { crLabel } from '../sheet-labels';
import { ENVIRONMENT_LABEL } from './draft';
import { generatedText, requestLabel } from './generated';

interface Member { monsterId: string; count: number }
/** O que a janela usa de uma rolagem de tabela ou de um sorteio por orçamento. */
interface Source { id: string; name: string; title: string; text: string; creatures: Member[]; again: Intent; note?: string; party?: { count: number; level: number } }

function sourceOf(entry: ChatEntry): Source | undefined {
  if (entry.kind === 'roll' && entry.tableOutcome) {
    const name = entry.label ?? 'Encontro';
    return { id: entry.id, name, title: `${name} (${entry.total})`, text: entry.tableResult ?? '', creatures: entry.tableOutcome.creatures, again: { kind: 'roll_table.roll', data: { id: entry.tableOutcome.tableId, visibility: 'gm' } } };
  }
  if (entry.kind !== 'encounter_generated') return undefined;
  const { environment } = entry.request;
  return { id: entry.id, name: environment ? `Encontro: ${ENVIRONMENT_LABEL[environment]}` : 'Encontro sorteado', title: requestLabel(entry.request), text: generatedText(entry), creatures: entry.creatures.map(({ monsterId, count }) => ({ monsterId, count })), again: { kind: 'encounter.generate', data: entry.request },
    ...('count' in entry.request.party ? { party: entry.request.party } : {}),
    ...(entry.onTarget ? {} : { note: 'Abaixo da dificuldade pedida: as criaturas deste filtro não alcançam.' }) };
}

/** O resultado mais novo da mesma tabela ou, para o sorteio, o mais novo de todos. */
const latestLike = (chat: readonly ChatEntry[], first: Source): Source | undefined => chat.map(sourceOf).findLast((each) => each !== undefined
  && (first.again.kind === 'roll_table.roll' ? each.again.kind === 'roll_table.roll' && each.again.data.id === first.again.data.id : each.again.kind === first.again.kind));

/** Do sorteio ao mapa (nota 0326): a janela existe enquanto há uma rolagem escolhida no chat. */
export function EncounterComposer({ view, stage }: { view: TableView; stage: MapStageHandle | null }) {
  const id = useEncounterDraft();
  const chosen = id === null ? undefined : view.state.chat.find((each) => each.id === id);
  const source = chosen && sourceOf(chosen);
  // Sair da mesa ou limpar o chat fecha a janela.
  useEffect(() => () => { openEncounterDraft(null); }, []);
  return source ? createPortal(<Composer key={source.id} view={view} stage={stage} first={source} />, document.body) : null;
}

function Composer({ view, stage, first }: { view: TableView; stage: MapStageHandle | null; first: Source }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [roll, setRoll] = useState(first);
  const [members, setMembers] = useState<Member[]>(first.creatures);
  const [name, setName] = useState(first.name);
  const [hidden, setHidden] = useState(true);
  const [blocks, setBlocks] = useState<Record<string, { name: string; xp: number; cr: number }>>({});
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<MonsterSummary[]>([]);
  /** A última rolagem da tabela antes de sortear de novo: a próxima diferente é a nossa. */
  const [waiting, setWaiting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const group = useParty(view.state);
  const latest = latestLike(view.state.chat, first);
  if (waiting !== null && latest && latest.id !== waiting) {
    setWaiting(null);
    setRoll(latest);
    setMembers(latest.creatures);
  }

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => { element?.close(); };
  }, []);
  const wanted = members.map((each) => each.monsterId).sort().join(',');
  useEffect(() => {
    let live = true;
    void Promise.all(wanted.split(',').filter(Boolean).map((id) => window.vtt.monsterBlock(id).then((r) => (r.ok && r.value ? [[id, { name: r.value.creature.name, xp: r.value.creature.xp, cr: r.value.creature.cr }] as const] : []))))
      .then((pairs) => { if (live) setBlocks((current) => ({ ...current, ...Object.fromEntries(pairs.flat()) })); });
    return () => { live = false; };
  }, [wanted]);
  useEffect(() => {
    if (query.trim().length < 2) return;
    let live = true;
    void window.vtt.searchMonsters(query).then((r) => { if (live && r.ok) setFound(r.value); });
    return () => { live = false; };
  }, [query]);

  // Sorteado sem personagens na mesa: vale o grupo informado no pedido.
  const informed = group.party.length === 0 ? first.party : undefined;
  const party = informed ? Array.from({ length: informed.count }, () => informed.level) : group.party;
  const map = view.state.activeMapId === null ? undefined : view.state.maps[view.state.activeMapId];
  const count = members.reduce((sum, each) => sum + each.count, 0);
  const total = members.reduce((sum, each) => sum + (blocks[each.monsterId]?.xp ?? 0) * each.count, 0);
  const blocked = !map ? 'Abra um mapa para colocar as criaturas.'
    : view.state.combat ? 'Termine o combate atual para colocar outro encontro.'
      : count > MAX_COMBATANTS ? `São ${count} criaturas; o máximo é ${MAX_COMBATANTS}.` : null;
  const close = () => { openEncounterDraft(null); };
  const run = async (work: () => Promise<string | null>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const problem = await work().catch(() => 'Não foi possível falar com a mesa.');
    setBusy(false);
    setError(problem);
    return problem === null;
  };
  const canReroll = first.again.kind !== 'roll_table.roll' || view.state.rollTables?.[first.again.data.id] !== undefined;
  const reroll = async () => {
    setWaiting(latest?.id ?? roll.id);
    if (!await run(() => sendIntent(first.again))) setWaiting(null);
  };
  const add = (monster: MonsterSummary) => {
    setMembers((list) => (list.some((each) => each.monsterId === monster.id) ? list.map((each) => (each.monsterId === monster.id ? { ...each, count: each.count + 1 } : each)) : [...list, { monsterId: monster.id, count: 1 }]));
    setQuery('');
  };
  const place = async () => {
    if (!map) return;
    const middle = { x: map.width * WORLD_UNITS_PER_CELL / 2, y: map.height * WORLD_UNITS_PER_CELL / 2 };
    const center = stage?.viewCenter() ?? middle;
    const inside = (value: number, cells: number) => Math.round(Math.min(Math.max(0, value), cells * WORLD_UNITS_PER_CELL - 1));
    const ok = await run(() => sendIntent({ kind: 'encounter.deploy', data: {
      name: name.trim(), description: roll.text, mapId: map.id, hidden, creatures: members,
      origin: { x: inside(center.x, map.width), y: inside(center.y, map.height) },
    } }));
    if (ok) close();
  };

  return <dialog ref={dialog} className="roll-table-editor encounter-composer" aria-labelledby={title} onCancel={(event) => { event.preventDefault(); close(); }}>
    <header>
      <h2 id={title}><Icon name="shield-halved" /> Preparar encontro</h2>
      <button type="button" className="secondary" onClick={close}><Icon name="xmark" /> Fechar</button>
    </header>
    <div className="roll-table-body">
      <label>Nome do encontro <input type="text" value={name} maxLength={100} onChange={(e) => { setName(e.target.value); }} /></label>
      <div className="encounter-source">
        <p className="table-roll-result" aria-live="polite"><strong>{roll.title}:</strong>{'\n'}{roll.text}{roll.note ? `\n${roll.note}` : ''}</p>
        {canReroll && <button type="button" className="secondary" disabled={busy} onClick={() => { void reroll(); }}><Icon name="dice-d20" /> Sortear de novo</button>}
      </div>
      {members.length === 0 ? <p className="hint">Nenhuma criatura do compêndio neste resultado. Sorteie de novo ou some criaturas pela busca.</p>
        : <ul className="items" aria-label="Criaturas do encontro">
          {members.map((each) => {
            const block = blocks[each.monsterId];
            const label = block?.name ?? each.monsterId;
            return <li key={each.monsterId}>
              <span className="roll-table-title">{label} {block && <span className="hint">ND {crLabel(block.cr)} · {(block.xp * each.count).toLocaleString('pt-BR')} XP</span>}</span>
              <span className="item-actions">
                <input type="number" className="roll-table-count" min={1} max={MAX_COMBATANTS} value={each.count} aria-label={`Quantos ${label}`} onChange={(e) => {
                  const next = Math.max(1, Math.min(MAX_COMBATANTS, Math.trunc(Number(e.target.value)) || 1));
                  setMembers((list) => list.map((other) => (other.monsterId === each.monsterId ? { ...other, count: next } : other)));
                }} />
                <button type="button" className="secondary small" aria-label={`Tirar ${label}`} onClick={() => { setMembers((list) => list.filter((other) => other.monsterId !== each.monsterId)); }}><Icon name="xmark" /></button>
              </span>
            </li>;
          })}
        </ul>}
      <label>Somar criatura <input type="search" placeholder="Buscar no compêndio…" value={query} onChange={(e) => { setQuery(e.target.value); setFound([]); }} /></label>
      {query.trim().length >= 2 && <ul className="items">
        {found.slice(0, 6).map((monster) => <li key={monster.id}><button type="button" className="link" onClick={() => { add(monster); }}>+ {monster.name} <span className="hint">ND {crLabel(monster.cr)}, {monster.xp.toLocaleString('pt-BR')} XP</span></button></li>)}
      </ul>}
      {informed ? <p className="hint">Grupo informado no sorteio: {informed.count} de nível {informed.level}.</p> : <PartyFields group={group} />}
      <div><DifficultySummary party={party} total={total} /></div>
      <label className="check"><input type="checkbox" checked={hidden} onChange={(e) => { setHidden(e.target.checked); }} /> Colocar os tokens ocultos dos jogadores</label>
    </div>
    <footer>
      <div className="roll-table-status">
        {error ? <p role="alert" className="error">{error}</p> : <p className="hint">{blocked ?? 'As criaturas ficam em volta do centro da tela. O combate não começa sozinho.'}</p>}
      </div>
      <button type="button" disabled={busy || blocked !== null || count === 0 || !name.trim()} onClick={() => { void place(); }}>{count === 1 ? 'Colocar 1 criatura no mapa' : `Colocar ${count} criaturas no mapa`}</button>
    </footer>
  </dialog>;
}
