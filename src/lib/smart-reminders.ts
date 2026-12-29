import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { AndroidImportance, AndroidNotificationVisibility } from 'expo-notifications/build/NotificationChannelManager.types';
import { Platform } from 'react-native';

import { localDateKey } from './routes';
import {
  buildSmartReminderPlan,
  DAY_SUMMARY_REMINDER_MINUTE,
  INACTIVE_TRACKING_REMINDER_MINUTE,
  PRE_CLOSE_REMINDER_MINUTE,
  SMART_REMINDER_COPY,
  type SmartReminderKind,
} from './workday';

/**
 * Recordatorios inteligentes del recorrido diario en el teléfono del
 * trabajador:
 * - 7:30 a. m.: saludo diario (lo gestiona `ensureDailyRouteReminder`).
 * - 7:45 a. m.: aviso solo si el rastreo sigue inactivo (se cancela si activa
 *   antes de esa hora; si abre la app más tarde, aviso inmediato una vez/día).
 * - 4:30 p. m.: aviso antes del cierre (4:45 p. m.).
 * - 5:00 p. m.: resumen del día.
 *
 * Todo es local y no depende de red. En web no aplica.
 */

export const SMART_REMINDER_TYPE = 'smart-reminder';
export const SMART_REMINDER_CHANNEL_ID = 'recordatorios';

const NOTIFIED_KEY_PREFIX = 'ronda.route.smartNotified.';

export type SmartReminderResult = {
  supported: boolean;
  scheduled: boolean;
  reason: 'scheduled' | 'denied' | 'unsupported' | 'error';
  message?: string;
};

function dateKey(now: Date): string {
  return localDateKey(now);
}

function notifiedKey(employeeId: string): string {
  return `${NOTIFIED_KEY_PREFIX}${employeeId}`;
}

async function configureSmartReminderChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(SMART_REMINDER_CHANNEL_ID, {
    name: 'Recordatorios del recorrido',
    description:
      'Avisos amables del recorrido diario: inicio, rastreo inactivo, cierre y resumen.',
    importance: AndroidImportance.DEFAULT,
    lightColor: '#2DF0B5',
    lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
    sound: 'default',
    enableVibrate: false,
    showBadge: false,
  });
}

type SmartScheduled = {
  identifier: string;
  kind: SmartReminderKind;
  dateKey?: string;
};

async function getSmartScheduled(): Promise<SmartScheduled[]> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const list: SmartScheduled[] = [];
  for (const item of scheduled) {
    const data = item.content?.data as Record<string, unknown> | undefined;
    if (data?.type !== SMART_REMINDER_TYPE) continue;
    const kind = data.kind;
    if (kind !== 'inactive' && kind !== 'closing' && kind !== 'summary') continue;
    list.push({
      identifier: item.identifier,
      kind,
      dateKey: typeof data.dateKey === 'string' ? data.dateKey : undefined,
    });
  }
  return list;
}

function localTimeToday(now: Date, minuteOfDay: number): Date {
  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    Math.floor(minuteOfDay / 60),
    minuteOfDay % 60,
    0,
    0,
  );
}

function notificationContent(kind: SmartReminderKind, extra?: Record<string, unknown>) {
  const copy = SMART_REMINDER_COPY[kind];
  return {
    title: copy.title,
    body: copy.body,
    sound: 'default' as const,
    data: {
      type: SMART_REMINDER_TYPE,
      kind,
      url: '/(tabs)/index',
      ...extra,
    },
  };
}

async function scheduleDaily(
  kind: 'closing' | 'summary',
  minuteOfDay: number,
): Promise<void> {
  const trigger: Notifications.DailyTriggerInput = {
    type: Notifications.SchedulableTriggerInputTypes.DAILY,
    hour: Math.floor(minuteOfDay / 60),
    minute: minuteOfDay % 60,
    ...(Platform.OS === 'android'
      ? { channelId: SMART_REMINDER_CHANNEL_ID }
      : {}),
  };
  await Notifications.scheduleNotificationAsync({
    content: notificationContent(kind),
    trigger,
  });
}

