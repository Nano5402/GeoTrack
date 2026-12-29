import { haversineMeters } from './geo';
import type {
  LocationPoint,
  TrackingReason,
  TrackingStatus,
} from './types';

/**
 * Utilidades puras (sin APIs nativas) para limpiar, agrupar y resumir el
 * recorrido diario de cada trabajador. Se comparten entre la app del
 * trabajador, el panel de administración, el modo demo y las pruebas.
 */

/** Precisión máxima aceptada para trazar puntos de fondo en el mapa (metros). */
export const MAX_ROUTE_POINT_ACCURACY_M = 65;

/** Precisión de respaldo cuando todo el día solo tuvo lecturas de red/Wi-Fi. */
const FALLBACK_ROUTE_POINT_ACCURACY_M = 130;

/** Velocidad máxima verosímil en ciudad/carretera (45 m/s ≈ 162 km/h). */
const MAX_PLAUSIBLE_SPEED_MPS = 45;

/** Radio dentro del cual varias lecturas se consideran la misma parada/sitio. */
export const ROUTE_STAY_RADIUS_M = 35;

/** Distancia mínima entre dos puntos limpios consecutivos al empezar a moverse. */
const MIN_WAYPOINT_STEP_M = 22;

/**
 * Horario diario del recorrido (hora local del dispositivo):
 * de 7:30 a. m. a 4:45 p. m. Fuera de este horario no se registra trayecto ni
 * se muestran puntos de fondo en Recorridos; las fotos con su ubicación se
 * conservan siempre como evidencia.
 */
export const DAILY_ROUTE_START_MINUTE = 7 * 60 + 30;
export const DAILY_ROUTE_END_MINUTE = 16 * 60 + 45;
export const DAILY_ROUTE_WINDOW_LABEL = '7:30 a. m. – 4:45 p. m.';

const MONTHS_SHORT = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

const WEEKDAYS_SHORT = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

/** Clave local YYYY-MM-DD (el día del teléfono, no UTC). */
export function localDateKey(value: string | number | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function startOfLocalDay(value: string | number | Date): Date {
  const date = value instanceof Date ? value : new Date(value);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

export function endOfLocalDay(value: string | number | Date): Date {
  const start = startOfLocalDay(value);
  return new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1, 0, 0, 0, 0);
}

export function shiftLocalDay(value: string | number | Date, days: number): Date {
  const start = startOfLocalDay(value);
  return new Date(start.getFullYear(), start.getMonth(), start.getDate() + days, 0, 0, 0, 0);
}

/** Minutos transcurridos desde la medianoche local (0–1439). */
export function localMinuteOfDay(value: string | number | Date): number {
  const date = value instanceof Date ? value : new Date(value);
  return date.getHours() * 60 + date.getMinutes();
}

/** Indica si un instante cae dentro del horario del recorrido (07:30–16:45 locales). */
export function isWithinDailyRouteWindow(value: string | number | Date): boolean {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  const minute = localMinuteOfDay(date);
  return minute >= DAILY_ROUTE_START_MINUTE && minute <= DAILY_ROUTE_END_MINUTE;
}

/** Deja solo los puntos capturados dentro del horario diario del recorrido. */
export function filterDailyRouteWindow<T extends { capturedAt: string }>(points: T[]): T[] {
  return points.filter((point) => isWithinDailyRouteWindow(point.capturedAt));
}

/** «Hoy», «Ayer» o «jue 24 dic». */
export function formatDayLabel(value: string | number | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  const todayKey = localDateKey(new Date());
  const key = localDateKey(date);
  if (key === todayKey) return 'Hoy';
  const yesterday = shiftLocalDay(new Date(), -1);
  if (key === localDateKey(yesterday)) return 'Ayer';
  return `${WEEKDAYS_SHORT[date.getDay()]} ${date.getDate()} ${
    MONTHS_SHORT[date.getMonth()]
  }`;
}

/** «jueves 24 de diciembre» para encabezados. */
export function formatDayLong(value: string | number | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  const weekdaysLong = [
    'domingo',
    'lunes',
    'martes',
    'miércoles',
    'jueves',
    'viernes',
    'sábado',
  ];
  const monthsLong = [
    'enero',
    'febrero',
    'marzo',
    'abril',
    'mayo',
    'junio',
    'julio',
    'agosto',
    'septiembre',
    'octubre',
    'noviembre',
    'diciembre',
  ];
  return `${weekdaysLong[date.getDay()]} ${date.getDate()} de ${
    monthsLong[date.getMonth()]
  }`;
}

export type RouteStats = {
  pointCount: number;
  waypointCount: number;
  checkinCount: number;
  startAt: string | null;
  endAt: string | null;
  distanceMeters: number;
  durationMs: number;
};

/** Ordena los puntos por hora de captura. */
export function sortRoutePoints(points: LocationPoint[]): LocationPoint[] {
  return [...points].sort((a, b) => {
    const diff = new Date(a.capturedAt).getTime() - new Date(b.capturedAt).getTime();
    if (diff !== 0) return diff;
    return a.id.localeCompare(b.id);
  });
}

function isValidCoord(point: LocationPoint): boolean {
  return (
    Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude) &&
    point.latitude >= -90 &&
    point.latitude <= 90 &&
    point.longitude >= -180 &&
    point.longitude <= 180
  );
}

