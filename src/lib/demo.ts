import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import type {
  Checkin,
  CreateUserInput,
  LocationPoint,
  NewCheckinInput,
  NewRequestInput,
  Profile,
  TeamMember,
  TrackingReason,
  TrackingStatus,
  UpdateUserInput,
  VerificationRequest,
} from './types';
import {
  DAILY_ROUTE_END_MINUTE,
  DAILY_ROUTE_START_MINUTE,
  localDateKey,
  shiftLocalDay,
  startOfLocalDay,
  trackingReasonLabel,
} from './routes';
import {
  authEmailFromUsername,
  normalizeUsername,
  usernameError,
  usernameSlug,
} from './username';

/**
 * Demo mode keeps everything on the device so the product can be explored
 * without a Supabase project. Photos taken with the camera are copied to the
 * app's document directory, and all records are stored in AsyncStorage.
 */

const STORAGE_KEY = 'ronda.demo.v6';

export const DEMO_PROFILE: Profile = {
  id: 'demo-supervisor',
  fullName: 'Andrea Salas',
  username: 'andrea.salas',
  email: 'andrea.salas@ronda.local',
  role: 'supervisor',
  phone: '+57 310 123 4567',
};

const DEMO_EMPLOYEES: Profile[] = [
  {
    id: 'demo-luis',
    fullName: 'Luis Ramírez',
    username: 'luis.ramirez',
    email: 'luis.ramirez@ronda.local',
    role: 'employee',
  },
  {
    id: 'demo-ana',
    fullName: 'Ana Torres',
    username: 'ana.torres',
    email: 'ana.torres@ronda.local',
    role: 'employee',
  },
  {
    id: 'demo-marco',
    fullName: 'Marco Díaz',
    username: 'marco.diaz',
    email: 'marco.diaz@ronda.local',
    role: 'employee',
  },
  {
    id: 'demo-sofia',
    fullName: 'Sofía Vega',
    username: 'sofia.vega',
    email: 'sofia.vega@ronda.local',
    role: 'employee',
  },
];

type DemoState = {
  checkins: Checkin[];
  requests: VerificationRequest[];
  users?: Profile[];
};

let state: DemoState | null = null;
const listeners = new Set<() => void>();

function isoMinutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

