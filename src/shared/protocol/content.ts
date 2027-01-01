import {
  AfflictionSchema, BackgroundSchema, ClassSchema, CreatureSchema, FeatSchema, HazardSchema, ItemSchema, SpeciesSchema,
  SpellSchema, StoredSpellSchema, SubclassSchema, TrapSchema,
  type Affliction, type Background, type Class, type Creature, type Feat, type Hazard, type Item, type Species,
  type Spell, type Subclass, type Trap,
} from 'rules-engine/schemas';
import { z } from 'zod';
import { Sha256Schema, UuidSchema } from './common';

/**
 * Catálogo de conteúdo da campanha (nota 0232): rascunhos do mestre e entradas
 * publicadas de todos os tipos do compêndio, validados pelos schemas do motor.
 */
export const CONTENT_KINDS = [
  'item', 'species', 'background', 'feat', 'class', 'subclass', 'spell', 'creature', 'trap', 'hazard', 'affliction',
] as const;
export type ContentKind = (typeof CONTENT_KINDS)[number];
export const ContentKindSchema = z.enum(CONTENT_KINDS);

export const CONTENT_KIND_LABEL: Record<ContentKind, string> = {
  item: 'Item', species: 'Espécie', background: 'Antecedente', feat: 'Talento', class: 'Classe', subclass: 'Subclasse',
  spell: 'Magia', creature: 'Criatura', trap: 'Armadilha', hazard: 'Perigo', affliction: 'Maldição ou contágio',
};

export interface ContentDefinitions {
  item: Item; species: Species; background: Background; feat: Feat; class: Class; subclass: Subclass;
  spell: Spell; creature: Creature; trap: Trap; hazard: Hazard; affliction: Affliction;
}
export interface ContentDefinitionInputs {
  item: z.input<typeof ItemSchema>; species: z.input<typeof SpeciesSchema>; background: z.input<typeof BackgroundSchema>;
  feat: z.input<typeof FeatSchema>; class: z.input<typeof ClassSchema>; subclass: z.input<typeof SubclassSchema>;
  spell: z.input<typeof SpellSchema>; creature: z.input<typeof CreatureSchema>; trap: z.input<typeof TrapSchema>;
  hazard: z.input<typeof HazardSchema>; affliction: z.input<typeof AfflictionSchema>;
}

/** Um tipo e a definição dele. As formas nomeadas mantêm pequenas as declarações do estado. */
export type ContentPayload = { [K in ContentKind]: { kind: K; definition: ContentDefinitions[K] } }[ContentKind];
export type ContentPayloadInput = { [K in ContentKind]: { kind: K; definition: ContentDefinitionInputs[K] } }[ContentKind];

export const CONTENT_STATUSES = ['draft', 'published'] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];
export const ContentOriginSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('srd') }),
  z.strictObject({ kind: z.literal('studio'), namespace: z.string().min(1).max(600), revision: Sha256Schema, title: z.string().min(1).max(500) }),
]);
export type ContentOrigin = z.infer<typeof ContentOriginSchema>;
export type ContentRecord = ContentPayload & { id: string; status: ContentStatus; revision: number; artwork?: string; origin?: ContentOrigin; npcId?: string };
export type ContentRecordInput = ContentPayloadInput & { id: string; status: ContentStatus; revision: number; artwork?: string; origin?: ContentOrigin; npcId?: string };

/** Limites medidos no SRD: a maior classe tem ~136 KB e o maior item ~10 KB. */
export const MAX_CONTENT_ENTRIES = 1000;
export const MAX_CONTENT_ENTRY_SIZE = 256_000;
export const MAX_CONTENT_TOTAL_SIZE = 4_000_000;
/** Dados por expressão e valor de cada termo fixo: um homebrew não trava o Host ao rolar. */
export const MAX_CONTENT_DICE = 100;
export const MAX_CONTENT_FLAT = 1000;
export const MAX_CONTENT_REVISION = 1_000_000;
export const HOMEBREW_ID_PREFIX = 'homebrew_';

const DICE_EXPRESSION = /^(?:\d+d\d+|\d+)(?:[+-](?:\d+d\d+|\d+))*$/;