/**
 * Limpia una serie cruda de lecturas GPS para obtener el recorrido real:
 * 1. Descarta lecturas de red/antena imprecisas (> 65 m), conservando siempre
 *    los check-ins con foto. Si todo el día solo tuvo lecturas aproximadas,
 *    conserva un único punto representativo para ubicar a la persona sin
 *    dibujar rayones falsos.
 * 2. Elimina rebotes («ping-pong» hacia antenas o Wi-Fi y vuelta al sitio) y
 *    saltos con velocidades físicamente imposibles.
 * 3. Colapsa paradas estáticas: mientras el trabajador permanece en el mismo
 *    sitio (~35 m), consolida todas las lecturas en un único centroide limpio
 *    (0 líneas de deriva interior). Solo añade nuevos puntos cuando realmente
 *    se desplaza.
 */
export function cleanRoutePoints(points: LocationPoint[]): LocationPoint[] {
  const ordered = sortRoutePoints(points).filter(isValidCoord);
  if (ordered.length <= 1) return ordered;

  // 1) Filtro de precisión GPS.
  let accurate = ordered.filter(
    (point) =>
      point.source === 'checkin' ||
      (point.accuracyM !== null &&
        Number.isFinite(point.accuracyM) &&
        point.accuracyM > 0 &&
        point.accuracyM <= MAX_ROUTE_POINT_ACCURACY_M),
  );

  if (accurate.length === 0) {
    const medium = ordered.filter(
      (point) =>
        point.accuracyM !== null &&
        Number.isFinite(point.accuracyM) &&
        point.accuracyM > 0 &&
        point.accuracyM <= FALLBACK_ROUTE_POINT_ACCURACY_M,
    );
    if (medium.length > 0) {
      accurate = medium;
    } else {
      const best = [...ordered].sort(
        (a, b) => (a.accuracyM ?? 999_999) - (b.accuracyM ?? 999_999),
      )[0];
      return best ? [best] : [];
    }
  }

  // 2) Eliminación de picos / rebotes de antena (3 pasadas para picos dobles).
  let despiked = accurate;
  for (let pass = 0; pass < 3; pass += 1) {
    if (despiked.length < 3) break;
    const next: LocationPoint[] = [despiked[0]];
    for (let index = 1; index < despiked.length - 1; index += 1) {
      const prev = next[next.length - 1];
      const curr = despiked[index];
      const after = despiked[index + 1];
      if (curr.source === 'checkin') {
        next.push(curr);
        continue;
      }

      const dPrev = haversineMeters(prev, curr);
      const dNext = haversineMeters(curr, after);
      const dBridge = haversineMeters(prev, after);
      const dtPrevS = Math.max(
        1,
        (new Date(curr.capturedAt).getTime() - new Date(prev.capturedAt).getTime()) / 1000,
      );
      const dtBridgeS = Math.max(
        1,
        (new Date(after.capturedAt).getTime() - new Date(prev.capturedAt).getTime()) / 1000,
      );
      const speedPrev = dPrev / dtPrevS;
      const speedBridge = dBridge / dtBridgeS;

      const impossibleSpike =
        dPrev > 70 &&
        speedPrev > MAX_PLAUSIBLE_SPEED_MPS &&
        speedBridge < speedPrev * 0.65;
      const pingPongBounce =
        dPrev > 32 &&
        dNext > 32 &&
        dBridge < Math.max(36, Math.min(dPrev, dNext) * 0.45);

      if (impossibleSpike || pingPongBounce) {
        continue;
      }
      next.push(curr);
    }
    next.push(despiked[despiked.length - 1]);
    despiked = next;
  }

  // Si el último punto recién llegado es un salto imposible aislado, se ignora.
  if (despiked.length >= 2) {
    const prev = despiked[despiked.length - 2];
    const last = despiked[despiked.length - 1];
    if (last.source !== 'checkin') {
      const dLast = haversineMeters(prev, last);
      const dtLastS = Math.max(
        1,
        (new Date(last.capturedAt).getTime() - new Date(prev.capturedAt).getTime()) / 1000,
      );
      if (dLast > 120 && dLast / dtLastS > MAX_PLAUSIBLE_SPEED_MPS) {
        despiked = despiked.slice(0, -1);
      }
    }
  }

  // 3) Consolidación de paradas estáticas (cero líneas mientras sigue en el sitio).
  type StayCluster = {
    representative: LocationPoint;
    sumLat: number;
    sumLng: number;
    weightSum: number;
    bestAcc: number;
    count: number;
  };

  const consolidated: LocationPoint[] = [];
  let cluster: StayCluster | null = null;

  const clusterCentroid = (c: StayCluster) => ({
    latitude: c.sumLat / c.weightSum,
    longitude: c.sumLng / c.weightSum,
  });

  const flushCluster = () => {
    if (!cluster) return;
    const center = clusterCentroid(cluster);
    consolidated.push({
      ...cluster.representative,
      latitude: Number(center.latitude.toFixed(6)),
      longitude: Number(center.longitude.toFixed(6)),
      accuracyM: cluster.bestAcc,
    });
    cluster = null;
  };

  for (let index = 0; index < despiked.length; index += 1) {
    const point = despiked[index];
    if (point.source === 'checkin') {
      if (cluster) {
        const center = clusterCentroid(cluster);
        if (haversineMeters(center, point) <= ROUTE_STAY_RADIUS_M * 1.25) {
          // La foto ocurrió en el mismo sitio de la parada: usamos la foto como ancla.
          cluster = null;
        } else {
          flushCluster();
        }
      }
      consolidated.push(point);
      continue;
    }

    const acc =
      point.accuracyM && Number.isFinite(point.accuracyM) && point.accuracyM > 0
        ? point.accuracyM
        : 25;
    const weight = 1 / Math.max(acc, 6) ** 2;

    if (!cluster) {
      cluster = {
        representative: point,
        sumLat: point.latitude * weight,
        sumLng: point.longitude * weight,
        weightSum: weight,
        bestAcc: acc,
        count: 1,
      };
      continue;
    }

    const center = clusterCentroid(cluster);
    const dist = haversineMeters(center, point);
    const stayRadius = Math.max(ROUTE_STAY_RADIUS_M, Math.min(52, acc * 0.88));

    if (dist <= stayRadius) {
      cluster.sumLat += point.latitude * weight;
      cluster.sumLng += point.longitude * weight;
      cluster.weightSum += weight;
      if (acc < cluster.bestAcc) cluster.bestAcc = acc;
      cluster.count += 1;
      continue;
    }

    // Si lleva rato quieto y una sola lectura deriva ~40-65 m pero la siguiente
    // vuelve dentro de la parada, es deriva GPS interior y no movimiento real.
    const nextPoint = despiked[index + 1];
    if (
      cluster.count >= 2 &&
      dist <= stayRadius * 1.75 &&
      nextPoint &&
      haversineMeters(center, nextPoint) <= stayRadius
    ) {
      continue;
    }

    flushCluster();
    cluster = {
      representative: point,
      sumLat: point.latitude * weight,
      sumLng: point.longitude * weight,
      weightSum: weight,
      bestAcc: acc,
      count: 1,
    };
  }
  flushCluster();

  // 4) Fusión final de micro-pasos consecutivos (< 22 m) y eliminación de
  // retrocesos cortos causados por puntos con precisión moderada (30–65 m)
  // mientras la persona avanza en una dirección clara.
  if (consolidated.length <= 1) return consolidated;
  const merged: LocationPoint[] = [consolidated[0]];
  for (let index = 1; index < consolidated.length; index += 1) {
    const prev = merged[merged.length - 1];
    const curr = consolidated[index];
    if (curr.source === 'checkin') {
      if (prev.source !== 'checkin' && haversineMeters(prev, curr) < MIN_WAYPOINT_STEP_M) {
        merged[merged.length - 1] = curr;
      } else {
        merged.push(curr);
      }
      continue;
    }
    if (haversineMeters(prev, curr) < MIN_WAYPOINT_STEP_M) {
      if (prev.source !== 'checkin') {
        const prevAcc = prev.accuracyM ?? 30;
        const currAcc = curr.accuracyM ?? 30;
        if (currAcc < prevAcc) {
          merged[merged.length - 1] = {
            ...prev,
            latitude: curr.latitude,
            longitude: curr.longitude,
            accuracyM: currAcc,
          };
        }
      }
      continue;
    }
    merged.push(curr);
  }

  // 5) Supresión de ganchos/zig-zags laterales o hacia atrás cuando el punto
  // intermedio cae dentro del margen de error combinado de GPS y el siguiente
  // punto continúa el avance.
  let smoothed = merged;
  for (let pass = 0; pass < 2; pass += 1) {
    if (smoothed.length < 3) break;
    const nextList: LocationPoint[] = [smoothed[0]];
    for (let index = 1; index < smoothed.length - 1; index += 1) {
      const a = nextList[nextList.length - 1];
      const b = smoothed[index];
      const c = smoothed[index + 1];
      if (b.source === 'checkin') {
        nextList.push(b);
        continue;
      }
      const dAB = haversineMeters(a, b);
      const dBC = haversineMeters(b, c);
      const dAC = haversineMeters(a, c);
      const cosLat = Math.cos(((a.latitude + c.latitude) * 0.5 * Math.PI) / 180);
      const v1x = (b.longitude - a.longitude) * cosLat;
      const v1y = b.latitude - a.latitude;
      const v2x = (c.longitude - b.longitude) * cosLat;
      const v2y = c.latitude - b.latitude;
      const n1 = Math.hypot(v1x, v1y);
      const n2 = Math.hypot(v2x, v2y);
      const cosTurn = n1 > 1e-7 && n2 > 1e-7 ? (v1x * v2x + v1y * v2y) / (n1 * n2) : 1;
      const errorBudgetM = Math.max(48, ((a.accuracyM ?? 25) + (b.accuracyM ?? 35)) * 0.85);

      // Si A->B o B->C es corto (dentro del error GPS) y hace un quiebre hacia
      // atrás (cosTurn < -0.15) mientras A->C avanza más limpio, B era deriva.
      if (
        cosTurn < -0.15 &&
        Math.min(dAB, dBC) <= errorBudgetM &&
        dAC >= Math.max(dAB, dBC) * 0.72
      ) {
        continue;
      }
      nextList.push(b);
    }
    nextList.push(smoothed[smoothed.length - 1]);
    smoothed = nextList;
  }

  return smoothed;
}

