import {
  computeComplianceMetrics,
  formatComplianceDayLabel,
  formatDateKeyEs,
  type ComplianceMetrics,
  type ComplianceWorker,
  type ComplianceWorkerInput,
  type PerformanceRangeBounds,
} from './compliance';
import {
  formatReportDateTime,
  sanitizeCsvFormula,
  type ExportFormat,
} from './history-report';
import { formatDistance, formatDuration } from './routes';
import {
  formatMinutes,
  formatPercent,
} from './metrics';
import type { Checkin, LocationPoint } from './types';
import { usernameSlug } from './username';

export type PerformanceReport = {
  scope: 'worker' | 'team';
  employee: ComplianceWorkerInput | null;
  rangeLabel: string;
  rangeFromLabel: string;
  rangeToLabel: string;
  generatedAt: string;
  generatedBy: string | null;
  metrics: ComplianceMetrics;
};

export function buildPerformanceReport({
  checkins,
  points,
  workers,
  range,
  scope = 'team',
  generatedBy = null,
  generatedAt = new Date().toISOString(),
  now = new Date(),
}: {
  checkins: Checkin[];
  points: LocationPoint[];
  workers: ComplianceWorkerInput[];
  range: PerformanceRangeBounds;
  scope?: 'worker' | 'team';
  generatedBy?: string | null;
  generatedAt?: string;
  now?: Date;
}): PerformanceReport {
  const metrics = computeComplianceMetrics({
    checkins,
    points,
    workers,
    range,
    now,
  });
  const employee = scope === 'worker' && workers.length > 0 ? workers[0] : null;
  return {
    scope,
    employee,
    rangeLabel: range.label,
    rangeFromLabel: range.fromLabel ?? formatDateKeyEs(localKeyFromMs(range.startMs)),
    rangeToLabel: range.toLabel ?? formatDateKeyEs(localKeyFromMs(range.endMs)),
    generatedAt,
    generatedBy,
    metrics,
  };
}

