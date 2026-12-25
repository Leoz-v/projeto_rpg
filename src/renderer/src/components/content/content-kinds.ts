import { spellDamageRows } from '../../tidy/quadrone/features/spell-damage-presentation';
import {
  AfflictionSchema, BackgroundSchema, ClassSchema, CreatureSchema, FeatSchema, HazardSchema, TrapSchema, type Affliction, type Hazard, type Trap, SpeciesSchema, SpellSchema, SubclassSchema, type Background, type Class, type Feat, type Grant, type Species, type Spell,
  type Subclass,
} from 'rules-engine/schemas';
import { ItemSchema } from 'rules-engine/schemas';
import { z } from 'zod';
import { editorErrorMap, localizedIssues } from './editor-validation';
import type { ContentKind, ContentPayload } from '../../../../shared/protocol';
import type { TidyItemSheetData } from '../../tidy';
import { toTidyDefinition } from '../tidy-definition';
import { valueLabel } from './labels';
import { COIN_LABEL } from '../roll-tables/generated';
import type { ContentRefs } from './references';
import type { JsonSchema, JsonValue } from './schema-form';


/**
 * Os tipos que a ferramenta de criação já edita (notas 0231 e 0234): o
 * schema do motor que valida, o modelo em branco e a projeção na ficha do
 * Tidy. Cada tipo novo entra aqui com o seu PR.
 */
export interface ContentEditorKind {
  kind: ContentKind;
  label: string;
  plural: string;
  /** Os textos com gênero: "Nova espécie", "Novo talento", "Publicadas", "esta espécie". */
  words: { new: string; published: string; this: string };
  /** O JSON Schema de entrada (com os padrões opcionais), para gerar os campos. */
  jsonSchema: () => JsonSchema;
  /** Valida a definição inteira; os problemas vêm com o caminho do campo. */
  validate: (value: JsonValue) => { ok: true; payload: ContentPayload } | { ok: false; issues: z.core.$ZodIssue[] };
  blank: (id: string, name: string) => JsonValue;
  /**
   * A ficha de item do Tidy, só para leitura: o que a definição mostra. Sem
   * ela, a moldura é a ficha de NPC com a prévia do bloco (criaturas, nota 0240).
   */
  project?: (value: JsonValue, refs?: ContentRefs) => TidyItemSheetData;
}

const schemas = new Map<ContentKind, JsonSchema>();
function jsonSchemaOf(kind: ContentKind, schema: z.ZodType): JsonSchema {
  let json = schemas.get(kind);
  if (!json) {
    json = z.toJSONSchema(schema, { unrepresentable: 'any', io: 'input' }) as JsonSchema;
    schemas.set(kind, json);
  }
  return json;
}

const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);

/** A visão no escuro concedida pela espécie, para o resumo da ficha. */
function darkvision(species: Partial<Species>): number | undefined {
  for (const level of species.levels ?? []) {
    for (const grant of level.grants) {
      const effects = grant.kind === 'effect' ? [grant.effect] : grant.kind === 'feature' ? grant.feature.effects : [];
      for (const effect of effects) {
        if (effect.type === 'grant_sense' && effect.sense === 'darkvision' && !effect.when) return effect.range;
      }
    }
  }
  return undefined;
}

/** Deslocamentos e sentidos concedidos diretamente, não derivados de escolhas. */
function speciesTraits(species: Partial<Species>) {
  const effects = (species.levels ?? []).flatMap(level => level.grants).flatMap(grant => grant.kind === 'effect' ? [grant.effect] : grant.kind === 'feature' ? grant.feature.effects : []).filter(effect => !effect.when);
  return {
    movement: effects.flatMap(effect => effect.type === 'grant_speed' ? [({fly:'Voo',swim:'Natação',climb:'Escalada',burrow:'Escavação'}[effect.speed]) + ': ' + (typeof effect.value === 'number' ? String(effect.value) + ' ft' : 'Igual à caminhada')] : []).join('; ') || undefined,
    senses: effects.flatMap(effect => effect.type === 'grant_sense' && effect.sense !== 'darkvision' ? [valueLabel(effect.sense) + ': ' + String(effect.range) + ' ft'] : []).join('; ') || undefined,
  };
}

