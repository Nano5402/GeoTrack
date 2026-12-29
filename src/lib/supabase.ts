import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { File, Paths } from 'expo-file-system';
import { AppState, Platform } from 'react-native';

import type {
  Checkin,
  CheckinRequestInfo,
  CreateUserInput,
  LocationPoint,
  NewCheckinInput,
  NewLocationPointInput,
  NewRequestInput,
  Profile,
  PushLogEntry,
  TeamMember,
  TrackingReason,
  TrackingStatus,
  UpdateUserInput,
  VerificationRequest,
} from './types';
import {
  authEmailFromIdentifier,
  authEmailFromUsername,
  normalizeUsername,
} from './username';
import { isAccuracyAcceptable, locationQualityError } from './verification';

export { authEmailFromIdentifier };

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
const SUPABASE_KEY = (
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY
)?.trim();

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);

const BUCKET = 'checkin-photos';

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (!client) {
    if (!SUPABASE_URL || !SUPABASE_KEY) {
      throw new Error(
        'Supabase no está configurado. Añade EXPO_PUBLIC_SUPABASE_URL y EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY en .env.local.',
      );
    }
    client = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: {
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    });

    if (AppState.currentState === 'active') {
      client.auth.startAutoRefresh();
    }
    AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        client?.auth.startAutoRefresh();
      } else {
        client?.auth.stopAutoRefresh();
      }
    });
  }
  return client;
}

/* -------------------------------------------------------------------------- */
/*                                   Mappers                                  */
/* -------------------------------------------------------------------------- */

function mapProfile(row: any): Profile {
  const email = row.email ?? '';
  const username =
    (row.username && normalizeUsername(String(row.username))) ||
    email.split('@')[0] ||
    '';
  return {
    id: row.id,
    fullName: row.full_name ?? '',
    username,
    email,
    role: row.role === 'supervisor' ? 'supervisor' : 'employee',
    phone: row.phone ?? null,
    avatarUrl: row.avatar_url ?? null,
  };
}

function mapCheckin(row: any): Checkin {
  return {
    id: row.id,
    employeeId: row.employee_id,
    employeeName: row.profiles?.full_name ?? undefined,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    accuracyM: row.accuracy_m === null ? null : Number(row.accuracy_m),
    photoPath: row.photo_path,
    note: row.note ?? null,
    source: row.source === 'request' ? 'request' : 'manual',
    requestId: row.request_id ?? null,
    locationCapturedAt: row.location_captured_at ?? null,
    locationMocked: Boolean(row.location_mocked),
    clientId: row.client_id ?? null,
    photoWatermarked: Boolean(row.photo_watermarked),
    createdAt: row.created_at,
  };
}

const TRACKING_REASONS: TrackingReason[] = [
  'active',
  'no_location_permission',
  'no_background_permission',
  'location_services_off',
  'not_tracking',
  'unsupported',
  'error',
];

function mapTrackingReason(value: unknown): TrackingReason {
  return TRACKING_REASONS.includes(value as TrackingReason)
    ? (value as TrackingReason)
    : 'not_tracking';
}

function mapLocationPoint(row: any): LocationPoint {
  return {
    id: String(row.id),
    employeeId: String(row.employee_id),
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    accuracyM:
      row.accuracy_m === null || row.accuracy_m === undefined
        ? null
        : Number(row.accuracy_m),
    capturedAt: String(row.captured_at ?? row.created_at),
    source: row.source === 'checkin' ? 'checkin' : 'background',
    checkinId: row.checkin_id ? String(row.checkin_id) : null,
    createdAt: String(row.created_at ?? row.captured_at),
  };
}

function mapTrackingStatus(row: any): TrackingStatus {
  return {
    userId: String(row.user_id),
    active: Boolean(row.active),
    backgroundPermission: Boolean(row.background_permission),
    locationPermission: Boolean(row.location_permission),
    serviceEnabled: Boolean(row.service_enabled),
    reason: mapTrackingReason(row.reason),
    message: typeof row.message === 'string' && row.message ? row.message : null,
    platform: typeof row.platform === 'string' ? row.platform : null,
    appVersion: typeof row.app_version === 'string' ? row.app_version : null,
    updatedAt: String(row.updated_at ?? new Date(0).toISOString()),
  };
}

function mapRequest(row: any): VerificationRequest {
  return {
    id: row.id,
    employeeId: row.employee_id,
    employeeName: row.employee?.full_name ?? row.employee_name ?? undefined,
    requestedByName: row.requester?.full_name ?? row.requested_by_name ?? undefined,
    note: row.note ?? null,
    status:
      row.status === 'completed' || row.status === 'expired' ? row.status : 'pending',
    dueAt: row.due_at,
    createdAt: row.created_at,
    completedAt: row.completed_at ?? null,
    remindedAt: row.reminded_at ?? null,
  };
}

/* -------------------------------------------------------------------------- */
/*                                    Auth                                    */
/* -------------------------------------------------------------------------- */

