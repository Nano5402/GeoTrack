import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, Linking, Platform } from 'react-native';
import type { File } from 'expo-file-system';

import { AppUpdateSheet } from '@/components/AppUpdateSheet';
import {
  UpdateContext,
  type UpdateCheckResult,
  type UpdateContextValue,
  type UpdatePrompt,
} from '@/context/update-context';
import { downloadApkFile, installApkFile } from '@/lib/apk-download';
import { applyOtaUpdate, checkOtaUpdate, currentOtaSummary } from '@/lib/ota';
import { checkAndroidApkUpdate, currentAppVersion, currentNativeBuild } from '@/lib/updates';

/** Comprobar al volver a primer plano si pasaron al menos 45 segundos. */
const AUTO_CHECK_INTERVAL_MS = 45 * 1000;

function promptKey(item: UpdatePrompt): string {
  return item.kind === 'apk'
    ? `apk:${item.version}`
    : `ota:${item.updateId ?? 'latest'}`;
}

export function UpdateProvider({ children }: { children: ReactNode }) {
  const [prompt, setPrompt] = useState<UpdatePrompt | null>(null);
  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const dismissedKeyRef = useRef<string | null>(null);
  const autoCheckingRef = useRef(false);
  const lastCheckRef = useRef(0);
  const downloadedRef = useRef<{ version: string; file: File } | null>(null);

  const lookup = useCallback(async (): Promise<{ found: UpdatePrompt | null; failed: boolean }> => {
    if (Platform.OS === 'web') return { found: null, failed: false };
    let failed = false;

    // 1) APK nuevo publicado en el manifiesto de versiones (Android).
    if (Platform.OS === 'android') {
      try {
        const apk = await checkAndroidApkUpdate();
        if (apk) {
          return {
            found: { kind: 'apk', version: apk.version, apkUrl: apk.apkUrl, notes: apk.notes },
            failed: false,
          };
        }
      } catch {
        failed = true;
      }
    }

    // 2) Actualización OTA de JS para este mismo build (EAS Update).
    try {
      const ota = await checkOtaUpdate();
      if (ota.available) {
        return { found: { kind: 'ota', updateId: ota.updateId }, failed: false };
      }
      if (ota.error) failed = true;
    } catch {
      failed = true;
    }

    return { found: null, failed };
  }, []);

  const checkNow = useCallback(async (): Promise<UpdateCheckResult> => {
    if (Platform.OS === 'web') return 'unsupported';
    setChecking(true);
    setError(null);
    try {
      const { found, failed } = await lookup();
      lastCheckRef.current = Date.now();
      if (found) {
        dismissedKeyRef.current = null;
        setPrompt(found);
        return 'available';
      }
      return failed ? 'error' : 'up-to-date';
    } finally {
      setChecking(false);
    }
  }, [lookup]);

  const autoCheck = useCallback(async () => {
    if (Platform.OS === 'web' || autoCheckingRef.current) return;
    if (Date.now() - lastCheckRef.current < AUTO_CHECK_INTERVAL_MS) return;
    autoCheckingRef.current = true;
    lastCheckRef.current = Date.now();
    try {
      const { found } = await lookup();
      if (found && dismissedKeyRef.current !== promptKey(found)) {
        setPrompt(found);
      }
    } finally {
      autoCheckingRef.current = false;
    }
  }, [lookup]);

  useEffect(() => {
    void autoCheck();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void autoCheck();
    });
    return () => subscription.remove();
  }, [autoCheck]);

  const dismissPrompt = useCallback(() => {
    if (applying) return;
    if (prompt) {
      dismissedKeyRef.current = promptKey(prompt);
    }
    setPrompt(null);
    setError(null);
  }, [applying, prompt]);

  const applyUpdate = useCallback(async () => {
    if (!prompt || applying) return;
    setApplying(true);
    setError(null);
    setDownloadProgress(null);
    try {
      if (prompt.kind === 'apk') {
        let file: File | null = null;
        if (downloadedRef.current?.version === prompt.version && downloadedRef.current.file.exists) {
          file = downloadedRef.current.file;
        }
        if (!file) {
          try {
            file = await downloadApkFile(prompt.apkUrl, ({ received, total }) => {
              if (total && total > 0) {
                setDownloadProgress(Math.min(100, Math.round((received / total) * 100)));
              }
            });
          } catch {
            setError(
              'No se pudo descargar la actualización. Revisa tu conexión e inténtalo de nuevo.',
            );
            return;
          }
          downloadedRef.current = { version: prompt.version, file };
        }
        try {
          await installApkFile(file);
          // Forzamos nueva comprobación cuando el usuario regrese del instalador
          // (p. ej. si Android le pidió habilitar «Instalar apps desconocidas»).
          lastCheckRef.current = 0;
          setPrompt(null);
        } catch {
          downloadedRef.current = null;
          // Si el instalador integrado no está disponible, abrimos la descarga en el navegador.
          await Linking.openURL(prompt.apkUrl);
          setPrompt(null);
        }
        return;
      }
      await applyOtaUpdate();
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'No se pudo aplicar la actualización. Inténtalo de nuevo.',
      );
    } finally {
      setApplying(false);
      setDownloadProgress(null);
    }
  }, [applying, prompt]);

  const currentVersion = currentAppVersion();
  const nativeBuild = currentNativeBuild();
  const otaSummary = currentOtaSummary();

  const value = useMemo<UpdateContextValue>(
    () => ({
      prompt,
      currentVersion,
      nativeBuild,
      otaSummary,
      checking,
      applying,
      downloadProgress,
      error,
      dismissPrompt,
      checkNow,
      applyUpdate,
    }),
    [
      prompt,
      currentVersion,
      nativeBuild,
      otaSummary,
      checking,
      applying,
      downloadProgress,
      error,
      dismissPrompt,
      checkNow,
      applyUpdate,
    ],
  );

  return (
    <UpdateContext.Provider value={value}>
      {children}
      <AppUpdateSheet
        prompt={prompt}
        currentVersion={currentVersion}
        applying={applying}
        downloadProgress={downloadProgress}
        error={error}
        onDismiss={dismissPrompt}
        onApply={() => void applyUpdate()}
      />
    </UpdateContext.Provider>
  );
}
