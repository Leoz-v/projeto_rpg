import { TooltipButton } from './tooltips/TooltipButton';
import { TidyTooltip } from './tooltips/TooltipPortal';
import { skillReference, toolReference, statReference } from './tooltips/character-reference';
import { bankedSource } from './settings/banked-inspiration';
import { CharacterIdentityRows } from './components/CharacterIdentityRows';
import { useTidySetting, useTidySettingsStore } from './settings/store';
import { FiligreeCard } from './components/FiligreeCard';
import { useTidyContextMenu } from './context-menu/FloatingContextMenu';
import { TidyMenuButton } from './context-menu/TidyMenuButton';
import { characterSkillMenu } from './context-menu/character-skill-menu';
import { characterToolMenu } from './context-menu/character-tool-menu';
import { characterToolRows } from './features/character-tools';
import { ToolCheckDialog } from './components/ToolCheckDialog';
import {
  ABILITY_LABEL,
  signed,
  conditionLabel,
  damageLabel,
  formatVisionSummary,
  nameOf,
  sizeLabel,
} from './labels';
import { useEffect, useState, type MouseEvent } from 'react';
import type { TidyCharacterContext, TidySkillEntry } from './types';
import { CharacterSidebarConfiguration, useCharacterSidebarTabs } from './components/CharacterSidebarTabs';
import { TidyTabs } from './components/TidyTabs';
import { CharacterFavorites } from './components/CharacterFavorites';
import { FavoriteAction } from './components/TidyItemTable';
import { ProficiencyIndicator, proficiencyValue } from './components/ProficiencyIndicator';
import { SkillConfiguration } from './components/SkillConfiguration';
import { ActorTraitListEntry, type TraitPill } from './components/ActorTraitListEntry';
import { TidyPersistentTab, tabPanelAttributes } from './components/TidyPersistentTab';

interface TidySidebarProps {
  ctx: TidyCharacterContext;
  expanded: boolean;
  onConfigureTraits?: () => void;
}

