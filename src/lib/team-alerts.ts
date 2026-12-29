import { formatRelative, isPastDue } from './geo';
import { normalizeSearch } from './metrics';
import {
  DAILY_ROUTE_END_MINUTE,
  localDateKey,
  localMinuteOfDay,
  trackingReasonLabel,
} from './routes';
import type { TeamMember, VerificationRequest } from './types';
import { INACTIVE_TRACKING_REMINDER_MINUTE } from './workday';

/**
 * Lógica pura del panel accionable del equipo:
 * - Última señal real (checkin o punto GPS).
 * - Alertas proactivas para el administrador: rastreo no iniciado tras las
 *   7:45, señal perdida durante el horario, solicitudes vencidas.
 * - Filtros y ordenación con los inactivos primero.
 */

export const STALE_SIGNAL_MINUTES = 90;

export type TeamFilter = 'all' | 'inactive' | 'stale' | 'pending' | 'active';

export type TeamAlertKind = 'inactive' | 'stale' | 'overdue';

export type TeamAlert = {
  id: string;
  kind: TeamAlertKind;
  severity: 'warning' | 'danger';
  title: string;
  detail: string;
  memberId?: string;
  requestId?: string;
  at?: string;
};

export const TEAM_FILTERS: { id: TeamFilter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'inactive', label: 'Inactivos' },
  { id: 'stale', label: 'Sin señal' },
  { id: 'pending', label: 'Pendientes' },
  { id: 'active', label: 'Activos' },
];

export type TeamSignal = {
  latitude: number;
  longitude: number;
  accuracyM: number | null;
  capturedAt: string;
  source: 'checkin' | 'point';
  checkinId?: string | null;
};

/** Última señal real del trabajador (punto GPS o envío con foto). */
export function getMemberLastSignal(member: TeamMember): TeamSignal | null {
  const candidates: TeamSignal[] = [];
  if (member.lastCheckin) {
    candidates.push({
      latitude: member.lastCheckin.latitude,
      longitude: member.lastCheckin.longitude,
      accuracyM: member.lastCheckin.accuracyM,
      capturedAt: member.lastCheckin.createdAt,
      source: 'checkin',
      checkinId: member.lastCheckin.id,
    });
  }
  if (member.lastPoint) {
    candidates.push({
      latitude: member.lastPoint.latitude,
      longitude: member.lastPoint.longitude,
      accuracyM: member.lastPoint.accuracyM,
      capturedAt: member.lastPoint.capturedAt,
      source: 'point',
    });
  }
  if (candidates.length === 0) return null;
  return candidates.sort(
    (a, b) =>
      new Date(b.capturedAt).getTime() - new Date(a.capturedAt).getTime(),
  )[0];
}

export function getMemberLastSignalAt(member: TeamMember): string | null {
  return getMemberLastSignal(member)?.capturedAt ?? null;
}

export function isMemberTrackingInactive(member: TeamMember): boolean {
  return !member.trackingStatus?.active;
}

export function isMemberSignalStale(
  member: TeamMember,
  now: Date = new Date(),
  staleMinutes: number = STALE_SIGNAL_MINUTES,
): boolean {
  const signal = getMemberLastSignal(member);
  if (!signal) return true;
  const ageMs = now.getTime() - new Date(signal.capturedAt).getTime();
  return ageMs >= staleMinutes * 60_000;
}

function isAlertingWindow(now: Date): boolean {
  const minute = localMinuteOfDay(now);
  return (
    minute >= INACTIVE_TRACKING_REMINDER_MINUTE &&
    minute <= DAILY_ROUTE_END_MINUTE
  );
}

/**
 * Genera las alertas que el administrador debe atender ahora:
 * - trabajador sin rastreo activo tras las 7:45 a. m.;
 * - rastreo activo sin señal reciente (≥ 90 min) dentro del horario;
 * - solicitudes vencidas (pendientes con plazo pasado o vencidas hoy).
 */