function translateAuthError(message: string): string {
  const normalized = message.toLowerCase();
  if (normalized.includes('invalid login credentials')) {
    return 'Usuario o contraseña incorrectos.';
  }
  if (normalized.includes('email not confirmed')) {
    return 'Tu cuenta aún no está confirmada. Pide a un administrador que la active.';
  }
  if (normalized.includes('too many requests') || normalized.includes('rate limit')) {
    return 'Demasiados intentos. Espera unos minutos y vuelve a probar.';
  }
  if (normalized.includes('network') || normalized.includes('fetch')) {
    return 'No se pudo conectar con el servidor. Revisa tu conexión a internet.';
  }
  return message;
}

export async function fetchProfileById(id: string): Promise<Profile | null> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return data ? mapProfile(data) : null;
}

export async function getCurrentProfile(): Promise<Profile | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = getSupabase();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.user) return null;
  return fetchProfileById(session.user.id);
}

export async function signInWithPassword(
  identifier: string,
  password: string,
): Promise<Profile> {
  const supabase = getSupabase();
  const email = authEmailFromIdentifier(identifier);
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) throw new Error(translateAuthError(error.message));
  if (!data.user) throw new Error('No se pudo iniciar sesión. Inténtalo de nuevo.');

  const profile = await fetchProfileById(data.user.id);
  if (!profile) {
    throw new Error(
      'Tu cuenta no tiene un perfil asignado. Pide a un administrador que te dé de alta en el equipo.',
    );
  }
  return profile;
}

const SIGNED_URL_TTL_SECONDS = 4 * 60 * 60;
const SIGNED_URL_MIN_REMAINING_MS = 15 * 60_000;
const signedUrlCache = new Map<string, { url: string; expiresAt: number }>();

export async function signOutRemote(): Promise<void> {
  signedUrlCache.clear();
  if (!isSupabaseConfigured) return;
  await getSupabase().auth.signOut();
}

/* -------------------------------------------------------------------------- */
/*                                   Photos                                   */
/* -------------------------------------------------------------------------- */

