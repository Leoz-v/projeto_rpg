import type { Creature } from 'rules-engine/schemas';
import type { ReactNode } from 'react';
import type { TidyTheme } from '../types';
import { ABILITY_LABEL } from '../labels';
import type { ItemTableControls } from './TidyItemTable';
import type { NpcDraftFeatureRef } from './npc-statblock-draft';
import type { Ability } from '../host-api';

export interface NpcDefinitionEdit {
  definition: Creature;
  sourceKey: string;
  available: boolean;
  save: (definition: Creature) => Promise<string | null>;
  renderGear: (definition: Creature, index: number, change: (next: Creature) => void, disabled: boolean) => ReactNode;
  renderAdvanced: (definition: Creature, change: (next: Creature) => void, disabled: boolean, theme: TidyTheme, controls: ItemTableControls, initialFeature?: NpcDraftFeatureRef) => ReactNode;
}

export type NpcDraftChange = (next: Creature) => void;

export function NpcNumber({ label, value, onChange, min, max, step = 1, placeholder, className, disabled = false }: {
  label: string; value: number | undefined; onChange: (value: number | undefined) => void;
  min?: number; max?: number; step?: number; placeholder?: string; className?: string; disabled?: boolean;
}) {
  return <input className={`npc-edit-number${className ? ' ' + className : ''}`} type="number" aria-label={label} title={label}
    value={value ?? ''} placeholder={placeholder} disabled={disabled} min={min} max={max} step={step}
    onChange={event => onChange(event.target.value === '' ? undefined : event.target.valueAsNumber)} />;
}

export function NpcAbilityEdit({ draft, change, ability, swap = false, disabled = false }: { draft: Creature; change: NpcDraftChange; ability: Ability; swap?: boolean; disabled?: boolean }) {
  const label = ABILITY_LABEL[ability];
  const score = draft.abilities[ability];
  const save = draft.saves[ability];
  const mod = Math.floor((score - 10) / 2);
  const signedMod = (mod >= 0 ? '+' : '') + mod;
  const scoreInput = <NpcNumber label={label.long} min={1} max={30} value={score} disabled={disabled} className="npc-hex-input"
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
      <NpcNumber label={`Salvaguarda de ${label.long} (vazio = modificador)`} value={save} placeholder={signedMod} disabled={disabled} className="npc-hex-input" onChange={value => {
        const saves = { ...draft.saves };
        if (value === undefined) delete saves[ability]; else saves[ability] = value;
        change({ ...draft, saves });
      }} />
      <span className="icon"><i className="fas fa-shield-heart" aria-hidden="true" /></span>
    </div>
  </div>;
}