export function buildTeamAlerts(
  team: TeamMember[],
  requests: VerificationRequest[],
  now: Date = new Date(),
): TeamAlert[] {
  const alerts: TeamAlert[] = [];
  const alerting = isAlertingWindow(now);
  const today = localDateKey(now);

  for (const member of team) {
    if (!alerting) continue;
    const name = member.profile.fullName;
    const status = member.trackingStatus;

    if (!status || !status.active) {
      alerts.push({
        id: `inactive-${member.profile.id}`,
        kind: 'inactive',
        severity: 'warning',
        title: `${name} no tiene el rastreo activo`,
        detail: status
          ? `${trackingReasonLabel(status.reason)}. Estado reportado ${formatRelative(status.updatedAt)}.`
          : 'Aún no ha abierto GeoTrack con el rastreo activado.',
        memberId: member.profile.id,
        at: status?.updatedAt,
      });
      continue;
    }

    if (isMemberSignalStale(member, now)) {
      const signal = getMemberLastSignal(member);
      alerts.push({
        id: `stale-${member.profile.id}`,
        kind: 'stale',
        severity: 'danger',
        title: `${name} lleva sin señal${signal ? ` ${formatRelative(signal.capturedAt)}` : ' todo el día'}`,
        detail: signal
          ? `Su última ubicación es de ${formatRelative(signal.capturedAt)}. Revisa batería, permisos o conectividad del teléfono.`
          : 'El rastreo figura activo pero aún no hay ningún punto GPS ni envío hoy.',
        memberId: member.profile.id,
        at: signal?.capturedAt,
      });
    }
  }

  for (const request of requests) {
    const overdue =
      (request.status === 'pending' && isPastDue(request.dueAt)) ||
      (request.status === 'expired' && localDateKey(request.dueAt) === today);
    if (!overdue) continue;
    const name =
      request.employeeName ??
      team.find((member) => member.profile.id === request.employeeId)?.profile
        .fullName ??
      'Un trabajador';
    alerts.push({
      id: `overdue-${request.id}`,
      kind: 'overdue',
      severity: 'danger',
      title: `Solicitud vencida de ${name}`,
      detail: `El plazo venció ${formatRelative(request.dueAt)} y no hay respuesta con foto.`,
      memberId: request.employeeId,
      requestId: request.id,
      at: request.dueAt,
    });
  }

  const severityRank = { danger: 0, warning: 1 } as const;
  return alerts.sort((a, b) => {
    const rank = severityRank[a.severity] - severityRank[b.severity];
    if (rank !== 0) return rank;
    return (a.kind === 'overdue' ? -1 : 0) - (b.kind === 'overdue' ? -1 : 0);
  });
}

export type TeamCounts = Record<TeamFilter, number>;

export function countTeamByFilter(
  team: TeamMember[],
  now: Date = new Date(),
): TeamCounts {
  const counts: TeamCounts = {
    all: team.length,
    inactive: 0,
    stale: 0,
    pending: 0,
    active: 0,
  };
  for (const member of team) {
    const inactive = isMemberTrackingInactive(member);
    if (inactive) counts.inactive += 1;
    else counts.active += 1;
    if (!inactive && isMemberSignalStale(member, now)) counts.stale += 1;
    if (member.pendingRequests > 0) counts.pending += 1;
  }
  return counts;
}

export function matchesTeamFilter(
  member: TeamMember,
  filter: TeamFilter,
  now: Date = new Date(),
): boolean {
  if (filter === 'all') return true;
  if (filter === 'inactive') return isMemberTrackingInactive(member);
  if (filter === 'active') return !isMemberTrackingInactive(member);
  if (filter === 'pending') return member.pendingRequests > 0;
  return (
    !isMemberTrackingInactive(member) && isMemberSignalStale(member, now)
  );
}

export function matchesTeamSearch(member: TeamMember, query: string): boolean {
  const needle = normalizeSearch(query);
  if (!needle) return true;
  const haystack = normalizeSearch(
    `${member.profile.fullName} ${member.profile.username} ${member.profile.phone ?? ''}`,
  );
  return needle
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => haystack.includes(term));
}

/** Ordena con los inactivos primero, luego sin señal, pendientes y activos. */
export function sortTeamMembers(
  team: TeamMember[],
  now: Date = new Date(),
): TeamMember[] {
  const priority = (member: TeamMember): number => {
    if (isMemberTrackingInactive(member)) return 0;
    if (isMemberSignalStale(member, now)) return 1;
    if (member.pendingRequests > 0) return 2;
    return 3;
  };
  return [...team].sort((a, b) => {
    const diff = priority(a) - priority(b);
    if (diff !== 0) return diff;
    if (b.pendingRequests !== a.pendingRequests) {
      return b.pendingRequests - a.pendingRequests;
    }
    return a.profile.fullName.localeCompare(b.profile.fullName);
  });
}

export function filterAndSortTeam(
  team: TeamMember[],
  options: { filter: TeamFilter; query?: string; now?: Date },
): TeamMember[] {
  const now = options.now ?? new Date();
  const query = options.query ?? '';
  return sortTeamMembers(
    team.filter(
      (member) =>
        matchesTeamFilter(member, options.filter, now) &&
        matchesTeamSearch(member, query),
    ),
    now,
  );
}
