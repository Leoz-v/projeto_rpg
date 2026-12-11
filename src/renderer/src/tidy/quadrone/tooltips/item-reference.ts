/** Read the exact inventory instance's own Host-projected definition text.
 * Never fall back to a shared catalog ID or synthesize unavailable rules. */
export function inventoryReferenceDescription(
  details: Readonly<Record<string, { definition: unknown }>> | undefined,
  instanceId: string,
): string | undefined {
  if (!details || !Object.hasOwn(details, instanceId)) return;
  const entry = details[instanceId];
  const definition = entry?.definition;
  if (!definition || typeof definition !== 'object' || Array.isArray(definition) ||
      !Object.hasOwn(definition, 'description')) return;
  const text = (definition as { description?: unknown }).description;
  return typeof text === 'string' ? text.trim() || undefined : undefined;
}
