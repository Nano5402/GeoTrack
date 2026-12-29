import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import {
  AndroidImportance,
  AndroidNotificationVisibility,
} from 'expo-notifications/build/NotificationChannelManager.types';
import { Platform } from 'react-native';

/** Canal Android donde se muestran las solicitudes de ubicación. */
export const REQUEST_CHANNEL_ID = 'solicitudes';

/** Canal Android donde se muestran los envíos de ubicación del equipo. */
export const LOCATION_CHANNEL_ID = 'ubicaciones';

/** Canal Android del recordatorio diario de las 7:30 a. m. */
export const REMINDER_CHANNEL_ID = 'recordatorios';

/** Canal Android de alertas proactivas y recordatorios inteligentes. */
export const ALERTS_CHANNEL_ID = 'alertas';

/** Ruta que se abre al tocar una notificación de solicitud. */
export const REQUEST_NOTIFICATION_URL = '/(tabs)/solicitudes';

/** Ruta que se abre al tocar una notificación de ubicación recibida. */
export const ADMIN_CHECKIN_NOTIFICATION_URL = '/(tabs)/fotos';

export type NotificationAudience = 'employee' | 'supervisor';

export type NotificationDestination = {
  audience: NotificationAudience;
  url: string;
};

export type PushPermissionState =
  | 'idle'
  | 'registering'
  | 'active'
  | 'denied'
  | 'unavailable'
  | 'error';

export type PushState = {
  state: PushPermissionState;
  message?: string;
};

export type PushRegistrationResult = {
  token: string | null;
  state: PushPermissionState;
  message?: string;
};

/**
 * Configura cómo se presenta una notificación mientras la app está abierta
 * (banner, lista y sonido). Debe ejecutarse una sola vez al arrancar.
 */
export function configureNotificationHandler(): void {
  if (Platform.OS === 'web') return;

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/**
 * Crea el canal Android y pide permiso de notificaciones. Devuelve el token
 * de Expo Push o el motivo por el que no se pudo obtener.
 */
export async function registerForPushNotificationsAsync(): Promise<PushRegistrationResult> {
  if (Platform.OS === 'web') {
    return {
      token: null,
      state: 'unavailable',
      message: 'Las notificaciones push están disponibles en la app Android o iOS.',
    };
  }

  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(REQUEST_CHANNEL_ID, {
        name: 'Solicitudes de ubicación',
        description:
          'Avisos cuando un administrador te solicita tu ubicación o una foto.',
        importance: AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#2DF0B5',
        lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
        sound: 'default',
        enableVibrate: true,
        enableLights: true,
        showBadge: true,
      });
      await Notifications.setNotificationChannelAsync(LOCATION_CHANNEL_ID, {
        name: 'Ubicaciones recibidas',
        description:
          'Avisos cuando un trabajador envía su ubicación con foto de evidencia.',
        importance: AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#2DF0B5',
        lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
        sound: 'default',
        enableVibrate: true,
        enableLights: true,
        showBadge: true,
      });
      await Notifications.setNotificationChannelAsync(ALERTS_CHANNEL_ID, {
        name: 'Alertas del equipo',
        description:
          'Alertas de rastreo inactivo, señal perdida, solicitudes vencidas y resumen diario.',
        importance: AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#FFC857',
        lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
        sound: 'default',
        enableVibrate: true,
        enableLights: true,
        showBadge: true,
      });
    }

    let status = (await Notifications.getPermissionsAsync()).status;
    if (status !== 'granted') {
      status = (await Notifications.requestPermissionsAsync()).status;
    }

    if (status !== 'granted') {
      return {
        token: null,
        state: 'denied',
        message:
          'Activa el permiso de notificaciones para recibir avisos de solicitudes y ubicaciones.',
      };
    }

    const projectId =
      (Constants.expoConfig?.extra?.eas?.projectId as string | undefined) ??
      Constants.easConfig?.projectId;
    if (!projectId) {
      return {
        token: null,
        state: 'error',
        message: 'Falta el identificador del proyecto Expo para las notificaciones.',
      };
    }

    const result = await Notifications.getExpoPushTokenAsync({ projectId });
    if (!result.data) {
      return {
        token: null,
        state: 'error',
        message: 'El servicio de notificaciones no devolvió un token.',
      };
    }

    return { token: result.data, state: 'active' };
  } catch (error) {
    return {
      token: null,
      state: 'error',
      message:
        error instanceof Error
          ? error.message
          : 'No se pudieron activar las notificaciones en este dispositivo.',
    };
  }
}

/** Comprueba el permiso de notificaciones sin pedirlo (p. ej. al volver a la app). */
export async function getPushPermissionStatus(): Promise<
  'granted' | 'denied' | 'undetermined'
> {
  if (Platform.OS === 'web') return 'denied';
  try {
    const settings = await Notifications.getPermissionsAsync();
    return settings.status;
  } catch {
    return 'denied';
  }
}

/**
 * Decide a quién va dirigida una notificación y qué pantalla debe abrirse al
 * tocarla. Las solicitudes son para el trabajador; los envíos recibidos, para
 * el administrador (abren el detalle del envío y, si faltara la URL, Fotos
 * filtrado por ese trabajador). La notificación de prueba abre Perfil.
 */
export function notificationDestinationFromData(
  data: Record<string, unknown> | null | undefined,
): NotificationDestination | null {
  if (!data) return null;
  const url = typeof data.url === 'string' && data.url ? data.url : null;

  if (data.type === 'request') {
    return {
      audience: 'employee',
      url: url ?? REQUEST_NOTIFICATION_URL,
    };
  }

  if (data.type === 'checkin') {
    if (url) return { audience: 'supervisor', url };
    const employeeId = typeof data.employeeId === 'string' ? data.employeeId : '';
    const query = employeeId ? `?employeeId=${encodeURIComponent(employeeId)}` : '';
    return {
      audience: 'supervisor',
      url: `${ADMIN_CHECKIN_NOTIFICATION_URL}${query}`,
    };
  }

  if (data.type === 'test') {
    return {
      audience: 'supervisor',
      url: url ?? '/(tabs)/perfil',
    };
  }

  if (data.type === 'daily-reminder') {
    return {
      audience: 'employee',
      url: url ?? '/(tabs)/index',
    };
  }

  if (data.type === 'smart-reminder' || data.type === 'worker_reminder') {
    return {
      audience: 'employee',
      url: url ?? '/(tabs)/index',
    };
  }

  if (data.type === 'admin_alert' || data.type === 'admin_summary') {
    return {
      audience: 'supervisor',
      url: url ?? '/(tabs)/index',
    };
  }

  return null;
}