async function signPhotoPaths(paths: string[]): Promise<Record<string, string>> {
  const unique = Array.from(
    new Set(paths.filter((path) => path && !/^https?:\/\//i.test(path))),
  );
  if (unique.length === 0) return {};

  const now = Date.now();
  const map: Record<string, string> = {};
  const missing: string[] = [];

  for (const path of unique) {
    const cached = signedUrlCache.get(path);
    if (cached && cached.expiresAt - now > SIGNED_URL_MIN_REMAINING_MS) {
      map[path] = cached.url;
    } else {
      missing.push(path);
    }
  }

  if (missing.length === 0) return map;

  const supabase = getSupabase();
  for (let start = 0; start < missing.length; start += 100) {
    const slice = missing.slice(start, start + 100);
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrls(slice, SIGNED_URL_TTL_SECONDS);

    if (error) {
      console.warn('No se pudieron firmar las fotos:', error.message);
      continue;
    }

    const expiresAt = Date.now() + SIGNED_URL_TTL_SECONDS * 1000;
    for (const item of data ?? []) {
      if (item.path && item.signedUrl) {
        map[item.path] = item.signedUrl;
        if (signedUrlCache.size >= 2500) {
          const oldest = signedUrlCache.keys().next().value;
          if (oldest !== undefined) signedUrlCache.delete(oldest);
        }
        signedUrlCache.set(item.path, { url: item.signedUrl, expiresAt });
      }
    }
  }
  return map;
}

async function attachPhotoUrls(checkins: Checkin[]): Promise<Checkin[]> {
  if (checkins.length === 0) return checkins;
  const urls = await signPhotoPaths(checkins.map((checkin) => checkin.photoPath));
  return checkins.map((checkin) => ({
    ...checkin,
    photoUrl: checkin.photoUrl ?? urls[checkin.photoPath] ?? null,
  }));
}

/**
 * Adjunta a cada envío los datos de la solicitud que lo originó: instrucción,
 * quién la pidió, plazo y hora de respuesta. Así el detalle conserva toda la
 * trazabilidad aunque la solicitud ya no esté entre las más recientes.
 */
async function attachRequestInfo(checkins: Checkin[]): Promise<Checkin[]> {
  const requestIds = Array.from(
    new Set(
      checkins
        .map((checkin) => checkin.requestId)
        .filter((id): id is string => Boolean(id)),
    ),
  );
  if (requestIds.length === 0) return checkins;

  const supabase = getSupabase();
  const rows: any[] = [];
  for (let start = 0; start < requestIds.length; start += 100) {
    const { data, error } = await supabase
      .from('verification_requests')
      .select('id, note, requested_by, due_at, created_at, completed_at')
      .in('id', requestIds.slice(start, start + 100));
    if (error) {
      console.warn('No se pudo cargar detalle de solicitudes:', error.message);
      continue;
    }
    if (data) rows.push(...data);
  }

  const requesterIds = Array.from(
    new Set(rows.map((row: any) => row.requested_by).filter(Boolean)),
  );
  const names = new Map<string, string>();
  if (requesterIds.length > 0) {
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, full_name')
      .in('id', requesterIds);
    for (const profile of profiles ?? []) {
      names.set(profile.id, profile.full_name);
    }
  }

  const infoById = new Map<string, CheckinRequestInfo>();
  for (const row of rows) {
    infoById.set(row.id, {
      id: row.id,
      note: row.note ?? null,
      requestedByName: names.get(row.requested_by),
      dueAt: row.due_at,
      createdAt: row.created_at,
      completedAt: row.completed_at ?? null,
    });
  }

  return checkins.map((checkin) => {
    const requestInfo = checkin.requestId ? infoById.get(checkin.requestId) : undefined;
    return requestInfo ? { ...checkin, requestInfo } : checkin;
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Errores que suelen resolverse solos al reintentar (red, timeout, 5xx). */
export function isTransientNetworkError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : String((error as { message?: unknown } | null)?.message ?? '');
  const normalized = message.toLowerCase();
  if (!normalized) return false;
  if (
    normalized.includes('simulada') ||
    normalized.includes('precisión') ||
    normalized.includes('precision') ||
    normalized.includes('antigua') ||
    normalized.includes('venció') ||
    normalized.includes('no existe') ||
    normalized.includes('no pertenece') ||
    normalized.includes('ya no está pendiente') ||
    normalized.includes('no es válida') ||
    normalized.includes('no es valido') ||
    normalized.includes('demasiado imprecisa') ||
    normalized.includes('solo puedes registrar')
  ) {
    return false;
  }
  return (
    normalized.includes('network') ||
    normalized.includes('fetch') ||
    normalized.includes('timeout') ||
    normalized.includes('timed out') ||
    normalized.includes('failed to fetch') ||
    normalized.includes('connection') ||
    normalized.includes('offline') ||
    normalized.includes('econn') ||
    normalized.includes('socket') ||
    normalized.includes('temporarily') ||
    normalized.includes('502') ||
    normalized.includes('503') ||
    normalized.includes('504') ||
    normalized.includes('500')
  );
}

/**
 * Sube la foto al bucket privado con reintentos exponenciales. Un fallo de red
 * puntual no debe perder la evidencia que el trabajador acaba de capturar.
 */
async function uploadPhoto(userId: string, uri: string): Promise<string> {
  const supabase = getSupabase();
  const file = new File(uri);
  const bytes = await file.arrayBuffer();
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;

  const MAX_ATTEMPTS = 3;
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, {
        contentType: 'image/jpeg',
        upsert: false,
      });
      if (!error) {
        if (
          Platform.OS !== 'web' &&
          uri.includes(Paths.cache.uri) &&
          !uri.includes('ronda-pending')
        ) {
          try {
            if (file.exists) file.delete();
          } catch {
            // Ignorar si ya fue eliminado.
          }
        }
        return path;
      }
      lastError = new Error(`No se pudo subir la foto: ${error.message}`);
      const retryable =
        isTransientNetworkError(error.message) ||
        /status code (5\d\d)|timeout|network/i.test(error.message ?? '');
      if (!retryable || attempt === MAX_ATTEMPTS) break;
    } catch (error) {
      lastError = error;
      if (!isTransientNetworkError(error) || attempt === MAX_ATTEMPTS) break;
    }
    await delay(600 * attempt);
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('No se pudo subir la foto. Revisa tu conexión e inténtalo de nuevo.');
}

/* -------------------------------------------------------------------------- */
/*                                   Queries                                  */
/* -------------------------------------------------------------------------- */

export async function fetchMyCheckins(userId: string): Promise<Checkin[]> {
  const { data, error } = await getSupabase()
    .from('checkins')
    .select('*')
    .eq('employee_id', userId)
    .order('created_at', { ascending: false })
    .limit(60);

  if (error) throw new Error(error.message);
  const withPhotos = await attachPhotoUrls((data ?? []).map(mapCheckin));
  return attachRequestInfo(withPhotos);
}

export async function fetchMyRequests(userId: string): Promise<VerificationRequest[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('verification_requests')
    .select('*')
    .eq('employee_id', userId)
    .order('created_at', { ascending: false })
    .limit(60);

  if (error) throw new Error(error.message);

  const rows = data ?? [];
  const requesterIds = Array.from(
    new Set(rows.map((row: any) => row.requested_by).filter(Boolean)),
  );

  const names = new Map<string, string>();
  if (requesterIds.length > 0) {
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, full_name')
      .in('id', requesterIds);
    for (const profile of profiles ?? []) {
      names.set(profile.id, profile.full_name);
    }
  }

  return rows.map((row: any) =>
    mapRequest({ ...row, requested_by_name: names.get(row.requested_by) }),
  );
}

export async function fetchAllProfiles(): Promise<Profile[]> {
  const { data, error } = await getSupabase()
    .from('profiles')
    .select('*')
    .order('full_name');

  if (error) throw new Error(error.message);
  return (data ?? []).map(mapProfile);
}

export async function fetchAdminCheckins(): Promise<Checkin[]> {
  const { data, error } = await getSupabase()
    .from('checkins')
    .select('*, profiles(full_name)')
    .order('created_at', { ascending: false })
    .limit(240);

  if (error) throw new Error(error.message);
  const withPhotos = await attachPhotoUrls((data ?? []).map(mapCheckin));
  return attachRequestInfo(withPhotos);
}

export type EmployeeHistory = {
  profile: Profile;
  checkins: Checkin[];
};

/**
 * Trae todo el historial de envíos de un trabajador, paginado y sin el límite
 * de la pantalla, para exportarlo completo en PDF o Excel. Si se indica
 * `sinceIso`, solo incluye envíos desde ese momento.
 */
export async function fetchEmployeeHistory(
  employeeId: string,
  sinceIso?: string | null,
): Promise<EmployeeHistory> {
  const supabase = getSupabase();
  const PAGE = 500;
  const rows: any[] = [];
  for (let from = 0; ; from += PAGE) {
    let query = supabase
      .from('checkins')
      .select('*')
      .eq('employee_id', employeeId);
    if (sinceIso) query = query.gte('created_at', sinceIso);
    const { data, error } = await query
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < PAGE) break;
  }

  const checkins = await attachRequestInfo(rows.map(mapCheckin));

  const { data: profileRow, error: profileError } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', employeeId)
    .maybeSingle();
  if (profileError) throw new Error(profileError.message);
  if (!profileRow) throw new Error('No se encontró el perfil del trabajador.');

  return { profile: mapProfile(profileRow), checkins };
}

/**
 * Trae los envíos de todo el equipo (opcionalmente desde una fecha) para la
 * exportación global del administrador. No firma fotos porque el informe no
 * las incluye.
 */
export async function fetchTeamHistory(
  sinceIso?: string | null,
): Promise<{ checkins: Checkin[]; profiles: Profile[] }> {
  const supabase = getSupabase();
  const PAGE = 500;
  const rows: any[] = [];
  for (let from = 0; ; from += PAGE) {
    let query = supabase
      .from('checkins')
      .select('*, profiles(full_name)')
      .order('created_at', { ascending: true })
      .order('id', { ascending: true });
    if (sinceIso) query = query.gte('created_at', sinceIso);
    const { data, error } = await query.range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < PAGE) break;
  }

  const [checkins, profiles] = await Promise.all([
    attachRequestInfo(rows.map(mapCheckin)),
    fetchAllProfiles(),
  ]);
  return { checkins, profiles };
}

