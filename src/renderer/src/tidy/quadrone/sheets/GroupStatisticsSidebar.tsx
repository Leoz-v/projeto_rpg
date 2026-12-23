import { type ReactNode, useState } from 'react';
import { eligibleGroupRollMembers, type GroupRollTarget } from './group-rolls';
import type { TidyGroupMember } from '../host-api';
import type { TidyTheme } from '../types';
import { ABILITIES, ABILITY_LABEL, SKILLS, SKILL_LABEL, signed } from '../labels';
import { TidyTooltip } from '../tooltips/TooltipPortal';
import { GroupAbilityTooltip, GroupSkillTooltip } from '../tooltips/QuadroneTooltips';
import { GroupTraitSections } from './GroupTraitSections';
import { groupExtremes, groupProficiencyClass, groupSkillValue, groupSkillVisible, groupStatisticMembers, knownNumber } from './group-statistics';

const skillOrder = [...SKILLS].sort((a, b) => SKILL_LABEL[a].localeCompare(SKILL_LABEL[b], 'pt-BR'));

function Measure({ value, modifier = false, kind }: { value?: number; modifier?: boolean; kind: 'skill' | 'ability' }) {
  const known = knownNumber(value);
  return <span className={kind + '-measure'}><span className="font-data-medium">{known === undefined ? '—' : modifier ? signed(known) : known}</span></span>;
}

function Legend({ labels, kind }: { labels: readonly string[]; kind: 'skill' | 'ability' }) {
  return <span className="modifier-label color-text-lightest font-default-medium">
    {labels.map(label => <span key={label} className={kind + '-measure-header'}>{label}</span>)}
  </span>;
}

function completeness(known: number, total: number) {
  return `Valores conhecidos: ${known}/${total} membros observáveis`;
}

