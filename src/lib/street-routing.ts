import { Platform } from 'react-native';

import { haversineMeters } from './geo';
import type { LatLng, LocationPoint } from './types';

/**
 * Ajusta los waypoints limpios del trabajador a la red vial real de
 * OpenStreetMap para que el trazo siga las calles y esquinas como en Uber o
 * Rappi, sin atravesar manzanas en diagonal ni inventar vueltas de manzana por
 * sentidos viales.
 *
 * - Si un tramo cruza un parque/terreno sin calle (desvío excesivo) o no hay
 *   red, ese tramo cae limpiamente al segmento directo entre los dos puntos.
 * - Cachea cada tramo en memoria para que las actualizaciones en tiempo real
 *   solo consulten el último tramo nuevo.
 */

const CUSTOM_OSRM_BASE = process.env.EXPO_PUBLIC_OSRM_BASE_URL?.trim()?.replace(
  /\/+$/,
  '',
);
const OSM_FOOT_ROUTE_BASE =
  CUSTOM_OSRM_BASE ||
  'https://routing.openstreetmap.de/routed-foot/route/v1/foot';
const OSRM_FALLBACK_BASE =
  'https://router.project-osrm.org/route/v1/driving';

const CHUNK_WAYPOINTS = 8;
const MAX_WAYPOINTS_FOR_ROUTING = 72;
const SIMPLIFY_TOLERANCE_M = 9;
const REQUEST_TIMEOUT_MS = 4500;
const MAX_CONCURRENT_REQUESTS = 3;
const CIRCUIT_COOLDOWN_MS = 90_000;
const MAX_LEG_CACHE_SIZE = 5000;
/** Longitud máxima (m) de una espiga de calle lateral para recortarla en la esquina. */
const MAX_SPUR_METERS = 85;

/**
 * Recorta las «espigas» (entradas y salidas en U de 180° por calles laterales)
 * que se forman cuando un punto GPS con ±20–45 m de error cae proyectado unos
 * metros dentro de una bocacalle perpendicular a la avenida principal.
 */
export function prunePolylineSpurs(
  input: LatLng[],
  protectedPoints: LatLng[] = [],
): LatLng[] {
  if (input.length < 3) return input;

  const isProtected = (pt: LatLng): boolean =>
    protectedPoints.some((anchor) => haversineMeters(pt, anchor) <= 10);

  let pts = input.slice();

  for (let pass = 0; pass < 8; pass += 1) {
    let changed = false;
    const out: LatLng[] = [];

    for (let i = 0; i < pts.length; i += 1) {
      const curr = pts[i];
      if (out.length > 0 && haversineMeters(out[out.length - 1], curr) < 1.2) {
        changed = true;
        continue;
      }
      out.push(curr);

      while (out.length >= 3) {
        const a = out[out.length - 3];
        const b = out[out.length - 2];
        const c = out[out.length - 1];
        if (isProtected(b)) break;

        const dAB = haversineMeters(a, b);
        const dBC = haversineMeters(b, c);
        if (Math.min(dAB, dBC) > MAX_SPUR_METERS) break;

        const cosLat = Math.cos(((a.latitude + c.latitude) * 0.5 * Math.PI) / 180);
        const v1x = (b.longitude - a.longitude) * cosLat;
        const v1y = b.latitude - a.latitude;
        const v2x = (c.longitude - b.longitude) * cosLat;
        const v2y = c.latitude - b.latitude;
        const n1 = Math.hypot(v1x, v1y);
        const n2 = Math.hypot(v2x, v2y);
        if (n1 <= 1e-7 || n2 <= 1e-7) {
          out.splice(out.length - 2, 1);
          changed = true;
          continue;
        }

        const cosTurn = (v1x * v2x + v1y * v2y) / (n1 * n2);
        // Ángulo > ~143° (regreso por la misma calle/acera).
        if (cosTurn >= -0.8) break;

        const dAC = haversineMeters(a, c);
        changed = true;
        if (dAC < 6) {
          // A y C son la misma intersección: quitamos la punta B y el duplicado C.
          out.pop();
          out.pop();
        } else if (dAB <= dBC) {
          // A está sobre el tramo de regreso B->C: conectamos directo A->C.
          out.splice(out.length - 2, 1);
        } else {
          // C quedó a mitad de regreso entre B y A: truncamos en C.
          out.splice(out.length - 2, 1);
        }
      }
    }

    pts = out;
    if (!changed || pts.length < 3) break;
  }

  // Colapsa micro-bucles cerrados (< 95 m de perímetro, p. ej. rodeo accidental
  // a un separador o plazoleta por deriva GPS) respetando paradas con foto.
  const deloop: LatLng[] = [];
  for (let i = 0; i < pts.length; i += 1) {
    const curr = pts[i];
    let collapsed = false;
    const lookback = Math.max(0, deloop.length - 10);
    for (let j = lookback; j <= deloop.length - 3; j += 1) {
      if (haversineMeters(deloop[j], curr) <= 7) {
        let loopLen = haversineMeters(deloop[deloop.length - 1], curr);
        let hasProtected = false;
        for (let k = j + 1; k < deloop.length; k += 1) {
          loopLen += haversineMeters(deloop[k - 1], deloop[k]);
          if (isProtected(deloop[k])) {
            hasProtected = true;
            break;
          }
        }
        if (!hasProtected && loopLen <= 95) {
          deloop.splice(j + 1);
          collapsed = true;
          break;
        }
      }
    }
    if (!collapsed) {
      deloop.push(curr);
    }
  }

  return deloop;
}