export function computeRouteStats(
  points: LocationPoint[],
  options?: {
    cleaned?: LocationPoint[];
    snappedDistanceMeters?: number | null;
  },
): RouteStats {
  const ordered = sortRoutePoints(points);
  const cleaned = options?.cleaned ?? cleanRoutePoints(ordered);

  let cleanDistance = 0;
  for (let index = 1; index < cleaned.length; index += 1) {
    const previous = cleaned[index - 1];
    const current = cleaned[index];
    const segment = haversineMeters(
      { latitude: previous.latitude, longitude: previous.longitude },
      { latitude: current.latitude, longitude: current.longitude },
    );
    if (Number.isFinite(segment) && segment < 200_000) {
      cleanDistance += segment;
    }
  }

  const distanceMeters =
    cleaned.length < 2
      ? 0
      : options?.snappedDistanceMeters !== null &&
          options?.snappedDistanceMeters !== undefined &&
          Number.isFinite(options.snappedDistanceMeters) &&
          options.snappedDistanceMeters > 0
        ? options.snappedDistanceMeters
        : cleanDistance;

  const startAt = ordered[0]?.capturedAt ?? null;
  const endAt = ordered[ordered.length - 1]?.capturedAt ?? null;
  const durationMs =
    startAt && endAt
      ? Math.max(0, new Date(endAt).getTime() - new Date(startAt).getTime())
      : 0;

  return {
    pointCount: ordered.length,
    waypointCount: cleaned.length,
    checkinCount: ordered.filter((point) => point.source === 'checkin').length,
    startAt,
    endAt,
    distanceMeters,
    durationMs,
  };
}

