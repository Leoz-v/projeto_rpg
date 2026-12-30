import { RollOutcome } from './RollOutcome';
import { type ReactNode, useEffect, useState } from 'react';
import type { TravelModeChoice, TravelPace } from 'rules-engine/schemas';
import { exertionPerHour, maxTravelPace, PACE_NAME, TERRAIN_NAME, TRAVEL, TRAVEL_CHECK, TRAVEL_DAY_HOURS, travelMiles, travelSetupProblem, travelTerrain } from 'rules-engine/travel';
import type { ChatEntry, SessionState, SessionTravel } from '../../../shared/protocol';
import { formatLength, formatTravelDistance, formatTravelSpeed, useMeasurements } from '../store/measurements';
import { sendIntent } from '../store/table';

/**
 * A viagem (SRD 5.2.1, pp. 12 e 192; nota 0134), no painel do mestre: a
 * etapa (o terreno, o modo, o ritmo e quem viaja), o dia corrente com as
 * horas e as milhas, e as rolagens do terreno. O Host confere e rola.
 */

type Vessel = { id: string; name: string; mph: number };
type ModeKind = TravelModeChoice['kind'];

let vesselCatalog: Promise<Vessel[]> | undefined;

function useVessels(): Vessel[] {
  const [list, setList] = useState<Vessel[]>([]);
  useEffect(() => {
    let alive = true;
    vesselCatalog ??= window.vtt.vessels().then((r) => (r.ok ? r.value : []));
    void vesselCatalog.then((value) => {
      if (alive) setList(value);
    });
    return () => {
      alive = false;
    };
  }, []);
  return list;
}

const PACES: readonly TravelPace[] = ['fast', 'normal', 'slow'];
const ORDER: readonly TravelPace[] = ['slow', 'normal', 'fast'];
const CHECK_LABEL = { forage: 'Forragear', navigate: 'Navegar', search: 'Buscar' } as const;
const SKILL_LABEL = { survival: 'Sobrevivência', perception: 'Percepção' } as const;
const terrainName = (id: string): string => TERRAIN_NAME[id] ?? travelTerrain(id)?.name ?? id;

/** O formulário começa com a viagem em andamento, se houver. */
function initial(travel: SessionTravel | null) {
  return {
    terrainId: travel?.terrainId ?? 'grassland',
    kind: travel?.mode.kind ?? 'pace',
    pace: travel && travel.mode.kind !== 'vessel' ? travel.mode.pace : 'normal',
    speed: travel?.mode.kind === 'speed' ? String(travel.mode.speed) : '300',
    vesselId: travel?.mode.kind === 'vessel' ? travel.mode.itemId : '',
    registeredVehicleId: travel?.vehicleId ?? '',
    road: travel?.road ?? false,
    flying: travel?.flying ?? false,
    slower: travel?.slower ?? false,
    gear: travel?.gear ?? false,
    highAltitude: travel?.highAltitude ?? false,
    characterIds: travel?.characterIds ?? [],
  };
}

export function TravelPanel({ state, onError }: { state: SessionState; onError: (message: string | null) => void }) {
  // A etapa mudou na mesa: o formulário recomeça com ela (as horas não contam).
  const travel = state.travel;
  const key = JSON.stringify(travel && { ...travel, hours: 0, exertion: 0, gallopHours: 0 });
  return <TravelForm key={key} state={state} onError={onError} />;
}

