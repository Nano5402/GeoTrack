import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';

import { simulatedPosition } from '@/lib/geo';
import {
  DEFAULT_APPROXIMATE_ACCURACY_M,
  isApproximateAccuracy,
  MAX_APPROXIMATE_ACCURACY_M,
  MAX_CAPTURE_AGE_MS,
} from '@/lib/verification';

export type ReadyLocation = {
  status: 'ready';
  latitude: number;
  longitude: number;
  accuracyM: number;
  /** true solo en el modo demo local. */
  simulated: boolean;
  /** true si el sistema operativo reporta una ubicación falsa. */
  mocked: boolean;
  /** true cuando no hubo GPS preciso y se envía una ubicación generalizada. */
  approximate: boolean;
  /** Momento en que el GPS midió esta posición. */
  capturedAt: string;
};

export type LocationSnapshot =
  | { status: 'loading' }
  | { status: 'denied'; canAskAgain?: boolean }
  | { status: 'mocked' }
  | { status: 'error'; message: string }
  | ReadyLocation;

export type LocateOptions = {
  /** Modo rápido al disparar la cámara: evita bloquear 18 s en interiores. */
  quick?: boolean;
};

const PRECISE_TIMEOUT_MS = 10_000;
const APPROXIMATE_TIMEOUT_MS = 8_000;
const QUICK_PRECISE_TIMEOUT_MS = 3_200;
const QUICK_APPROXIMATE_TIMEOUT_MS = 2_600;
const LAST_KNOWN_MAX_AGE_MS = Math.min(MAX_CAPTURE_AGE_MS - 60_000, 5 * 60_000);

async function wait(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Tiempo de espera agotado.')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function validCoordinates(coords: Location.LocationObjectCoords | undefined): boolean {
  return (
    !!coords &&
    Number.isFinite(coords.latitude) &&
    Number.isFinite(coords.longitude) &&
    coords.latitude >= -90 &&
    coords.latitude <= 90 &&
    coords.longitude >= -180 &&
    coords.longitude <= 180
  );
}

function normalizedAccuracy(accuracy: number | null | undefined): number {
  if (typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy <= 0) {
    return DEFAULT_APPROXIMATE_ACCURACY_M;
  }
  return Math.min(accuracy, MAX_APPROXIMATE_ACCURACY_M);
}

/** Redondea coordenadas cuando la lectura es aproximada para no mostrar una falsa exactitud. */
function generalizeCoordinates(
  latitude: number,
  longitude: number,
  accuracyM: number,
): { latitude: number; longitude: number } {
  const decimals = accuracyM <= 500 ? 3 : 2;
  return {
    latitude: Number(latitude.toFixed(decimals)),
    longitude: Number(longitude.toFixed(decimals)),
  };
}

function capturedAtFrom(position: Location.LocationObject): string {
  const now = Date.now();
  if (position.timestamp && position.timestamp > 0) {
    // Acota posibles desfases leves del reloj del chip GPS hacia el futuro.
    return new Date(Math.min(position.timestamp, now)).toISOString();
  }
  return new Date(now).toISOString();
}

type PositionCandidate = {
  position: Location.LocationObject;
  fromLastKnown: boolean;
};

function pickBest(candidates: PositionCandidate[]): PositionCandidate | null {
  let best: PositionCandidate | null = null;
  let bestAccuracy = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const accuracy = normalizedAccuracy(candidate.position.coords.accuracy);
    if (accuracy < bestAccuracy) {
      best = candidate;
      bestAccuracy = accuracy;
    }
  }
  return best;
}

