/** Duração de uma rodada de combate (SRD 5.2.1). */
export const AREA_ROUND_SECONDS = 6;

/** Tempo mínimo de jogo que um descanso concluído representa. */
export function areaRestSeconds(kind: 'short' | 'long'): number {
  return (kind === 'long' ? 8 : 1) * 3600;
}

const SECONDS_PER_UNIT: Readonly<Record<string, number>> = {
  round: AREA_ROUND_SECONDS, second: 1, minute: 60, hour: 3600, day: 86400, week: 604800,
};

/** Interpretação comum para Metamagia e áreas: só durações numéricas
 * inequívocas, positivas e expressáveis em segundos inteiros. Meses/anos,
 * condições especiais e fórmulas dependem da mesa. A notação decimal é
 * avaliada exatamente, sem arredondar a expiração nem alterar o texto salvo. */
export function fixedDurationSeconds(duration: string): number | undefined {
  const match = /^(?:concentration(?:,\s*|\s+))?(?:up to\s+)?(\d+)(?:\.(\d+))?\s+(round|second|minute|hour|day|week)s?$/i.exec(duration.trim());
  if (!match?.[1] || !match[3]) return undefined;
  const integer = match[1].replace(/^0+/, '') || '0';
  const fraction = (match[2] ?? '').replace(/0+$/, '');
  // Bound BigInt conversion of input: safe integer seconds and fixed units.
  if (integer.length > 16 || fraction.length > 16) return undefined;
  const multiplier = SECONDS_PER_UNIT[match[3].toLowerCase()];
  if (multiplier === undefined) return undefined;
  const denominator = 10n ** BigInt(fraction.length);
  const numerator = BigInt(integer + fraction) * BigInt(multiplier);
  if (numerator % denominator !== 0n) return undefined;
  const seconds = numerator / denominator;
  return seconds > 0n && seconds <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(seconds) : undefined;
}

/** A API de duração de áreas mantém o contrato de segundos inteiros. */
export const areaDurationSeconds = fixedDurationSeconds;
