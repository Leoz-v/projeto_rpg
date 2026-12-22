import type { Creature } from 'rules-engine/schemas';
import { CreatureTypeSchema, SizeSchema } from 'rules-engine/schemas';
import type { ReactNode } from 'react';
import type { TidyTheme } from '../types';
import { ABILITY_LABEL, sizeLabel, SKILL_LABEL } from '../labels';
import { npcCreatureTypeLabel } from './NpcTraits';
import type { Ability, Skill } from '../host-api';

export interface NpcDefinitionEdit {
  definition: Creature;
  sourceKey: string;
  available: boolean;
  save: (definition: Creature) => Promise<string | null>;
  renderAdvanced: (definition: Creature, change: (next: Creature) => void, disabled: boolean, theme: TidyTheme) => ReactNode;
}

export type NpcDraftChange = (next: Creature) => void;

export function NpcNumber({ label, value, onChange, min, max, step = 1, placeholder, className }: {
  label: string; value: number | undefined; onChange: (value: number | undefined) => void;
  min?: number; max?: number; step?: number; placeholder?: string; className?: string;
}) {
  return <input className={`npc-edit-number${className ? ' ' + className : ''}`} type="number" aria-label={label} title={label}
    value={value ?? ''} placeholder={placeholder} min={min} max={max} step={step}
    onChange={event => onChange(event.target.value === '' ? undefined : event.target.valueAsNumber)} />;
}

export function NpcAbilityEdit({ draft, change, ability, swap = false }: { draft: Creature; change: NpcDraftChange; ability: Ability; swap?: boolean }) {
  const label = ABILITY_LABEL[ability];
  const score = draft.abilities[ability];
  const save = draft.saves[ability];
  const mod = Math.floor((score - 10) / 2);
  const signedMod = (mod >= 0 ? '+' : '') + mod;
  const scoreInput = <NpcNumber label={label.long} min={1} max={30} value={score} className="npc-hex-input"
    onChange={value => change({ ...draft, abilities: { ...draft.abilities, [ability]: value ?? 0 } })} />;
  return <div className={`ability aux-config ${ability} npc-edit-ability${save !== undefined ? ' has-proficiency' : ''}`} data-tidy-sheet-part="ability-container">
    <div className={`ability-bonus-container${save !== undefined ? ' proficient' : ''}`} data-tidy-sheet-part="ability-mod-container">
      <div className="button-borderless ability-roll-button">
        <span className="ability-abbr color-text-gold">{label.short}</span>
        <span className="ability-label-container">{swap ? scoreInput : <span className="value bonus font-data-xlarge color-text-default">{signedMod}</span>}</span>
      </div>
    </div>
    <div className={`ability-score-container${swap ? ' modifier-swapped' : ''}`}>
      <div className={`ability-score${swap ? ' modifier-swapped' : ''}`}>{swap ? <span className="font-label-large color-text-default">{signedMod}</span> : scoreInput}</div>
    </div>
    <div className="ability-save-container npc-edit-save">
      {save !== undefined && save >= 0 && <span className="modifier font-label-medium color-text-lightest">+</span>}
      <NpcNumber label={`Salvaguarda de ${label.long} (vazio = modificador)`} value={save} placeholder={signedMod} className="npc-hex-input" onChange={value => {
        const saves = { ...draft.saves };
        if (value === undefined) delete saves[ability]; else saves[ability] = value;
        change({ ...draft, saves });
      }} />
      <span className="icon"><i className="fas fa-shield-heart" aria-hidden="true" /></span>
    </div>
  </div>;
}

export function NpcDefinitionSidebar({ draft, change }: { draft: Creature; change: NpcDraftChange }) {
  const speeds = [
    ['walk', 'Caminhada'], ['fly', 'Voo'], ['swim', 'Natação'], ['climb', 'Escalada'], ['burrow', 'Escavação'],
  ] as const;
  return <div className="npc-definition-fields flexcol">
    <section className="tidy-table">
      <header className="tidy-table-header-row theme-dark"><h3>Identidade do bloco</h3></header>
      <div className="npc-edit-fields">
        <label>Tamanho(s)<select multiple value={draft.size} onChange={event => {
          const size = Array.from(event.target.selectedOptions, option => SizeSchema.parse(option.value));
          change({ ...draft, size });
        }}>{SizeSchema.options.map(size => <option key={size} value={size}>{sizeLabel(size)}</option>)}</select></label>
        <label>Tipo<select value={draft.type} onChange={event => change({ ...draft, type: CreatureTypeSchema.parse(event.target.value) })}>
          {CreatureTypeSchema.options.map(type => <option key={type} value={type}>{npcCreatureTypeLabel({ type })}</option>)}
        </select></label>
        <label>Alinhamento<input value={draft.alignment ?? ''} onChange={event => change({ ...draft, alignment: event.target.value })} /></label>
        <label>Idiomas<input value={draft.languages ?? ''} onChange={event => change({ ...draft, languages: event.target.value })} /></label>
        <label>Telepatia (ft)<NpcNumber label="Telepatia (ft)" min={5} step={5} value={draft.telepathy} onChange={value => change({ ...draft, telepathy: value })} /></label>
        <label>Percepção passiva<NpcNumber label="Percepção passiva" min={0} value={draft.passivePerception} onChange={value => change({ ...draft, passivePerception: value ?? -1 })} /></label>
      </div>
    </section>
    <section className="tidy-table">
      <header className="tidy-table-header-row theme-dark"><h3>Deslocamento (ft)</h3></header>
      <div className="npc-edit-fields">
        {speeds.map(([key, label]) => <label key={key}>{label}<NpcNumber label={label} min={0} step={5} value={draft.speed[key]} onChange={value => {
          const speed = { ...draft.speed };
          if (key === 'walk') speed.walk = value ?? -1;
          else if (value === undefined) delete speed[key]; else speed[key] = value;
          change({ ...draft, speed });
        }} /></label>)}
        <label>Pairar<input type="checkbox" checked={draft.speed.hover ?? false} onChange={event => change({ ...draft, speed: { ...draft.speed, hover: event.target.checked } })} /></label>
      </div>
    </section>
    <section className="tidy-table">
      <header className="tidy-table-header-row theme-dark"><h3>Perícias do bloco</h3></header>
      <div className="npc-edit-fields">
        <small>Vazio usa o modificador do atributo.</small>
        {(Object.keys(SKILL_LABEL) as Skill[]).map(skill => <label key={skill}>{SKILL_LABEL[skill]}<NpcNumber label={SKILL_LABEL[skill]} value={draft.skills[skill]}
          onChange={value => {
            const skills = { ...draft.skills };
            if (value === undefined) delete skills[skill]; else skills[skill] = value;
            change({ ...draft, skills });
          }} /></label>)}
      </div>
    </section>
  </div>;
}