/**
 * Sincroniza los recordatorios inteligentes con el estado actual del rastreo.
 * Se puede llamar con frecuencia (al abrir la app, al cambiar el rastreo y
 * cada minuto mientras la app está activa): es idempotente.
 */
export async function ensureSmartRouteReminders(options: {
  employeeId: string;
  trackingActive: boolean;
  now?: Date;
  requestPermission?: boolean;
  /** Permite programar notificaciones inmediatas (por defecto true). */
  allowImmediate?: boolean;
}): Promise<SmartReminderResult> {
  if (Platform.OS === 'web' || !options.employeeId) {
    return { supported: false, scheduled: false, reason: 'unsupported' };
  }

  try {
    await configureSmartReminderChannel();

    let permission = await Notifications.getPermissionsAsync();
    if (permission.status !== 'granted' && options.requestPermission) {
      permission = await Notifications.requestPermissionsAsync();
    }
    if (permission.status !== 'granted') {
      return { supported: true, scheduled: false, reason: 'denied' };
    }

    const now = options.now ?? new Date();
    const today = dateKey(now);
    const stored = await AsyncStorage.getItem(notifiedKey(options.employeeId)).catch(
      () => null,
    );
    const notifiedToday = stored === today;

    const plan = buildSmartReminderPlan(now, {
      trackingActive: options.trackingActive,
      inactiveNotifiedToday: notifiedToday,
    });

    const scheduled = await getSmartScheduled();
    const hasClosing = scheduled.some((item) => item.kind === 'closing');
    const hasSummary = scheduled.some((item) => item.kind === 'summary');
    if (plan.ensureClosingDaily && !hasClosing) {
      await scheduleDaily('closing', PRE_CLOSE_REMINDER_MINUTE);
    }
    if (plan.ensureSummaryDaily && !hasSummary) {
      await scheduleDaily('summary', DAY_SUMMARY_REMINDER_MINUTE);
    }

    const inactiveForToday = scheduled.filter(
      (item) => item.kind === 'inactive' && item.dateKey === today,
    );

    if (plan.cancelInactive) {
      for (const item of scheduled.filter((entry) => entry.kind === 'inactive')) {
        await Notifications.cancelScheduledNotificationAsync(item.identifier).catch(
          () => undefined,
        );
      }
    } else if (plan.scheduleInactive && inactiveForToday.length === 0) {
      const target = localTimeToday(now, INACTIVE_TRACKING_REMINDER_MINUTE);
      if (target.getTime() > now.getTime()) {
        const trigger: Notifications.DateTriggerInput = {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: target,
          ...(Platform.OS === 'android'
            ? { channelId: SMART_REMINDER_CHANNEL_ID }
            : {}),
        };
        await Notifications.scheduleNotificationAsync({
          content: notificationContent('inactive', { dateKey: today }),
          trigger,
        });
      }
    }

    if (
      plan.notifyInactiveNow &&
      !notifiedToday &&
      options.allowImmediate !== false
    ) {
      await Notifications.scheduleNotificationAsync({
        content: notificationContent('inactive', { dateKey: today, immediate: true }),
        trigger: null,
      });
      await AsyncStorage.setItem(notifiedKey(options.employeeId), today).catch(
        () => undefined,
      );
    }

    return { supported: true, scheduled: true, reason: 'scheduled' };
  } catch (error) {
    console.warn('No se pudieron programar los recordatorios inteligentes:', error);
    return {
      supported: true,
      scheduled: false,
      reason: 'error',
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Cancela todos los recordatorios inteligentes (al cerrar sesión). */
export async function cancelSmartRouteReminders(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    for (const item of scheduled) {
      const data = item.content?.data as Record<string, unknown> | undefined;
      if (data?.type !== SMART_REMINDER_TYPE) continue;
      await Notifications.cancelScheduledNotificationAsync(item.identifier).catch(
        () => undefined,
      );
    }
  } catch (error) {
    console.warn('No se pudieron cancelar los recordatorios inteligentes:', error);
  }
}