export async function fetchAllRequests(): Promise<VerificationRequest[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('verification_requests')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(160);

  if (error) throw new Error(error.message);

  const rows = data ?? [];
  const profileIds = Array.from(
    new Set(
      rows
        .flatMap((row: any) => [row.employee_id, row.requested_by])
        .filter(Boolean),
    ),
  );
  const names = new Map<string, string>();
  if (profileIds.length > 0) {
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, full_name')
      .in('id', profileIds);
    for (const profile of profiles ?? []) {
      names.set(profile.id, profile.full_name);
    }
  }

  return rows.map((row: any) =>
    mapRequest({
      ...row,
      employee_name: names.get(row.employee_id),
      requested_by_name: names.get(row.requested_by),
    }),
  );
}

export async function fetchTeam(): Promise<TeamMember[]> {
  const supabase = getSupabase();

  const [profilesRes, requestsRes, pushRes, trackingRes, signalsRes] =
    await Promise.all([
      supabase.from('profiles').select('*').order('full_name'),
      supabase
        .from('verification_requests')
        .select('employee_id')
        .eq('status', 'pending'),
      supabase.rpc('admin_push_status'),
      supabase.from('tracking_status').select('*'),
      supabase.rpc('admin_team_latest_signals'),
    ]);

  const firstError = profilesRes.error ?? requestsRes.error;
  if (firstError) throw new Error(firstError.message);
  if (pushRes.error) {
    console.warn('No se pudo consultar el estado push:', pushRes.error.message);
  }
  if (trackingRes.error) {
    console.warn('No se pudo consultar el estado del rastreo:', trackingRes.error.message);
  }

  const lastPointByEmployee = new Map<
    string,
    {
      latitude: number;
      longitude: number;
      accuracyM: number | null;
      capturedAt: string;
    }
  >();
  const lastCheckins = new Map<string, Checkin>();

  if (!signalsRes.error && Array.isArray(signalsRes.data)) {
    for (const row of signalsRes.data as Record<string, any>[]) {
      const employeeId = String(row.employee_id ?? '');
      if (!employeeId) continue;
      if (
        row.last_point_latitude !== null &&
        row.last_point_latitude !== undefined &&
        row.last_point_longitude !== null &&
        row.last_point_longitude !== undefined &&
        row.last_point_captured_at
      ) {
        lastPointByEmployee.set(employeeId, {
          latitude: Number(row.last_point_latitude),
          longitude: Number(row.last_point_longitude),
          accuracyM:
            row.last_point_accuracy_m === null || row.last_point_accuracy_m === undefined
              ? null
              : Number(row.last_point_accuracy_m),
          capturedAt: String(row.last_point_captured_at),
        });
      }
      if (row.last_checkin_json && typeof row.last_checkin_json === 'object') {
        lastCheckins.set(employeeId, mapCheckin(row.last_checkin_json));
      }
    }
  } else {
    // Respaldo por compatibilidad si aún no se ha aplicado el último schema.sql.
    const [checkinsRes, pointsRes] = await Promise.all([
      supabase
        .from('checkins')
        .select('*, profiles(full_name)')
        .order('created_at', { ascending: false })
        .limit(600),
      supabase
        .from('location_points')
        .select('employee_id, latitude, longitude, accuracy_m, captured_at')
        .order('captured_at', { ascending: false })
        .limit(1600),
    ]);
    for (const row of (pointsRes.data ?? []) as any[]) {
      const employeeId = String(row.employee_id ?? '');
      if (!employeeId || lastPointByEmployee.has(employeeId)) continue;
      lastPointByEmployee.set(employeeId, {
        latitude: Number(row.latitude),
        longitude: Number(row.longitude),
        accuracyM:
          row.accuracy_m === null || row.accuracy_m === undefined
            ? null
            : Number(row.accuracy_m),
        capturedAt: String(row.captured_at),
      });
    }
    for (const row of checkinsRes.data ?? []) {
      const checkin = mapCheckin(row);
      if (!lastCheckins.has(checkin.employeeId)) {
        lastCheckins.set(checkin.employeeId, checkin);
      }
    }
  }

  const trackingByEmployee = new Map<string, TrackingStatus>();
  for (const row of trackingRes.data ?? []) {
    const status = mapTrackingStatus(row);
    trackingByEmployee.set(status.userId, status);
  }

  const pushByEmployee = new Map<string, { devices: number; last: string | null }>();
  for (const row of (pushRes.data ?? []) as Record<string, unknown>[]) {
    pushByEmployee.set(String(row.employee_id), {
      devices: Number(row.active_devices ?? 0),
      last: typeof row.last_registered_at === 'string' ? row.last_registered_at : null,
    });
  }

  const withPhotos = await attachPhotoUrls(Array.from(lastCheckins.values()));
  const withRequestInfo = await attachRequestInfo(withPhotos);
  for (const checkin of withRequestInfo) {
    lastCheckins.set(checkin.employeeId, checkin);
  }

  const pendingByEmployee = new Map<string, number>();
  for (const row of requestsRes.data ?? []) {
    pendingByEmployee.set(
      row.employee_id,
      (pendingByEmployee.get(row.employee_id) ?? 0) + 1,
    );
  }

  return (profilesRes.data ?? [])
    .map(mapProfile)
    .filter((profile) => profile.role === 'employee')
    .map((profile) => ({
      profile,
      lastCheckin: lastCheckins.get(profile.id) ?? null,
      lastPoint: lastPointByEmployee.get(profile.id) ?? null,
      pendingRequests: pendingByEmployee.get(profile.id) ?? 0,
      pushDevices: pushByEmployee.get(profile.id)?.devices ?? 0,
      pushLastRegisteredAt: pushByEmployee.get(profile.id)?.last ?? null,
      trackingStatus: trackingByEmployee.get(profile.id) ?? null,
    }));
}