function TravelForm({ state, onError }: { state: SessionState; onError: (message: string | null) => void }) {
  const { length: lengthUnit, travel: travelUnit } = useMeasurements();
  const vessels = useVessels();
  const travel = state.travel;
  const [form, setForm] = useState(() => initial(travel));
  const [hours, setHours] = useState('1');
  const [gallop, setGallop] = useState(false);
  const update = (patch: Partial<typeof form>): void => {
    setForm((f) => ({ ...f, ...patch }));
  };
  const characters = Object.values(state.characters);
  const registered = Object.values(state.vehicles ?? {});
  const linked = registered.find((v) => v.id === form.registeredVehicleId);
  const vessel = linked ? { id: linked.itemId, name: linked.name, mph: linked.speedMph } : vessels.find((v) => v.id === form.vesselId) ?? vessels[0];
  const speed = Math.trunc(Number(form.speed));
  const mode: TravelModeChoice =
    form.kind === 'vessel' ? { kind: 'vessel', itemId: vessel?.id ?? '' } : form.kind === 'speed' ? { kind: 'speed', pace: form.pace, speed } : { kind: 'pace', pace: form.pace };
  const setup = { terrainId: form.terrainId, road: form.road, flying: form.flying, slower: form.slower, gear: form.gear, highAltitude: form.highAltitude };
  const max = maxTravelPace(setup);
  const previewMode = mode.kind === 'vessel' ? (vessel ? { kind: 'vessel' as const, itemId: vessel.id, name: vessel.name, mph: vessel.mph } : undefined) : mode;
  const problem =
    form.kind === 'vessel' && form.registeredVehicleId && !linked ? 'Veículo cadastrado indisponível' :
    form.kind === 'vessel' && linked && (linked.hp === 0 || linked.hiredCrew + linked.occupants.filter((o) => o.role === 'crew').length < linked.crewRequired || linked.cargoUnknown > 0 || linked.cargoWeight > linked.cargoTons * 2000) ? 'Veículo sem condições de viagem' :
    form.characterIds.length === 0
      ? 'Marque quem viaja'
      : mode.kind === 'speed' && !(speed >= 1 && speed <= 1000)
        ? 'Deslocamento de 1 a 1.000 ft'
        : !previewMode
          ? 'Escolha o navio'
          : travelSetupProblem({ ...setup, mode: previewMode });
  const terrain = travelTerrain(form.terrainId);
  const send = (intent: Parameters<typeof sendIntent>[0]): void => {
    void sendIntent(intent).then(onError);
  };
  const start = (): void => {
    send({ kind: 'travel.set', data: { travel: { ...setup, mode, characterIds: form.characterIds, ...(mode.kind === 'vessel' && linked ? { vehicleId: linked.id } : {}) } } });
  };
  return (
    <div className="stack">
      {travel && <TravelDay travel={travel} hours={hours} setHours={setHours} gallop={gallop} setGallop={setGallop} send={send} />}
      <label>
        Terreno{' '}
        <select value={form.terrainId} onChange={(e) => { update({ terrainId: e.target.value }); }}>
          {TRAVEL.terrains.map((t) => (
            <option key={t.id} value={t.id}>
              {terrainName(t.id)}
            </option>
          ))}
        </select>
      </label>
      {terrain && (
        <p className="hint">
          Ritmo máximo: {terrain.maxPace === 'special' ? 'o do navio' : PACE_NAME[terrain.maxPace]}
          {terrain.fastNeedsEquipment ? ' (com esquis)' : ''} · encontro a {terrain.encounterDistance} × {formatLength(10, lengthUnit)} · CD forragear {terrain.foragingDc}, navegar {terrain.navigationDc}, buscar {terrain.searchDc}
        </p>
      )}
      <div className="row">
        <label>
          Como{' '}
          <select value={form.kind} onChange={(e) => { update({ kind: e.target.value as ModeKind }); }}>
            <option value="pace">A pé, montado ou de carroça</option>
            <option value="speed">Deslocamento especial</option>
            <option value="vessel">Navio</option>
          </select>
        </label>
        {form.kind !== 'vessel' && (
          <label>
            Ritmo{' '}
            <select value={form.pace} onChange={(e) => { update({ pace: e.target.value as TravelPace }); }}>
              {PACES.map((p) => (
                <option key={p} value={p} disabled={max !== null && ORDER.indexOf(p) > ORDER.indexOf(max)}>
                  {PACE_NAME[p]}
                </option>
              ))}
            </select>
          </label>
        )}
        {form.kind === 'speed' && (
          <label>
            Deslocamento (ft){' '}
            <input type="number" min={1} max={1000} value={form.speed} onChange={(e) => { update({ speed: e.target.value }); }} />
          </label>
        )}
        {form.kind === 'vessel' && (
          <label>
            Navio{' '}
            <select disabled={!!linked} value={vessel?.id ?? ''} onChange={(e) => { update({ vesselId: e.target.value }); }}>
              {vessels.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({formatTravelSpeed(v.mph, travelUnit)})
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {form.kind === 'vessel' && registered.length > 0 && <label>Veículo cadastrado<select value={form.registeredVehicleId} onChange={(e) => {
        const v = registered.find((entry) => entry.id === e.target.value);
        update({ registeredVehicleId: v?.id ?? '', ...(v ? { vesselId: v.itemId, characterIds: v.occupants.map((o) => o.characterId) } : {}) });
      }}><option value="">Navio genérico / contratado</option>{registered.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.typeName})</option>)}</select></label>}
      {form.kind !== 'vessel' && (
        <div className="row">
          <label className="check">
            <input type="checkbox" checked={form.road} onChange={(e) => { update({ road: e.target.checked }); }} />
            estrada boa
          </label>
          <label className="check">
            <input type="checkbox" checked={form.flying} onChange={(e) => { update({ flying: e.target.checked }); }} />
            voando
          </label>
          <label className="check" title="Alguém com o Deslocamento na metade ou menos: só Lento">
            <input type="checkbox" checked={form.slower} onChange={(e) => { update({ slower: e.target.checked }); }} />
            alguém lento
          </label>
          {terrain?.fastNeedsEquipment && (
            <label className="check">
              <input type="checkbox" checked={form.gear} onChange={(e) => { update({ gear: e.target.checked }); }} />
              com esquis
            </label>
          )}
          <label className="check" title="Cada hora conta como 2 para a viagem estendida">
            <input type="checkbox" checked={form.highAltitude} onChange={(e) => { update({ highAltitude: e.target.checked }); }} />
            grande altitude
          </label>
        </div>
      )}
      {previewMode && problem === undefined && <p className="hint">Num dia de {TRAVEL_DAY_HOURS} horas: {formatTravelDistance(travelMiles(previewMode, TRAVEL_DAY_HOURS), travelUnit)}</p>}
      <fieldset className="target-list">
        <legend>Quem viaja</legend>
        {characters.length === 0 && <p className="hint">Nenhum personagem na mesa.</p>}
        {characters.map((c) => (
          <label key={c.id} className="check">
            <input
              type="checkbox"
              checked={form.characterIds.includes(c.id)}
              onChange={(e) => {
                update({ characterIds: e.target.checked ? [...form.characterIds, c.id] : form.characterIds.filter((id) => id !== c.id) });
              }}
            />
            {c.name}
          </label>
        ))}
      </fieldset>
      {problem !== undefined && <p className="hint" role="status">{problem}</p>}
      <div className="row">
        <button type="button" className="secondary small" disabled={problem !== undefined} onClick={start}>
          {travel ? 'Mudar a etapa' : 'Começar a viagem'}
        </button>
        {travel && (
          <button type="button" className="secondary small" onClick={() => { send({ kind: 'travel.set', data: { travel: null } }); }}>
            Acabar a viagem
          </button>
        )}
      </div>
      <details>
        <summary>Texto do SRD</summary>
        <p className="hint">{TRAVEL.description}</p>
        <p className="hint">{TRAVEL.toolbox}</p>
      </details>
    </div>
  );
}

