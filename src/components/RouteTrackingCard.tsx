import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { Badge, Button, Card, HudCorners, HudLabel, PulseDot } from '@/components/ui';
import { useApp } from '@/hooks/useApp';
import { formatRelative } from '@/lib/geo';
import {
  trackingReasonHint,
  trackingReasonLabel,
  trackingReasonTone,
} from '@/lib/routes';
import { getWorkdayStatus } from '@/lib/workday';
import { colors, hud, radius, spacing, typography } from '@/theme';

/**
 * Tarjeta persistente del trabajador con el estado del rastreo continuo del
 * recorrido diario: activo, permiso faltante (con acciones para concederlo) y
 * estado del recordatorio diario de las 7:30 a. m. El trayecto se registra
 * solo de 7:30 a. m. a 4:45 p. m. (hora local).
 */
export function RouteTrackingCard() {
  const {
    mode,
    tracking,
    enableRouteTracking,
    refreshRouteTracking,
    enableNotifications,
  } = useApp();
  const [enabling, setEnabling] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [notifBusy, setNotifBusy] = useState(false);

  const isRemote = mode === 'remote';

  if (!tracking.supported) {
    return (
      <Card style={styles.card}>
        <View style={styles.headerRow}>
          <View
            style={[
              styles.iconWrap,
              {
                backgroundColor: colors.infoSoft,
                borderColor: 'rgba(77, 184, 255, 0.32)',
              },
            ]}
          >
            <Ionicons name="navigate-outline" size={20} color={colors.info} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.title}>Recorrido diario</Text>
            <Text style={styles.hint}>
              {trackingReasonHint(tracking.reason)}
            </Text>
          </View>
        </View>
      </Card>
    );
  }

  const active = tracking.active;
  const workday = getWorkdayStatus(new Date(), { active });
  const recordingNow = active && workday.inWindow;
  const waiting = active && !workday.inWindow;
  const tone = recordingNow
    ? 'success'
    : waiting
      ? 'info'
      : trackingReasonTone(tracking.reason);
  const title = recordingNow
    ? 'Recorrido activo'
    : waiting
      ? workday.phase === 'before'
        ? 'Rastreo listo · fuera de horario'
        : 'Rastreo en espera · fuera de horario'
      : trackingReasonLabel(tracking.reason);
  const hint = waiting ? workday.detail : trackingReasonHint(tracking.reason);
  const borderColor = recordingNow
    ? 'rgba(45, 240, 181, 0.38)'
    : waiting
      ? 'rgba(77, 184, 255, 0.38)'
      : tone === 'danger'
        ? 'rgba(248, 113, 113, 0.4)'
        : 'rgba(251, 191, 36, 0.4)';
  const iconColor = recordingNow
    ? colors.primary
    : waiting
      ? colors.info
      : tone === 'danger'
        ? colors.danger
        : colors.warning;
  const iconBg = recordingNow
    ? colors.primarySoft
    : waiting
      ? colors.infoSoft
      : tone === 'danger'
        ? colors.dangerSoft
        : colors.warningSoft;

  const handleEnable = async () => {
    setEnabling(true);
    try {
      await enableRouteTracking();
    } finally {
      setEnabling(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshRouteTracking();
    } finally {
      setRefreshing(false);
    }
  };

  const handleEnableReminder = async () => {
    setNotifBusy(true);
    try {
      await enableNotifications();
    } finally {
      setNotifBusy(false);
    }
  };

  return (
    <Card style={[styles.card, { borderColor }]}>
      <View pointerEvents="none" style={[styles.statusRail, { backgroundColor: iconColor }]} />
      <HudCorners
        size={11}
        inset={-1}
        color={active ? 'rgba(45, 240, 181, 0.45)' : 'rgba(125, 211, 252, 0.18)'}
      />
      <View style={styles.headerRow}>
        <View
          style={[
            styles.iconWrap,
            { backgroundColor: iconBg, borderColor: `${iconColor}44` },
          ]}
        >
          {recordingNow ? (
            <PulseDot color={colors.primary} size={6} />
          ) : (
            <Ionicons
              name={
                waiting
                  ? 'moon-outline'
                  : tracking.reason === 'location_services_off'
                    ? 'location-outline'
                    : 'warning-outline'
              }
              size={20}
              color={iconColor}
            />
          )}
        </View>
        <View style={styles.flex}>
          <HudLabel label="Recorrido diario · GPS" color={iconColor} />
          <Text
            style={[
              styles.title,
              { color: recordingNow ? colors.text : iconColor },
            ]}
          >
            {title}
          </Text>
        </View>
        <Badge
          label={recordingNow ? 'En vivo' : waiting ? 'Fuera de horario' : 'Inactivo'}
          tone={
            recordingNow
              ? 'success'
              : waiting
                ? 'info'
                : tone === 'danger'
                  ? 'danger'
                  : 'warning'
          }
          icon={recordingNow ? 'radio-outline' : waiting ? 'moon-outline' : 'pause-outline'}
        />
      </View>

      <Text style={styles.hint}>{hint}</Text>
      {tracking.reminderScheduled ? (
        <View style={styles.reminderPlan}>
          <Ionicons name="notifications-outline" size={13} color={colors.info} />
          <Text style={styles.reminderPlanText}>
            Avisos del día: 7:30 inicio · 7:45 si el rastreo sigue inactivo · 4:30
            cierre · 5:00 resumen.
          </Text>
        </View>
      ) : null}

      {active ? (
        <View style={styles.telemetryGrid}>
          <View style={styles.telemetryCell}>
            <Ionicons name="time-outline" size={14} color={colors.cyan} />
            <Text style={styles.telemetryValue} numberOfLines={1}>
              {tracking.lastPointAt ? formatRelative(tracking.lastPointAt) : '—'}
            </Text>
            <Text style={styles.telemetryLabel}>Último punto</Text>
          </View>
          <View
            style={[
              styles.telemetryCell,
              tracking.pendingPoints > 0 && styles.telemetryCellAlert,
            ]}
          >
            <Ionicons
              name="cloud-upload-outline"
              size={14}
              color={tracking.pendingPoints > 0 ? colors.warning : colors.muted}
            />
            <Text
              style={[
                styles.telemetryValue,
                tracking.pendingPoints > 0 && { color: colors.warning },
              ]}
              numberOfLines={1}
            >
              {tracking.pendingPoints}
            </Text>
            <Text style={styles.telemetryLabel}>En cola</Text>
          </View>
          <View
            style={[
              styles.telemetryCell,
              !tracking.reminderScheduled && styles.telemetryCellAlert,
            ]}
          >
            <Ionicons
              name={
                tracking.reminderScheduled
                  ? 'notifications-outline'
                  : 'notifications-off-outline'
              }
              size={14}
              color={tracking.reminderScheduled ? colors.primary : colors.warning}
            />
            <Text
              style={[
                styles.telemetryValue,
                !tracking.reminderScheduled && { color: colors.warning },
              ]}
              numberOfLines={1}
            >
              7:30
            </Text>
            <Text style={styles.telemetryLabel}>Aviso diario</Text>
          </View>
        </View>
      ) : null}

      {active && tracking.pendingPoints > 0 ? (
        <View style={styles.detailRow}>
          <Ionicons name="cloud-upload-outline" size={14} color={colors.warning} />
          <Text style={[styles.detailText, { color: colors.warning }]}>
            {tracking.pendingPoints === 1
              ? '1 punto guardado sin conexión; se enviará automáticamente.'
              : `${tracking.pendingPoints} puntos guardados sin conexión; se enviarán automáticamente.`}
          </Text>
        </View>
      ) : null}

      {!active && isRemote ? (
        <View style={styles.stepsBox}>
          <View style={styles.stepRow}>
            <Ionicons name="phone-portrait-outline" size={14} color={colors.muted} />
            <Text style={styles.stepText}>
              El permiso se concede una sola vez. En Android elige «Permitir todo el
              tiempo» cuando se abran los ajustes de ubicación.
            </Text>
          </View>
          <View style={styles.stepRow}>
            <Ionicons name="battery-half-outline" size={14} color={colors.muted} />
            <Text style={styles.stepText}>
              Si tu teléfono detiene apps en segundo plano, desactiva la optimización de
              batería para GeoTrack en Ajustes.
            </Text>
          </View>
        </View>
      ) : null}

      {!tracking.reminderScheduled && isRemote ? (
        <View style={styles.reminderBox}>
          <View style={styles.reminderTextWrap}>
            <Ionicons
              name="notifications-outline"
              size={16}
              color={colors.warning}
            />
            <Text style={styles.reminderText}>
              {tracking.reminderScheduled
                ? ''
                : 'Activa las notificaciones para recibir el saludo de las 7:30 a. m., el aviso si el rastreo sigue inactivo a las 7:45, el pre-cierre de las 4:30 p. m., el resumen del día y las solicitudes.'}
            </Text>
          </View>
          <Button
            label={active ? 'Activar recordatorio' : 'Activar notificaciones'}
            icon="notifications-outline"
            variant="secondary"
            loading={notifBusy}
            onPress={() => void handleEnableReminder()}
            style={styles.smallButton}
          />
        </View>
      ) : null}

      {!active && isRemote ? (
        <View style={styles.actionsRow}>
          <Button
            label="Activar rastreo"
            icon="navigate"
            loading={enabling}
            onPress={() => void handleEnable()}
            style={styles.flex}
          />
          <Button
            label="Ajustes"
            icon="settings-outline"
            variant="secondary"
            onPress={() => void Linking.openSettings()}
          />
        </View>
      ) : null}

      {isRemote ? (
        <Button
          label="Actualizar estado"
          icon="refresh-outline"
          variant="ghost"
          loading={refreshing}
          onPress={() => void handleRefresh()}
          style={styles.refreshButton}
        />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.md,
    marginBottom: spacing.lg,
    backgroundColor: colors.surface,
    position: 'relative',
  },
  statusRail: {
    position: 'absolute',
    left: 0,
    top: 24,
    bottom: 24,
    width: 3,
    borderTopRightRadius: 2,
    borderBottomRightRadius: 2,
    shadowOpacity: 0.8,
    shadowRadius: 8,
  },
  flex: {
    flex: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  iconWrap: {
    width: 42,
    height: 42,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: colors.warning,
    fontSize: typography.body,
    fontWeight: '800',
    lineHeight: 20,
    marginTop: 2,
  },
  hint: {
    color: colors.textSoft,
    fontSize: typography.small,
    lineHeight: 19,
  },
  reminderPlan: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  reminderPlanText: {
    flex: 1,
    color: colors.muted,
    fontSize: typography.tiny,
    lineHeight: 16,
  },
  telemetryGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  telemetryCell: {
    flex: 1,
    gap: 3,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: 'rgba(4, 10, 20, 0.46)',
    borderWidth: 1,
    borderColor: hud.lineSoft,
  },
  telemetryCellAlert: {
    borderColor: 'rgba(255, 200, 87, 0.28)',
    backgroundColor: 'rgba(255, 200, 87, 0.06)',
  },
  telemetryValue: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  telemetryLabel: {
    color: colors.muted,
    fontSize: 8,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.7,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  detailText: {
    flex: 1,
    color: colors.textSoft,
    fontSize: typography.tiny,
    lineHeight: 16,
  },
  stepsBox: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: 'rgba(4, 10, 20, 0.42)',
    borderWidth: 1,
    borderColor: hud.lineSoft,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  stepText: {
    flex: 1,
    color: colors.muted,
    fontSize: typography.tiny,
    lineHeight: 16,
  },
  reminderBox: {
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.warningSoft,
    borderWidth: 1,
    borderColor: 'rgba(251, 191, 36, 0.25)',
  },
  reminderTextWrap: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  reminderText: {
    flex: 1,
    color: colors.textSoft,
    fontSize: typography.tiny,
    lineHeight: 16,
  },
  smallButton: {
    minHeight: 38,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  refreshButton: {
    minHeight: 38,
  },
});
