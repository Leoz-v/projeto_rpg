import { inventoryEntryProblems } from 'rules-engine';
import { ActiveStudioPackagesSchema } from '../../shared/protocol/studio-packages';
import { isDeepStrictEqual } from 'node:util';
import { type Compendium, type Grant, type Item, loadSrdCompendium, materialDefinitionAllowed, monsterSpells, resolveCreature, spellMaterialDefinitionProblem } from 'rules-engine';
import {
  contentCatalogProblem, contentDefinitionProblem, ContentPayloadSchema, MAX_CONTENT_REVISION, toPointer,
  type ContentKind, type ContentPayload, type ContentOrigin, type ContentRecord, type Intent, type PatchOp, type Role, type SessionState,
} from '../../shared/protocol';
import { campaignCompendium, COMPENDIUM_LIST, contentTemplate } from '../campaign-compendium';
import { type SessionContext, violation } from './context';
import { sniffImageMime } from '../assets/store';
import { type ItemEditImpact, itemEditImpact } from './item-edit';
import { recordExploredOps } from './fog';
import { studioRevisionMigration } from '../compendium-studio/revision-change';
import { studioDependencyProblem } from '../compendium-studio/dependency-locks';

type ContentIntent = Extract<Intent, { kind: 'content.enable_package' | 'content.disable_package' | 'content.create' | 'content.override' | 'content.clone' | 'content.import_batch' | 'content.update' | 'content.publish' | 'content.publish_batch' | 'content.remove' | 'monster.edit_variant' }>;

const srdIds = new Map<ContentKind, Set<string>>();

/** Mesmas regras de precedência na ativação e na recuperação portátil. */
export function studioCatalogProblem(state: SessionState, prospective: Compendium, entries: readonly ContentPayload[]): string | undefined {
  const seen = new Set<string>();
  const overrides = new Set(Object.values(state.content ?? {}).filter(record => record.status === 'published')
    .map(record => record.kind + ':' + record.definition.id));
  for (const entry of entries) {
    const key = entry.kind + ':' + entry.definition.id;
    if (seen.has(key) || inSrd(entry.kind, entry.definition.id)) return 'Identificador de pacote repetido: ' + entry.definition.id;
    seen.add(key);
    if (overrides.has(key)) continue;
    const issue = contentReferenceProblem(prospective, entry);
    if (issue) return issue;
  }
  return undefined;
}

/** O id já existe no SRD, na mesma lista do compêndio. */
function inSrd(kind: ContentKind, id: string): boolean {
  let ids = srdIds.get(kind);
  if (!ids) {
    ids = new Set(loadSrdCompendium()[COMPENDIUM_LIST[kind]].map(entry => entry.id));
    srdIds.set(kind, ids);
  }
  return ids.has(id);
}

/** O identificador do conteúdo colide com o SRD ou com outra entrada da campanha do mesmo tipo. */
export function contentIdProblem(ctx: SessionContext, kind: ContentKind, definitionId: string, exceptId?: string): string | undefined {
  if (inSrd(kind, definitionId)) return 'Identificador já existe no SRD';
  const taken = Object.values(ctx.current.content ?? {})
    .some(record => record.id !== exceptId && record.kind === kind && record.definition.id === definitionId);
  return taken ? 'Identificador já existe na campanha' : undefined;
}

/**
 * As referências de uma entrada publicada precisam existir no SRD ou entre as
 * entradas publicadas da campanha. Os rascunhos podem apontar para o que ainda
 * não existe; a conferência é na publicação e na edição de um publicado.
 * Cada tipo ganha as suas referências junto com o seu editor (nota 0232).
 */