function polylineLengthMeters(points: LatLng[]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i += 1) {
    sum += haversineMeters(points[i - 1], points[i]);
  }
  return sum;
}

type LegResult = {
  points: LatLng[];
  distanceMeters: number;
  snapped: boolean;
};

export type StreetMatchedRoute = {
  points: LatLng[];
  distanceMeters: number;
  snapped: boolean;
};

const legCache = new Map<string, LegResult>();
const inFlightChunks = new Map<string, Promise<LegResult[]>>();
const providerCooldownUntil = new Map<string, number>();
const providerFailures = new Map<string, number>();

let activeRequests = 0;
const requestQueue: (() => void)[] = [];

async function withRoutingSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (activeRequests >= MAX_CONCURRENT_REQUESTS) {
    await new Promise<void>((resolve) => {
      requestQueue.push(resolve);
    });
  }
  activeRequests += 1;
  try {
    return await fn();
  } finally {
    activeRequests -= 1;
    const next = requestQueue.shift();
    if (next) next();
  }
}

function getCachedLeg(key: string): LegResult | undefined {
  const hit = legCache.get(key);
  if (!hit) return undefined;
  // Refresca orden LRU
  legCache.delete(key);
  legCache.set(key, hit);
  return hit;
}

function setCachedLeg(key: string, value: LegResult): void {
  if (legCache.has(key)) {
    legCache.delete(key);
  } else if (legCache.size >= MAX_LEG_CACHE_SIZE) {
    const oldest = legCache.keys().next().value;
    if (oldest !== undefined) legCache.delete(oldest);
  }
  legCache.set(key, value);
}

function isProviderAvailable(baseUrl: string): boolean {
  const until = providerCooldownUntil.get(baseUrl) ?? 0;
  return Date.now() >= until;
}

function markProviderSuccess(baseUrl: string): void {
  providerFailures.set(baseUrl, 0);
  providerCooldownUntil.delete(baseUrl);
}

function markProviderFailure(baseUrl: string, status?: number): void {
  const count = (providerFailures.get(baseUrl) ?? 0) + 1;
  providerFailures.set(baseUrl, count);
  if (status === 429 || status === 403 || (status && status >= 500) || count >= 3) {
    providerCooldownUntil.set(baseUrl, Date.now() + CIRCUIT_COOLDOWN_MS);
  }
}

function coordKey(point: LatLng): string {
  return `${point.latitude.toFixed(5)},${point.longitude.toFixed(5)}`;
}

function legKey(a: LatLng, b: LatLng): string {
  return `${coordKey(a)}->${coordKey(b)}`;
}

/** Distancia perpendicular aproximada en metros de P al segmento AB. */
function perpendicularDistanceMeters(p: LatLng, a: LatLng, b: LatLng): number {
  const cosLat = Math.cos(((a.latitude + b.latitude) * 0.5 * Math.PI) / 180);
  const scaleY = 111_132;
  const scaleX = 111_320 * cosLat;
  const ax = 0;
  const ay = 0;
  const bx = (b.longitude - a.longitude) * scaleX;
  const by = (b.latitude - a.latitude) * scaleY;
  const px = (p.longitude - a.longitude) * scaleX;
  const py = (p.latitude - a.latitude) * scaleY;
  const lenSq = bx * bx + by * by;
  if (lenSq <= 0.01) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, (px * bx + py * by) / lenSq));
  return Math.hypot(px - t * bx, py - t * by);
}

/**
 * Simplifica puntos colineales intermedios (Ramer–Douglas–Peucker) cuando la
 * jornada tiene decenas de puntos sobre una misma avenida recta, conservando
 * siempre el inicio, el fin y cualquier parada con foto.
 */
