/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ITEM_DETAIL_GROUPS, ITEM_SUBTYPE_FIELDS, physicalDetailRows, visibleItemDetailGroups } from './sheets/item/ItemSubtypeDetails';
import { activityConfigurationSections } from './sheets/item/ActivityConfigurationFields';
import { effectConfigurationSections } from './sheets/item/ItemEffectEditor';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('Quadrone item and container layout', () => {
  it.each(['TidyItemSheet', 'TidyContainerSheet'])('%s uses upstream item layout selectors', (name) => {
    const sheet = source(`./sheets/${name}.tsx`);
    for (const part of ['itemLayout', 'sidebar theme-dark', 'item-content', 'document-name', 'item-header-summary', 'golden-fade', 'ItemArtwork']) {
      expect(sheet).toContain(part);
    }
    expect(sheet).not.toContain('sheet-header flexcol');
  });

  it('shares the item frame and retains host currency handling', () => {
    expect(source('./sheets/item/ItemArtwork.tsx')).toContain('viewBox="0 0 112 107"');
    const container = source('./sheets/TidyContainerSheet.tsx');
    expect(container).toContain('className="currencies"');
    expect(container).toContain('containerCurrencyEditResult(current.currency, draft)');
    expect(container).toContain('columns={containerInventoryColumns(section.kind)}');
    expect(container).toContain('<NestedCapacityCell item={item} column={key}');
  });
});


it('renders host activity controls separately from definition editing', () => {
  const sheet = source('./sheets/TidyItemSheet.tsx');
  const activities = source('./sheets/item/ItemActivitiesTab.tsx');
  expect(sheet).toContain('<ItemActivitiesTab');
  expect(activities).toContain('renderActivityControls?.(entry)');
  expect(activities).toContain('!renderActivityControls && onUseActivity');
  expect(activities).toContain('data-tidy-sheet-part="activity-table-row"');
  expect(activities).toContain('data-activity-id={entry.id}');
  expect(activities).toContain('active === entry.id && hasControls');
  expect(sheet).toContain('const unlocked = canEdit && onChange !== undefined && editMode');
});


it('accepts a native advancement panel independently of definition editing', () => {
  const sheet = source('./sheets/TidyItemSheet.tsx');
  expect(sheet).toContain('advancementPanel != null &&');
  expect(sheet).toContain('<ItemAdvancementTab');
  const tab = source('./sheets/item/ItemAdvancementTab.tsx');
  expect(tab).toContain('data-tidy-sheet-part="advancement-table-row"');
  expect(tab).toContain('advancement-cell-context');
  expect(tab).toContain('advancementSections(entries)');
  expect(sheet).toContain('useState<ItemTabId>(initialTab)');
  expect(sheet).toContain('const unlocked = canEdit && onChange !== undefined && editMode');
});


it('uses responsive item effect duration cells and keeps the declared duration in the summary', () => {
  const effects = source('./sheets/item/ItemEffectsTab.tsx');
  expect(effects).toContain("key: 'duration', label: 'Duração', widthRems: 6");
  expect(effects).toContain('visibleItemColumns(COLUMNS, width, rootFont, actionWidth, 10)');
  expect(effects).toContain('data-tidy-column-key={column.key}');
  expect(effects).toContain("duration ?? '—'");
  expect(effects).toContain('Duração declarada: {duration}');
  expect(effects).toContain('!activeRef.current');
  const activities = source('./sheets/item/ItemActivitiesTab.tsx');
  expect(activities).toContain('valid && panelActive ? renderActivityControls?.(entry)');
  expect(activities).toContain('mounted.current && activeRef.current && currentEntry(entry)');
});


