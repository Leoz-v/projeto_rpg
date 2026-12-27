import { useState, useEffect, useLayoutEffect, useRef, type MouseEvent } from 'react';
import { ABILITIES, type Ability, type Creature } from 'rules-engine/schemas';
import type { MonsterSpellEntry } from '../host-api';
import { ABILITY_LABEL, humanizeId } from '../labels';
import { ItemsActionBar, TidyItemRow, TidyItemTable, matchesItem, useItemTableControls, type ItemColumn } from './TidyItemTable';
import { createPortal } from 'react-dom';
import { NpcSpellReferenceWindow } from './NpcSpellReferenceWindow';
import { npcSpellRows } from './NpcStatblockTables';
import { SectionAssignmentPicker } from './SectionAssignmentAction';
import { TableOptions } from './TableOptions';
import type { ItemTableControls } from './TidyItemTable';
import type { ProjetoRpgTidyApi } from '../ProjetoRpgTidyApi';
import { NpcSpellArtwork } from './NpcSpellArtwork';
import { SPELL_COLUMNS, SpellCellValue } from '../tabs/SpellbookTab';
import { npcSpellRoll, npcSpellTime } from './npc-spell-presentation';
import { NpcSpellCatalog, type LoadNpcSpellCatalog, type NpcSpellCatalogEntry } from './NpcSpellCatalog';
import { TooltipButton } from '../tooltips/TooltipButton';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { buildItemContextMenu } from '../context-menu/builders';
import type { TidyTheme } from '../types';
import { confirmThen } from '../../../store/confirm';
import { useTabPanelActive } from './TidyPersistentTab';

type Action = Creature['actions'][number];
type Casting = Extract<Action, { kind: 'spellcasting' }>;
type Named = Extract<Action, { kind: 'text' }>;
type Source = Casting | (Named & { casts: NonNullable<Named['casts']> });
type SpellRow = { sourceId: string; spellId: string; level?: number; name: string; base?: Casting['spells'][number]; choice?: NonNullable<Named['casts']>['spells'][number] };
const isSource = (action: Action): action is Source => action.kind === 'spellcasting' || (action.kind === 'text' && action.casts !== undefined);
const spellsOf = (source: Source) => source.kind === 'spellcasting' ? source.spells : source.casts.spells;
const columns: readonly ItemColumn[] = [
  { key: 'level', label: 'Círculo', widthRems: 4.5, priority: 9 },
  { key: 'uses', label: 'Usos', widthRems: 5.25, priority: 8 },
  ...SPELL_COLUMNS.filter(column => column.key !== 'roll'),
];
const newId = () => 'spellcasting_' + crypto.randomUUID().replaceAll('-', '');

export interface NpcSpellEditRequest { sourceId: string; spellId: string; command: 'edit' | 'duplicate' | 'remove' }

