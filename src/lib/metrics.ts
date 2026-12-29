import { formatDateTime } from './geo';
import type { Checkin } from './types';
import { isApproximateAccuracy } from './verification';

/* -------------------------------------------------------------------------- */
/*                           Rangos de fecha y búsqueda                       */
/* -------------------------------------------------------------------------- */

export type DateRangePreset = 'today' | '7d' | '30d' | 'all';

export const DATE_RANGE_OPTIONS: { id: DateRangePreset; label: string }[] = [
  { id: 'today', label: 'Hoy' },
  { id: '7d', label: '7 días' },
  { id: '30d', label: '30 días' },
  { id: 'all', label: 'Todo' },
];

/** Inicio (ms) del rango elegido, o null si no hay límite inferior. */
export function dateRangeStartMs(preset: DateRangePreset): number | null {
  if (preset === 'all') return null;
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  if (preset === 'today') return startOfToday;
  const days = preset === '7d' ? 7 : 30;
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));
  return start.getTime();
}

export function dateRangeStartIso(preset: DateRangePreset): string | null {
  const ms = dateRangeStartMs(preset);
  return ms === null ? null : new Date(ms).toISOString();
}

export function dateRangeLabel(preset: DateRangePreset): string {
  switch (preset) {
    case 'today':
      return 'Hoy';
    case '7d':
      return 'Últimos 7 días';
    case '30d':
      return 'Últimos 30 días';
    default:
      return 'Todo el historial';
  }
}

export function isWithinDateRange(iso: string, preset: DateRangePreset): boolean {
  const start = dateRangeStartMs(preset);
  if (start === null) return true;
  const time = new Date(iso).getTime();
  return Number.isFinite(time) && time >= start;
}

export function filterByDateRange<T extends { createdAt: string }>(
  items: T[],
  preset: DateRangePreset,
): T[] {
  if (preset === 'all') return items;
  return items.filter((item) => isWithinDateRange(item.createdAt, preset));
}

/** Minúsculas y sin tildes para que «jose» encuentre «José». */
export function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function matchesCheckinSearch(
  checkin: Checkin,
  query: string,
  options?: { employeeName?: string | null; username?: string | null },
): boolean {
  const needle = normalizeSearch(query);
  if (!needle) return true;

  const sourceLabel =
    checkin.source === 'request' ? 'solicitud verificacion' : 'manual envio manual';
  const haystack = normalizeSearch(
    [
      options?.employeeName ?? checkin.employeeName ?? '',
      options?.username ?? '',
      checkin.note ?? '',
      checkin.requestInfo?.note ?? '',
      `${checkin.latitude.toFixed(5)}, ${checkin.longitude.toFixed(5)}`,
      `${checkin.latitude.toFixed(3)}, ${checkin.longitude.toFixed(3)}`,
      sourceLabel,
      formatDateTime(checkin.createdAt),
      checkin.createdAt,
      `±${Math.round(checkin.accuracyM ?? 0)} m`,
    ].join(' '),
  );

  return needle
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => haystack.includes(term));
}

/* -------------------------------------------------------------------------- */
/*                                  Métricas                                  */
/* -------------------------------------------------------------------------- */

export type MetricWorker = {
  id: string;
  name: string;
  username?: string;
};

export type WorkerActivity = {
  id: string;
  name: string;
  username: string;
  total: number;
  requested: number;
  onTime: number;
  late: number;
  /** Porcentaje 0–100 de solicitudes respondidas dentro del plazo. */
  onTimeRate: number | null;
  avgResponseMinutes: number | null;
  approximate: number;
  lastAt: string | null;
};

export type CheckinMetrics = {
  total: number;
  requested: number;
  onTime: number;
  late: number;
  /** Porcentaje 0–100 o null si no hay solicitudes con plazo registrado. */
  onTimeRate: number | null;
  avgResponseMinutes: number | null;
  approximate: number;
  approximateRate: number | null;
  activeWorkers: number;
  workers: WorkerActivity[];
};

