import { z } from 'zod';
import { IdSchema } from './common';

/**
 * Inventário: estado separado da lista de escolhas. Referencia itens do
 * compêndio (SRD ou homebrew da campanha) por id.
 */

/** Limite padrão de itens sintonizados; efeitos `attunement_slots` aumentam (validado no motor). */
export const MAX_ATTUNED_ITEMS = 3;

/** Aparência narrativa escolhida pelo mestre, independente da definição e das regras. */
export const ItemIdentificationSchema = z.strictObject({
  identified: z.boolean(),
  name: z.string().trim().min(1).max(100),
  description: z.string().max(4000),
});
export type ItemIdentification = z.infer<typeof ItemIdentificationSchema>;

/** Aparência declarada da cópia identificada, sem modificar a definição. */
export const ItemAppearanceSchema = z.strictObject({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().max(4000).optional(),
  artwork: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).refine(value => Object.keys(value).length > 0, 'Personalização vazia');
export type ItemAppearance = z.infer<typeof ItemAppearanceSchema>;

export const ToolProficiencyOverrideSchema = z.enum(["none", "half", "proficient", "expertise"]);
export type ToolProficiencyOverride = z.infer<typeof ToolProficiencyOverrideSchema>;

export const InventoryEntrySchema = z.strictObject({
  identification: ItemIdentificationSchema.optional(),
  appearance: ItemAppearanceSchema.optional(),
  /** Treinamento excepcional desta entrada de arma/armadura, definido pelo mestre. Ausente: herda da ficha. */
  trainingOverride: z.boolean().optional(),
  /** Nível excepcional de uma ferramenta, ausente para herdar da ficha. */
  toolProficiencyOverride: ToolProficiencyOverrideSchema.optional(),
  /** Identifica esta cópia do item (duas espadas longas são duas entradas). */
  instanceId: z.string().min(1).max(64),
  itemId: IdSchema,
  /** Item base de uma arma ou armadura mágica genérica (ex.: `longsword` para Weapon, +1). */
  baseItemId: IdSchema.optional(),
  /** Variante de um item mágico (ex.: `plus_2`, `hill`). */
  variantId: IdSchema.optional(),
  quantity: z.int().positive().default(1),
  equipped: z.boolean().default(false),
  attuned: z.boolean().default(false),
  /** A magia de um pergaminho (nota 0076). */
  spellId: IdSchema.optional(),
  /** Pergaminho escrito por um personagem (nota 0135): a CD e o bônus de ataque dele, no lugar dos da tabela. */
  scribed: z.strictObject({ saveDc: z.int().min(1).max(40), attackBonus: z.int().min(-5).max(30) }).optional(),
  /** Cargas gastas desta cópia (nota 0075); ausente, nenhuma. */
  chargesSpent: z.int().nonnegative().max(1000).optional(),
  activityUsesSpent: z.record(IdSchema, z.int().nonnegative().max(1000)).refine(rows => Object.keys(rows).length <= 20).optional(),
  /** A arma vinculada ao pacto (Pact of the Blade; nota 0104): só uma por inventário. */
  pact: z.literal(true).optional(),
});
export type InventoryEntry = z.infer<typeof InventoryEntrySchema>;

export const CurrencySchema = z.strictObject({
  cp: z.int().nonnegative().default(0),
  sp: z.int().nonnegative().default(0),
  ep: z.int().nonnegative().default(0),
  gp: z.int().nonnegative().default(0),
  pp: z.int().nonnegative().default(0),
});

export const MAX_CONTAINERS = 20;
export const MAX_CONTAINER_DEPTH = 4;
export const StoredContainerSchema = z.strictObject({
  shell: InventoryEntrySchema.refine((entry) => entry.quantity === 1 && !entry.equipped && !entry.attuned && !entry.pact),
  parentId: z.string().min(1).max(64).nullable(),
  items: z.array(InventoryEntrySchema.refine((entry) => !entry.equipped && !entry.attuned && !entry.pact)).max(500),
  currency: CurrencySchema,
});
export type StoredContainer = z.infer<typeof StoredContainerSchema>;

export const InventorySchema = z.strictObject({
  containers: z.array(StoredContainerSchema).max(MAX_CONTAINERS).optional(),
  currency: CurrencySchema.default({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }),
  items: z
    .array(InventoryEntrySchema)
    .default([])
    .refine((items) => new Set(items.map((i) => i.instanceId)).size === items.length, {
      message: 'instanceId repetido',
    }),
}).superRefine((inventory, ctx) => {
  const containers = inventory.containers ?? [];
  const ids = [...inventory.items, ...containers.flatMap((c) => [c.shell, ...c.items])].map((item) => item.instanceId);
  if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', message: 'Inventário contém instâncias repetidas' });
  const byId = new Map(containers.map((c) => [c.shell.instanceId, c]));
  for (const container of containers) {
    let parent = container.parentId;
    const seen = new Set([container.shell.instanceId]);
    while (parent !== null) {
      const next = byId.get(parent);
      if (!next || seen.has(parent) || seen.size >= MAX_CONTAINER_DEPTH) {
        ctx.addIssue({ code: 'custom', message: 'Hierarquia de recipientes inválida' });
        break;
      }
      seen.add(parent);
      parent = next.parentId;
    }
  }
});
export type Inventory = z.infer<typeof InventorySchema>;
export type InventoryInput = z.input<typeof InventorySchema>;
