import type { TidyGroupMember, TidyGroupTraitKind } from '../host-api';
import type { TidyTheme } from '../types';
import { TidyTooltip } from '../tooltips/TooltipPortal';
import { GroupTraitTooltip, GroupToolTooltip } from '../tooltips/QuadroneTooltips';
import { groupTraits, groupTraitPresentation } from './group-traits';
import { knownNumber } from './group-statistics';

const sectionInfo: Record<TidyGroupTraitKind, { label: string; icon: string; pill: string }> = {
  languages: { label: 'Idiomas', icon: 'fa-comments', pill: 'trait-language' },
  speeds: { label: 'Deslocamento', icon: 'fa-rabbit-running', pill: 'trait-speed' },
  senses: { label: 'Sentidos', icon: 'fa-eye', pill: 'trait-sense' },
  specials: { label: 'Especiais', icon: 'fa-star-sharp', pill: 'trait-special' },
  tools: { label: 'Ferramentas', icon: 'fa-hammer-brush', pill: 'trait-tool' },
  masteries: { label: 'Maestrias', icon: 'fa-circle-star', pill: 'trait-mastery' },
};

/** Native GroupTraitPill and MembersTabSidebar structure at upstream f4e01c7. */
export function GroupTraitSections({ members, emphasizedId, theme, kinds }: {
  members: readonly TidyGroupMember[];
  emphasizedId?: string;
  theme: TidyTheme;
  kinds: readonly TidyGroupTraitKind[];
}) {
  return <>{kinds.map(kind => {
    const traits = groupTraits(members, kind);
    if (!traits.length) return null;
    const info = sectionInfo[kind];
    return <div key={kind} className={'list-entry traits-' + kind}>
      <div className="list-label flexrow"><h4 className="font-weight-label"><i className={'fa-solid ' + info.icon} aria-hidden="true" /> {info.label}</h4></div>
      <div className="list-content"><div className="list-values"><ul className="pills">
        {traits.map(group => {
          const pill = groupTraitPresentation(group, emphasizedId);
          const entries = group.members.map(({ member, trait }) => ({
            id: member.id, name: member.name, image: member.image,
            value: knownNumber(trait.value)?.toString(), units: trait.units,
            modifier: knownNumber(trait.modifier), level: trait.proficiency,
          }));
          const tooltip = kind === 'tools'
            ? <GroupToolTooltip toolLabel={group.label} members={entries} />
            : <GroupTraitTooltip traitLabel={group.label} members={entries} />;
          return <li key={group.key} className={['pill pill-medium', info.pill, pill.emphasized ? 'emphasized theme-dark' : '', pill.diminished ? 'diminished' : ''].filter(Boolean).join(' ')}>
            <TidyTooltip theme={theme} content={tooltip}>
              <span tabIndex={0} className="label font-label-medium">{pill.label}{kind === 'languages' && group.members.length > 1 ? ' ' + group.members.length : ''}</span>
              {pill.value !== undefined && <>{' '}<span><span className="value font-data-medium">{pill.value}</span>{pill.units && <>{' '}<span className="units font-default-medium color-text-lighter">{pill.units}</span></>}</span></>}
            </TidyTooltip>
          </li>;
        })}
      </ul></div></div>
    </div>;
  })}</>;
}
