import { confirmThen } from '../store/confirm';
import { useEffect, useRef, useState } from 'react';
import { type GameMap, type Intent, MAX_PIN_TEXT, MAX_SCENE_PINS, type Point, type ScenePin, WORLD_UNITS_PER_CELL } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { Icon } from './Icon';
import type { useMapToolPanel } from './useMapToolPanel';

interface Props {
  map: GameMap;
  isGm: boolean;
  tools: ReturnType<typeof useMapToolPanel>;
  project: (point: Point) => Point | null;
  pick: (clientX: number, clientY: number) => Point | null;
}

export function ScenePins({ map, isGm, tools, project, pick }: Props) {
  const [selected, setSelected] = useState<string | Point | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  const pins = isGm ? map.pins : map.pins.filter(p => p.revealed);
  const pin = pins.find(p => p.id === selected);
  const open = tools.active === 'pins';

  // A câmera do Pixi se move sem renderizar o React. Só atualize os botões que se moveram.
  useEffect(() => {
    const elements = layer.current;
    if (!elements || !pins.length) return;
    let frame: number;
    const update = () => {
      pins.forEach(({ position }, index) => {
        const button = elements.children[index];
        if (!(button instanceof HTMLElement)) return;
        const point = project(position);
        const transform = point
          ? `translate(${Math.round(point.x)}px, ${Math.round(point.y)}px) translate(-50%, -100%)`
          : 'translate(-100%, -100%)';
        if (button.style.transform !== transform) button.style.transform = transform;
      });
      frame = requestAnimationFrame(update);
    };
    update();
    return () => { cancelAnimationFrame(frame); };
  }, [pins, project]);

  return <>
    <div ref={layer} className="scene-pins" inert={!!tools.active && !open}>
      {pins.map((p, i) => (
        <button key={p.id} type="button" className="scene-pin" data-private={!p.revealed}
          aria-label={`Marcador ${i + 1}${p.revealed ? '' : ' · Só o mestre'}`}
          title={p.revealed ? 'Abrir marcador' : 'Só o mestre'} onClick={() => { setSelected(p.id); }}>
          <Icon name={p.revealed ? 'map-pin' : 'lock'} />
        </button>
      ))}
    </div>
    {open && <PinList map={{ ...map, pins }} tools={tools} isGm={isGm} pick={pick} select={setSelected} />}
    {(pin || (isGm && selected && typeof selected !== 'string')) && (
      <PinDialog mapId={map.id} pin={pin} position={typeof selected === 'object' ? selected : null}
        isGm={isGm} close={() => { setSelected(null); }} />
    )}
  </>;
}

function PinList({ map, tools, isGm, pick, select }: Omit<Props, 'project'> & { select: (value: string | Point) => void }) {
  const [placing, setPlacing] = useState(false);
  const [invalid, setInvalid] = useState(false);
  if (isGm && placing) return <>
    <div className="pin-placement" onClick={event => {
      const point = pick(event.clientX, event.clientY);
      if (!point || point.x < 0 || point.y < 0 || point.x >= map.width * WORLD_UNITS_PER_CELL || point.y >= map.height * WORLD_UNITS_PER_CELL) {
        setInvalid(true);
        return;
      }
      setPlacing(false);
      select({ x: Math.floor(point.x), y: Math.floor(point.y) });
    }} />
    <p className="pin-hint" role="status">
      {invalid ? 'Escolha um ponto dentro do mapa.' : 'Clique no mapa para colocar o marcador.'}
      <button type="button" className="link" onClick={() => { setPlacing(false); }}>Cancelar</button>
    </p>
  </>;
  return <div className="map-tool-panel" {...tools.panelProps}>
    <div className="fog-popover pin-list">
      <strong>Marcadores da cena</strong>
      {isGm && <button type="button" disabled={map.pins.length >= MAX_SCENE_PINS}
        onClick={() => { setInvalid(false); setPlacing(true); }}>Novo marcador</button>}
      {!map.pins.length && <span className="hint">{isGm ? 'Só você vê os marcadores até revelá-los.' : 'Nenhum marcador revelado.'}</span>}
      {map.pins.map((p, i) => <button type="button" key={p.id} onClick={() => { select(p.id); }}>
        {i + 1}. {p.content.kind === 'text' ? p.content.text : 'Imagem'}
        {isGm && <small>{p.revealed ? 'Visível para todos' : 'Só o mestre'}</small>}
      </button>)}
    </div>
  </div>;
}

function PinDialog({ mapId, pin, position, isGm, close }: {
  mapId: string;
  pin: ScenePin | undefined;
  position: Point | null;
  isGm: boolean;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(pin?.content.kind === 'text' ? pin.content.text : '');
  const [image, setImage] = useState(pin?.content.kind === 'image' ? pin.content.image : null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const editable = isGm && !pin?.revealed;
  const content: ScenePin['content'] = image ? { kind: 'image', image } : { kind: 'text', text: text.trim() };
  const changed = pin?.content.kind === 'image' ? pin.content.image !== image : !!image || text.trim() !== pin?.content.text;
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);

  async function send(intent: Intent) {
    setBusy(true);
    const message = await sendIntent(intent);
    setBusy(false);
    if (message) setError(message);
    else close();
  }

  async function chooseImage() {
    const result = await window.vtt.importAsset();
    if (!result.ok) setError(result.error.message);
    else if (result.value) {
      setError(null);
      setImage(result.value.sha256);
    }
  }

  return <dialog ref={dialog} className="pin-dialog" aria-label="Marcador da cena" onCancel={close}>
    <h2>{editable ? 'Só o mestre' : 'Marcador da cena'}</h2>
    {image ? <img alt="Imagem do marcador" src={`vtt-asset://${image}`} /> : editable
      ? <label>Texto do marcador<textarea rows={5} maxLength={MAX_PIN_TEXT} value={text} onChange={e => { setText(e.target.value); }} /></label>
      : <p>{text}</p>}
    {editable && <div className="row">
      <button type="button" className="secondary" onClick={() => void chooseImage()}>{image ? 'Trocar imagem…' : 'Usar imagem…'}</button>
      {image && <button type="button" className="secondary" onClick={() => { setImage(null); }}>Usar texto</button>}
    </div>}
    {error && <p role="alert" className="error">{error}</p>}
    <div className="row">
      {editable && changed && <button type="button" disabled={busy || (!image && !text.trim())} onClick={() => {
        if (pin) void send({ kind: 'pin.edit', data: { mapId, pinId: pin.id, content } });
        else if (position) void send({ kind: 'pin.create', data: { mapId, position, content } });
      }}>Salvar oculto</button>}
      {editable && pin && !changed && <button type="button" disabled={busy} onClick={() => void send({
        kind: 'pin.reveal', data: { mapId, pinId: pin.id },
      })}>Revelar aos jogadores</button>}
      {isGm && pin && <button type="button" className="secondary" disabled={busy} onClick={() => {
        confirmThen({ title: 'Remover este marcador da cena?', action: 'Remover', danger: true }, () => void send({ kind: 'pin.remove', data: { mapId, pinId: pin.id } }));
      }}>Remover</button>}
      <button type="button" className="secondary" onClick={close}>Fechar</button>
    </div>
  </dialog>;
}
