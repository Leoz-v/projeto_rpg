import { confirmThen } from '../store/confirm';
import { formatLength, useMeasurements } from '../store/measurements';
import { createPortal } from 'react-dom';
import { splitTokenName } from '../canvas/token-names';
import { autoUpdate, flip, offset, shift, useFloating } from '@floating-ui/react';
import { useState } from 'react';
import { currentHitPoints } from 'rules-engine/hit-points';
import type { TableView } from '../../../shared/ipc';
import type { Combatant, Intent, Token } from '../../../shared/protocol';
import { buildActiveEffects, type VisualEffectEntry } from './active-effects-model';
import { ActiveEffectIcon } from './active-effects-icons';
import { Counter } from './react-bits/Counter';
import { useDockStats } from './useDockStats';
import type { useDockPreferences } from './DockPreferences';

function EffectRing({ effect, round }: { effect: VisualEffectEntry; round: number }) {
  const [seen] = useState(round);
  const left = effect.untilRound === undefined ? 1 : Math.max(0, effect.untilRound - round + 1);
  const span = effect.untilRound === undefined ? 1 : Math.max(1, effect.untilRound - seen + 1);
  return <span className="effect-ring" style={{ background: 'conic-gradient(' + effect.tint + ' ' + String(Math.min(100, 100 * left / span)) + '%, #252525 0)' }}>
    <ActiveEffectIcon icon={effect.icon} color={effect.tint} />
  </span>;
}

const markers = [
  ['action', 'Ação', '●'], ['bonus', 'Ação bônus', '▲'], ['reaction', 'Reação', '✦'],
] as const;

export interface DockProps {
  view: TableView;
  onSelect: (id: string) => void;
  onHover?: (id: string | null) => void;
  onOpen?: (id: string) => void;
  onTarget?: (id: string, shift: boolean) => void;
  targeted?: readonly string[];
  selected?: readonly string[];
}

interface PortraitProps extends DockProps {
  token: Token;
  entry: Combatant;
  initiativePending: boolean;
  maxima: Record<string, number>;
  prefs: ReturnType<typeof useDockPreferences>['prefs'];
  pass: boolean;
  controlled: boolean;
  busy: boolean;
  send: (intent: Intent) => void;
  manage: () => void;
}

