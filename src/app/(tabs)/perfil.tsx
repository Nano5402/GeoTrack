import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { ModalSheet } from '@/components/ModalSheet';
import { AppHeader } from '@/components/AppHeader';
import { Screen } from '@/components/Screen';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Divider,
  HudCorners,
  HudLabel,
} from '@/components/ui';
import { useApp } from '@/hooks/useApp';
import { useAppUpdates } from '@/hooks/useAppUpdates';
import { APP_ENV, isPreProduction } from '@/lib/env';
import { formatDateTime, formatRelative } from '@/lib/geo';
import type { PushLogEntry } from '@/lib/types';
import { MAX_ACCURACY_M } from '@/lib/verification';
import { colors, radius, spacing, typography } from '@/theme';

type NoticeTone = 'ok' | 'warn' | 'error';

function pushLogStatus(status: string): {
  label: string;
  tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
} {
  switch (status) {
    case 'delivered':
      return { label: 'Entregada', tone: 'success' };
    case 'partial':
      return { label: 'Parcial', tone: 'warning' };
    case 'failed':
      return { label: 'Fallida', tone: 'danger' };
    case 'queue_error':
      return { label: 'Error al encolar', tone: 'danger' };
    case 'timeout':
      return { label: 'Sin respuesta', tone: 'warning' };
    case 'no_tokens':
      return { label: 'Sin dispositivos', tone: 'neutral' };
    case 'queued':
      return { label: 'En cola', tone: 'info' };
    default:
      return { label: status || 'Desconocido', tone: 'neutral' };
  }
}

function pushLogKind(kind: string): string {
  switch (kind) {
    case 'checkin':
      return 'Ubicación';
    case 'request':
      return 'Solicitud';
    case 'request_reminder':
      return 'Recordatorio';
    case 'test':
      return 'Prueba';
    default:
      return kind;
  }
}

