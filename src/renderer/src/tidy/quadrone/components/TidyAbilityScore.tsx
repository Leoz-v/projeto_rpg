import { TooltipButton } from '../tooltips/TooltipButton';
import { useEffect, useId, useRef, useState } from 'react';
import type { Ability } from '../host-api';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { buildSkillRollContextMenu } from '../context-menu/builders';
import { useTidySetting } from '../settings/store';
import type { TidyAbilityEntry, TidyCharacterContext } from '../types';

interface Props {
  ctx: TidyCharacterContext;
  ability: TidyAbilityEntry;
  swap: boolean;
  inlineEditable: boolean;
  pending: boolean;
  sourceSnapshot: string;
  onScoreChanged: (ability: Ability, raw: string, snapshot: string) => Promise<void>;
  onOpenScoreEditor: () => void;
}

/** React adaptation of Quadrone character-parts/AbilityScore.svelte.
 * The displayed score is derived; the input edits the stored base score.
 */
export function TidyAbilityScore({
  ctx, ability, swap, inlineEditable, pending, sourceSnapshot, onScoreChanged, onOpenScoreEditor,
}: Props) {
  const { canEdit, unlocked, actions, setDetail } = ctx;
  const { openMenu } = useTidyContextMenu();
  const [menusEnabled] = useTidySetting('useContextMenu');
  const uniqueId = useId();
  const inputId = `ability-score-${ability.key}-${uniqueId}`;
  const sourceValue = ctx.character.baseScores?.scores[ability.key] ?? ability.score;
  const [draft, setDraft] = useState(String(sourceValue));
  const [editing, setEditing] = useState(false);
  const startedAt = useRef<string | null>(null);
  const editingScore = editing && inlineEditable && !pending;
  useEffect(() => {
    if (!inlineEditable || pending) {
      startedAt.current = null;
      setEditing(false);
    }
  }, [inlineEditable, pending]);
  const editorAvailable = canEdit && ctx.slots.abilityScoresEditor !== undefined;
  const invisible = editingScore ? ' invisible' : '';
  const scoreTitle = `${ability.label}: ${ability.score}`;
  const openScoreDetail = () => {
    if (unlocked && editorAvailable && !pending) onOpenScoreEditor();
    else setDetail({ title: ability.label, stat: ability.stat, signedTotal: false });
  };
  const rollTitle = `Rolar teste de ${ability.label} (clique direito para ver a conta)`;
  const roll = () => actions.rollAbility(ability.key);
  const scoreBadge = (
    <>
      <span className="ability-abbr color-text-gold">{ability.abbr}</span>
      <span className="ability-label-container">
        <span className="value bonus font-data-xlarge color-text-default" data-tidy-sheet-part="ability-value">{ability.score}</span>
      </span>
    </>
  );
  const scoreMiddle = (
    <>
      <span className="font-title-small color-text-default">{ability.score}</span>
      {ability.saveProficient && (
        <span className={`ability-proficiency-indicator${unlocked && canEdit ? ' config-button-visible' : ''}`} />
      )}
    </>
  );

  return (
    <div className={`ability aux-config ${ability.key}${ability.saveProficient ? ' has-proficiency' : ''}`}
      data-tidy-sheet-part="ability-container" aria-busy={pending}>
      <div className={`ability-bonus-container${ability.saveProficient ? ' proficient' : ''}`}
        data-tidy-sheet-part="ability-mod-container">
        {swap ? (
          inlineEditable ? (
            <label className="button-borderless ability-roll-button modifier-swapped"
              htmlFor={inputId} title={scoreTitle} data-tidy-sheet-part="ability-score">
              {scoreBadge}
            </label>
          ) : (
            <TooltipButton type="button" className="button-borderless ability-roll-button modifier-swapped"
              data-tidy-sheet-part="ability-score" title={scoreTitle} onClick={openScoreDetail}>
              {scoreBadge}
            </TooltipButton>
          )
        ) : (
          <TooltipButton type="button" className="button-borderless ability-roll-button"
            data-tidy-sheet-part="ability-roller" title={rollTitle} disabled={!canEdit} onClick={roll}
            onContextMenu={(e) => {
              e.preventDefault();
              const inspect = () => setDetail({ title: ability.label, stat: ability.stat, signedTotal: false });
              const manual = ctx.roller?.rollManual;
              if (!menusEnabled || !manual || !canEdit) { inspect(); return; }
              openMenu(e, buildSkillRollContextMenu({
                label: ability.label, canRoll: canEdit, onRollNormal: roll, onInspect: inspect,
                onRollManual: () => manual({ kind: 'ability', ability: ability.key }),
              }), ctx.theme);
            }}>
            <span className="ability-abbr color-text-gold">{ability.abbr}</span>
            <span className="ability-label-container">
              <span className="modifier font-label-xlarge color-text-lightest" data-tidy-sheet-part="ability-mod">{ability.mod.sign}</span>
              <span className="value bonus font-data-xlarge color-text-default" data-tidy-sheet-part="ability-value">{ability.mod.value}</span>
            </span>
          </TooltipButton>
        )}
        {inlineEditable && (
          <input id={inputId} type="text" inputMode="numeric"
            className={`ability-score-input uninput${editingScore ? ' editing-score' : ''}`}
            data-tidy-sheet-part="ability-score-input"
            aria-label={`Editar valor base de ${ability.label}`}
            title={`Valor base de ${ability.label}`}
            disabled={pending}
            value={editingScore ? draft : String(sourceValue)}
            onFocus={(e) => {
              startedAt.current = sourceSnapshot;
              setDraft(String(sourceValue));
              setEditing(true);
              e.currentTarget.select();
            }}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={(e) => {
              const snapshot = startedAt.current;
              startedAt.current = null;
              setEditing(false);
              if (snapshot !== null && inlineEditable && !pending) {
                void onScoreChanged(ability.key, e.currentTarget.value, snapshot);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                startedAt.current = null;
                e.currentTarget.blur();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }} />
        )}
        {editingScore && (
          <span className="editing-score-label font-label-medium color-text-default">Editar valor base</span>
        )}
      </div>
      <div className={`ability-score-container${swap ? ' modifier-swapped' : ''}`}>
        {swap ? (
          <TooltipButton type="button" className={`button-borderless ability-score modifier-swapped${invisible}`}
            data-tidy-sheet-part="ability-roller" title={rollTitle} disabled={!canEdit || editingScore}
            onClick={roll} onContextMenu={(e) => {
              e.preventDefault();
              const inspect = () => setDetail({ title: ability.label, stat: ability.stat, signedTotal: false });
              const manual = ctx.roller?.rollManual;
              if (!menusEnabled || !manual || !canEdit) { inspect(); return; }
              openMenu(e, buildSkillRollContextMenu({
                label: ability.label, canRoll: canEdit, onRollNormal: roll, onInspect: inspect,
                onRollManual: () => manual({ kind: 'ability', ability: ability.key }),
              }), ctx.theme);
            }}>
            <span className="modifier font-default-large color-text-lightest" data-tidy-sheet-part="ability-mod">{ability.mod.sign}</span>
            <span className="font-label-large color-text-default" data-tidy-sheet-part="ability-value">{ability.mod.value}</span>
            {ability.saveProficient && (
              <span className={`ability-proficiency-indicator${unlocked && canEdit ? ' config-button-visible' : ''}`} />
            )}
          </TooltipButton>
        ) : inlineEditable ? (
          <label className={`ability-score${invisible}`} htmlFor={inputId}
            title={scoreTitle} data-tidy-sheet-part="ability-score">
            {scoreMiddle}
          </label>
        ) : (
          <TooltipButton type="button" className="ability-score unbutton" title={scoreTitle}
            data-tidy-sheet-part="ability-score" onClick={openScoreDetail}>
            {scoreMiddle}
          </TooltipButton>
        )}
        {editorAvailable && (
          <TooltipButton type="button" aria-label={`Editar atributos (${ability.label})`}
            title="Abrir editor de atributos base"
            className={`button button-borderless button-icon-only button-config aux-config-target${invisible}${unlocked ? '' : ' hidden'}`}
            data-tidy-sheet-part="ability-configuration-control"
            disabled={pending || editingScore} onClick={onOpenScoreEditor}>
            <i className="fas fa-cog" />
          </TooltipButton>
        )}
      </div>
      <div className="ability-save-container">
        <TooltipButton type="button" aria-label={`Rolar salvaguarda de ${ability.label}`}
          title={`Rolar salvaguarda de ${ability.label} (clique direito para ver a conta)`}
          className={`button-borderless ability-save flexrow saving-throw${invisible}`}
          data-tidy-sheet-part="ability-save-roller" disabled={!canEdit || editingScore}
          onClick={() => actions.rollSave(ability.key)}
          onContextMenu={(e) => {
            e.preventDefault();
            setDetail({ title: `Salvaguarda de ${ability.label}`, stat: ability.saveStat, signedTotal: true });
          }}>
          <span className="modifier font-label-medium color-text-lightest">{ability.save.sign}</span>
          <span className="value save font-data-medium color-text-default">{ability.save.value}</span>
          <span className="icon"><i className="fas fa-shield-heart" /></span>
        </TooltipButton>
      </div>
    </div>
  );
}
