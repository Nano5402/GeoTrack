import {
  cleanRoutePoints,
  DAILY_ROUTE_END_MINUTE,
  filterDailyRouteWindow,
  formatDuration,
  isWithinDailyRouteWindow,
  localDateKey,
  localMinuteOfDay,
  shiftLocalDay,
  startOfLocalDay,
  endOfLocalDay,
} from './routes';
import { computeCheckinMetrics, type DateRangePreset } from './metrics';
import { computeRouteStops } from './route-insights';
import type { Checkin, LocationPoint } from './types';

/**
 * Indicadores de cumplimiento por trabajador y rango de fechas:
 * - Puntualidad: solicitudes respondidas dentro del plazo.
 * - Cumplimiento del rastreo: días con recorrido registrado en horario
 *   (07:30–16:45) sobre días laborables transcurridos (lun–vie) + días con
 *   actividad en fin de semana.
 * - Tiempo en ruta: duración media del trayecto por día rastreado.
 */

export type PerformanceRangeBounds = {
  preset: DateRangePreset;
  startMs: number;
  endMs: number;
  fromIso: string;
  toIso: string;
  days: number;
  label: string;
  fromLabel: string;
  toLabel: string;
  /** true cuando «Todo» se limita a los últimos 30 días por rendimiento. */
  clamped: boolean;
};

export const PERFORMANCE_MAX_ALL_DAYS = 30;

export function getPerformanceRangeBounds(
  preset: DateRangePreset,
  now: Date = new Date(),
): PerformanceRangeBounds {
  const days = preset === 'today' ? 1 : preset === '7d' ? 7 : PERFORMANCE_MAX_ALL_DAYS;
  const startDate = shiftLocalDay(now, -(days - 1));
  const start = startOfLocalDay(startDate);
  const end = endOfLocalDay(now);
  const label =
    preset === 'today'
      ? 'Hoy'
      : preset === '7d'
        ? 'Últimos 7 días'
        : preset === 'all'
          ? 'Últimos 30 días (máx.)'
          : 'Últimos 30 días';
  return {
    preset,
    startMs: start.getTime(),
    endMs: end.getTime(),
    fromIso: start.toISOString(),
    toIso: end.toISOString(),
    days,
    label,
    fromLabel: formatDateKeyEs(localDateKey(startDate)),
    toLabel: formatDateKeyEs(localDateKey(now)),
    clamped: preset === 'all',
  };
}

export type ComplianceWorkerInput = {
  id: string;
  name: string;
  username?: string;
};

export type ComplianceDayRow = {
  workerId: string;
  workerName: string;
  username: string;
  dateKey: string;
  tracked: boolean;
  pointCount: number;
  distanceMeters: number;
  durationMs: number;
  stops: number;
  checkins: number;
};

export type ComplianceWorker = {
  id: string;
  name: string;
  username: string;
  checkins: number;
  requested: number;
  onTime: number;
  late: number;
  onTimeRate: number | null;
  approximate: number;
  trackedDays: number;
  eligibleDays: number;
  trackingComplianceRate: number | null;
  totalRouteDurationMs: number;
  avgRouteDurationMs: number | null;
  totalDistanceMeters: number;
  avgDistanceMeters: number | null;
  totalStops: number;
  lastActivityAt: string | null;
  daily: ComplianceDayRow[];
};

export type ComplianceMetrics = {
  range: PerformanceRangeBounds;
  workers: ComplianceWorker[];
  totalCheckins: number;
  totalRequested: number;
  onTime: number;
  late: number;
  punctualityRate: number | null;
  totalTrackedDays: number;
  totalEligibleDays: number;
  trackingComplianceRate: number | null;
  averageRouteDurationMs: number | null;
  totalRouteDurationMs: number;
  totalDistanceMeters: number;
  totalStops: number;
};

function keyToDate(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
}

function isWeekday(date: Date): boolean {
  const day = date.getDay();
  return day >= 1 && day <= 5;
}

function weekdayKeysInRange(bounds: PerformanceRangeBounds, now: Date): string[] {
  const keys: string[] = [];
  const today = localDateKey(now);
  const todayClosed = localMinuteOfDay(now) >= DAILY_ROUTE_END_MINUTE;
  let cursor = startOfLocalDay(new Date(bounds.startMs));
  let guard = 0;
  while (cursor.getTime() <= now.getTime() && guard < 400) {
    const key = localDateKey(cursor);
    const isToday = key === today;
    // El día de hoy solo cuenta como día esperado cuando la jornada ya cerró;
    // antes de las 4:45 p. m. no se penaliza no haber rastreado todavía.
    if (isWeekday(cursor) && cursor.getTime() >= bounds.startMs && (!isToday || todayClosed)) {
      keys.push(key);
    }
    cursor = shiftLocalDay(cursor, 1);
    guard += 1;
  }
  return keys;
}

