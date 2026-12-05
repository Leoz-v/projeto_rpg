import type { CraftChoice, CraftingData, CraftingProject, CraftRequirements } from '../schemas/crafting';
import { CraftingDataSchema } from '../schemas/crafting';
import type { Item, MagicItem } from '../schemas/item';
import type { Spell } from '../schemas/spell';
import data from '../srd/data/crafting.json';
import { costInCp } from './coins';
import { fitsBase } from './items';
import type { DerivedSheet } from './types';

/**
 * Fabricação (SRD 5.2.1, pp. 103 e 206-207; nota 0135): o plano de um
 * projeto (o tempo, o custo, as ferramentas, o Arcanismo e as magias), os
 * requisitos de quem faz e de quem ajuda, e o progresso em dias.
 */

export const CRAFTING: CraftingData = CraftingDataSchema.parse(data);

/** O nome da perícia nos requisitos. */
export const CRAFT_ARCANA_NAME = 'Arcanismo';
/** A chance de achar os materiais de um item mágico (em %): na cidade e nos outros povoados. */
export const MATERIALS_CHANCE = { city: 75, settlement: 25 } as const;

export interface CraftLookup {
  item: (id: string) => Item | undefined;
  spell: (id: string) => Spell | undefined;
}

/** O plano de um projeto: o que entra no inventário, o tempo, o custo (o do item base à parte) e os requisitos. */
export interface CraftPlan {
  kind: CraftingProject['kind'];
  name: string;
  itemId: string;
  variantId?: string | undefined;
  baseItemId?: string | undefined;
  spellId?: string | undefined;
  quantity: number;
  days: number;
  /** A matéria-prima, em peças de cobre. */
  costCp: number;
  /** O preço do item base (a arma, a armadura), pago inteiro, a menos que ele venha da mochila. */
  baseCostCp: number;
  requirements: CraftRequirements;
}

const nonmagicalTools = (itemId: string): string[] => CRAFTING.nonmagical.find((e) => e.itemId === itemId)?.tools ?? [];

/** O plano, ou o motivo de não dar. */
export function craftPlan(choice: CraftChoice, lookup: CraftLookup): CraftPlan | { problem: string } {
  switch (choice.kind) {
    case 'item': {
      const item = lookup.item(choice.itemId);
      if (!item || item.kind === 'magic_item') return { problem: 'Item comum não encontrado no equipamento' };
      if (!item.cost || item.cost.amount <= 0) return { problem: `${item.name} não tem preço: o mestre decide` };
      if (item.kind === 'gear' && item.service) return { problem: `${item.name} é um serviço` };
      const price = costInCp(item.cost);
      // Metade do preço (para baixo) e o preço em PO ÷ 10 dias (a fração vira um dia).
      return {
        kind: 'item',
        name: item.name,
        itemId: item.id,
        quantity: item.perPurchase ?? 1,
        days: Math.max(1, Math.ceil(price / 1000)),
        costCp: Math.floor(price / 2),
        baseCostCp: 0,
        requirements: { tools: nonmagicalTools(item.id), arcana: 'no', spells: [] },
      };
    }
    case 'healing_potion': {
      const potion = CRAFTING.potionOfHealing;
      return {
        kind: 'healing_potion',
        name: 'Potion of Healing',
        itemId: 'potion_of_healing',
        variantId: 'healing',
        quantity: 1,
        days: potion.days,
        costCp: potion.costGp * 100,
        baseCostCp: 0,
        requirements: { tools: [potion.toolId], arcana: 'no', spells: [] },
      };
    }
    case 'scroll': {
      const spell = lookup.spell(choice.spellId);
      if (!spell) return { problem: 'Magia não encontrada no compêndio' };
      const row = CRAFTING.scrollCosts.find((r) => r.level === spell.level);
      if (!row) return { problem: 'Círculo sem linha na tabela' };
      return {
        kind: 'scroll',
        name: `Spell Scroll (${spell.name})`,
        itemId: 'spell_scroll',
        variantId: spell.level === 0 ? 'cantrip' : `level_${spell.level}`,
        spellId: spell.id,
        quantity: 1,
        days: row.days,
        costCp: row.costGp * 100,
        baseCostCp: 0,
        requirements: { tools: CRAFTING.magicItemTools.scroll.tools, arcana: 'or_tool', spells: [spell.id] },
      };
    }
    case 'magic':
      return magicPlan(choice, lookup);
  }
}