function isoMinutesFromNow(minutes: number): string {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

function seedCheckin(options: {
  id: string;
  employee: Profile;
  latitude: number;
  longitude: number;
  minutesAgo: number;
  accuracyM?: number;
  photo: string;
  note?: string;
  source?: 'manual' | 'request';
  requestId?: string;
}): Checkin {
  const createdAt = isoMinutesAgo(options.minutesAgo);
  return {
    id: options.id,
    employeeId: options.employee.id,
    employeeName: options.employee.fullName,
    latitude: options.latitude,
    longitude: options.longitude,
    accuracyM: options.accuracyM ?? 8,
    photoPath: options.photo,
    note: options.note ?? null,
    source: options.source ?? 'manual',
    requestId: options.requestId ?? null,
    locationCapturedAt: createdAt,
    locationMocked: false,
    clientId: null,
    photoWatermarked: false,
    createdAt,
  };
}

function seed(): DemoState {
  const [luis, ana, marco, sofia] = DEMO_EMPLOYEES;

  const checkins: Checkin[] = [
    seedCheckin({
      id: 'chk-1',
      employee: DEMO_PROFILE,
      latitude: 7.11935,
      longitude: -73.1227,
      minutesAgo: 35,
      accuracyM: 7,
      photo: 'https://i.pravatar.cc/500?img=47',
      note: 'Inicio de turno en el punto asignado.',
      source: 'request',
      requestId: 'req-3',
    }),
    seedCheckin({
      id: 'chk-2',
      employee: luis,
      latitude: 7.1201,
      longitude: -73.1218,
      minutesAgo: 55,
      accuracyM: 9,
      photo: 'https://i.pravatar.cc/500?img=12',
    }),
    seedCheckin({
      id: 'chk-3',
      employee: ana,
      latitude: 7.1142,
      longitude: -73.1265,
      minutesAgo: 80,
      accuracyM: 12,
      photo: 'https://i.pravatar.cc/500?img=45',
    }),
    seedCheckin({
      id: 'chk-4',
      employee: marco,
      latitude: 7.1055,
      longitude: -73.1189,
      minutesAgo: 140,
      accuracyM: 18,
      photo: 'https://i.pravatar.cc/500?img=33',
      note: 'Tráfico en la vía, ya voy en camino.',
    }),
    seedCheckin({
      id: 'chk-5',
      employee: sofia,
      latitude: 7.1218,
      longitude: -73.1241,
      minutesAgo: 185,
      accuracyM: 6,
      photo: 'https://i.pravatar.cc/500?img=5',
    }),
    seedCheckin({
      id: 'chk-6',
      employee: DEMO_PROFILE,
      latitude: 7.1195,
      longitude: -73.1221,
      minutesAgo: 60 * 26,
      accuracyM: 10,
      photo: 'https://i.pravatar.cc/500?img=47',
      note: 'Cierre de jornada.',
    }),
    seedCheckin({
      id: 'chk-7',
      employee: luis,
      latitude: 7.1177,
      longitude: -73.1233,
      minutesAgo: 60 * 27,
      accuracyM: 14,
      photo: 'https://i.pravatar.cc/500?img=12',
    }),
    seedCheckin({
      id: 'chk-8',
      employee: ana,
      latitude: 7.113,
      longitude: -73.128,
      minutesAgo: 60 * 29,
      accuracyM: 22,
      photo: 'https://i.pravatar.cc/500?img=45',
      note: 'Estacionamiento alterno por obras.',
    }),
  ];

  const requests: VerificationRequest[] = [
    {
      id: 'req-1',
      employeeId: DEMO_PROFILE.id,
      employeeName: DEMO_PROFILE.fullName,
      requestedByName: 'Sistema',
      note: 'Verificación aleatoria de identidad. Envía una selfie desde tu ubicación actual.',
      status: 'pending',
      dueAt: isoMinutesFromNow(22),
      createdAt: isoMinutesAgo(8),
      completedAt: null,
      remindedAt: null,
    },
    {
      id: 'req-2',
      employeeId: luis.id,
      employeeName: luis.fullName,
      requestedByName: DEMO_PROFILE.fullName,
      note: 'Confirma con una foto dónde estás en este momento.',
      status: 'pending',
      dueAt: isoMinutesFromNow(45),
      createdAt: isoMinutesAgo(15),
      completedAt: null,
      remindedAt: null,
    },
    {
      id: 'req-3',
      employeeId: DEMO_PROFILE.id,
      employeeName: DEMO_PROFILE.fullName,
      requestedByName: DEMO_PROFILE.fullName,
      note: 'Verificación de inicio de turno.',
      status: 'completed',
      dueAt: isoMinutesAgo(20),
      createdAt: isoMinutesAgo(90),
      completedAt: isoMinutesAgo(35),
      remindedAt: null,
    },
    {
      id: 'req-4',
      employeeId: ana.id,
      employeeName: ana.fullName,
      requestedByName: DEMO_PROFILE.fullName,
      note: 'GeoTrack de seguridad de la tarde.',
      status: 'expired',
      dueAt: isoMinutesAgo(70),
      createdAt: isoMinutesAgo(160),
      completedAt: null,
      remindedAt: null,
    },
  ];

  return {
    checkins,
    requests,
    users: [DEMO_PROFILE, ...DEMO_EMPLOYEES],
  };
}

function sortState(next: DemoState): DemoState {
  return {
    checkins: [...next.checkins].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    requests: [...next.requests].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    users: next.users ?? [],
  };
}

function normalize(next: DemoState): DemoState {
  const now = Date.now();
  return {
    ...next,
    users:
      Array.isArray(next.users) && next.users.length > 0
        ? next.users
        : [DEMO_PROFILE, ...DEMO_EMPLOYEES],
    requests: next.requests.map((request) =>
      request.status === 'pending' && new Date(request.dueAt).getTime() < now
        ? { ...request, status: 'expired' as const }
        : request,
    ),
  };
}

async function persist() {
  if (!state) return;
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    console.warn('No se pudo guardar el estado demo:', error);
  }
}

