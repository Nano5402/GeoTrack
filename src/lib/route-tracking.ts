import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { AndroidImportance, AndroidNotificationVisibility } from 'expo-notifications/build/NotificationChannelManager.types';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { haversineMeters } from './geo';
import {
  DAILY_ROUTE_END_MINUTE,
  DAILY_ROUTE_START_MINUTE,
  DAILY_ROUTE_WINDOW_LABEL,
  isWithinDailyRouteWindow,
  localDateKey,
  localMinuteOfDay,
  MAX_ROUTE_POINT_ACCURACY_M,
  trackingReasonLabel,
} from './routes';
import { uploadLocationPointsRemote } from './supabase';
import type {
  NewLocationPointInput,
  TrackingReason,
  WorkerTrackingState,
} from './types';

/**
 * Rastreo continuo del recorrido diario en segundo plano.
 *
 * - La tarea de ubicación se define en el ámbito global de este módulo, que se
 *   importa en la primera línea del layout raíz para que exista incluso cuando
 *   Android arranca el proceso en segundo plano sin montar la interfaz.
 * - Cada lectura válida (cada ~30 s / 30 m) se guarda en una cola local
 *   idempotente y se sube a `location_points`; si no hay red, la cola se
 *   vacía sola en el siguiente intento.
 * - El recorrido solo se registra en el horario laboral (7:30 a. m. a
 *   4:45 p. m., hora local del teléfono); las lecturas fuera de ese horario se
 *   descartan antes de entrar a la cola o subirse.
 * - El recordatorio diario de las 7:30 a. m. es una notificación local amable:
 *   el rastreo continúa aunque el trabajador no abra la app.
 */

export const ROUTE_LOCATION_TASK = 'ronda-route-location';
export const REMINDER_CHANNEL_ID = 'recordatorios';
export const REMINDER_HOUR = 7;
export const REMINDER_MINUTE = 30;
export const ROUTE_INTERVAL_MS = 15_000;
export const ROUTE_DISTANCE_M = 18;
export const DAILY_REMINDER_TYPE = 'daily-reminder';

const ACTIVE_USER_KEY = 'ronda.route.activeUser';
const LAST_POINT_KEY_PREFIX = 'ronda.route.lastPoint.';
const LAST_ANCHOR_KEY_PREFIX = 'ronda.route.anchor.';
const TASK_CONFIG_VERSION_KEY = 'ronda.route.taskConfigVersion';
const POWER_MODE_KEY = 'ronda.route.powerMode';
const CURRENT_TASK_CONFIG_VERSION = 'v4-adaptive-power-0730-1645';
const IDLE_ROUTE_INTERVAL_MS = 15 * 60_000;
const IDLE_ROUTE_DISTANCE_M = 400;
const STATIONARY_HEARTBEAT_MS = 15 * 60_000;
const MIN_CAPTURE_DISPLACEMENT_M = 20;
const QUEUE_KEY_PREFIX = 'ronda.route.pending.';
const REMINDER_ID_KEY = 'ronda.route.reminderId';
const MAX_QUEUED_POINTS = 8000;
const UPLOAD_BATCH_SIZE = 100;

type RoutePowerMode = 'active' | 'idle';

function desiredRoutePowerMode(now: Date = new Date()): RoutePowerMode {
  const minute = localMinuteOfDay(now);
  // Activamos alta precisión 10 min antes de las 7:30 a. m. hasta 5 min tras las 4:45 p. m.
  return minute >= DAILY_ROUTE_START_MINUTE - 10 && minute <= DAILY_ROUTE_END_MINUTE + 5
    ? 'active'
    : 'idle';
}

let routeQueueMutex: Promise<void> = Promise.resolve();

