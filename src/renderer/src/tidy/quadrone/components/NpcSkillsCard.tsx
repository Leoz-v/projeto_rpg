import { findNpcRollPreview, NpcRollIndicator, npcRollTooltip, npcDisplayedModifier } from './NpcRollDetails';
import type { MouseEvent } from 'react';
import type { MonsterBlockView, NpcSkillEntry, Skill, DeclaredRollMode, NpcRollPreview } from '../host-api';
import type { TidyTheme } from '../types';
import { ABILITY_LABEL, SKILL_LABEL, SKILLS } from '../labels';
import { splitModifier } from '../adapter';
import { useTidySetting, useTidySettingsStore } from '../settings/store';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { buildSkillRollContextMenu } from '../context-menu/builders';

export function npcSkillRows(block: MonsterBlockView): readonly NpcSkillEntry[] {
  // Older hosts expose only published totals; do not invent missing values.
  const rows = block.skillEntries ?? SKILLS.flatMap(key => {
    const bonus = block.creature.skills?.[key];
    return bonus === undefined ? [] : [{ key, bonus, listed: true,
      ...(key === 'perception' ? { passive: block.creature.passivePerception } : {}) }];
  });
  return [...rows].sort((a, b) => SKILL_LABEL[a.key].localeCompare(SKILL_LABEL[b.key], 'pt-BR'));
}

/** NPC variant of SkillsCard.svelte, without filigree. Published totals do
 * not encode a proficiency multiplier; don't infer expertise from a bonus. */
export function NpcSkillsCard({ block, sheetId, theme, canRoll, onRoll, onRollWithMode, previews, onInspect }: {
  block: MonsterBlockView;
  sheetId: string;
  theme: TidyTheme;
  canRoll: boolean;
  onRoll: (key: Skill, bonus: number) => void;
  onRollWithMode?: (key: Skill, mode: DeclaredRollMode) => void;
  previews?: readonly NpcRollPreview[];
  onInspect?: (key: Skill) => void;
}) {
  const [preferences] = useTidySetting('npcSkillsExpanded');
  const [menusEnabled] = useTidySetting('useContextMenu');
  const store = useTidySettingsStore();
  const { openMenu } = useTidyContextMenu();
  const expanded = Object.hasOwn(preferences, sheetId) && preferences[sheetId] === true;
  const rows = npcSkillRows(block);
  const visible = expanded ? rows : rows.filter(row => row.listed);
  const toggle = () => {
    const current = store.get('npcSkillsExpanded');
    store.set('npcSkillsExpanded', { ...current, [sheetId]: !expanded });
  };
  return <div className="skills card">
    <div className="use-ability-header flexrow">
      <button type="button" className="button button-borderless skill-expand-button"
        aria-expanded={expanded} title={expanded ? 'Mostrar perícias publicadas' : 'Mostrar todas as perícias disponíveis'}
        onClick={toggle}>
        <i className="fa-solid fa-briefcase" aria-hidden="true" />
        <h3 className="font-label-medium">Perícias <i className={`fa-solid fa-angle-right${expanded ? ' expanded' : ''}`} aria-hidden="true" /></h3>
        <span className="modifier-label color-text-lightest font-default-medium">Mod / Pass.</span>
      </button>
    </div>
    {visible.length > 0 && <ul className="skill-list unlist use-ability-list" data-tidy-sheet-part="skills-list">
      {visible.map(row => {
        const label = SKILL_LABEL[row.key];
        const preview = findNpcRollPreview(previews, { kind: 'skill', skill: row.key });
        const modifier = splitModifier(npcDisplayedModifier(row.bonus, preview) ?? row.bonus);
        const roll = () => { if (canRoll) onRoll(row.key, row.bonus); };
        const menu = (event: MouseEvent) => {
          if (!menusEnabled || !canRoll) return;
          openMenu(event, buildSkillRollContextMenu({ label, canRoll, onRollNormal: roll,
            onRollAdvantage: onRollWithMode ? () => onRollWithMode(row.key, 'advantage') : undefined,
            onRollDisadvantage: onRollWithMode ? () => onRollWithMode(row.key, 'disadvantage') : undefined,
            onInspect: preview && onInspect ? () => onInspect(row.key) : undefined,
          }), theme);
        };
        return <li key={row.key} className="skill-list-item aux-config"
          data-key={row.key} data-tidy-sheet-part="skill-container" data-tooltip-direction="RIGHT">
          <span className="proficiency color-text-lighter" title={row.listed ? 'Bônus publicado; proficiência exata não informada' : 'Modificador base'} aria-hidden="true">—</span>
          <span className="skill-ability font-label-medium color-text-gold-emphasis" title="Atributo padrão">{row.ability ? ABILITY_LABEL[row.ability].short : '—'}</span>
          <button type="button" className="button button-borderless use-ability-roll-button"
            data-action="roll" data-type="skill" data-key={row.key} data-tidy-sheet-part="skill-roller" data-has-roll-modes={onRollWithMode ? "" : undefined}
            disabled={!canRoll} onClick={roll} onContextMenu={menu}
            title={npcRollTooltip(preview, onRollWithMode ? 'Rolar pelo Host com os efeitos atuais; modificador do bloco: ' + row.bonus : row.listed ? 'Rolar com bônus publicado do bloco' : 'Rolar com modificador base do atributo')}>{label} <NpcRollIndicator preview={preview} base={row.bonus} /></button>
          <span className="modifier" title={npcRollTooltip(preview, 'Modificador do bloco: ' + row.bonus)} onContextMenu={menu}>
            <span className="color-text-lightest font-label-medium">{modifier.sign}</span><span className="font-data-medium">{modifier.value}</span>
          </span>
          <span className="passive color-text-lighter" title={row.passive === undefined ? 'Passiva não publicada' : 'Passiva publicada'}>{row.passive ?? '—'}</span>
        </li>;
      })}
    </ul>}
    {expanded && !block.skillEntries && <p className="font-default-small color-text-lighter">O Host disponibiliza apenas as perícias publicadas.</p>}
  </div>;
}