export function contentReferenceProblem(compendium: Compendium, payload: ContentPayload): string | undefined {
  switch (payload.kind) {
    case 'item': {
      const item = payload.definition;
      const activities = item.kind === 'gear' || item.kind === 'magic_item' ? [
        ...(item.activities ?? []), ...(item.kind === 'magic_item' ? item.variants.flatMap(variant => variant.activities ?? []) : []),
      ] : [];
      for (const activity of activities) {
        for (const cost of activity.costs ?? []) {
          if (cost.kind !== 'material') continue;
          const material = cost.itemId === item.id ? item : compendium.items.find(known => known.id === cost.itemId);
          if (!material) return 'Material inexistente: ' + cost.itemId;
          if (!materialDefinitionAllowed(material)) return 'Material não consumível por esta atividade: ' + material.name;
        }
      }
      if (item.kind === 'magic_item') {
        const spell = item.casting?.spells.find(entry => !compendium.spells.some(known => known.id === entry.spellId));
        if (spell) return `Magia inexistente: ${spell.spellId}`;
        const base = item.base;
        const missing = base?.ids.find(id => !compendium.items.some(known => known.id === id && known.kind === base.kind));
        if (base && missing) return `Item base inexistente: ${missing}`;
        const options = [item.summon, ...item.variants.map(variant => variant.summon)].flatMap(summon => summon?.options ?? []);
        const creature = options.find(option => resolveCreature(compendium.creatures, compendium.spells, option.monsterId) === undefined);
        if (creature) return `Criatura inexistente: ${creature.monsterId}`;
      }
      return undefined;
    }
    case 'subclass':
      return compendium.classes.some(entry => entry.id === payload.definition.classId)
        ? grantReferenceProblem(compendium, payload.definition.levels.flatMap(level => level.grants))
        : `Classe inexistente: ${payload.definition.classId}`;
    case 'species':
    case 'background':
      return grantReferenceProblem(compendium, payload.definition.levels.flatMap(level => level.grants));
    case 'class': {
      const cls = payload.definition;
      return grantReferenceProblem(compendium, [...cls.startingGrants, ...cls.multiclassGrants, ...cls.levels.flatMap(level => level.grants)], cls.id);
    }
    case 'feat':
      return grantReferenceProblem(compendium, payload.definition.grants);
    case 'creature': {
      // As magias do bloco, o equipamento e as outras formas (nota 0240).
      const creature = payload.definition;
      const spell = monsterSpells(creature).find(entry => !compendium.spells.some(known => known.id === entry.spellId));
      if (spell) return `Magia inexistente: ${spell.spellId}`;
      const gear = creature.gear.find(entry => entry.itemId !== undefined && !compendium.items.some(item => item.id === entry.itemId));
      if (gear) return `Item inexistente: ${gear.itemId ?? ''}`;
      const invalidTool = creature.toolTraining?.find(row => !compendium.items.some(item => item.id === row.toolId && item.kind === 'tool'));
      if (invalidTool) return 'Ferramenta inexistente: ' + invalidTool.toolId;
      const form = creature.traits.find(trait => trait.becomes && trait.becomes.monsterId !== creature.id && resolveCreature(compendium.creatures, compendium.spells, trait.becomes.monsterId) === undefined);
      return form?.becomes ? `Criatura inexistente: ${form.becomes.monsterId}` : undefined;
    }
    case 'affliction': {
      // A criatura e a ação que amaldiçoam, as espécies imunes, as magias que acabam e a pomada (nota 0243).
      const affliction = payload.definition;
      for (const id of affliction.source?.monsters ?? []) {
        const monster = resolveCreature(compendium.creatures, compendium.spells, id);
        if (!monster) return `Criatura inexistente: ${id}`;
        const actionId = affliction.source?.actionId ?? '';
        if (![...monster.actions, ...monster.traits].some(entry => entry.id === actionId)) return `Ação inexistente em ${monster.name}: ${actionId}`;
      }
      const species = affliction.immuneSpecies.find(id => !compendium.species.some(known => known.id === id));
      if (species) return `Espécie inexistente: ${species}`;
      const spell = affliction.endedBy.find(id => !compendium.spells.some(known => known.id === id));
      if (spell) return `Magia inexistente: ${spell}`;
      const tool = affliction.ointment?.tool;
      return tool !== undefined && !compendium.items.some(item => item.id === tool) ? `Item inexistente: ${tool}` : undefined;
    }
    case 'spell': {
      // As classes da lista e as criaturas invocadas (nota 0239).
      const spell = payload.definition;
      for (const requirement of spell.materialRequirements ?? []) {
        const problem = spellMaterialDefinitionProblem(requirement, compendium.items.find(item => item.id === requirement.itemId));
        if (problem) return problem;
      }
      const cls = spell.classes.find(id => !compendium.classes.some(known => known.id === id));
      if (cls) return `Classe inexistente: ${cls}`;
      const creature = spell.summon?.options.find(option => resolveCreature(compendium.creatures, [spell, ...compendium.spells], option.monsterId) === undefined);
      return creature ? `Criatura inexistente: ${creature.monsterId}` : undefined;
    }
    default:
      return undefined;
  }
}