function emit() {
  for (const listener of listeners) listener();
}

async function ensureState(): Promise<DemoState> {
  if (state) return state;

  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DemoState;
      if (Array.isArray(parsed.checkins) && Array.isArray(parsed.requests)) {
        state = normalize(sortState(parsed));
        return state;
      }
    }
  } catch (error) {
    console.warn('No se pudo leer el estado demo:', error);
  }

  state = seed();
  await persist();
  return state;
}

async function persistPhoto(uri: string): Promise<string> {
  if (!uri || uri.startsWith('http') || Platform.OS === 'web') return uri;

  try {
    const directory = new Directory(Paths.document, 'ronda-photos');
    if (!directory.exists) {
      directory.create({ intermediates: true, idempotent: true });
    }
    const destination = new File(
      directory,
      `checkin-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`,
    );
    await new File(uri).copy(destination);
    return destination.uri;
  } catch (error) {
    console.warn('No se pudo conservar la foto, se usará la copia temporal:', error);
    return uri;
  }
}

export async function demoLoad(): Promise<{
  profile: Profile;
  checkins: Checkin[];
  requests: VerificationRequest[];
}> {
  const current = await ensureState();

  // La cuenta demo es de administración: ve todos los envíos y solicitudes.
  return {
    profile: DEMO_PROFILE,
    checkins: current.checkins,
    requests: current.requests,
  };
}

export async function demoUsers(): Promise<Profile[]> {
  const current = await ensureState();
  return current.users ?? [];
}

export async function demoTeam(): Promise<TeamMember[]> {
  const current = await ensureState();
  const employees = (current.users ?? []).filter((user) => user.role === 'employee');
  const statuses = await demoTrackingStatuses();
  const statusById = new Map(statuses.map((status) => [status.userId, status]));
  const recentPoints = await demoFetchLocationPoints(
    startOfLocalDay(shiftLocalDay(new Date(), -3)).toISOString(),
    new Date(Date.now() + 60_000).toISOString(),
  );
  const lastPointByEmployee = new Map<string, LocationPoint>();
  for (const point of recentPoints) {
    const previous = lastPointByEmployee.get(point.employeeId);
    if (!previous || previous.capturedAt < point.capturedAt) {
      lastPointByEmployee.set(point.employeeId, point);
    }
  }

  return employees
    .map((profile) => {
      const lastCheckin =
        current.checkins.find((checkin) => checkin.employeeId === profile.id) ?? null;
      const lastPoint = lastPointByEmployee.get(profile.id) ?? null;
      const active = statusById.get(profile.id)?.active ?? false;
      return {
        profile,
        lastCheckin,
        lastPoint: lastPoint
          ? {
              latitude: lastPoint.latitude,
              longitude: lastPoint.longitude,
              accuracyM: lastPoint.accuracyM,
              capturedAt: lastPoint.capturedAt,
            }
          : null,
        pendingRequests: current.requests.filter(
          (request) => request.employeeId === profile.id && request.status === 'pending',
        ).length,
        pushDevices: active || profile.id === 'demo-ana' ? 1 : 0,
        trackingStatus: statusById.get(profile.id) ?? null,
      };
    })
    .sort((a, b) => a.profile.fullName.localeCompare(b.profile.fullName));
}

/* -------------------------------------------------------------------------- */
/*                     Recorridos diarios (modo demo)                         */
/* -------------------------------------------------------------------------- */