export const SPECIES_EDITOR: ContentEditorKind = {
  kind: 'species',
  label: 'Espécie',
  plural: 'Espécies',
  words: { new: 'Nova espécie', published: 'Publicadas', this: 'esta espécie' },
  jsonSchema: () => jsonSchemaOf('species', SpeciesSchema),
  validate: (value) => {
    const parsed = SpeciesSchema.safeParse(value, { error: editorErrorMap });
    return parsed.success ? { ok: true, payload: { kind: 'species', definition: parsed.data } } : { ok: false, issues: localizedIssues(parsed.error.issues) };
  },
  blank: (id, name) => ({ id, name, description: '', creatureType: 'humanoid', sizes: ['medium'], speed: 30, levels: [] }),
  project: (value) => {
    const parsed = SpeciesSchema.safeParse(value);
    const species: Partial<Species> = parsed.success ? parsed.data : {};
    const source = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const sizes = species.sizes ?? [];
    const vision = darkvision(species);
    const description = text(source.description);
    return {
      id: text(source.id) ?? 'homebrew_species',
      name: text(source.name) ?? 'Espécie sem nome',
      subtype: 'species',
      ...(description ? { description } : {}),
      details: {
        creatureType: species.creatureType ? valueLabel(species.creatureType) : undefined,
        size: sizes.map(size => valueLabel(size)).join(' ou ') || undefined,
        speed: species.speed,
        darkvision: vision,
        ...speciesTraits(species),
      },
    };
  },
};

/** Apenas concessões diretas: não atribuir todas as alternativas escolhíveis. */
function proficiencies(grants: readonly Grant[], category: string, refs?: ContentRefs): string {
  return [...new Set(grants.flatMap(grant => grant.kind === 'effect' ? [grant.effect] : grant.kind === 'feature' ? grant.feature.effects : [])
    .flatMap(effect => effect.type === 'grant_proficiency' && effect.category === category && !effect.when ? [category==='tool' ? refs?.items.find(item=>item.id===effect.id)?.name ?? effect.id : valueLabel(effect.id)] : []))].join(', ');
}

const sourceOf = (value: JsonValue): Record<string, JsonValue> => (value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {});

export const BACKGROUND_EDITOR: ContentEditorKind = {
  kind: 'background',
  label: 'Antecedente',
  plural: 'Antecedentes',
  words: { new: 'Novo antecedente', published: 'Publicados', this: 'este antecedente' },
  jsonSchema: () => jsonSchemaOf('background', BackgroundSchema),
  validate: (value) => {
    const parsed = BackgroundSchema.safeParse(value, { error: editorErrorMap });
    return parsed.success ? { ok: true, payload: { kind: 'background', definition: parsed.data } } : { ok: false, issues: localizedIssues(parsed.error.issues) };
  },
  blank: (id, name) => ({ id, name, description: '', abilityOptions: ['str', 'dex', 'con'], levels: [] }),
  project: (value, refs) => {
    const parsed = BackgroundSchema.safeParse(value);
    const background: Partial<Background> = parsed.success ? parsed.data : {};
    const source = sourceOf(value);
    const grants = (background.levels ?? []).flatMap(level => level.grants);
    const feat = grants.find(grant => grant.kind === 'feat');
    const description = text(source.description);
    return {
      id: text(source.id) ?? 'homebrew_background',
      name: text(source.name) ?? 'Antecedente sem nome',
      subtype: 'background',
      ...(description ? { description } : {}),
      details: {
        abilityScores: (background.abilityOptions ?? []).map(ability => valueLabel(ability)).join(', ') || undefined,
        originFeat: feat?.kind === 'feat' ? refs?.feats.find(entry => entry.id === feat.featId)?.name ?? valueLabel(feat.featId) : undefined,
        skills: proficiencies(grants, 'skill') || undefined,
        tool: proficiencies(grants, 'tool', refs) || undefined,
        startingEquipment: (background.levels ?? []).filter(level => level.level === 1).flatMap(level => level.grants).flatMap(grant => grant.kind === 'equipment' ? [grant.name + ': ' + [...grant.items.map(item => (refs?.items.find(entry => entry.id === item.itemId)?.name ?? item.itemId) + ' × ' + String(item.quantity)), ...Object.entries(grant.currency ?? {}).flatMap(([coin, amount]) => amount > 0 ? [String(amount) + ' ' + COIN_LABEL[coin as keyof typeof COIN_LABEL]] : [])].join(', ')] : []).join(' · ') || undefined,
      },
    };
  },
};