/** As concessões, com as de dentro das opções de escolha. */
function allGrants(grants: readonly Grant[]): Grant[] {
  return grants.flatMap(grant => grant.kind === 'choice' && grant.options.pick === 'option'
    ? [grant, ...allGrants(grant.options.options.flatMap(option => [...option.grants, ...option.levels.flatMap(level => level.grants)]))]
    : [grant]);
}

/**
 * Os talentos concedidos e as magias de `grant_spell` precisam existir (nota
 * 0235), e as listas de magias das escolhas são de classes que existem: a
 * própria classe em edição conta, para uma lista só dela (nota 0237).
 */
function grantReferenceProblem(compendium: Compendium, grants: readonly Grant[], ownClassId?: string): string | undefined {
  const isClass = (id: string) => id === ownClassId || compendium.classes.some(cls => cls.id === id);
  for (const grant of allGrants(grants)) {
    if (grant.kind === 'equipment') for (const entry of grant.items) {
      const problem = inventoryEntryProblems(entry, compendium)[0];
      if (problem) return grant.name + ': ' + problem;
    }
    if (grant.kind === 'feat' && !compendium.feats.some(feat => feat.id === grant.featId)) return `Talento inexistente: ${grant.featId}`;
    if (grant.kind === 'choice') {
      const options = grant.options;
      const list = options.pick === 'spell' ? options.lists.find(id => !isClass(id)) : options.pick === 'known_spell' && !isClass(options.classId) ? options.classId : undefined;
      if (list !== undefined) return `Lista de magias inexistente: ${list}`;
    }
    const effects = grant.kind === 'effect' ? [grant.effect] : grant.kind === 'feature' ? grant.feature.effects : [];
    for (const effect of effects) {
      if (effect.type === 'grant_spell' && !compendium.spells.some(spell => spell.id === effect.spellId)) return `Magia inexistente: ${effect.spellId}`;
    }
  }
  return undefined;
}

/** O compêndio da campanha, com o SRD e o que já foi publicado. */
export function sessionCompendium(ctx: SessionContext): Compendium {
  return ctx.deps.compendium?.(ctx.current) ?? campaignCompendium(loadSrdCompendium(), ctx.current.content);
}

/** Grava uma entrada: confere os limites do catálogo inteiro e cria o catálogo quando falta. */
export function writeContent(ctx: SessionContext, record: ContentRecord): PatchOp[] {
  const catalog = ctx.current.content;
  const next = { ...(catalog ?? {}), [record.id]: record };
  const problem = contentCatalogProblem(next);
  if (problem) throw violation(problem);
  return catalog ? [{ op: 'add', path: `/content/${record.id}`, value: record }] : [{ op: 'add', path: '/content', value: next }];
}

export function removeContent(id: string): PatchOp[] {
  return [{ op: 'remove', path: `/content/${id}` }];
}

/** A entrada na revisão esperada, ou a recusa por conflito. */
export function expectedContent(ctx: SessionContext, id: string, expectedRevision: number): ContentRecord {
  const current = ctx.current.content?.[id];
  if (current?.npcId) throw violation('Edite esta variante na ficha do NPC.');
  if (!current || current.revision !== expectedRevision) throw violation('Conteúdo alterado ou removido');
  if (current.revision >= MAX_CONTENT_REVISION) throw violation('Limite de revisões atingido');
  return current;
}

/** O efeito na mesa de trocar a definição publicada de um item pela de `record` (nota 0248). */
export function publishedItemImpact(state: SessionState, before: Item, record: Extract<ContentRecord, { kind: 'item' }>, resolve?: (state: SessionState) => Compendium): ItemEditImpact {
  const next = { ...state, content: { ...state.content, [record.id]: record } };
  const compendium = resolve?.(next) ?? campaignCompendium(loadSrdCompendium(), next.content);
  return itemEditImpact(state, compendium, before, record.definition);
}

