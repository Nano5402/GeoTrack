import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import type { NewCheckinInput } from './types';

/**
 * Cola local de envíos pendientes cuando el trabajador se queda sin conexión.
 * Cada envío conserva su foto en el directorio de documentos de la app y un
 * `clientId` idempotente para que el servidor nunca duplique la evidencia al
 * reintentarlo automáticamente.
 */

const QUEUE_PREFIX = 'ronda.pendingCheckins.';
const PENDING_PHOTO_DIR = 'ronda-pending';

export type PendingCheckin = {
  id: string;
  input: NewCheckinInput;
  createdAt: string;
  attempts: number;
  lastError?: string | null;
};

function storageKey(profileId: string): string {
  return `${QUEUE_PREFIX}${profileId}`;
}

let queueMutex: Promise<void> = Promise.resolve();

/** Serializa lecturas-modificaciones-escrituras en AsyncStorage para evitar pérdidas por carrera. */
function withQueueLock<T>(task: () => Promise<T>): Promise<T> {
  const next = queueMutex.then(task, task);
  queueMutex = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

/** UUID v4 con respaldo si el entorno no expone crypto.randomUUID. */
export function createClientId(): string {
  const cryptoApi = (globalThis as { crypto?: Crypto }).crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID();
  }
  const bytes = new Uint8Array(16);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'));
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex
    .slice(6, 8)
    .join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10, 16).join('')}`;
}

async function readQueue(profileId: string): Promise<PendingCheckin[]> {
  try {
    const raw = await AsyncStorage.getItem(storageKey(profileId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PendingCheckin =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        Boolean(item.input) &&
        typeof item.input.photoUri === 'string',
    );
  } catch (error) {
    console.warn('No se pudo leer la cola de envíos pendientes:', error);
    return [];
  }
}

async function writeQueue(profileId: string, items: PendingCheckin[]): Promise<void> {
  if (items.length === 0) {
    await AsyncStorage.removeItem(storageKey(profileId));
  } else {
    await AsyncStorage.setItem(storageKey(profileId), JSON.stringify(items));
  }
}

export async function loadPendingCheckins(profileId: string): Promise<PendingCheckin[]> {
  return readQueue(profileId);
}

/** Copia la foto a documentos de la app para que sobreviva al cierre de la app. */
async function persistPendingPhoto(uri: string, clientId: string): Promise<string> {
  if (!uri || Platform.OS === 'web' || /^(https?|data|blob):/i.test(uri)) return uri;
  try {
    const directory = new Directory(Paths.document, PENDING_PHOTO_DIR);
    if (!directory.exists) {
      directory.create({ intermediates: true, idempotent: true });
    }
    const destination = new File(directory, `${clientId}.jpg`);
    if (destination.exists) destination.delete();
    const sourceFile = new File(uri);
    await sourceFile.copy(destination);
    // Si el origen era un archivo temporal en caché, lo limpiamos tras copiarlo.
    if (uri.includes(Paths.cache.uri) && !uri.includes(PENDING_PHOTO_DIR)) {
      try {
        if (sourceFile.exists) sourceFile.delete();
      } catch {
        // Ignorar si ya fue limpiado por el sistema.
      }
    }
    return destination.uri;
  } catch (error) {
    console.warn('No se pudo conservar la foto pendiente:', error);
    return uri;
  }
}

function deletePendingPhoto(uri: string): void {
  if (!uri || Platform.OS === 'web' || !uri.includes(PENDING_PHOTO_DIR)) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // La limpieza de la copia local no debe interrumpir el reintento.
  }
}

export async function enqueuePendingCheckin(
  profileId: string,
  input: NewCheckinInput,
  lastError?: string | null,
): Promise<PendingCheckin> {
  return withQueueLock(async () => {
    const items = await readQueue(profileId);
    const id = input.clientId?.trim() || createClientId();
    const existingIndex = items.findIndex((item) => item.id === id);
    const photoUri =
      existingIndex >= 0
        ? items[existingIndex].input.photoUri
        : await persistPendingPhoto(input.photoUri, id);

    const entry: PendingCheckin = {
      id,
      input: {
        ...input,
        clientId: id,
        photoUri,
      },
      createdAt:
        existingIndex >= 0 ? items[existingIndex].createdAt : new Date().toISOString(),
      attempts: (existingIndex >= 0 ? items[existingIndex].attempts : 0) + 1,
      lastError: lastError ?? null,
    };

    if (existingIndex >= 0) items[existingIndex] = entry;
    else items.push(entry);

    await writeQueue(profileId, items);
    return entry;
  });
}

export async function markPendingAttempt(
  profileId: string,
  id: string,
  error: string,
): Promise<void> {
  return withQueueLock(async () => {
    const items = await readQueue(profileId);
    const index = items.findIndex((item) => item.id === id);
    if (index < 0) return;
    items[index] = {
      ...items[index],
      attempts: items[index].attempts + 1,
      lastError: error,
    };
    await writeQueue(profileId, items);
  });
}

export async function removePendingCheckin(
  profileId: string,
  id: string,
): Promise<void> {
  return withQueueLock(async () => {
    const items = await readQueue(profileId);
    const target = items.find((item) => item.id === id);
    if (target) deletePendingPhoto(target.input.photoUri);
    const next = items.filter((item) => item.id !== id);
    await writeQueue(profileId, next);
  });
}

export async function clearPendingCheckins(profileId: string): Promise<void> {
  return withQueueLock(async () => {
    const items = await readQueue(profileId);
    for (const item of items) deletePendingPhoto(item.input.photoUri);
    await AsyncStorage.removeItem(storageKey(profileId)).catch(() => undefined);
  });
}