/** SkillsCard and ToolsCard use filigree on Attributes, but not in sidebar tabs. */
export function CharacterSkillsCards({ ctx, showFiligree = false, visible = true }: { ctx: TidyCharacterContext; showFiligree?: boolean; visible?: boolean }) {
  const [skillsExpanded] = useTidySetting('characterSkillsExpanded');
  const [skillReferences] = useTidySetting('referenceTooltipSkill');
  const [toolReferences] = useTidySetting('referenceTooltipTool');
  const [menusEnabled] = useTidySetting('useContextMenu');
  const store = useTidySettingsStore();
  const characterId = ctx.character.id;
  const readExpanded = (state: Record<string, boolean>) =>
    Object.hasOwn(state, characterId) ? state[characterId] !== false : true;
  const onlyProficient = !readExpanded(skillsExpanded);
  const toggleSkills = () => {
    const current = store.get('characterSkillsExpanded');
    store.set('characterSkillsExpanded', { ...current, [characterId]: !readExpanded(current) });
  };
  const { openMenu } = useTidyContextMenu();
  const { sheet, sheetView, canEdit, actions, setDetail, theme } = ctx;
  const { names } = sheetView;
  const tools = characterToolRows(sheet);
  const [configuredToolId, setConfiguredToolId] = useState<string | null>(null);
  const configuredTool = tools.find(tool => tool.id === configuredToolId)?.check;
  useEffect(() => {
    if (!visible || !canEdit || !configuredTool) setConfiguredToolId(null);
  }, [visible, canEdit, configuredTool]);
  const configurable = ctx.canEdit && ctx.unlocked && !!ctx.selectTab && (!!ctx.slots.buildPanel || (ctx.isGm && !!ctx.slots.adjustments));
  const visibleSkills = onlyProficient ? ctx.skills.filter(s => s.proficiency !== 'none') : ctx.skills;
  const inspectSkill = (skill: TidySkillEntry) => setDetail({ title: skill.label, stat: skill.stat, signedTotal: true });
  const skillMenu = (event: MouseEvent, skill: TidySkillEntry) => {
    if (!menusEnabled) { event.preventDefault(); inspectSkill(skill); return; }
    openMenu(event, characterSkillMenu({
      skill: skill.key, label: skill.label, canRoll: canEdit, roll: actions.rollSkill,
      rollWithMode: ctx.roller?.rollWithMode, rollManual: ctx.roller?.rollManual, inspect: () => inspectSkill(skill),
      isFavorite: ctx.favorites.has('skill:' + skill.key), toggleFavorite: () => ctx.toggleFavorite('skill:' + skill.key),
    }), theme);
  };
  const skillsContent = <>
    <div className="use-ability-header flexrow">
                <TooltipButton
                  type="button"
                  className="button button-borderless skill-expand-button"
                  aria-expanded={!onlyProficient}
                  title={onlyProficient ? 'Mostrar todas as perícias' : 'Mostrar só perícias proficientes'}
                  onClick={toggleSkills}
                >
                  <i className="fa-solid fa-briefcase" />
                  <h3 className="font-label-medium">
                    Perícias
                    <i className={`fa-solid fa-angle-right${onlyProficient ? '' : ' expanded'}`} />
                  </h3>
                  <span className="modifier-label color-text-lightest font-default-medium">Mod / Pass.</span>
                </TooltipButton>
              </div>

              {visibleSkills.length > 0 && <ul className="skill-list unlist use-ability-list" data-tidy-sheet-part="skills-list">
                {visibleSkills.map((skill) => {
                  return (
                    <li key={skill.key} className="skill-list-item aux-config" data-key={skill.key}
                      data-tidy-sheet-part="skill-container" data-tooltip-direction="RIGHT">
                      <ProficiencyIndicator value={proficiencyValue(skill.proficiency)} name={skill.label} />
                      <TidyMenuButton tooltip
                        className="button button-borderless skill-ability font-label-medium color-text-gold-emphasis"
                        aria-label={`Opções de ${skill.label}`}
                        title={`Opções de ${skill.label}`}
                        onClick={(e) => skillMenu(e, skill)}
                        onContextMenu={(e) => skillMenu(e, skill)}
                      >
                        {skill.abilityAbbr}
                      </TidyMenuButton>
                      <TooltipButton
                        type="button"
                        className="button button-borderless use-ability-roll-button"
                        data-tidy-sheet-part="skill-roller" data-action="roll" data-type="skill" data-key={skill.key} data-has-roll-modes=""
                        disabled={!canEdit}
                        aria-label={`Rolar ${skill.label}`}
                        referenceName={skill.label} referenceText={visible && skillReferences ? skillReference(skill, sheet.skills[skill.key]?.passive) : undefined}
                        title={`Rolar ${skill.label} (clique direito para ver a conta)`}
                        onClick={() => { if (canEdit) actions.rollSkill(skill.key); }}
                        onContextMenu={(e) => skillMenu(e, skill)}
                      >
                        {skill.label}
                      </TooltipButton>
                      <TooltipButton
                        type="button"
                        className="modifier button button-borderless"
                        title="Ver a conta"
                        onClick={() => inspectSkill(skill)}
                        onContextMenu={(e) => skillMenu(e, skill)}
                      >
                        <span className="color-text-lightest font-label-medium">{skill.modifier.sign}</span>
                        <span className="font-data-medium">{skill.modifier.value}</span>
                      </TooltipButton>
                      {configurable ? <SkillConfiguration ctx={ctx} skill={skill} visible={visible} /> : (
                        <TidyTooltip content={<span style={{ whiteSpace: "pre-line" }}>{`Passiva: ${skill.passive}${sheet.skills[skill.key]?.passive ? "\n" + statReference(sheet.skills[skill.key].passive) : ""}`}</span>} renderTrigger={trigger => <span {...trigger} className="passive color-text-lighter">{skill.passive}</span>} />
                      )}
                      {!menusEnabled && <FavoriteAction active={ctx.favorites.has('skill:' + skill.key)} toggle={() => ctx.toggleFavorite('skill:' + skill.key)} />}
                    </li>
                  );
                })}
              </ul>}
  </>;
  const toolsContent = <>
    <SkillConfiguration ctx={ctx} visible={visible} toolHeader={{ showFiligree }} />
                {tools.length > 0 ? <ul className="tool-list unlist use-ability-list">
                  {tools.map((tool) => {
                    const check = tool.check;
                    const label = check?.name ?? nameOf(tool.id, names);
                    const reference = toolReference(tool, sheetView.inventoryDetails, check);
                    const canRoll = visible && canEdit && !!check && !!ctx.roller;
                    const inspect = check ? () => setDetail({ title: label, stat: check, signedTotal: true }) : undefined;
                    const menu = (event: MouseEvent) => {
                      if (!menusEnabled) { event.preventDefault(); inspect?.(); return; }
                      openMenu(event, characterToolMenu({
                        toolId: tool.id, label, canRoll, roller: ctx.roller, inspect,
                        configure: check ? () => setConfiguredToolId(tool.id) : undefined,
                        isFavorite: ctx.favorites.has('tool:' + tool.id),
                        toggleFavorite: () => ctx.toggleFavorite('tool:' + tool.id),
                      }), theme);
                    };
                    return <TidyTooltip key={tool.id} disabled={!visible || !toolReferences} content={<section><h3>{label}</h3><p style={{ whiteSpace: 'pre-line' }}>{reference}</p></section>}
                      renderTrigger={trigger => <li {...trigger} className="aux-config" data-key={tool.id} data-tooltip-direction="RIGHT" tabIndex={visible && toolReferences ? 0 : undefined} aria-label={visible && toolReferences ? `${label}: ${reference}` : undefined}>
                      <ProficiencyIndicator value={proficiencyValue(tool.level)} name={label} />
                      <span className="skill-ability font-label-medium color-text-gold-emphasis" title={check ? ABILITY_LABEL[check.ability].long : 'Atributo de ferramenta não disponibilizado pelo Host'} onContextMenu={menu}>{check ? ABILITY_LABEL[check.ability].short : '—'}</span>
                      <button type="button" disabled={!canRoll} className="button button-borderless use-ability-roll-button" data-tidy-sheet-part="tool-roller"
                        title={canRoll ? `Rolar ${label} (clique direito para opções)` : 'Rolagem indisponível'}
                        onClick={() => { if (canRoll) ctx.roller?.roll({ kind: 'tool', toolId: tool.id }); }}
                        onContextMenu={menu}>{label}</button>
                      <span className="modifier color-text-lighter" title={check ? statReference(check) : 'Modificador desconhecido'} onContextMenu={menu}>{check ? signed(check.total) : '—'}</span>
                      <FavoriteAction active={ctx.favorites.has('tool:' + tool.id)} toggle={() => ctx.toggleFavorite('tool:' + tool.id)} />
                    </li>} />;
                  })}
                </ul> : <div className="tools-empty">Nenhuma ferramenta conhecida.</div>}
    {visible && canEdit && configuredTool && ctx.roller && <ToolCheckDialog key={configuredTool.toolId} tool={configuredTool} roller={ctx.roller} onClose={() => setConfiguredToolId(null)} />}
  </>;
  return <>
    {showFiligree ? <FiligreeCard className="skills card">{skillsContent}</FiligreeCard> : <div className="skills card">{skillsContent}</div>}
    {showFiligree ? <FiligreeCard className="tools card">{toolsContent}</FiligreeCard> : <div className="tools card">{toolsContent}</div>}
  </>;
}