/** Criar, editar, publicar e excluir conteúdo da campanha: só o mestre (nota 0232). */
export function mutateContent(ctx: SessionContext, role: Role, intent: ContentIntent): PatchOp[] {
  ctx.requireGm(role);
  switch (intent.kind) {
    case 'monster.edit_variant': {
      const { tokenId, expectedMonsterId, expectedRevision, definition } = intent.data;
      const { root, token } = ctx.npcSheet(tokenId);
      if (token.characterId !== null || token.monsterId === null || token.form || token.shift || token.summon) {
        throw violation('Edite apenas criaturas independentes na forma original');
      }
      if (ctx.current.combat !== null || Object.keys(ctx.current.pendingAttacks).length || Object.keys(ctx.current.pendingSaves).length) {
        throw violation('Encerre o combate e as ações pendentes antes de editar o bloco');
      }
      if (token.monsterId !== expectedMonsterId || definition.id !== expectedMonsterId) throw violation('O bloco do token mudou');
      const source = Object.values(ctx.current.content ?? {}).find(record => record.kind === 'creature' && record.status === 'published' && record.definition.id === expectedMonsterId);
      if ((source?.revision ?? null) !== expectedRevision) throw violation('O bloco mudou no Host');
      const compendium = sessionCompendium(ctx);
      if (!resolveCreature(compendium.creatures, compendium.spells, expectedMonsterId)) throw violation('Bloco inexistente');
      if (!definition.name.trim() || definition.name.length > 100) throw violation('Nome deve ter de 1 a 100 caracteres');
      const own = source?.npcId === tokenId ? source : undefined;
      if (own && own.revision >= MAX_CONTENT_REVISION) throw violation('Limite de revisões atingido');
      const id = own?.id ?? ctx.deps.newId();
      const variant = { ...definition, name: definition.name.trim(), id: own?.definition.id ?? 'homebrew_' + id.replaceAll('-', '') };
      const payload = { kind: 'creature' as const, definition: variant };
      const problem = contentDefinitionProblem(variant) ?? contentIdProblem(ctx, 'creature', variant.id, own?.id) ?? contentReferenceProblem(compendium, payload);
      if (problem) throw violation(problem);
      // The published source and other tokens remain untouched. Runtime HP, inventory,
      // conditions, resources, footprint and journal belong to this token, not the block.
      return ctx.inSequence([
        ...writeContent(ctx, { ...payload, id, npcId: tokenId, status: 'published', revision: (own?.revision ?? 0) + 1 }),
        { op: 'replace', path: toPointer(root, tokenId, 'monsterId'), value: variant.id },
        { op: 'replace', path: toPointer(root, tokenId, 'name'), value: variant.name === ctx.deps.creature(expectedMonsterId)?.name ? token.name : variant.name },
      ], root === 'storedNpcs' ? [] : [() => recordExploredOps(ctx, ctx.map(token.mapId), Object.values(ctx.current.tokens))]);
    }
    case 'content.enable_package': {
      const pkg = intent.data.package;
      const existing = ctx.current.compendiumPackages ?? [];
      const previous = existing.find(old => old.namespace === pkg.namespace);
      const replacing = previous !== undefined && previous.revision !== pkg.revision;
      if (replacing ? previous.revision !== intent.data.expectedRevision : intent.data.expectedRevision !== undefined) {
        throw violation('A revisão ativa mudou. Confira a troca novamente.');
      }
      if (!replacing && intent.data.migrationDigest !== undefined) throw violation('Não há migração de revisão para confirmar.');
      if (previous && isDeepStrictEqual(previous, pkg)) return [];
      const checked = ActiveStudioPackagesSchema.safeParse(previous ? existing.map(old => old === previous ? pkg : old) : [...existing, pkg]);
      if (!checked.success) throw violation(checked.error.issues[0]?.message ?? 'Pacote acima dos limites.');
      if (!ctx.deps.compendium || !ctx.deps.packageEntries) throw violation('Biblioteca indisponível.');
      const state = { ...ctx.current, compendiumPackages: checked.data };
      let prospective: Compendium;
      let entries: readonly ContentPayload[];
      let before: readonly ContentPayload[];
      let dependencyProblem: string | undefined;
      const packageEntries = ctx.deps.packageEntries.bind(ctx.deps);
      try {
        before = ctx.deps.packageEntries(ctx.current);
        entries = ctx.deps.packageEntries(state);
        prospective = ctx.deps.compendium(state);
        dependencyProblem = studioDependencyProblem(checked.data, pkg => packageEntries({ compendiumPackages: [pkg] }));
      } catch { throw violation('Os fragmentos do pacote ainda não estão disponíveis.'); }
      if (dependencyProblem) throw violation(dependencyProblem);
      if (previous && !replacing && (!isDeepStrictEqual(before, entries) ||
          !isDeepStrictEqual(previous.dependencies ?? [], pkg.dependencies ?? []))) {
        throw violation('As regras da revisão não podem mudar numa atualização de apresentação.');
      }
      let migrationOps: PatchOp[] = [];
      let visionMapIds: string[] = [];
      if (replacing) {
        const plan = studioRevisionMigration(ctx.current, before, entries, prospective, ctx.deps.compendium(ctx.current));
        if (plan.problem) throw violation(plan.problem);
        if (plan.migration?.digest !== intent.data.migrationDigest) {
          throw violation('A migração mudou ou ainda não foi confirmada. Confira a prévia novamente.');
        }
        migrationOps = plan.ops;
        visionMapIds = plan.visionMapIds ?? [];
      }
      const problem = studioCatalogProblem(state, prospective, entries);
      if (problem) throw violation(problem);
      if (replacing) {
        for (const record of Object.values(ctx.current.content ?? {})) {
          if (record.status !== 'published') continue;
          const issue = contentReferenceProblem(prospective, record);
          if (issue) throw violation(issue);
        }
      }
      const ops: PatchOp[] = [{ op: 'add', path: '/compendiumPackages', value: checked.data }, ...migrationOps];
      return visionMapIds.length ? ctx.inSequence(ops, visionMapIds.map(mapId =>
        () => recordExploredOps(ctx, ctx.map(mapId), Object.values(ctx.current.tokens)))) : ops;
    }
    case 'content.disable_package': {
      const existing = ctx.current.compendiumPackages ?? [];
      const next = existing.filter(pkg => pkg.revision !== intent.data.revision);
      if (next.length === existing.length || !ctx.deps.packageEntries || !ctx.deps.compendium) throw violation('Pacote ativo inexistente.');
      if (!ActiveStudioPackagesSchema.safeParse(next).success) throw violation('Outro pacote ativo depende desta revisão. Desative-o primeiro.');
      if (ctx.current.combat !== null || Object.keys(ctx.current.pendingAttacks).length || Object.keys(ctx.current.pendingSaves).length) {
        throw violation('Encerre o combate e as ações pendentes antes de desativar um pacote.');
      }
      const state = { ...ctx.current, compendiumPackages: next };
      const prospective = ctx.deps.compendium(state);
      const retained = new Map<ContentKind, Set<string>>();
      const removed = new Set<string>();
      for (const entry of ctx.deps.packageEntries(ctx.current)) {
        let ids = retained.get(entry.kind);
        if (!ids) { ids = new Set(prospective[COMPENDIUM_LIST[entry.kind]].map(record => record.id)); retained.set(entry.kind, ids); }
        if (!ids.has(entry.definition.id)) removed.add(entry.definition.id);
      }
      // Sem exclusão de conteúdo: conservador, protege todas as referências
      // no estado vivo e nos rascunhos, sem confundir histórico de chat com uso ativo.
      const stack = Object.entries(ctx.current).filter(([key]) => key !== 'compendiumPackages' && key !== 'chat').map(([, value]): unknown => value);
      while (stack.length) {
        const value = stack.pop();
        if (typeof value === 'string' && removed.has(value)) throw violation('Uma entrada do pacote ainda está em uso: ' + value);
        if (value !== null && typeof value === 'object') {
          for (const [key, child] of Object.entries(value)) {
            if (removed.has(key)) throw violation('Uma entrada do pacote ainda está em uso: ' + key);
            stack.push(child);
          }
        }
      }
      for (const entry of ctx.deps.packageEntries(state)) {
        const issue = contentReferenceProblem(prospective, entry);
        if (issue) throw violation(issue);
      }
      return [{ op: 'add', path: '/compendiumPackages', value: next }];
    }
    case 'content.import_batch': {
      // Validação prospectiva da unidade inteira, sem publicar ou substituir.
      const next = { ...ctx.current.content };
      const proposed = new Map(Object.values(next).map(record => [record.kind + ':' + record.definition.id, record]));
      const seen = new Set<string>();
      const created: ContentRecord[] = [];
      const batch: ContentRecord[] = [];
      for (const payload of intent.data.entries) {
        const key = payload.kind + ':' + payload.definition.id;
        if (seen.has(key)) throw violation('Identificador repetido no pacote: ' + payload.definition.id);
        seen.add(key);
        if (inSrd(payload.kind, payload.definition.id)) throw violation('Identificador já existe no SRD');
        const existing = proposed.get(key);
        if (existing) {
          // JSON elimina campos opcionais undefined nas mesmas condições da persistência.
          if (!isDeepStrictEqual(JSON.parse(JSON.stringify(existing.definition)), JSON.parse(JSON.stringify(payload.definition)))) {
            throw violation('Conteúdo existente diferente: ' + payload.definition.name);
          }
          batch.push(existing);
          continue;
        }
        const record: ContentRecord = { ...payload, id: ctx.deps.newId(), status: 'draft', revision: 1 };
        next[record.id] = record;
        batch.push(record);
        created.push(record);
      }
      const problem = contentCatalogProblem(next);
      if (problem) throw violation(problem);
      // As entradas da mesma unidade contam para as referências (inclusive ciclos);
      // apenas a cópia para conferência é publicada, nunca o estado da campanha.
      const staged = { ...next };
      for (const record of batch) staged[record.id] = { ...record, status: 'published' };
      const prospective = ctx.deps.compendium?.({ ...ctx.current, content: staged }) ?? campaignCompendium(loadSrdCompendium(), staged);
      for (const payload of batch) {
        const referenceProblem = contentReferenceProblem(prospective, payload);
        if (referenceProblem) throw violation(referenceProblem);
      }
      if (!created.length) return [];
      return ctx.current.content
        ? created.map(record => ({ op: 'add', path: toPointer('content', record.id), value: record }))
        : [{ op: 'add', path: '/content', value: next }];
    }
    case 'content.create': {
      const payload = intent.data.content;
      const problem = contentIdProblem(ctx, payload.kind, payload.definition.id);
      if (problem) throw violation(problem);
      return writeContent(ctx, { ...payload, id: ctx.deps.newId(), status: 'draft', revision: 1 });
    }
    case 'content.clone': {
      const {kind,sourceId,id}=intent.data;
      const catalog=sessionCompendium(ctx);
      const source=contentTemplate(catalog,kind,sourceId);
      if(!source)throw violation('Entrada publicada indisponível');
      const problem=contentIdProblem(ctx,kind,id);
      if(problem || contentTemplate(catalog,kind,id))throw violation(problem ?? 'Identificador já existe no catálogo');
      const validated=ContentPayloadSchema.safeParse({...source,definition:{...source.definition,id,name:source.definition.name+' (cópia)'}});
      if(!validated.success)throw violation(validated.error.issues[0]?.message??'Cópia inválida');
      const existing=Object.values(ctx.current.content??{}).find(row=>row.status==='published'&&row.kind===kind&&row.definition.id===sourceId);
      const artwork=existing?.artwork??ctx.deps.packageArtwork?.(ctx.current,kind,sourceId)?.image;
      return writeContent(ctx,{...validated.data,id:ctx.deps.newId(),status:'draft',revision:1,...(artwork?{artwork}:{})});
    }
    case 'content.override': {
      const {expected,content}=intent.data;
      const {kind,definition}=content;
      if(expected.kind!==kind||expected.definition.id!==definition.id)throw violation('Identificador e tipo do conteúdo são imutáveis');
      if(Object.values(ctx.current.content??{}).some(row=>row.kind===kind&&row.definition.id===definition.id))throw violation('A entrada já tem uma revisão na campanha; reabra a ficha.');
      let base=contentTemplate(loadSrdCompendium(),kind,definition.id);
      let origin:ContentOrigin|undefined=base?{kind:'srd'}:undefined;
      if(!base) for(const pkg of ctx.current.compendiumPackages??[]) {
        const found=ctx.deps.packageEntries?.({compendiumPackages:[pkg]}).find(row=>row.kind===kind&&row.definition.id===definition.id);
        if(found){base=found;origin={kind:'studio',namespace:pkg.namespace,revision:pkg.revision,title:pkg.title};break;}
      }
      if(!base||!origin||!isDeepStrictEqual(JSON.parse(JSON.stringify(base)),JSON.parse(JSON.stringify(expected))))throw violation('A definição original mudou ou não está disponível; reabra a ficha.');
      if(intent.data.artwork){const bytes=ctx.deps.readAsset?.(intent.data.artwork);if(!bytes||!sniffImageMime(bytes))throw violation('Arte da definição inválida ou ausente no Host');}
      const artwork=intent.data.artwork===undefined?ctx.deps.packageArtwork?.(ctx.current,kind,definition.id)?.image:intent.data.artwork??undefined;
      const record:ContentRecord={...content,id:ctx.deps.newId(),status:'published',revision:1,origin,...(artwork?{artwork}:{})};
      const next={...ctx.current,content:{...ctx.current.content,[record.id]:record}};
      const prospective=ctx.deps.compendium?.(next)??campaignCompendium(loadSrdCompendium(),next.content);
      const problem=contentReferenceProblem(prospective,content);
      if(problem)throw violation(problem);
      if(record.kind==='item'&&base.kind==='item'){
        const impact=publishedItemImpact(ctx.current,base.definition,record,ctx.deps.compendium);
        if(impact.problem)throw violation(impact.problem);
        return [...writeContent(ctx,record),...impact.ops];
      }
      return writeContent(ctx,record);
    }
    case 'content.update': {
      const current = expectedContent(ctx, intent.data.id, intent.data.expectedRevision);
      const payload = intent.data.content;
      if (payload.kind !== current.kind || payload.definition.id !== current.definition.id) {
        throw violation('Identificador e tipo do conteúdo são imutáveis');
      }
      const artwork = intent.data.artwork === undefined ? current.artwork : intent.data.artwork ?? undefined;
      if (intent.data.artwork) {
        const bytes = ctx.deps.readAsset?.(intent.data.artwork);
        if (!bytes || !sniffImageMime(bytes)) throw violation('Arte da definição inválida ou ausente no Host');
      }
      const record: ContentRecord = { ...payload, id: current.id, status: current.status, revision: current.revision + 1, ...(current.origin ? {origin:current.origin} : {}), ...(artwork ? { artwork } : {}) };
      // A edição apenas visual não modifica regras, inventários ou escolhas.
      if (current.status !== 'published' || isDeepStrictEqual(current.definition, payload.definition)) return writeContent(ctx, record);
      const problem = contentReferenceProblem(sessionCompendium(ctx), payload);
      if (problem) throw violation(problem);
      if (current.kind !== 'item' || payload.kind !== 'item') return writeContent(ctx, record);
      // As cópias do item na mesa se ajustam à mecânica nova (nota 0248).
      const impact = publishedItemImpact(ctx.current, current.definition, { ...record, kind: 'item', definition: payload.definition }, ctx.deps.compendium);
      if (impact.problem) throw violation(impact.problem);
      return [...writeContent(ctx, record), ...impact.ops];
    }
    case 'content.publish_batch': {
      const staged = { ...ctx.current.content };
      const seen = new Set<string>();
      const records: ContentRecord[] = [];
      for (const entry of intent.data.entries) {
        if (seen.has(entry.id)) throw violation('Rascunho repetido na seleção');
        seen.add(entry.id);
        const current = expectedContent(ctx, entry.id, entry.expectedRevision);
        if (current.status !== 'draft') throw violation('O conteúdo já foi publicado');
        const problem = contentIdProblem(ctx, current.kind, current.definition.id, current.id);
        if (problem) throw violation(problem);
        const checked = ContentPayloadSchema.safeParse({ kind: current.kind, definition: current.definition });
        if (!checked.success) throw violation(checked.error.issues[0]?.message ?? 'Definição inválida');
        const published: ContentRecord = { ...current, status: 'published' };
        staged[entry.id] = published;
        records.push(published);
      }
      const prospective = ctx.deps.compendium?.({ ...ctx.current, content: staged }) ?? campaignCompendium(loadSrdCompendium(), staged);
      for (const record of records) {
        const problem = contentReferenceProblem(prospective, record);
        if (problem) throw violation(problem);
      }
      return records.map(record => ({ op: 'add', path: toPointer('content', record.id), value: record }));
    }
    case 'content.publish': {
      const current = expectedContent(ctx, intent.data.id, intent.data.expectedRevision);
      if (current.status !== 'draft') throw violation('O conteúdo já foi publicado');
      const problem = contentIdProblem(ctx, current.kind, current.definition.id, current.id)
        ?? contentReferenceProblem(sessionCompendium(ctx), current);
      if (problem) throw violation(problem);
      const checked = ContentPayloadSchema.safeParse({ kind: current.kind, definition: current.definition });
      if (!checked.success) throw violation(checked.error.issues[0]?.message ?? 'Definição inválida');
      return writeContent(ctx, { ...current, status: 'published' });
    }
    case 'content.remove': {
      const current = expectedContent(ctx, intent.data.id, intent.data.expectedRevision);
      if (current.status !== 'draft') throw violation('Conteúdo publicado não pode ser excluído');
      return removeContent(current.id);
    }
  }
}