/** Os problemas de uma expressão de dados acima das travas, ou undefined. */
export function diceProblem(expression: string): string | undefined {
  if (!expression.includes('d') || !DICE_EXPRESSION.test(expression)) return undefined;
  let dice = 0;
  for (const term of expression.split(/[+-]/)) {
    const [count, faces] = term.split('d');
    if (faces === undefined) {
      if (Number(count) > MAX_CONTENT_FLAT) return `Valor fixo acima de ${MAX_CONTENT_FLAT} em ${expression}`;
    } else {
      dice += Number(count);
    }
  }
  return dice > MAX_CONTENT_DICE ? `Mais de ${MAX_CONTENT_DICE} dados em ${expression}` : undefined;
}

/** Percorre a definição inteira: toda expressão de dados, em qualquer campo, passa pelas travas. */
export function contentDiceProblem(value: unknown): string | undefined {
  if (typeof value === 'string') return diceProblem(value);
  if (Array.isArray(value)) {
    for (const entry of value) { const problem = contentDiceProblem(entry); if (problem) return problem; }
  } else if (value !== null && typeof value === 'object') {
    for (const entry of Object.values(value)) { const problem = contentDiceProblem(entry); if (problem) return problem; }
  }
  return undefined;
}

/** Os problemas gerais de uma definição homebrew (id, tamanho e dados), sem olhar as referências. */
export function contentDefinitionProblem(definition: { id: string }, catalogId = false): string | undefined {
  if (!catalogId && !definition.id.startsWith(HOMEBREW_ID_PREFIX)) return `O identificador deve começar com ${HOMEBREW_ID_PREFIX}`;
  if (JSON.stringify(definition).length > MAX_CONTENT_ENTRY_SIZE) return 'Definição acima do tamanho máximo';
  return contentDiceProblem(definition);
}

const payloadSchemas = {
  item: ItemSchema, species: SpeciesSchema, background: BackgroundSchema, feat: FeatSchema, class: ClassSchema,
  subclass: SubclassSchema, spell: StoredSpellSchema, creature: CreatureSchema, trap: TrapSchema, hazard: HazardSchema,
  affliction: AfflictionSchema,
} as const;

const RawContentPayloadSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('item'), definition: payloadSchemas.item }),
  z.strictObject({ kind: z.literal('species'), definition: payloadSchemas.species }),
  z.strictObject({ kind: z.literal('background'), definition: payloadSchemas.background }),
  z.strictObject({ kind: z.literal('feat'), definition: payloadSchemas.feat }),
  z.strictObject({ kind: z.literal('class'), definition: payloadSchemas.class }),
  z.strictObject({ kind: z.literal('subclass'), definition: payloadSchemas.subclass }),
  z.strictObject({ kind: z.literal('spell'), definition: payloadSchemas.spell }),
  z.strictObject({ kind: z.literal('creature'), definition: payloadSchemas.creature }),
  z.strictObject({ kind: z.literal('trap'), definition: payloadSchemas.trap }),
  z.strictObject({ kind: z.literal('hazard'), definition: payloadSchemas.hazard }),
  z.strictObject({ kind: z.literal('affliction'), definition: payloadSchemas.affliction }),
]).superRefine((payload, ctx) => {
  const problem = contentDefinitionProblem(payload.definition, true);
  if (problem) ctx.addIssue({ code: 'custom', message: problem, path: ['definition'] });
});

/** Leitura de registros antigos: mantém a definição para que o mestre possa corrigi-la. */
export const StoredEditableContentPayloadSchema: z.ZodType<ContentPayload, ContentPayloadInput> = RawContentPayloadSchema;
const NewContentPayloadSchema = RawContentPayloadSchema.superRefine((payload, ctx) => {
  if (payload.kind !== 'spell') return;
  const parsed = SpellSchema.safeParse(payload.definition);
  if (!parsed.success) for (const issue of parsed.error.issues) {
    ctx.addIssue({ code: 'custom', message: issue.message, path: ['definition', ...issue.path] });
  }
});
/** Um tipo de conteúdo com a definição validada pelo schema do motor e pelas travas gerais. */
export const EditableContentPayloadSchema: z.ZodType<ContentPayload, ContentPayloadInput> = NewContentPayloadSchema;
export const ContentPayloadSchema: z.ZodType<ContentPayload, ContentPayloadInput> = NewContentPayloadSchema.superRefine((payload, ctx) => {
  if (!payload.definition.id.startsWith(HOMEBREW_ID_PREFIX)) ctx.addIssue({code:'custom',message:'O identificador deve começar com ' + HOMEBREW_ID_PREFIX,path:['definition']});
});

