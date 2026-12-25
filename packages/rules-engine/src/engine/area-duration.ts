/** Duração de uma rodada de combate (SRD 5.2.1). */
export const AREA_ROUND_SECONDS = 6;

/** Tempo mínimo de jogo que um descanso concluído representa. */
export function areaRestSeconds(kind: 'short' | 'long'): number {
  return (kind === 'long' ? 8 : 1) * 3600;
}

/** Só interpreta durações numéricas simples e inequívocas; o resto fica manual. */
export function areaDurationSeconds(duration: string): number | undefined {
  const match = /^(?:concentration(?:,\s*|\s+))?(?:up to\s+)?(\d+)\s+(round|second|minute|hour|day)s?$/i.exec(duration.trim());
  if (!match) return undefined;
  const unit = match[2]?.toLowerCase();
  const multiplier = unit === 'round' ? AREA_ROUND_SECONDS : unit === 'second' ? 1 : unit === 'minute' ? 60 : unit === 'hour' ? 3600 : 86400;
  const seconds = Number(match[1]) * multiplier;
  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : undefined;
}