const DEMO_TRACKING: Record<
  string,
  {
    active: boolean;
    reason: TrackingReason;
    backgroundPermission: boolean;
    locationPermission: boolean;
    serviceEnabled: boolean;
  }
> = {
  'demo-luis': {
    active: true,
    reason: 'active',
    backgroundPermission: true,
    locationPermission: true,
    serviceEnabled: true,
  },
  'demo-ana': {
    active: false,
    reason: 'no_background_permission',
    backgroundPermission: false,
    locationPermission: true,
    serviceEnabled: true,
  },
  'demo-marco': {
    active: false,
    reason: 'not_tracking',
    backgroundPermission: false,
    locationPermission: true,
    serviceEnabled: true,
  },
  'demo-sofia': {
    active: true,
    reason: 'active',
    backgroundPermission: true,
    locationPermission: true,
    serviceEnabled: true,
  },
};

const DEMO_BASES: Record<string, { latitude: number; longitude: number }> = {
  'demo-luis': { latitude: 7.1193, longitude: -73.1227 },
  'demo-ana': { latitude: 7.1158, longitude: -73.1262 },
  'demo-marco': { latitude: 7.1125, longitude: -73.1201 },
  'demo-sofia': { latitude: 7.1212, longitude: -73.1245 },
};

export async function demoTrackingStatuses(): Promise<TrackingStatus[]> {
  const current = await ensureState();
  const now = Date.now();
  return (current.users ?? [])
    .filter((user) => user.role === 'employee')
    .map((profile) => {
      const preset = DEMO_TRACKING[profile.id] ?? {
        active: false,
        reason: 'not_tracking' as TrackingReason,
        backgroundPermission: false,
        locationPermission: true,
        serviceEnabled: true,
      };
      return {
        userId: profile.id,
        active: preset.active,
        backgroundPermission: preset.backgroundPermission,
        locationPermission: preset.locationPermission,
        serviceEnabled: preset.serviceEnabled,
        reason: preset.reason,
        message: preset.active ? null : trackingReasonLabel(preset.reason),
        platform: 'android',
        appVersion: '1.1.0',
        updatedAt: new Date(now - (preset.active ? 60_000 : 45 * 60_000)).toISOString(),
      };
    });
}

function demoRouteCoordinate(
  base: { latitude: number; longitude: number },
  employeeIndex: number,
  dayIndex: number,
  minuteOfDay: number,
): { latitude: number; longitude: number } {
  // Simula tramos urbanos con paradas reales en sitios en vez de ondas continuas:
  // 7:30–8:20 en sede inicial, luego trayecto por ejes norte-sur / este-oeste
  // con estancias largas en cada parada hasta el cierre a las 4:45 p. m.
  const dirLat = employeeIndex % 2 === 0 ? 1 : -1;
  const dirLng = employeeIndex < 2 ? 1 : -1;
  const dayShift = ((dayIndex % 3) - 1) * 0.0008;
  const waypoints = [
    { start: 450, end: 500, dLat: 0, dLng: 0 },
    { start: 530, end: 640, dLat: 0.0048 * dirLat, dLng: 0.0004 * dirLng },
    { start: 670, end: 810, dLat: 0.0048 * dirLat, dLng: 0.0056 * dirLng },
    { start: 845, end: 960, dLat: 0.0092 * dirLat, dLng: 0.0056 * dirLng },
    { start: 985, end: 1005, dLat: 0.0092 * dirLat, dLng: 0.0098 * dirLng },
  ];

  let dLat = waypoints[waypoints.length - 1].dLat;
  let dLng = waypoints[waypoints.length - 1].dLng;

  for (let i = 0; i < waypoints.length; i += 1) {
    const wp = waypoints[i];
    if (minuteOfDay <= wp.end) {
      if (minuteOfDay >= wp.start || i === 0) {
        dLat = wp.dLat;
        dLng = wp.dLng;
      } else {
        const prev = waypoints[i - 1];
        const t = (minuteOfDay - prev.end) / Math.max(1, wp.start - prev.end);
        // Movimiento en «L» siguiendo ejes de calles (primero latitud, luego longitud).
        if (t < 0.5) {
          const u = t * 2;
          dLat = prev.dLat + (wp.dLat - prev.dLat) * u;
          dLng = prev.dLng;
        } else {
          const u = (t - 0.5) * 2;
          dLat = wp.dLat;
          dLng = prev.dLng + (wp.dLng - prev.dLng) * u;
        }
      }
      break;
    }
  }

  return {
    latitude: Number((base.latitude + dLat + dayShift).toFixed(6)),
    longitude: Number((base.longitude + dLng - dayShift).toFixed(6)),
  };
}

