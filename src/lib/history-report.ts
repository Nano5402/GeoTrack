import { mapsUrl as buildMapsUrl } from './geo';
import type { Checkin } from './types';
import { isApproximateAccuracy } from './verification';
import { usernameSlug } from './username';

export type ExportFormat = 'pdf' | 'csv';
export type ExportOutcome = 'shared' | 'downloaded' | 'print';

export type ReportEmployee = {
  id: string;
  fullName: string;
  username: string;
};

export type HistoryReportRow = {
  index: number;
  id: string;
  workerId: string;
  workerName: string;
  workerUsername: string;
  submittedAt: string;
  capturedAt: string | null;
  latitude: number;
  longitude: number;
  accuracyM: number | null;
  approximate: boolean;
  source: 'manual' | 'request';
  requested: boolean;
  requestedByName: string | null;
  requestedAt: string | null;
  dueAt: string | null;
  /** Minutos entre la solicitud y la respuesta del trabajador. */
  responseMinutes: number | null;
  /** Minutos de plazo que dio el administrador al solicitar la foto. */
  assignedMinutes: number | null;
  /** true = respondió dentro del plazo; false = fuera; null = no aplica. */
  withinWindow: boolean | null;
  workerNote: string | null;
  requestNote: string | null;
  mapsUrl: string;
};

export type HistoryReportSummary = {
  total: number;
  requested: number;
  spontaneous: number;
  withinWindow: number;
  outsideWindow: number;
  approximate: number;
  precise: number;
  workers: number;
  firstAt: string | null;
  lastAt: string | null;
};

export type HistoryReport = {
  scope: 'worker' | 'team';
  employee: ReportEmployee;
  rangeLabel: string | null;
  generatedAt: string;
  generatedBy: string | null;
  rows: HistoryReportRow[];
  summary: HistoryReportSummary;
};

/**
 * Arma el informe completo de un trabajador a partir de sus envíos. Ordena
 * cronológicamente (del más antiguo al más reciente) para que el historial se
 * lea como una línea de tiempo y calcula si cada solicitud se respondió dentro
 * del plazo asignado comparando la hora de envío con `dueAt`.
 */
export function buildHistoryReport({
  employee,
  checkins,
  scope = 'worker',
  workersById,
  rangeLabel = null,
  generatedAt = new Date().toISOString(),
  generatedBy = null,
}: {
  employee: ReportEmployee;
  checkins: Checkin[];
  scope?: 'worker' | 'team';
  workersById?: Record<string, { fullName: string; username: string }>;
  rangeLabel?: string | null;
  generatedAt?: string;
  generatedBy?: string | null;
}): HistoryReport {
  const sorted = [...checkins].sort((a, b) => {
    const diff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    return diff !== 0 ? diff : a.id.localeCompare(b.id);
  });

  const rows = sorted.map<HistoryReportRow>((checkin, index) => {
    const info = checkin.requestInfo ?? null;
    const workerMeta = workersById?.[checkin.employeeId];
    const workerName =
      workerMeta?.fullName ||
      checkin.employeeName ||
      (checkin.employeeId === employee.id ? employee.fullName : 'Sin nombre');
    const workerUsername =
      workerMeta?.username ||
      (checkin.employeeId === employee.id ? employee.username : '');
    const requested = checkin.source === 'request' || Boolean(checkin.requestId);
    const effectiveMs = new Date(
      checkin.locationCapturedAt ?? checkin.createdAt,
    ).getTime();
    const requestedAt = info?.createdAt ?? null;
    const dueAt = info?.dueAt ?? null;
    const requestedMs = requestedAt ? new Date(requestedAt).getTime() : null;
    const dueMs = dueAt ? new Date(dueAt).getTime() : null;

    const withinWindow =
      requested && dueMs !== null && Number.isFinite(dueMs)
        ? effectiveMs <= dueMs
        : null;
    const assignedMinutes =
      requestedMs !== null &&
      Number.isFinite(requestedMs) &&
      dueMs !== null &&
      Number.isFinite(dueMs)
        ? Math.max(0, Math.round((dueMs - requestedMs) / 60_000))
        : null;
    const responseMinutes =
      requestedMs !== null && Number.isFinite(requestedMs)
        ? Math.max(0, Math.round((effectiveMs - requestedMs) / 60_000))
        : null;

    const workerNote = checkin.note?.trim() ? checkin.note.trim() : null;
    const requestNote = info?.note?.trim() ? info.note.trim() : null;

    return {
      index: index + 1,
      id: checkin.id,
      workerId: checkin.employeeId,
      workerName,
      workerUsername,
      submittedAt: checkin.createdAt,
      capturedAt: checkin.locationCapturedAt,
      latitude: checkin.latitude,
      longitude: checkin.longitude,
      accuracyM: checkin.accuracyM,
      approximate: isApproximateAccuracy(checkin.accuracyM),
      source: requested ? 'request' : 'manual',
      requested,
      requestedByName: info?.requestedByName ?? null,
      requestedAt,
      dueAt,
      responseMinutes,
      assignedMinutes,
      withinWindow,
      workerNote,
      requestNote,
      mapsUrl: buildMapsUrl(checkin.latitude, checkin.longitude),
    };
  });

  const requested = rows.filter((row) => row.requested).length;
  const summary: HistoryReportSummary = {
    total: rows.length,
    requested,
    spontaneous: rows.length - requested,
    withinWindow: rows.filter((row) => row.withinWindow === true).length,
    outsideWindow: rows.filter((row) => row.withinWindow === false).length,
    approximate: rows.filter((row) => row.approximate).length,
    precise: rows.filter((row) => !row.approximate).length,
    workers: new Set(rows.map((row) => row.workerId)).size,
    firstAt: rows[0]?.submittedAt ?? null,
    lastAt: rows[rows.length - 1]?.submittedAt ?? null,
  };

  return {
    scope,
    employee: {
      id: employee.id,
      fullName: employee.fullName,
      username: employee.username,
    },
    rangeLabel,
    generatedAt,
    generatedBy,
    rows,
    summary,
  };
}