it('renders projected weapon, equipment and spell details in Quadrone form groups', () => {
  const details = source('./sheets/item/ItemSubtypeDetails.tsx');
  for (const part of ['ITEM_DETAIL_GROUPS', "label: 'Alcance'", "label: 'Dano'", "label: 'Versátil'", "label: 'Armadura'", "label: 'Conjuração'", 'form-group split-group', 'form-fields', '<fieldset', '<legend>']) {
    expect(details).toContain(part);
  }
  expect(details).toContain("raw === undefined || raw === '' ? '—'");
  expect(details).toContain('(importado)');
  expect(details).toContain('Dados adicionais');
  expect(details).not.toContain('rgba(0, 0, 0, 0.22)');
});


it.each(['weapon', 'equipment', 'spell', 'consumable', 'feat', 'tool', 'loot', 'class', 'subclass', 'species', 'background', 'facility', 'renown'] as const)('groups every projected %s field exactly once', subtype => {
  const groups = ITEM_DETAIL_GROUPS[subtype] ?? [];
  const keys = groups.flatMap(group => group.keys);
  expect([...keys].sort()).toEqual(ITEM_SUBTYPE_FIELDS[subtype].map(field => field.key).sort());
  expect(new Set(keys).size).toBe(keys.length);
  for (const group of groups) {
    expect(group.split?.keys.every(key => group.keys.includes(key)) ?? true).toBe(true);
  }
});

it('preserves authoritative zero and unknown physical metadata without enabling instance edits', () => {
  expect(physicalDetailRows('consumable', { quantity: 0, weight: 0, price: { value: 0, denomination: 'gp' } }).map(row => row.value)).toEqual(['0', '0 lb', '0 gp', '—']);
  expect(physicalDetailRows('loot', {}).map(row => row.value)).toEqual(['—', '—', '—', '—']);
  expect(physicalDetailRows('feat', { quantity: 2 })).toEqual([]);
  expect(source('./sheets/item/ItemSubtypeDetails.tsx')).toContain('data-tidy-sheet-part="physical-item-summary" disabled');
});


it('preserves the progression layout boundaries without converting scalar fields into advancements', () => {
  expect(ITEM_DETAIL_GROUPS.class?.map(group => group.keys)).toEqual([
    ['hitDie', 'levels'], ['primaryAbility'], ['spellcastingProgression', 'spellcastingAbility'],
  ]);
  expect(ITEM_DETAIL_GROUPS.subclass?.map(group => group.keys)).toEqual([
    ['classIdentifier'], ['spellcastingProgression', 'spellcastingAbility'],
  ]);
  expect(ITEM_DETAIL_GROUPS.background?.at(-1)?.keys).toEqual(['startingEquipment']);
  expect(ITEM_DETAIL_GROUPS.species?.[0]?.keys).toContain('creatureType');
  expect(physicalDetailRows('class', { quantity: 1 })).toEqual([]);
});


it('covers all item subtype layouts and groups facility occupants and renown values', () => {
  expect(Object.keys(ITEM_DETAIL_GROUPS).sort()).toEqual(Object.keys(ITEM_SUBTYPE_FIELDS).sort());
  expect(ITEM_DETAIL_GROUPS.facility[0]?.split?.keys).toEqual(['hirelings', 'defenders']);
  expect(ITEM_DETAIL_GROUPS.renown[0]?.split?.keys).toEqual(['renownLevel', 'organization']);
  expect(physicalDetailRows('facility', { quantity: 1 })).toEqual([]);
  expect(physicalDetailRows('renown', { quantity: 1 })).toEqual([]);
});


it('uses Quadrone form groups for common and type-specific activity configuration', () => {
  const common = source('./sheets/item/ActivityConfigurationFields.tsx');
  for (const label of ['Custo de ativação', 'Tempo de duração', 'Distância']) expect(common).toContain('<ActivitySplitGroup label="' + label + '"');
  expect(common).toContain('activation?.value ?? 1');
  expect(common).toContain('special: range.special');
  for (const file of ['ActivityRollFields', 'ActivitySpecialFields']) {
    expect(source('./sheets/item/' + file + '.tsx')).toContain('<ActivityFormField label={label}>');
  }
  const field = source('./sheets/item/ActivityFormField.tsx');
  expect(field).toContain('htmlFor={id}');
  expect(field).toContain('cloneElement(children, { id })');
  expect(field).toContain('form-group split-group');
});