/**
 * Recorridos sintéticos para explorar el panel sin Supabase: cada trabajador
 * tiene su propia ruta de 7:30 a. m. a 4:45 p. m. cada día, más sus envíos con
 * foto.
 */
export async function demoFetchLocationPoints(
  fromIso: string,
  toIso: string,
): Promise<LocationPoint[]> {
  const current = await ensureState();
  const employees = (current.users ?? []).filter((user) => user.role === 'employee');
  const fromMs = new Date(fromIso).getTime();
  const toMs = new Date(toIso).getTime();
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) return [];

  const points: LocationPoint[] = [];
  const firstDay = startOfLocalDay(new Date(fromMs));
  const now = Date.now();
  for (let dayIndex = 0; dayIndex < 31; dayIndex += 1) {
    const day = shiftLocalDay(firstDay, dayIndex);
    const dayStartMs = day.getTime();
    if (dayStartMs >= toMs) break;
    if (dayStartMs + 24 * 60 * 60_000 <= fromMs) continue;

    const localMidnight = new Date(
      day.getFullYear(),
      day.getMonth(),
      day.getDate(),
    ).getTime();
    const key = localDateKey(day);

    employees.forEach((profile, employeeIndex) => {
      const base = DEMO_BASES[profile.id] ?? {
        latitude: 7.1193 + (employeeIndex - 1.5) * 0.0035,
        longitude: -73.1227 + (employeeIndex - 1.5) * 0.0035,
      };
      const currentMinutes = new Date(now).getHours() * 60 + new Date(now).getMinutes();
      const isToday = key === localDateKey(new Date(now));
      const endMinute = isToday
        ? Math.min(DAILY_ROUTE_END_MINUTE, currentMinutes)
        : DAILY_ROUTE_END_MINUTE;

      for (
        let minute = DAILY_ROUTE_START_MINUTE;
        minute <= endMinute;
        minute += 5
      ) {
        const capturedMs = localMidnight + minute * 60_000;
        if (capturedMs < fromMs || capturedMs >= toMs) continue;
        if (capturedMs > now + 60_000) continue;
        const coordinate = demoRouteCoordinate(base, employeeIndex, dayIndex, minute);
        points.push({
          id: `demo-route-${profile.id}-${key}-${minute}`,
          employeeId: profile.id,
          latitude: coordinate.latitude,
          longitude: coordinate.longitude,
          accuracyM: 6 + ((minute + employeeIndex * 3) % 12),
          capturedAt: new Date(capturedMs).toISOString(),
          source: 'background',
          checkinId: null,
          createdAt: new Date(capturedMs).toISOString(),
        });
      }
    });
  }

  // Los envíos con foto también son puntos del recorrido (con su marcador).
  const employeeIds = new Set(employees.map((profile) => profile.id));
  for (const checkin of current.checkins) {
    if (!employeeIds.has(checkin.employeeId)) continue;
    const capturedAt = checkin.locationCapturedAt ?? checkin.createdAt;
    const capturedMs = new Date(capturedAt).getTime();
    if (!Number.isFinite(capturedMs) || capturedMs < fromMs || capturedMs >= toMs) {
      continue;
    }
    points.push({
      id: `demo-checkin-point-${checkin.id}`,
      employeeId: checkin.employeeId,
      latitude: checkin.latitude,
      longitude: checkin.longitude,
      accuracyM: checkin.accuracyM,
      capturedAt,
      source: 'checkin',
      checkinId: checkin.id,
      createdAt: checkin.createdAt,
    });
  }

  return points.sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
}