export function NpcSpellbookEditor({ draft, change, sheetId, entries, load, theme, disabled, initialRequest, playControls, api, onShare }: {
  draft: Creature; change: (next: Creature) => void; sheetId: string; entries: readonly MonsterSpellEntry[];
  load: LoadNpcSpellCatalog; theme: TidyTheme; disabled: boolean;
  initialRequest?: NpcSpellEditRequest | null; playControls: ItemTableControls; api: ProjetoRpgTidyApi;
  onShare?: (entry: MonsterSpellEntry) => void;
}) {
  const active = useTabPanelActive();
  const available = active && !disabled;
  const latestAvailability = useRef(available);
  useLayoutEffect(() => {
    latestAvailability.current = available;
    return () => { latestAvailability.current = false; };
  }, [available]);
  const [catalog, setCatalog] = useState<{ sourceId: string; level: number }>();
  const [known, setKnown] = useState<Record<string, NpcSpellCatalogEntry>>({});
  const [editing, setEditing] = useState<string | undefined>(() => initialRequest ? initialRequest.sourceId + ':' + initialRequest.spellId : '');
  const initialHandled = useRef(false);
  const [viewed, setViewed] = useState<MonsterSpellEntry>();
  const [section, setSection] = useState<{ id: string; name: string }>();
  const [configOpen, setConfigOpen] = useState(false);
  if (configOpen && (!available || !playControls.canConfigure)) setConfigOpen(false);
  const [error, setError] = useState<string>();
  const [footerSource, setFooterSource] = useState<string>();
  const [newAbility, setNewAbility] = useState<Ability | ''>('');
  const controls = useItemTableControls(sheetId, 'spellbook-edit', 'npc', false);
  const { openMenu } = useTidyContextMenu();
  if (!available) {
    if (catalog) setCatalog(undefined);
    if (viewed) setViewed(undefined);
    if (section) setSection(undefined);
    if (editing) setEditing(undefined);
  }
  const sources = draft.actions.filter(isSource);
  const updateSource = (id: string, update: (source: Source) => Action | undefined) => {
    if (!latestAvailability.current) return;
    change({ ...draft, actions: draft.actions.flatMap(action => {
      if (action.id !== id || !isSource(action)) return [action];
      const next = update(action);
      return next ? [next] : [];
    }) });
  };
  const updateSpell = (row: SpellRow, patch: { level?: number; uses?: Casting['spells'][number]['uses']; note?: string }) => {
    updateSource(row.sourceId, source => source.kind === 'spellcasting'
      ? { ...source, spells: source.spells.map(spell => spell.spellId === row.spellId ? { ...spell, ...patch } : spell) }
      : { ...source, casts: { ...source.casts, spells: source.casts.spells.map(spell => spell.spellId === row.spellId ? { ...spell, level: patch.level } : spell) } });
  };
  const removeSpell = (row: SpellRow) => {
    confirmThen({ title: 'Remover ' + row.name + ' do bloco?', action: 'Remover', danger: true }, () => updateSource(row.sourceId, source => {
      if (source.kind === 'spellcasting') {
        const spells = source.spells.filter(spell => spell.spellId !== row.spellId);
        return spells.length ? { ...source, spells } : undefined;
      }
      const spells = source.casts.spells.filter(spell => spell.spellId !== row.spellId);
      // Other mechanics on a text action must survive removal of its last spell.
      return spells.length ? { ...source, casts: { ...source.casts, spells: spells.every(spell => spell.replaces) ? spells.map((spell, index) => index === 0 ? { ...spell, replaces: undefined } : spell) : spells } } : { ...source, casts: undefined };
    }));
  };
  const duplicateSpell = (source: Source, row: SpellRow) => {
    if (!latestAvailability.current) return;
    if (row.base?.note && /\bno Concentration\b/.test(row.base.note)) {
      setError('Esta magia dispensa concentração; a ação nomeada não representa essa exceção.');
      return;
    }
    if (source.kind === 'spellcasting' && source.dc !== undefined && source.toHit !== undefined && source.toHit !== source.dc - 8) {
      setError('A ação copiada não suporta CD e ataque independentes. Defina uma nova ação em Estatísticas.');
      return;
    }
    setError(undefined);
    const level = row.base?.level ?? row.choice?.level;
    const ability = source.kind === 'spellcasting' ? source.ability : source.casts.ability;
    const dc = source.kind === 'spellcasting' ? source.dc ?? (source.toHit === undefined ? undefined : Math.max(1, source.toHit + 8)) : source.casts.dc;
    const limit = row.base?.uses && row.base.uses !== 'at_will' ? { per: 'day' as const, count: row.base.uses.count } : source.kind === 'text' ? source.limit : undefined;
    const duplicate: Named = { id: newId(), name: row.name + ' (cópia)', kind: 'text', activation: source.activation,
      description: 'Conjura ' + row.name + '.' + (/\bno (?:spell )?components\b/i.test(source.description ?? '') ? ' Requires no spell components.' :
        /\bno material components\b/i.test(source.description ?? '') ? ' Requires no Material components.' : ''), ...(limit ? { limit } : {}),
      casts: { spells: [{ spellId: row.spellId, ...(level ? { level } : {}) }], ...(ability ? { ability } : {}), ...(dc ? { dc } : {}),
        ...((row.base?.note ?? (source.kind === 'text' ? source.casts.note : undefined)) ? { note: row.base?.note ?? (source.kind === 'text' ? source.casts.note : undefined) } : {}) } };
    change({ ...draft, actions: [...draft.actions, duplicate] });
  };
  const add = (entry: NpcSpellCatalogEntry): string | undefined => {
    if (!latestAvailability.current || !catalog) return 'Edição indisponível.';
    const source = sources.find(action => action.id === catalog.sourceId);
    if (!source) {
      if (!newAbility) return 'Escolha o atributo de conjuração.';
      if (sources.some(action => action.kind === 'spellcasting')) return 'Use o bloco de conjuração existente.';
      change({ ...draft, actions: [...draft.actions, { id: newId(), name: 'Conjuração', kind: 'spellcasting', activation: 'action', ability: newAbility,
        spells: [{ spellId: entry.id, uses: 'at_will' }] }] });
    } else {
      if (spellsOf(source).some(spell => spell.spellId === entry.id) || (source.kind === 'spellcasting' &&
        sources.some(action => action.kind === 'spellcasting' && action.spells.some(spell => spell.spellId === entry.id)))) return 'Essa magia já pertence a esta rota de conjuração. Crie uma ação separada para duplicá-la.';
      updateSource(source.id, actual => actual.kind === 'spellcasting'
        ? { ...actual, spells: [...actual.spells, { spellId: entry.id, uses: 'at_will' }] }
        : { ...actual, casts: { ...actual.casts, spells: [...actual.casts.spells, { spellId: entry.id }] } });
    }
    setKnown(previous => ({ ...previous, [entry.id]: entry }));
    return undefined;
  };
  const nameOf = (spellId: string) => known[spellId]?.name ?? entries.find(entry => entry.spellId === spellId)?.name ?? humanizeId(spellId);
  const sections = sources.map(source => ({
    source, key: 'spell:npc:edit:' + source.id, rows: spellsOf(source).map<SpellRow>(spell => ({
      sourceId: source.id, spellId: spell.spellId, level: spell.level ?? known[spell.spellId]?.level ?? entries.find(entry => entry.spellId === spell.spellId)?.presentation?.level,
      name: nameOf(spell.spellId), ...('uses' in spell ? { base: spell } : { choice: spell }),
    })).filter(row => matchesItem(controls.search, row.name)),
  }));
  useEffect(() => {
    if (!initialRequest || initialHandled.current) return;
    initialHandled.current = true;
    if (!available) return;
    const source = sources.find(action => action.id === initialRequest.sourceId);
    const spell = source && spellsOf(source).find(choice => choice.spellId === initialRequest.spellId);
    if (!source || !spell) return;
    const row: SpellRow = { sourceId: source.id, spellId: spell.spellId, level: spell.level,
      name: nameOf(spell.spellId), ...('uses' in spell ? { base: spell } : { choice: spell }) };
    if (initialRequest.command === 'duplicate') duplicateSpell(source, row);
    else if (initialRequest.command === 'remove') removeSpell(row);
    else requestAnimationFrame(() => { if (latestAvailability.current) document.querySelector<HTMLElement>('[data-item-id="' + source.id + ':' + spell.spellId + '"]')?.scrollIntoView({ block: 'nearest' }); });
  }, [initialRequest, available]);
  return <>
    <ItemsActionBar controls={controls} sectionKeys={sections.map(section => section.key)} placeholder="Buscar magias do rascunho.">
      {playControls.canConfigure && <TooltipButton type="button" className="button button-icon-only" aria-label="Configurar aba" title="Configurar aba" onClick={() => setConfigOpen(true)}><i className="fas fa-gear" /></TooltipButton>}
    </ItemsActionBar>
    <div className="tab-content npc-spellbook-editor">
      <p className="hint">Edite as magias e seus usos por fonte. Salvar variante publica as mudanças deste token.</p>
      {error && <p role="alert">{error}</p>}
      {sections.map(({ source, key, rows }) => <div key={key} className="npc-spell-source-editor">
        <fieldset className="npc-source-fields flexrow" disabled={disabled}>
          <legend>{source.name}</legend>
          <label>Atributo<select aria-label={'Atributo: ' + source.name} value={source.kind === 'spellcasting' ? source.ability : source.casts.ability ?? ''}
            onChange={event => {
              const ability = ABILITIES.find(value => value === event.target.value);
              updateSource(source.id, current => current.kind === 'spellcasting' ? (ability ? { ...current, ability } : current) : { ...current, casts: { ...current.casts, ability } });
            }}>
            {source.kind === 'text' && <option value="">Do bloco</option>}
            {ABILITIES.map(ability => <option key={ability} value={ability}>{ABILITY_LABEL[ability].long}</option>)}
          </select></label>
          <label>CD<input type="number" min={1} aria-label={'CD: ' + source.name} value={(source.kind === 'spellcasting' ? source.dc : source.casts.dc) ?? ''}
            onChange={event => {
              const dc = event.target.value === '' ? undefined : event.target.valueAsNumber;
              if (dc === undefined || (Number.isInteger(dc) && dc >= 1)) updateSource(source.id, current => current.kind === 'spellcasting' ? { ...current, dc } : { ...current, casts: { ...current.casts, dc } });
            }} /></label>
          {source.kind === 'spellcasting' ? <label>Ataque<input type="number" aria-label={'Ataque: ' + source.name} value={source.toHit ?? ''}
            onChange={event => {
              const toHit = event.target.value === '' ? undefined : event.target.valueAsNumber;
              if (toHit === undefined || Number.isInteger(toHit)) updateSource(source.id, current => current.kind === 'spellcasting' ? { ...current, toHit } : current);
            }} /></label> : <>
            <label>Ativação<select value={source.activation} onChange={event => {
              const activation = event.target.value;
              if (activation === 'action' || activation === 'bonus_action' || activation === 'reaction' || activation === 'legendary') updateSource(source.id, current => ({ ...current, activation }));
            }}><option value="action">Ação</option><option value="bonus_action">Ação bônus</option><option value="reaction">Reação</option><option value="legendary">Lendária</option></select></label>
            <label>Magias por ação<select aria-label={'Magias por ação: ' + source.name} value={source.casts.count ?? 1} onChange={event => {
              const count = Number(event.target.value);
              if (count < 1 || count > 3) return;
              updateSource(source.id, current => current.kind === 'text' ? { ...current, casts: { ...current.casts, count: count === 1 ? undefined : count,
                spells: count === 1 ? current.casts.spells.map(spell => ({ ...spell, replaces: undefined })) : current.casts.spells } } : current);
            }}><option value={1}>1</option><option value={2}>2</option><option value={3}>3</option></select></label>
            <label>Usos da ação<select value={source.limit ? 'recharge' in source.limit ? 'recharge' : source.limit.per : ''}
              onChange={event => {
                const per = event.target.value;
                updateSource(source.id, current => ({ ...current, limit: per === 'recharge' ? { recharge: 6 } : per === 'day' || per === 'short_rest' || per === 'long_rest' || per === 'turn' ? { per, count: 1 } : undefined }));
              }}><option value="">Sem limite próprio</option><option value="day">Por dia</option><option value="short_rest">Descanso curto</option><option value="long_rest">Descanso longo</option><option value="turn">Por turno</option><option value="recharge">Recarga</option></select></label>
            {source.limit && <label>{'recharge' in source.limit ? 'Recarga mínima' : 'Quantidade'}<input type="number" min={'recharge' in source.limit ? 2 : 1} max={'recharge' in source.limit ? 6 : undefined}
              value={'recharge' in source.limit ? source.limit.recharge : source.limit.count} onChange={event => {
                const amount = event.target.valueAsNumber;
                if (!Number.isInteger(amount) || amount < 1) return;
                updateSource(source.id, current => !current.limit ? current : 'recharge' in current.limit ?
                  { ...current, limit: { recharge: Math.min(6, Math.max(2, amount)) } } : { ...current, limit: { ...current.limit, count: amount } });
              }} /></label>}
          </>}
        </fieldset>
        <TidyItemTable title={source.name} sectionKey={key} controls={controls} rows={rows} columns={columns} actionWidthRems={5}
        headerActions={<TooltipButton type="button" className="button button-borderless button-icon-only" aria-label={'Adicionar magia: ' + source.name} disabled={disabled}
          onClick={() => setCatalog({ sourceId: source.id, level: 1 })}><i className="fa-solid fa-plus" aria-hidden="true" /></TooltipButton>}
        renderRow={(row, visible) => {
          const id = source.id + ':' + row.spellId;
          const exact = entries.find(entry => entry.spellId === row.spellId && entry.action?.id === (source.kind === 'text' ? source.id : undefined));
          const existing = exact ?? entries.find(entry => entry.spellId === row.spellId);
          const meta = existing?.presentation ?? known[row.spellId]?.presentation;
          const reference: MonsterSpellEntry = { spellId: row.spellId, name: row.name, level: row.level ?? meta?.level ?? 0,
            presentation: meta, concentration: existing?.concentration ?? meta?.concentration,
            ...(exact?.casting ? { casting: exact.casting } : {}), ...(exact?.use ? { use: exact.use } : {}),
            ...(source.kind === 'text' ? { action: { id: source.id, name: source.name, limit: source.limit, count: source.casts.count }, activation: source.activation } : {}),
            note: row.base?.note ?? (source.kind === 'text' ? source.casts.note : undefined) };
          const liveRow = exact && npcSpellRows([exact])[0];
          const assignmentId = liveRow ? 'spell:' + liveRow.key : undefined;
          const menu = (event: MouseEvent<HTMLElement>) => {
            if (!latestAvailability.current) return;
            openMenu(event, buildItemContextMenu({ canEdit: true,
              onInspect: () => setViewed(reference),
              onEdit: () => setEditing(id), onDelete: () => removeSpell(row),
              onDuplicate: () => duplicateSpell(source, row),
              onDisplayInChat: onShare ? () => { if (latestAvailability.current) onShare(reference); } : undefined,
              onChooseSection: assignmentId ? () => setSection({ id: assignmentId, name: liveRow?.name ?? row.name }) : undefined,
            }), theme);
          };
          return <TidyItemRow key={id} id={id} name={row.name} kind="spell" icon="spell" artwork={meta ? <NpcSpellArtwork entry={{ presentation: meta }} /> : undefined} subtitle={row.choice?.replaces ? 'Substituição' : undefined} expanded={editing === id}
            onExpand={() => setEditing(value => value === id ? undefined : id)} columns={visible}
            cell={column => {
              if (column === 'level') return row.level ?? '–';
              if (column === 'uses') return row.base?.uses === 'at_will' ? 'À vontade' : row.base?.uses ? String(row.base.uses.count) + '/dia' : 'Da ação';
              const key = SPELL_COLUMNS.find(col => col.key === column)?.key;
              if (!key) return null;
              const value = key === 'castingTime' && existing ? npcSpellTime(existing) : key === 'roll' && existing ? npcSpellRoll(existing) : meta?.[key] ?? (key === 'castingTime' ? known[row.spellId]?.castingTime : key === 'range' ? known[row.spellId]?.range : undefined);
              return <SpellCellValue column={key} value={value ?? '–'} concentration={existing?.concentration ?? meta?.concentration} ritual={meta?.ritual} materials={meta?.materials} />;
            }}
            onContextMenu={menu} actionWidthRems={5} actions={<>
              <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label={'Editar ' + row.name} disabled={disabled} onClick={() => setEditing(id)}><i className="fas fa-pen" /></TooltipButton>
              <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label={'Duplicar ' + row.name} disabled={disabled} onClick={() => duplicateSpell(source, row)}><i className="fas fa-copy" /></TooltipButton>
              <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label={'Remover ' + row.name} disabled={disabled} onClick={() => removeSpell(row)}><i className="fas fa-trash" /></TooltipButton>
            </>}
            summary={<fieldset className="flexcol npc-spell-draft-fields" disabled={disabled}>
              <label>Círculo fixado<select aria-label={'Círculo fixado: ' + row.name} value={row.base?.level ?? row.choice?.level ?? ''} onChange={event => updateSpell(row, { level: event.target.value ? Number(event.target.value) : undefined })}>
                <option value="">Círculo do compêndio</option>{Array.from({ length: 9 }, (_, i) => i + 1).filter(level => row.level !== 0 && level >= (entries.find(entry => entry.spellId === row.spellId)?.presentation?.level ?? known[row.spellId]?.level ?? 1)).map(level => <option key={level} value={level}>{level}</option>)}
              </select></label>
              {row.base && <><label>Usos<select aria-label={'Usos: ' + row.name} value={row.base.uses === 'at_will' ? 'free' : 'day'} onChange={event => updateSpell(row, { uses: event.target.value === 'free' ? 'at_will' : { per: 'day', count: 1 } })}>
                <option value="free">À vontade</option><option value="day">Por dia</option>
              </select></label>
              {row.base.uses !== 'at_will' && <label>Quantidade<input aria-label={'Quantidade de usos: ' + row.name} type="number" min={1} value={row.base.uses.count}
                onChange={event => { const count = event.target.valueAsNumber; if (Number.isInteger(count) && count > 0) updateSpell(row, { uses: { per: 'day', count } }); }} /></label>}
              <label>Observação<input value={row.base.note ?? ''} onChange={event => updateSpell(row, { note: event.target.value || undefined })} /></label></>}
              {row.choice && source.kind === 'text' && source.casts.count && <label>Substituição<input type="checkbox" aria-label={'Substituição: ' + row.name} checked={!!row.choice.replaces}
                disabled={!row.choice.replaces && source.casts.spells.filter(spell => !spell.replaces).length <= 1}
                onChange={event => updateSource(source.id, current => current.kind === 'text' ? { ...current, casts: { ...current.casts,
                  spells: current.casts.spells.map(spell => spell.spellId === row.spellId ? { ...spell, replaces: event.target.checked ? true : undefined } : spell) } } : current)} /></label>}
              {row.choice && <p className="hint">Os usos e o atributo desta magia pertencem aos controles da ação acima.</p>}
            </fieldset>} />;
        }} /></div>)}
      {!sources.some(source => source.kind === 'spellcasting') && <div className="npc-spell-create-source flexrow">
        <label>Atributo<select aria-label="Atributo da nova conjuração" value={newAbility} onChange={event => setNewAbility(ABILITIES.find(ability => ability === event.target.value) ?? '')}>
          <option value="">Escolher…</option>{ABILITIES.map(ability => <option key={ability} value={ability}>{ABILITY_LABEL[ability].long}</option>)}
        </select></label>
        <button type="button" className="button button-primary" disabled={!newAbility || disabled} onClick={() => setCatalog({ sourceId: '', level: 1 })}>Adicionar conjuração</button>
      </div>}
    </div>
    {sources.length > 0 && <div className="sheet-footer spellbook-footer flexrow">
      <label className="flexrow">Fonte<select aria-label="Fonte para adicionar magia" value={footerSource && sources.some(source => source.id === footerSource) ? footerSource : sources[0]?.id ?? ''} onChange={event => setFooterSource(event.target.value)}>
        {sources.map(source => <option key={source.id} value={source.id}>{source.name}</option>)}
      </select></label>
      <button type="button" className="button button-primary" disabled={disabled} onClick={() => setCatalog({ sourceId: footerSource && sources.some(source => source.id === footerSource) ? footerSource : sources[0]!.id, level: 1 })}><i className="fas fa-plus" aria-hidden="true" /> Adicionar magia</button>
    </div>}
    {available && viewed && typeof document !== 'undefined' && createPortal(<NpcSpellReferenceWindow entry={viewed} sheetId={sheetId} theme={theme}
      api={api} controls={playControls} onClose={() => setViewed(undefined)} />, document.body)}
    {available && section && <SectionAssignmentPicker controls={playControls} id={section.id} name={section.name} initialTheme={theme} onClose={() => setSection(undefined)} />}
    {available && playControls.canConfigure && configOpen && typeof document !== 'undefined' && createPortal(<TableOptions tab="npc-spellbook" sections={sections.map(entry => ({ key: entry.key, label: entry.source.name }))} layout={playControls.layout} onSave={value => playControls.updateLayout(() => value)} onClose={() => setConfigOpen(false)} />, document.body)}
    {catalog && available && <NpcSpellCatalog load={load} initialLevel={catalog.level} theme={theme} onChoose={add} onClose={() => setCatalog(undefined)} />}
  </>;
}