/**
 * Sube un lote de puntos del recorrido en segundo plano. El índice único
 * (employee_id, client_id) hace la operación idempotente: reintentos de la
 * cola offline o del servicio de ubicación nunca duplican puntos.
 */
export async function uploadLocationPointsRemote(
  employeeId: string,
  points: NewLocationPointInput[],
): Promise<void> {
  if (points.length === 0) return;
  const rows = points.map((point) => ({
    employee_id: employeeId,
    latitude: point.latitude,
    longitude: point.longitude,
    accuracy_m: point.accuracyM,
    captured_at: point.capturedAt,
    source: 'background',
    location_mocked: false,
    client_id: point.clientId,
  }));
  const { error } = await getSupabase()
    .from('location_points')
    .upsert(rows, { onConflict: 'employee_id,client_id', ignoreDuplicates: true });
  if (error) throw new Error(error.message);
}

/** Estado de rastreo de todos los trabajadores (solo supervisores por RLS). */
export async function fetchTrackingStatusesRemote(): Promise<TrackingStatus[]> {
  const { data, error } = await getSupabase()
    .from('tracking_status')
    .select('*');
  if (error) throw new Error(error.message);
  return (data ?? []).map(mapTrackingStatus);
}

/** Publica el estado del rastreo del propio trabajador (upsert por user_id). */
export async function upsertTrackingStatusRemote(input: {
  userId: string;
  active: boolean;
  backgroundPermission: boolean;
  locationPermission: boolean;
  serviceEnabled: boolean;
  reason: TrackingReason;
  message?: string | null;
  platform?: string | null;
  appVersion?: string | null;
}): Promise<void> {
  const timezone = currentTimezone();
  const { error } = await getSupabase()
    .from('tracking_status')
    .upsert(
      {
        user_id: input.userId,
        active: input.active,
        background_permission: input.backgroundPermission,
        location_permission: input.locationPermission,
        service_enabled: input.serviceEnabled,
        reason: input.reason,
        message: input.message ?? null,
        platform: input.platform ?? null,
        app_version: input.appVersion ?? null,
        timezone,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    );
  if (error) throw new Error(error.message);
}

/** Zona horaria IANA del dispositivo (p. ej. America/Bogota). */
export function currentTimezone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zone === 'string' && zone.trim() ? zone.trim() : 'America/Bogota';
  } catch {
    return 'America/Bogota';
  }
}

