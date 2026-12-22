import { findNpcRollPreview, NpcRollIndicator, npcRollTooltip, npcDisplayedModifier } from './NpcRollDetails';
import { useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import { SKILL_ABILITY, type Creature } from 'rules-engine/schemas';
import { abilityModifier } from 'rules-engine/math';
import { NpcNumber, type NpcDraftChange } from './NpcDefinitionFields';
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

export function npcDraftSkillRows(draft: Creature): NpcSkillEntry[] {
  return SKILLS.map(key => ({
    key, ability: SKILL_ABILITY[key],
    bonus: draft.skills[key] ?? abilityModifier(draft.abilities[SKILL_ABILITY[key]]),
    listed: draft.skills[key] !== undefined,
    ...(key === 'perception' ? { passive: draft.passivePerception } : {}),
  })).sort((a, b) => SKILL_LABEL[a.key].localeCompare(SKILL_LABEL[b.key], 'pt-BR'));
}

/** NPC variant of SkillsCard.svelte, without filigree. Published totals do
 * not encode a proficiency multiplier; don't infer expertise from a bonus. */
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
          <span className="proficiency color-text-lighter" title={row.listed ? 'Bônus publicado; proficiência exata não informada' : 'Modificador base'} aria-hidden="true">—</span>
          <span className="skill-ability font-label-medium color-text-gold-emphasis" title="Atributo padrão">{row.ability ? ABILITY_LABEL[row.ability].short : '—'}</span>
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
          <small>Vazio usa o modificador de {ABILITY_LABEL[SKILL_ABILITY[selectedRow.key]].long}. Não infere proficiência.</small>
          <label>Bônus total publicado<NpcNumber label="Bônus total publicado" value={draft.value.skills[selectedRow.key]}
            placeholder={String(abilityModifier(draft.value.abilities[SKILL_ABILITY[selectedRow.key]]))} onChange={setBonus} /></label>
          {selectedRow.key === 'perception' && <label>Percepção passiva<NpcNumber label="Percepção passiva" min={0}
            value={draft.value.passivePerception} onChange={value => draft.change({ ...draft.value, passivePerception: value ?? -1 })} /></label>}
        </div>
        <div className="flexrow"><button type="button" className="button" onClick={() => setBonus(undefined)}>Usar atributo</button>
          <button type="button" className="button button-primary" onClick={close}>Concluir</button></div>
      </>}
    </dialog>}
    {!editing && expanded && !block.skillEntries && <p className="font-default-small color-text-lighter">O Host disponibiliza apenas as perícias publicadas.</p>}
  </div>;
}
