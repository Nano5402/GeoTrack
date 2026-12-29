import {
  DAILY_ROUTE_END_MINUTE,
  DAILY_ROUTE_START_MINUTE,
  DAILY_ROUTE_WINDOW_LABEL,
  formatDayLong,
  localDateKey,
  localMinuteOfDay,
} from './routes';
import type { Checkin, TrackingStatus, WorkerTrackingState } from './types';
import { formatTime, isPastDue, isToday } from './geo';

/**
 * Utilidades puras para la jornada diaria del trabajador:
 * - Estado claro de «en horario» / «fuera de horario».
 * - Resumen del día (envíos, recorrido, pendientes).
 * - Plan de recordatorios inteligentes (7:30, rastreo inactivo, pre-cierre y
 *   resumen del día), sin APIs nativas para poder probarlo en web.
 */

/** 7:45 a. m.: si el rastreo sigue inactivo, se avisa al trabajador. */
export const INACTIVE_TRACKING_REMINDER_MINUTE = 7 * 60 + 45;
/** 4:30 p. m.: aviso amable antes del cierre del recorrido (4:45 p. m.). */
export const PRE_CLOSE_REMINDER_MINUTE = 16 * 60 + 30;
/** 5:00 p. m.: resumen del día al terminar la jornada. */
export const DAY_SUMMARY_REMINDER_MINUTE = 17 * 60;

export type WorkdayPhase = 'before' | 'open' | 'closing' | 'closed';

export type WorkdayStatus = {
  phase: WorkdayPhase;
  inWindow: boolean;
  label: string;
  detail: string;
  tone: 'neutral' | 'success' | 'warning' | 'info';
  /** Minutos hasta la apertura (si aún no abre) o hasta el cierre. */
  minutesToOpen: number | null;
  minutesToClose: number | null;
  active: boolean;
  /** true cuando el rastreo lleva inactivo y ya pasó el aviso de las 7:45. */
  inactiveAfterReminder: boolean;
};