const FEAT_TYPE: Record<Feat['category'], string> = { origin: 'origin', general: 'general', fighting_style: 'fightingStyle', epic_boon: 'epicBoon' };

/** O pré-requisito escrito, para o resumo da ficha. */
function prerequisiteText(prerequisite: Feat['prerequisite']): string | undefined {
  if (!prerequisite) return undefined;
  const parts = [
    prerequisite.minLevel ? `Nível ${prerequisite.minLevel}+` : undefined,
    Object.entries(prerequisite.anyAbilityAtLeast ?? {}).map(([ability, score]) => `${valueLabel(ability)} ${score}`).join(' ou ') || undefined,
    prerequisite.feature ? valueLabel(prerequisite.feature) : undefined,
  ];
  return parts.filter(Boolean).join(', ') || undefined;
}

export const FEAT_EDITOR: ContentEditorKind = {
  kind: 'feat',
  label: 'Talento',
  plural: 'Talentos',
  words: { new: 'Novo talento', published: 'Publicados', this: 'este talento' },
  jsonSchema: () => jsonSchemaOf('feat', FeatSchema),
  validate: (value) => {
    const parsed = FeatSchema.safeParse(value, { error: editorErrorMap });
    return parsed.success ? { ok: true, payload: { kind: 'feat', definition: parsed.data } } : { ok: false, issues: localizedIssues(parsed.error.issues) };
  },
  blank: (id, name) => ({ id, name, description: '', category: 'general', repeatable: false, grants: [] }),
  project: (value) => {
    const parsed = FeatSchema.safeParse(value);
    const feat: Partial<Feat> = parsed.success ? parsed.data : {};
    const source = sourceOf(value);
    const description = text(source.description);
    return {
      id: text(source.id) ?? 'homebrew_feat',
      name: text(source.name) ?? 'Talento sem nome',
      subtype: 'feat',
      ...(description ? { description } : {}),
      ...(feat.chatDescription === undefined ? {} : { chatDescription: feat.chatDescription }),
      details: {
        featType: feat.category ? FEAT_TYPE[feat.category] : undefined,
        prerequisites: prerequisiteText(feat.prerequisite),
        repeatable: feat.repeatable,
      },
    };
  },
};

export const CLASS_EDITOR: ContentEditorKind = {
  kind: 'class',
  label: 'Classe',
  plural: 'Classes',
  words: { new: 'Nova classe', published: 'Publicadas', this: 'esta classe' },
  jsonSchema: () => jsonSchemaOf('class', ClassSchema),
  validate: (value) => {
    const parsed = ClassSchema.safeParse(value, { error: editorErrorMap });
    return parsed.success ? { ok: true, payload: { kind: 'class', definition: parsed.data } } : { ok: false, issues: localizedIssues(parsed.error.issues) };
  },
  blank: (id, name) => ({
    id, name, description: '', hitDie: 8, primaryAbilities: ['str'], primaryAbilityMode: 'all', startingGrants: [], multiclassGrants: [], levels: [],
  }),
  project: (value) => {
    const parsed = ClassSchema.safeParse(value);
    const cls: Partial<Class> = parsed.success ? parsed.data : {};
    const source = sourceOf(value);
    const description = text(source.description);
    return {
      id: text(source.id) ?? 'homebrew_class',
      name: text(source.name) ?? 'Classe sem nome',
      subtype: 'class',
      ...(description ? { description } : {}),
      details: {
        hitDie: cls.hitDie ? `d${cls.hitDie}` : undefined,
        primaryAbility: (cls.primaryAbilities ?? []).map(ability => valueLabel(ability)).join(cls.primaryAbilityMode === 'any' ? ' ou ' : ' e ') || undefined,
        spellcastingProgression: cls.spellcasting?.progression ?? (parsed.success ? 'none' : undefined),
        spellcastingAbility: cls.spellcasting ? valueLabel(cls.spellcasting.ability) : undefined,
      },
    };
  },
};