export function CombatPortrait({ view, token, entry, initiativePending, prefs, maxima, pass, controlled, busy, send, manage,
  onSelect, onOpen, onHover, onTarget, targeted, selected }: PortraitProps) {
  useMeasurements();
  const { state, info } = view;
  const gm = info.role === 'gm';
  const { id, name, characterId } = token;
  const actor = characterId ? state.characters[characterId] : undefined;
  const imprecise = token.detectionLevel === 'imprecise';
  const image = imprecise ? null : (prefs.actor ? actor?.portrait : null) ?? token.image;
  const hp = imprecise ? null : actor?.hp ?? token.hp;
  const max = actor ? maxima[actor.id] : token.hp?.max;
  const value = hp && max ? currentHitPoints(max, hp) : null;
  const temp = hp?.temp ?? 0;
  const bars = prefs.resources === 'both' || prefs.resources === 'bar';
  const numbers = prefs.resources === 'both' || prefs.resources === 'text';
  const grouped = buildActiveEffects(view, token);
  const effects = imprecise ? [] : [...grouped.temporary, ...grouped.passive];
  const owned = !!actor?.ownerId || token.ownerIds.length > 0;
  const target = targeted?.includes(id);
  const [hover, setHover] = useState(false);
  const showStats = controlled || (!!actor && !!state.combat?.options?.shareParty);
  const stats = useDockStats(token, actor, showStats && !imprecise && ((prefs.details && hover) || !!prefs.resource));
  const findPool = (name: string) => stats?.resources.find(r => r.name === name || r.id === name || name === '*');
  const pool = findPool(prefs.resource.trim());
  const limit = prefs.maxResource.trim();
  const customMax = limit.toUpperCase() === 'PV' ? max : findPool(limit)?.max ?? Number(limit);
  const secondaryMax = customMax && Number.isFinite(customMax) && customMax > 0 ? customMax : pool?.max ?? max ?? 1;
  const secondaryPercent = Math.min(100, 100 * (pool?.value ?? temp) / secondaryMax);
  const [reference, setReference] = useState<HTMLDivElement | null>(null);
  const [floating, setFloating] = useState<HTMLDivElement | null>(null);
  const { floatingStyles } = useFloating({
    elements: { reference, floating }, whileElementsMounted: autoUpdate,
    strategy: 'fixed', placement: prefs.position === 'bottom' ? 'top' : 'bottom',
    middleware: [offset(10), flip(), shift({ padding: 8 })],
  });
  return <div ref={setReference} className={['portrait', (token.hidden || entry.hidden) && 'concealed', (token.dead || entry.defeated) && 'defeated',
    owned && 'owned', selected?.includes(id) && 'chosen', prefs.disposition && (owned ? 'friendly' : token.monsterId ? 'hostile' : '')].filter(Boolean).join(' ')}
    onMouseEnter={() => { setHover(true); onHover?.(id); }} onMouseLeave={() => { setHover(false); onHover?.(null); }}
    onFocus={() => { setHover(true); }} onBlur={() => { setHover(false); }}
    onContextMenu={e => { if (gm) { e.preventDefault(); manage(); } }}>
    <button type="button" className="link" aria-label={name} onClick={e => {
      if (e.shiftKey && onTarget) onTarget(id, true);
      else onSelect(id);
    }} onDoubleClick={() => { onOpen?.(id); }}>
      {image ? <img src={'vtt-asset://' + image} alt="" draggable={false} /> :
        <span aria-hidden className="fallback" data-mark={imprecise ? '?' : splitTokenName(name).mark} />}
      <span className={prefs.names || !image ? 'portrait-name' : 'sr-only'}>{name}</span>
    </button>
    {max && value !== null && <>
      {prefs.damage && <span className="damage-fill" style={{ height: String(100 - (prefs.shadePool ? secondaryPercent : 100 * value / max)) + '%' }} />}
      {bars && <div className="life-bars" style={{ [prefs.bars]: 0 }}>
        <span><b style={{ height: String(100 * value / max) + '%' }} /></span>
        {(pool || temp > 0) && <span><b style={{ height: String(secondaryPercent) + '%' }} /></span>}
      </div>}
      {numbers && <div className="life">
        <em><Counter value={value} /></em>/{max}
        {pool ? <strong title={pool.name}> {pool.value}/{secondaryMax}</strong> : temp > 0 && <strong> +<Counter value={temp} /></strong>}
      </div>}
    </>}
    {initiativePending && prefs.initiative && <span className="initiative" role="status" aria-label={`Iniciativa de ${name} em andamento`}>
      <i aria-hidden className="fa-solid fa-hourglass-half" />
    </span>}
    {!initiativePending && !entry.pendingRoll && prefs.initiative && entry.initiative !== null && (
      <span className="initiative">
        {prefs.initiativeImage && <img alt="" src={'vtt-asset://' + prefs.initiativeImage} />}
        <b>{entry.initiative}</b>
      </span>
    )}
    {prefs.effects && <div className="dock-effects">
      {effects.slice(0, 8).map(effect => {
        const action = effect.action;
        return <button key={effect.id} type="button" title={[effect.name, effect.durationLabel, effect.description].filter(Boolean).join(' · ')}
          aria-label={effect.name} className={effect.durationLabel ? 'timed' : undefined}
          onClick={() => { onOpen?.(id); }}
          onContextMenu={e => {
            e.stopPropagation();
            e.preventDefault();
            if (action && !action.requiresUnlocked) confirmThen({ title: action.confirm ?? action.label + ' — ' + effect.name + '?', action: action.label }, () => { send(action.intent); });
          }}>
          <EffectRing effect={effect} round={state.combat?.round ?? 1} />
        </button>;
      })}
    </div>}
    {owned && prefs.border && <img className="portrait-flourish" src={'vtt-asset://' + prefs.border} alt="" />}
    {owned && !prefs.border && <svg className="portrait-flourish" viewBox="0 0 100 26" aria-hidden>
      <path fill="none" stroke="currentColor" d="M1 3H99 M50 3Q40 20 35 11T18 9Q13 13 20 13 M50 3Q60 20 65 11T82 9Q87 13 80 13 M40 3Q40 11 50 12Q60 11 60 3" />
      <path fill="currentColor" d="M50 0L55 4L50 11L45 4ZM50 10Q48 18 40 18L47 19L50 25L53 19L60 18Q52 18 50 10" />
    </svg>}
    {(token.dead || entry.defeated) && <i className="dead-marker fa-solid fa-skull" aria-label={token.dead ? 'Morto' : 'Derrotado'} />}
    {target && <i className="target-marker fa-solid fa-crosshairs" aria-label="Alvo" />}
    {entry.pendingRoll && controlled && <button type="button" className="pass" title="Rolar iniciativa"
      aria-label={'Rolar iniciativa de ' + name} disabled={busy} onClick={() => { send({ kind: 'combat.roll', data: { tokenId: id } }); }}>
      <i className="fa-solid fa-dice-d20" /></button>}
    {!entry.pendingRoll && pass && <button type="button" className="pass" title="Encerrar meu turno" aria-label="Encerrar meu turno" disabled={busy}
      onClick={() => { send({ kind: 'combat.next', data: {} }); }}><i className="fa-solid fa-angles-right" /></button>}
    {prefs.counters && !state.combat?.preparing && <div className="dock-counters">
      {markers.map(([key, label, symbol]) => <button key={key} data-counter={key} type="button"
        title={label + (entry.spent?.[key] ? ' usada' : ' disponível')} aria-label={label + ' de ' + name}
        aria-pressed={!!entry.spent?.[key]} disabled={!controlled || busy}
        onClick={() => { send({ kind: 'combat.mark', data: { tokenId: id, resource: key, spent: !entry.spent?.[key] } }); }}>
        {symbol}
      </button>)}
    </div>}
    <div className="portrait-actions">
      {gm && <>
        <button type="button" title={entry.hidden ? 'Revelar no carrossel' : 'Ocultar no carrossel'} disabled={busy}
          onClick={() => { send({ kind: 'combat.flag', data: { tokenId: id, flag: 'hidden', value: !entry.hidden } }); }}>
          <i className={'fa-solid fa-' + (entry.hidden ? 'eye' : 'eye-slash')} /></button>
        <button type="button" title={entry.defeated ? 'Desmarcar derrota' : 'Marcar como derrotado'} disabled={busy}
          onClick={() => { send({ kind: 'combat.flag', data: { tokenId: id, flag: 'defeated', value: !entry.defeated } }); }}>
          <i className="fa-solid fa-skull" /></button>
      </>}
      <button type="button" title="Sinalizar no mapa" disabled={busy}
        onClick={() => { send({ kind: 'combat.ping', data: { tokenId: id } }); }}><i className="fa-solid fa-location-dot" /></button>
      {onTarget && <button type="button" title="Alternar alvo" aria-pressed={!!target}
        onClick={e => { onTarget(id, e.shiftKey); }}><i className="fa-solid fa-bullseye" /></button>}
    </div>
    {hover && createPortal(<div role="tooltip" ref={setFloating} style={floatingStyles} className="portrait-tip">
      <strong>{name} {!initiativePending && !entry.pendingRoll && entry.initiative !== null && <span>⚄ {entry.initiative}</span>}</strong>
      {max && value !== null && <div>♥ {value}/{max} PV {temp > 0 && '+' + String(temp)}</div>}
      {prefs.details && stats && <div>
        {prefs.showAc && <span>CA {stats.ac}</span>}
        {prefs.showAc && prefs.showSpeed && ' · '}
        {prefs.showSpeed && <span>{formatLength(stats.speed)}</span>}
        {prefs.showPools && stats.resources.map(r => <div key={r.id}>{r.name} {r.value}/{r.max}</div>)}</div>}
      {token.hidden && <div>Oculto no mapa</div>}
      {entry.hidden && <div>Oculto no carrossel</div>}
      {entry.defeated && <div>Derrotado</div>}
      {token.dead && <div>Morto</div>}
      {effects.map(effect => <div className="effect-note" key={effect.id}>
        <ActiveEffectIcon icon={effect.icon} color={effect.tint} /> {effect.name}
        {effect.durationLabel && <small> · {effect.durationLabel}</small>}
        {prefs.details && effect.description && <small>{effect.description}</small>}
      </div>)}
    </div>, document.body)}
  </div>;
}