export function CharacterTraitPills({ ctx, includeIdentity = false, visible = true, onConfigureTraits }: { ctx: TidyCharacterContext; includeIdentity?: boolean; visible?: boolean; onConfigureTraits?: () => void }) {
  const { sheet, sheetView } = ctx;
  const { names } = sheetView;
  const { defenses, proficiencies } = sheet;
  const visionLines = formatVisionSummary(sheet.vision);
  const inspiration = bankedSource(ctx.view.state.bankedInspiration, ctx.character, sheet.resources);
  const common = { ctx, visible, configButtonLocation: includeIdentity ? 'end' as const : 'label' as const };
  const labels = (values: readonly string[]): TraitPill[] => values.map(label => ({ label }));
  const sourceTitle = (sources?: readonly { name: string }[]) => sources?.map(source => source.name).join(' · ') || undefined;
  const defenseEntries = (values: readonly { damageType: string; sources?: readonly { name: string }[] }[]): TraitPill[] =>
    values.map(entry => ({ label: damageLabel(entry.damageType), key: entry.damageType, title: sourceTitle(entry.sources) }));
  return <div className="list traits">
            {includeIdentity && <CharacterIdentityRows ctx={ctx} />}
            <ActorTraitListEntry {...common} icon="fas fa-ruler-combined" label="Tamanho" config="size"
              entries={sheet.size ? [{ label: sizeLabel(sheet.size) }] : []} />
            <ActorTraitListEntry {...common} icon="fas fa-rabbit-running" label="Deslocamentos" config="movement" preferAdjustments
              entries={ctx.speeds.map(speed => ({
                key: speed.key, label: speed.label, value: speed.value, units: speed.units,
                onClick: speed.stat ? () => ctx.setDetail({ title: speed.label, stat: speed.stat!, signedTotal: false }) : undefined,
              }))} />
            <ActorTraitListEntry {...common} icon="fas fa-eye" label="Sentidos" config="senses" preferAdjustments
              entries={ctx.senses.map(sense => ({ key: sense.key, label: sense.label, value: sense.value, units: sense.units }))} />
            <ActorTraitListEntry {...common} icon="fas fa-shield-halved" label="Resistências" trait="dr" pillClass="positive" preferAdjustments
              entries={defenseEntries(defenses.resistances)} />
            <ActorTraitListEntry {...common} icon="fas fa-shield" label="Imunidades a dano" trait="di" pillClass="positive" preferAdjustments
              entries={defenseEntries(defenses.damageImmunities)} />
            <ActorTraitListEntry {...common} icon="fas fa-shield-virus" label="Imunidades a condições" trait="ci" pillClass="positive" preferAdjustments
              entries={defenses.conditionImmunities.map(entry => ({ key: entry.condition, label: conditionLabel(entry.condition), title: sourceTitle(entry.sources) }))} />
            <ActorTraitListEntry {...common} icon="fas fa-heart-crack" label="Vulnerabilidades" trait="dv" pillClass="negative" preferAdjustments
              entries={defenseEntries(defenses.vulnerabilities)} />
            {defenses.damageReductions !== undefined && <ActorTraitListEntry {...common}
              icon="fas fa-heart-circle-plus" label="Modificação de dano" trait="dm" preferAdjustments
              entries={defenses.damageReductions.map(entry => ({
                label: damageLabel(entry.damageType), sign: '−', value: entry.amount, title: entry.source?.name,
              }))} />}
            <ActorTraitListEntry {...common} icon="fas fa-shield-quartered" label="Armaduras" trait="armor"
              entries={labels(proficiencies.armor.map(id => nameOf(id, names)))} />
            <ActorTraitListEntry {...common} icon="fas fa-swords" label="Armas" trait="weapon"
              entries={labels(proficiencies.weapons.map(id => nameOf(id, names)))} />
            <ActorTraitListEntry {...common} icon="fas fa-comments" label="Idiomas" trait="languages"
              entries={labels(proficiencies.languages.map(id => nameOf(id, names)))} />
            {!includeIdentity && <ActorTraitListEntry {...common} icon="fa-solid fa-star" label="Traços especiais"
              onConfigure={onConfigureTraits} entries={inspiration ? [{ key: inspiration.id,
                label: 'Inspiração acumulada', value: inspiration.available + '/' + inspiration.max, title: inspiration.name }] : []} />}
            {/* Standalone host-only traits: preserve the original data after native groups. */}
            <ActorTraitListEntry {...common} icon="fas fa-eye" label="Visão" entries={labels(visionLines)} />
            <ActorTraitListEntry {...common} icon="fas fa-award" label="Maestrias" entries={labels(sheet.weaponMasteries.map(id => nameOf(id, names)))} />
            <ActorTraitListEntry {...common} icon="fas fa-star" label="Talentos" entries={labels(sheet.feats.map(f => f.source.name))} />
          </div>;
}