/** Serializa todas las mutaciones de la cola GPS en AsyncStorage. */
function withRouteQueueLock<T>(task: () => Promise<T>): Promise<T> {
  const next = routeQueueMutex.then(task, task);
  routeQueueMutex = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export type PendingRoutePoint = NewLocationPointInput & {
  queuedAt: string;
};

/* -------------------------------------------------------------------------- */
/*                         Identificador idempotente                          */
/* -------------------------------------------------------------------------- */

function hash32(seed: string): number[] {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;
  for (let index = 0; index < seed.length; index += 1) {
    const code = seed.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 0x01000193);
    h2 = Math.imul(h2 ^ code, 0x85ebca6b);
    h3 = Math.imul(h3 ^ code, 0xc2b2ae35);
    h4 = Math.imul(h4 ^ code, 0x27d4eb2f);
  }
  // Mezcla final para que cambios pequeños cambien todos los bits.
  const mix = (value: number) => {
    let x = value;
    x ^= x >>> 16;
    x = Math.imul(x, 0x7feb352d);
    x ^= x >>> 15;
    x = Math.imul(x, 0x846ca68b);
    x ^= x >>> 16;
    return x >>> 0;
  };
  return [mix(h1), mix(h2), mix(h3), mix(h4)];
}

/**
 * UUID determinista a partir de la hora y coordenadas de la lectura. Si el
 * servicio de ubicación entrega dos veces la misma lectura, el cliente genera
 * el mismo `client_id` y el servidor ignora el duplicado.
 */
export function routePointClientId(
  capturedAtMs: number,
  latitude: number,
  longitude: number,
): string {
  const parts = hash32(
    `${Math.round(capturedAtMs)}:${latitude.toFixed(6)}:${longitude.toFixed(6)}`,
  ).map((value) => value.toString(16).padStart(8, '0'));
  const hex = parts.join('');
  // Bits de versión (4) y variante (RFC 4122) para que sea un UUID válido.
  const versioned = `${hex.slice(0, 12)}4${hex.slice(13, 16)}`;
  const variantNibble = (parseInt(hex[16], 16) & 0x3) | 0x8;
  const rest = `${variantNibble.toString(16)}${hex.slice(17)}`;
  return `${versioned.slice(0, 8)}-${versioned.slice(8, 12)}-${versioned.slice(12, 16)}-${rest.slice(0, 4)}-${rest.slice(4, 16)}`;
}

/* -------------------------------------------------------------------------- */
/*                            Cola local de puntos                            */
/* -------------------------------------------------------------------------- */

function queueKey(employeeId: string): string {
  return `${QUEUE_KEY_PREFIX}${employeeId}`;
}

function lastPointKey(employeeId: string): string {
  return `${LAST_POINT_KEY_PREFIX}${employeeId}`;
}

function lastAnchorKey(employeeId: string): string {
  return `${LAST_ANCHOR_KEY_PREFIX}${employeeId}`;
}

type StoredAnchor = {
  latitude: number;
  longitude: number;
  capturedAt: string;
};

