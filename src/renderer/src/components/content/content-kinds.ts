import { SpeciesSchema, type Species } from 'rules-engine/schemas';
import { z } from 'zod';
import type { ContentKind, ContentPayload } from '../../../../shared/protocol';
import type { TidyItemSheetData } from '../../tidy';
import { valueLabel } from './labels';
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
  /** O JSON Schema de entrada (com os padrões opcionais), para gerar os campos. */
  jsonSchema: () => JsonSchema;
  /** Valida a definição inteira; os problemas vêm com o caminho do campo. */
  validate: (value: JsonValue) => { ok: true; payload: ContentPayload } | { ok: false; issues: z.core.$ZodIssue[] };
  blank: (id: string, name: string) => JsonValue;
  /** A ficha do Tidy, só para leitura: o que a definição mostra. */
  project: (value: JsonValue) => TidyItemSheetData;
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
        if (effect.type === 'grant_sense' && effect.sense === 'darkvision') return effect.range;
      }
    }
  }
  return undefined;
}

export const SPECIES_EDITOR: ContentEditorKind = {
  kind: 'species',
  label: 'Espécie',
  plural: 'Espécies',
  jsonSchema: () => jsonSchemaOf('species', SpeciesSchema),
  validate: (value) => {
    const parsed = SpeciesSchema.safeParse(value);
    return parsed.success ? { ok: true, payload: { kind: 'species', definition: parsed.data } } : { ok: false, issues: parsed.error.issues };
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
      },
    };
  },
};

export const CONTENT_EDITORS: readonly ContentEditorKind[] = [SPECIES_EDITOR];

/** Um identificador homebrew novo, único na campanha. */
export const newContentId = (): string => 'homebrew_' + crypto.randomUUID().replaceAll('-', '');