function simplifyWaypoints(waypoints: LocationPoint[]): LocationPoint[] {
  if (waypoints.length <= MAX_WAYPOINTS_FOR_ROUTING) return waypoints;

  const keep = new Uint8Array(waypoints.length);
  keep[0] = 1;
  keep[waypoints.length - 1] = 1;
  for (let i = 1; i < waypoints.length - 1; i += 1) {
    if (waypoints[i].source === 'checkin') keep[i] = 1;
  }

  let tolerance = SIMPLIFY_TOLERANCE_M;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const flags = new Uint8Array(keep);
    const stack: [number, number][] = [[0, waypoints.length - 1]];
    while (stack.length > 0) {
      const [start, end] = stack.pop()!;
      if (end - start <= 1) continue;
      let maxDist = 0;
      let maxIdx = -1;
      for (let i = start + 1; i < end; i += 1) {
        if (flags[i]) {
          maxIdx = i;
          maxDist = Number.POSITIVE_INFINITY;
          break;
        }
        const d = perpendicularDistanceMeters(
          waypoints[i],
          waypoints[start],
          waypoints[end],
        );
        if (d > maxDist) {
          maxDist = d;
          maxIdx = i;
        }
      }
      if (maxIdx !== -1 && maxDist > tolerance) {
        flags[maxIdx] = 1;
        stack.push([start, maxIdx], [maxIdx, end]);
      }
    }

    const simplified = waypoints.filter((_, index) => flags[index] === 1);
    if (simplified.length <= MAX_WAYPOINTS_FOR_ROUTING || attempt === 3) {
      return simplified;
    }
    tolerance *= 1.65;
  }

  return waypoints;
}

type OsrmStep = {
  geometry?: {
    coordinates?: [number, number][];
  };
};

type OsrmLeg = {
  distance?: number;
  steps?: OsrmStep[];
};

type OsrmResponse = {
  code?: string;
  routes?: {
    legs?: OsrmLeg[];
  }[];
};

