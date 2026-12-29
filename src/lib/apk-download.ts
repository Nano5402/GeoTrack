import { File, Paths } from 'expo-file-system';

export type ApkDownloadProgress = {
  received: number;
  total: number | null;
};

const MIN_VALID_APK_BYTES = 1_000_000;

async function isValidApkArchive(file: File): Promise<boolean> {
  try {
    if (!file.exists) return false;
    if (typeof file.size === 'number' && file.size < MIN_VALID_APK_BYTES) {
      return false;
    }
    const handle = file.open();
    try {
      const magic = await handle.readBytes(4);
      // Todo APK es un archivo ZIP válido con cabecera PK\x03\x04.
      return (
        magic.length === 4 &&
        magic[0] === 0x50 &&
        magic[1] === 0x4b &&
        magic[2] === 0x03 &&
        magic[3] === 0x04
      );
    } finally {
      handle.close();
    }
  } catch {
    return false;
  }
}

/**
 * Descarga el APK en la caché de la app, verifica que sea un paquete Android
 * íntegro (no un HTML de error o portal cautivo) y abre el instalador.
 */
export async function downloadApkFile(
  url: string,
  onProgress: (progress: ApkDownloadProgress) => void,
): Promise<File> {
  const destination = new File(Paths.cache, 'geotrack-update.apk');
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
  if (!(await isValidApkArchive(file))) {
    try {
      if (file.exists) file.delete();
    } catch {
      // Ignorar error de limpieza.
    }
    throw new Error('El archivo descargado no es un paquete APK válido.');
  }
  return file;
}

export async function installApkFile(file: File): Promise<void> {
  await file.preview({ mimeType: 'application/vnd.android.package-archive' });
}