export function TidySidebar({ ctx, expanded, onConfigureTraits }: TidySidebarProps) {
  const { tabs, ids, selectedTabId, select, configure, snapshot } = useCharacterSidebarTabs(ctx.character.id);
  return (
    <div className={`sidebar flexcol${expanded ? ' expanded' : ''}`} data-tidy-sheet-part="sidebar-container" inert={!expanded}>
      <div className="sidebar-header" data-tidy-sheet-part="sidebar-header">
        <div className="flexrow">
          <TidyTabs tabs={tabs} selectedTabId={selectedTabId} onTabSelected={select}
            cssClass="sidebar-tab-strip button-group wrap" tabCssClass="button button-secondary button-toggle"
            showIcons={tabs.length < 3} label="Barra lateral" tabContext={ctx} />
          {ctx.canEdit && ctx.unlocked && <CharacterSidebarConfiguration ids={ids} snapshot={snapshot} onSave={configure} visible={expanded} />}
        </div>
      </div>

      {tabs.map(tab => (
        <TidyPersistentTab key={tab.id} active={selectedTabId === tab.id}>
          <div {...tabPanelAttributes(tab.id, selectedTabId === tab.id, `tidy-tab ${tab.id} sidebar-tab-contents flexcol`)} aria-label={tab.title}>
            {(tab.id === 'skills' || tab.id === 'skills-and-traits') && <CharacterSkillsCards ctx={ctx} visible={expanded && selectedTabId === tab.id} />}
            {(tab.id === 'traits' || tab.id === 'skills-and-traits') && <CharacterTraitPills ctx={ctx} visible={expanded && selectedTabId === tab.id} onConfigureTraits={onConfigureTraits} />}
            {tab.id === 'favorites' && <CharacterFavorites ctx={ctx} visible={expanded && selectedTabId === tab.id} />}
          </div>
        </TidyPersistentTab>
      ))}
    </div>
  );
}