it('groups activity targeting, consumption, effects and recovery without introducing live resource controls', () => {
  const common = source('./sheets/item/ActivityConfigurationFields.tsx');
  for (const label of ['Seleção de alvos', 'Dimensões', 'Níveis do efeito']) expect(common).toContain('<ActivitySplitGroup label="' + label + '"');
  expect(common).toContain('<legend>Alvos</legend>');
  expect(common).toContain('<legend>Área</legend>');
  expect(common).toContain('<legend>Usos limitados</legend>');
  expect(common).toContain('limited.recovery.length === 0');
  expect(common).toContain('applied.length === 0');
  expect(common).toContain('costs.length === 0');
  expect(common).toContain("type !== 'forward'");
  expect(common).toContain('não alteram o contador de usos atual');
});


it('uses grouped roll controls and preserves imported multi-choice values', () => {
  const roll = source('./sheets/item/ActivityRollFields.tsx');
  for (const label of ['Classe de dificuldade', 'Classificação', 'Crítico', 'Escalonamento da parte']) expect(roll).toContain('<ActivitySplitGroup label="' + label + '"');
  expect(roll).toContain('form-group stacked checkbox-grid');
  expect(roll).toContain('values.filter(id => !Object.hasOwn(choices, id))');
  expect(roll).toContain('values.filter(value => value !== id)');
  expect(roll).toContain('roll.parts.length === 0');
  expect(roll).toContain('Substituir fórmula por dado');
});


it('groups specialized activity configuration without dropping imported selections or profile fields', () => {
  const special = source('./sheets/item/ActivitySpecialFields.tsx');
  for (const label of ['Níveis do perfil', 'Conjuração', 'Ataque e CD', 'Distância de teleporte']) expect(special).toContain('<ActivitySplitGroup label="' + label + '"');
  expect(special).toContain('form-group stacked checkbox-grid');
  expect(special).toContain('selected.filter(key => !Object.hasOwn(options, key))');
  expect(special).toContain('selected.filter(value => value !== key)');
  expect(special).toContain("mode !== 'form'");
  expect(special).toContain('profiles.length === 0');
  expect(special).toContain('<legend>Herança</legend>');
  expect(special).toContain('<legend>Bônus declarados</legend>');
});


it('offers only applicable activity configuration sections and retains the editor-owned draft', () => {
  for (const type of ['attack', 'save', 'damage', 'heal', 'check', 'cast', 'summon', 'transform', 'enchant', 'teleport']) {
    expect(activityConfigurationSections(type).map(entry => entry.id)).toEqual(['activation', 'roll', 'resources', 'effects']);
  }
  expect(activityConfigurationSections('forward').map(entry => entry.id)).toEqual(['activation', 'resources', 'effects']);
  expect(activityConfigurationSections('utility').map(entry => entry.id)).toEqual(['activation', 'resources', 'effects']);
  const common = source('./sheets/item/ActivityConfigurationFields.tsx');
  expect(common).toContain('aria-pressed={section === entry.id}');
  expect(common).toContain('const result = { ...config }');
  const editor = source('./sheets/item/DefinitionEditors.tsx');
  expect(editor).toContain('key={draft.type} type={draft.type} value={configuration}');
  expect(editor).toContain('validActivityConfiguration(configuration, draft.type, effects)');
  expect(editor).toContain('activityCreatesCycle(entries, effects, linked)');
  expect(editor).toContain('if (!onSave(linked)) setError(conflict)');
});