async function readLastAnchor(employeeId: string): Promise<StoredAnchor | null> {
  try {
    const raw = await AsyncStorage.getItem(lastAnchorKey(employeeId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredAnchor;
    if (
      parsed &&
      Number.isFinite(parsed.latitude) &&
      Number.isFinite(parsed.longitude) &&
      typeof parsed.capturedAt === 'string'
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

async function writeLastAnchor(employeeId: string, anchor: StoredAnchor): Promise<void> {
  await AsyncStorage.setItem(lastAnchorKey(employeeId), JSON.stringify(anchor)).catch(
    () => undefined,
  );
}

async function readRouteQueue(employeeId: string): Promise<PendingRoutePoint[]> {
  try {
    const raw = await AsyncStorage.getItem(queueKey(employeeId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (item): item is PendingRoutePoint =>
        Boolean(item) &&
        typeof item.clientId === 'string' &&
        typeof item.capturedAt === 'string' &&
        Number.isFinite(item.latitude) &&
        Number.isFinite(item.longitude) &&
        Number.isFinite(item.accuracyM),
    );
    // Descarta puntos encolados por versiones anteriores fuera del horario.
    const inWindow = valid.filter((item) => isWithinDailyRouteWindow(item.capturedAt));
    return inWindow;
  } catch (error) {
    console.warn('No se pudo leer la cola de puntos del recorrido:', error);
    return [];
  }
}

async function writeRouteQueue(employeeId: string, items: PendingRoutePoint[]): Promise<void> {
  if (items.length === 0) {
    await AsyncStorage.removeItem(queueKey(employeeId));
  } else {
    await AsyncStorage.setItem(queueKey(employeeId), JSON.stringify(items));
  }
}

async function appendRoutePoints(
  employeeId: string,
  points: PendingRoutePoint[],
): Promise<void> {
  if (points.length === 0) return;
  return withRouteQueueLock(async () => {
    const current = await readRouteQueue(employeeId);
    const known = new Set(current.map((item) => item.clientId));
    const additions = points.filter(
      (point) =>
        !known.has(point.clientId) && isWithinDailyRouteWindow(point.capturedAt),
    );
    if (additions.length === 0) return;
    const merged = [...current, ...additions];
    const trimmed =
      merged.length > MAX_QUEUED_POINTS
        ? merged.slice(merged.length - MAX_QUEUED_POINTS)
        : merged;
    await writeRouteQueue(employeeId, trimmed);
  });
}

async function removeQueuedPoints(employeeId: string, ids: Set<string>): Promise<void> {
  if (ids.size === 0) return;
  return withRouteQueueLock(async () => {
    const current = await readRouteQueue(employeeId);
    const next = current.filter((item) => !ids.has(item.clientId));
    if (next.length !== current.length) await writeRouteQueue(employeeId, next);
  });
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return String(error ?? 'Error desconocido');
}

/**
 * Errores definitivos: el servidor rechazó el contenido del punto. No tiene
 * sentido reintentarlos; los errores de red o sesión sí se conservan.
 */
function isPermanentPointError(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    normalized.includes('solo puedes registrar') ||
    normalized.includes('simulada') ||
    normalized.includes('precisión') ||
    normalized.includes('precision') ||
    normalized.includes('no son válidas') ||
    normalized.includes('no es válida') ||
    normalized.includes('no es valida') ||
    normalized.includes('no existe') ||
    normalized.includes('demasiado antiguo') ||
    normalized.includes('invalid input syntax') ||
    normalized.includes('violates check constraint')
  );
}

const flushingByEmployee = new Map<string, Promise<number>>();

function toRemotePayload(point: PendingRoutePoint): NewLocationPointInput {
  return {
    clientId: point.clientId,
    latitude: point.latitude,
    longitude: point.longitude,
    accuracyM: point.accuracyM,
    capturedAt: point.capturedAt,
  };
}

/**
 * Sube en lotes los puntos pendientes del trabajador. Si un lote falla por un
 * único punto inválido, aísla el punto defectuoso para no perder los demás.
 */
export async function flushRouteQueue(employeeId: string): Promise<number> {
  if (!employeeId) return 0;
  const active = flushingByEmployee.get(employeeId);
  if (active) return active;

  const task = (async () => {
    let uploaded = 0;
    try {
      for (let pass = 0; pass < 3; pass += 1) {
        const snapshot = await withRouteQueueLock(() => readRouteQueue(employeeId));
        if (snapshot.length === 0) break;
        let haltedByNetwork = false;

        for (let index = 0; index < snapshot.length; index += UPLOAD_BATCH_SIZE) {
          const batch = snapshot.slice(index, index + UPLOAD_BATCH_SIZE);
          const ids = new Set(batch.map((point) => point.clientId));
          try {
            await uploadLocationPointsRemote(
              employeeId,
              batch.map(toRemotePayload),
            );
            uploaded += batch.length;
            await removeQueuedPoints(employeeId, ids);
          } catch (error) {
            const message = errorMessage(error);
            if (!isPermanentPointError(message)) {
              haltedByNetwork = true;
              break;
            }
            // Aislamos individualmente el punto rechazado para salvar los válidos del lote.
            for (const single of batch) {
              try {
                await uploadLocationPointsRemote(employeeId, [toRemotePayload(single)]);
                uploaded += 1;
                await removeQueuedPoints(employeeId, new Set([single.clientId]));
              } catch (singleErr) {
                const singleMsg = errorMessage(singleErr);
                if (isPermanentPointError(singleMsg)) {
                  console.warn('Punto de recorrido inválido descartado:', singleMsg);
                  await removeQueuedPoints(employeeId, new Set([single.clientId]));
                } else {
                  haltedByNetwork = true;
                  break;
                }
              }
            }
            if (haltedByNetwork) break;
          }
        }

        if (haltedByNetwork) break;
      }
      return uploaded;
    } catch (error) {
      console.warn('No se pudo vaciar la cola del recorrido:', error);
      return uploaded;
    } finally {
      flushingByEmployee.delete(employeeId);
    }
  })();

  flushingByEmployee.set(employeeId, task);
  return task;
}

export async function getPendingRoutePointCount(employeeId: string): Promise<number> {
  if (!employeeId) return 0;
  return (await readRouteQueue(employeeId)).length;
}

export async function getLastRoutePointAt(employeeId: string): Promise<string | null> {
  if (!employeeId) return null;
  try {
    return await AsyncStorage.getItem(lastPointKey(employeeId));
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/*                      Tarea global de ubicación (fondo)                     */
/* -------------------------------------------------------------------------- */

function locationToPoint(location: Location.LocationObject): PendingRoutePoint | null {
  const coords = location?.coords;
  if (!coords) return null;
  const latitude = Number(coords.latitude);
  const longitude = Number(coords.longitude);
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }
  // Nunca registramos lecturas simuladas en el recorrido.
  if (location.mocked) return null;

  const accuracyM = Number(coords.accuracy);
  // Descartamos lecturas de antena/red de baja calidad (> 65 m) para que el
  // recorrido no dibuje saltos falsos hacia torres celulares estando en interior.
  if (
    !Number.isFinite(accuracyM) ||
    accuracyM <= 0 ||
    accuracyM > MAX_ROUTE_POINT_ACCURACY_M
  ) {
    return null;
  }

  const now = Date.now();
  let capturedMs = Number(location.timestamp);
  if (!Number.isFinite(capturedMs) || capturedMs <= 0) capturedMs = now;
  if (capturedMs > now + 4 * 60_000) capturedMs = now;
  // Lecturas buffereadas muy antiguas no aportan al recorrido del día.
  if (now - capturedMs > 48 * 60 * 60_000) return null;
  // Solo se registra trayecto dentro del horario laboral (07:30–16:45 local).
  if (!isWithinDailyRouteWindow(capturedMs)) return null;

  return {
    clientId: routePointClientId(capturedMs, latitude, longitude),
    latitude,
    longitude,
    accuracyM,
    capturedAt: new Date(capturedMs).toISOString(),
    queuedAt: new Date(now).toISOString(),
  };
}

async function handleLocationTask(locations: Location.LocationObject[] | undefined): Promise<void> {
  if (Platform.OS === 'web') return;
  const employeeId = await AsyncStorage.getItem(ACTIVE_USER_KEY);
  if (!employeeId) return;

  const candidates: PendingRoutePoint[] = [];
  for (const location of locations ?? []) {
    const point = locationToPoint(location);
    if (point) candidates.push(point);
  }

  candidates.sort(
    (a, b) => new Date(a.capturedAt).getTime() - new Date(b.capturedAt).getTime(),
  );

  let anchor = await readLastAnchor(employeeId);
  const accepted: PendingRoutePoint[] = [];
  let latestSeenAt: string | null = null;

  for (const point of candidates) {
    latestSeenAt = point.capturedAt;
    if (!anchor) {
      accepted.push(point);
      anchor = {
        latitude: point.latitude,
        longitude: point.longitude,
        capturedAt: point.capturedAt,
      };
      continue;
    }

    const sameDay = localDateKey(anchor.capturedAt) === localDateKey(point.capturedAt);
    const displacementM = haversineMeters(anchor, point);
    const elapsedMs =
      new Date(point.capturedAt).getTime() - new Date(anchor.capturedAt).getTime();
    const minMoveM = Math.max(MIN_CAPTURE_DISPLACEMENT_M, point.accuracyM * 0.78);

    // Si sigue en el mismo sitio el mismo día, no llenamos la base con puntos
    // redundantes de deriva GPS; solo guardamos un latido cada 15 min.
    if (sameDay && displacementM < minMoveM && elapsedMs < STATIONARY_HEARTBEAT_MS) {
      continue;
    }

    accepted.push(point);
    anchor = {
      latitude: point.latitude,
      longitude: point.longitude,
      capturedAt: point.capturedAt,
    };
  }

  if (latestSeenAt) {
    await AsyncStorage.setItem(lastPointKey(employeeId), latestSeenAt).catch(
      () => undefined,
    );
  }
  if (accepted.length > 0) {
    await appendRoutePoints(employeeId, accepted);
    if (anchor) {
      await writeLastAnchor(employeeId, anchor);
    }
  }
  await flushRouteQueue(employeeId);
  await syncTaskPowerProfile().catch(() => undefined);
}

TaskManager.defineTask<{ locations?: Location.LocationObject[] }>(
  ROUTE_LOCATION_TASK,
  async ({ data, error }) => {
    if (error) {
      console.warn('Tarea de recorrido con error:', error.message);
      return;
    }
    try {
      await handleLocationTask(data?.locations);
    } catch (taskError) {
      console.warn('No se pudo procesar la lectura del recorrido:', taskError);
    }
  },
);

/* -------------------------------------------------------------------------- */
/*                           Permisos y ciclo de vida                         */
/* -------------------------------------------------------------------------- */

function isSupportedPlatform(): boolean {
  return Platform.OS !== 'web';
}

function unsupportedState(): WorkerTrackingState {
  return {
    supported: false,
    active: false,
    foregroundPermission: false,
    backgroundPermission: false,
    servicesEnabled: false,
    taskRegistered: false,
    reminderScheduled: false,
    reason: 'unsupported',
    message: trackingReasonLabel('unsupported'),
    lastPointAt: null,
    pendingPoints: 0,
  };
}

function initialWorkerTrackingState(): WorkerTrackingState {
  return {
    supported: true,
    active: false,
    foregroundPermission: false,
    backgroundPermission: false,
    servicesEnabled: true,
    taskRegistered: false,
    reminderScheduled: false,
    reason: 'not_tracking',
    message: trackingReasonLabel('not_tracking'),
    lastPointAt: null,
    pendingPoints: 0,
  };
}

export function inactiveTrackingState(): WorkerTrackingState {
  return isSupportedPlatform() ? initialWorkerTrackingState() : unsupportedState();
}

async function isReminderScheduled(): Promise<boolean> {
  if (!isSupportedPlatform()) return false;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    return scheduled.some(
      (item) =>
        (item.content?.data as Record<string, unknown> | undefined)?.type ===
        DAILY_REMINDER_TYPE,
    );
  } catch {
    return false;
  }
}

type SnapshotOverrides = {
  reason?: TrackingReason;
  message?: string | null;
};

async function buildTrackingSnapshot(
  employeeId?: string | null,
  overrides?: SnapshotOverrides,
): Promise<WorkerTrackingState> {
  if (!isSupportedPlatform()) return unsupportedState();

  const [foregroundPermission, backgroundPermission, servicesEnabled, taskRegistered, reminderScheduled] =
    await Promise.all([
      Location.getForegroundPermissionsAsync()
        .then((result) => result.status === 'granted')
        .catch(() => false),
      Location.getBackgroundPermissionsAsync()
        .then((result) => result.status === 'granted')
        .catch(() => false),
      Location.hasServicesEnabledAsync().catch(() => true),
      TaskManager.isTaskRegisteredAsync(ROUTE_LOCATION_TASK).catch(() => false),
      isReminderScheduled(),
    ]);

  const [lastPointAt, pendingPoints] = await Promise.all([
    employeeId ? getLastRoutePointAt(employeeId) : Promise.resolve(null),
    employeeId ? getPendingRoutePointCount(employeeId) : Promise.resolve(0),
  ]);

  let reason: TrackingReason;
  if (overrides?.reason) reason = overrides.reason;
  else if (!foregroundPermission) reason = 'no_location_permission';
  else if (!backgroundPermission) reason = 'no_background_permission';
  else if (!servicesEnabled) reason = 'location_services_off';
  else if (!taskRegistered) reason = 'not_tracking';
  else reason = 'active';

  // Si la tarea sigue registrada pero se revocó un permiso o se apagó la
  // ubicación, el rastreo efectivo no está activo aunque el servicio exista.
  const active =
    reason === 'active' && foregroundPermission && backgroundPermission && servicesEnabled && taskRegistered;

  return {
    supported: true,
    active,
    foregroundPermission,
    backgroundPermission,
    servicesEnabled,
    taskRegistered,
    reminderScheduled,
    reason,
    message: overrides?.message ?? (reason === 'active' ? null : trackingReasonLabel(reason)),
    lastPointAt,
    pendingPoints,
  };
}

export async function getRouteTrackingSnapshot(
  employeeId?: string | null,
): Promise<WorkerTrackingState> {
  return buildTrackingSnapshot(employeeId);
}

function buildTaskOptions(mode: RoutePowerMode): Location.LocationTaskOptions {
  if (mode === 'idle') {
    return {
      accuracy: Location.Accuracy.Low,
      timeInterval: IDLE_ROUTE_INTERVAL_MS,
      distanceInterval: IDLE_ROUTE_DISTANCE_M,
      deferredUpdatesInterval: IDLE_ROUTE_INTERVAL_MS,
      activityType: Location.ActivityType.Other,
      pausesUpdatesAutomatically: true,
      showsBackgroundLocationIndicator: false,
      foregroundService: {
        notificationTitle: 'GeoTrack · en espera fuera de horario',
        notificationBody: `El registro GPS se reanuda automáticamente (${DAILY_ROUTE_WINDOW_LABEL})`,
        notificationColor: '#2DF0B5',
        killServiceOnDestroy: false,
      },
    };
  }
  return {
    accuracy: Location.Accuracy.High,
    timeInterval: ROUTE_INTERVAL_MS,
    distanceInterval: ROUTE_DISTANCE_M,
    deferredUpdatesInterval: ROUTE_INTERVAL_MS,
    activityType: Location.ActivityType.Other,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'GeoTrack · recorrido diario',
      notificationBody: `Horario de registro: ${DAILY_ROUTE_WINDOW_LABEL}`,
      notificationColor: '#2DF0B5',
      killServiceOnDestroy: false,
    },
  };
}

let powerSyncInFlight = false;

/**
 * Conmuta entre alta precisión (15 s / 18 m en horario laboral) y bajo consumo
 * (cada 15 min / 400 m fuera de horario) para ahorrar batería de noche y fines
 * de semana sin perder el arranque automático a las 7:30 a. m.
 */
async function syncTaskPowerProfile(): Promise<void> {
  if (!isSupportedPlatform() || powerSyncInFlight) return;
  powerSyncInFlight = true;
  try {
    const registered = await TaskManager.isTaskRegisteredAsync(
      ROUTE_LOCATION_TASK,
    ).catch(() => false);
    if (!registered) return;

    const desired = desiredRoutePowerMode();
    const [storedMode, storedVersion] = await Promise.all([
      AsyncStorage.getItem(POWER_MODE_KEY).catch(() => null),
      AsyncStorage.getItem(TASK_CONFIG_VERSION_KEY).catch(() => null),
    ]);
    if (storedMode === desired && storedVersion === CURRENT_TASK_CONFIG_VERSION) {
      return;
    }

    await Location.startLocationUpdatesAsync(
      ROUTE_LOCATION_TASK,
      buildTaskOptions(desired),
    );
    await Promise.all([
      AsyncStorage.setItem(POWER_MODE_KEY, desired).catch(() => undefined),
      AsyncStorage.setItem(
        TASK_CONFIG_VERSION_KEY,
        CURRENT_TASK_CONFIG_VERSION,
      ).catch(() => undefined),
    ]);
  } finally {
    powerSyncInFlight = false;
  }
}

export async function setActiveRouteTrackingUser(employeeId: string): Promise<void> {
  await AsyncStorage.setItem(ACTIVE_USER_KEY, employeeId).catch(() => undefined);
}

export async function clearActiveRouteTrackingUser(): Promise<void> {
  await AsyncStorage.removeItem(ACTIVE_USER_KEY).catch(() => undefined);
}

/**
 * Comprueba permisos y, si ya están concedidos (o si se piden ahora), inicia
 * la tarea de ubicación en segundo plano. No lanza excepciones: devuelve el
 * estado resultante para que la interfaz explique qué falta.
 */
export async function startRouteTracking(
  employeeId: string,
  options: { requestPermissions: boolean },
): Promise<WorkerTrackingState> {
  if (!isSupportedPlatform()) return unsupportedState();
  await setActiveRouteTrackingUser(employeeId);

  try {
    let foreground = await Location.getForegroundPermissionsAsync();
    if (foreground.status !== 'granted' && options.requestPermissions) {
      foreground = await Location.requestForegroundPermissionsAsync();
    }
    if (foreground.status !== 'granted') {
      return buildTrackingSnapshot(employeeId, {
        reason: 'no_location_permission',
        message: trackingReasonLabel('no_location_permission'),
      });
    }

    let background = await Location.getBackgroundPermissionsAsync();
    if (background.status !== 'granted' && options.requestPermissions) {
      // En Android 11+ esto abre los ajustes de ubicación del sistema; el
      // trabajador debe elegir «Permitir todo el tiempo». Al volver a la app
      // se reintenta automáticamente.
      background = await Location.requestBackgroundPermissionsAsync();
    }
    if (background.status !== 'granted') {
      return buildTrackingSnapshot(employeeId, {
        reason: 'no_background_permission',
        message: trackingReasonLabel('no_background_permission'),
      });
    }

    const servicesEnabled = await Location.hasServicesEnabledAsync().catch(() => true);
    if (!servicesEnabled) {
      return buildTrackingSnapshot(employeeId, {
        reason: 'location_services_off',
        message: trackingReasonLabel('location_services_off'),
      });
    }

    const desiredMode = desiredRoutePowerMode();
    const [alreadyRegistered, storedConfigVersion, storedPowerMode] =
      await Promise.all([
        TaskManager.isTaskRegisteredAsync(ROUTE_LOCATION_TASK).catch(() => false),
        AsyncStorage.getItem(TASK_CONFIG_VERSION_KEY).catch(() => null),
        AsyncStorage.getItem(POWER_MODE_KEY).catch(() => null),
      ]);
    if (
      !alreadyRegistered ||
      storedConfigVersion !== CURRENT_TASK_CONFIG_VERSION ||
      storedPowerMode !== desiredMode
    ) {
      if (alreadyRegistered && storedConfigVersion !== CURRENT_TASK_CONFIG_VERSION) {
        await Location.stopLocationUpdatesAsync(ROUTE_LOCATION_TASK).catch(
          () => undefined,
        );
      }
      await Location.startLocationUpdatesAsync(
        ROUTE_LOCATION_TASK,
        buildTaskOptions(desiredMode),
      );
      await Promise.all([
        AsyncStorage.setItem(
          TASK_CONFIG_VERSION_KEY,
          CURRENT_TASK_CONFIG_VERSION,
        ).catch(() => undefined),
        AsyncStorage.setItem(POWER_MODE_KEY, desiredMode).catch(() => undefined),
      ]);
    }
    return buildTrackingSnapshot(employeeId);
  } catch (error) {
    const message = errorMessage(error);
    const normalized = message.toLowerCase();
    let reason: TrackingReason = 'error';
    if (normalized.includes('background')) reason = 'no_background_permission';
    else if (normalized.includes('foreground')) reason = 'no_location_permission';
    console.warn('No se pudo iniciar el rastreo del recorrido:', message);
    return buildTrackingSnapshot(employeeId, { reason, message });
  }
}

export async function stopRouteTracking(): Promise<void> {
  if (isSupportedPlatform()) {
    try {
      const registered = await TaskManager.isTaskRegisteredAsync(
        ROUTE_LOCATION_TASK,
      ).catch(() => false);
      if (registered) {
        await Location.stopLocationUpdatesAsync(ROUTE_LOCATION_TASK);
      }
    } catch (error) {
      console.warn('No se pudo detener la tarea de recorrido:', error);
    }
  }
  await AsyncStorage.removeItem(POWER_MODE_KEY).catch(() => undefined);
  await clearActiveRouteTrackingUser();
}

/* -------------------------------------------------------------------------- */
/*                       Recordatorio diario 7:30 a. m.                       */
/* -------------------------------------------------------------------------- */

export type ReminderResult = {
  scheduled: boolean;
  reason: 'scheduled' | 'denied' | 'unsupported' | 'error';
  message?: string;
};

async function configureReminderChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
    name: 'Recordatorios del recorrido',
    description:
      'Avisos amables del recorrido diario: inicio, rastreo inactivo, cierre y resumen.',
    importance: AndroidImportance.DEFAULT,
    lightColor: '#2DF0B5',
    lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
    sound: 'default',
    enableVibrate: false,
    showBadge: false,
  });
}

/**
 * Programa (una sola vez) el recordatorio local diario de las 7:30 a. m.
 * Si ya existe no lo duplica. No pide permiso salvo que se indique.
 */
export async function ensureDailyRouteReminder(options?: {
  requestPermission?: boolean;
}): Promise<ReminderResult> {
  if (!isSupportedPlatform()) {
    return { scheduled: false, reason: 'unsupported' };
  }
  try {
    await configureReminderChannel();

    let permission = await Notifications.getPermissionsAsync();
    if (permission.status !== 'granted' && options?.requestPermission) {
      permission = await Notifications.requestPermissionsAsync();
    }
    if (permission.status !== 'granted') {
      return {
        scheduled: false,
        reason: 'denied',
        message:
          'Activa el permiso de notificaciones para recibir el recordatorio de las 7:30 a. m.',
      };
    }

    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    const existing = scheduled.find(
      (item) =>
        (item.content?.data as Record<string, unknown> | undefined)?.type ===
        DAILY_REMINDER_TYPE,
    );
    if (existing) {
      await AsyncStorage.setItem(REMINDER_ID_KEY, existing.identifier).catch(
        () => undefined,
      );
      return { scheduled: true, reason: 'scheduled' };
    }

    const trigger: Notifications.DailyTriggerInput = {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour: REMINDER_HOUR,
      minute: REMINDER_MINUTE,
      ...(Platform.OS === 'android' ? { channelId: REMINDER_CHANNEL_ID } : {}),
    };
    const identifier = await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Buenos días',
        body: 'Abre GeoTrack para iniciar tu día.',
        data: { type: DAILY_REMINDER_TYPE, url: '/(tabs)/index' },
        sound: 'default',
      },
      trigger,
    });
    await AsyncStorage.setItem(REMINDER_ID_KEY, identifier).catch(() => undefined);
    return { scheduled: true, reason: 'scheduled' };
  } catch (error) {
    console.warn('No se pudo programar el recordatorio diario:', error);
    return { scheduled: false, reason: 'error', message: errorMessage(error) };
  }
}

export async function cancelDailyRouteReminder(): Promise<void> {
  if (!isSupportedPlatform()) return;
  try {
    const stored = await AsyncStorage.getItem(REMINDER_ID_KEY).catch(() => null);
    if (stored) {
      await Notifications.cancelScheduledNotificationAsync(stored).catch(
        () => undefined,
      );
    }
    const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(
      () => [],
    );
    for (const item of scheduled) {
      const data = item.content?.data as Record<string, unknown> | undefined;
      if (data?.type === DAILY_REMINDER_TYPE) {
        await Notifications.cancelScheduledNotificationAsync(item.identifier).catch(
          () => undefined,
        );
      }
    }
  } catch (error) {
    console.warn('No se pudo cancelar el recordatorio diario:', error);
  }
  await AsyncStorage.removeItem(REMINDER_ID_KEY).catch(() => undefined);
}

export function trackingAppVersion(): string | null {
  try {
    return Constants.expoConfig?.version ?? null;
  } catch {
    return null;
  }
}