/** «450 m» o «2,4 km» con coma decimal española. */
export function formatDistance(meters: number | null | undefined): string {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) {
    return '—';
  }
  if (meters < 10) return '0 m';
  if (meters < 1000) return `${Math.round(meters)} m`;
  const km = meters / 1000;
  return `${km.toFixed(km >= 10 ? 0 : 1).replace('.', ',')} km`;
}

/** «35 min» o «2 h 15 min». */
export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms <= 0) {
    return '—';
  }
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

export function trackingReasonLabel(reason: TrackingReason | string | null | undefined): string {
  switch (reason) {
    case 'active':
      return 'Rastreando recorrido';
    case 'no_background_permission':
      return 'Rastreo inactivo: falta permiso de segundo plano';
    case 'no_location_permission':
      return 'Rastreo inactivo: falta permiso de ubicación';
    case 'location_services_off':
      return 'Rastreo inactivo: la ubicación del teléfono está desactivada';
    case 'not_tracking':
      return 'Rastreo inactivo: el recorrido no se ha iniciado';
    case 'unsupported':
      return 'Rastreo no disponible en este dispositivo';
    case 'error':
      return 'Rastreo inactivo: revisa los permisos del teléfono';
    default:
      return 'Rastreo inactivo';
  }
}

/** Explicación y paso recomendado para el trabajador. */
export function trackingReasonHint(reason: TrackingReason | string | null | undefined): string {
  switch (reason) {
    case 'no_background_permission':
      return 'Se abrirán los ajustes de ubicación del teléfono. Elige «Permitir todo el tiempo» para que GeoTrack registre tu recorrido aunque la app esté cerrada o en segundo plano.';
    case 'no_location_permission':
      return 'Concede el permiso de ubicación para que GeoTrack pueda capturar tu recorrido diario.';
    case 'location_services_off':
      return 'Activa la ubicación (GPS) en los ajustes del teléfono para reanudar el rastreo.';
    case 'not_tracking':
      return 'Toca «Activar rastreo» y acepta una sola vez la ubicación «Todo el tiempo». Después el recorrido se registra solo cada día.';
    case 'unsupported':
      return 'El rastreo continuo en segundo plano está disponible en la app Android o iOS. En la web puedes consultar el recorrido, pero no registrar puntos de fondo.';
    case 'error':
      return 'No se pudo iniciar el rastreo. Revisa los permisos de ubicación y notificaciones en los ajustes del teléfono y vuelve a intentarlo.';
    case 'active':
    default:
      return 'Tu recorrido se registra en segundo plano de 7:30 a. m. a 4:45 p. m. (hora local), mientras te desplazas, incluso si cierras la app. Recibirás un recordatorio diario a las 7:30 a. m.';
  }
}

export function trackingReasonTone(
  reason: TrackingReason | string | null | undefined,
): 'success' | 'warning' | 'danger' | 'neutral' {
  switch (reason) {
    case 'active':
      return 'success';
    case 'no_background_permission':
    case 'no_location_permission':
    case 'location_services_off':
      return 'warning';
    case 'error':
      return 'danger';
    default:
      return 'neutral';
  }
}

/** Texto corto que ve el administrador para el estado de rastreo de una persona. */
export function trackingStatusLabel(status?: TrackingStatus | null): string {
  if (!status) return 'Rastreo sin activar';
  if (status.active) return 'Rastreando recorrido';
  return trackingReasonLabel(status.reason);
}

export function trackingStatusTone(
  status?: TrackingStatus | null,
): 'success' | 'warning' | 'danger' | 'neutral' {
  if (!status) return 'neutral';
  if (status.active) return 'success';
  return trackingReasonTone(status.reason);
}
