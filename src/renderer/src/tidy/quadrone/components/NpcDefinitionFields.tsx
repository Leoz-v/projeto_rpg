import { monsterSaveBreakdown } from 'rules-engine/math';
import { TooltipButton } from '../tooltips/TooltipButton';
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
  const saveDetails = monsterSaveBreakdown(draft, ability);
  const proficiency = saveDetails.declared;
  const proficiencyLabel = proficiency === undefined ? 'Não informada' : proficiency ? 'Proficiente' : 'Sem proficiência';
  const proficiencyState = proficiency === undefined ? 'unknown' : proficiency ? 'proficient' : 'none';
  const cycleProficiency = () => {
    const next = { ...draft.saveProficiencies };
    if (proficiency === undefined) next[ability] = true;
    else if (proficiency) next[ability] = false;
    else delete next[ability];
    const value = { ...draft };
    if (Object.keys(next).length) value.saveProficiencies = next;
    else delete value.saveProficiencies;
    change(value);
  };
  const calculated = saveDetails.base + saveDetails.proficiency;
  const signedCalculated = (calculated >= 0 ? '+' : '') + calculated;
  const mod = saveDetails.base;
  const signedMod = (mod >= 0 ? '+' : '') + mod;
  const scoreInput = <NpcNumber label={label.long} min={1} max={30} value={score} disabled={disabled} className="npc-hex-input"
    onChange={value => change({ ...draft, abilities: { ...draft.abilities, [ability]: value ?? 0 } })} />;
  return <div className={`ability aux-config ${ability} npc-edit-ability${proficiency === true ? ' has-proficiency' : ''}`} data-save-proficiency={proficiencyState} data-save-source={save !== undefined ? "published" : "derived"} data-tidy-sheet-part="ability-container">
    <div className={`ability-bonus-container${proficiency === true ? ' proficient' : ''}`} data-tidy-sheet-part="ability-mod-container">
      <div className="button-borderless ability-roll-button">
        <span className="ability-abbr color-text-gold">{label.short}</span>
        <span className="ability-label-container">{swap ? scoreInput : <span className="value bonus font-data-xlarge color-text-default">{signedMod}</span>}</span>
      </div>
    </div>
    <div className={`ability-score-container${swap ? ' modifier-swapped' : ''}`}>
      <div className={`ability-score${swap ? ' modifier-swapped' : ''}`}>{swap ? <span className="font-label-large color-text-default">{signedMod}</span> : scoreInput}</div>
    </div>
    <div className="ability-save-container npc-edit-save">
      <TooltipButton type="button" className="button button-borderless button-icon-only proficiency npc-save-proficiency"
        data-proficiency={proficiencyState} aria-label={'Proficiência de salvaguarda de ' + label.long + ': ' + proficiencyLabel}
        title={proficiencyLabel + ' — clique para alternar; bônus publicado, quando informado, prevalece'} disabled={disabled} onClick={cycleProficiency}>
        <i className={proficiency === true ? 'fas fa-circle color-text-gold' : proficiency === false ? 'far fa-circle' : 'fas fa-circle-question color-text-lighter'} aria-hidden="true" />
      </TooltipButton>
      {save !== undefined && save >= 0 && <span className="modifier font-label-medium color-text-lightest">+</span>}
      <NpcNumber label={`Salvaguarda de ${label.long} (vazio = calculado)`} value={save} placeholder={signedCalculated} disabled={disabled} className="npc-hex-input" onChange={value => {
        const saves = { ...draft.saves };
        if (value === undefined) delete saves[ability]; else saves[ability] = value;
        change({ ...draft, saves });
      }} />
    </div>
  </div>;
}
