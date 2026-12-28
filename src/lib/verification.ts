/**
 * Reglas de verificación compartidas entre cliente, demo y servidor.
 * Preferimos una lectura GPS precisa (≤ 50 m) para saber exactamente dónde
 * está la persona en el momento de la foto. Si el dispositivo no logra esa
 * precisión, la app envía una ubicación aproximada (redondeada y con su
 * precisión real) para no bloquear el trabajo. El servidor vuelve a validar
 * estos límites.
 */
export const MAX_ACCURACY_M = 50;

/**
 * Límite técnico para lecturas aproximadas. No debe bloquear lecturas reales
 * de red/GPS (Android puede reportar ~1–3 km en ubicación aproximada).
 */
export const MAX_APPROXIMATE_ACCURACY_M = 100_000;

/** Precisión conservadora cuando el sistema no informa `accuracy`. */
export const DEFAULT_APPROXIMATE_ACCURACY_M = 1_000;

export const MAX_CAPTURE_AGE_MS = 10 * 60_000;

export function isApproximateAccuracy(accuracyM: number | null | undefined): boolean {
  return (
    accuracyM === null ||
    accuracyM === undefined ||
    !Number.isFinite(accuracyM) ||
    accuracyM <= 0 ||
    accuracyM > MAX_ACCURACY_M
  );
}

export function isAccuracyAcceptable(accuracyM: number | null): boolean {
  return (
    accuracyM !== null &&
    Number.isFinite(accuracyM) &&
    accuracyM > 0 &&
    accuracyM <= MAX_APPROXIMATE_ACCURACY_M
  );
}

export function locationQualityError(accuracyM: number | null): string | null {
  if (accuracyM === null || !Number.isFinite(accuracyM) || accuracyM <= 0) {
    return 'No pudimos medir la precisión de la ubicación. Activa la ubicación e inténtalo de nuevo.';
  }
  if (accuracyM > MAX_APPROXIMATE_ACCURACY_M) {
    return `La señal de ubicación es demasiado imprecisa (±${Math.round(accuracyM)} m). Activa la ubicación y vuelve a intentarlo.`;
  }
  return null;
}
