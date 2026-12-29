import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';

export function deleteTempCacheFile(uri: string | null | undefined): void {
  if (!uri || Platform.OS === 'web') return;
  try {
    if (!uri.includes(Paths.cache.uri) || uri.includes('ronda-pending')) return;
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Ignorar fallos de limpieza de caché.
  }
}

/**
 * Redimensiona y recomprime la selfie antes de guardarla o subirla.
 * Si algo falla, conserva la captura original para no bloquear el envío.
 */
export async function optimizeCheckinPhoto(uri: string): Promise<string> {
  try {
    const context = ImageManipulator.manipulate(uri);
    context.resize({ width: 1080 });
    const image = await context.renderAsync();
    const result = await image.saveAsync({
      compress: 0.6,
      format: SaveFormat.JPEG,
    });
    if (result.uri && result.uri !== uri) {
      deleteTempCacheFile(uri);
    }
    return result.uri;
  } catch (error) {
    console.warn('No se pudo optimizar la foto, se usará la original:', error);
    return uri;
  }
}
