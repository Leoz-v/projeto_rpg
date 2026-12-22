import { z } from 'zod';
import { Sha256Schema } from './common';
import { ContentPayloadSchema } from './content';

export const MAX_ACTIVE_STUDIO_PACKAGES = 16;
export const MAX_ACTIVE_STUDIO_RECORDS = 50_000;
export const MAX_ACTIVE_STUDIO_BYTES = 128_000_000;
export const MAX_STUDIO_SHARD_BYTES = 512_000;
export const MAX_STUDIO_PACKAGE_BYTES = 64_000_000;
export const ActiveStudioPackageSchema = z.strictObject({
  revision: Sha256Schema, namespace: z.string().min(1).max(600),
  title: z.string().min(1).max(500), version: z.string().min(1).max(500),
  records: z.int().min(1).max(MAX_ACTIVE_STUDIO_RECORDS),
  bytes: z.int().min(1).max(MAX_STUDIO_PACKAGE_BYTES),
  shards: z.array(Sha256Schema).min(1).max(256).refine(shards => new Set(shards).size === shards.length, 'Fragmentos repetidos'),
});
export type ActiveStudioPackage = z.infer<typeof ActiveStudioPackageSchema>;
export const ActiveStudioPackagesSchema = z.array(ActiveStudioPackageSchema).max(MAX_ACTIVE_STUDIO_PACKAGES)
  .refine(packages => new Set(packages.map(pkg => pkg.namespace)).size === packages.length, 'Origem de pacote repetida')
  .refine(packages => packages.reduce((sum, pkg) => sum + pkg.records, 0) <= MAX_ACTIVE_STUDIO_RECORDS &&
    packages.reduce((sum, pkg) => sum + pkg.bytes, 0) <= MAX_ACTIVE_STUDIO_BYTES, 'Biblioteca ativa acima do limite');

/** Apresentação de pacote: somente hashes já verificados, fora do motor de regras. */
export const StudioArtworkSchema = z.strictObject({
  image: Sha256Schema.optional(), token: Sha256Schema.optional(),
  variants: z.array(Sha256Schema).max(1000).optional(),
});
export type StudioArtwork = z.infer<typeof StudioArtworkSchema>;
export const StudioShardSchema = z.strictObject({
  format: z.literal('vtt-studio-rules'), version: z.literal(1),
  revision: Sha256Schema, index: z.int().min(0).max(255),
  entries: z.array(ContentPayloadSchema).min(1).max(MAX_ACTIVE_STUDIO_RECORDS),
  artwork: z.record(z.string().max(210), StudioArtworkSchema).optional(),
});