function localKeyFromMs(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function csvCell(value: string | number): string {
  const text =
    typeof value === 'number' ? String(value) : sanitizeCsvFormula(String(value));
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function rateText(value: number | null): string {
  return value === null ? '' : String(Math.round(value));
}

function minutesText(ms: number | null): string {
  return ms === null ? '' : String(Math.round(ms / 60_000));
}

export function buildPerformanceCsv(report: PerformanceReport): string {
  const { metrics } = report;
  const lines: string[] = [];

  lines.push('RESUMEN POR TRABAJADOR');
  lines.push(
    [
      'Trabajador',
      'Usuario',
      'Envíos',
      'Solicitudes',
      'A tiempo',
      'Fuera de plazo',
      'Puntualidad (%)',
      'Días rastreados',
      'Días esperados',
      'Cumplimiento rastreo (%)',
      'Tiempo total en ruta (min)',
      'Tiempo medio en ruta (min)',
      'Distancia total (m)',
      'Distancia media (m)',
      'Paradas',
      'GPS aproximado',
      'Última actividad',
    ]
      .map(csvCell)
      .join(';'),
  );
  for (const worker of metrics.workers) {
    lines.push(
      [
        worker.name,
        worker.username ? `@${worker.username}` : '',
        worker.checkins,
        worker.requested,
        worker.onTime,
        worker.late,
        rateText(worker.onTimeRate),
        worker.trackedDays,
        worker.eligibleDays,
        rateText(worker.trackingComplianceRate),
        Math.round(worker.totalRouteDurationMs / 60_000),
        minutesText(worker.avgRouteDurationMs),
        Math.round(worker.totalDistanceMeters),
        worker.avgDistanceMeters === null ? '' : Math.round(worker.avgDistanceMeters),
        worker.totalStops,
        worker.approximate,
        worker.lastActivityAt ? formatReportDateTime(worker.lastActivityAt) : '',
      ]
        .map(csvCell)
        .join(';'),
    );
  }

  lines.push('');
  lines.push('DETALLE DIARIO');
  lines.push(
    [
      'Fecha',
      'Trabajador',
      'Usuario',
      'Rastreado',
      'Puntos GPS',
      'Distancia (m)',
      'Duración (min)',
      'Paradas',
      'Envíos con foto',
    ]
      .map(csvCell)
      .join(';'),
  );
  const daily = metrics.workers
    .flatMap((worker) => worker.daily)
    .sort((a, b) => {
      const dateDiff = a.dateKey.localeCompare(b.dateKey);
      return dateDiff !== 0 ? dateDiff : a.workerName.localeCompare(b.workerName);
    });
  for (const row of daily) {
    lines.push(
      [
        formatDateKeyEs(row.dateKey),
        row.workerName,
        row.username ? `@${row.username}` : '',
        row.tracked ? 'Sí' : 'No',
        row.pointCount,
        Math.round(row.distanceMeters),
        Math.round(row.durationMs / 60_000),
        row.stops,
        row.checkins,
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

function badge(rate: number | null): string {
  if (rate === null) return '<span class="pill muted">Sin dato</span>';
  const rounded = Math.round(rate);
  const cls = rounded >= 80 ? 'ok' : rounded >= 50 ? 'warn' : 'late';
  return `<span class="pill ${cls}">${rounded}%</span>`;
}

export function buildPerformanceHtml(report: PerformanceReport): string {
  const { metrics } = report;
  const isWorker = report.scope === 'worker' && report.employee;
  const heading = isWorker
    ? 'Desempeño y cumplimiento'
    : 'Desempeño y cumplimiento del equipo';
  const subtitle = isWorker
    ? `${escapeHtml(report.employee!.name)} <span>${report.employee!.username ? `@${escapeHtml(report.employee!.username)}` : ''}</span>`
    : `${metrics.workers.length} trabajador${metrics.workers.length === 1 ? '' : 'es'} · ${metrics.totalCheckins} envío${metrics.totalCheckins === 1 ? '' : 's'}`;

  const workerRows =
    metrics.workers.length === 0
      ? '<tr><td colspan="10" class="empty">No hay trabajadores para el periodo seleccionado.</td></tr>'
      : metrics.workers
          .map(
            (worker: ComplianceWorker) => `<tr>
  <td><div class="strong">${escapeHtml(worker.name)}</div><div class="sub">${worker.username ? `@${escapeHtml(worker.username)}` : 'Sin usuario'}</div></td>
  <td>${worker.checkins}</td>
  <td>${badge(worker.onTimeRate)}<div class="sub">${worker.onTime} de ${worker.onTime + worker.late} solicitudes</div></td>
  <td>${badge(worker.trackingComplianceRate)}<div class="sub">${worker.trackedDays} de ${worker.eligibleDays} días</div></td>
  <td>${formatDuration(worker.avgRouteDurationMs)}</td>
  <td>${worker.trackedDays > 0 ? formatDuration(worker.totalRouteDurationMs) : '—'}</td>
  <td>${worker.trackedDays > 0 ? formatDistance(worker.totalDistanceMeters) : '—'}</td>
  <td>${worker.totalStops}</td>
  <td>${worker.approximate}</td>
  <td>${worker.lastActivityAt ? formatReportDateTime(worker.lastActivityAt) : '—'}</td>
</tr>`,
          )
          .join('\n');

  const daily = metrics.workers
    .flatMap((worker) => worker.daily)
    .sort((a, b) => {
      const dateDiff = a.dateKey.localeCompare(b.dateKey);
      return dateDiff !== 0 ? dateDiff : a.workerName.localeCompare(b.workerName);
    });
  const dailyRows =
    daily.length === 0
      ? '<tr><td colspan="7" class="empty">Sin actividad diaria en el rango.</td></tr>'
      : daily
          .map(
            (row) => `<tr>
  <td class="strong">${formatComplianceDayLabel(row.dateKey)}</td>
  <td>${escapeHtml(row.workerName)}</td>
  <td>${row.tracked ? '<span class="pill ok">Sí</span>' : '<span class="pill late">No</span>'}</td>
  <td>${row.pointCount}</td>
  <td>${row.tracked ? formatDistance(row.distanceMeters) : '—'}</td>
  <td>${row.tracked ? formatDuration(row.durationMs) : '—'}</td>
  <td>${row.checkins}</td>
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
<title>GeoTrack · Desempeño y cumplimiento</title>
<style>
  @page { size: A4 landscape; margin: 10mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0f172a; font-size: 9px; line-height: 1.35; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  header { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; padding-bottom: 9px; border-bottom: 2px solid #10b981; margin-bottom: 10px; }
  .brand { font-size: 8px; font-weight: 800; letter-spacing: 1.4px; text-transform: uppercase; color: #059669; }
  h1 { margin: 2px 0 0; font-size: 20px; letter-spacing: -0.4px; }
  h2 { margin: 14px 0 7px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.6px; color: #334155; }
  .what { margin-top: 2px; font-size: 12px; font-weight: 700; color: #1e293b; }
  .what span, .meta { color: #64748b; font-weight: 500; }
  .meta { text-align: right; font-size: 9px; line-height: 1.5; }
  .stats { display: flex; gap: 7px; margin-bottom: 10px; }
  .stat { flex: 1; border: 1px solid #e2e8f0; border-radius: 7px; padding: 7px 8px; background: #f8fafc; }
  .stat-value { font-size: 15px; font-weight: 800; }
  .stat-label { font-size: 7.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #64748b; margin-top: 1px; }
  .range { display: flex; justify-content: space-between; gap: 12px; font-size: 9px; color: #475569; padding: 6px 8px; border-radius: 6px; background: #f1f5f9; margin-bottom: 8px; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  th { background: #0f172a; color: #f8fafc; text-align: left; font-size: 7.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; padding: 6px 5px; }
  td { padding: 6px 5px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
  tbody tr:nth-child(even) td { background: #f8fafc; }
  .strong { font-weight: 700; }
  .sub { color: #64748b; font-size: 8px; margin-top: 1px; }
  .pill { display: inline-block; padding: 1px 6px; border-radius: 999px; font-size: 7.8px; font-weight: 700; white-space: nowrap; }
  .pill.ok { background: #d1fae5; color: #047857; }
  .pill.warn { background: #fef3c7; color: #b45309; }
  .pill.late { background: #fee2e2; color: #b91c1c; }
  .pill.muted { background: #e2e8f0; color: #475569; }
  .empty { text-align: center; color: #64748b; padding: 20px; font-size: 10px; }
  footer { margin-top: 12px; padding-top: 6px; border-top: 1px solid #e2e8f0; color: #64748b; font-size: 8px; display: flex; justify-content: space-between; gap: 12px; }
</style>
</head>
<body>
  <header>
    <div>
      <div class="brand">GeoTrack · Reporte de desempeño</div>
      <h1>${heading}</h1>
      <div class="what">${subtitle}</div>
    </div>
    <div class="meta">
      <div>Generado el ${formatReportDateTime(report.generatedAt)}</div>
      ${report.generatedBy ? `<div>Por ${escapeHtml(report.generatedBy)}</div>` : ''}
      <div>Sin fotografías</div>
    </div>
  </header>

  <section class="stats">
    ${stat('Puntualidad', report.metrics.punctualityRate === null ? '—' : formatPercent(report.metrics.punctualityRate))}
    ${stat('Cumplimiento rastreo', report.metrics.trackingComplianceRate === null ? '—' : formatPercent(report.metrics.trackingComplianceRate))}
    ${stat('Tiempo medio en ruta', formatDuration(report.metrics.averageRouteDurationMs))}
    ${stat('Días rastreados', `${report.metrics.totalTrackedDays} / ${report.metrics.totalEligibleDays}`)}
    ${stat('Envíos con foto', report.metrics.totalCheckins)}
    ${stat('Distancia total', formatDistance(report.metrics.totalDistanceMeters))}
  </section>

  <div class="range">
    <span><strong>Rango:</strong> ${escapeHtml(report.rangeLabel)} · ${escapeHtml(report.rangeFromLabel)} — ${escapeHtml(report.rangeToLabel)}</span>
    <span><strong>Horario del recorrido:</strong> 7:30 a. m. – 4:45 p. m. (hora local)</span>
  </div>

  <h2>Resumen por trabajador</h2>
  <table>
    <thead>
      <tr>
        <th>Trabajador</th><th>Envíos</th><th>Puntualidad</th><th>Cumplimiento rastreo</th>
        <th>Tiempo medio en ruta</th><th>Tiempo total</th><th>Distancia</th><th>Paradas</th><th>GPS aprox.</th><th>Última actividad</th>
      </tr>
    </thead>
    <tbody>${workerRows}</tbody>
  </table>

  <h2>Detalle diario</h2>
  <table>
    <thead>
      <tr><th>Día</th><th>Trabajador</th><th>Rastreado</th><th>Puntos GPS</th><th>Distancia</th><th>Duración</th><th>Envíos</th></tr>
    </thead>
    <tbody>${dailyRows}</tbody>
  </table>

  <footer>
    <span>Puntualidad = solicitudes respondidas dentro del plazo. Cumplimiento del rastreo = días con recorrido registrado en horario sobre días laborables transcurridos (lun–vie) y días con actividad. Tiempo en ruta = duración media del trayecto por día rastreado.</span>
    <span>GeoTrack · Documento sin fotografías</span>
  </footer>
</body>
</html>`;
}

export function performanceFilename(
  report: PerformanceReport,
  format: ExportFormat,
): string {
  const slug =
    report.scope === 'worker' && report.employee
      ? usernameSlug(report.employee.username ?? '') ||
        usernameSlug(report.employee.name) ||
        'trabajador'
      : 'equipo';
  const from = localKeyFromMs(report.metrics.range.startMs);
  const to = localKeyFromMs(report.metrics.range.endMs);
  return `geotrack-desempeno-${slug}-${from}_${to}.${format}`;
}

export function performanceSummaryLine(report: PerformanceReport): string {
  const metrics = report.metrics;
  return `${metrics.totalCheckins} envíos · ${formatPercent(metrics.punctualityRate)} puntualidad · ${formatPercent(metrics.trackingComplianceRate)} rastreo · ${formatMinutes(
    metrics.averageRouteDurationMs === null
      ? null
      : metrics.averageRouteDurationMs / 60_000,
  )} en ruta`;
}
