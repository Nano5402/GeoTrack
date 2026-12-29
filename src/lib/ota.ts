import * as Updates from 'expo-updates';
import { Platform } from 'react-native';

import { formatDateTime } from './geo';

export type OtaCheckInfo = {
  available: boolean;
  updateId: string | null;
  /** Motivo por el que no se pudo comprobar (null si se comprobó bien). */
  error: string | null;
};

/**
 * Actualizaciones OTA (solo JS/recursos, sin reinstalar el APK) gestionadas
 * por EAS Update. La app tiene `checkAutomatically: "NEVER"` para poder
 * mostrar su propio aviso antes de descargar y reiniciar.
 */
export async function checkOtaUpdate(): Promise<OtaCheckInfo> {
  if (!Updates.isEnabled) {
    return {
      available: false,
      updateId: null,
      error: 'Las actualizaciones OTA no están activas en este build.',
    };
  }
  try {
    const result = await Updates.checkForUpdateAsync();
    if (!result.isAvailable) return { available: false, updateId: null, error: null };
    const manifestId =
      result.manifest && typeof result.manifest.id === 'string'
        ? result.manifest.id
        : null;
    return { available: true, updateId: manifestId, error: null };
  } catch (error) {
    const message =
      error instanceof Error && error.message
        ? error.message
        : 'No se pudo consultar el servidor de actualizaciones.';
    // En desarrollo / Expo Go o sin red la comprobación falla: lo exponemos
    // para que la interfaz no diga «última versión» cuando en realidad falló.
    return { available: false, updateId: null, error: message };
  }
}

export async function hasOtaUpdate(): Promise<boolean> {
  return (await checkOtaUpdate()).available;
}

/** Resumen legible del parche OTA activo en este dispositivo. */
export function currentOtaSummary(): string | null {
  if (Platform.OS === 'web') return null;
  if (!Updates.isEnabled) return 'Modo de desarrollo';
  if (Updates.isEmbeddedLaunch || !Updates.updateId) {
    return 'Versión base integrada en el APK';
  }
  const shortId = Updates.updateId.slice(0, 8);
  const datePart =
    Updates.createdAt instanceof Date && !Number.isNaN(Updates.createdAt.getTime())
      ? ` · ${formatDateTime(Updates.createdAt.toISOString())}`
      : '';
  return `Parche OTA #${shortId}${datePart}`;
}

export async function applyOtaUpdate(): Promise<void> {
  if (!Updates.isEnabled) {
    throw new Error('Las actualizaciones en segundo plano no están activas en este build.');
  }
  const fetched = await Updates.fetchUpdateAsync();
  if (!fetched.isNew) {
    throw new Error('No se pudo descargar la actualización.');
  }
  await Updates.reloadAsync();
}