it('groups effect duration and changes while preserving host fields and row identities', () => {
  const editor = source('./sheets/item/ItemEffectEditor.tsx');
  for (const label of ['Duração em combate', 'Atributo e tipo', 'Ordem e substituição']) expect(editor).toContain('<ActivitySplitGroup label="' + label + '"');
  expect(editor).toContain('config.changes.length === 0');
  expect(editor).toContain('key={row.id}');
  expect(editor).toContain('delete next.rounds; delete next.turns');
  expect(editor).toContain('if (rounds !== undefined) delete next.seconds');
  expect(editor).toContain('Duração importada incompatível');
  expect(editor).toContain('Condições (objeto JSON)');
  expect(editor).toContain('disabled={linked && !config.transfer}');
});


it('presents effect status restrictions and opaque filter feedback without executing filters', () => {
  const editor = source('./sheets/item/ItemEffectEditor.tsx');
  expect(editor).toContain('<legend>Estados e restrições</legend>');
  expect(editor).toContain('<ActivitySplitGroup label="Condição declarada">');
  expect(editor).toContain('!validEffectIds(values)');
  expect(editor).toContain('!validEffectFilter(value)');
  expect(editor).toContain('aria-invalid={invalid}');
  expect(editor).toContain('removesFields && !(await confirmAction(');
  expect(editor).toContain('<FilterField label="Condições (objeto JSON)"');
});


it('presents rider checkbox groups and local dependency diagnostics', () => {
  const editor = source('./sheets/item/ItemEffectEditor.tsx');
  expect(editor).toContain('effectRiderIssues(item, draft)');
  expect(editor).toContain('values.filter(id => id !== option.id)');
  expect(editor).toContain('riderIssues?.unavailable[kind]');
  expect(editor).toContain('riderIssues?.duplicates[kind]');
  expect(editor).toContain('riderIssues?.cycle');
  expect(editor).toContain('Limpar todas as dependências deste encantamento?');
});


it('offers applicable effect configuration sections and keeps editing scoped to the current item', () => {
  for (const kind of ['base', 'condition'] as const) expect(effectConfigurationSections(kind).map(entry => entry.id)).toEqual(['details', 'conditions', 'duration', 'changes']);
  expect(effectConfigurationSections('enchantment').map(entry => entry.id)).toEqual(['details', 'conditions', 'duration', 'changes', 'riders']);
  const editor = source('./sheets/item/ItemEffectEditor.tsx');
  expect(editor).toContain('aria-pressed={section === entry.id}');
  expect(editor).toContain('const [draft, setDraft]');
  expect(editor).toContain("section === 'riders' && config.kind === 'enchantment'");
  expect(editor).toContain('Limpar toda a configuração declarada deste efeito?');
  const tab = source('./sheets/item/ItemEffectsTab.tsx');
  expect(tab).toContain('editing.itemId === item.id');
  expect(tab).toContain('current.item.id !== editing.itemId');
  expect(tab).toContain('saveEffect(current.item, editing.entry, next, current.unlocked)');
});


it('uses shared advancement form fields with explicit type headings and recoverable imported selections', () => {
  const editor = source('./sheets/item/AdvancementConfigurationFields.tsx');
  expect(editor).toContain('<ActivitySplitGroup label="Limites de atributo">');
  expect(editor).toContain('<legend>Aumentos fixos</legend>');
  expect(editor).toContain('heading[v.kind]');
  expect(editor).toContain('form-group stacked checkbox-grid');
  expect(editor).toContain('values.filter(value => value !== id)');
  expect(editor).toContain('!Object.hasOwn(ABILITIES, id)');
  expect(editor).toContain('v.sizes.length === 0');
  expect(editor).toContain('v.fixed && !v.suggested?.trim()');
});


it('groups advancement grants, level choices and spell usage settings', () => {
  const editor = source('./sheets/item/AdvancementConfigurationFields.tsx');
  for (const label of ['Nível e quantidade','Nível e subtipo','Conjuração e preparação','Limite e recuperação']) expect(editor).toContain('<ActivitySplitGroup label="' + label + '"');
  expect(editor).toContain('nextAdvancementLevel(v.choices)');
  expect(editor).toContain('!uniqueLevels(v.choices)');
  expect(editor).toContain('!validAdvancementReferences(v.items.map');
  expect(editor).toContain('v.items.length === 0');
});