/** O dia corrente: as horas, as milhas e as rolagens do terreno. */
function TravelDay({
  travel,
  hours,
  setHours,
  gallop,
  setGallop,
  send,
}: {
  travel: SessionTravel;
  hours: string;
  setHours: (v: string) => void;
  gallop: boolean;
  setGallop: (v: boolean) => void;
  send: (intent: Parameters<typeof sendIntent>[0]) => void;
}) {
  const { length: lengthUnit, travel: travelUnit } = useMeasurements();
  const terrain = travelTerrain(travel.terrainId);
  const n = Math.trunc(Number(hours));
  const vessel = travel.mode.kind === 'vessel';
  // Quantas horas cabem antes da viagem estendida (em grande altitude, cada uma conta 2).
  const left = vessel ? undefined : Math.max(0, Math.ceil((TRAVEL_DAY_HOURS - travel.exertion) / exertionPerHour(travel.highAltitude)));
  const valid = n >= 1 && n <= 24 && (!gallop || n === 1);
  return (
    <div className="stack" aria-label="Dia de viagem">
      <p>
        <strong>{terrainName(travel.terrainId)}</strong>, {travel.mode.kind === 'vessel' ? travel.mode.name : `ritmo ${PACE_NAME[travel.mode.pace]}`} · hoje {travel.hours} h, {formatTravelDistance(travelMiles(travel.mode, travel.hours, travel.gallopHours), travelUnit)}
      </p>
      {left !== undefined && <p className="hint">{left > 0 ? `Mais ${left} hora(s) antes da viagem estendida` : 'Viagem estendida: cada hora pede CON (uma por vez)'}</p>}
      <div className="row">
        <label>
          Horas{' '}
          <input type="number" min={1} max={24} value={hours} onChange={(e) => { setHours(e.target.value); }} />
        </label>
        {travel.mode.kind === 'pace' && (
          <label className="check" title="Montados: a distância dobra por 1 hora">
            <input type="checkbox" checked={gallop} onChange={(e) => { setGallop(e.target.checked); }} />
            a galope
          </label>
        )}
        <button
          type="button"
          className="secondary small"
          disabled={!valid}
          onClick={() => {
            send({ kind: 'travel.advance', data: { hours: n, ...(gallop && travel.mode.kind === 'pace' ? { gallop: true as const } : {}) } });
            setGallop(false);
          }}
        >
          Passar as horas
        </button>
      </div>
      <div className="row">
        <button type="button" className="secondary small" onClick={() => { send({ kind: 'travel.roll', data: { roll: 'encounter' } }); }}>
          Distância do encontro{terrain ? ` (${terrain.encounterDistance} × ${formatLength(10, lengthUnit)})` : ''}
        </button>
        {(['forage', 'navigate', 'search'] as const).map((check) => (
          <button
            key={check}
            type="button"
            className="secondary small"
            title={`Sabedoria (${SKILL_LABEL[TRAVEL_CHECK[check].skill === 'perception' ? 'perception' : 'survival']}) de quem viaja`}
            onClick={() => { send({ kind: 'travel.roll', data: { roll: check } }); }}
          >
            {CHECK_LABEL[check]}
            {terrain ? ` (CD ${TRAVEL_CHECK[check].dc(terrain)})` : ''}
          </button>
        ))}
      </div>
    </div>
  );
}

const EVENT_LABEL: Record<Extract<ChatEntry, { kind: 'travel' }>['event'], string> = {
  started: 'a viagem começou',
  changed: 'a etapa mudou',
  ended: 'a viagem acabou',
  advanced: 'as horas passaram',
  encounter: 'distância do encontro',
  check: 'teste do terreno',
};

export function TravelBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'travel' }>; header: ReactNode }) {
  return (
    <li className="entry condition-event">
      {header}
      <p>
        <span className="roll-label">Viagem</span> {entry.label}: {EVENT_LABEL[entry.event]}
      </p>
      {entry.notes.map((n, i) => (
        <p key={i} className="hint">
          {n}
        </p>
      ))}
      {entry.checks && entry.checks.length > 0 && (
        <ul className="hint">
          {entry.checks.map((c) => (
            <li key={c.characterId}>
              {c.characterName}: {c.total} [{c.dice.join(', ')}]{c.dice.length > 1 && c.natural !== undefined && ` (d20 mantido: ${c.natural})`}{c.mode === 'advantage' ? ' com Vantagem' : c.mode === 'disadvantage' ? ' com Desvantagem' : ''} contra CD {c.dc}, <RollOutcome success={c.success} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