function magicPlan(choice: Extract<CraftChoice, { kind: 'magic' }>, lookup: CraftLookup): CraftPlan | { problem: string } {
  const item = lookup.item(choice.itemId);
  if (item?.kind !== 'magic_item') return { problem: 'Item mágico não encontrado no compêndio' };
  if (item.category === 'scroll') return { problem: 'O Spell Scroll é escrito pela magia (escolha "Pergaminho")' };
  const variant = item.variants.find((v) => v.id === choice.variantId);
  if (item.variants.length > 0 && !variant) return { problem: `${item.name}: escolha a variante` };
  const rarity = variant?.rarity ?? item.rarity;
  const row = CRAFTING.magicItemCosts.find((r) => r.rarity === rarity);
  if (!row) return { problem: `${item.name}: ${rarity === 'artifact' ? 'um Artefato não se fabrica' : 'sem raridade na tabela'}` };
  const base = baseOf(item, choice.baseItemId, lookup);
  if (typeof base === 'string') return { problem: base };
  // Consumível (que não seja pergaminho): metade do tempo e do custo (o tempo, para cima).
  const half = item.consumable;
  const rule = CRAFTING.magicItemTools[item.category];
  const tools = [...rule.tools, ...(rule.base && base ? nonmagicalTools(base.id) : [])];
  const spells = item.casting?.spells.map((s) => s.spellId) ?? [];
  return {
    kind: 'magic',
    name: `${variant?.name ?? item.name}${base ? ` (${base.name})` : ''}`.slice(0, 200),
    itemId: item.id,
    ...(variant ? { variantId: variant.id } : {}),
    ...(base ? { baseItemId: base.id } : {}),
    quantity: 1,
    days: half ? Math.ceil(row.days / 2) : row.days,
    costCp: (half ? Math.floor(row.costGp / 2) : row.costGp) * 100,
    baseCostCp: base?.cost ? costInCp(base.cost) : 0,
    requirements: { tools: [...new Set(tools)], arcana: 'required', spells: [...new Set(spells)] },
  };
}

/** O item base escolhido (arma, armadura), conferido; `undefined` quando o item não pede; o motivo quando falta. */
function baseOf(item: MagicItem, baseItemId: string | undefined, lookup: CraftLookup): Item | undefined | string {
  if (!item.base) return undefined;
  const id = baseItemId ?? (item.base.ids.length === 1 ? item.base.ids[0] : undefined);
  if (id === undefined) return `${item.name}: escolha o item base`;
  const base = lookup.item(id);
  if (!base || !fitsBase(item, base)) return `${item.name}: item base inválido`;
  return base;
}

/**
 * O que falta para trabalhar no projeto. Quem faz precisa de uma das
 * ferramentas na mochila, com proficiência; quem ajuda, só da proficiência.
 * Nos itens mágicos, o Arcanismo; no pergaminho, o Arcanismo ou a
 * proficiência com a ferramenta (sem precisar dela na mochila). As magias,
 * preparadas.
 */
export function craftProblems(requirements: CraftRequirements, sheet: Pick<DerivedSheet, 'skills' | 'proficiencies' | 'spellcasting'>, carried: readonly string[] | undefined, names: { tool: (id: string) => string; spell: (id: string) => string }): string[] {
  const problems: string[] = [];
  const arcana = sheet.skills.arcana.proficiency !== 'none';
  const proficient = requirements.tools.filter((id) => sheet.proficiencies.tools.some((t) => t.id === id && t.level !== 'none'));
  const tools = requirements.tools.map(names.tool).join(' ou ');
  if (requirements.arcana === 'or_tool') {
    if (!arcana && proficient.length === 0) problems.push(`proficiência em ${CRAFT_ARCANA_NAME} ou com ${tools}`);
  } else {
    if (requirements.arcana === 'required' && !arcana) problems.push(`proficiência em ${CRAFT_ARCANA_NAME}`);
    if (requirements.tools.length === 0) problems.push('nenhuma ferramenta faz este item: o mestre decide');
    else if (proficient.length === 0) problems.push(`proficiência com ${tools}`);
    else if (carried && !proficient.some((id) => carried.includes(id))) problems.push(`${proficient.map(names.tool).join(' ou ')} na mochila`);
  }
  for (const id of requirements.spells) {
    if (!sheet.spellcasting.castable.some((s) => s.spellId === id && s.casters.length > 0)) problems.push(`${names.spell(id)} preparada`);
  }
  return problems;
}

/** A CD e o bônus de ataque de quem escreve o pergaminho: os da melhor forma de conjurar a magia. */
export function scribedScroll(sheet: Pick<DerivedSheet, 'spellcasting'>, spellId: string): { saveDc: number; attackBonus: number } | undefined {
  const caster = sheet.spellcasting.castable.find((s) => s.spellId === spellId)?.casters[0];
  return caster ? { saveDc: caster.saveDc, attackBonus: caster.attack.total } : undefined;
}

/** Os dias de trabalho depois de `days` dias com `workers` pessoas (quem faz e quem ajuda), sem passar do total. */
export function craftProgress(project: Pick<CraftingProject, 'daysDone' | 'daysTotal'>, days: number, workers: number): number {
  return Math.min(project.daysTotal, project.daysDone + Math.max(0, Math.trunc(days)) * Math.max(1, Math.trunc(workers)));
}