export const SUBCLASS_EDITOR: ContentEditorKind = {
  kind: 'subclass',
  label: 'Subclasse',
  plural: 'Subclasses',
  words: { new: 'Nova subclasse', published: 'Publicadas', this: 'esta subclasse' },
  jsonSchema: () => jsonSchemaOf('subclass', SubclassSchema),
  validate: (value) => {
    const parsed = SubclassSchema.safeParse(value, { error: editorErrorMap });
    return parsed.success ? { ok: true, payload: { kind: 'subclass', definition: parsed.data } } : { ok: false, issues: localizedIssues(parsed.error.issues) };
  },
  blank: (id, name) => ({ id, name, description: '', classId: 'fighter', levels: [] }),
  project: (value, refs) => {
    const parsed = SubclassSchema.safeParse(value);
    const subclass: Partial<Subclass> = parsed.success ? parsed.data : {};
    const source = sourceOf(value);
    const description = text(source.description);
    const classId = subclass.classId ?? text(source.classId);
    return {
      id: text(source.id) ?? 'homebrew_subclass',
      name: text(source.name) ?? 'Subclasse sem nome',
      subtype: 'subclass',
      ...(description ? { description } : {}),
      details: {
        classIdentifier: classId ? refs?.classes.find(cls => cls.id === classId)?.name ?? classId : undefined,
      },
    };
  },
};

/** As escolas como a ficha do Tidy as lista. */
const SCHOOL_CODE: Record<Spell['school'], string> = {
  abjuration: 'abj', conjuration: 'con', divination: 'div', enchantment: 'enc', evocation: 'evo', illusion: 'ill', necromancy: 'nec', transmutation: 'trs',
};

function spellAreaText(area: Spell['area']): string | undefined {
  if (!area) return undefined;
  const label = valueLabel(area.shape);
  switch (area.shape) {
    case 'sphere': case 'emanation': return label + ': ' + String(area.radius) + ' ft';
    case 'cylinder': return label + ': ' + String(area.radius) + ' × ' + String(area.height) + ' ft';
    case 'cone': return label + ': ' + String(area.length) + ' ft';
    case 'line': return label + ': ' + String(area.length) + ' × ' + String(area.width) + ' ft';
    case 'cube': return label + ': ' + String(area.size) + ' ft';
  }
}

