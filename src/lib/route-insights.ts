import { formatTime } from './geo';
import {
  formatReportDateTime,
  sanitizeCsvFormula,
  type ExportFormat,
} from './history-report';
import {
  cleanRoutePoints,
  computeRouteStats,
  DAILY_ROUTE_WINDOW_LABEL,
  filterDailyRouteWindow,
  formatDistance,
  formatDuration,
  isWithinDailyRouteWindow,
  MAX_ROUTE_POINT_ACCURACY_M,
  ROUTE_STAY_RADIUS_M,
  sortRoutePoints,
  type RouteStats,
} from './routes';
import type { LocationPoint } from './types';
import { usernameSlug } from './username';

/**
 * Análisis avanzado del recorrido diario (sin APIs nativas):
 * - Paradas con hora de inicio, fin y duración.
 * - Línea de tiempo del día (inicio, paradas, fotos y fin).
 * - Comparación con el día anterior.
 * - Informe CSV/PDF sin fotografías.
 */

export const ROUTE_STOP_MIN_MS = 5 * 60_000;
export const ROUTE_STOP_RADIUS_M = ROUTE_STAY_RADIUS_M * 1.3;

export type RouteStop = {
  index: number;
  latitude: number;
  longitude: number;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  pointCount: number;
};

export type RouteTimelineKind = 'start' | 'stop' | 'photo' | 'end';

export type RouteTimelineEvent = {
  id: string;
  at: string;
  kind: RouteTimelineKind;
  title: string;
  detail: string;
  latitude?: number;
  longitude?: number;
  checkinId?: string | null;
};

export type RouteComparison = {
  hasPrevious: boolean;
  previousDistanceMeters: number;
  distanceDeltaMeters: number;
  previousDurationMs: number;
  durationDeltaMs: number;
  previousPointCount: number;
  pointDelta: number;
  previousStopCount: number;
  stopDelta: number;
};

export type RouteReport = {
  employee: { id: string; fullName: string; username: string };
  dayKey: string;
  dayLabel: string;
  generatedAt: string;
  generatedBy: string | null;
  windowLabel: string;
  stats: RouteStats;
  stops: RouteStop[];
  timeline: RouteTimelineEvent[];
  photoCount: number;
  photosOutsideWindow: number;
  stopCount: number;
};

function hashPoint(point: LocationPoint): string {
  return `${point.latitude.toFixed(6)},${point.longitude.toFixed(6)}`;
}

function centroid(points: LocationPoint[]): { latitude: number; longitude: number } {
  const sumLat = points.reduce((sum, point) => sum + point.latitude, 0);
  const sumLng = points.reduce((sum, point) => sum + point.longitude, 0);
  return {
    latitude: sumLat / points.length,
    longitude: sumLng / points.length,
  };
}

