import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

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
    return result.uri;
  } catch (error) {
    console.warn('No se pudo optimizar la foto, se usará la original:', error);
    return uri;
  }
}