export const SPELL_EDITOR: ContentEditorKind = {
  kind: 'spell',
  label: 'Magia',
  plural: 'Magias',
  words: { new: 'Nova magia', published: 'Publicadas', this: 'esta magia' },
  jsonSchema: () => jsonSchemaOf('spell', SpellSchema),
  validate: (value) => {
    const parsed = SpellSchema.safeParse(value, { error: editorErrorMap });
    return parsed.success ? { ok: true, payload: { kind: 'spell', definition: parsed.data } } : { ok: false, issues: localizedIssues(parsed.error.issues) };
  },
  blank: (id, name) => ({
    id, name, level: 1, school: 'evocation', castingTime: 'Action', range: '60 feet', components: { verbal: true, somatic: true },
    duration: 'Instantaneous', concentration: false, ritual: false, classes: [], description: name, resolution: [],
  }),
  project: (value, refs) => {
    const parsed = SpellSchema.safeParse(value);
    const spell: Partial<Spell> = parsed.success ? parsed.data : {};
    const source = sourceOf(value);
    const description = text(source.description);
    // Header metadata stays useful even while an unrelated draft field is invalid.
    const level = typeof source.level === 'number' && Number.isInteger(source.level) && source.level >= 0 && source.level <= 9 ? source.level : undefined;
    const school = typeof source.school === 'string' && Object.hasOwn(SCHOOL_CODE, source.school) ? SCHOOL_CODE[source.school as Spell['school']] : undefined;
    const classes = Array.isArray(source.classes) ? source.classes.flatMap(id => typeof id === 'string' && id ? [refs?.classes.find(entry => entry.id === id)?.name ?? valueLabel(id)] : []) : [];
    const components = spell.components
      ? [spell.components.verbal ? 'V' : '', spell.components.somatic ? 'S' : '', spell.components.material ? 'M' : ''].filter(Boolean).join(', ')
      : undefined;
    return {
      id: text(source.id) ?? 'homebrew_spell',
      name: text(source.name) ?? 'Magia sem nome',
      subtype: 'spell',
      spellHeader: { baseDamage: spell.resolution?.flatMap(part => 'damage' in part ? spellDamageRows(part.damage) : []) },
      ...(description ? { description } : {}),
      ...(spell.chatDescription === undefined ? {} : { chatDescription: spell.chatDescription }),
      details: {
        level,
        school,
        castingTime: spell.castingTime,
        range: spell.range,
        duration: spell.duration,
        components: components || undefined,
        materials: spell.components?.material,
        materialSupply: spell.materialRequirements?.map(row => (refs?.items.find(item => item.id === row.itemId)?.name ?? valueLabel(row.itemId)) + ' ×' + String(row.quantity) + (row.costGp ? ' (' + String(row.costGp) + ' PO)' : '') + (row.consumed ? ' · Consumido' : ' · Reutilizável')).join('; '),
        concentration: spell.concentration,
        ritual: spell.ritual,
        area: spellAreaText(spell.area),
        classes: [...new Set(classes)].join(", ") || undefined,
      },
    };
  },
};

/** Criaturas: a moldura é a ficha de NPC do Tidy com a prévia do bloco montada pelo processo main (nota 0240). */
export const CREATURE_EDITOR: ContentEditorKind = {
  kind: 'creature',
  label: 'Criatura',
  plural: 'Criaturas',
  words: { new: 'Nova criatura', published: 'Publicadas', this: 'esta criatura' },
  jsonSchema: () => jsonSchemaOf('creature', CreatureSchema),
  validate: (value) => {
    const parsed = CreatureSchema.safeParse(value, { error: editorErrorMap });
    return parsed.success ? { ok: true, payload: { kind: 'creature', definition: parsed.data } } : { ok: false, issues: localizedIssues(parsed.error.issues) };
  },
  blank: (id, name) => ({
    id, name, size: ['medium'], type: 'humanoid', ac: 10, initiative: 0, hp: { average: 4, formula: '1d8' }, speed: { walk: 30 },
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, passivePerception: 10, cr: 0, xp: 10, actions: [],
  }),
};

/** A ficha de item do Tidy com um tipo fora dos itens: o rótulo, o ícone e os dados (nota 0243). */
function customSheet(value: JsonValue, fallback: string, kind: { label: string; icon: string }, details: Record<string, string | number | boolean | undefined>): TidyItemSheetData {
  const source = sourceOf(value);
  const description = text(source.description);
  return {
    id: text(source.id) ?? 'homebrew_entry',
    name: text(source.name) ?? fallback,
    subtype: 'feat',
    customKind: kind,
    ...(description ? { description } : {}),
    details,
  };
}

const save = (value: { ability: string; dc: number } | undefined): string | undefined => (value ? `${valueLabel(value.ability)} CD ${value.dc}` : undefined);