function distanceBetween(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const lat1 = (a.latitude * Math.PI) / 180;
  const lat2 = (b.latitude * Math.PI) / 180;
  const dLat = lat2 - lat1;
  const dLng = ((b.longitude - a.longitude) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function isUsablePoint(point: LocationPoint): boolean {
  if (
    !Number.isFinite(point.latitude) ||
    !Number.isFinite(point.longitude) ||
    point.latitude < -90 ||
    point.latitude > 90 ||
    point.longitude < -180 ||
    point.longitude > 180
  ) {
    return false;
  }
  if (point.source === 'checkin') return true;
  return (
    point.accuracyM !== null &&
    Number.isFinite(point.accuracyM) &&
    point.accuracyM > 0 &&
    point.accuracyM <= MAX_ROUTE_POINT_ACCURACY_M
  );
}

/**
 * Detecta paradas de al menos 5 minutos a partir de lecturas consecutivas
 * dentro de un radio de ~45 m. Devuelve las paradas en orden cronológico.
 */
export function computeRouteStops(
  points: LocationPoint[],
  options?: { minDurationMs?: number; radiusM?: number },
): RouteStop[] {
  const minDurationMs = options?.minDurationMs ?? ROUTE_STOP_MIN_MS;
  const radiusM = options?.radiusM ?? ROUTE_STOP_RADIUS_M;
  const ordered = sortRoutePoints(filterDailyRouteWindow(points)).filter(
    isUsablePoint,
  );
  if (ordered.length < 2) return [];

  const stops: RouteStop[] = [];
  let cluster: LocationPoint[] = [ordered[0]];

  const flush = (current: LocationPoint[]) => {
    if (current.length < 2) return;
    const first = current[0];
    const last = current[current.length - 1];
    const durationMs =
      new Date(last.capturedAt).getTime() - new Date(first.capturedAt).getTime();
    if (durationMs < minDurationMs) return;
    const center = centroid(current);
    stops.push({
      index: stops.length + 1,
      latitude: Number(center.latitude.toFixed(6)),
      longitude: Number(center.longitude.toFixed(6)),
      startedAt: first.capturedAt,
      endedAt: last.capturedAt,
      durationMs,
      pointCount: current.length,
    });
  };

  for (let index = 1; index < ordered.length; index += 1) {
    const point = ordered[index];
    const center = centroid(cluster);
    if (distanceBetween(center, point) <= radiusM) {
      cluster.push(point);
    } else {
      flush(cluster);
      cluster = [point];
    }
  }
  flush(cluster);
  return stops;
}

function kindRank(kind: RouteTimelineKind): number {
  return kind === 'start' ? 0 : kind === 'stop' ? 1 : kind === 'photo' ? 2 : 3;
}

/**
 * Línea de tiempo del día: inicio, paradas, fotos (también las de fuera de
 * horario como evidencia) y fin del recorrido.
 */
export function buildRouteTimeline({
  allPoints,
  routePoints,
  stops,
}: {
  allPoints: LocationPoint[];
  routePoints?: LocationPoint[];
  stops?: RouteStop[];
}): RouteTimelineEvent[] {
  const orderedAll = sortRoutePoints(allPoints);
  const orderedRoute = sortRoutePoints(routePoints ?? filterDailyRouteWindow(orderedAll));
  const routeStops = stops ?? computeRouteStops(orderedRoute);
  const events: RouteTimelineEvent[] = [];

  if (orderedRoute.length > 0) {
    const first = orderedRoute[0];
    events.push({
      id: `start-${first.id}`,
      at: first.capturedAt,
      kind: 'start',
      title: 'Inicio del recorrido',
      detail: `Primera lectura GPS del día (${formatTime(first.capturedAt)}).`,
      latitude: first.latitude,
      longitude: first.longitude,
    });
  }

  for (const stop of routeStops) {
    events.push({
      id: `stop-${stop.index}-${stop.startedAt}`,
      at: stop.startedAt,
      kind: 'stop',
      title: `Parada ${stop.index}`,
      detail: `${formatDuration(stop.durationMs)} · ${formatTime(stop.startedAt)}–${formatTime(stop.endedAt)} · ${stop.pointCount} lecturas`,
      latitude: stop.latitude,
      longitude: stop.longitude,
    });
  }

  const photoPoints = orderedAll.filter((point) => point.source === 'checkin');
  for (const point of photoPoints) {
    const inWindow = isWithinDailyRouteWindow(point.capturedAt);
    events.push({
      id: `photo-${point.id}`,
      at: point.capturedAt,
      kind: 'photo',
      title: 'Foto de evidencia',
      detail: inWindow
        ? `Dentro del horario del recorrido (${formatTime(point.capturedAt)}).`
        : `Fuera de horario (${formatTime(point.capturedAt)}); se conserva como evidencia, no suma al trayecto.`,
      latitude: point.latitude,
      longitude: point.longitude,
      checkinId: point.checkinId ?? null,
    });
  }

  if (
    orderedRoute.length > 1 &&
    orderedRoute[0].capturedAt !== orderedRoute[orderedRoute.length - 1].capturedAt
  ) {
    const last = orderedRoute[orderedRoute.length - 1];
    events.push({
      id: `end-${last.id}`,
      at: last.capturedAt,
      kind: 'end',
      title: 'Fin del recorrido',
      detail: `Última lectura GPS del día (${formatTime(last.capturedAt)}).`,
      latitude: last.latitude,
      longitude: last.longitude,
    });
  }

  return events.sort((a, b) => {
    const diff = new Date(a.at).getTime() - new Date(b.at).getTime();
    if (diff !== 0) return diff;
    const rank = kindRank(a.kind) - kindRank(b.kind);
    if (rank !== 0) return rank;
    return a.id.localeCompare(b.id);
  });
}

export function compareRouteDays(
  current: RouteStats | null | undefined,
  previous: RouteStats | null | undefined,
  currentStops = 0,
  previousStops = 0,
): RouteComparison {
  const hasPrevious = Boolean(previous && previous.pointCount > 0);
  return {
    hasPrevious,
    previousDistanceMeters: previous?.distanceMeters ?? 0,
    distanceDeltaMeters: (current?.distanceMeters ?? 0) - (previous?.distanceMeters ?? 0),
    previousDurationMs: previous?.durationMs ?? 0,
    durationDeltaMs: (current?.durationMs ?? 0) - (previous?.durationMs ?? 0),
    previousPointCount: previous?.pointCount ?? 0,
    pointDelta: (current?.pointCount ?? 0) - (previous?.pointCount ?? 0),
    previousStopCount: previousStops,
    stopDelta: currentStops - previousStops,
  };
}

export function buildRouteReport({
  employee,
  day,
  points,
  dayLabel,
  generatedAt = new Date().toISOString(),
  generatedBy = null,
}: {
  employee: { id: string; fullName: string; username: string };
  day: string | Date;
  points: LocationPoint[];
  dayLabel?: string;
  generatedAt?: string;
  generatedBy?: string | null;
}): RouteReport {
  const orderedAll = sortRoutePoints(points);
  const routePoints = filterDailyRouteWindow(orderedAll);
  const cleaned = cleanRoutePoints(routePoints);
  const stats = computeRouteStats(routePoints, { cleaned });
  const stops = computeRouteStops(routePoints);
  const timeline = buildRouteTimeline({ allPoints: orderedAll, routePoints, stops });
  const photoPoints = orderedAll.filter((point) => point.source === 'checkin');
  const date = day instanceof Date ? day : new Date(day);
  const dayKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const label =
    dayLabel ??
    `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;

  return {
    employee: {
      id: employee.id,
      fullName: employee.fullName,
      username: employee.username,
    },
    dayKey,
    dayLabel: label,
    generatedAt,
    generatedBy,
    windowLabel: DAILY_ROUTE_WINDOW_LABEL,
    stats,
    stops,
    timeline,
    photoCount: photoPoints.length,
    photosOutsideWindow: photoPoints.filter(
      (point) => !isWithinDailyRouteWindow(point.capturedAt),
    ).length,
    stopCount: stops.length,
  };
}

/* -------------------------------------------------------------------------- */
/*                              Exportación CSV/PDF                           */
/* -------------------------------------------------------------------------- */

function csvCell(value: string | number): string {
  const text =
    typeof value === 'number' ? String(value) : sanitizeCsvFormula(String(value));
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function decimal(value: number, digits: number): string {
  return value.toFixed(digits).replace('.', ',');
}

export function buildRouteReportCsv(report: RouteReport): string {
  const lines: string[] = [];
  lines.push('RESUMEN DEL RECORRIDO');
  lines.push(['Campo', 'Valor'].map(csvCell).join(';'));
  const summaryRows: [string, string | number][] = [
    ['Trabajador', report.employee.fullName],
    ['Usuario', report.employee.username ? `@${report.employee.username}` : ''],
    ['Fecha', report.dayLabel],
    ['Horario de registro', report.windowLabel],
    ['Generado el', formatReportDateTime(report.generatedAt)],
    ['Generado por', report.generatedBy ?? ''],
    ['Distancia', formatDistance(report.stats.distanceMeters)],
    ['Distancia (m)', Math.round(report.stats.distanceMeters)],
    ['Duración', formatDuration(report.stats.durationMs)],
    ['Duración (min)', Math.round(report.stats.durationMs / 60_000)],
    ['Puntos GPS', report.stats.pointCount],
    ['Puntos limpios', report.stats.waypointCount],
    ['Paradas (≥ 5 min)', report.stopCount],
    ['Inicio', report.stats.startAt ? formatTime(report.stats.startAt) : ''],
    ['Fin', report.stats.endAt ? formatTime(report.stats.endAt) : ''],
    ['Fotos de evidencia', report.photoCount],
    ['Fotos fuera de horario', report.photosOutsideWindow],
  ];
  for (const [key, value] of summaryRows) {
    lines.push([csvCell(key), csvCell(value)].join(';'));
  }

  lines.push('');
  lines.push('PARADAS');
  lines.push(
    ['N°', 'Inicio', 'Fin', 'Duración (min)', 'Latitud', 'Longitud', 'Lecturas']
      .map(csvCell)
      .join(';'),
  );
  for (const stop of report.stops) {
    lines.push(
      [
        stop.index,
        formatTime(stop.startedAt),
        formatTime(stop.endedAt),
        Math.round(stop.durationMs / 60_000),
        decimal(stop.latitude, 6),
        decimal(stop.longitude, 6),
        stop.pointCount,
      ]
        .map(csvCell)
        .join(';'),
    );
  }

  lines.push('');
  lines.push('LÍNEA DE TIEMPO');
  lines.push(
    ['Hora', 'Tipo', 'Detalle', 'Latitud', 'Longitud', 'ID del envío']
      .map(csvCell)
      .join(';'),
  );
  const kindLabel: Record<RouteTimelineKind, string> = {
    start: 'Inicio',
    stop: 'Parada',
    photo: 'Foto',
    end: 'Fin',
  };
  for (const event of report.timeline) {
    lines.push(
      [
        formatTime(event.at),
        kindLabel[event.kind],
        event.title + ' · ' + event.detail,
        event.latitude !== undefined ? decimal(event.latitude, 6) : '',
        event.longitude !== undefined ? decimal(event.longitude, 6) : '',
        event.checkinId ?? '',
      ]
        .map(csvCell)
        .join(';'),
    );
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

function escapeHtml(value: string | null | undefined): string {
  return (value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildRouteReportHtml(report: RouteReport): string {
  const kindLabel: Record<RouteTimelineKind, string> = {
    start: 'Inicio',
    stop: 'Parada',
    photo: 'Foto',
    end: 'Fin',
  };
  const stopRows =
    report.stops.length === 0
      ? '<tr><td colspan="5" class="empty">Sin paradas de 5 minutos o más dentro del horario.</td></tr>'
      : report.stops
          .map(
            (stop) => `<tr>
  <td class="num">${stop.index}</td>
  <td class="strong">${formatTime(stop.startedAt)} – ${formatTime(stop.endedAt)}</td>
  <td>${formatDuration(stop.durationMs)}</td>
  <td class="mono">${stop.latitude.toFixed(6)}, ${stop.longitude.toFixed(6)}</td>
  <td>${stop.pointCount} lecturas</td>
</tr>`,
          )
          .join('\n');
  const timelineRows =
    report.timeline.length === 0
      ? '<tr><td colspan="4" class="empty">Sin actividad de recorrido ni fotos para este día.</td></tr>'
      : report.timeline
          .map(
            (event) => `<tr>
  <td class="strong">${formatTime(event.at)}</td>
  <td><span class="pill ${event.kind === 'photo' ? 'warn' : event.kind === 'stop' ? 'info' : 'ok'}">${kindLabel[event.kind]}</span></td>
  <td><div class="strong">${escapeHtml(event.title)}</div><div class="sub">${escapeHtml(event.detail)}</div></td>
  <td class="mono">${event.latitude !== undefined && event.longitude !== undefined ? `${event.latitude.toFixed(6)}, ${event.longitude.toFixed(6)}` : '—'}</td>
</tr>`,
          )
          .join('\n');

  const stat = (label: string, value: string | number) =>
    `<div class="stat"><div class="stat-value">${value}</div><div class="stat-label">${label}</div></div>`;

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>GeoTrack · Recorrido de ${escapeHtml(report.employee.fullName)}</title>
<style>
  @page { size: A4 portrait; margin: 11mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0f172a; font-size: 10px; line-height: 1.4; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  header { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; padding-bottom: 9px; border-bottom: 2px solid #10b981; margin-bottom: 10px; }
  .brand { font-size: 8px; font-weight: 800; letter-spacing: 1.4px; text-transform: uppercase; color: #059669; }
  h1 { margin: 2px 0 0; font-size: 20px; letter-spacing: -0.4px; }
  h2 { margin: 16px 0 7px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.6px; color: #334155; }
  .worker { margin-top: 2px; font-size: 12px; font-weight: 700; color: #1e293b; }
  .worker span, .meta { color: #64748b; font-weight: 500; }
  .meta { text-align: right; font-size: 9px; line-height: 1.5; }
  .stats { display: flex; gap: 7px; margin-bottom: 10px; }
  .stat { flex: 1; border: 1px solid #e2e8f0; border-radius: 7px; padding: 7px 8px; background: #f8fafc; }
  .stat-value { font-size: 15px; font-weight: 800; }
  .stat-label { font-size: 7.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #64748b; margin-top: 1px; }
  .range { display: flex; justify-content: space-between; gap: 12px; font-size: 9px; color: #475569; padding: 6px 8px; border-radius: 6px; background: #f1f5f9; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  th { background: #0f172a; color: #f8fafc; text-align: left; font-size: 8px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; padding: 6px; }
  td { padding: 6px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
  tbody tr:nth-child(even) td { background: #f8fafc; }
  .num { font-weight: 800; color: #475569; width: 30px; }
  .strong { font-weight: 700; }
  .sub { color: #64748b; font-size: 8.8px; margin-top: 1px; }
  .mono { font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: 8.8px; font-variant-numeric: tabular-nums; }
  .pill { display: inline-block; padding: 1px 6px; border-radius: 999px; font-size: 7.8px; font-weight: 700; white-space: nowrap; }
  .pill.ok { background: #d1fae5; color: #047857; }
  .pill.info { background: #dbeafe; color: #1d4ed8; }
  .pill.warn { background: #fef3c7; color: #b45309; }
  .empty { text-align: center; color: #64748b; padding: 18px; font-size: 10px; }
  footer { margin-top: 14px; padding-top: 6px; border-top: 1px solid #e2e8f0; color: #64748b; font-size: 8px; display: flex; justify-content: space-between; gap: 12px; }
</style>
</head>
<body>
  <header>
    <div>
      <div class="brand">GeoTrack · Recorrido diario</div>
      <h1>Recorrido de ${escapeHtml(report.employee.fullName)}</h1>
      <div class="worker">${report.employee.username ? `@${escapeHtml(report.employee.username)} · ` : ''}${escapeHtml(report.dayLabel)}</div>
    </div>
    <div class="meta">
      <div>Generado el ${formatReportDateTime(report.generatedAt)}</div>
      ${report.generatedBy ? `<div>Por ${escapeHtml(report.generatedBy)}</div>` : ''}
      <div>Sin fotografías</div>
    </div>
  </header>

  <section class="stats">
    ${stat('Distancia', formatDistance(report.stats.distanceMeters))}
    ${stat('Duración', formatDuration(report.stats.durationMs))}
    ${stat('Puntos GPS', report.stats.pointCount)}
    ${stat('Paradas', report.stopCount)}
    ${stat('Fotos', report.photoCount)}
  </section>

  <div class="range">
    <span><strong>Horario del recorrido:</strong> ${escapeHtml(report.windowLabel)} (hora local)</span>
    <span><strong>Inicio / fin:</strong> ${report.stats.startAt ? formatTime(report.stats.startAt) : '—'} – ${report.stats.endAt ? formatTime(report.stats.endAt) : '—'}</span>
  </div>

  <h2>Paradas y tiempos</h2>
  <table>
    <thead><tr><th>#</th><th>Horario</th><th>Duración</th><th>Ubicación</th><th>Actividad</th></tr></thead>
    <tbody>${stopRows}</tbody>
  </table>

  <h2>Línea de tiempo del día</h2>
  <table>
    <thead><tr><th>Hora</th><th>Tipo</th><th>Evento</th><th>Ubicación</th></tr></thead>
    <tbody>${timelineRows}</tbody>
  </table>

  <footer>
    <span>Solo se incluyen trayecto, paradas y estadísticas dentro del horario ${escapeHtml(report.windowLabel)}. Las fotos fuera de horario se listan como evidencia.${report.photosOutsideWindow > 0 ? ` (${report.photosOutsideWindow} fuera de horario)` : ''}</span>
    <span>GeoTrack · Documento sin fotografías</span>
  </footer>
</body>
</html>`;
}

export function routeReportFilename(
  report: RouteReport,
  format: ExportFormat,
): string {
  const slug =
    usernameSlug(report.employee.username) ||
    usernameSlug(report.employee.fullName) ||
    'trabajador';
  return `geotrack-recorrido-${slug}-${report.dayKey}.${format}`;
}

/** Huella estable para memorizar el cálculo de un conjunto de puntos. */
export function pointsFingerprint(points: LocationPoint[]): string {
  if (points.length === 0) return 'empty';
  const first = points[0];
  const last = points[points.length - 1];
  return `${points.length}:${hashPoint(first)}:${first.capturedAt}:${hashPoint(last)}:${last.capturedAt}`;
}