function formatWait(minutes: number): string {
  const safe = Math.max(1, Math.round(minutes));
  if (safe < 60) return `${safe} min`;
  const hours = Math.floor(safe / 60);
  const rest = safe % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/**
 * Estado legible de la jornada laboral según la hora local del dispositivo.
 * La ventana de recorrido es inclusiva de 7:30 a. m. a 4:45 p. m.
 */
export function getWorkdayStatus(
  now: Date | string | number = new Date(),
  options?: { active?: boolean },
): WorkdayStatus {
  const date = now instanceof Date ? now : new Date(now);
  const minute = localMinuteOfDay(date);
  const active = Boolean(options?.active);

  if (minute < DAILY_ROUTE_START_MINUTE) {
    const minutesToOpen = DAILY_ROUTE_START_MINUTE - minute;
    return {
      phase: 'before',
      inWindow: false,
      label: 'Fuera de horario',
      detail: active
        ? `El rastreo está listo y empezará a registrar tu recorrido a las 7:30 a. m. (${DAILY_ROUTE_WINDOW_LABEL}, hora local); faltan ${formatWait(minutesToOpen)}.`
        : `El recorrido se registra de ${DAILY_ROUTE_WINDOW_LABEL} (hora local). Abre a las 7:30 a. m.; faltan ${formatWait(minutesToOpen)}.`,
      tone: 'info',
      minutesToOpen,
      minutesToClose: DAILY_ROUTE_END_MINUTE - minute,
      active,
      inactiveAfterReminder: false,
    };
  }

  if (minute > DAILY_ROUTE_END_MINUTE) {
    return {
      phase: 'closed',
      inWindow: false,
      label: 'Fuera de horario · jornada finalizada',
      detail: `El recorrido terminó a las 4:45 p. m. Las fotos que envíes fuera de horario se guardan como evidencia, pero no suman al trayecto del día.`,
      tone: 'neutral',
      minutesToOpen: null,
      minutesToClose: 0,
      active,
      inactiveAfterReminder: false,
    };
  }

  const minutesToClose = DAILY_ROUTE_END_MINUTE - minute;
  if (minute >= PRE_CLOSE_REMINDER_MINUTE) {
    return {
      phase: 'closing',
      inWindow: true,
      label: 'Cierre próximo',
      detail: active
        ? `Quedan ${formatWait(minutesToClose)} de recorrido. El rastreo seguirá activo hasta las 4:45 p. m.`
        : `Quedan ${formatWait(minutesToClose)} de recorrido y el rastreo está inactivo. Actívalo para registrar el tramo restante.`,
      tone: 'warning',
      minutesToOpen: 0,
      minutesToClose,
      active,
      inactiveAfterReminder: !active && minute >= INACTIVE_TRACKING_REMINDER_MINUTE,
    };
  }

  return {
    phase: 'open',
    inWindow: true,
    label: active ? 'En horario · rastreo activo' : 'En horario · rastreo inactivo',
    detail: active
      ? `Recorrido en curso hasta las 4:45 p. m. (${formatWait(minutesToClose)} restantes).`
      : 'Estás en horario de recorrido, pero el rastreo no está activo. Toca «Activar rastreo» para registrar tu trayecto.',
    tone: active ? 'success' : 'warning',
    minutesToOpen: 0,
    minutesToClose,
    active,
    inactiveAfterReminder: !active && minute >= INACTIVE_TRACKING_REMINDER_MINUTE,
  };
}

/** Resumen compacto del día para mostrar en Inicio al trabajador. */
export type WorkerDaySummary = {
  dateLabel: string;
  checkinsToday: number;
  requestedToday: number;
  photosInWindow: number;
  lastCheckinAt: string | null;
  lastCheckinTime: string | null;
  pendingRequests: number;
  overdueRequests: number;
  trackingActive: boolean;
  pendingPoints: number;
  lastPointAt: string | null;
  workday: WorkdayStatus;
  closingSoon: boolean;
  routeWindowLabel: string;
};

export function buildWorkerDaySummary({
  checkins,
  requests,
  tracking,
  now = new Date(),
}: {
  checkins: Checkin[];
  requests: {
    status: string;
    dueAt: string;
    employeeId?: string;
    createdAt?: string;
  }[];
  tracking: WorkerTrackingState;
  now?: Date;
}): WorkerDaySummary {
  const todayCheckins = checkins
    .filter((checkin) => isToday(checkin.createdAt))
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  const requestedToday = todayCheckins.filter(
    (checkin) => checkin.source === 'request' || Boolean(checkin.requestId),
  ).length;
  const photosInWindow = todayCheckins.filter((checkin) => {
    const captured = checkin.locationCapturedAt ?? checkin.createdAt;
    const date = new Date(captured);
    const minute = localMinuteOfDay(date);
    return (
      localDateKey(date) === localDateKey(now) &&
      minute >= DAILY_ROUTE_START_MINUTE &&
      minute <= DAILY_ROUTE_END_MINUTE
    );
  }).length;
  const pending = requests.filter((request) => request.status === 'pending');
  const overdue = pending.filter((request) => isPastDue(request.dueAt));
  const workday = getWorkdayStatus(now, { active: tracking.active });
  const last = todayCheckins[0] ?? null;

  return {
    dateLabel: formatDayLong(now),
    checkinsToday: todayCheckins.length,
    requestedToday,
    photosInWindow,
    lastCheckinAt: last?.createdAt ?? null,
    lastCheckinTime: last ? formatTime(last.createdAt) : null,
    pendingRequests: pending.length,
    overdueRequests: overdue.length,
    trackingActive: tracking.active,
    pendingPoints: tracking.pendingPoints,
    lastPointAt: tracking.lastPointAt,
    workday,
    closingSoon: workday.phase === 'closing',
    routeWindowLabel: DAILY_ROUTE_WINDOW_LABEL,
  };
}

/* -------------------------------------------------------------------------- */
/*                      Plan de recordatorios inteligentes                    */
/* -------------------------------------------------------------------------- */

export type SmartReminderKind = 'inactive' | 'closing' | 'summary';

export type SmartReminderPlan = {
  /** Programa el recordatorio de rastreo inactivo de hoy a las 7:45. */
  scheduleInactive: boolean;
  /** Cancela el recordatorio de inactivo de hoy (ya activó el rastreo). */
  cancelInactive: boolean;
  /** Muestra ahora el recordatorio de inactivo (una sola vez al día). */
  notifyInactiveNow: boolean;
  /** Debe existir el aviso diario de pre-cierre (4:30 p. m.). */
  ensureClosingDaily: boolean;
  /** Debe existir el aviso diario de resumen del día (5:00 p. m.). */
  ensureSummaryDaily: boolean;
};

/**
 * Decide qué recordatorios inteligentes corresponden según la hora local y el
 * estado del rastreo. El aviso de inactivo solo se programa si el rastreo no
 * está activo y aún no son las 7:45; si el trabajador activa el rastreo antes,
 * se cancela. Si abre la app después de las 7:45 con el rastreo inactivo, se
 * muestra un aviso inmediato una única vez al día.
 */
export function buildSmartReminderPlan(
  now: Date | string | number,
  options: { trackingActive: boolean; inactiveNotifiedToday?: boolean },
): SmartReminderPlan {
  const date = now instanceof Date ? now : new Date(now);
  const minute = localMinuteOfDay(date);
  const active = options.trackingActive;
  const notified = Boolean(options.inactiveNotifiedToday);

  const inWindow =
    minute >= DAILY_ROUTE_START_MINUTE && minute <= DAILY_ROUTE_END_MINUTE;
  const beforeInactiveTime = minute < INACTIVE_TRACKING_REMINDER_MINUTE;
  const notifyWindow = minute >= INACTIVE_TRACKING_REMINDER_MINUTE && inWindow;

  return {
    scheduleInactive: !active && beforeInactiveTime,
    cancelInactive: active || minute >= INACTIVE_TRACKING_REMINDER_MINUTE,
    notifyInactiveNow: !active && !notified && notifyWindow,
    ensureClosingDaily: true,
    ensureSummaryDaily: true,
  };
}

/** Textos de los recordatorios inteligentes del trabajador. */
export const SMART_REMINDER_COPY: Record<
  SmartReminderKind,
  { title: string; body: string }
> = {
  inactive: {
    title: 'Tu recorrido sigue inactivo',
    body: 'Abre GeoTrack y toca «Activar rastreo» para registrar tu recorrido de hoy. Sin el permiso «Todo el tiempo» no se guarda tu trayecto.',
  },
  closing: {
    title: 'Quedan 15 minutos de recorrido',
    body: 'Tu recorrido diario cierra a las 4:45 p. m. Revisa que el rastreo siga activo y responde las solicitudes pendientes.',
  },
  summary: {
    title: 'Jornada finalizada',
    body: 'El horario de recorrido terminó. Abre GeoTrack para ver el resumen de tu día: envíos, rastreo y pendientes.',
  },
};

/** Etiqueta corta para el estado de rastreo reportado por el teléfono. */
export function trackingStatusWorkdayDetail(
  status: TrackingStatus | null | undefined,
  now: Date = new Date(),
): string {
  const workday = getWorkdayStatus(now, { active: status?.active });
  if (!workday.inWindow) return workday.label;
  if (status?.active) {
    return `En horario (${DAILY_ROUTE_WINDOW_LABEL}) · rastreando`;
  }
  return 'En horario · rastreo inactivo';
}
