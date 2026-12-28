import { File, Paths } from 'expo-file-system';

export type ApkDownloadProgress = {
  received: number;
  total: number | null;
};

/**
 * Descarga el APK en la caché de la app y abre el instalador del sistema.
 * El archivo se guarda en `cache/ronda-update.apk` y se reemplaza en cada intento.
 */
export async function downloadApkFile(
  url: string,
  onProgress: (progress: ApkDownloadProgress) => void,
): Promise<File> {
  const destination = new File(Paths.cache, 'ronda-update.apk');
  if (destination.exists) destination.delete();

  const task = File.createDownloadTask(url, destination, {
    onProgress: ({ bytesWritten, totalBytes }) => {
      onProgress({ received: bytesWritten, total: totalBytes > 0 ? totalBytes : null });
    },
  });

  const file = await task.downloadAsync();
  if (!file) {
    throw new Error('La descarga se detuvo antes de terminar.');
  }
  return file;
}

export async function installApkFile(file: File): Promise<void> {
  await file.preview({ mimeType: 'application/vnd.android.package-archive' });
}
