import { useEffect, useId, useState } from 'react';
import type { EffectTargets } from '../../../../shared/ipc';
import type { EffectUse, MapEffectRecord, MapEffects } from '../../../../shared/map-effect';
import { sendIntent } from '../../store/table';
import { Icon } from '../Icon';

type Send = (work: () => Promise<string | null>) => Promise<boolean>;
const KINDS: readonly { kind: EffectUse['kind']; list: keyof EffectTargets; label: string; one: string }[] = [
  { kind: 'spell', list: 'spells', label: 'Magia', one: 'magia' }, { kind: 'weapon', list: 'weapons', label: 'Arma', one: 'arma' },
];

/** The spells and weapons that play a saved effect (note 0290). The SRD entries themselves never change. */
export function EffectUses({ campaign, record, onSend }: { campaign: MapEffects; record: MapEffectRecord | undefined; onSend: Send }) {
  const [targets, setTargets] = useState<EffectTargets>({ spells: [], weapons: [] });
  useEffect(() => {
    let live = true;
    void window.vtt.effectTargets().then((result) => { if (live && result.ok) setTargets(result.value); });
    return () => { live = false; };
  }, []);
  const use = (kind: EffectUse['kind'], contentId: string, effectId: string | null) => onSend(() => sendIntent({ kind: 'map_effect.use', data: { kind, contentId, effectId } }));
  const own = record ? campaign.uses.filter((each) => each.effectId === record.id) : [];
  const nameOf = ({ kind, contentId }: EffectUse) => targets[kind === 'spell' ? 'spells' : 'weapons'].find((each) => each.id === contentId)?.name ?? contentId;

  return <fieldset>
    <legend>Usado por</legend>
    {!record ? <p className="hint">Salve o efeito para ligá-lo a magias e armas.</p> : <>
      {own.length === 0 ? <p className="hint">Nenhuma magia ou arma usa este efeito ainda.</p> : <ul className="effect-list">
        {own.map((each) => <li key={each.kind + each.contentId}>
          <span>{nameOf(each)}</span>
          <button type="button" className="secondary" aria-label={`Desligar ${nameOf(each)}`} onClick={() => { void use(each.kind, each.contentId, null); }}><Icon name="xmark" /></button>
        </li>)}
      </ul>}
      {KINDS.map(({ kind, list, label, one }) => <Linker key={kind} label={label} one={one} options={targets[list]}
        current={(id) => campaign.effects[campaign.uses.find((each) => each.kind === kind && each.contentId === id)?.effectId ?? '']}
        recordId={record.id} onLink={(id) => use(kind, id, record.id)} />)}
    </>}
  </fieldset>;
}

function Linker({ label, one, options, current, recordId, onLink }: {
  label: string; one: string; options: EffectTargets['spells']; current: (id: string) => MapEffectRecord | undefined; recordId: string; onLink: (id: string) => Promise<boolean>;
}) {
  const [text, setText] = useState('');
  const list = useId();
  const hint = useId();
  const found = options.find((each) => each.name.toLowerCase() === text.trim().toLowerCase());
  const now = found && current(found.id);
  return <div>
    <div className="effect-source">
      <input type="text" list={list} aria-label={label} aria-describedby={hint} placeholder={`Buscar ${one}`} value={text} onChange={(event) => { setText(event.target.value); }} />
      <button type="button" className="secondary" aria-label={`Ligar ${one}`} disabled={!found || now?.id === recordId}
        onClick={() => { if (found) void onLink(found.id).then((ok) => { if (ok) setText(''); }); }}>Ligar</button>
    </div>
    <datalist id={list}>{options.map((each) => <option key={each.id} value={each.name} />)}</datalist>
    <p id={hint} className="hint" hidden={!text.trim()}>
      {!found ? `Escolha uma ${one} da lista.` : now?.id === recordId ? 'Já usa este efeito.' : now ? `Hoje usa ${now.name}; vai trocar.` : ''}
    </p>
  </div>;
}