it('groups scale, trait and item modification configurations and exposes invalid imported rows', () => {
  const editor=source('./sheets/item/AdvancementConfigurationFields.tsx');
  expect(editor).toContain('<ActivitySplitGroup label="Nível e valor">');
  expect(editor).toContain('nextAdvancementLevel(v.scale,1)');
  expect(editor).toContain('!validScaleRow(v.valueType,row)');
  expect(editor).toContain('Remover campos importados incompatíveis');
  expect(editor).toContain('row.pool.length === 0');
  expect(editor).toContain('row.identifiers.length === 0');
  expect(editor).toContain('key={row.id}');
});


it('renders responsive authoritative advancement values and level-local creation', () => {
  const tab = source('./sheets/item/ItemAdvancementTab.tsx');
  expect(tab).toContain("key: 'value', label: 'Valor', widthRems: 4");
  expect(tab).toContain('visibleItemColumns(COLUMNS, width, rootFont, actionWidth)');
  expect(tab).toContain('advancementValueLabel(entry)');
  expect(tab).toContain('aria-expanded={open}');
  expect(tab).toContain('Valor informado pelo Host: {value}');
  expect(tab).toContain('section.level === editing.level && editor');
});


it('scopes advancement draft commits to the active item and latest host snapshot', () => {
  const tab = source('./sheets/item/ItemAdvancementTab.tsx');
  expect(tab).toContain('useTabPanelActive()');
  expect(tab).toContain('!activeRef.current');
  expect(tab).toContain('editing.itemId === itemId');
  expect(tab).toContain('current.itemId !== editing.itemId');
  expect(tab).toContain('saveAdvancement(current.entries, editing.entry, next, current.subtype, current.unlocked)');
  const editor = source('./sheets/item/DefinitionEditors.tsx');
  expect(editor).toContain('if (!onSave(next)) setError(conflict)');
  expect(source('./sheets/TidyItemSheet.tsx')).toContain('<ItemAdvancementTab itemId={item.id}');
});


it('uses declared effect categories, structured change summaries and finite rider references', () => {
  const tab = source('./sheets/item/ItemEffectsTab.tsx');
  expect(tab).toContain('itemEffectSections(entries)');
  expect(tab).toContain('effect-summary-changes-table');
  expect(tab).toContain('itemEffectRiderRows(item, entry)');
  expect(tab).toContain('inline-activity-arrow');
  expect(tab).toContain('itemEffectTags(entry)');
});


it('keeps activity execution separate from expandable declarations and linked effects', () => {
  const tab = source('./sheets/item/ItemActivitiesTab.tsx');
  expect(tab).toContain('activityIcon(entry.type)');
  expect(tab).toContain('aria-expanded={open}');
  expect(tab).toContain('activityEffectRows(entry, effects)');
  expect(tab).toContain('data-tidy-sheet-part="activity-linked-effects"');
  expect(tab).toContain('disabled={referenced}');
  expect(tab).toContain('latest.current.itemId !== itemId');
  expect(tab).toContain('visibleItemColumns(COLUMNS, width, rootFont, actionWidth, 10)');
});


it('commits activity definitions against the latest item and scopes live controls to that item', () => {
  const tab = source('./sheets/item/ItemActivitiesTab.tsx');
  expect(tab).toContain('editing.itemId === itemId');
  expect(tab).toContain('current.itemId !== editing.itemId');
  expect(tab).toContain('saveActivity(current.entries, editing.entry, next, current.unlocked, current.effects ?? [])');
  expect(tab).toContain('activeSelection?.itemId === itemId');
  expect(source('./sheets/item/ItemEffectsTab.tsx')).toContain('currentEffect(latest.current.item,entry)');
});


