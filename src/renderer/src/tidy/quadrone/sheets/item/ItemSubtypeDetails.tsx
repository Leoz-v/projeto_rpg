import { useId, type ReactNode } from 'react';
import { CONSUMABLE_TYPE_LABEL, CONSUMABLE_SUBTYPE_LABEL } from '../../../../../../shared/consumable-presentation';
import { ABILITY_LABEL, damageLabel } from '../../labels';
import type { TidyItemSheetData, TidyItemSubtype } from '../../host-api';

export interface ItemDetailFieldSpec {
  key: string;
  label: string;
  kind: 'text' | 'number' | 'boolean' | 'select';
  options?: readonly { value: string; label: string }[];
  placeholder?: string;
}

/**
 * Host-projected fields for the 13 Quadrone item subtype detail tabs
 * (`src/sheets/quadrone/item/tabs/Item*DetailsTab.svelte`).
 */
export const ITEM_SUBTYPE_FIELDS: Record<TidyItemSubtype, readonly ItemDetailFieldSpec[]> = {
  weapon: [
    {
      key: 'weaponType',
      label: 'Categoria da Arma',
      kind: 'select',
      options: [
        { value: 'simpleM', label: 'Simples Corpo a Corpo' },
        { value: 'simpleR', label: 'Simples à Distância' },
        { value: 'martialM', label: 'Marcial Corpo a Corpo' },
        { value: 'martialR', label: 'Marcial à Distância' },
        { value: 'natural', label: 'Arma Natural' },
      ],
    },
    { key: 'damage', label: 'Dano Base', kind: 'text', placeholder: '1d8' },
    { key: 'damageType', label: 'Tipo de Dano', kind: 'text', placeholder: 'slashing' },
    { key: 'versatile', label: 'Dano Versátil', kind: 'text', placeholder: '1d10' },
    { key: 'rangeNormal', label: 'Alcance Normal (ft)', kind: 'number' },
    { key: 'rangeLong', label: 'Alcance Longo (ft)', kind: 'number' },
    { key: 'rangeReach', label: 'Alcance Corpo a Corpo (ft)', kind: 'number' },
    { key: 'mastery', label: 'Maestria de Arma', kind: 'text', placeholder: 'Sap / Vex / Topple' },
    { key: 'magicalBonus', label: 'Bônus Mágico', kind: 'number' },
    { key: 'proficient', label: 'Proficiente', kind: 'boolean' },
  ],
  spell: [
    { key: 'level', label: 'Círculo (0 = Truque)', kind: 'number' },
    {
      key: 'school',
      label: 'Escola de Magia',
      kind: 'select',
      options: [
        { value: 'abj', label: 'Abjuração' },
        { value: 'con', label: 'Conjuração' },
        { value: 'div', label: 'Adivinhação' },
        { value: 'enc', label: 'Encantamento' },
        { value: 'evo', label: 'Evocação' },
        { value: 'ill', label: 'Ilusão' },
        { value: 'nec', label: 'Necromancia' },
        { value: 'trs', label: 'Transmutação' },
      ],
    },
    { key: 'castingTime', label: 'Tempo de Conjuração', kind: 'text', placeholder: '1 Ação' },
    { key: 'range', label: 'Alcance', kind: 'text', placeholder: '60 ft' },
    { key: 'duration', label: 'Duração', kind: 'text', placeholder: 'Instantânea' },
    { key: 'components', label: 'Componentes', kind: 'text', placeholder: 'V, S, M' },
    { key: 'materials', label: 'Componente Material', kind: 'text' },
    { key: 'materialSupply', label: 'Suprimentos', kind: 'text' },
    { key: 'concentration', label: 'Concentração', kind: 'boolean' },
    { key: 'ritual', label: 'Ritual', kind: 'boolean' },
    {
      key: 'preparationMethod',
      label: 'Método de Preparo',
      kind: 'select',
      options: [
        { value: 'spell', label: 'Preparada' },
        { value: 'always', label: 'Sempre Preparada' },
        { value: 'pact', label: 'Magia de Pacto' },
        { value: 'atwill', label: 'À Vontade' },
        { value: 'innate', label: 'Inata' },
        { value: 'ritual', label: 'Apenas Ritual' },
      ],
    },
  ],
  equipment: [
    {
      key: 'armorType',
      label: 'Tipo de Equipamento',
      kind: 'select',
      options: [
        { value: 'light', label: 'Armadura Leve' },
        { value: 'medium', label: 'Armadura Média' },
        { value: 'heavy', label: 'Armadura Pesada' },
        { value: 'shield', label: 'Escudo' },
        { value: 'clothing', label: 'Vestimenta' },
        { value: 'trinket', label: 'Adorno / Item Maravilhoso' },
      ],
    },
    { key: 'baseAc', label: 'CA Base', kind: 'number' },
    { key: 'maxDex', label: 'Máx. Mod. Destreza', kind: 'number' },
    { key: 'strengthReq', label: 'Força Mínima', kind: 'number' },
    { key: 'stealthDisadvantage', label: 'Desvantagem em Furtividade', kind: 'boolean' },
    { key: 'magicalBonus', label: 'Bônus Mágico', kind: 'number' },
  ],
  consumable: [
    {
      key: 'consumableType',
      label: 'Tipo de Consumível',
      kind: 'select',
      options: Object.entries(CONSUMABLE_TYPE_LABEL).map(([value, label]) => ({ value, label })),
    },
    { key: 'consumableSubtype', label: 'Subtipo de Consumível', kind: 'select',
      options: Object.entries(CONSUMABLE_SUBTYPE_LABEL).map(([value, label]) => ({ value, label })) },
    { key: 'usesValue', label: 'Usos Restantes', kind: 'number' },
    { key: 'usesMax', label: 'Usos Máximos', kind: 'number' },
    { key: 'recovery', label: 'Recuperação', kind: 'text', placeholder: 'Nenhum / Amanhecer' },
    { key: 'autoDestroy', label: 'Destruir ao Esgotar', kind: 'boolean' },
  ],
  feat: [
    {
      key: 'featType',
      label: 'Categoria',
      kind: 'select',
      options: [
        { value: 'class', label: 'Característica de Classe' },
        { value: 'species', label: 'Traço de Espécie' },
        { value: 'background', label: 'Antecedente' },
        { value: 'origin', label: 'Talento de Origem' },
        { value: 'general', label: 'Talento Geral' },
        { value: 'fightingStyle', label: 'Estilo de Luta' },
        { value: 'epicBoon', label: 'Dádiva Épica' },
      ],
    },
    { key: 'prerequisites', label: 'Pré-requisitos', kind: 'text' },
    { key: 'usesMax', label: 'Usos Máximos', kind: 'number' },
    { key: 'recovery', label: 'Recuperação', kind: 'text', placeholder: 'Descanso Curto / Longo' },
    { key: 'repeatable', label: 'Repetível', kind: 'boolean' },
  ],
  class: [
    {
      key: 'hitDie',
      label: 'Dado de Vida',
      kind: 'select',
      options: [
        { value: 'd6', label: 'd6' },
        { value: 'd8', label: 'd8' },
        { value: 'd10', label: 'd10' },
        { value: 'd12', label: 'd12' },
      ],
    },
    { key: 'levels', label: 'Níveis na Classe', kind: 'number' },
    { key: 'primaryAbility', label: 'Atributo Principal', kind: 'text', placeholder: 'FOR / DES' },
    {
      key: 'spellcastingProgression',
      label: 'Progressão Mágica',
      kind: 'select',
      options: [
        { value: 'none', label: 'Nenhuma' },
        { value: 'full', label: 'Completa' },
        { value: 'half', label: 'Meia' },
        { value: 'third', label: 'Um Terço' },
        { value: 'pact', label: 'Magia de Pacto' },
      ],
    },
    { key: 'spellcastingAbility', label: 'Atributo de Conjuração', kind: 'text', placeholder: 'INT / SAB / CAR' },
  ],
  subclass: [
    { key: 'classIdentifier', label: 'Classe Principal', kind: 'text', placeholder: 'fighter / wizard' },
    {
      key: 'spellcastingProgression',
      label: 'Progressão Mágica',
      kind: 'select',
      options: [
        { value: 'none', label: 'Nenhuma' },
        { value: 'third', label: 'Um Terço' },
        { value: 'half', label: 'Meia' },
      ],
    },
    { key: 'spellcastingAbility', label: 'Atributo de Conjuração', kind: 'text' },
  ],
  species: [
    { key: 'creatureType', label: 'Tipo de Criatura', kind: 'text', placeholder: 'Humanoid' },
    { key: 'size', label: 'Tamanho', kind: 'text', placeholder: 'Médio ou Pequeno' },
    { key: 'speed', label: 'Deslocamento Base (ft)', kind: 'number' },
    { key: 'darkvision', label: 'Visão no Escuro (ft)', kind: 'number' },
    { key: 'languages', label: 'Idiomas', kind: 'text' },
  ],
  background: [
    { key: 'abilityScores', label: 'Atributos do Antecedente', kind: 'text', placeholder: 'FOR, CON, CAR' },
    { key: 'originFeat', label: 'Talento de Origem', kind: 'text' },
    { key: 'skills', label: 'Perícias Concedidas', kind: 'text' },
    { key: 'tool', label: 'Ferramenta Concedida', kind: 'text' },
    { key: 'startingEquipment', label: 'Equipamento Inicial', kind: 'text' },
  ],
  tool: [
    {
      key: 'toolType',
      label: 'Categoria da Ferramenta',
      kind: 'select',
      options: [
        { value: 'artisan', label: 'Ferramentas de Artesão' },
        { value: 'game', label: 'Conjunto de Jogos' },
        { value: 'music', label: 'Instrumento Musical' },
        { value: 'kit', label: 'Kit Especializado' },
      ],
    },
    { key: 'ability', label: 'Atributo Padrão', kind: 'text', placeholder: 'DES / INT / SAB' },
    { key: 'bonus', label: 'Bônus próprio de teste', kind: 'number' },
  ],
  loot: [
    {
      key: 'lootType',
      label: 'Categoria de Saque',
      kind: 'select',
      options: [
        { value: 'art', label: 'Objeto de arte' },
        { value: 'gear', label: 'Equipamento' },
        { value: 'gem', label: 'Gema' },
        { value: 'junk', label: 'Bugiganga' },
        { value: 'material', label: 'Material' },
        { value: 'resource', label: 'Recurso' },
        { value: 'trade', label: 'Mercadoria' },
        { value: 'treasure', label: 'Tesouro' },
      ],
    },
    { key: 'lootSubtype', label: 'Subtipo de Saque', kind: 'text' },
    { key: 'magicalLoot', label: 'Item mágico', kind: 'boolean' },
    { key: 'origin', label: 'Origem / Procedência', kind: 'text' },
  ],
  facility: [
    {
      key: 'facilityType',
      label: 'Tipo de Instalação',
      kind: 'select',
      options: [
        { value: 'special', label: 'Especial' },
        { value: 'basic', label: 'Básica' },
      ],
    },
    {
      key: 'facilitySize',
      label: 'Tamanho',
      kind: 'select',
      options: [
        { value: 'cramped', label: 'Apertada' },
        { value: 'roomy', label: 'Espaçosa' },
        { value: 'vast', label: 'Vasta' },
      ],
    },
    { key: 'minLevel', label: 'Nível Mínimo', kind: 'number' },
    { key: 'order', label: 'Ordem Atual', kind: 'text', placeholder: 'Craft / Research / Maintain' },
    { key: 'hirelings', label: 'Ajudantes', kind: 'number' },
    { key: 'defenders', label: 'Defensores', kind: 'number' },
    { key: 'disabled', label: 'Desativada', kind: 'boolean' },
  ],
  renown: [
    { key: 'organization', label: 'Facção / Organização', kind: 'text' },
    { key: 'renownLevel', label: 'Pontuação de Renome', kind: 'number' },
    { key: 'rank', label: 'Patente / Título', kind: 'text' },
    { key: 'benefits', label: 'Benefícios', kind: 'text' },
  ],
};