export async function demoCreateUser(input: CreateUserInput): Promise<Profile> {
  const current = await ensureState();
  const username = normalizeUsername(input.username);
  const invalid = usernameError(username);
  if (invalid) throw new Error(invalid);
  if (input.password.length < 6) {
    throw new Error('La contraseña debe tener al menos 6 caracteres.');
  }
  const allUsers = current.users ?? [];
  const slug = usernameSlug(username);
  if (allUsers.some((user) => normalizeUsername(user.username) === username)) {
    throw new Error('Ese usuario ya existe. Elige otro nombre de usuario.');
  }
  if (allUsers.some((user) => usernameSlug(user.username) === slug)) {
    throw new Error(
      'Ese usuario ya existe (los correos internos no distinguen tildes ni ñ). Elige otro nombre de usuario.',
    );
  }
  const fullName = input.fullName.trim() || username;
  const profile: Profile = {
    id: `demo-user-${Date.now()}`,
    fullName,
    username,
    email: authEmailFromUsername(username),
    role: input.role === 'supervisor' ? 'supervisor' : 'employee',
  };
  state = sortState({
    checkins: current.checkins,
    requests: current.requests,
    users: [...allUsers, profile],
  });
  await persist();
  emit();
  return profile;
}

function validateDemoUsername(
  users: Profile[],
  username: string,
  ignoreId?: string,
): void {
  const invalid = usernameError(username);
  if (invalid) throw new Error(invalid);
  const slug = usernameSlug(username);
  if (
    users.some(
      (user) =>
        user.id !== ignoreId &&
        (normalizeUsername(user.username) === normalizeUsername(username) ||
          usernameSlug(user.username) === slug),
    )
  ) {
    throw new Error('Ese usuario ya existe. Elige otro nombre de usuario.');
  }
}

export async function demoUpdateUser(input: UpdateUserInput): Promise<Profile> {
  const current = await ensureState();
  const users = current.users ?? [];
  const target = users.find((user) => user.id === input.id);
  if (!target) throw new Error('El usuario no existe.');

  const username = normalizeUsername(input.username);
  validateDemoUsername(users, username, input.id);
  if (input.password && input.password.length < 6) {
    throw new Error('La contraseña debe tener al menos 6 caracteres.');
  }
  if (target.id === DEMO_PROFILE.id && input.role !== target.role) {
    throw new Error('No puedes cambiar tu propio rol.');
  }
  if (
    target.role === 'supervisor' &&
    input.role !== 'supervisor' &&
    users.filter((user) => user.role === 'supervisor').length <= 1
  ) {
    throw new Error('Debe existir al menos un administrador.');
  }

  const updated: Profile = {
    ...target,
    fullName: input.fullName.trim() || username,
    username,
    email: authEmailFromUsername(username),
    role: input.role,
  };

  state = sortState({
    checkins: current.checkins.map((checkin) =>
      checkin.employeeId === updated.id
        ? { ...checkin, employeeName: updated.fullName }
        : checkin,
    ),
    requests: current.requests.map((request) => ({
      ...request,
      employeeName:
        request.employeeId === updated.id
          ? updated.fullName
          : request.employeeName,
      requestedByName:
        request.requestedByName === target.fullName
          ? updated.fullName
          : request.requestedByName,
    })),
    users: users.map((user) => (user.id === updated.id ? updated : user)),
  });
  await persist();
  emit();
  return updated;
}

