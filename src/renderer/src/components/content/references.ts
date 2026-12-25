import { nameOf } from '../sheet-labels';
import type { JsonSchema } from './schema-form';

/**
 * Referências com nomes (notas 0238 e 0239): os campos que citam outras
 * entradas viram listas de opções com os nomes do SRD e da campanha, em
 * qualquer profundidade do schema (concessões, opções de escolha, invocações).
 */

export interface ContentRef { id: string; name: string; draft?: boolean }

export interface ContentRefs {
  classes: readonly ContentRef[];
  spells: readonly ContentRef[];
  feats: readonly ContentRef[];
  creatures: readonly ContentRef[];
  items: readonly ContentRef[];
  species: readonly ContentRef[];
}

export const EMPTY_REFS: ContentRefs = { classes: [], spells: [], feats: [], creatures: [], items: [], species: [] };

/** O campo de um identificador e a lista que ele cita. */
const SINGLE: Readonly<Record<string, keyof ContentRefs>> = { classId: 'classes', spellId: 'spells', featId: 'feats', monsterId: 'creatures', itemId: 'items', baseItemId: 'items', ammunition: 'items' };
/** As listas de identificadores: as listas de magias, as classes de uma magia. */
const MULTIPLE: Readonly<Record<string, keyof ContentRefs>> = {
  lists: 'classes', classes: 'classes', spellIds: 'spells', endedBy: 'spells', monsters: 'creatures', immuneSpecies: 'species',
};

/** Uma lista de opções fixas com os nomes; rascunhos marcados. */
export function referenceChoice(options: readonly ContentRef[]): JsonSchema {
  return { type: 'string', oneOf: options.map(option => ({ const: option.id, title: option.draft ? `${option.name} (rascunho)` : option.name })) };
}

const isString = (node: JsonSchema): boolean => node.type === 'string' && node.oneOf === undefined && node.enum === undefined;

/** O schema com as referências trocadas por listas. Uma lista vazia (ainda carregando) deixa o campo de texto. */
export function withReferences(schema: JsonSchema, refs: ContentRefs): JsonSchema {
  const choices = new Map<keyof ContentRefs, JsonSchema>();
  const choiceOf = (list: keyof ContentRefs): JsonSchema | undefined => {
    if (refs[list].length === 0) return undefined;
    let choice = choices.get(list);
    if (!choice) { choice = referenceChoice(refs[list]); choices.set(list, choice); }
    return choice;
  };
  const itemNames = Object.fromEntries(refs.items.map(item => [item.id,item.name]));
  const weaponNames = {...itemNames,simple:nameOf('simple',{}),martial:nameOf('martial',{})};
  const armorNames = Object.fromEntries(['light','medium','heavy','shield','self'].map(id=>[id,id==='self'?'Este item':nameOf(id,{})]));
  const property = (key: string, node: JsonSchema, parent: JsonSchema): JsonSchema => {
    if (key === 'id' && parent.properties?.type?.const === 'grant_proficiency') {
      const category = parent.properties.category?.const;
      if (category === 'tool' || category === 'weapon' || category === 'armor') {
        // Proficiencies may reference free/native IDs. Keep the input valid
        // and resolve the actual catalogue name without narrowing the schema.
        const names = category === 'armor' ? armorNames : category === 'weapon' ? weaponNames : itemNames;
        return {...node, referenceNames:names};
      }
    }
    if (key === 'ids' && parent.properties?.kind?.enum?.includes('weapon') && parent.properties.categories) {
      const choice = choiceOf('items');
      if (choice && node.type === 'array') return {...node,items:choice};
    }
    const single = SINGLE[key];
    if (single && isString(node)) return choiceOf(single) ?? node;
    const multiple = MULTIPLE[key];
    const items = typeof node.items === 'object' ? node.items : undefined;
    if (multiple && node.type === 'array' && items && isString(items)) {
      const choice = choiceOf(multiple);
      return choice ? { ...node, items: choice } : node;
    }
    return walk(node);
  };
  const walk = (node: JsonSchema): JsonSchema => {
    const next: JsonSchema = { ...node };
    if (node.properties) next.properties = Object.fromEntries(Object.entries(node.properties).map(([key, child]) => [key, property(key, child, node)]));
    if (typeof node.items === 'object') next.items = walk(node.items);
    if (node.prefixItems) next.prefixItems = node.prefixItems.map(walk);
    if (node.oneOf) next.oneOf = node.oneOf.map(walk);
    if (node.anyOf) next.anyOf = node.anyOf.map(walk);
    if (typeof node.additionalProperties === 'object') next.additionalProperties = walk(node.additionalProperties);
    if (node.$defs) next.$defs = Object.fromEntries(Object.entries(node.$defs).map(([key, child]) => [key, walk(child)]));
    return next;
  };
  return walk(schema);
}
