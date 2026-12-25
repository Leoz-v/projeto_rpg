import { hasActivityUses, type CraftingProject, craftPlan, craftProblems, craftProgress, MATERIALS_CHANCE, payCoins, scribedScroll } from 'rules-engine';
import { type ChatEntry, type IntentData, MAX_CRAFTING_PROJECTS, MAX_INVENTORY_ITEMS, type PatchOp, type Role, type SessionCharacter, toPointer } from '../../shared/protocol';
import { inventoryEntry } from './characters';
import { type InventoryEntry, notAllowed, type SessionContext, violation } from './context';

/**
 * Fabricação (nota 0135): o projeto fica no personagem, com os dias de
 * trabalho somados. O Host confere os requisitos (o mestre pode liberar),
 * cobra a matéria-prima ao começar, rola os materiais do item mágico e, no
 * fim, põe o item no inventário. Funções do executor da sessão.
 */

type Entry = Extract<ChatEntry, { kind: 'crafting' }>;

const PLACE_NAME = { city: 'na cidade', settlement: 'no povoado' } as const;

function gp(cp: number): string {
  const value = cp / 100;
  return `${Number.isInteger(value) ? value.toLocaleString('pt-BR') : value.toFixed(2).replace('.', ',')} PO`;
}

function entry(ctx: SessionContext, playerId: string, character: SessionCharacter, itemName: string, event: Entry['event'], notes: readonly string[], progress?: Entry['progress'], materialsRoll?: Entry['materialsRoll']): PatchOp {
  return ctx.appendChat({
    kind: 'crafting',
    ...ctx.entryBase(playerId),
    characterId: character.id,
    characterName: character.name,
    itemName: itemName.slice(0, 200),
    event,
    ...(progress ? { progress } : {}),
    ...(materialsRoll !== undefined ? { materialsRoll } : {}),
    notes: notes.slice(0, 50).map((n) => n.slice(0, 200)),
  });
}

const names = (ctx: SessionContext) => ({ tool: (id: string): string => ctx.deps.item(id)?.name ?? id, spell: (id: string): string => ctx.deps.spell(id)?.name ?? id });

/** O que falta para quem faz (a ferramenta na mochila) ou para quem ajuda (só a proficiência). */
function problemsOf(ctx: SessionContext, character: SessionCharacter, requirements: CraftingProject['requirements'], helper: boolean): string[] {
  const sheet = ctx.deps.characterSheet(character);
  if (!sheet) return ['a ficha completa'];
  const carried = helper ? undefined : character.inventory.items.map((e) => e.itemId);
  // Quem ajuda não precisa das magias: só quem faz as tem preparadas.
  return craftProblems(helper ? { ...requirements, spells: [] } : requirements, sheet, carried, names(ctx));
}

