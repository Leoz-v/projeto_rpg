import type { MouseEvent } from 'react';
import { NpcRollIndicator, npcRollTooltip, npcDisplayedModifier } from './NpcRollDetails';
import type { Ability, NpcRollPreview } from '../host-api';
import { ABILITY_LABEL } from '../labels';
import { splitModifier } from '../adapter';
import { useTidySetting } from '../settings/store';

/** Read-only source data variant of AbilityScore.svelte. The caller supplies
 * only supported rolls. No score edit, inferred proficiency or fake save. */
export function SecondaryAbilityScore({ ability, score, save, proficient = false, saveMetadata, onCheck, onSave, onCheckMenu, onSaveMenu, contextual = false, checkPreview, savePreview }: {
  ability: Ability;
  score?: number;
  save?: number;
  proficient?: boolean;
  saveMetadata?: { declared: boolean | undefined; published: boolean };
  onCheck?: () => void;
  onSave?: () => void;
  onCheckMenu?: (event: MouseEvent<HTMLButtonElement>) => void;
  onSaveMenu?: (event: MouseEvent<HTMLButtonElement>) => void;
  contextual?: boolean;
  checkPreview?: NpcRollPreview;
  savePreview?: NpcRollPreview;
}) {
  const [swap] = useTidySetting('swapAbilityScoreAndBonus');
  const label = ABILITY_LABEL[ability].long;
  const baseMod = score === undefined ? undefined : Math.floor((score - 10) / 2);
  const checkValue = npcDisplayedModifier(baseMod, contextual ? checkPreview : undefined);
  const saveValue = npcDisplayedModifier(save, contextual ? savePreview : undefined);
  const mod = checkValue === undefined ? undefined : splitModifier(checkValue);
  const saveParts = saveValue === undefined ? undefined : splitModifier(saveValue);
  const checkTitle = `Teste de ${label} — ${contextual ? 'rolagem contextual pelo Host; modificador do bloco: ' + (baseMod ?? '—') : 'modificador do bloco'}`;
  const source = saveMetadata ? (saveMetadata.published ? 'Bônus publicado do bloco' : 'Bônus calculado do bloco') +
    '; ' + (saveMetadata.declared === true ? 'Proficiente' : saveMetadata.declared === false ? 'Sem proficiência declarada' : 'Proficiência não informada') : 'modificador do bloco';
  const saveTitle = save === undefined ? `Salvaguarda de ${label}: não disponibilizada pelo Host`
    : `Salvaguarda de ${label} — ${source}: ${save >= 0 ? '+' : ''}${save}${contextual ? '; rolagem contextual pelo Host' : ''}`;
  const indicator = proficient ? <span className="ability-proficiency-indicator" /> : null;
  return <div className={`ability aux-config ${ability}${proficient ? ' has-proficiency' : ''}`} data-tidy-sheet-part="ability-container" data-save-proficiency={saveMetadata ? saveMetadata.declared === undefined ? 'unknown' : saveMetadata.declared ? 'proficient' : 'none' : undefined}
    data-save-source={saveMetadata ? saveMetadata.published ? 'published' : 'derived' : undefined}>
    <div className={`ability-bonus-container${proficient ? ' proficient' : ''}`} data-tidy-sheet-part="ability-mod-container">
      {swap ? <div className="button-borderless ability-roll-button modifier-swapped" data-tidy-sheet-part="ability-score" title={label}>
        <span className="ability-abbr color-text-gold">{ABILITY_LABEL[ability].short}</span>
        <span className="ability-label-container"><span className="value bonus font-data-xlarge color-text-default" data-tidy-sheet-part="ability-value">{score ?? '—'}</span></span>
      </div> : <button type="button" className="button-borderless ability-roll-button"
        data-action="roll" data-type="ability" data-ability={ability} data-tidy-sheet-part="ability-roller"
        disabled={!onCheck || !mod} title={npcRollTooltip(checkPreview, checkTitle)} onClick={onCheck} onContextMenu={onCheckMenu}>
        <span className="ability-abbr color-text-gold">{ABILITY_LABEL[ability].short}</span>
        <span className="ability-label-container">
          <span className="modifier font-label-xlarge color-text-lightest" data-tidy-sheet-part="ability-mod">{mod?.sign}</span>
          <span className="value bonus font-data-xlarge color-text-default" data-tidy-sheet-part="ability-value">{mod?.value ?? '—'}</span>
          <NpcRollIndicator preview={checkPreview} base={score === undefined ? undefined : Math.floor((score - 10) / 2)} />
        </span>
      </button>}
    </div>
    <div className={`ability-score-container${swap ? ' modifier-swapped' : ''}`}>
      {swap ? <button type="button" className="button-borderless ability-score modifier-swapped"
        data-action="roll" data-type="ability" data-ability={ability} data-tidy-sheet-part="ability-roller"
        title={npcRollTooltip(checkPreview, checkTitle)} disabled={!onCheck || !mod} onClick={onCheck} onContextMenu={onCheckMenu}>
        <span className="modifier font-default-large color-text-lightest" data-tidy-sheet-part="ability-mod">{mod?.sign}</span>
        <span className="font-label-large color-text-default" data-tidy-sheet-part="ability-value">{mod?.value ?? '—'}</span>{indicator}<NpcRollIndicator preview={checkPreview} base={score === undefined ? undefined : Math.floor((score - 10) / 2)} />
      </button> : <div className="ability-score" data-tidy-sheet-part="ability-score" title={label}>
        <span className="font-title-small color-text-default">{score ?? '—'}</span>{indicator}
      </div>}
    </div>
    <div className="ability-save-container">
      <button type="button" className="button-borderless ability-save flexrow saving-throw"
        data-action="roll" data-type="ability" data-ability={ability} data-tidy-sheet-part="ability-save-roller"
        title={npcRollTooltip(savePreview, saveTitle)} aria-label={npcRollTooltip(savePreview, saveTitle)} disabled={!onSave || !saveParts} onClick={onSave} onContextMenu={onSaveMenu}>
        <span className="modifier font-label-medium color-text-lightest">{saveParts?.sign}</span>
        <span className="value save font-data-medium color-text-default">{saveParts?.value ?? '—'}</span>
        <NpcRollIndicator preview={savePreview} base={save} />
        <span className="icon"><i className="fas fa-shield-heart" aria-hidden="true" /></span>
      </button>
    </div>
  </div>;
}