/* -------------------------------------------------------------------------- */
/*                                Formateadores                              */
/* -------------------------------------------------------------------------- */

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function parseDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Fecha y hora local legible: DD/MM/AAAA HH:mm:ss (o «—» si no hay dato). */
export function formatReportDateTime(iso: string | null | undefined): string {
  const date = parseDate(iso);
  if (!date) return '—';
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

function formatIso(iso: string | null | undefined): string {
  const date = parseDate(iso);
  return date ? date.toISOString() : '';
}

function formatAccuracyText(accuracyM: number | null): string {
  if (accuracyM === null || !Number.isFinite(accuracyM)) return 'Sin dato';
  return `±${Math.round(accuracyM)} m`;
}

function sourceLabel(row: HistoryReportRow): string {
  return row.requested ? 'Solicitud' : 'Manual';
}

/* -------------------------------------------------------------------------- */
/*                                    CSV                                     */
/* -------------------------------------------------------------------------- */

/** Neutraliza prefijos de fórmulas de Excel (=, +, -, @, tab, CR) en texto libre. */
export function sanitizeCsvFormula(text: string): string {
  if (!text) return text;
  // Permite coordenadas o números negativos puros (ej. -73,112543 o -12.5).
  if (/^-\d+([.,]\d+)?$/.test(text.trim())) return text;
  if (/^[=+\-@\t\r]/.test(text)) return `'${text}`;
  return text;
}

function csvCell(value: string): string {
  const safe = sanitizeCsvFormula(value);
  const needsQuotes = /[";\r\n]/.test(safe);
  const escaped = safe.replace(/"/g, '""');
  return needsQuotes ? `"${escaped}"` : escaped;
}

function csvDecimal(value: number, digits: number): string {
  return value.toFixed(digits).replace('.', ',');
}

/**
 * CSV pensado para abrir en Excel en español: separador «;», decimales con
 * coma y BOM UTF-8 para que la ñ y las tildes se vean bien.
 */
export function buildHistoryCsv(report: HistoryReport): string {
  const header = [
    'N°',
    'Trabajador',
    'Usuario',
    'Enviado (fecha y hora)',
    'Enviado (ISO)',
    'GPS capturado (fecha y hora)',
    'GPS capturado (ISO)',
    'Latitud',
    'Longitud',
    'Precisión (± m)',
    'Tipo de ubicación',
    'Origen',
    'Solicitada por',
    'Solicitada el',
    'Límite de respuesta',
    'Plazo asignado (min)',
    'Dentro del plazo',
    'Respondida en (min)',
    'Nota del trabajador',
    'Nota de la solicitud',
    'Enlace al mapa',
    'ID del envío',
  ];

  const lines = [header.map(csvCell).join(';')];

  for (const row of report.rows) {
    lines.push(
      [
        String(row.index),
        row.workerName,
        row.workerUsername ? `@${row.workerUsername}` : '',
        formatReportDateTime(row.submittedAt),
        formatIso(row.submittedAt),
        row.capturedAt ? formatReportDateTime(row.capturedAt) : '',
        formatIso(row.capturedAt),
        csvDecimal(row.latitude, 6),
        csvDecimal(row.longitude, 6),
        row.accuracyM === null ? '' : String(Math.round(row.accuracyM)),
        row.approximate ? 'Aproximada' : 'Precisa',
        sourceLabel(row),
        row.requestedByName ?? '',
        row.requestedAt ? formatReportDateTime(row.requestedAt) : '',
        row.dueAt ? formatReportDateTime(row.dueAt) : '',
        row.assignedMinutes === null ? '' : String(row.assignedMinutes),
        row.requested
          ? row.withinWindow === true
            ? 'Sí'
            : row.withinWindow === false
              ? 'No'
              : 'Sin dato'
          : 'No aplica',
        row.responseMinutes === null ? '' : String(row.responseMinutes),
        row.workerNote ?? '',
        row.requestNote ?? '',
        row.mapsUrl,
        row.id,
      ]
        .map((cell) => csvCell(cell))
        .join(';'),
    );
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/* -------------------------------------------------------------------------- */
/*                                    HTML                                    */
/* -------------------------------------------------------------------------- */

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeHtmlNullable(value: string | null): string {
  return value ? escapeHtml(value) : '';
}

/** HTML listo para imprimir/convertir a PDF (A4 horizontal, sin fotografías). */
export function buildHistoryHtml(report: HistoryReport): string {
  const { employee, summary } = report;
  const isTeam = report.scope === 'team';
  const generatedBy = report.generatedBy ? ` · Generado por ${escapeHtml(report.generatedBy)}` : '';
  const dataRange =
    summary.firstAt && summary.lastAt
      ? `${formatReportDateTime(summary.firstAt)} — ${formatReportDateTime(summary.lastAt)}`
      : 'Sin envíos registrados';
  const range = report.rangeLabel
    ? `${escapeHtml(report.rangeLabel)} · ${dataRange}`
    : dataRange;
  const heading = isTeam ? 'Historial de ubicaciones del equipo' : 'Historial de ubicaciones';
  const subtitle = isTeam
    ? `${summary.workers} trabajador${summary.workers === 1 ? '' : 'es'} con envíos`
    : `${escapeHtml(employee.fullName)} <span>@${escapeHtml(employee.username)}</span>`;

  const tableRows =
    report.rows.length === 0
      ? `<tr><td colspan="7" class="empty">${isTeam ? 'El equipo aún no tiene envíos de ubicación registrados en este periodo.' : 'Este trabajador aún no tiene envíos de ubicación registrados.'}</td></tr>`
      : report.rows
          .map((row) => {
            const windowBadge = !row.requested
              ? `<span class="muted">No aplica</span>`
              : row.withinWindow === true
                ? `<span class="pill ok">Dentro del plazo</span>`
                : row.withinWindow === false
                  ? `<span class="pill late">Fuera del plazo</span>`
                  : `<span class="muted">Sin plazo registrado</span>`;

            const requestCell = row.requested
              ? [
                  `<div class="strong">${escapeHtml(row.requestedByName ?? 'Administrador')}</div>`,
                  `<div class="sub">Pedida: ${formatReportDateTime(row.requestedAt)}</div>`,
                  `<div class="sub">Límite: ${formatReportDateTime(row.dueAt)}</div>`,
                  row.responseMinutes !== null
                    ? `<div class="sub">Respuesta en ${row.responseMinutes} min${
                        row.assignedMinutes !== null ? ` (plazo ${row.assignedMinutes} min)` : ''
                      }</div>`
                    : '',
                  `<div class="plazo">${windowBadge}</div>`,
                ]
                  .filter(Boolean)
                  .join('')
              : `<div class="muted">No solicitada</div><div class="plazo">${windowBadge}</div>`;

            const notes = [
              row.workerNote
                ? `<div><span class="note-tag">Trabajador:</span> ${escapeHtml(row.workerNote)}</div>`
                : '',
              row.requestNote
                ? `<div><span class="note-tag">Solicitud:</span> ${escapeHtml(row.requestNote)}</div>`
                : '',
            ]
              .filter(Boolean)
              .join('');

            const workerBlock = isTeam
              ? `<div class="strong">${escapeHtml(row.workerName)}</div><div class="sub">${row.workerUsername ? `@${escapeHtml(row.workerUsername)}` : 'Sin usuario'}</div>`
              : '';

            return `<tr>
  <td class="num">${row.index}</td>
  <td>
    ${workerBlock}
    <div class="strong">${formatReportDateTime(row.submittedAt)}</div>
    <div class="sub">GPS: ${row.capturedAt ? formatReportDateTime(row.capturedAt) : '—'}</div>
  </td>
  <td>
    <div class="mono">${row.latitude.toFixed(6)}, ${row.longitude.toFixed(6)}</div>
    <div class="sub"><a href="${escapeHtml(row.mapsUrl)}">Abrir en mapa</a></div>
  </td>
  <td>
    <div class="mono">${formatAccuracyText(row.accuracyM)}</div>
    <div>${row.approximate ? '<span class="pill warn">Aproximada</span>' : '<span class="pill ok">Precisa</span>'}</div>
  </td>
  <td>
    <div class="strong">${sourceLabel(row)}</div>
    <div class="sub">${row.requested ? 'Con solicitud' : 'Envío espontáneo'}</div>
  </td>
  <td>${requestCell}</td>
  <td>${notes || '<span class="muted">—</span>'}</td>
</tr>`;
          })
          .join('\n');

  const stat = (label: string, value: string | number, tone = '') =>
    `<div class="stat ${tone}"><div class="stat-value">${value}</div><div class="stat-label">${label}</div></div>`;

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>GeoTrack · ${isTeam ? 'Historial del equipo' : `Historial de ${escapeHtml(employee.fullName)}`}</title>
<style>
  @page { size: A4 landscape; margin: 10mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
    color: #0f172a;
    font-size: 9.5px;
    line-height: 1.35;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 16px;
    padding-bottom: 9px;
    border-bottom: 2px solid #10b981;
    margin-bottom: 10px;
  }
  .brand { font-size: 8px; font-weight: 800; letter-spacing: 1.4px; text-transform: uppercase; color: #059669; }
  h1 { margin: 2px 0 0; font-size: 20px; letter-spacing: -0.4px; color: #0f172a; }
  .worker { margin-top: 2px; font-size: 12px; font-weight: 700; color: #1e293b; }
  .worker span { color: #64748b; font-weight: 500; }
  .meta { text-align: right; color: #475569; font-size: 9px; line-height: 1.5; }
  .stats { display: flex; gap: 7px; margin-bottom: 10px; }
  .stat {
    flex: 1;
    border: 1px solid #e2e8f0;
    border-radius: 7px;
    padding: 6px 8px;
    background: #f8fafc;
  }
  .stat-value { font-size: 15px; font-weight: 800; color: #0f172a; }
  .stat-label { font-size: 7.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #64748b; margin-top: 1px; }
  .stat.ok .stat-value { color: #047857; }
  .stat.warn .stat-value { color: #b45309; }
  .stat.info .stat-value { color: #1d4ed8; }
  .range {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-size: 9px;
    color: #475569;
    margin-bottom: 8px;
    padding: 5px 8px;
    border-radius: 6px;
    background: #f1f5f9;
  }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  th {
    background: #0f172a;
    color: #f8fafc;
    text-align: left;
    font-size: 8px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    padding: 6px 6px;
  }
  th:first-child { border-top-left-radius: 6px; border-bottom-left-radius: 6px; }
  th:last-child { border-top-right-radius: 6px; border-bottom-right-radius: 6px; }
  td {
    padding: 6px 6px;
    border-bottom: 1px solid #e2e8f0;
    vertical-align: top;
  }
  tbody tr:nth-child(even) td { background: #f8fafc; }
  .num { font-weight: 800; color: #475569; width: 26px; }
  .strong { font-weight: 700; color: #0f172a; }
  .sub { color: #64748b; font-size: 8.5px; margin-top: 1px; }
  .mono { font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: 8.8px; font-variant-numeric: tabular-nums; }
  .muted { color: #94a3b8; }
  .plazo { margin-top: 3px; }
  .pill {
    display: inline-block;
    padding: 1px 6px;
    border-radius: 999px;
    font-size: 7.8px;
    font-weight: 700;
    white-space: nowrap;
  }
  .pill.ok { background: #d1fae5; color: #047857; }
  .pill.late { background: #fee2e2; color: #b91c1c; }
  .pill.warn { background: #fef3c7; color: #b45309; }
  .note-tag { font-weight: 700; color: #475569; }
  a { color: #047857; text-decoration: underline; }
  .empty { text-align: center; color: #64748b; padding: 26px 10px; font-size: 11px; }
  footer {
    margin-top: 10px;
    padding-top: 6px;
    border-top: 1px solid #e2e8f0;
    color: #64748b;
    font-size: 8px;
    display: flex;
    justify-content: space-between;
    gap: 12px;
  }
  .columns { table-layout: fixed; }
  .col-num { width: 3%; }
  .col-date { width: 13%; }
  .col-coords { width: 15%; }
  .col-acc { width: 9%; }
  .col-origin { width: 9%; }
  .col-request { width: 22%; }
  .col-notes { width: 29%; }
</style>
</head>
<body>
  <header>
    <div>
      <div class="brand">GeoTrack · Verificación de ubicaciones</div>
      <h1>${heading}</h1>
      <div class="worker">${subtitle}</div>
    </div>
    <div class="meta">
      <div>Generado el ${formatReportDateTime(report.generatedAt)}${generatedBy}</div>
      <div>${summary.total} envío${summary.total === 1 ? '' : 's'} · Sin fotografías</div>
    </div>
  </header>

  <section class="stats">
    ${stat('Envíos totales', summary.total, 'info')}
    ${stat('Solicitudes', summary.requested)}
    ${stat('Manuales', summary.spontaneous)}
    ${stat('Dentro del plazo', summary.withinWindow, 'ok')}
    ${stat('Fuera del plazo', summary.outsideWindow, summary.outsideWindow > 0 ? 'warn' : '')}
    ${stat('GPS aproximado', summary.approximate, summary.approximate > 0 ? 'warn' : '')}
  </section>

  <div class="range">
    <span><strong>Rango:</strong> ${range}</span>
    <span><strong>GPS:</strong> ${summary.precise} precisa${summary.precise === 1 ? '' : 's'} · ${summary.approximate} aproximada${summary.approximate === 1 ? '' : 's'}</span>
  </div>

  <table class="columns">
    <thead>
      <tr>
        <th class="col-num">#</th>
        <th class="col-date">Envío</th>
        <th class="col-coords">Coordenadas</th>
        <th class="col-acc">Precisión</th>
        <th class="col-origin">Origen</th>
        <th class="col-request">Solicitud y plazo</th>
        <th class="col-notes">Notas</th>
      </tr>
    </thead>
    <tbody>
      ${tableRows}
    </tbody>
  </table>

  <footer>
    <span>Documento generado por GeoTrack para control administrativo. No incluye las fotografías de evidencia.</span>
    <span>${escapeHtmlNullable(isTeam ? `@equipo · ${summary.workers} trabajador${summary.workers === 1 ? '' : 'es'}` : employee.username ? `@${employee.username}` : null)}</span>
  </footer>
</body>
</html>`;
}

/** Nombre de archivo seguro y descriptivo para guardar/compartir la exportación. */
export function reportFilename(report: HistoryReport, format: ExportFormat): string {
  const slug =
    report.scope === 'team'
      ? 'equipo'
      : usernameSlug(report.employee.username) || 'trabajador';
  const date = parseDate(report.generatedAt) ?? new Date();
  const stamp = `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  return `geotrack-historial-${slug}-${stamp}.${format}`;
}
