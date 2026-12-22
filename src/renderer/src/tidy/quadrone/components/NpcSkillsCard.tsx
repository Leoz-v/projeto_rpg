import { findNpcRollPreview, NpcRollIndicator, npcRollTooltip, npcDisplayedModifier } from './NpcRollDetails';
import { useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import { SKILL_ABILITY, ABILITIES, type Creature } from 'rules-engine/schemas';
import { monsterSkillBreakdown } from 'rules-engine/math';
import { NpcNumber, type NpcDraftChange } from './NpcDefinitionFields';
import type { Ability, MonsterBlockView, NpcSkillEntry, Skill, DeclaredRollMode, NpcRollPreview } from '../host-api';
import type { TidyTheme } from '../types';
import { ABILITY_LABEL, SKILL_LABEL, SKILLS } from '../labels';
import { splitModifier } from '../adapter';
import { useTidySetting, useTidySettingsStore } from '../settings/store';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { buildSkillRollContextMenu } from '../context-menu/builders';

export function npcSkillRows(block: MonsterBlockView): readonly NpcSkillEntry[] {
  // Older hosts expose only published totals; do not invent missing values.
  const rows = block.skillEntries ?? SKILLS.flatMap(key => {
    const row = npcSkillRow(block.creature, key);
    return row.listed ? [row] : [];
  });
  return [...rows].sort((a, b) => SKILL_LABEL[a.key].localeCompare(SKILL_LABEL[b.key], 'pt-BR'));
}

function npcSkillRow(creature: MonsterBlockView['creature'], key: Skill): NpcSkillEntry {
  const details = monsterSkillBreakdown(creature, key);
  return {
    key, ability: details.ability, bonus: details.total, listed: details.listed,
    ...(details.declared === undefined ? {} : { proficiency: details.declared }),
    ...(key === 'perception' ? { passive: creature.passivePerception } : {}),
  };
}

export function npcDraftSkillRows(draft: Creature): NpcSkillEntry[] {
  return SKILLS.map(key => npcSkillRow(draft, key))
    .sort((a, b) => SKILL_LABEL[a.key].localeCompare(SKILL_LABEL[b.key], 'pt-BR'));
}

const training = {
  unknown: { icon: 'fa-solid fa-question', label: 'Não informada' },
  0: { icon: 'fa-regular fa-circle', label: 'Sem proficiência' },
  0.5: { icon: 'fa-solid fa-circle-half-stroke', label: 'Meia proficiência' },
  1: { icon: 'fa-solid fa-circle', label: 'Proficiente' },
  2: { icon: 'fa-solid fa-star', label: 'Especialização' },
} as const;

/** NPC variant of SkillsCard.svelte, without filigree. Published totals do
 * do not encode proficiency; only display explicit training. */
export function NpcSkillsCard({ block, sheetId, theme, canRoll, onRoll, onRollWithMode, previews, onInspect, draft }: {
  block: MonsterBlockView;
  draft?: { value: Creature; change: NpcDraftChange; disabled: boolean; visible: boolean };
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
  const [selected, setSelected] = useState<Skill>();
  const dialog = useRef<HTMLDialogElement>(null);
  const expandButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const editing = !!draft;
  const editable = !!draft && !draft.disabled && draft.visible;
  const close = () => {
    dialog.current?.close();
    setSelected(undefined);
  };
  useEffect(() => {
    const node = dialog.current;
    if (!editable) {
      if (node?.open) node.close();
      if (selected !== undefined) setSelected(undefined);
    } else if (selected && node && !node.open) node.showModal();
    else if (!selected && node?.open) node.close();
  }, [editable, selected]);
  useEffect(() => {
    const node = dialog.current;
    return () => { node?.close(); };
  }, []);
  const rows = draft ? npcDraftSkillRows(draft.value) : npcSkillRows(block);
  const visible = expanded ? rows : rows.filter(row => row.listed || (editing && row.key === selected));
  const selectedRow = rows.find(row => row.key === selected);
  const setBonus = (value: number | undefined) => {
    if (!draft || !editable || !selected) return;
    const skills = { ...draft.value.skills };
    if (value === undefined) delete skills[selected]; else skills[selected] = value;
    draft.change({ ...draft.value, skills });
  };
  const setTraining = (key: Skill, value: NpcSkillEntry['proficiency']) => {
    if (!draft || !editable) return;
    const skillProficiencies = { ...draft.value.skillProficiencies };
    if (value === undefined) delete skillProficiencies[key]; else skillProficiencies[key] = value;
    const next = { ...draft.value };
    if (Object.keys(skillProficiencies).length) next.skillProficiencies = skillProficiencies;
    else delete next.skillProficiencies;
    draft.change(next);
  };
  const setAbility = (key: Skill, value: Ability) => {
    if (!draft || !editable) return;
    const skillAbilities = { ...draft.value.skillAbilities };
    if (value === SKILL_ABILITY[key]) delete skillAbilities[key]; else skillAbilities[key] = value;
    const next = { ...draft.value };
    if (Object.keys(skillAbilities).length) next.skillAbilities = skillAbilities;
    else delete next.skillAbilities;
    draft.change(next);
  };
  const toggle = () => {
    const current = store.get('npcSkillsExpanded');
    store.set('npcSkillsExpanded', { ...current, [sheetId]: !expanded });
  };
  return <div className="skills card">
    <div className="use-ability-header flexrow">
      <button type="button" ref={expandButton} className="button button-borderless skill-expand-button"
        aria-expanded={expanded} title={expanded ? 'Mostrar perícias publicadas' : 'Mostrar todas as perícias disponíveis'}
        onClick={toggle}>
        <i className="fa-solid fa-briefcase" aria-hidden="true" />
        <h3 className="font-label-medium">Perícias <i className={`fa-solid fa-angle-right${expanded ? ' expanded' : ''}`} aria-hidden="true" /></h3>
        <span className="modifier-label color-text-lightest font-default-medium">{editing ? "Mod / Edit." : "Mod / Pass."}</span>
      </button>
    </div>
    {visible.length > 0 && <ul className="skill-list unlist use-ability-list" data-tidy-sheet-part="skills-list">
      {visible.map(row => {
        const label = SKILL_LABEL[row.key];
        const trainingState = training[row.proficiency ?? 'unknown'];
        const nextTraining = row.proficiency === undefined ? 0 : row.proficiency === 0 ? 0.5 : row.proficiency === 0.5 ? 1 : row.proficiency === 1 ? 2 : undefined;
        const preview = editing ? undefined : findNpcRollPreview(previews, { kind: 'skill', skill: row.key });
        const modifier = splitModifier(npcDisplayedModifier(row.bonus, preview) ?? row.bonus);
        const roll = () => { if (canRoll) onRoll(row.key, row.bonus); };
        const menu = (event: MouseEvent) => {
          if (editing || !menusEnabled || !canRoll) return;
          openMenu(event, buildSkillRollContextMenu({ label, canRoll, onRollNormal: roll,
            onRollAdvantage: onRollWithMode ? () => onRollWithMode(row.key, 'advantage') : undefined,
            onRollDisadvantage: onRollWithMode ? () => onRollWithMode(row.key, 'disadvantage') : undefined,
            onInspect: preview && onInspect ? () => onInspect(row.key) : undefined,
          }), theme);
        };
        return <li key={row.key} className="skill-list-item aux-config"
          data-key={row.key} data-tidy-sheet-part="skill-container" data-tooltip-direction="RIGHT">
          {editing ? <button type="button" className="button button-borderless button-icon-only proficiency"
            disabled={!editable} aria-label={label + ': ' + trainingState.label} title={trainingState.label + ' — alterar proficiência'}
            data-proficiency={row.proficiency ?? 'unknown'} onClick={() => setTraining(row.key, nextTraining)}><i className={trainingState.icon} aria-hidden="true" /></button>
            : <span className="proficiency color-text-lighter" data-proficiency={row.proficiency ?? 'unknown'}
              title={trainingState.label} role="img" aria-label={label + ': ' + trainingState.label}><i className={trainingState.icon} aria-hidden="true" /></span>}
          <span className="skill-ability font-label-medium color-text-gold-emphasis" title="Atributo da perícia">{row.ability ? ABILITY_LABEL[row.ability].short : '-'}</span>
          {editing ? <span className="use-ability-roll-button">{label}</span> : <button type="button" className="button button-borderless use-ability-roll-button"
            data-action="roll" data-type="skill" data-key={row.key} data-tidy-sheet-part="skill-roller" data-has-roll-modes={onRollWithMode ? "" : undefined}
            disabled={!canRoll} onClick={roll} onContextMenu={menu}
            title={npcRollTooltip(preview, onRollWithMode ? 'Rolar pelo Host com os efeitos atuais; modificador do bloco: ' + row.bonus : row.listed ? 'Rolar com bônus publicado do bloco' : 'Rolar com modificador base do atributo')}>{label} <NpcRollIndicator preview={preview} base={row.bonus} /></button>}
          <span className="modifier" title={npcRollTooltip(preview, 'Modificador do bloco: ' + row.bonus)} onContextMenu={menu}>
            <span className="color-text-lightest font-label-medium">{modifier.sign}</span><span className="font-data-medium">{modifier.value}</span>
          </span>
          {editing ? <button type="button" className="button button-icon-only button-borderless passive npc-skill-config"
            aria-label={'Configurar ' + label} title={'Configurar ' + label} aria-haspopup="dialog" disabled={!editable}
            onClick={() => setSelected(row.key)}><i className="fa-solid fa-gear" aria-hidden="true" /></button> : <span className="passive color-text-lighter" title={row.passive === undefined ? 'Passiva não publicada' : 'Passiva publicada'}>{row.passive ?? '—'}</span>}
        </li>;
      })}
    </ul>}
    {editing && visible.length === 0 && <p className="font-default-small color-text-lighter">Expanda para configurar as perícias.</p>}
    {draft && <dialog ref={dialog} className="tidy-sidebar-config npc-trait-config" aria-labelledby={titleId}
      onClose={() => { setSelected(undefined); if (selectedRow && !expanded && !selectedRow.listed) expandButton.current?.focus(); }}
      onCancel={event => { event.preventDefault(); event.stopPropagation(); close(); }}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } }}>
      {selectedRow && editable && <><h2 id={titleId}>Configurar {SKILL_LABEL[selectedRow.key]}</h2>
        <div className="npc-edit-fields">
          <label>Atributo da perícia<select aria-label="Atributo da perícia" value={selectedRow.ability ?? SKILL_ABILITY[selectedRow.key]}
            onChange={event => setAbility(selectedRow.key, event.target.value as Ability)}>{ABILITIES.map(ability => <option key={ability} value={ability}>{ABILITY_LABEL[ability].long}</option>)}</select></label>
          <label>Proficiência<select aria-label="Proficiência da perícia" value={selectedRow.proficiency === undefined ? 'unknown' : String(selectedRow.proficiency)}
            onChange={event => { const value = event.target.value; setTraining(selectedRow.key, value === 'unknown' ? undefined : value === '0' ? 0 : value === '0.5' ? 0.5 : value === '1' ? 1 : 2); }}>
            <option value="unknown">Não informada</option><option value="0">Sem proficiência</option><option value="0.5">Meia proficiência</option><option value="1">Proficiente</option><option value="2">Especialização</option></select></label>
          <small>Sem total publicado, o motor calcula atributo + proficiência declarada. Um total publicado tem prioridade.</small>
          <label>Bônus total publicado<NpcNumber label="Bônus total publicado" value={draft.value.skills[selectedRow.key]}
            placeholder={String(monsterSkillBreakdown({ ...draft.value, skills: {} }, selectedRow.key).total)} onChange={setBonus} /></label>
          {selectedRow.key === 'perception' && <label>Percepção passiva<NpcNumber label="Percepção passiva" min={0}
            value={draft.value.passivePerception} onChange={value => draft.change({ ...draft.value, passivePerception: value ?? -1 })} /></label>}
        </div>
        <div className="flexrow"><button type="button" className="button" onClick={() => setBonus(undefined)}>Usar cálculo</button>
          <button type="button" className="button button-primary" onClick={close}>Concluir</button></div>
      </>}
    </dialog>}
    {!editing && expanded && !block.skillEntries && <p className="font-default-small color-text-lighter">O Host disponibiliza apenas as perícias publicadas.</p>}
  </div>;
}