export function useLocationSnapshot(demo: boolean) {
  const [snapshot, setSnapshot] = useState<LocationSnapshot>({ status: 'loading' });
  const snapshotRef = useRef<LocationSnapshot>(snapshot);
  const seqRef = useRef(0);

  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);

  const locate = useCallback(
    async (options?: LocateOptions): Promise<LocationSnapshot> => {
      const seq = seqRef.current + 1;
      seqRef.current = seq;
      const quick = Boolean(options?.quick);
      const previous = snapshotRef.current;

      if (!quick || previous.status !== 'ready') {
        setSnapshot({ status: 'loading' });
      }

      const commit = (next: LocationSnapshot): LocationSnapshot => {
        if (seqRef.current === seq) {
          snapshotRef.current = next;
          setSnapshot(next);
        }
        return next;
      };

      if (demo) {
        await wait(quick ? 180 : 650);
        const coords = simulatedPosition();
        const next: ReadyLocation = {
          status: 'ready',
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracyM: 6 + Math.round(Math.random() * 10),
          simulated: true,
          mocked: false,
          approximate: false,
          capturedAt: new Date().toISOString(),
        };
        return commit(next);
      }

      try {
        const servicesEnabled = await Location.hasServicesEnabledAsync();
        if (!servicesEnabled) {
          return commit({
            status: 'error',
            message:
              'Los servicios de ubicación están desactivados. Actívalos en los ajustes del teléfono para registrar tu ubicación.',
          });
        }

        let permission = await Location.getForegroundPermissionsAsync();
        if (permission.status !== 'granted' && permission.canAskAgain !== false) {
          permission = await Location.requestForegroundPermissionsAsync();
        }
        if (permission.status !== 'granted') {
          return commit({
            status: 'denied',
            canAskAgain: permission.canAskAgain !== false,
          });
        }

        // En modo rápido (al disparar la foto): si el sistema ya tiene un fix
        // preciso de los últimos 18 s (p. ej. del rastreo o del paso anterior),
        // lo aprovechamos al instante sin congelar el obturador en interiores.
        if (quick) {
          try {
            const recentKnown = await Location.getLastKnownPositionAsync({
              maxAge: 18_000,
              requiredAccuracy: 35,
            });
            if (recentKnown && validCoordinates(recentKnown.coords)) {
              if (recentKnown.mocked) return commit({ status: 'mocked' });
              const ageMs =
                recentKnown.timestamp && recentKnown.timestamp > 0
                  ? Date.now() - recentKnown.timestamp
                  : 0;
              const acc = normalizedAccuracy(recentKnown.coords.accuracy);
              if (ageMs <= 18_000 && !isApproximateAccuracy(acc)) {
                return commit({
                  status: 'ready',
                  latitude: recentKnown.coords.latitude,
                  longitude: recentKnown.coords.longitude,
                  accuracyM: acc,
                  simulated: false,
                  mocked: false,
                  approximate: false,
                  capturedAt: capturedAtFrom(recentKnown),
                });
              }
            }
          } catch {
            // Continuamos con medición activa.
          }
        }

        const candidates: PositionCandidate[] = [];
        let mocked = false;

        const tryCurrentPosition = async (
          accuracy: Location.LocationAccuracy,
          timeoutMs: number,
        ): Promise<void> => {
          try {
            const position = await withTimeout(
              Location.getCurrentPositionAsync({ accuracy }),
              timeoutMs,
            );
            if (!validCoordinates(position.coords)) return;
            if (position.mocked) {
              mocked = true;
              return;
            }
            const ageMs =
              position.timestamp && position.timestamp > 0
                ? Date.now() - position.timestamp
                : 0;
            // Descarta lecturas cacheadas antiguas (> 5 min) para que Postgres
            // nunca las rechace por superar la ventana de captura.
            if (ageMs > LAST_KNOWN_MAX_AGE_MS) return;
            candidates.push({ position, fromLastKnown: false });
          } catch {
            // Sin lectura en este intento: probamos el siguiente nivel de precisión.
          }
        };

        // 1) Intentamos la máxima precisión disponible (GPS + red).
        await tryCurrentPosition(
          Location.Accuracy.BestForNavigation,
          quick ? QUICK_PRECISE_TIMEOUT_MS : PRECISE_TIMEOUT_MS,
        );
        if (mocked) return commit({ status: 'mocked' });

        let best = pickBest(candidates);
        const bestAccuracy = best
          ? normalizedAccuracy(best.position.coords.accuracy)
          : Number.POSITIVE_INFINITY;

        // 2) Si no hubo lectura precisa, probamos una lectura de red/WiFi más rápida.
        if (!best || isApproximateAccuracy(bestAccuracy)) {
          await tryCurrentPosition(
            Location.Accuracy.Balanced,
            quick ? QUICK_APPROXIMATE_TIMEOUT_MS : APPROXIMATE_TIMEOUT_MS,
          );
          if (mocked) return commit({ status: 'mocked' });
          best = pickBest(candidates);
        }

        // 3) Último recurso: una posición reciente ya conocida por el sistema.
        if (!best) {
          try {
            const lastKnown = await Location.getLastKnownPositionAsync({
              maxAge: LAST_KNOWN_MAX_AGE_MS,
              requiredAccuracy: MAX_APPROXIMATE_ACCURACY_M,
            });
            if (lastKnown && validCoordinates(lastKnown.coords)) {
              if (lastKnown.mocked) return commit({ status: 'mocked' });
              const lastAgeMs =
                lastKnown.timestamp && lastKnown.timestamp > 0
                  ? Date.now() - lastKnown.timestamp
                  : 0;
              if (lastAgeMs <= LAST_KNOWN_MAX_AGE_MS) {
                best = { position: lastKnown, fromLastKnown: true };
              }
            }
          } catch {
            // Sin última posición conocida.
          }
        }

        if (!best) {
          // Si estábamos en modo rápido y ya teníamos una lectura válida reciente
          // del Paso 0 (< 2 min), la conservamos en vez de perder la foto.
          if (
            quick &&
            previous.status === 'ready' &&
            Date.now() - new Date(previous.capturedAt).getTime() <= 120_000
          ) {
            return commit(previous);
          }
          return commit({
            status: 'error',
            message:
              'No pudimos obtener tu ubicación. Comprueba que el GPS esté activo y vuelve a intentarlo.',
          });
        }

        const accuracyM = normalizedAccuracy(best.position.coords.accuracy);
        const approximate = isApproximateAccuracy(accuracyM);
        const { latitude, longitude } = approximate
          ? generalizeCoordinates(
              best.position.coords.latitude,
              best.position.coords.longitude,
              accuracyM,
            )
          : {
              latitude: best.position.coords.latitude,
              longitude: best.position.coords.longitude,
            };

        const next: ReadyLocation = {
          status: 'ready',
          latitude,
          longitude,
          accuracyM,
          simulated: false,
          mocked: false,
          approximate,
          capturedAt: capturedAtFrom(best.position),
        };
        return commit(next);
      } catch (error) {
        return commit({
          status: 'error',
          message:
            error instanceof Error
              ? `No pudimos obtener tu ubicación: ${error.message}`
              : 'No pudimos obtener tu ubicación. Comprueba que el GPS esté activo.',
        });
      }
    },
    [demo],
  );

  useEffect(() => {
    void locate();
  }, [locate]);

  return { snapshot, refresh: locate };
}
