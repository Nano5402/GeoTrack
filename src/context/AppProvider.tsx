import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, Platform } from 'react-native';

import { AppContext, type AppContextValue } from '@/context/app-context';
import {
  demoCancelRequest,
  demoCreateCheckin,
  demoCreateRequest,
  demoCreateUser,
  demoDeleteCheckin,
  demoDeleteRequest,
  demoDeleteUser,
  demoLoad,
  demoReset,
  demoSubscribe,
  demoTeam,
  demoUpdateUser,
  demoUsers,
} from '@/lib/demo';
import {
  createClientId,
  enqueuePendingCheckin,
  loadPendingCheckins,
  markPendingAttempt,
  removePendingCheckin,
  type PendingCheckin,
} from '@/lib/offline-queue';
import {
  cancelDailyRouteReminder,
  ensureDailyRouteReminder,
  flushRouteQueue,
  getLastRoutePointAt,
  getPendingRoutePointCount,
  getRouteTrackingSnapshot,
  inactiveTrackingState,
  setActiveRouteTrackingUser,
  startRouteTracking,
  stopRouteTracking,
  trackingAppVersion,
} from '@/lib/route-tracking';
import {
  cancelRequestRemote,
  createCheckinRemote,
  createRequestRemote,
  createUserRemote,
  deleteCheckinRemote,
  deleteRequestRemote,
  deleteUserRemote,
  fetchAdminCheckins,
  fetchAllProfiles,
  fetchAllRequests,
  fetchMyCheckins,
  fetchMyRequests,
  fetchProfileById,
  fetchPushLogsRemote,
  fetchTeam,
  getCurrentProfile,
  isSupabaseConfigured,
  isTransientNetworkError,
  registerPushTokenRemote,
  sendTestPushRemote,
  setUserTimezoneRemote,
  signInWithPassword,
  signOutRemote,
  subscribeToChanges,
  unregisterPushTokenRemote,
  updateUserRemote,
  upsertTrackingStatusRemote,
  type TestPushResult,
} from '@/lib/supabase';
import {
  getPushPermissionStatus,
  registerForPushNotificationsAsync,
  type PushState,
} from '@/lib/push';
import {
  cancelSmartRouteReminders,
  ensureSmartRouteReminders,
} from '@/lib/smart-reminders';
import type {
  AppMode,
  Checkin,
  CreateUserInput,
  NewCheckinInput,
  NewRequestInput,
  Profile,
  PushLogEntry,
  SubmitCheckinResult,
  TeamMember,
  UpdateUserInput,
  VerificationRequest,
  WorkerTrackingState,
} from '@/lib/types';

const MODE_KEY = 'ronda.mode';
const PUSH_TOKEN_KEY = 'ronda.pushToken';

function toMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'Ocurrió un error inesperado. Inténtalo de nuevo.';
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [booting, setBooting] = useState(true);
  const [mode, setMode] = useState<AppMode | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [checkins, setCheckins] = useState<Checkin[]>([]);
  const [requests, setRequests] = useState<VerificationRequest[]>([]);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [users, setUsers] = useState<Profile[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pushState, setPushState] = useState<PushState>({ state: 'idle' });
  const pushStateRef = useRef<PushState>({ state: 'idle' });
  const pushTokenRef = useRef<string | null>(null);
  const pushSyncingRef = useRef(false);
  const [pendingCheckins, setPendingCheckins] = useState<PendingCheckin[]>([]);
  const pendingSyncingRef = useRef(false);
  const [tracking, setTracking] = useState<WorkerTrackingState>(() =>
    inactiveTrackingState(),
  );
  const trackingRef = useRef<WorkerTrackingState>(tracking);
  const trackingSyncRef = useRef<{ key: string; at: number } | null>(null);
  const profileRef = useRef<Profile | null>(null);
  const modeRef = useRef<AppMode | null>(null);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const refreshQueuedRef = useRef(false);

  useEffect(() => {
    pushStateRef.current = pushState;
  }, [pushState]);

  useEffect(() => {
    trackingRef.current = tracking;
  }, [tracking]);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  const profileId = profile?.id;
  const workerId = profile?.role === 'employee' ? profile.id : null;

  const loadRemoteData = useCallback(async (nextProfile: Profile) => {
    const isSupervisor = nextProfile.role === 'supervisor';
    const [nextCheckins, nextRequests, nextTeam, nextUsers] = isSupervisor
      ? await Promise.all([
          fetchAdminCheckins(),
          fetchAllRequests(),
          fetchTeam(),
          fetchAllProfiles(),
        ])
      : await Promise.all([
          fetchMyCheckins(nextProfile.id),
          fetchMyRequests(nextProfile.id),
          Promise.resolve<TeamMember[]>([]),
          Promise.resolve<Profile[]>([]),
        ]);

    setProfile(nextProfile);
    setCheckins(nextCheckins);
    setRequests(nextRequests);
    setTeam(nextTeam);
    setUsers(nextUsers);
  }, []);

  const loadDemoData = useCallback(async () => {
    const [data, nextTeam, nextUsers] = await Promise.all([
      demoLoad(),
      demoTeam(),
      demoUsers(),
    ]);

    setMode('demo');
    setProfile(data.profile);
    setCheckins(data.checkins);
    setRequests(data.requests);
    setTeam(nextTeam);
    setUsers(nextUsers);
  }, []);

  const applyDemoSnapshot = useCallback(
    async (active: { current: boolean }) => {
      const [data, nextTeam, nextUsers] = await Promise.all([
        demoLoad(),
        demoTeam(),
        demoUsers(),
      ]);
      if (!active.current) return;

      setMode('demo');
      setProfile(data.profile);
      setCheckins(data.checkins);
      setRequests(data.requests);
      setTeam(nextTeam);
      setUsers(nextUsers);
    },
    [],
  );

  /* ------------------------------- Boot ------------------------------- */

  useEffect(() => {
    let active = true;

    (async () => {
      try {
        const storedMode = await AsyncStorage.getItem(MODE_KEY);

        if (storedMode === 'demo') {
          await applyDemoSnapshot({ current: active });
          return;
        }

        if (isSupabaseConfigured) {
          const remoteProfile = await getCurrentProfile();
          if (remoteProfile) {
            await loadRemoteData(remoteProfile);
            if (active) setMode('remote');
          }
        }
      } catch (bootError) {
        if (active) setError(toMessage(bootError));
      } finally {
        if (active) setBooting(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [applyDemoSnapshot, loadRemoteData]);

  /* ------------------------------- Actions ------------------------------- */

  const signIn = useCallback(
    async (identifier: string, password: string) => {
      setActionLoading(true);
      setError(null);
      try {
        const nextProfile = await signInWithPassword(identifier, password);
        await loadRemoteData(nextProfile);
        setMode('remote');
        await AsyncStorage.setItem(MODE_KEY, 'remote');
      } finally {
        setActionLoading(false);
      }
    },
    [loadRemoteData],
  );

  const enterDemo = useCallback(async () => {
    setActionLoading(true);
    setError(null);
    try {
      await loadDemoData();
      await AsyncStorage.setItem(MODE_KEY, 'demo');
    } finally {
      setActionLoading(false);
    }
  }, [loadDemoData]);

  const unregisterStoredPushToken = useCallback(async () => {
    let token = pushTokenRef.current;
    if (!token) {
      token = await AsyncStorage.getItem(PUSH_TOKEN_KEY).catch(() => null);
    }
    pushTokenRef.current = null;
    await AsyncStorage.removeItem(PUSH_TOKEN_KEY).catch(() => undefined);
    if (!token) return;
    try {
      await unregisterPushTokenRemote(token);
    } catch (unregisterError) {
      console.warn('No se pudo borrar el token push del dispositivo:', unregisterError);
    }
  }, []);

  const syncPushNotifications = useCallback(async () => {
    if (mode === null) {
      setPushState({ state: 'idle' });
      return;
    }
    if (Platform.OS === 'web') {
      setPushState({
        state: 'unavailable',
        message: 'Las notificaciones push están disponibles en la app Android o iOS.',
      });
      return;
    }
    if (mode === 'demo') {
      setPushState({
        state: 'unavailable',
        message: 'El modo demo no envía notificaciones push.',
      });
      return;
    }
    if (!profileId) {
      // Sin sesión no debe quedar ningún token asociado a este teléfono.
      if (mode === 'remote') await unregisterStoredPushToken();
      setPushState({
        state: 'unavailable',
        message: 'Inicia sesión para recibir notificaciones.',
      });
      return;
    }
    if (pushSyncingRef.current) return;

    pushSyncingRef.current = true;
    setPushState({ state: 'registering' });
    try {
      const result = await registerForPushNotificationsAsync();
      if (!result.token) {
        setPushState({ state: result.state, message: result.message });
        return;
      }

      const previous =
        pushTokenRef.current ??
        (await AsyncStorage.getItem(PUSH_TOKEN_KEY).catch(() => null));
      await registerPushTokenRemote(
        result.token,
        Platform.OS === 'ios' ? 'ios' : 'android',
      );

      pushTokenRef.current = result.token;
      await AsyncStorage.setItem(PUSH_TOKEN_KEY, result.token).catch(() => undefined);
      if (previous && previous !== result.token) {
        await unregisterPushTokenRemote(previous).catch(() => undefined);
      }
      setPushState({ state: 'active' });
    } catch (pushError) {
      setPushState({ state: 'error', message: toMessage(pushError) });
    } finally {
      pushSyncingRef.current = false;
    }
  }, [mode, profileId, unregisterStoredPushToken]);

  const syncSmartReminders = useCallback(
    async (snapshot: WorkerTrackingState, requestPermission = false) => {
      const currentProfile = profileRef.current;
      if (
        modeRef.current !== 'remote' ||
        !currentProfile ||
        currentProfile.role !== 'employee' ||
        !snapshot.supported
      ) {
        return;
      }
      await ensureSmartRouteReminders({
        employeeId: currentProfile.id,
        trackingActive: snapshot.active,
        requestPermission,
        now: new Date(),
      });
    },
    [],
  );

  const enableNotifications = useCallback(async () => {
    await syncPushNotifications();
    const reminder = await ensureDailyRouteReminder({ requestPermission: true });
    if (modeRef.current === 'remote' && profileRef.current?.role === 'employee') {
      setTracking((prev) =>
        prev.reminderScheduled === reminder.scheduled
          ? prev
          : { ...prev, reminderScheduled: reminder.scheduled },
      );
      await syncSmartReminders(trackingRef.current, true);
    }
  }, [syncPushNotifications, syncSmartReminders]);

  // Registra o actualiza el token del dispositivo con la sesión activa
  // (trabajador o administrador) para recibir sus avisos push.
  useEffect(() => {
    const timer = setTimeout(() => {
      void syncPushNotifications();
    }, 0);
    return () => clearTimeout(timer);
  }, [mode, profileId, syncPushNotifications]);

  // Guarda la zona horaria del usuario para que las alertas push del equipo
  // se calculen con su hora local (7:45 a. m., cierre y resumen diario).
  useEffect(() => {
    if (mode !== 'remote' || !profileId) return;
    void setUserTimezoneRemote().catch((timezoneError) => {
      console.warn('No se pudo guardar la zona horaria:', timezoneError);
    });
  }, [mode, profileId]);

  const signOut = useCallback(async () => {
    setActionLoading(true);
    try {
      if (mode === 'remote') {
        if (profile?.role === 'employee') {
          try {
            await flushRouteQueue(profile.id);
          } catch (flushError) {
            console.warn('No se pudieron enviar los puntos pendientes al salir:', flushError);
          }
        }
        await unregisterStoredPushToken();
        try {
          await signOutRemote();
        } catch (signOutError) {
          console.warn('No se pudo cerrar la sesión remota:', signOutError);
        }
      }
      await stopRouteTracking();
      await cancelDailyRouteReminder();
      await cancelSmartRouteReminders();
      await AsyncStorage.removeItem(MODE_KEY);
      setMode(null);
      setProfile(null);
      setCheckins([]);
      setRequests([]);
      setTeam([]);
      setUsers([]);
      setPendingCheckins([]);
      setError(null);
      setPushState({ state: 'idle' });
      setTracking(inactiveTrackingState());
      trackingSyncRef.current = null;
    } finally {
      setActionLoading(false);
    }
  }, [mode, profile, unregisterStoredPushToken]);

  const refresh = useCallback(async () => {
    const activeMode = modeRef.current;
    const activeProfile = profileRef.current;
    if (!activeMode || !activeProfile) return;

    if (refreshInFlightRef.current) {
      refreshQueuedRef.current = true;
      return refreshInFlightRef.current;
    }

    const run = (async () => {
      setRefreshing(true);
      try {
        do {
          refreshQueuedRef.current = false;
          const currentMode = modeRef.current;
          const currentProfile = profileRef.current;
          if (!currentMode || !currentProfile) break;

          if (currentMode === 'demo') {
            const [data, nextTeam, nextUsers] = await Promise.all([
              demoLoad(),
              demoTeam(),
              demoUsers(),
            ]);
            setProfile(data.profile);
            setCheckins(data.checkins);
            setRequests(data.requests);
            setTeam(nextTeam);
            setUsers(nextUsers);
          } else {
            const freshProfile =
              (await fetchProfileById(currentProfile.id)) ?? currentProfile;
            await loadRemoteData(freshProfile);
          }
          setError(null);
        } while (refreshQueuedRef.current);
      } catch (refreshError) {
        setError(toMessage(refreshError));
      } finally {
        setRefreshing(false);
        refreshInFlightRef.current = null;
      }
    })();

    refreshInFlightRef.current = run;
    return run;
  }, [loadRemoteData]);

  const refreshPending = useCallback(async () => {
    const items = profileId ? await loadPendingCheckins(profileId) : [];
    setPendingCheckins(items);
  }, [profileId]);

  useEffect(() => {
    let active = true;
    (async () => {
      const items = profileId ? await loadPendingCheckins(profileId) : [];
      if (active) setPendingCheckins(items);
    })();
    return () => {
      active = false;
    };
  }, [profileId]);

  const refreshRef = useRef<() => Promise<void>>(async () => undefined);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  /**
   * Reenvía los envíos guardados sin conexión. Los errores de red se quedan en
   * la cola para el siguiente intento; los rechazos definitivos del servidor
   * (solicitud vencida, ubicación demasiado antigua…) se descartan avisando.
   */
  const syncPending = useCallback(async () => {
    const activeProfile = profileRef.current;
    const activeMode = modeRef.current;
    if (
      activeMode !== 'remote' ||
      !activeProfile ||
      activeProfile.role !== 'employee' ||
      pendingSyncingRef.current
    ) {
      return;
    }

    pendingSyncingRef.current = true;
    let uploadedAny = false;
    try {
      const items = await loadPendingCheckins(activeProfile.id);
      if (items.length === 0) {
        setPendingCheckins([]);
        return;
      }

      for (const item of items) {
        try {
          await createCheckinRemote(activeProfile, {
            ...item.input,
            clientId: item.id,
          });
          await removePendingCheckin(activeProfile.id, item.id);
          uploadedAny = true;
        } catch (error) {
          const message = toMessage(error);
          if (isTransientNetworkError(error)) {
            await markPendingAttempt(activeProfile.id, item.id, message);
            break;
          }
          await removePendingCheckin(activeProfile.id, item.id);
          setError(
            `No se pudo enviar un envío pendiente y se descartó: ${message}`,
          );
        }
      }

      await refreshPending();
      if (uploadedAny) await refreshRef.current();
    } catch (syncError) {
      console.warn('No se pudo procesar la cola de envíos pendientes:', syncError);
    } finally {
      pendingSyncingRef.current = false;
    }
  }, [refreshPending]);

  // Al volver a primer plano se actualizan solicitudes y envíos: Realtime no
  // reproduce cambios ocurridos mientras el socket estuvo suspendido. También
  // se reintenta el registro push si faltaba el permiso o si se revocó.
  useEffect(() => {
    if (mode !== 'remote' || !profileId) return;
    let lastRefresh = Date.now();
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') return;

      const current = pushStateRef.current.state;
      if (current === 'denied' || current === 'error' || current === 'idle') {
        void syncPushNotifications();
      } else if (current === 'active') {
        void getPushPermissionStatus().then((status) => {
          if (status !== 'granted') {
            setPushState({
              state: 'denied',
              message:
                'Activa el permiso de notificaciones para recibir avisos de solicitudes y ubicaciones.',
            });
          }
        });
      }

      if (Date.now() - lastRefresh < 15_000) return;
      lastRefresh = Date.now();
      void refreshRef.current();
    });
    return () => {
      subscription.remove();
    };
  }, [mode, profileId, syncPushNotifications]);

  // Reintenta automáticamente los envíos pendientes: al volver a primer plano
  // y cada 20 s únicamente mientras haya elementos en la cola offline.
  const hasPendingCheckins = pendingCheckins.length > 0;
  useEffect(() => {
    if (mode !== 'remote' || !workerId) return;
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') void syncPending();
    });
    if (!hasPendingCheckins) {
      return () => {
        subscription.remove();
      };
    }
    const initial = setTimeout(() => {
      void syncPending();
    }, 0);
    const timer = setInterval(() => {
      void syncPending();
    }, 20_000);

    return () => {
      clearTimeout(initial);
      clearInterval(timer);
      subscription.remove();
    };
  }, [hasPendingCheckins, mode, syncPending, workerId]);

  /* ---------------------- Rastreo del recorrido diario ---------------------- */

  const persistTrackingStatus = useCallback(
    async (employeeId: string, snapshot: WorkerTrackingState) => {
      if (modeRef.current !== 'remote') return;
      const key = [
        employeeId,
        snapshot.active ? '1' : '0',
        snapshot.backgroundPermission ? '1' : '0',
        snapshot.foregroundPermission ? '1' : '0',
        snapshot.servicesEnabled ? '1' : '0',
        snapshot.reason,
        snapshot.message ?? '',
      ].join('|');
      const now = Date.now();
      const previous = trackingSyncRef.current;
      if (previous && previous.key === key && now - previous.at < 60_000) return;
      try {
        await upsertTrackingStatusRemote({
          userId: employeeId,
          active: snapshot.active,
          backgroundPermission: snapshot.backgroundPermission,
          locationPermission: snapshot.foregroundPermission,
          serviceEnabled: snapshot.servicesEnabled,
          reason: snapshot.reason,
          message: snapshot.message,
          platform: Platform.OS,
          appVersion: trackingAppVersion(),
        });
        trackingSyncRef.current = { key, at: now };
      } catch (statusError) {
        console.warn('No se pudo publicar el estado del rastreo:', statusError);
      }
    },
    [],
  );

  const refreshRouteTracking = useCallback(async () => {
    const currentProfile = profileRef.current;
    if (!currentProfile || currentProfile.role !== 'employee' || modeRef.current !== 'remote') {
      setTracking(inactiveTrackingState());
      return;
    }
    await setActiveRouteTrackingUser(currentProfile.id);
    let snapshot = await getRouteTrackingSnapshot(currentProfile.id);
    if (
      snapshot.supported &&
      !snapshot.taskRegistered &&
      snapshot.foregroundPermission &&
      snapshot.backgroundPermission &&
      snapshot.servicesEnabled
    ) {
      snapshot = await startRouteTracking(currentProfile.id, { requestPermissions: false });
    }
    setTracking(snapshot);
    await persistTrackingStatus(currentProfile.id, snapshot);
  }, [persistTrackingStatus]);

  const enableRouteTracking = useCallback(async () => {
    const currentProfile = profileRef.current;
    if (!currentProfile || currentProfile.role !== 'employee' || modeRef.current !== 'remote') {
      return;
    }
    let snapshot = await startRouteTracking(currentProfile.id, { requestPermissions: true });
    const reminder = await ensureDailyRouteReminder({ requestPermission: true });
    snapshot = { ...snapshot, reminderScheduled: reminder.scheduled };
    setTracking(snapshot);
    trackingRef.current = snapshot;
    await persistTrackingStatus(currentProfile.id, snapshot);
    await syncSmartReminders(snapshot, true);
  }, [persistTrackingStatus, syncSmartReminders]);

  // Al iniciar sesión (o restaurar la sesión) de un trabajador: activa el
  // usuario de la tarea, arranca el rastreo si los permisos ya están dados,
  // programa el recordatorio diario y reenvía puntos pendientes.
  useEffect(() => {
    if (mode !== 'remote' || !workerId) {
      trackingSyncRef.current = null;
      return;
    }
    let cancelled = false;
    (async () => {
      await setActiveRouteTrackingUser(workerId);
      let snapshot = await getRouteTrackingSnapshot(workerId);
      if (
        snapshot.supported &&
        !snapshot.taskRegistered &&
        snapshot.foregroundPermission &&
        snapshot.backgroundPermission &&
        snapshot.servicesEnabled
      ) {
        snapshot = await startRouteTracking(workerId, { requestPermissions: false });
      }
      const reminder = await ensureDailyRouteReminder();
      snapshot = { ...snapshot, reminderScheduled: reminder.scheduled };
      if (cancelled) return;
      setTracking(snapshot);
      trackingRef.current = snapshot;
      await persistTrackingStatus(workerId, snapshot);
      await syncSmartReminders(snapshot);
      const uploaded = await flushRouteQueue(workerId);
      if (cancelled || uploaded === 0) return;
      const [count, lastPointAt] = await Promise.all([
        getPendingRoutePointCount(workerId),
        getLastRoutePointAt(workerId),
      ]);
      if (!cancelled) {
        setTracking((prev) => ({ ...prev, pendingPoints: count, lastPointAt }));
      }
    })().catch((trackingError) => {
      console.warn('No se pudo inicializar el rastreo del recorrido:', trackingError);
    });
    return () => {
      cancelled = true;
    };
  }, [mode, persistTrackingStatus, syncSmartReminders, workerId]);

  // Reenvía puntos pendientes cada 30 s y al volver a primer plano; al volver
  // de los ajustes del sistema reintenta el arranque y el recordatorio.
  useEffect(() => {
    if (mode !== 'remote' || !workerId) return;
    const syncPoints = async () => {
      await flushRouteQueue(workerId).catch(() => 0);
      const [count, lastPointAt] = await Promise.all([
        getPendingRoutePointCount(workerId),
        getLastRoutePointAt(workerId),
      ]);
      setTracking((prev) =>
        prev.pendingPoints === count && prev.lastPointAt === lastPointAt
          ? prev
          : { ...prev, pendingPoints: count, lastPointAt },
      );
    };
    const initialTimer = setTimeout(() => {
      void syncPoints();
    }, 1500);
    const interval = setInterval(() => {
      void syncPoints();
    }, 30_000);
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') return;
      void syncPoints();
      void refreshRouteTracking().then(async () => {
        await syncSmartReminders(trackingRef.current);
      });
      void ensureDailyRouteReminder().then((reminder) => {
        setTracking((prev) =>
          prev.reminderScheduled === reminder.scheduled
            ? prev
            : { ...prev, reminderScheduled: reminder.scheduled },
        );
      });
    });
    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
      subscription.remove();
    };
  }, [mode, refreshRouteTracking, syncSmartReminders, workerId]);

  // Cuando el registro push queda activo (permiso de notificaciones concedido)
  // nos aseguramos de que el recordatorio de las 7:30 a. m. esté programado.
  useEffect(() => {
    if (mode !== 'remote' || !workerId) return;
    if (pushState.state !== 'active' && pushState.state !== 'denied') return;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (pushState.state === 'denied') {
        setTracking((prev) =>
          prev.reminderScheduled ? { ...prev, reminderScheduled: false } : prev,
        );
        return;
      }
      void ensureDailyRouteReminder().then(async (reminder) => {
        if (cancelled) return;
        setTracking((prev) =>
          prev.reminderScheduled === reminder.scheduled
            ? prev
            : { ...prev, reminderScheduled: reminder.scheduled },
        );
        if (reminder.scheduled) {
          await syncSmartReminders(trackingRef.current);
        }
      });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mode, pushState.state, syncSmartReminders, workerId]);

  /* ------------------------------ Realtime ------------------------------ */

  useEffect(() => {
    if (mode !== 'demo') return;
    return demoSubscribe(() => {
      void refreshRef.current();
    });
  }, [mode]);

  useEffect(() => {
    if (mode !== 'remote' || !profileId) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeToChanges(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void refreshRef.current();
      }, 600);
    });

    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [mode, profileId]);

  const submitCheckin = useCallback(
    async (input: NewCheckinInput): Promise<SubmitCheckinResult> => {
      if (!profile || !mode) throw new Error('Tu sesión no está disponible.');
      const clientId = input.clientId?.trim() || createClientId();
      const payload: NewCheckinInput = { ...input, clientId };

      if (mode === 'demo') {
        const checkin = await demoCreateCheckin(payload);
        await refresh();
        return { checkin, queued: false };
      }

      try {
        const checkin = await createCheckinRemote(profile, payload);
        await refresh();
        return { checkin, queued: false };
      } catch (submitError) {
        if (!isTransientNetworkError(submitError)) {
          throw new Error(toMessage(submitError));
        }
        // Sin conexión (o fallo temporal del servidor): guardamos la evidencia
        // en la cola local y se reenviará automáticamente.
        const message = toMessage(submitError);
        const pending = await enqueuePendingCheckin(profile.id, payload, message);
        await refreshPending();
        const queuedCheckin: Checkin = {
          id: `pending-${pending.id}`,
          employeeId: profile.id,
          employeeName: profile.fullName,
          latitude: payload.latitude,
          longitude: payload.longitude,
          accuracyM: payload.accuracyM,
          photoPath: payload.photoUri,
          photoUrl: payload.photoUri,
          note: payload.note?.trim() || null,
          source: payload.source,
          requestId: payload.requestId ?? null,
          locationCapturedAt: payload.locationCapturedAt,
          locationMocked: false,
          clientId: pending.id,
          photoWatermarked: Boolean(payload.photoWatermarked),
          createdAt: new Date().toISOString(),
        };
        return { checkin: queuedCheckin, queued: true };
      }
    },
    [mode, profile, refresh, refreshPending],
  );

  const sendTestPush = useCallback(async (): Promise<TestPushResult> => {
    if (!profile || mode !== 'remote') {
      throw new Error('La notificación de prueba solo está disponible con sesión real.');
    }
    return sendTestPushRemote();
  }, [mode, profile]);

  const fetchPushLogs = useCallback(
    async (limit = 20): Promise<PushLogEntry[]> => {
      if (!profile || mode !== 'remote') return [];
      return fetchPushLogsRemote(limit);
    },
    [mode, profile],
  );

  const requestVerification = useCallback(
    async (input: NewRequestInput) => {
      if (!profile || !mode) throw new Error('Tu sesión no está disponible.');

      const request =
        mode === 'demo'
          ? await demoCreateRequest(input)
          : await createRequestRemote(profile, input);

      await refresh();
      return request;
    },
    [mode, profile, refresh],
  );

  const createUser = useCallback(
    async (input: CreateUserInput) => {
      if (!profile || !mode) throw new Error('Tu sesión no está disponible.');
      const created =
        mode === 'demo' ? await demoCreateUser(input) : await createUserRemote(input);
      await refresh();
      return created;
    },
    [mode, profile, refresh],
  );

  const updateUser = useCallback(
    async (input: UpdateUserInput) => {
      if (!profile || !mode) throw new Error('Tu sesión no está disponible.');
      const updated =
        mode === 'demo' ? await demoUpdateUser(input) : await updateUserRemote(input);
      await refresh();
      return updated;
    },
    [mode, profile, refresh],
  );

  const deleteUser = useCallback(
    async (userId: string) => {
      if (!profile || !mode) throw new Error('Tu sesión no está disponible.');
      if (mode === 'demo') await demoDeleteUser(userId);
      else await deleteUserRemote(userId);
      await refresh();
    },
    [mode, profile, refresh],
  );

  const deleteCheckin = useCallback(
    async (checkin: Checkin) => {
      if (!profile || !mode) throw new Error('Tu sesión no está disponible.');
      if (mode === 'demo') await demoDeleteCheckin(checkin.id);
      else await deleteCheckinRemote(checkin);
      await refresh();
    },
    [mode, profile, refresh],
  );

  const cancelRequest = useCallback(
    async (requestId: string) => {
      if (!profile || !mode) throw new Error('Tu sesión no está disponible.');
      if (mode === 'demo') await demoCancelRequest(requestId);
      else await cancelRequestRemote(requestId);
      await refresh();
    },
    [mode, profile, refresh],
  );

  const deleteRequest = useCallback(
    async (requestId: string) => {
      if (!profile || !mode) throw new Error('Tu sesión no está disponible.');
      if (mode === 'demo') await demoDeleteRequest(requestId);
      else await deleteRequestRemote(requestId);
      await refresh();
    },
    [mode, profile, refresh],
  );

  const resetDemo = useCallback(async () => {
    setActionLoading(true);
    try {
      await demoReset();
      await loadDemoData();
    } finally {
      setActionLoading(false);
    }
  }, [loadDemoData]);

  const clearError = useCallback(() => setError(null), []);

  const value = useMemo<AppContextValue>(
    () => ({
      booting,
      mode,
      profile,
      checkins,
      requests,
      team,
      users,
      refreshing,
      actionLoading,
      error,
      isSupabaseConfigured,
      pushState,
      enableNotifications,
      pendingCheckins,
      pendingCount: pendingCheckins.length,
      syncPending,
      tracking,
      enableRouteTracking,
      refreshRouteTracking,
      sendTestPush,
      fetchPushLogs,
      signIn,
      enterDemo,
      signOut,
      refresh,
      submitCheckin,
      requestVerification,
      createUser,
      updateUser,
      deleteUser,
      deleteCheckin,
      cancelRequest,
      deleteRequest,
      resetDemo,
      clearError,
    }),
    [
      actionLoading,
      booting,
      cancelRequest,
      checkins,
      clearError,
      createUser,
      deleteCheckin,
      deleteRequest,
      deleteUser,
      enableNotifications,
      enableRouteTracking,
      enterDemo,
      error,
      fetchPushLogs,
      mode,
      pendingCheckins,
      profile,
      pushState,
      refreshing,
      refreshRouteTracking,
      requestVerification,
      requests,
      resetDemo,
      refresh,
      sendTestPush,
      signIn,
      signOut,
      submitCheckin,
      syncPending,
      team,
      tracking,
      updateUser,
      users,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