async function fetchJsonWithTimeout(
  baseUrl: string,
  url: string,
  timeoutMs: number,
): Promise<OsrmResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (Platform.OS !== 'web') {
      headers['User-Agent'] = 'GeoTrackMobile/1.2 (field-route-snap)';
    }
    const response = await withRoutingSlot(() =>
      fetch(url, {
        headers,
        signal: controller.signal,
      }),
    );
    if (!response.ok) {
      markProviderFailure(baseUrl, response.status);
      throw new Error(`HTTP ${response.status}`);
    }
    const json = (await response.json()) as OsrmResponse;
    markProviderSuccess(baseUrl);
    return json;
  } catch (error) {
    if (!(error instanceof Error && error.message.startsWith('HTTP '))) {
      markProviderFailure(baseUrl);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function extractLegPoints(leg: OsrmLeg, start: LatLng, end: LatLng): LatLng[] {
  const coords: LatLng[] = [];
  for (const step of leg.steps ?? []) {
    for (const pair of step.geometry?.coordinates ?? []) {
      if (!Array.isArray(pair) || pair.length < 2) continue;
      const lng = Number(pair[0]);
      const lat = Number(pair[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const prev = coords[coords.length - 1];
      if (
        prev &&
        Math.abs(prev.latitude - lat) < 1e-6 &&
        Math.abs(prev.longitude - lng) < 1e-6
      ) {
        continue;
      }
      coords.push({ latitude: lat, longitude: lng });
    }
  }
  if (coords.length < 2) return [start, end];
  return coords;
}

async function resolveChunkLegs(slice: LatLng[]): Promise<LegResult[]> {
  if (slice.length < 2) return [];

  // Si todos los tramos de este bloque ya están cacheados, evitamos la red.
  const cachedAll: LegResult[] = [];
  let allHit = true;
  for (let i = 0; i < slice.length - 1; i += 1) {
    const hit = getCachedLeg(legKey(slice[i], slice[i + 1]));
    if (!hit) {
      allHit = false;
      break;
    }
    cachedAll.push(hit);
  }
  if (allHit) return cachedAll;

  const chunkSignature = slice.map(coordKey).join(';');
  const existingInFlight = inFlightChunks.get(chunkSignature);
  if (existingInFlight) return existingInFlight;

  const promise = (async (): Promise<LegResult[]> => {
    const coordsParam = slice
      .map((p) => `${p.longitude.toFixed(6)},${p.latitude.toFixed(6)}`)
      .join(';');
    const query = '?overview=false&steps=true&geometries=geojson';

    let legs: OsrmLeg[] | null = null;
    let maxDetourRatio = 2.35;

    if (isProviderAvailable(OSM_FOOT_ROUTE_BASE)) {
      try {
        const primary = await fetchJsonWithTimeout(
          OSM_FOOT_ROUTE_BASE,
          `${OSM_FOOT_ROUTE_BASE}/${coordsParam}${query}`,
          REQUEST_TIMEOUT_MS,
        );
        if (
          primary.code === 'Ok' &&
          primary.routes?.[0]?.legs?.length === slice.length - 1
        ) {
          legs = primary.routes[0].legs;
        }
      } catch {
        // Probamos el servidor secundario.
      }
    }

    if (!legs && isProviderAvailable(OSRM_FALLBACK_BASE)) {
      try {
        const fallback = await fetchJsonWithTimeout(
          OSRM_FALLBACK_BASE,
          `${OSRM_FALLBACK_BASE}/${coordsParam}${query}`,
          REQUEST_TIMEOUT_MS,
        );
        if (
          fallback.code === 'Ok' &&
          fallback.routes?.[0]?.legs?.length === slice.length - 1
        ) {
          legs = fallback.routes[0].legs;
          // En red vehicular con sentidos únicos exigimos menor desvío para no
          // dibujar vueltas de manzana artificiales.
          maxDetourRatio = 1.5;
        }
      } catch {
        // Sin red o servidor ocupado: caemos a los segmentos limpios directos.
      }
    }

    const results: LegResult[] = [];
    for (let i = 0; i < slice.length - 1; i += 1) {
      const a = slice[i];
      const b = slice[i + 1];
      const key = legKey(a, b);
      const existing = getCachedLeg(key);
      if (existing) {
        results.push(existing);
        continue;
      }

      const directMeters = haversineMeters(a, b);
      const leg = legs?.[i];
      const legMeters = Number(leg?.distance);

      if (
        directMeters >= 16 &&
        leg &&
        Number.isFinite(legMeters) &&
        legMeters > 0 &&
        legMeters <= Math.max(directMeters * maxDetourRatio, directMeters + 125)
      ) {
        const points = extractLegPoints(leg, a, b);
        const entry: LegResult = {
          points,
          distanceMeters: legMeters,
          snapped: points.length >= 2,
        };
        setCachedLeg(key, entry);
        results.push(entry);
      } else {
        const fallbackEntry: LegResult = {
          points: [a, b],
          distanceMeters: directMeters,
          snapped: false,
        };
        if (legs) {
          // Solo cacheamos el fallback directo si el servidor sí respondió (desvío descartado).
          setCachedLeg(key, fallbackEntry);
        }
        results.push(fallbackEntry);
      }
    }

    return results;
  })();

  inFlightChunks.set(chunkSignature, promise);
  try {
    return await promise;
  } finally {
    inFlightChunks.delete(chunkSignature);
  }
}

/**
 * Devuelve la polilínea ajustada a las calles para los puntos limpios del día.
 */
export async function matchRouteToStreets(
  cleanedWaypoints: LocationPoint[],
): Promise<StreetMatchedRoute> {
  if (cleanedWaypoints.length === 0) {
    return { points: [], distanceMeters: 0, snapped: false };
  }
  if (cleanedWaypoints.length === 1) {
    return {
      points: [
        {
          latitude: cleanedWaypoints[0].latitude,
          longitude: cleanedWaypoints[0].longitude,
        },
      ],
      distanceMeters: 0,
      snapped: false,
    };
  }

  const simplified = simplifyWaypoints(cleanedWaypoints);
  const coords: LatLng[] = simplified.map((point) => ({
    latitude: point.latitude,
    longitude: point.longitude,
  }));

  const chunks: LatLng[][] = [];
  for (let start = 0; start < coords.length - 1; start += CHUNK_WAYPOINTS - 1) {
    chunks.push(coords.slice(start, start + CHUNK_WAYPOINTS));
  }

  const chunkResults = await Promise.all(chunks.map((chunk) => resolveChunkLegs(chunk)));
  const merged: LatLng[] = [];
  let totalMeters = 0;
  let anySnapped = false;

  for (const legList of chunkResults) {
    for (const leg of legList) {
      totalMeters += leg.distanceMeters;
      if (leg.snapped) anySnapped = true;
      for (const point of leg.points) {
        const last = merged[merged.length - 1];
        if (
          last &&
          Math.abs(last.latitude - point.latitude) < 1e-6 &&
          Math.abs(last.longitude - point.longitude) < 1e-6
        ) {
          continue;
        }
        merged.push(point);
      }
    }
  }

  const rawPath = merged.length >= 2 ? merged : coords;
  const protectedPoints: LatLng[] = [
    rawPath[0],
    rawPath[rawPath.length - 1],
    ...cleanedWaypoints
      .filter((point) => point.source === 'checkin')
      .map((point) => ({ latitude: point.latitude, longitude: point.longitude })),
  ];
  const pruned = anySnapped ? prunePolylineSpurs(rawPath, protectedPoints) : rawPath;
  const finalPoints = pruned.length >= 2 ? pruned : rawPath;

  return {
    points: finalPoints,
    distanceMeters: anySnapped ? polylineLengthMeters(finalPoints) : totalMeters,
    snapped: anySnapped,
  };
}