type WorkerAccumulator = {
  meta: MetricWorker;
  total: number;
  requested: number;
  onTime: number;
  late: number;
  responseMinutes: number[];
  approximate: number;
  lastAt: string | null;
};

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function toWorkerActivity(acc: WorkerAccumulator): WorkerActivity {
  const measured = acc.onTime + acc.late;
  return {
    id: acc.meta.id,
    name: acc.meta.name,
    username: acc.meta.username ?? '',
    total: acc.total,
    requested: acc.requested,
    onTime: acc.onTime,
    late: acc.late,
    onTimeRate: measured > 0 ? (acc.onTime / measured) * 100 : null,
    avgResponseMinutes: average(acc.responseMinutes),
    approximate: acc.approximate,
    lastAt: acc.lastAt,
  };
}

/**
 * Calcula los indicadores del panel a partir de los envíos visibles:
 * puntualidad de solicitudes, tiempo medio de respuesta, proporción de GPS
 * aproximado y actividad por trabajador. Si se pasan `workers`, incluye a
 * quienes no tienen envíos en el periodo (con ceros).
 */
export function computeCheckinMetrics(
  checkins: Checkin[],
  workers?: MetricWorker[],
): CheckinMetrics {
  const byWorker = new Map<string, WorkerAccumulator>();

  const ensure = (meta: MetricWorker): WorkerAccumulator => {
    let acc = byWorker.get(meta.id);
    if (!acc) {
      acc = {
        meta,
        total: 0,
        requested: 0,
        onTime: 0,
        late: 0,
        responseMinutes: [],
        approximate: 0,
        lastAt: null,
      };
      byWorker.set(meta.id, acc);
    }
    return acc;
  };

  for (const worker of workers ?? []) {
    ensure({
      id: worker.id,
      name: worker.name || 'Sin nombre',
      username: worker.username,
    });
  }

  let requested = 0;
  let onTime = 0;
  let late = 0;
  let approximate = 0;
  const responseMinutes: number[] = [];
  const activeWorkerIds = new Set<string>();

  for (const checkin of checkins) {
    const acc = ensure({
      id: checkin.employeeId,
      name: checkin.employeeName ?? 'Sin nombre',
    });
    acc.total += 1;
    activeWorkerIds.add(checkin.employeeId);
    if (!acc.lastAt || new Date(checkin.createdAt).getTime() > new Date(acc.lastAt).getTime()) {
      acc.lastAt = checkin.createdAt;
    }

    const isRequested = checkin.source === 'request' || Boolean(checkin.requestId);
    const info = checkin.requestInfo ?? null;
    const effectiveMs = new Date(
      checkin.locationCapturedAt ?? checkin.createdAt,
    ).getTime();
    const dueMs = info?.dueAt ? new Date(info.dueAt).getTime() : null;
    const requestedMs = info?.createdAt ? new Date(info.createdAt).getTime() : null;

    if (isRequested) {
      acc.requested += 1;
      requested += 1;
      if (dueMs !== null && Number.isFinite(dueMs)) {
        if (effectiveMs <= dueMs) {
          acc.onTime += 1;
          onTime += 1;
        } else {
          acc.late += 1;
          late += 1;
        }
      }
      if (requestedMs !== null && Number.isFinite(requestedMs)) {
        const minutes = Math.max(0, (effectiveMs - requestedMs) / 60_000);
        if (Number.isFinite(minutes)) {
          acc.responseMinutes.push(minutes);
          responseMinutes.push(minutes);
        }
      }
    }

    if (isApproximateAccuracy(checkin.accuracyM)) {
      acc.approximate += 1;
      approximate += 1;
    }
  }

  const measured = onTime + late;
  const total = checkins.length;
  const activity = Array.from(byWorker.values())
    .map(toWorkerActivity)
    .sort((a, b) => {
      if (b.total !== a.total) return b.total - a.total;
      return a.name.localeCompare(b.name);
    });

  return {
    total,
    requested,
    onTime,
    late,
    onTimeRate: measured > 0 ? (onTime / measured) * 100 : null,
    avgResponseMinutes: average(responseMinutes),
    approximate,
    approximateRate: total > 0 ? (approximate / total) * 100 : null,
    activeWorkers: activeWorkerIds.size,
    workers: activity,
  };
}

export function formatMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) {
    return '—';
  }
  const rounded = Math.round(minutes);
  if (rounded < 60) return `${rounded} min`;
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${Math.round(value)}%`;
}