type DetailGroup = { label: string; keys: readonly string[]; split?: { label: string; keys: readonly string[] } };

// Port upstream subtype fieldset order using only
// fields already supported by the host. No Foundry-only defaults or rules.
export const ITEM_DETAIL_GROUPS: Record<TidyItemSubtype, readonly DetailGroup[]> = {
  weapon: [
    { label: 'Detalhes da arma', keys: ['weaponType', 'proficient', 'mastery', 'magicalBonus'] },
    { label: 'Alcance', keys: ['rangeNormal', 'rangeLong', 'rangeReach'], split: { label: 'Distância', keys: ['rangeNormal', 'rangeLong', 'rangeReach'] } },
    { label: 'Dano', keys: ['damage', 'damageType'] },
    { label: 'Versátil', keys: ['versatile'] },
  ],
  equipment: [
    { label: 'Detalhes do equipamento', keys: ['armorType', 'baseAc', 'maxDex', 'strengthReq', 'stealthDisadvantage', 'magicalBonus'],
      split: { label: 'Armadura', keys: ['baseAc', 'maxDex', 'strengthReq'] } },
  ],
  spell: [
    { label: 'Detalhes da magia', keys: ['level', 'school', 'components', 'materials', 'materialSupply', 'ritual', 'preparationMethod'] },
    { label: 'Conjuração', keys: ['castingTime', 'range', 'duration', 'concentration'] },
  ],
  consumable: [
    { label: 'Detalhes do consumível', keys: ['consumableType', 'consumableSubtype'] },
    { label: 'Usos', keys: ['usesValue', 'usesMax', 'autoDestroy'], split: { label: 'Usos limitados', keys: ['usesValue', 'usesMax'] } },
    { label: 'Recuperação', keys: ['recovery'] },
  ],
  feat: [
    { label: 'Detalhes da característica', keys: ['featType', 'prerequisites', 'repeatable'] },
    { label: 'Usos', keys: ['usesMax'] },
    { label: 'Recuperação', keys: ['recovery'] },
  ],
  tool: [
    { label: 'Propriedades da ferramenta', keys: ['toolType', 'ability', 'bonus'] },
  ],
  loot: [
    { label: 'Detalhes do saque', keys: ['lootType', 'lootSubtype', 'magicalLoot', 'origin'] },
  ],
  class: [
    { label: 'Detalhes da classe', keys: ['hitDie', 'levels'] },
    { label: 'Multiclasse', keys: ['primaryAbility'] },
    { label: 'Conjuração', keys: ['spellcastingProgression', 'spellcastingAbility'] },
  ],
  subclass: [
    { label: 'Detalhes da subclasse', keys: ['classIdentifier'] },
    { label: 'Conjuração', keys: ['spellcastingProgression', 'spellcastingAbility'] },
  ],
  // Species and background traits are host-projected scalar summaries.
  // Upstream represents many of these through advancement documents.
  species: [
    { label: 'Detalhes da espécie', keys: ['creatureType', 'size', 'speed', 'darkvision', 'languages'] },
  ],
  background: [
    { label: 'Detalhes do antecedente', keys: ['abilityScores', 'originFeat', 'skills', 'tool'] },
    { label: 'Equipamento inicial', keys: ['startingEquipment'] },
  ],
  facility: [
    { label: 'Detalhes da instalação', keys: ['facilityType', 'facilitySize', 'minLevel', 'order', 'hirelings', 'defenders', 'disabled'],
      split: { label: 'Ocupantes', keys: ['hirelings', 'defenders'] } },
  ],
  renown: [
    { label: 'Renome', keys: ['renownLevel', 'organization', 'rank', 'benefits'],
      split: { label: 'Modificador de renome', keys: ['renownLevel', 'organization'] } },
  ],
};