/** Começa um projeto: confere, paga e (no item mágico) rola os materiais. */
export function startCrafting(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'craft.start'>): PatchOp[] {
  const character = ctx.ownCharacter(playerId, role, data.characterId);
  if (data.override && role !== 'gm') throw notAllowed('Só o mestre libera os requisitos');
  if (character.crafting.length >= MAX_CRAFTING_PROJECTS) throw violation(`No máximo ${MAX_CRAFTING_PROJECTS} projetos ao mesmo tempo`);
  const plan = craftPlan(data.choice, { item: (id) => ctx.deps.item(id), spell: (id) => ctx.deps.spell(id) });
  if ('problem' in plan) throw violation(plan.problem);
  if (!data.override) {
    const missing = problemsOf(ctx, character, plan.requirements, false);
    if (missing.length > 0) throw violation(`${character.name} precisa de ${missing.join('; ')}`);
  }
  // O pergaminho usa a CD e o bônus de quem escreve.
  const sheet = ctx.deps.characterSheet(character);
  const scribed = plan.kind === 'scroll' && plan.spellId && sheet ? scribedScroll(sheet, plan.spellId) : undefined;
  if (plan.kind === 'scroll' && !scribed) throw violation(`${character.name} não conjura esta magia: a CD do pergaminho é a de quem escreve`);
  const ops: PatchOp[] = [];
  const notes: string[] = [];
  // O item base vem da mochila (consumido) ou é pago inteiro.
  let baseCp = plan.baseCostCp;
  if (data.baseInstanceId !== undefined) {
    const { entry: base, index } = inventoryEntry(ctx, character, data.baseInstanceId);
    if (base.itemId !== plan.baseItemId || base.equipped || base.attuned) throw violation('O item base da mochila precisa ser o escolhido, sem estar vestido ou sintonizado');
    ops.push(
      base.quantity > 1
        ? { op: 'replace', path: toPointer('characters', character.id, 'inventory', 'items', String(index), 'quantity'), value: base.quantity - 1 }
        : { op: 'remove', path: toPointer('characters', character.id, 'inventory', 'items', String(index)) },
    );
    notes.push(`O item base vem da mochila: ${ctx.deps.item(base.itemId)?.name ?? base.itemId}`);
    baseCp = 0;
  }
  // Os materiais do item mágico: 75% na cidade, 25% nos outros povoados (o mestre pode liberar).
  let materialsRoll: Entry['materialsRoll'];
  if (plan.kind === 'magic' && !data.override) {
    if (!data.place) throw violation('Diga onde procurar os materiais: na cidade ou noutro povoado');
    const chance = MATERIALS_CHANCE[data.place];
    const roll = ctx.deps.rng.roll(100);
    materialsRoll = roll;
    const note = `Materiais ${PLACE_NAME[data.place]}: d100 = ${roll} (até ${chance} acha)`;
    if (roll > chance) return [entry(ctx, playerId, character, plan.name, 'unavailable', [note, 'Sem os materiais: espere pelo menos 7 dias antes de procurar de novo. Nada foi pago.'], undefined, roll)];
    notes.push(note);
  }
  const price = plan.costCp + baseCp;
  const purse = payCoins(character.inventory.currency, price);
  if (!purse) throw violation(`${character.name} não tem ${gp(price)} para a matéria-prima`);
  const project: CraftingProject = {
    id: ctx.deps.newId(),
    kind: plan.kind,
    name: plan.name,
    itemId: plan.itemId,
    ...(plan.variantId !== undefined ? { variantId: plan.variantId } : {}),
    ...(plan.baseItemId !== undefined ? { baseItemId: plan.baseItemId } : {}),
    ...(plan.spellId !== undefined ? { spellId: plan.spellId } : {}),
    quantity: plan.quantity,
    daysTotal: plan.days,
    daysDone: 0,
    paidCp: price,
    requirements: plan.requirements,
    ...(scribed ? { scribed } : {}),
    ...(data.override ? { override: true as const } : {}),
  };
  notes.unshift(`${plan.days} dia(s) de 8 horas; matéria-prima ${gp(plan.costCp)}${baseCp > 0 ? ` + o item base ${gp(baseCp)}` : ''}`);
  if (data.override) notes.push('O mestre liberou os requisitos');
  if (plan.requirements.spells.length > 0 && plan.kind === 'scroll') {
    const material = plan.spellId ? ctx.deps.spell(plan.spellId)?.components.material : undefined;
    if (material) notes.push(`Tenha à mão: ${material} (o que a magia consome só sai ao terminar)`);
  }
  if (scribed) notes.push(`CD ${scribed.saveDc}, ataque ${scribed.attackBonus >= 0 ? '+' : ''}${scribed.attackBonus}`);
  return [
    ...ops,
    { op: 'replace', path: toPointer('characters', character.id, 'inventory', 'currency'), value: purse },
    { op: 'add', path: toPointer('characters', character.id, 'crafting', '-'), value: project },
    entry(ctx, playerId, character, plan.name, 'started', notes, { done: 0, total: plan.days }, materialsRoll),
  ];
}

function projectOf(character: SessionCharacter, projectId: string): { project: CraftingProject; index: number } {
  const index = character.crafting.findIndex((p) => p.id === projectId);
  const project = character.crafting[index];
  if (!project) throw violation('Projeto de fabricação não encontrado');
  return { project, index };
}