/** GroupAbilities.svelte and GroupSkills.svelte at f4e01c7. No simulated rolls. */
export function GroupStatisticsSidebar({ members, emphasizedId, theme, onRoll, encounter = false, before }: {
  members: readonly TidyGroupMember[];
  emphasizedId?: string;
  theme: TidyTheme;
  onRoll?: (target: GroupRollTarget) => void;
  encounter?: boolean;
  before?: ReactNode;
}) {
  const [abilityView, setAbilityView] = useState<'abilities' | 'saves'>('abilities');
  const [expanded, setExpanded] = useState(false);
  const visible = groupStatisticMembers(members);
  const emphasized = visible.find(m => m.id === emphasizedId);
  const specific = emphasized !== undefined;
  const traitEmphasis = members.some(m => m.id === emphasizedId && m.canObserve !== false) ? emphasizedId : undefined;
  const saves = abilityView === 'saves';
  return <aside className="sidebar expanded" aria-label={encounter ? "Estatísticas do encontro" : "Estatísticas do grupo"}>
    {before}
    <div className="list traits">
      <GroupTraitSections members={members} emphasizedId={traitEmphasis} theme={theme} kinds={['languages', 'speeds', 'senses']} />
    <div className="skills card">
      <div className="use-ability-header flexrow">
        <button type="button" className="button button-borderless skill-expand-button" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>
          <i className="fa-solid fa-briefcase" aria-hidden="true" />
          <h3 className="font-label-medium">Perícias <i className={`fa-solid fa-angle-right${expanded ? ' expanded' : ''}`} aria-hidden="true" /></h3>
          <Legend kind="skill" labels={specific ? ['Mod.', 'Pass.'] : encounter ? ['Maior', 'Pass.'] : ['Maior', 'Menor']} />
        </button>
      </div>
      <ul className="skill-list unlist use-ability-list" data-tidy-sheet-part="skills-list">
        {skillOrder.map(key => {
          const entries = visible.map(member => ({ id: member.id, name: member.name, image: member.image, ...groupSkillValue(member, key) }));
          // Tidy's encounter allowlist is Insight and Perception when collapsed.
          if (encounter ? !expanded && key !== 'insight' && key !== 'perception' : !groupSkillVisible(entries, expanded)) return null;
          const individual = emphasized && groupSkillValue(emphasized, key);
          const range = groupExtremes(entries.map(entry => entry.total));
          const ability = specific ? individual?.ability : entries.find(entry => entry.ability !== undefined)?.ability;
          const consistentAbility = ability && (specific || entries.every(entry => entry.ability === undefined || entry.ability === ability)) ? ability : undefined;
          const target: GroupRollTarget = { kind: 'skill', skill: key };
          const canRoll = !!onRoll && eligibleGroupRollMembers(members, target).length > 0;
          return <li key={key} className={'skill-list-item' + groupProficiencyClass(individual?.proficient)} data-key={key} data-tidy-sheet-part="skill-container" data-tooltip-direction="RIGHT">
            <span className="skill-ability font-label-medium">{consistentAbility ? ABILITY_LABEL[consistentAbility].short : '—'}</span>
            <TidyTooltip theme={theme} content={<GroupSkillTooltip skillLabel={SKILL_LABEL[key]} members={entries} />}>
              {canRoll ? <button type="button" className="button button-borderless use-ability-roll-button skill" data-tidy-sheet-part="skill-roller" onClick={() => onRoll?.(target)}>{SKILL_LABEL[key]}</button> : <span tabIndex={0} className="button button-borderless use-ability-roll-button skill" title={completeness(range.known, range.total)}>{SKILL_LABEL[key]}</span>}
            </TidyTooltip>
            <Measure kind="skill" modifier value={specific ? individual?.total : range.high} />
            <Measure kind="skill" modifier={!specific && !encounter} value={specific ? individual?.passive : encounter ? groupExtremes(entries.map(entry => entry.passive)).high : range.low} />
          </li>;
        })}
      </ul>
    </div>
    {!encounter && <div className="abilities card">
      <div className="use-ability-header ability-view-header flexrow">
        <i className={`fa-solid color-icon-button ${saves ? 'fa-shield-heart' : 'fa-dice-d20'}`} aria-hidden="true" />
        <h3 className="font-label-medium ability-view-tabs">
          <button type="button" className="button button-borderless ability-view-tab" aria-pressed={!saves} onClick={() => setAbilityView('abilities')}>Atributos</button>
          <span className="color-text-lightest">/</span>
          <button type="button" className="button button-borderless ability-view-tab" aria-pressed={saves} onClick={() => setAbilityView('saves')}>Salvaguardas</button>
        </h3>
        <Legend kind="ability" labels={specific ? saves ? ['Salv.'] : ['Mod.', 'Valor'] : ['Maior', 'Menor']} />
      </div>
      <ul className="ability-list unlist use-ability-list" data-tidy-sheet-part="abilities-list">
        {ABILITIES.map(key => {
          const entries = visible.map(member => ({ id: member.id, name: member.name, image: member.image, ...member.abilities?.[key] }));
          const individual = emphasized?.abilities?.[key];
          const range = groupExtremes(entries.map(entry => saves ? entry.save : entry.mod));
          const target: GroupRollTarget = { kind: saves ? 'save' : 'ability', ability: key };
          const canRoll = !!onRoll && eligibleGroupRollMembers(members, target).length > 0;
          return <li key={key} className={'ability-list-item' + groupProficiencyClass(saves ? individual?.proficient : undefined)} data-key={key} data-tidy-sheet-part="ability-container" data-tooltip-direction="RIGHT">
            <TidyTooltip theme={theme} content={<GroupAbilityTooltip abilityLabel={ABILITY_LABEL[key].long} members={entries} />}>
              {canRoll ? <button type="button" className={`button button-borderless use-ability-roll-button ability${saves ? ' saving-throw' : ''}`} data-tidy-sheet-part={saves ? 'ability-save-roller' : 'ability-roller'} onClick={() => onRoll?.(target)}>{ABILITY_LABEL[key].long}</button> : <span tabIndex={0} className={`button button-borderless use-ability-roll-button ability${saves ? ' saving-throw' : ''}`} title={completeness(range.known, range.total)}>{ABILITY_LABEL[key].long}</span>}
            </TidyTooltip>
            <Measure kind="ability" modifier value={specific ? saves ? individual?.save : individual?.mod : range.high} />
            {(!specific || !saves) && <Measure kind="ability" modifier={!specific} value={specific ? individual?.score : range.low} />}
          </li>;
        })}
      </ul>
    </div>}
      <GroupTraitSections members={members} emphasizedId={traitEmphasis} theme={theme} kinds={encounter ? ['specials'] : ['specials', 'tools', 'masteries']} />
    </div>
  </aside>;
}
