import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { CreatureTypeSchema, SizeSchema, type Creature } from 'rules-engine/schemas';
import { SKILL_LABEL, sizeLabel } from '../labels';
import type { Skill } from '../host-api';
import { ActorTraitListEntry, type TraitPill } from './ActorTraitListEntry';
import { NpcNumber, type NpcDraftChange } from './NpcDefinitionFields';
import { npcCreatureTypeLabel, npcMovementPills } from './NpcTraits';
import { NpcDraftEffectEditor } from './NpcDraftEffectEditor';
import { npcDraftEffectPills, type NpcEffectCategory } from './npc-trait-draft';

type ConfigKey = 'movement' | 'size' | 'type' | 'identity' | 'languages' | 'skills' | NpcEffectCategory;
const speeds = [['walk', 'Caminhada'], ['fly', 'Voo'], ['swim', 'Natação'], ['climb', 'Escalada'], ['burrow', 'Escavação']] as const;
const defenseRows: readonly { key: NpcEffectCategory; label: string; icon: string; traitClass: string; pillClass?: string }[] = [
  { key: 'senses', label: 'Sentidos do bloco', icon: 'fa-solid fa-eye', traitClass: 'traits-senses', pillClass: 'trait-sense' },
  { key: 'resistance', label: 'Resistências', icon: 'fa-solid fa-shield-halved', traitClass: 'traits-resistances', pillClass: 'positive trait-resistance' },
  { key: 'damageImmunity', label: 'Imunidades a dano', icon: 'fa-solid fa-shield', traitClass: 'traits-damage-immunities', pillClass: 'positive trait-damage-immunity' },
  { key: 'conditionImmunity', label: 'Imunidades a condições', icon: 'fa-solid fa-shield-virus', traitClass: 'traits-condition-immunities', pillClass: 'positive trait-condition-immunity' },
  { key: 'vulnerability', label: 'Vulnerabilidades', icon: 'fa-solid fa-heart-crack', traitClass: 'traits-vulnerabilities', pillClass: 'negative trait-vulnerability' },
  { key: 'damageModification', label: 'Modificação de dano', icon: 'fa-solid fa-heart-circle-plus', traitClass: 'traits-damage-modification', pillClass: 'trait-damage-modification' },
];
type Row = { key: ConfigKey; label: string; icon: string; traitClass?: string; pillClass?: string; entries: readonly TraitPill[] };

/** Native trait rows in edit mode still describe the local declarative block.
 * A gear opens only the relevant fields; effective values remain Host-owned. */