const PHYSICAL_SUBTYPES = new Set<TidyItemSubtype>(['weapon', 'equipment', 'consumable', 'tool', 'loot']);
const EXTRA_NATIVE_LABELS: Readonly<Record<string,string>> = {
  ammunition:'Munição', baseItemId:'Item base', magicCategory:'Categoria mágica', usesMax:'Cargas máximas',
  recovery:'Recuperação', shieldBonus:'Bônus de CA', saveDc:'CD', attackBonus:'Bônus de ataque',
  classes:'Classes', area:'Área', movement:'Outros deslocamentos', senses:'Outros sentidos',
  utilize:'Utilizar', craft:'Fabricação', scrollLevel:'Círculo do pergaminho', trinket:'Entrada na tabela de bugigangas',
};
const isKnown = (value: unknown) => value !== undefined && value !== '';
export function visibleItemDetailGroups(subtype:TidyItemSubtype,details:Readonly<Record<string,unknown>>,knownOnly:boolean):DetailGroup[] {
  return ITEM_DETAIL_GROUPS[subtype].map(group=>{
    const keys = group.keys.filter(key=>!knownOnly||isKnown(details[key]));
    const splitKeys = group.split?.keys.filter(key=>keys.includes(key));
    return {label:group.label,keys,...(group.split&&splitKeys?.length?{split:{label:group.split.label,keys:splitKeys}}:{})};
  }).filter(group=>group.keys.length);
}
type PhysicalSummary = Pick<TidyItemSheetData, 'quantity' | 'weight' | 'price' | 'rarity'>;