export const TRAP_EDITOR: ContentEditorKind = {
  kind: 'trap',
  label: 'Armadilha',
  plural: 'Armadilhas',
  words: { new: 'Nova armadilha', published: 'Publicadas', this: 'esta armadilha' },
  jsonSchema: () => jsonSchemaOf('trap', TrapSchema),
  validate: (value) => {
    const parsed = TrapSchema.safeParse(value, { error: editorErrorMap });
    return parsed.success ? { ok: true, payload: { kind: 'trap', definition: parsed.data } } : { ok: false, issues: localizedIssues(parsed.error.issues) };
  },
  blank: (id, name) => ({
    id, name, severity: 'Nuisance Trap (Levels 1-4)', levels: '1-4', trigger: 'Uma criatura pisa na placa de pressão.', duration: 'Instantaneous',
    targets: 'creature', size: 5, tiers: [], description: name,
  }),
  project: (value) => {
    const parsed = TrapSchema.safeParse(value);
    const trap: Partial<Trap> = parsed.success ? parsed.data : {};
    return customSheet(value, 'Armadilha sem nome', { label: 'Armadilha', icon: 'fas fa-dungeon' }, {
      Gravidade: trap.severity, Níveis: trap.levels, Gatilho: trap.trigger, Duração: trap.duration,
      Alvo: trap.targets ? (trap.targets === 'area' ? 'Todos na área' : 'Quem a dispara') : undefined,
      'Tamanho (ft)': trap.size, Salvaguarda: save(trap.effect?.save), 'Volta a valer': trap.resets,
    });
  },
};

const EVERY: Record<NonNullable<Hazard['every']>, string> = { turn: 'A cada turno', minute: 'A cada minuto', hour: 'A cada hora', day: 'A cada dia' };

export const HAZARD_EDITOR: ContentEditorKind = {
  kind: 'hazard',
  label: 'Perigo',
  plural: 'Perigos',
  words: { new: 'Novo perigo', published: 'Publicados', this: 'este perigo' },
  jsonSchema: () => jsonSchemaOf('hazard', HazardSchema),
  validate: (value) => {
    const parsed = HazardSchema.safeParse(value, { error: editorErrorMap });
    return parsed.success ? { ok: true, payload: { kind: 'hazard', definition: parsed.data } } : { ok: false, issues: localizedIssues(parsed.error.issues) };
  },
  blank: (id, name) => ({ id, name, group: 'hazard', apply: { kind: 'note' }, description: name }),
  project: (value) => {
    const parsed = HazardSchema.safeParse(value);
    const hazard: Partial<Hazard> = parsed.success ? parsed.data : {};
    const apply = hazard.apply;
    return customSheet(value, 'Perigo sem nome', { label: 'Perigo', icon: 'fas fa-triangle-exclamation' }, {
      Grupo: hazard.group ? valueLabel(hazard.group) : undefined, Repete: hazard.every ? EVERY[hazard.every] : undefined,
      Efeito: apply ? valueLabel(apply.kind) : undefined, Salvaguarda: apply?.kind === 'save' ? save(apply) : undefined,
    });
  },
};

export const AFFLICTION_EDITOR: ContentEditorKind = {
  kind: 'affliction',
  label: 'Maldição ou contágio',
  plural: 'Maldições e contágios',
  words: { new: 'Nova maldição ou contágio', published: 'Publicados', this: 'esta maldição ou contágio' },
  jsonSchema: () => jsonSchemaOf('affliction', AfflictionSchema),
  validate: (value) => {
    const parsed = AfflictionSchema.safeParse(value, { error: editorErrorMap });
    return parsed.success ? { ok: true, payload: { kind: 'affliction', definition: parsed.data } } : { ok: false, issues: localizedIssues(parsed.error.issues) };
  },
  blank: (id, name) => ({ id, name, kind: 'curse', immuneSpecies: [], symptoms: { conditions: [] }, endedBy: ['remove_curse'], notes: [], description: name }),
  project: (value) => {
    const parsed = AfflictionSchema.safeParse(value);
    const affliction: Partial<Affliction> = parsed.success ? parsed.data : {};
    const label = affliction.kind === 'contagion' ? 'Contágio' : 'Maldição';
    return customSheet(value, `${label} sem nome`, { label, icon: 'fas fa-skull' }, {
      Exposição: save(affliction.infection), Incubação: affliction.incubation ? `${affliction.incubation} dias` : undefined,
      Sintomas: affliction.symptoms?.conditions.map(condition => valueLabel(condition)).join(', ') || undefined,
      Combater: save(affliction.fight), 'Acaba ao amanhecer': affliction.endsAtDawn,
    });
  },
};

