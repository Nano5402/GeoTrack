// Debe importarse primero para registrar la tarea de ubicación en segundo
// plano en el ámbito global, incluso cuando Android arranca en modo headless.
import '@/lib/route-tracking';

import { Stack, router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { BootScreen } from '@/components/BootScreen';
import { AppProvider } from '@/context/AppProvider';
import { UpdateProvider } from '@/context/UpdateProvider';
import { useApp } from '@/hooks/useApp';
import {
  configureNotificationHandler,
  notificationDestinationFromData,
  type NotificationAudience,
} from '@/lib/push';
import { colors } from '@/theme';

configureNotificationHandler();

/**
 * Escucha las notificaciones push: al tocar una solicitud abre la pestaña
 * Solicitudes del trabajador; al tocar un envío recibido abre el detalle del
 * envío; al tocar la notificación de prueba abre Perfil. Si la app está
 * abierta, refresca los datos.
 */
function NotificationRouter() {
  const { booting, profile, refresh } = useApp();
  const [pending, setPending] = useState<{
    id: string;
    url: string;
    audience: NotificationAudience;
  } | null>(null);
  const handledIds = useRef<Set<string>>(new Set());
  const navigatedId = useRef<string | null>(null);
  const refreshRef = useRef(refresh);

  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    if (Platform.OS === 'web') return;

    const handleResponse = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const request = response.notification.request;
      if (handledIds.current.has(request.identifier)) return;
      const destination = notificationDestinationFromData(
        request.content.data as Record<string, unknown> | undefined,
      );
      if (!destination) return;
      handledIds.current.add(request.identifier);
      setPending({ id: request.identifier, ...destination });
      void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
    };

    void Notifications.getLastNotificationResponseAsync()
      .then(handleResponse)
      .catch(() => undefined);
    const responseSubscription =
      Notifications.addNotificationResponseReceivedListener(handleResponse);
    const receivedSubscription = Notifications.addNotificationReceivedListener(() => {
      void refreshRef.current();
    });

    return () => {
      responseSubscription.remove();
      receivedSubscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!pending || booting || !profile) return;
    if (navigatedId.current === pending.id) return;
    navigatedId.current = pending.id;
    if (profile.role !== pending.audience) return;
    router.push(pending.url as Parameters<typeof router.push>[0]);
  }, [booting, pending, profile]);

  return null;
}

function RootNavigator() {
  const { booting } = useApp();

  if (booting) {
    return <BootScreen label="Restaurando sesión" />;
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
        animation: 'fade',
      }}
    >
      <Stack.Screen name="login" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen
        name="checkin"
        options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }}
      />
      <Stack.Screen name="visita/[id]" options={{ animation: 'slide_from_right' }} />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <UpdateProvider>
          <StatusBar style="light" />
          <NotificationRouter />
          <RootNavigator />
        </UpdateProvider>
      </AppProvider>
    </SafeAreaProvider>
  );
}