/** Guarda la zona horaria del usuario para recordatorios y alertas push. */
export async function setUserTimezoneRemote(timezone?: string): Promise<void> {
  const zone = timezone?.trim() || currentTimezone();
  const { error } = await getSupabase().rpc('set_user_timezone', {
    p_timezone: zone,
  });
  if (error) throw new Error(error.message);
}

/** Puntos de recorrido de todo el equipo en un rango [fromIso, toIso), con carga incremental opcional. */
export async function fetchRoutePointsRange(
  fromIso: string,
  toIso: string,
  options?: { afterCreatedIso?: string },
): Promise<LocationPoint[]> {
  const supabase = getSupabase();
  const PAGE = 1000;
  const MAX_ROWS = 60_000;
  const rows: any[] = [];
  for (let from = 0; ; from += PAGE) {
    let query = supabase
      .from('location_points')
      .select(
        'id, employee_id, latitude, longitude, accuracy_m, captured_at, source, checkin_id, created_at',
      )
      .gte('captured_at', fromIso)
      .lt('captured_at', toIso);
    if (options?.afterCreatedIso) {
      query = query.gt('created_at', options.afterCreatedIso);
    }
    const { data, error } = await query
      .order('captured_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < PAGE || rows.length >= MAX_ROWS) break;
  }
  return rows.map(mapLocationPoint);
}

/* -------------------------------------------------------------------------- */
/*                                  Mutations                                 */
/* -------------------------------------------------------------------------- */

function translateCheckinError(message: string): string {
  const normalized = message.toLowerCase();
  if (normalized.includes('simulada')) {
    return 'La ubicación parece simulada. Desactiva el GPS falso y vuelve a intentarlo.';
  }
  if (normalized.includes('precisión') || normalized.includes('precision')) {
    return message;
  }
  if (normalized.includes('antigua')) {
    return 'La ubicación es demasiado antigua. Vuelve a tomar la foto.';
  }
  return message;
}

export async function createCheckinRemote(
  profile: Profile,
  input: NewCheckinInput,
): Promise<Checkin> {
  // Segunda barrera en el cliente. El trigger de Postgres vuelve a validar
  // precisión (precisa o aproximada), GPS simulado, antigüedad y coordenadas.
  if (input.locationMocked) {
    throw new Error(
      'La ubicación del dispositivo parece simulada. Desactiva el GPS falso y vuelve a tomar la foto.',
    );
  }
  if (!isAccuracyAcceptable(input.accuracyM)) {
    throw new Error(
      locationQualityError(input.accuracyM) ?? 'La precisión del GPS no es suficiente.',
    );
  }
  if (!input.locationCapturedAt) {
    throw new Error('Falta la ubicación asociada a la foto. Vuelve a tomar la fotografía.');
  }

  const supabase = getSupabase();
  const clientId = input.clientId?.trim() || null;

  // Idempotencia: si un intento anterior ya guardó el envío (pero se perdió la
  // respuesta por falta de red), devolvemos ese registro sin duplicarlo.
  if (clientId) {
    const { data: existing, error: existingError } = await supabase
      .from('checkins')
      .select('*')
      .eq('employee_id', profile.id)
      .eq('client_id', clientId)
      .maybeSingle();
    if (!existingError && existing) {
      const [checkin] = await attachPhotoUrls([mapCheckin(existing)]);
      return checkin;
    }
  }

  const photoPath = await uploadPhoto(profile.id, input.photoUri);

  const payload = {
    employee_id: profile.id,
    latitude: input.latitude,
    longitude: input.longitude,
    accuracy_m: input.accuracyM,
    photo_path: photoPath,
    note: input.note?.trim() || null,
    source: input.source,
    request_id: input.requestId ?? null,
    location_captured_at: input.locationCapturedAt,
    location_mocked: false,
    client_id: clientId,
    photo_watermarked: Boolean(input.photoWatermarked),
  };

  let data: any = null;
  let error: { message?: string; code?: string } | null = null;
  const attempts = clientId ? 2 : 1;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const result = await supabase
      .from('checkins')
      .insert(payload)
      .select('*')
      .single();
    data = result.data;
    error = result.error;
    if (!error) break;
    const retryable = clientId && attempt < attempts && isTransientNetworkError(error.message);
    if (!retryable) break;
    await delay(700);
  }

  if (error) {
    // Si el primer intento sí guardó el registro y el reintento chocó con el
    // índice único de client_id, recuperamos el envío existente.
    if (clientId && (error.code === '23505' || /duplicate key/i.test(error.message ?? ''))) {
      const { data: existing } = await supabase
        .from('checkins')
        .select('*')
        .eq('employee_id', profile.id)
        .eq('client_id', clientId)
        .maybeSingle();
      if (existing) {
        await supabase.storage.from(BUCKET).remove([photoPath]).catch(() => undefined);
        const [checkin] = await attachPhotoUrls([mapCheckin(existing)]);
        return checkin;
      }
    }

    // Si el trigger rechazó el envío, la foto ya subida no debe quedar huérfana.
    await supabase.storage
      .from(BUCKET)
      .remove([photoPath])
      .catch(() => undefined);
    throw new Error(translateCheckinError(error.message ?? 'No se pudo guardar el envío.'));
  }

  // La solicitud ligada se completa en Postgres con el trigger
  // checkins_complete_request dentro de la misma transacción del envío.
  const [checkin] = await attachPhotoUrls([mapCheckin(data)]);
  return checkin;
}