/** Um registro qualquer para a projeção: a ficha só usa a definição. */
const PREVIEW_RECORD_ID = '00000000-0000-4000-8000-000000000000';

/**
 * Itens (nota 0248): o formulário gerado edita a mecânica de um item já
 * publicado. Criar e publicar itens continua na seção "Itens homebrew"
 * (notas 0187 a 0209), por isso o tipo fica fora de `CONTENT_EDITORS`.
 */
export const ITEM_EDITOR: ContentEditorKind = {
  kind: 'item',
  label: 'Item',
  plural: 'Itens',
  words: { new: 'Novo item', published: 'Publicados', this: 'este item' },
  jsonSchema: () => jsonSchemaOf('item', ItemSchema),
  validate: (value) => {
    const parsed = ItemSchema.safeParse(value, { error: editorErrorMap });
    return parsed.success ? { ok: true, payload: { kind: 'item', definition: parsed.data } } : { ok: false, issues: localizedIssues(parsed.error.issues) };
  },
  blank: (id, name) => ({ id, name, kind: 'gear', weight: 0, description: name }),
  project: (value, refs) => {
    const parsed = ItemSchema.safeParse(value);
    if (parsed.success) {
      const item = parsed.data;
      const projected = toTidyDefinition({ id: PREVIEW_RECORD_ID, revision: 1, definition: item });
      const details = { ...projected.details };
      if (item.kind==='weapon' && item.ammunition) details.ammunition=refs?.items.find(entry=>entry.id===item.ammunition)?.name??item.ammunition;
      if (typeof details.baseItemId==='string') details.baseItemId=refs?.items.find(entry=>entry.id===details.baseItemId)?.name??details.baseItemId;
      if (item.kind === 'armor') {
        details.armorType = item.category;
        details.strengthReq = item.strength;
        const bases = item.effects.filter(effect => effect.type === 'set_base_ac' && !effect.when);
        const base = bases[0];
        if (bases.length === 1 && base?.type === 'set_base_ac') {
          details.baseAc = base.base;
          details.maxDex = base.dexCap;
        }
        if (item.category === 'shield') {
          if (bases.length === 0) delete details.baseAc;
          const bonuses = item.effects.flatMap(effect => effect.type === 'flat_bonus' && effect.target === 'ac' && typeof effect.value === 'number' && !effect.when ? [effect.value] : []);
          if (bonuses.length === 1) details.shieldBonus = bonuses[0];
        }
        if (item.effects.some(effect => effect.type === 'disadvantage' && effect.target === 'skill.stealth' && !effect.when)) details.stealthDisadvantage = true;
      }
      if (item.kind === 'magic_item') {
        details.magicCategory = item.category;
        details.usesMax = item.charges?.max;
        details.recovery = item.charges?.regain ?? item.charges?.regainDice;
        details.saveDc = item.casting?.saveDc;
        details.attackBonus = item.casting?.attackBonus;
        if (item.category === 'weapon') projected.subtype = 'weapon';
      }
      return { ...projected, id: item.id, details };
    }
    const source = sourceOf(value);
    const description = text(source.description);
    return { id: text(source.id) ?? 'homebrew_item', name: text(source.name) ?? 'Item sem nome', subtype: 'loot', ...(description ? { description } : {}) };
  },
};

/** O editor de um tipo, inclusive o de itens. */
export const contentEditorOf = (kind: ContentKind): ContentEditorKind | undefined =>
  kind === 'item' ? ITEM_EDITOR : CONTENT_EDITORS.find(editor => editor.kind === kind);

export const CONTENT_EDITORS: readonly ContentEditorKind[] = [
  SPECIES_EDITOR, BACKGROUND_EDITOR, FEAT_EDITOR, CLASS_EDITOR, SUBCLASS_EDITOR, SPELL_EDITOR, CREATURE_EDITOR, TRAP_EDITOR, HAZARD_EDITOR, AFFLICTION_EDITOR,
];

/** Um identificador homebrew novo, único na campanha. */
export const newContentId = (): string => 'homebrew_' + crypto.randomUUID().replaceAll('-', '');