export function physicalDetailRows(subtype: TidyItemSubtype, summary: PhysicalSummary | undefined, knownOnly = false): readonly { label: string; value: string }[] {
  if (!PHYSICAL_SUBTYPES.has(subtype) || !summary) return [];
  const { quantity, weight, price, rarity } = summary;
  return [
    { label: 'Quantidade', value: quantity === undefined ? '—' : String(quantity) },
    { label: 'Peso', value: weight === undefined ? '—' : weight + ' lb' },
    { label: 'Valor', value: price === undefined ? '—' : price.value + ' ' + price.denomination },
    { label: 'Raridade', value: rarity ?? '—' },
  ].filter(row=>!knownOnly||row.value!=='—');
}

export interface ItemSubtypeDetailsProps {
  subtype: TidyItemSubtype;
  physicalSummary?: PhysicalSummary;
  details: Readonly<Record<string, string | number | boolean | undefined>>;
  editable: boolean;
  onChangeDetail?: (key: string, value: string | number | boolean) => void;
  /** A kind outside the subtypes: only `details`, read-only, under this label. */
  customKind?: string;
  /** Native definition previews omit unavailable instance/Foundry fields. */
  knownOnly?: boolean;
}

export function ItemSubtypeDetails({ subtype, details, editable, onChangeDetail, physicalSummary, customKind, knownOnly = false }: ItemSubtypeDetailsProps) {
  const id = useId();
  const fields = ITEM_SUBTYPE_FIELDS[subtype];
  const groups = visibleItemDetailGroups(subtype,details,knownOnly);
  const physicalRows = physicalDetailRows(subtype, physicalSummary,knownOnly);
  const canEdit = editable && onChangeDetail !== undefined;
  const knownKeys = new Set(fields.map(field => field.key));
  const extraEntries = Object.entries(details).filter(([key, value]) => !knownKeys.has(key) && value !== undefined && value !== '');

  function renderField(field: ItemDetailFieldSpec, split = false) {
    const raw = details[field.key];
    const inputId = id + '-' + field.key;
    const change = (value: string | number | boolean) => { if (canEdit) onChangeDetail?.(field.key, value); };
    let control: ReactNode;
    if (!canEdit) {
      const label = raw === undefined || raw === '' ? '—' : field.kind === 'boolean' && typeof raw === 'boolean'
        ? (raw ? 'Sim' : 'Não') : field.options?.find(option => option.value === raw)?.label ?? (
          field.key==='ability' && typeof raw==='string' && Object.hasOwn(ABILITY_LABEL,raw) ? ABILITY_LABEL[raw as keyof typeof ABILITY_LABEL].long :
          field.key==='damageType' && typeof raw==='string' ? damageLabel(raw) : String(raw));
      control = <span className="font-data-medium color-text-default">{label}</span>;
    } else if (field.kind === 'boolean') {
      control = <input id={inputId} type="checkbox" checked={raw === true} onChange={event => change(event.target.checked)} />;
    } else if (field.kind === 'select' && field.options) {
      const value = typeof raw === 'string' ? raw : '';
      control = <select id={inputId} value={value} onChange={event => change(event.target.value)}>
        <option value="">—</option>
        {value && !field.options.some(option => option.value === value) && <option value={value} disabled>{value} (importado)</option>}
        {field.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>;
    } else if (field.kind === 'number') {
      control = <input id={inputId} type="number" value={typeof raw === 'number' || typeof raw === 'string' ? raw : ''}
        onChange={event => { const num = Number(event.target.value); if (Number.isFinite(num)) change(num); }} />;
    } else {
      control = <input id={inputId} type="text" placeholder={field.placeholder} value={raw === undefined ? '' : String(raw)}
        onChange={event => change(event.target.value)} />;
    }
    return <div key={field.key} className={'form-group' + (split ? ' label-top' : '')} data-field-path={field.key}>
      <label htmlFor={canEdit ? inputId : undefined}>{field.label}</label>
      <div className="form-fields">{control}</div>
    </div>;
  }
  const byKey = (key: string) => fields.find(field => field.key === key);
  const renderKeys = (keys: readonly string[]) => keys.map(key => { const field = byKey(key); return field ? renderField(field) : null; });
  const extras = extraEntries.map(([key, val]) => <div key={key} className="form-group">
    <label className="color-text-lighter">{knownOnly?EXTRA_NATIVE_LABELS[key]??key:key}</label>
    <div className="form-fields"><span className="font-data-medium color-text-default">{typeof val === 'boolean' ? (val ? 'Sim' : 'Não') : String(val)}</span></div>
  </div>);

  if (customKind !== undefined) {
    const rows = Object.entries(details).filter(([, value]) => value !== undefined && value !== '');
    return <div className="flexcol" data-tidy-sheet-part="item-subtype-details">
      <fieldset><legend>{customKind}</legend>{rows.map(([key, val]) => <div key={key} className="form-group">
        <label className="color-text-lighter">{knownOnly?EXTRA_NATIVE_LABELS[key]??key:key}</label>
        <div className="form-fields"><span className="font-data-medium color-text-default">{typeof val === 'boolean' ? (val ? 'Sim' : 'Não') : String(val)}</span></div>
      </div>)}</fieldset>
    </div>;
  }

  return <div className="flexcol" data-tidy-sheet-part="item-subtype-details" data-item-subtype={subtype}>
    {physicalRows.length > 0 && <fieldset data-tidy-sheet-part="physical-item-summary" disabled>
      {physicalRows.map(row => <div key={row.label} className="form-group" data-item-field={row.label==='Valor'?'price':row.label==='Peso'?'weight':row.label==='Quantidade'?'quantity':undefined}>
        <label>{row.label}</label>
        <div className="form-fields"><span className="font-data-medium color-text-default">{row.value}</span></div>
      </div>)}
    </fieldset>}
    {groups ? <>
      {groups.map(group => <fieldset key={group.label} disabled={!canEdit}>
        <legend>{group.label}</legend>
        {group.keys.map(key => {
          if (group.split?.keys.includes(key)) {
            if (key !== group.split.keys[0]) return null;
            const splitGroup = group.split;
            return <div key={key} className="form-group split-group">
              <label>{splitGroup.label}</label>
              <div className="form-fields">{splitGroup.keys.map(splitKey => {
                const field = byKey(splitKey);
                return field ? renderField(field, true) : null;
              })}</div>
            </div>;
          }
          const field = byKey(key);
          return field ? renderField(field) : null;
        })}
      </fieldset>)}
      {renderKeys(fields.filter(field => !ITEM_DETAIL_GROUPS[subtype].some(group => group.keys.includes(field.key)) && (!knownOnly || isKnown(details[field.key]))).map(field => field.key))}
    </> : <fieldset disabled={!canEdit}>{fields.map(field => renderField(field))}</fieldset>}
    {extras.length > 0 && <fieldset><legend>Dados adicionais</legend>{extras}</fieldset>}
  </div>;
}