export async function createRequestRemote(
  profile: Profile,
  input: NewRequestInput,
): Promise<VerificationRequest> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('verification_requests')
    .insert({
      employee_id: input.employeeId,
      requested_by: profile.id,
      note: input.note?.trim() || null,
      due_at: new Date(Date.now() + input.dueMinutes * 60_000).toISOString(),
    })
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return mapRequest({ ...data, requested_by_name: profile.fullName });
}

function translateCreateUserError(error: { code?: string; message?: string }): string {
  const message = error.message ?? '';
  const normalized = message.toLowerCase();
  if (
    error.code === 'PGRST202' ||
    normalized.includes('could not find the function') ||
    normalized.includes('schema cache')
  ) {
    return 'Falta activar la gestión de usuarios en Supabase. Ejecuta supabase/schema.sql completo en el SQL Editor y vuelve a intentarlo.';
  }
  if (normalized.includes('solo un administrador')) {
    return 'Solo un administrador puede gestionar cuentas.';
  }
  if (normalized.includes('ya existe') || normalized.includes('duplicate key')) {
    return 'Ese usuario ya existe. Elige otro nombre de usuario.';
  }
  if (
    normalized.includes('usuario no válido') ||
    normalized.includes('contraseña debe') ||
    normalized.includes('rol debe')
  ) {
    return message;
  }
  if (normalized.includes('permission denied')) {
    return 'No tienes permisos para gestionar usuarios. Revisa que el esquema de Supabase esté actualizado.';
  }
  return message || 'No se pudo guardar el usuario.';
}

/** Crea una cuenta con usuario corto y contraseña desde el panel admin. */
export async function createUserRemote(input: CreateUserInput): Promise<Profile> {
  const username = normalizeUsername(input.username);
  const fullName = input.fullName.trim() || username;
  const role = input.role === 'supervisor' ? 'supervisor' : 'employee';

  const { data, error } = await getSupabase().rpc('admin_create_user', {
    p_username: username,
    p_password: input.password,
    p_full_name: fullName,
    p_role: role,
  });

  if (error) throw new Error(translateCreateUserError(error));

  const row = (data ?? {}) as Record<string, unknown>;
  const savedUsername = String(row.username ?? username);
  return {
    id: String(row.id ?? ''),
    fullName: String(row.fullName ?? fullName),
    username: savedUsername,
    email: authEmailFromUsername(savedUsername),
    role: row.role === 'supervisor' ? 'supervisor' : 'employee',
  };
}

/** Actualiza nombre, usuario, rol y opcionalmente la contraseña de una cuenta. */
export async function updateUserRemote(input: UpdateUserInput): Promise<Profile> {
  const username = normalizeUsername(input.username);
  const fullName = input.fullName.trim() || username;
  const password = input.password?.trim() ? input.password : null;

  const { data, error } = await getSupabase().rpc('admin_update_user', {
    p_user_id: input.id,
    p_username: username,
    p_full_name: fullName,
    p_role: input.role,
    p_password: password,
  });

  if (error) throw new Error(translateCreateUserError(error));

  const row = (data ?? {}) as Record<string, unknown>;
  const savedUsername = String(row.username ?? username);
  return {
    id: String(row.id ?? input.id),
    fullName: String(row.fullName ?? fullName),
    username: savedUsername,
    email: authEmailFromUsername(savedUsername),
    role: row.role === 'supervisor' ? 'supervisor' : 'employee',
  };
}

async function removeUserPhotos(userId: string): Promise<void> {
  const supabase = getSupabase();
  for (let page = 0; page < 100; page += 1) {
    const { data, error } = await supabase.storage.from(BUCKET).list(userId, {
      limit: 100,
      offset: 0,
    });
    if (error) {
      throw new Error(`No se pudieron borrar las fotos del usuario: ${error.message}`);
    }
    const files = (data ?? []).filter((item) => item.id);
    if (files.length === 0) return;
    const paths = files.map((item) => `${userId}/${item.name}`);
    const { error: removeError } = await supabase.storage.from(BUCKET).remove(paths);
    if (removeError) {
      throw new Error(`No se pudieron borrar las fotos del usuario: ${removeError.message}`);
    }
    if (files.length < 100) return;
  }
}

/** Elimina la cuenta (validando primero en Postgres) y después limpia sus fotos de Storage. */
export async function deleteUserRemote(userId: string): Promise<void> {
  const { error } = await getSupabase().rpc('admin_delete_user', {
    p_user_id: userId,
  });
  if (error) throw new Error(translateCreateUserError(error));

  for (const key of Array.from(signedUrlCache.keys())) {
    if (key.startsWith(`${userId}/`)) signedUrlCache.delete(key);
  }
  try {
    await removeUserPhotos(userId);
  } catch (storageError) {
    console.warn(
      'La cuenta se eliminó pero quedaron archivos por limpiar en Storage:',
      storageError,
    );
  }
}