it('uses explicit host capacity type and presents the same capacity in header, sidebar and details', () => {
  const sheet=source('./sheets/TidyContainerSheet.tsx');
  expect(sheet).toContain('capacityType={cap.type}');
  expect(sheet).toContain('capacity-value text-data');
  expect(sheet).toContain('capacity-max text-data');
  expect(sheet).toContain('<legend>Capacidade</legend>');
  expect(sheet).toContain('container.weightlessContents === undefined');
  expect(source('./components/ContainerCapacityBar.tsx')).toContain('aria-valuetext={percent === undefined ? undefined : description}');
});


it('supports signed container currency changes, cancellation and latest host snapshots', () => {
  const sheet = source('./sheets/TidyContainerSheet.tsx');
  expect(sheet).toContain('currencyDraftRef.current');
  expect(sheet).toContain('containerCurrencyEditResult(current.currency, draft)');
  expect(sheet).toContain('e.currentTarget.select()');
  expect(sheet).toContain("e.key === 'Escape'");
  expect(sheet).toContain("e.key === 'Enter'");
  expect(sheet).toContain("result.status === 'conflict'");
  expect(sheet).toContain('!current.canEdit || !current.onUpdateCurrency');
});


it('uses shared container inventory controls and guarded row actions', () => {
  const sheet=source('./sheets/TidyContainerSheet.tsx');
  expect(sheet).toContain("useItemTableControls(container.id, 'contents')");
  expect(sheet).toContain('<ItemsActionBar controls={controls}');
  expect(sheet).toContain('<TidyItemTable key={section.key}');
  expect(sheet).toContain('<TidyItemRow key={item.id');
  expect(sheet).toContain("current.selectedTab !== 'contents'");
  expect(sheet).toContain('rows.length === 1');
});


it('renders nested container projections only when expanded and active',()=>{
  const sheet=source('./sheets/TidyContainerSheet.tsx');
  const inline=source('./sheets/InlineContainerContents.tsx');
  expect(sheet).toContain("open && nested && selectedTab === 'contents'");
  expect(inline).toContain('inlineContainerStatus(item, ancestors, siblings)');
  expect(inline).toContain('showTracker={false}');
  expect(inline).toContain('inline-container-view');
  expect(inline).not.toContain('onRemoveItem');
});


it('keeps nested filtering and root item actions within the active host context',()=>{
  const sheet=source('./sheets/TidyContainerSheet.tsx');
  expect(sheet).toContain('containerHasMatchingDescendant(item,controls.search,[container.id],container.items)');
  expect(sheet).toContain("event.target.closest('[data-tidy-container-id]')");
  expect(sheet).toMatch(/canDropIntoContainer\(payload,\s*current\.container\.id,\s*current\.container\.items\)/);
  expect(sheet).toContain("inventoryAction('create')");
  expect(sheet).toContain("inventoryAction('browse')");
  const inline=source('./sheets/InlineContainerContents.tsx');
  expect(inline).toContain('containerInventorySections(items,search,sort,path)');
  expect(inline).toContain('containerHasMatchingDescendant(row,search,path,items)');
});

it('shows only declared native details without losing zero or false values',()=>{
  expect(physicalDetailRows('equipment',{weight:0},true)).toEqual([{label:'Peso',value:'0 lb'}]);
  expect(physicalDetailRows('equipment',{},true)).toEqual([]);
  expect(visibleItemDetailGroups('equipment',{maxDex:0,stealthDisadvantage:false},true)).toEqual([
    {label:'Detalhes do equipamento',keys:['maxDex','stealthDisadvantage'],split:{label:'Armadura',keys:['maxDex']}},
  ]);
  expect(visibleItemDetailGroups('class',{hitDie:'d8'},true).flatMap(group=>group.keys)).toEqual(['hitDie']);
});