export const StoredContentPayloadSchema: z.ZodType<ContentPayload, ContentPayloadInput> = RawContentPayloadSchema.superRefine((payload, ctx) => {
  if (!payload.definition.id.startsWith(HOMEBREW_ID_PREFIX)) ctx.addIssue({ code: 'custom', message: 'O identificador deve começar com ' + HOMEBREW_ID_PREFIX, path: ['definition'] });
});

const RecordMetaSchema = z.strictObject({
  id: UuidSchema,
  status: z.enum(CONTENT_STATUSES),
  revision: z.int().positive().max(MAX_CONTENT_REVISION),
  artwork: Sha256Schema.optional(),
  origin: ContentOriginSchema.optional(),
  npcId: UuidSchema.optional(),
});

export const ContentRecordSchema: z.ZodType<ContentRecord, ContentRecordInput> = z
  .unknown()
  .transform((value, ctx): ContentRecord => {
    const source = value !== null && typeof value === 'object' ? value as Record<string, unknown> : {};
    const meta = RecordMetaSchema.safeParse({ id: source.id, ...(source.npcId === undefined ? {} : { npcId: source.npcId }), status: source.status, revision: source.revision, ...(source.artwork === undefined ? {} : { artwork: source.artwork }), ...(source.origin === undefined ? {} : {origin:source.origin}) });
    const payload = (meta.success && meta.data.origin ? StoredEditableContentPayloadSchema : StoredContentPayloadSchema).safeParse({ kind: source.kind, definition: source.definition });
    if (meta.success && meta.data.origin && meta.data.status !== 'published') {
      ctx.addIssue({code:'custom',message:'Revisões de catálogo são publicadas',path:['status']});
      return z.NEVER;
    }
    const extra = Object.keys(source).filter(key => !['id', 'status', 'revision', 'kind', 'definition', 'artwork', 'origin', 'npcId'].includes(key));
    if (!meta.success || !payload.success || extra.length > 0) {
      for (const issue of [...(meta.error?.issues ?? []), ...(payload.error?.issues ?? [])]) {
        ctx.addIssue({ code: 'custom', message: issue.message, path: issue.path });
      }
      if (extra.length > 0) ctx.addIssue({ code: 'custom', message: `Campos desconhecidos: ${extra.join(', ')}` });
      return z.NEVER;
    }
    return { ...meta.data, ...payload.data };
  }) as unknown as z.ZodType<ContentRecord, ContentRecordInput>;

export type ContentCatalog = Record<string, ContentRecord>;

/** Os problemas do catálogo inteiro: quantidade, tamanho total e identificadores repetidos. */
export function contentCatalogProblem(catalog: ContentCatalog): string | undefined {
  const records = Object.entries(catalog);
  if (records.length > MAX_CONTENT_ENTRIES) return 'Limite de entradas homebrew atingido';
  if (records.some(([id, record]) => id !== record.id)) return 'Catálogo de conteúdo inconsistente';
  const ids = new Set<string>();
  let size = 0;
  for (const [, record] of records) {
    const key = `${record.kind}:${record.definition.id}`;
    if (ids.has(key)) return `Identificador repetido: ${record.definition.id}`;
    ids.add(key);
    size += JSON.stringify(record.definition).length;
  }
  return size > MAX_CONTENT_TOTAL_SIZE ? 'Catálogo homebrew acima do tamanho máximo' : undefined;
}

export const ContentCatalogSchema: z.ZodType<ContentCatalog, Record<string, ContentRecordInput>> = z
  .record(UuidSchema, ContentRecordSchema)
  .superRefine((catalog, ctx) => {
    const problem = contentCatalogProblem(catalog);
    if (problem) ctx.addIssue({ code: 'custom', message: problem });
  });

/** As entradas publicadas: o que os jogadores recebem e o que entra no compêndio da campanha. */
export function publishedContent(catalog: ContentCatalog | undefined): ContentRecord[] {
  return Object.values(catalog ?? {}).filter(record => record.status === 'published');
}