/** Borra un envío (registro + foto). Solo lo permite la RLS a supervisores. */
export async function deleteCheckinRemote(checkin: Checkin): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase
    .from('checkins')
    .delete()
    .eq('id', checkin.id);
  if (error) throw new Error(error.message);

  if (checkin.photoPath && !/^https?:\/\//i.test(checkin.photoPath)) {
    signedUrlCache.delete(checkin.photoPath);
    const { error: storageError } = await supabase.storage
      .from(BUCKET)
      .remove([checkin.photoPath]);
    if (storageError) {
      console.warn('No se pudo borrar la foto del almacenamiento:', storageError.message);
    }
  }
}

/** Guarda el token push del dispositivo para la cuenta con sesión activa. */
export async function registerPushTokenRemote(
  token: string,
  platform: 'android' | 'ios',
): Promise<void> {
  const { error } = await getSupabase().rpc('register_push_token', {
    p_token: token,
    p_platform: platform,
  });
  if (error) throw new Error(error.message);
}

/** Elimina el token push del dispositivo al cerrar sesión. */
export async function unregisterPushTokenRemote(token: string): Promise<void> {
  const { error } = await getSupabase().rpc('unregister_push_token', {
    p_token: token,
  });
  if (error) throw new Error(error.message);
}

export type TestPushResult = {
  devices: number;
  queued: boolean;
  requestId: number | null;
};

/** Envía una notificación de prueba a los dispositivos del administrador actual. */
export async function sendTestPushRemote(): Promise<TestPushResult> {
  const { data, error } = await getSupabase().rpc('admin_test_push');
  if (error) {
    if (
      error.code === 'PGRST202' ||
      /could not find the function|schema cache/i.test(error.message)
    ) {
      throw new Error(
        'Falta activar el diagnóstico push en Supabase. Ejecuta `npm run db:push` y vuelve a intentarlo.',
      );
    }
    throw new Error(error.message);
  }
  const row = (data ?? {}) as Record<string, unknown>;
  return {
    devices: Number(row.devices ?? 0),
    queued: Boolean(row.queued),
    requestId:
      row.requestId === null || row.requestId === undefined
        ? null
        : Number(row.requestId),
  };
}

/** Últimos envíos push registrados con su resultado (solo administradores). */
export async function fetchPushLogsRemote(limit = 20): Promise<PushLogEntry[]> {
  const { data, error } = await getSupabase().rpc('admin_push_logs', {
    p_limit: limit,
  });
  if (error) {
    if (
      error.code === 'PGRST202' ||
      /could not find the function|schema cache/i.test(error.message)
    ) {
      throw new Error(
        'Falta activar el diagnóstico push en Supabase. Ejecuta `npm run db:push` y vuelve a intentarlo.',
      );
    }
    throw new Error(error.message);
  }
  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    createdAt: String(row.created_at),
    kind: String(row.kind ?? ''),
    title: String(row.title ?? ''),
    body: String(row.body ?? ''),
    targetCount: Number(row.target_count ?? 0),
    targetName:
      typeof row.target_name === 'string' && row.target_name ? row.target_name : null,
    status: String(row.status ?? ''),
    responseStatus:
      row.response_status === null || row.response_status === undefined
        ? null
        : Number(row.response_status),
    responseBody:
      typeof row.response_body === 'string' && row.response_body
        ? row.response_body
        : null,
    checkedAt:
      typeof row.checked_at === 'string' && row.checked_at ? row.checked_at : null,
  }));
}

/** Marca una solicitud pendiente como vencida/cancelada. */
export async function cancelRequestRemote(requestId: string): Promise<void> {
  const { error } = await getSupabase()
    .from('verification_requests')
    .update({ status: 'expired' })
    .eq('id', requestId)
    .eq('status', 'pending');
  if (error) throw new Error(error.message);
}

/** Borra una solicitud (la foto de respuesta, si existe, se conserva). */
export async function deleteRequestRemote(requestId: string): Promise<void> {
  const { error } = await getSupabase()
    .from('verification_requests')
    .delete()
    .eq('id', requestId);
  if (error) throw new Error(error.message);
}

/* -------------------------------------------------------------------------- */
/*                                  Realtime                                  */
/* -------------------------------------------------------------------------- */

export function subscribeToChanges(onChange: () => void): () => void {
  if (!isSupabaseConfigured) return () => undefined;

  const supabase = getSupabase();
  const channel = supabase
    .channel('ronda-changes')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'verification_requests' },
      onChange,
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'checkins' },
      onChange,
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

/**
 * Suscripción independiente para la pantalla de Recorridos: los puntos GPS
 * llegan cada ~30 s y no deben disparar la recarga de fotos y solicitudes.
 */
export function subscribeToRouteChanges(handlers: {
  onPoints?: () => void;
  onStatuses?: () => void;
}): () => void {
  if (!isSupabaseConfigured) return () => undefined;

  const supabase = getSupabase();
  let channel = supabase.channel('ronda-routes').on(
    'postgres_changes',
    { event: '*', schema: 'public', table: 'location_points' },
    () => handlers.onPoints?.(),
  );
  if (handlers.onStatuses) {
    channel = channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'tracking_status' },
      () => handlers.onStatuses?.(),
    );
  }
  channel.subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