export async function demoDeleteUser(userId: string): Promise<void> {
  const current = await ensureState();
  const users = current.users ?? [];
  const target = users.find((user) => user.id === userId);
  if (!target) throw new Error('El usuario no existe.');
  if (userId === DEMO_PROFILE.id) {
    throw new Error('No puedes eliminar tu propia cuenta.');
  }
  if (
    target.role === 'supervisor' &&
    users.filter((user) => user.role === 'supervisor').length <= 1
  ) {
    throw new Error('Debe existir al menos un administrador.');
  }

  state = sortState({
    checkins: current.checkins.filter((checkin) => checkin.employeeId !== userId),
    requests: current.requests.filter(
      (request) => request.employeeId !== userId,
    ),
    users: users.filter((user) => user.id !== userId),
  });
  await persist();
  emit();
}

export async function demoCancelRequest(requestId: string): Promise<void> {
  const current = await ensureState();
  state = sortState({
    checkins: current.checkins,
    requests: current.requests.map((request) =>
      request.id === requestId && request.status === 'pending'
        ? { ...request, status: 'expired' as const }
        : request,
    ),
    users: current.users ?? [],
  });
  await persist();
  emit();
}

export async function demoDeleteRequest(requestId: string): Promise<void> {
  const current = await ensureState();
  state = sortState({
    checkins: current.checkins,
    requests: current.requests.filter((request) => request.id !== requestId),
    users: current.users ?? [],
  });
  await persist();
  emit();
}

export async function demoCreateCheckin(input: NewCheckinInput): Promise<Checkin> {
  const current = await ensureState();
  const photoPath = await persistPhoto(input.photoUri);

  const checkin: Checkin = {
    id: `chk-${Date.now()}`,
    employeeId: DEMO_PROFILE.id,
    employeeName: DEMO_PROFILE.fullName,
    latitude: input.latitude,
    longitude: input.longitude,
    accuracyM: input.accuracyM,
    photoPath,
    note: input.note?.trim() || null,
    source: input.source,
    requestId: input.requestId ?? null,
    locationCapturedAt: input.locationCapturedAt,
    locationMocked: false,
    clientId: input.clientId ?? null,
    photoWatermarked: Boolean(input.photoWatermarked),
    createdAt: new Date().toISOString(),
  };

  const requests = current.requests.map((request) =>
    input.requestId && request.id === input.requestId
      ? {
          ...request,
          status: 'completed' as const,
          completedAt: new Date().toISOString(),
        }
      : request,
  );

  state = sortState({
    checkins: [checkin, ...current.checkins],
    requests,
    users: current.users ?? [],
  });
  await persist();
  emit();
  return checkin;
}

export async function demoDeleteCheckin(checkinId: string): Promise<void> {
  const current = await ensureState();
  const target = current.checkins.find((checkin) => checkin.id === checkinId);
  if (!target) throw new Error('El envío no existe.');

  state = sortState({
    checkins: current.checkins.filter((checkin) => checkin.id !== checkinId),
    requests: current.requests,
    users: current.users ?? [],
  });
  await persist();
  emit();
}

export async function demoCreateRequest(
  input: NewRequestInput,
): Promise<VerificationRequest> {
  const current = await ensureState();
  const employee = (current.users ?? []).find(
    (profile) => profile.id === input.employeeId,
  );
  if (!employee) throw new Error('No se encontró al empleado seleccionado.');

  const request: VerificationRequest = {
    id: `req-${Date.now()}`,
    employeeId: employee.id,
    employeeName: employee.fullName,
    requestedByName: DEMO_PROFILE.fullName,
    note: input.note?.trim() || null,
    status: 'pending',
    dueAt: isoMinutesFromNow(input.dueMinutes),
    createdAt: new Date().toISOString(),
    completedAt: null,
    remindedAt: null,
  };

  state = sortState({
    checkins: current.checkins,
    requests: [request, ...current.requests],
    users: current.users ?? [],
  });
  await persist();
  emit();
  return request;
}

export async function demoReset(): Promise<void> {
  state = seed();
  await persist();
  emit();
}

export function demoSubscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