/** Dias de trabalho: confere quem faz e quem ajuda, soma e, no total, põe o item no inventário. */
export function workOnCrafting(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'craft.work'>): PatchOp[] {
  const character = ctx.ownCharacter(playerId, role, data.characterId);
  const { project, index } = projectOf(character, data.projectId);
  const helperIds = [...new Set(data.helperIds ?? [])].filter((id) => id !== character.id);
  // Normalmente só um ajudante; mais, com o mestre.
  if (helperIds.length > 1 && role !== 'gm') throw notAllowed('Mais de um ajudante só com o mestre');
  const helpers = helperIds.map((id) => {
    const helper = ctx.current.characters[id];
    if (!helper) throw violation('Ajudante não encontrado');
    return helper;
  });
  if (!project.override) {
    const missing = problemsOf(ctx, character, project.requirements, false);
    if (missing.length > 0) throw violation(`${character.name} precisa de ${missing.join('; ')}`);
    for (const helper of helpers) {
      const lacking = problemsOf(ctx, helper, project.requirements, true);
      if (lacking.length > 0) throw violation(`${helper.name} precisa de ${lacking.join('; ')} para ajudar`);
    }
  }
  const done = craftProgress(project, data.days, 1 + helpers.length);
  const notes = [`${data.days} dia(s)${helpers.length > 0 ? ` com ${helpers.map((h) => h.name).join(', ')}` : ''}: ${done}/${project.daysTotal}`];
  const path = toPointer('characters', character.id, 'crafting', String(index));
  if (done < project.daysTotal) {
    return [{ op: 'replace', path: `${path}/daysDone`, value: done }, entry(ctx, playerId, character, project.name, 'worked', notes, { done, total: project.daysTotal })];
  }
  if (character.inventory.items.length >= MAX_INVENTORY_ITEMS) throw violation(`No máximo ${MAX_INVENTORY_ITEMS} itens no inventário`);
  const made: InventoryEntry = {
    instanceId: ctx.deps.newId(),
    itemId: project.itemId,
    ...(project.variantId !== undefined ? { variantId: project.variantId } : {}),
    ...(project.baseItemId !== undefined ? { baseItemId: project.baseItemId } : {}),
    ...(project.spellId !== undefined ? { spellId: project.spellId } : {}),
    ...(project.scribed ? { scribed: project.scribed } : {}),
    quantity: project.quantity,
    equipped: false,
    attuned: false,
  };
  const problems = ctx.deps.itemProblems(made);
  if (problems.length > 0) throw violation(problems[0] ?? 'Item inválido');
  // Um item comum igual na mochila (sem vestir) só ganha quantidade.
  const separate = hasActivityUses(ctx.deps.item(made.itemId), made.variantId);
  if (separate && character.inventory.items.length + (character.inventory.containers ?? []).reduce((sum, container) => sum + 1 + container.items.length, 0) + made.quantity > MAX_INVENTORY_ITEMS) throw violation('Sem espaço para as cópias fabricadas');
  const same = project.kind === 'item' && !separate ? character.inventory.items.findIndex((e) => e.identification === undefined && e.appearance === undefined && e.trainingOverride === undefined && e.toolProficiencyOverride === undefined && e.itemId === made.itemId && e.variantId === undefined && e.baseItemId === undefined && !e.equipped && !e.attuned) : -1;
  const sameEntry = character.inventory.items[same];
  const items = toPointer('characters', character.id, 'inventory', 'items');
  return [
    { op: 'remove', path },
    ...(sameEntry
      ? [{ op: 'replace' as const, path: `${items}/${String(same)}/quantity`, value: sameEntry.quantity + made.quantity }]
      : Array.from({ length: separate ? made.quantity : 1 }, (_, index): PatchOp => ({ op: 'add', path: `${items}/-`, value: separate ? { ...made, quantity: 1, instanceId: index === 0 ? made.instanceId : ctx.deps.newId() } : made }))),
    entry(ctx, playerId, character, project.name, 'completed', [...notes, `Pronto: ${project.quantity > 1 ? `${project.quantity} × ` : ''}${project.name} no inventário`], { done, total: project.daysTotal }),
  ];
}

/** Desiste do projeto: a matéria-prima não volta. */
export function cancelCrafting(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'craft.cancel'>): PatchOp[] {
  const character = ctx.ownCharacter(playerId, role, data.characterId);
  const { project, index } = projectOf(character, data.projectId);
  return [
    { op: 'remove', path: toPointer('characters', character.id, 'crafting', String(index)) },
    entry(ctx, playerId, character, project.name, 'cancelled', [`Depois de ${project.daysDone}/${project.daysTotal} dia(s); a matéria-prima (${gp(project.paidCp)}) não volta`]),
  ];
}