export function NpcDefinitionSidebar({ draft, change, disabled, visible }: {
  draft: Creature; change: NpcDraftChange; disabled: boolean; visible: boolean;
}) {
  const [selected, setSelected] = useState<ConfigKey>();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const languages: TraitPill[] = draft.languages ? [{ label: draft.languages }] : [];
  if (draft.telepathy !== undefined) languages.push({ label: 'Telepatia', value: draft.telepathy, units: 'ft' });
  const defenses = defenseRows.map(row => ({ ...row, entries: npcDraftEffectPills(draft, row.key) }));
  const rows: Row[] = [
    { key: 'movement', label: 'Deslocamentos do bloco', icon: 'fa-solid fa-person-running', traitClass: 'traits-speeds', pillClass: 'trait-speed', entries: npcMovementPills(draft.speed) },
    ...defenses.filter(row => row.key === 'senses'),
    { key: 'size', label: 'Tamanho', icon: 'fa-solid fa-ruler-combined', traitClass: 'traits-size', entries: draft.size.map(size => ({ label: sizeLabel(size) })) },
    { key: 'type', label: 'Tipo de criatura', icon: 'fa-solid fa-paw', traitClass: 'traits-creature-type', entries: [{ label: npcCreatureTypeLabel(draft) }] },
    ...defenses.filter(row => row.key !== 'senses'),
    { key: 'languages', label: 'Idiomas', icon: 'fa-solid fa-comments', traitClass: 'traits-languages', pillClass: 'trait-language', entries: languages },
    { key: 'identity', label: 'Identidade do bloco', icon: 'fa-solid fa-address-card', entries: [...(draft.alignment ? [{ label: draft.alignment }] : []), { label: 'Percepção passiva', value: draft.passivePerception }] },
    { key: 'skills', label: 'Perícias do bloco', icon: 'fa-solid fa-briefcase', entries: Object.entries(draft.skills).map(([skill, bonus]) => ({ label: SKILL_LABEL[skill as Skill], value: (bonus >= 0 ? '+' : '') + bonus })) },
  ];
  const selectedRow = rows.find(row => row.key === selected);
  const close = () => { dialog.current?.close(); setSelected(undefined); };
  useEffect(() => {
    const node = dialog.current;
    if (selected && visible && !disabled && node && !node.open) node.showModal();
    else if ((!visible || disabled || !selected) && node?.open) { node.close(); setSelected(undefined); }
  }, [selected, visible, disabled]);
  useEffect(() => {
    const node = dialog.current;
    return () => { node?.close(); };
  }, []);
  const changeDraft = (next: Creature) => { if (!disabled && visible) change(next); };
  const field = (key: ConfigKey): ReactNode => {
    switch (key) {
      case 'movement': return <div className="npc-edit-fields">
        {speeds.map(([mode, label]) => <label key={mode}>{label}<NpcNumber label={label} min={0} step={5} value={draft.speed[mode]} onChange={value => {
          const speed = { ...draft.speed };
          if (mode === 'walk') speed.walk = value ?? -1;
          else if (value === undefined) delete speed[mode]; else speed[mode] = value;
          changeDraft({ ...draft, speed });
        }} /></label>)}
        <label>Pairar<input type="checkbox" checked={draft.speed.hover ?? false} onChange={event => changeDraft({ ...draft, speed: { ...draft.speed, hover: event.target.checked } })} /></label>
        <label>Observação<input value={draft.speed.note ?? ''} onChange={event => changeDraft({ ...draft, speed: { ...draft.speed, note: event.target.value || undefined } })}/></label>
      </div>;
      case 'size': return <div className="npc-edit-fields">
        <label>Tamanho(s)<select multiple value={draft.size} onChange={event => {
          const size = Array.from(event.target.selectedOptions, option => SizeSchema.parse(option.value));
          changeDraft({ ...draft, size });
        }}>{SizeSchema.options.map(size => <option key={size} value={size}>{sizeLabel(size)}</option>)}</select></label>
        <p className="hint">O tamanho do bloco não muda a ocupação física do token existente.</p>
      </div>;
      case 'type': return <div className="flexcol">
        <div className="npc-edit-fields">
          <label>Tipo<select value={draft.type} onChange={event => changeDraft({ ...draft, type: CreatureTypeSchema.parse(event.target.value) })}>
            {CreatureTypeSchema.options.map(type => <option key={type} value={type}>{npcCreatureTypeLabel({ type })}</option>)}</select></label>
          <label>Enxame de<select value={draft.swarmOf ?? ''} onChange={event => changeDraft({ ...draft, swarmOf: event.target.value ? SizeSchema.parse(event.target.value) : undefined })}>
            <option value="">Nenhum</option>{SizeSchema.options.map(size => <option key={size} value={size}>{sizeLabel(size)}</option>)}</select></label>
        </div>
        <strong>Rótulos</strong>
        {draft.tags.map((tag, index) => <div className="flexrow" key={index}><input aria-label={'Rótulo ' + (index + 1)} value={tag}
          onChange={event => changeDraft({ ...draft, tags: draft.tags.map((old, i) => i === index ? event.target.value : old) })} />
          <button type="button" className="button button-borderless button-icon-only" aria-label={'Remover rótulo ' + (index + 1)}
            onClick={() => changeDraft({ ...draft, tags: draft.tags.filter((_, i) => i !== index) })}><i className="fas fa-trash" aria-hidden="true" /></button></div>)}
        <button type="button" className="button button-secondary" onClick={() => changeDraft({ ...draft, tags: [...draft.tags, 'novo_rotulo'] })}>Adicionar rótulo</button>
        <small>Use identificadores em letras minúsculas, separados por sublinhados.</small>
      </div>;
      case 'languages': return <div className="npc-edit-fields">
        <label>Idiomas<input value={draft.languages ?? ''} onChange={event => changeDraft({ ...draft, languages: event.target.value || undefined })}/></label>
        <label>Telepatia (ft)<NpcNumber label="Telepatia (ft)" min={5} step={5} value={draft.telepathy} onChange={value => changeDraft({ ...draft, telepathy: value })} /></label>
      </div>;
      case 'identity': return <div className="npc-edit-fields">
        <label>Alinhamento<input value={draft.alignment ?? ''} onChange={event => changeDraft({ ...draft, alignment: event.target.value || undefined })}/></label>
        <label>Percepção passiva<NpcNumber label="Percepção passiva" min={0} value={draft.passivePerception} onChange={value => changeDraft({ ...draft, passivePerception: value ?? -1 })} /></label>
      </div>;
      case 'skills': return <div className="npc-edit-fields">
        <small>Vazio usa o modificador do atributo. Não infere proficiência.</small>
        {(Object.keys(SKILL_LABEL) as Skill[]).map(skill => <label key={skill}>{SKILL_LABEL[skill]}<NpcNumber label={SKILL_LABEL[skill]} value={draft.skills[skill]} onChange={value => {
          const skills = { ...draft.skills };
          if (value === undefined) delete skills[skill]; else skills[skill] = value;
          changeDraft({ ...draft, skills });
        }} /></label>)}
      </div>;
      default: return <NpcDraftEffectEditor draft={draft} category={key} change={changeDraft} />;
    }
  };
  return <div className="list traits npc-draft-traits">
    {rows.map(({ key, label, entries, icon, traitClass, pillClass }) => <ActorTraitListEntry key={key} label={label} entries={entries} icon={icon}
      traitClass={traitClass} pillClass={pillClass} configButtonLocation="label" config={key}
      draftConfiguration={{ open: () => { if (!disabled && visible) setSelected(key); }, disabled: disabled || !visible, expanded: selected === key }} />)}
    <ActorTraitListEntry label="Equipamento do bloco (referência)" icon="fa-solid fa-axe" traitClass="traits-gear" configButtonLocation="label"
      entries={(draft.gear ?? []).map(gear => ({ label: gear.name, ...(gear.quantity === undefined ? {} : { sign: 'x', value: gear.quantity }) }))} />
    <dialog ref={dialog} className="tidy-sidebar-config npc-trait-config" aria-labelledby={titleId} onClose={() => setSelected(undefined)}
      onCancel={event => { event.preventDefault(); event.stopPropagation(); close(); }}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } }}>
      {selectedRow && <><h2 id={titleId}>Configurar {selectedRow.label}</h2>
        <p className="hint">As alterações ficam no rascunho até Salvar variante.</p>
        <fieldset className="npc-trait-config-fields flexcol" disabled={disabled}>{field(selectedRow.key)}</fieldset>
        <div className="flexrow"><button type="button" className="button button-primary" onClick={close}>Concluir</button></div>
      </>}
    </dialog>
  </div>;
}