export default function ProfileScreen() {
  const {
    profile,
    mode,
    signOut,
    resetDemo,
    actionLoading,
    isSupabaseConfigured,
    pushState,
    enableNotifications,
    sendTestPush,
    fetchPushLogs,
  } = useApp();

  const version = Constants.expoConfig?.version ?? '1.0.0';
  const [confirm, setConfirm] = useState<'signout' | 'reset' | null>(null);
  const isAdmin = profile?.role === 'supervisor';
  const canDiagnosePush = isAdmin && mode === 'remote';
  const [testingPush, setTestingPush] = useState(false);
  const [pushTestNotice, setPushTestNotice] = useState<{
    tone: NoticeTone;
    text: string;
  } | null>(null);
  const [pushLogs, setPushLogs] = useState<PushLogEntry[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);

  const loadPushLogs = useCallback(
    async (quiet = false) => {
      if (!canDiagnosePush) return;
      if (!quiet) setLogsLoading(true);
      setLogsError(null);
      try {
        const entries = await fetchPushLogs(25);
        setPushLogs(entries);
      } catch (error) {
        setLogsError(
          error instanceof Error
            ? error.message
            : 'No se pudo cargar el registro de notificaciones.',
        );
      } finally {
        if (!quiet) setLogsLoading(false);
      }
    },
    [canDiagnosePush, fetchPushLogs],
  );

  useFocusEffect(
    useCallback(() => {
      if (!canDiagnosePush) return;
      let cancelled = false;
      const initial = setTimeout(() => {
        if (!cancelled) void loadPushLogs(true);
      }, 0);
      const timer = setInterval(() => {
        if (!cancelled) void loadPushLogs(true);
      }, 15_000);
      return () => {
        cancelled = true;
        clearTimeout(initial);
        clearInterval(timer);
      };
    }, [canDiagnosePush, loadPushLogs]),
  );

  const handleTestPush = async () => {
    if (testingPush) return;
    setTestingPush(true);
    setPushTestNotice(null);
    try {
      const result = await sendTestPush();
      if (result.devices === 0) {
        setPushTestNotice({
          tone: 'warn',
          text: 'Este administrador aún no tiene dispositivos registrados para push. Activa las notificaciones en un teléfono y vuelve a intentarlo.',
        });
      } else if (result.queued) {
        setPushTestNotice({
          tone: 'ok',
          text: `Notificación de prueba enviada a ${result.devices} dispositivo${result.devices === 1 ? '' : 's'}. Debería llegar en unos segundos.`,
        });
      } else {
        setPushTestNotice({
          tone: 'error',
          text: 'No se pudo encolar la notificación de prueba. Revisa la configuración de pg_net en Supabase.',
        });
      }
      await loadPushLogs(true);
    } catch (error) {
      setPushTestNotice({
        tone: 'error',
        text:
          error instanceof Error
            ? error.message
            : 'No se pudo enviar la notificación de prueba.',
      });
    } finally {
      setTestingPush(false);
    }
  };
  const {
    checking: checkingUpdates,
    currentVersion,
    nativeBuild,
    otaSummary,
    checkNow: checkUpdates,
  } = useAppUpdates();
  const [updateMessage, setUpdateMessage] = useState<{
    tone: 'ok' | 'error';
    text: string;
  } | null>(null);

  const confirmSignOut = () => setConfirm('signout');
  const confirmReset = () => setConfirm('reset');

  const handleCheckUpdates = async () => {
    setUpdateMessage(null);
    const result = await checkUpdates();
    if (result === 'up-to-date') {
      setUpdateMessage({ tone: 'ok', text: 'Tienes la última versión instalada.' });
    } else if (result === 'error') {
      setUpdateMessage({
        tone: 'error',
        text: 'No se pudo comprobar si hay actualizaciones. Revisa tu conexión e inténtalo de nuevo.',
      });
    }
  };

  const pushMeta = (() => {
    switch (pushState.state) {
      case 'active':
        return {
          icon: 'notifications' as const,
          color: colors.primary,
          title: 'Notificaciones activas',
          text: isAdmin
            ? 'Recibirás un aviso en este teléfono cada vez que un trabajador envíe su ubicación, incluso con la app cerrada. Al tocarlo se abre el detalle del envío.'
            : 'Recibirás un aviso en este teléfono cuando tu administrador te solicite una foto de ubicación, incluso con la app cerrada. Al tocarlo se abre Solicitudes.',
        };
      case 'registering':
        return {
          icon: 'notifications-outline' as const,
          color: colors.info,
          title: 'Activando notificaciones…',
          text: isAdmin
            ? 'Estamos registrando este dispositivo para avisarte cuando tu equipo envíe su ubicación.'
            : 'Estamos registrando este dispositivo para avisarte de nuevas solicitudes.',
        };
      case 'denied':
        return {
          icon: 'notifications-off-outline' as const,
          color: colors.warning,
          title: 'Notificaciones desactivadas',
          text:
            pushState.message ??
            (isAdmin
              ? 'Activa el permiso de notificaciones para enterarte cuando tu equipo envíe su ubicación.'
              : 'Activa el permiso de notificaciones para enterarte cuando te pidan una foto.'),
        };
      case 'error':
        return {
          icon: 'alert-circle-outline' as const,
          color: colors.danger,
          title: 'No se pudieron activar',
          text:
            pushState.message ??
            'Revisa tu conexión e inténtalo de nuevo. Si el problema continúa, reinstala la app.',
        };
      case 'unavailable':
        return {
          icon: 'notifications-off-outline' as const,
          color: colors.muted,
          title: 'Avisos push no disponibles',
          text:
            pushState.message ??
            'Las notificaciones push solo funcionan en la app para Android o iOS con sesión real.',
        };
      default:
        return {
          icon: 'notifications-outline' as const,
          color: colors.muted,
          title: 'Notificaciones push',
          text: isAdmin
            ? 'Activa los avisos para recibir una notificación cada vez que un trabajador envíe su ubicación.'
            : 'Activa los avisos para recibir un recordatorio cuando te soliciten una ubicación.',
        };
    }
  })();

  const runConfirmed = () => {
    const action = confirm;
    setConfirm(null);
    if (action === 'signout') void signOut();
    if (action === 'reset') void resetDemo();
  };

  return (
    <Screen>
      <AppHeader
        title="Perfil"
        section="CUENTA"
        subtitle="Tu cuenta, notificaciones y configuración."
      />

      <Card style={styles.profileCard}>
        <HudCorners size={12} inset={-1} color="rgba(56, 217, 255, 0.38)" />
        <View style={styles.profileRow}>
          <Avatar name={profile?.fullName ?? 'GeoTrack'} size={72} status="online" />
          <View style={styles.flex}>
            <HudLabel
              label="Cuenta · GeoTrack"
              color={colors.cyan}
              style={styles.profileLabel}
            />
            <Text style={styles.name}>{profile?.fullName ?? 'Sin sesión'}</Text>
            <Text style={styles.email}>@{profile?.username ?? 'usuario'}</Text>
            <View style={styles.badgeRow}>
              <Badge
                label={isAdmin ? 'Administrador' : 'Trabajador'}
                tone={isAdmin ? 'info' : 'neutral'}
                icon={isAdmin ? 'shield-outline' : 'person-outline'}
              />
              <Badge
                label={mode === 'demo' ? 'Demo' : 'Cuenta real'}
                tone={mode === 'demo' ? 'warning' : 'success'}
              />
            </View>
          </View>
        </View>

        {profile?.phone ? (
          <View style={styles.phoneRow}>
            <Ionicons name="call-outline" size={15} color={colors.faint} />
            <Text style={styles.phone}>{profile.phone}</Text>
          </View>
        ) : null}
      </Card>

      {Platform.OS !== 'web' ? (
        <View style={styles.section}>
          <HudLabel label="Notificaciones" color={colors.primary} />
          <Card style={styles.modeCard}>
            <View style={styles.modeHeader}>
              <View style={[styles.modeIcon, { backgroundColor: `${pushMeta.color}22` }]}>
                <Ionicons name={pushMeta.icon} size={20} color={pushMeta.color} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.modeTitle}>{pushMeta.title}</Text>
                <Text style={styles.modeText}>{pushMeta.text}</Text>
              </View>
            </View>

            {profile && pushState.state === 'denied' ? (
              <View style={styles.pushActions}>
                <Button
                  label="Abrir ajustes"
                  icon="settings-outline"
                  variant="secondary"
                  onPress={() => void Linking.openSettings()}
                  style={styles.flex}
                />
                <Button
                  label="Reintentar"
                  icon="refresh-outline"
                  variant="ghost"
                  onPress={() => void enableNotifications()}
                  style={styles.flex}
                />
              </View>
            ) : null}

            {profile && (pushState.state === 'error' || pushState.state === 'idle') ? (
              <Button
                label="Activar notificaciones"
                icon="notifications-outline"
                variant="secondary"
                onPress={() => void enableNotifications()}
              />
            ) : null}
          </Card>
        </View>
      ) : null}

      {canDiagnosePush ? (
        <View style={styles.section}>
          <HudLabel label="Diagnóstico de notificaciones" color={colors.cyan} />
          <Card style={styles.modeCard}>
            <View style={styles.modeHeader}>
              <View style={[styles.modeIcon, { backgroundColor: colors.infoSoft }]}>
                <Ionicons name="pulse-outline" size={20} color={colors.info} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.modeTitle}>Estado de los avisos push</Text>
                <Text style={styles.modeText}>
                  Envía una notificación de prueba a tus dispositivos y revisa el
                  resultado de los últimos envíos (ubicaciones, solicitudes,
                  recordatorios y pruebas).
                </Text>
              </View>
            </View>

            <Button
              label="Enviar notificación de prueba"
              icon="paper-plane-outline"
              variant="secondary"
              loading={testingPush}
              disabled={testingPush}
              onPress={() => void handleTestPush()}
            />

            {pushTestNotice ? (
              <View
                style={[
                  styles.updateMessage,
                  {
                    backgroundColor:
                      pushTestNotice.tone === 'ok'
                        ? colors.primarySoft
                        : pushTestNotice.tone === 'warn'
                          ? colors.warningSoft
                          : colors.dangerSoft,
                  },
                ]}
              >
                <Ionicons
                  name={
                    pushTestNotice.tone === 'ok'
                      ? 'checkmark-circle-outline'
                      : pushTestNotice.tone === 'warn'
                        ? 'alert-circle-outline'
                        : 'close-circle-outline'
                  }
                  size={15}
                  color={
                    pushTestNotice.tone === 'ok'
                      ? colors.primary
                      : pushTestNotice.tone === 'warn'
                        ? colors.warning
                        : colors.danger
                  }
                />
                <Text
                  style={[
                    styles.updateMessageText,
                    {
                      color:
                        pushTestNotice.tone === 'ok'
                          ? colors.primary
                          : pushTestNotice.tone === 'warn'
                            ? colors.warning
                            : colors.danger,
                    },
                  ]}
                >
                  {pushTestNotice.text}
                </Text>
              </View>
            ) : null}

            <Divider style={styles.divider} />

            <View style={styles.logHeader}>
              <Text style={styles.logTitle}>Últimos envíos</Text>
              <Pressable
                onPress={() => void loadPushLogs()}
                disabled={logsLoading}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Actualizar registro de notificaciones"
              >
                <Text style={styles.logRefresh}>
                  {logsLoading ? 'Actualizando…' : 'Actualizar'}
                </Text>
              </Pressable>
            </View>

            {logsError ? (
              <View style={styles.logError}>
                <Ionicons name="alert-circle-outline" size={15} color={colors.danger} />
                <Text style={styles.logErrorText}>{logsError}</Text>
              </View>
            ) : null}

            {pushLogs.length === 0 ? (
              <Text style={styles.logEmpty}>
                {logsLoading
                  ? 'Cargando registro…'
                  : 'Todavía no hay envíos push registrados.'}
              </Text>
            ) : (
              <View style={styles.logList}>
                {pushLogs.map((entry) => {
                  const status = pushLogStatus(entry.status);
                  const failureDetail =
                    entry.responseBody && entry.status !== 'delivered'
                      ? entry.responseBody.replace(/\s+/g, ' ').slice(0, 140)
                      : null;
                  return (
                    <View key={entry.id} style={styles.logItem}>
                      <View style={styles.logItemTop}>
                        <View style={styles.flex}>
                          <Text style={styles.logItemTitle} numberOfLines={1}>
                            {entry.title || 'Notificación'}
                          </Text>
                          <Text style={styles.logItemMeta} numberOfLines={1}>
                            {pushLogKind(entry.kind)} · {formatRelative(entry.createdAt)}
                            {entry.targetCount > 0
                              ? ` · ${entry.targetCount} dispositivo${entry.targetCount === 1 ? '' : 's'}`
                              : ''}
                            {entry.targetName ? ` · ${entry.targetName}` : ''}
                          </Text>
                        </View>
                        <Badge label={status.label} tone={status.tone} />
                      </View>
                      <Text style={styles.logItemBody} numberOfLines={2}>
                        {entry.body}
                      </Text>
                      <Text style={styles.logItemDate}>
                        {formatDateTime(entry.createdAt)}
                        {entry.responseStatus ? ` · HTTP ${entry.responseStatus}` : ''}
                      </Text>
                      {failureDetail ? (
                        <Text style={styles.logItemDetail} numberOfLines={2}>
                          {failureDetail}
                        </Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            )}

            <Text style={styles.logHint}>
              El registro se actualiza cada 15 segundos consultando la respuesta de
              Expo Push. Si un envío permanece «En cola», pulsa Actualizar.
            </Text>
          </Card>
        </View>
      ) : null}

      <View style={styles.section}>
        <HudLabel label="Cómo funciona la ubicación" color={colors.cyan} />
        <Card style={styles.siteCard}>
          <View style={styles.siteHeader}>
            <View style={styles.siteIcon}>
              <Ionicons name="location" size={20} color={colors.primary} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.siteName}>Sin sedes ni radios fijos</Text>
              <Text style={styles.siteAddress}>
                No necesitas estar en un punto predefinido. Registramos las coordenadas
                exactas de donde estés en el momento de la foto.
              </Text>
            </View>
          </View>
          <View style={styles.siteMeta}>
            <Text style={styles.siteMetaText}>
              Se intenta ±{MAX_ACCURACY_M} m; si no hay señal, se registra ubicación
              aproximada
            </Text>
            <Text style={styles.siteMetaText}>GPS real, sin simulación</Text>
          </View>
        </Card>
      </View>

      {Platform.OS !== 'web' ? (
        <View style={styles.section}>
          <HudLabel label="Actualizaciones" color={colors.cyan} />
          <Card style={styles.modeCard}>
            <View style={styles.modeHeader}>
              <View style={[styles.modeIcon, { backgroundColor: colors.primarySoft }]}>
                <Ionicons name="cloud-download-outline" size={20} color={colors.primary} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.modeTitle}>
                  GeoTrack v{currentVersion}
                  {nativeBuild ? ` (build ${nativeBuild})` : ''}
                </Text>
                {otaSummary ? (
                  <Text style={styles.logItemDate}>{otaSummary}</Text>
                ) : null}
                <Text style={styles.modeText}>
                  GeoTrack comprueba al abrir la app si hay una versión nueva y te avisa para
                  instalarla.
                </Text>
              </View>
            </View>

            <Button
              label="Buscar actualizaciones"
              icon="refresh-outline"
              variant="secondary"
              loading={checkingUpdates}
              onPress={() => void handleCheckUpdates()}
            />

            {updateMessage ? (
              <View
                style={[
                  styles.updateMessage,
                  {
                    backgroundColor:
                      updateMessage.tone === 'ok' ? colors.primarySoft : colors.dangerSoft,
                  },
                ]}
              >
                <Ionicons
                  name={
                    updateMessage.tone === 'ok'
                      ? 'checkmark-circle-outline'
                      : 'alert-circle-outline'
                  }
                  size={15}
                  color={updateMessage.tone === 'ok' ? colors.primary : colors.danger}
                />
                <Text
                  style={[
                    styles.updateMessageText,
                    { color: updateMessage.tone === 'ok' ? colors.primary : colors.danger },
                  ]}
                >
                  {updateMessage.text}
                </Text>
              </View>
            ) : null}
          </Card>
        </View>
      ) : null}

      <View style={styles.section}>
        <HudLabel label="Datos y privacidad" color={colors.primary} />
        <Card style={styles.modeCard}>
          <View style={styles.modeHeader}>
            <View
              style={[
                styles.modeIcon,
                {
                  backgroundColor:
                    mode === 'demo' ? colors.warningSoft : colors.primarySoft,
                },
              ]}
            >
              <Ionicons
                name={mode === 'demo' ? 'flask-outline' : 'cloud-done-outline'}
                size={20}
                color={mode === 'demo' ? colors.warning : colors.primary}
              />
            </View>
            <View style={styles.flex}>
              <Text style={styles.modeTitle}>
                {mode === 'demo' ? 'Modo demo local' : 'Supabase conectado'}
              </Text>
              <Text style={styles.modeText}>
                {mode === 'demo'
                  ? 'Los envíos y fotos se guardan solo en este dispositivo. Nada se envía a un servidor.'
                  : 'Los envíos se guardan de forma privada y tu supervisor puede revisarlos según su rol.'}
              </Text>
            </View>
          </View>

          <Divider style={styles.divider} />

          <View style={styles.privacyRow}>
            <Ionicons name="shield-checkmark-outline" size={18} color={colors.primary} />
            <Text style={styles.privacyText}>
              GeoTrack solicita tu ubicación al abrir la app, al enviar evidencias y
              durante el recorrido diario (7:30 a. m. a 4:45 p. m., hora local). La foto
              se almacena junto con la hora, las coordenadas exactas y la precisión del
              GPS.
            </Text>
          </View>

          {mode === 'demo' ? (
            <Button
              label="Reiniciar datos demo"
              icon="refresh-outline"
              variant="secondary"
              loading={actionLoading}
              onPress={confirmReset}
            />
          ) : null}

          {isPreProduction ? (
            <View style={styles.configHint}>
              <Ionicons name="flask-outline" size={16} color={colors.warning} />
              <Text style={styles.configText}>
                Entorno de pruebas{mode === 'remote' && APP_ENV ? ` (${APP_ENV})` : ''}: los
                datos de esta sesión no son de producción.
              </Text>
            </View>
          ) : null}

          {!isSupabaseConfigured ? (
            <View style={styles.configHint}>
              <Ionicons name="link-outline" size={16} color={colors.info} />
              <Text style={styles.configText}>
                Para conectar tu backend, añade las claves de Supabase en .env.local y
                reinicia la app.
              </Text>
            </View>
          ) : null}
        </Card>
      </View>

      <Button
        label="Cerrar sesión"
        icon="log-out-outline"
        variant="danger"
        loading={actionLoading}
        onPress={confirmSignOut}
        style={styles.signOut}
      />

      <Text style={styles.version}>GeoTrack v{version}</Text>

      <ModalSheet
        visible={confirm !== null}
        onClose={() => {
          if (!actionLoading) setConfirm(null);
        }}
        title={confirm === 'signout' ? 'Cerrar sesión' : 'Reiniciar demo'}
        subtitle={
          confirm === 'signout'
            ? '¿Seguro que quieres salir de GeoTrack?'
            : 'Se borrarán los envíos y solicitudes que hayas creado en este dispositivo y volverán los datos de ejemplo.'
        }
      >
        <Button
          label={confirm === 'signout' ? 'Sí, cerrar sesión' : 'Sí, reiniciar demo'}
          icon={confirm === 'signout' ? 'log-out-outline' : 'refresh-outline'}
          variant="danger"
          size="lg"
          loading={actionLoading}
          onPress={runConfirmed}
        />
        <Button
          label="Cancelar"
          variant="secondary"
          size="lg"
          disabled={actionLoading}
          onPress={() => setConfirm(null)}
        />
      </ModalSheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  header: {
    marginBottom: spacing.xl,
    gap: 4,
  },
  title: {
    color: colors.text,
    fontSize: typography.hero,
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  subtitle: {
    color: colors.muted,
    fontSize: typography.small,
    lineHeight: 19,
  },
  profileCard: {
    gap: spacing.lg,
    borderColor: 'rgba(56, 217, 255, 0.24)',
    position: 'relative',
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  profileLabel: {
    marginBottom: 2,
  },
  name: {
    color: colors.text,
    fontSize: typography.heading + 1,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  email: {
    color: colors.muted,
    fontSize: typography.small,
    marginTop: 2,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: spacing.sm,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSoft,
  },
  phone: {
    color: colors.textSoft,
    fontSize: typography.small,
    fontVariant: ['tabular-nums'],
  },
  section: {
    marginTop: spacing.xxl,
    gap: spacing.md,
  },
  sectionTitle: {
    color: colors.muted,
    fontSize: typography.tiny,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.9,
    marginLeft: 2,
  },
  siteCard: {
    gap: spacing.md,
  },
  siteHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  siteIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  siteName: {
    color: colors.text,
    fontSize: typography.body,
    fontWeight: '700',
  },
  siteAddress: {
    color: colors.muted,
    fontSize: typography.tiny,
    lineHeight: 16,
    marginTop: 1,
  },
  siteMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  siteMetaText: {
    color: colors.faint,
    fontSize: typography.tiny,
    fontVariant: ['tabular-nums'],
  },
  modeCard: {
    gap: spacing.md,
  },
  modeHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  modeIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeTitle: {
    color: colors.text,
    fontSize: typography.body,
    fontWeight: '700',
  },
  modeText: {
    color: colors.muted,
    fontSize: typography.tiny,
    lineHeight: 16,
    marginTop: 2,
  },
  divider: {
    marginVertical: 0,
  },
  pushActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  privacyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  privacyText: {
    flex: 1,
    color: colors.textSoft,
    fontSize: typography.tiny,
    lineHeight: 17,
  },
  configHint: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.infoSoft,
  },
  configText: {
    flex: 1,
    color: colors.textSoft,
    fontSize: typography.tiny,
    lineHeight: 16,
  },
  updateMessage: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
  },
  updateMessageText: {
    flex: 1,
    fontSize: typography.tiny,
    lineHeight: 16,
    fontWeight: '600',
  },
  logHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  logTitle: {
    color: colors.textSoft,
    fontSize: typography.small,
    fontWeight: '700',
  },
  logRefresh: {
    color: colors.primary,
    fontSize: typography.tiny,
    fontWeight: '700',
  },
  logError: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.dangerSoft,
  },
  logErrorText: {
    flex: 1,
    color: colors.danger,
    fontSize: typography.tiny,
    lineHeight: 16,
  },
  logEmpty: {
    color: colors.muted,
    fontSize: typography.tiny,
    lineHeight: 17,
  },
  logList: {
    gap: spacing.sm,
  },
  logItem: {
    gap: 3,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
  },
  logItemTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  logItemTitle: {
    color: colors.text,
    fontSize: typography.tiny,
    fontWeight: '700',
  },
  logItemMeta: {
    color: colors.faint,
    fontSize: 10,
    lineHeight: 14,
    marginTop: 1,
  },
  logItemBody: {
    color: colors.muted,
    fontSize: 10,
    lineHeight: 15,
  },
  logItemDate: {
    color: colors.faint,
    fontSize: 10,
    fontVariant: ['tabular-nums'],
  },
  logItemDetail: {
    color: colors.danger,
    fontSize: 10,
    lineHeight: 14,
  },
  logHint: {
    color: colors.faint,
    fontSize: 10,
    lineHeight: 14,
  },
  signOut: {
    marginTop: spacing.xxl,
  },
  version: {
    color: colors.faint,
    fontSize: typography.tiny,
    textAlign: 'center',
    marginTop: spacing.xl,
  },
});
