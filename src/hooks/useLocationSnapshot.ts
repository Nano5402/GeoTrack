import * as Location from 'expo-location';
import { useCallback, useEffect, useState } from 'react';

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
  | { status: 'denied' }
  | { status: 'mocked' }
  | { status: 'error'; message: string }
  | ReadyLocation;

const PRECISE_TIMEOUT_MS = 10_000;
const APPROXIMATE_TIMEOUT_MS = 8_000;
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
  return position.timestamp && position.timestamp > 0
    ? new Date(position.timestamp).toISOString()
    : new Date().toISOString();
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

  const locate = useCallback(async (): Promise<LocationSnapshot> => {
    setSnapshot({ status: 'loading' });

    const fail = (next: LocationSnapshot): LocationSnapshot => {
      setSnapshot(next);
      return next;
    };

    if (demo) {
      await wait(650);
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
      setSnapshot(next);
      return next;
    }

    try {
      const servicesEnabled = await Location.hasServicesEnabledAsync();
      if (!servicesEnabled) {
        return fail({
          status: 'error',
          message:
            'Los servicios de ubicación están desactivados. Actívalos en los ajustes del teléfono para registrar tu ubicación.',
        });
      }

      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        return fail({ status: 'denied' });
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
          // Android reporta `mocked` cuando una app de ubicación falsa está activa.
          // En iOS puede venir indefinido; si viene true, también se rechaza.
          if (position.mocked) {
            mocked = true;
            return;
          }
          candidates.push({ position, fromLastKnown: false });
        } catch {
          // Sin lectura en este intento: probamos el siguiente nivel de precisión.
        }
      };

      // 1) Intentamos la máxima precisión disponible (GPS + red).
      await tryCurrentPosition(Location.Accuracy.BestForNavigation, PRECISE_TIMEOUT_MS);
      if (mocked) return fail({ status: 'mocked' });

      let best = pickBest(candidates);
      const bestAccuracy = best
        ? normalizedAccuracy(best.position.coords.accuracy)
        : Number.POSITIVE_INFINITY;

      // 2) Si no hubo lectura precisa, probamos una lectura de red/WiFi más rápida.
      if (!best || isApproximateAccuracy(bestAccuracy)) {
        await tryCurrentPosition(Location.Accuracy.Balanced, APPROXIMATE_TIMEOUT_MS);
        if (mocked) return fail({ status: 'mocked' });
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
            if (lastKnown.mocked) return fail({ status: 'mocked' });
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
        return fail({
          status: 'error',
          message:
            'No pudimos obtener tu ubicación. Comprueba que el GPS esté activo y vuelve a intentarlo.',
        });
      }

      const accuracyM = normalizedAccuracy(best.position.coords.accuracy);
      const approximate = best.fromLastKnown || isApproximateAccuracy(accuracyM);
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
      setSnapshot(next);
      return next;
    } catch (error) {
      return fail({
        status: 'error',
        message:
          error instanceof Error
            ? `No pudimos obtener tu ubicación: ${error.message}`
            : 'No pudimos obtener tu ubicación. Comprueba que el GPS esté activo.',
      });
    }
  }, [demo]);

  useEffect(() => {
    // Fetching the device position on mount is exactly the external-system sync
    // an effect is meant for; the state update happens after an async boundary.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void locate();
  }, [locate]);

  return { snapshot, refresh: locate };
}