export function formatDateKeyEs(key: string): string {
  const [year, month, day] = key.split('-');
  if (!year || !month || !day) return key;
  return `${day}/${month}/${year}`;
}

/** Calcula el cumplimiento para todos los trabajadores del rango. */
export function computeComplianceMetrics({
  checkins,
  points,
  workers,
  range,
  now = new Date(),
}: {
  checkins: Checkin[];
  points: LocationPoint[];
  workers: ComplianceWorkerInput[];
  range: PerformanceRangeBounds;
  now?: Date;
}): ComplianceMetrics {
  const workerMeta = new Map<string, ComplianceWorkerInput>();
  for (const worker of workers) {
    workerMeta.set(worker.id, {
      id: worker.id,
      name: worker.name || 'Sin nombre',
      username: worker.username ?? '',
    });
  }
  // Incluye trabajadores que solo aparecen en datos.
  for (const checkin of checkins) {
    if (!workerMeta.has(checkin.employeeId)) {
      workerMeta.set(checkin.employeeId, {
        id: checkin.employeeId,
        name: checkin.employeeName ?? 'Sin nombre',
        username: '',
      });
    }
  }
  for (const point of points) {
    if (!workerMeta.has(point.employeeId)) {
      workerMeta.set(point.employeeId, {
        id: point.employeeId,
        name: 'Sin nombre',
        username: '',
      });
    }
  }

  const checkinByWorker = new Map<string, Checkin[]>();
  for (const checkin of checkins) {
    const time = new Date(checkin.createdAt).getTime();
    if (!Number.isFinite(time) || time < range.startMs || time > range.endMs) continue;
    const list = checkinByWorker.get(checkin.employeeId);
    if (list) list.push(checkin);
    else checkinByWorker.set(checkin.employeeId, [checkin]);
  }

  const pointsByWorkerDay = new Map<string, Map<string, LocationPoint[]>>();
  for (const point of points) {
    const time = new Date(point.capturedAt).getTime();
    if (!Number.isFinite(time) || time < range.startMs || time > range.endMs) continue;
    if (!isWithinDailyRouteWindow(point.capturedAt)) continue;
    let dayMap = pointsByWorkerDay.get(point.employeeId);
    if (!dayMap) {
      dayMap = new Map();
      pointsByWorkerDay.set(point.employeeId, dayMap);
    }
    const key = localDateKey(point.capturedAt);
    const list = dayMap.get(key);
    if (list) list.push(point);
    else dayMap.set(key, [point]);
  }

  const weekdays = weekdayKeysInRange(range, now);
  const allCheckins = Array.from(checkinByWorker.values()).flat();
  const checkinMetrics = computeCheckinMetrics(
    allCheckins,
    Array.from(workerMeta.values()).map((worker) => ({
      id: worker.id,
      name: worker.name,
      username: worker.username,
    })),
  );
  const activityByWorker = new Map(
    checkinMetrics.workers.map((worker) => [worker.id, worker]),
  );

  const workerResults: ComplianceWorker[] = [];
  let totalTrackedDays = 0;
  let totalEligibleDays = 0;
  let totalRouteDurationMs = 0;
  let totalDistanceMeters = 0;
  let totalStops = 0;

  for (const worker of workerMeta.values()) {
    const workerCheckins = checkinByWorker.get(worker.id) ?? [];
    const dayMap = pointsByWorkerDay.get(worker.id) ?? new Map<string, LocationPoint[]>();
    const activity = activityByWorker.get(worker.id);

    const checkinsByDay = new Map<string, number>();
    for (const checkin of workerCheckins) {
      const key = localDateKey(checkin.createdAt);
      checkinsByDay.set(key, (checkinsByDay.get(key) ?? 0) + 1);
    }

    const trackedDayKeys = Array.from(dayMap.keys()).filter(
      (key) => (dayMap.get(key) ?? []).length > 0,
    );
    const eligibleSet = new Set<string>(weekdays);
    for (const key of trackedDayKeys) eligibleSet.add(key);
    const eligibleDays = eligibleSet.size;
    const trackedDays = trackedDayKeys.length;

    const daily: ComplianceDayRow[] = [];
    const allDayKeys = new Set<string>([
      ...trackedDayKeys,
      ...Array.from(checkinsByDay.keys()),
    ]);
    let workerDuration = 0;
    let workerDistance = 0;
    let workerStops = 0;

    for (const key of Array.from(allDayKeys).sort()) {
      const dayPoints = dayMap.get(key) ?? [];
      const filtered = filterDailyRouteWindow(dayPoints);
      const ordered = [...filtered].sort(
        (a, b) =>
          new Date(a.capturedAt).getTime() - new Date(b.capturedAt).getTime(),
      );
      const cleaned = cleanRoutePoints(ordered);
      let distance = 0;
      for (let index = 1; index < cleaned.length; index += 1) {
        const prev = cleaned[index - 1];
        const curr = cleaned[index];
        const lat1 = (prev.latitude * Math.PI) / 180;
        const lat2 = (curr.latitude * Math.PI) / 180;
        const dLat = lat2 - lat1;
        const dLng = ((curr.longitude - prev.longitude) * Math.PI) / 180;
        const h =
          Math.sin(dLat / 2) ** 2 +
          Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
        const segment = 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
        if (Number.isFinite(segment) && segment < 200_000) distance += segment;
      }
      const startAt = ordered[0]?.capturedAt;
      const endAt = ordered[ordered.length - 1]?.capturedAt;
      const durationMs =
        startAt && endAt
          ? Math.max(0, new Date(endAt).getTime() - new Date(startAt).getTime())
          : 0;
      const stops = computeRouteStops(ordered).length;
      const tracked = ordered.length > 0;

      if (ordered.length >= 2) {
        workerDuration += durationMs;
        workerDistance += distance;
        workerStops += stops;
      }

      daily.push({
        workerId: worker.id,
        workerName: worker.name,
        username: worker.username ?? '',
        dateKey: key,
        tracked,
        pointCount: ordered.length,
        distanceMeters: distance,
        durationMs,
        stops,
        checkins: checkinsByDay.get(key) ?? 0,
      });
    }

    const lastActivityAt = workerCheckins.reduce<string | null>((latest, item) => {
      if (!latest) return item.createdAt;
      return new Date(item.createdAt).getTime() > new Date(latest).getTime()
        ? item.createdAt
        : latest;
    }, null);

    totalTrackedDays += trackedDays;
    totalEligibleDays += eligibleDays;
    totalRouteDurationMs += workerDuration;
    totalDistanceMeters += workerDistance;
    totalStops += workerStops;

    workerResults.push({
      id: worker.id,
      name: worker.name,
      username: worker.username ?? '',
      checkins: workerCheckins.length,
      requested: activity?.requested ?? 0,
      onTime: activity?.onTime ?? 0,
      late: activity?.late ?? 0,
      onTimeRate: activity?.onTimeRate ?? null,
      approximate: activity?.approximate ?? 0,
      trackedDays,
      eligibleDays,
      trackingComplianceRate:
        eligibleDays > 0 ? Math.min(100, (trackedDays / eligibleDays) * 100) : null,
      totalRouteDurationMs: workerDuration,
      avgRouteDurationMs: trackedDays > 0 ? workerDuration / trackedDays : null,
      totalDistanceMeters: workerDistance,
      avgDistanceMeters: trackedDays > 0 ? workerDistance / trackedDays : null,
      totalStops: workerStops,
      lastActivityAt,
      daily,
    });
  }

  workerResults.sort((a, b) => {
    const aRate = a.trackingComplianceRate ?? -1;
    const bRate = b.trackingComplianceRate ?? -1;
    if (bRate !== aRate) return bRate - aRate;
    if (b.trackedDays !== a.trackedDays) return b.trackedDays - a.trackedDays;
    return a.name.localeCompare(b.name);
  });

  const punctualityRate = checkinMetrics.onTimeRate;
  const trackingComplianceRate =
    totalEligibleDays > 0
      ? Math.min(100, (totalTrackedDays / totalEligibleDays) * 100)
      : null;
  const averageRouteDurationMs =
    totalTrackedDays > 0 ? totalRouteDurationMs / totalTrackedDays : null;

  return {
    range,
    workers: workerResults,
    totalCheckins: checkinMetrics.total,
    totalRequested: checkinMetrics.requested,
    onTime: checkinMetrics.onTime,
    late: checkinMetrics.late,
    punctualityRate,
    totalTrackedDays,
    totalEligibleDays,
    trackingComplianceRate,
    averageRouteDurationMs,
    totalRouteDurationMs,
    totalDistanceMeters,
    totalStops,
  };
}

export function formatComplianceRouteDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms <= 0) return '—';
  return formatDuration(ms);
}

/** Etiqueta legible para un día YYYY-MM-DD de un informe. */
export function formatComplianceDayLabel(key: string): string {
  const date = keyToDate(key);
  const weekdays = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  return `${weekdays[date.getDay()]} ${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}`;
}
