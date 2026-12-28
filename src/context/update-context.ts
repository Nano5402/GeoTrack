import { createContext } from 'react';

export type UpdatePrompt =
  | { kind: 'apk'; version: string; apkUrl: string; notes: string | null }
  | { kind: 'ota'; updateId: string | null };

export type UpdateCheckResult = 'available' | 'up-to-date' | 'error' | 'unsupported';

export type UpdateContextValue = {
  /** Aviso abierto (nueva versión nativa o actualización OTA lista). */
  prompt: UpdatePrompt | null;
  /** Versión del binario instalado, p. ej. "1.2.0". */
  currentVersion: string;
  /** Código de build nativo instalado. */
  nativeBuild: string;
  /** Identificador legible del parche OTA activo (o versión base del APK). */
  otaSummary: string | null;
  checking: boolean;
  applying: boolean;
  /** Porcentaje 0-100 mientras se descarga un APK nuevo. */
  downloadProgress: number | null;
  /** Error al aplicar la actualización (se muestra dentro del aviso). */
  error: string | null;
  dismissPrompt: () => void;
  checkNow: () => Promise<UpdateCheckResult>;
  applyUpdate: () => Promise<void>;
};

export const UpdateContext = createContext<UpdateContextValue | null>(null);
