import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { BrandMark, BrandWordmark } from '@/components/BrandMark';
import { CheckinRow } from '@/components/CheckinRow';
import { MapPreview } from '@/components/MapPreview';
import { RouteTrackingCard } from '@/components/RouteTrackingCard';
import { Screen } from '@/components/Screen';
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  HudCorners,
  HudLabel,
  IconButton,
  LivePill,
  Metric,
  PressableScale,
  SectionHeader,
  SignalBars,
  StatTile,
} from '@/components/ui';
import { useApp } from '@/hooks/useApp';
import { useLocationSnapshot } from '@/hooks/useLocationSnapshot';
import {
  formatAccuracy,
  formatCoords,
  formatDue,
  formatRelative,
  formatToday,
  greeting,
  isPastDue,
  isToday,
} from '@/lib/geo';
import { buildWorkerDaySummary } from '@/lib/workday';
import { colors, gradients, hud, radius, spacing, typography } from '@/theme';

export default function HomeScreen() {
  const {
    mode,
    profile,
    checkins,
    requests,
    refreshing,
    refresh,
    pendingCheckins,
    pendingCount,
    syncPending,
    tracking,
    refreshRouteTracking,
  } = useApp();
  const [syncingPending, setSyncingPending] = useState(false);
  const isDemo = mode === 'demo';
  const { snapshot, refresh: refreshLocation } = useLocationSnapshot(isDemo);

  const pending = requests.filter(
    (request) => request.status === 'pending' && !isPastDue(request.dueAt),
  );
  const todayCheckins = checkins.filter((checkin) => isToday(checkin.createdAt));
  const lastCheckin = checkins[0];
  const firstName = profile?.fullName.split(' ')[0] ?? '';
  const workerCheckins = profile
    ? checkins.filter((checkin) => checkin.employeeId === profile.id)
    : checkins;
  const workerRequests = profile
    ? requests.filter((request) => request.employeeId === profile.id)
    : requests;
  const daySummary = buildWorkerDaySummary({
    checkins: workerCheckins,
    requests: workerRequests,
    tracking,
  });
  const workday = daySummary.workday;
  const workdayTone =
    workday.tone === 'success'
      ? colors.primary
      : workday.tone === 'warning'
        ? colors.warning
        : workday.tone === 'info'
          ? colors.info
          : colors.muted;

  const onRefresh = async () => {
    await Promise.all([refresh(), refreshLocation(), refreshRouteTracking()]);
  };

  const userCoords =
    snapshot.status === 'ready'
      ? { latitude: snapshot.latitude, longitude: snapshot.longitude }
      : null;

  const accuracyStrength =
    snapshot.status === 'ready'
      ? snapshot.approximate
        ? 0.35
        : snapshot.accuracyM <= 12
          ? 1
          : snapshot.accuracyM <= 25
            ? 0.8
            : snapshot.accuracyM <= 50
              ? 0.6
              : 0.4
      : 0;

  const lastAccuracyTone = !lastCheckin
    ? colors.cyan
    : lastCheckin.accuracyM !== null && lastCheckin.accuracyM <= 50
      ? colors.primary
      : colors.warning;

  return (
    <Screen refreshing={refreshing} onRefresh={onRefresh}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <View style={styles.brandRow}>
            <BrandMark size={20} />
            <BrandWordmark size={11.5} />
            <View style={styles.brandDivider} />
            <Text style={styles.brandSection}>CAMPO</Text>
          </View>
          <Text style={styles.eyebrow}>{greeting()},</Text>
          <Text style={styles.name}>{firstName}</Text>
          <View style={styles.dateRow}>
            <Text style={styles.date}>{formatToday()}</Text>
            {isDemo ? <Badge label="Demo" tone="info" /> : null}
          </View>
        </View>
        <Pressable
          onPress={() => router.push('/perfil')}
          accessibilityRole="button"
          accessibilityLabel="Abrir perfil"
          style={styles.avatarWrap}
        >
          <Avatar name={profile?.fullName ?? 'GeoTrack'} size={48} status="online" />
        </Pressable>
      </View>

      <Card style={[styles.dayCard, { borderColor: `${workdayTone}55` }]}>
        <View pointerEvents="none" style={[styles.dayRail, { backgroundColor: workdayTone }]} />
        <View style={styles.dayHeader}>
          <View style={styles.flex}>
            <HudLabel label="Jornada de hoy" color={workdayTone} />
            <Text style={[styles.dayTitle, { color: workday.inWindow ? colors.text : workdayTone }]}>
              {workday.label}
            </Text>
          </View>
          <Badge
            label={
              workday.phase === 'before'
                ? 'Aún no abre'
                : workday.phase === 'open'
                  ? 'En horario'
                  : workday.phase === 'closing'
                    ? 'Cierre próximo'
                    : 'Finalizada'
            }
            tone={
              workday.tone === 'success'
                ? 'success'
                : workday.tone === 'warning'
                  ? 'warning'
                  : workday.tone === 'info'
                    ? 'info'
                    : 'neutral'
            }
            icon={
              workday.inWindow
                ? workday.active
                  ? 'navigate'
                  : 'pause-outline'
                : 'moon-outline'
            }
          />
        </View>
        <Text style={styles.dayDetail}>{workday.detail}</Text>
        <View style={styles.dayStats}>
          <View style={styles.dayStat}>
            <Text style={styles.dayStatValue}>{daySummary.checkinsToday}</Text>
            <Text style={styles.dayStatLabel}>Envíos hoy</Text>
          </View>
          <View style={styles.dayStatDivider} />
          <View style={styles.dayStat}>
            <Text style={styles.dayStatValue}>{daySummary.photosInWindow}</Text>
            <Text style={styles.dayStatLabel}>Fotos en horario</Text>
          </View>
          <View style={styles.dayStatDivider} />
          <View style={styles.dayStat}>
            <Text
              style={[
                styles.dayStatValue,
                daySummary.pendingRequests > 0 && { color: colors.warning },
              ]}
            >
              {daySummary.pendingRequests}
            </Text>
            <Text style={styles.dayStatLabel}>Pendientes</Text>
          </View>
          <View style={styles.dayStatDivider} />
          <View style={styles.dayStat}>
            <Text style={styles.dayStatValue} numberOfLines={1}>
              {daySummary.lastPointAt ? formatRelative(daySummary.lastPointAt) : '—'}
            </Text>
            <Text style={styles.dayStatLabel}>Último punto</Text>
          </View>
        </View>
        {daySummary.overdueRequests > 0 ? (
          <View style={styles.dayAlert}>
            <Ionicons name="alert-circle-outline" size={15} color={colors.danger} />
            <Text style={styles.dayAlertText}>
              {daySummary.overdueRequests === 1
                ? 'Tienes 1 solicitud vencida sin responder.'
                : `Tienes ${daySummary.overdueRequests} solicitudes vencidas sin responder.`}
            </Text>
          </View>
        ) : null}
        {!workday.inWindow && workday.phase === 'closed' ? (
          <View style={styles.dayAlert}>
            <Ionicons name="information-circle-outline" size={15} color={colors.info} />
            <Text style={[styles.dayAlertText, { color: colors.textSoft }]}>
              Las fotos que envíes ahora se guardan como evidencia, pero no suman al
              trayecto de hoy.
            </Text>
          </View>
        ) : null}
      </Card>

      <RouteTrackingCard />

      <LinearGradient
        colors={gradients.hero}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.hero}
      >
        <View pointerEvents="none" style={styles.heroRingOuter} />
        <View pointerEvents="none" style={styles.heroRingInner} />
        <View pointerEvents="none" style={styles.heroGlow} />
        <HudCorners size={14} color={hud.bracket} />
        <View style={styles.heroEyebrowRow}>
          <HudLabel label="Telemetría GPS" color={colors.cyan} />
          <LivePill
            label={snapshot.status === 'ready' ? 'SEÑAL ESTABLE' : 'ADQUIRIENDO'}
            tone={snapshot.status === 'ready' ? 'mint' : 'warning'}
          />
        </View>
        <View style={styles.heroTop}>
          <View style={styles.statusRow}>
            {snapshot.status === 'ready' ? (
              <Ionicons name="location" size={16} color={colors.primary} />
            ) : null}
            {snapshot.status === 'loading' ? (
              <Badge label="Ubicando…" tone="neutral" icon="locate-outline" />
            ) : snapshot.status === 'denied' ? (
              <Badge label="Sin permiso" tone="warning" icon="lock-closed-outline" />
            ) : snapshot.status === 'mocked' ? (
              <Badge label="GPS simulado" tone="danger" icon="navigate" />
            ) : snapshot.status === 'error' ? (
              <Badge label="No disponible" tone="warning" icon="alert-circle-outline" />
            ) : snapshot.status === 'ready' && snapshot.approximate ? (
              <Badge
                label="Ubicación aproximada"
                tone="warning"
                icon="location-outline"
              />
            ) : snapshot.status === 'ready' ? (
              <Badge label="Ubicación lista" tone="success" icon="location" />
            ) : null}
          </View>
          <View style={styles.flex} />
          <IconButton
            icon="refresh"
            onPress={() => void refreshLocation()}
            size={34}
            accessibilityLabel="Actualizar ubicación"
          />
        </View>

        <View style={styles.siteBlock}>
          <Text style={styles.siteName} numberOfLines={1}>
            {snapshot.status === 'ready'
              ? formatCoords(
                  snapshot.latitude,
                  snapshot.longitude,
                  snapshot.approximate ? 3 : 5,
                )
              : 'Tu ubicación actual'}
          </Text>
          <Text style={styles.siteAddress}>
            {snapshot.status === 'ready'
              ? `Precisión ${formatAccuracy(snapshot.accuracyM)} · ${
                  snapshot.approximate ? 'ubicación aproximada lista' : 'lista'
                } para enviar con tu foto.`
              : 'Activa el GPS para ver tus coordenadas exactas.'}
          </Text>
        </View>

        <View style={styles.mapWrap}>
          {userCoords ? (
            <MapPreview location={userCoords} label="Tu ubicación actual" height={168} />
          ) : (
            <View style={styles.mapPlaceholder}>
              <View style={styles.mapPlaceholderRing}>
                <Ionicons
                  name={
                    snapshot.status === 'mocked'
                      ? 'navigate'
                      : snapshot.status === 'denied'
                        ? 'lock-closed'
                        : 'locate-outline'
                  }
                  size={22}
                  color={snapshot.status === 'mocked' ? colors.danger : colors.cyan}
                />
              </View>
              <Text style={styles.mapPlaceholderTitle}>
                {snapshot.status === 'denied'
                  ? 'Ubicación sin permiso'
                  : snapshot.status === 'mocked'
                    ? 'GPS simulado detectado'
                    : snapshot.status === 'loading'
                      ? 'Buscando señal GPS…'
                      : 'Ubicación no disponible'}
              </Text>
              <Text style={styles.mapPlaceholderText}>
                {snapshot.status === 'denied'
                  ? 'Concede el permiso para ver el mapa y capturar tus coordenadas.'
                  : snapshot.status === 'mocked'
                    ? 'Desactiva la ubicación simulada para continuar.'
                    : 'El mapa aparecerá en cuanto tengamos tu posición real.'}
              </Text>
            </View>
          )}
        </View>

        <View style={styles.metricsBox}>
          <View style={styles.metricCol}>
            <Metric
              label="Latitud"
              value={
                snapshot.status === 'ready'
                  ? snapshot.latitude.toFixed(snapshot.approximate ? 3 : 5)
                  : '—'
              }
            />
          </View>
          <View style={styles.metricDivider} />
          <View style={styles.metricCol}>
            <Metric
              label="Longitud"
              value={
                snapshot.status === 'ready'
                  ? snapshot.longitude.toFixed(snapshot.approximate ? 3 : 5)
                  : '—'
              }
            />
          </View>
          <View style={styles.metricDivider} />
          <View style={styles.metricCol}>
            <Metric
              label="Precisión"
              value={snapshot.status === 'ready' ? formatAccuracy(snapshot.accuracyM) : '—'}
              tone={
                snapshot.status === 'ready'
                  ? snapshot.approximate
                    ? colors.warning
                    : colors.primary
                  : undefined
              }
            />
            {snapshot.status === 'ready' ? (
              <SignalBars
                strength={accuracyStrength}
                color={snapshot.approximate ? colors.warning : colors.primary}
                size={11}
              />
            ) : null}
          </View>
        </View>

        {snapshot.status === 'ready' && snapshot.simulated ? (
          <View style={styles.simNote}>
            <Ionicons name="flask-outline" size={13} color={colors.info} />
            <Text style={styles.simNoteText}>
              Ubicación simulada para la demo. Con Supabase se usa tu GPS real.
            </Text>
          </View>
        ) : null}

        {snapshot.status === 'denied' ? (
          <View style={styles.notice}>
            <Ionicons name="location-outline" size={18} color={colors.warning} />
            <View style={styles.flex}>
              <Text style={styles.noticeText}>
                GeoTrack necesita permiso de ubicación para capturar tus coordenadas
                exactas al enviar evidencia.
              </Text>
              <View style={styles.noticeActions}>
                <Button
                  label="Reintentar"
                  variant="secondary"
                  onPress={() => void refreshLocation()}
                  style={styles.smallButton}
                />
                <Button
                  label="Abrir ajustes"
                  variant="ghost"
                  onPress={() => void Linking.openSettings()}
                  style={styles.smallButton}
                />
              </View>
            </View>
          </View>
        ) : null}

        {snapshot.status === 'mocked' ? (
          <View style={styles.notice}>
            <Ionicons name="navigate" size={18} color={colors.danger} />
            <View style={styles.flex}>
              <Text style={[styles.noticeText, { color: colors.danger }]}>
                Detectamos una ubicación simulada. Desactiva el GPS falso para registrar
                ubicaciones verificables.
              </Text>
              <View style={styles.noticeActions}>
                <Button
                  label="Reintentar"
                  variant="secondary"
                  onPress={() => void refreshLocation()}
                  style={styles.smallButton}
                />
                <Button
                  label="Ajustes"
                  variant="ghost"
                  onPress={() => void Linking.openSettings()}
                  style={styles.smallButton}
                />
              </View>
            </View>
          </View>
        ) : null}

        {snapshot.status === 'error' ? (
          <View style={styles.notice}>
            <Ionicons name="alert-circle-outline" size={18} color={colors.warning} />
            <Text style={[styles.noticeText, styles.flex]}>{snapshot.message}</Text>
          </View>
        ) : null}
      </LinearGradient>

      {pending.length > 0 ? (
        <PressableScale
          onPress={() =>
            router.push({ pathname: '/checkin', params: { requestId: pending[0].id } })
          }
          accessibilityLabel="Abrir verificación pendiente"
          style={styles.pendingCard}
        >
          <LinearGradient
            colors={['rgba(255, 200, 87, 0.22)', 'rgba(255, 200, 87, 0.05)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[StyleSheet.absoluteFill, styles.pendingFill]}
            pointerEvents="none"
          />
          <HudCorners size={10} inset={-1} color="rgba(255, 200, 87, 0.5)" />
          <View style={styles.pendingIcon}>
            <Ionicons name="camera" size={20} color={colors.warning} />
          </View>
          <View style={styles.flex}>
            <HudLabel label="Solicitud pendiente" color={colors.warning} />
            <Text style={styles.pendingTitle}>
              {pending.length === 1
                ? 'Verificación pendiente'
                : `${pending.length} verificaciones pendientes`}
            </Text>
            <Text style={styles.pendingText} numberOfLines={2}>
              {pending[0].note ?? 'Tu supervisor solicita una foto de verificación.'}
            </Text>
            <Text style={styles.pendingDue}>{formatDue(pending[0].dueAt)}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.warning} />
        </PressableScale>
      ) : null}

      {pendingCount > 0 ? (
        <View style={styles.offlineCard}>
          <LinearGradient
            colors={['rgba(77, 184, 255, 0.2)', 'rgba(77, 184, 255, 0.04)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[StyleSheet.absoluteFill, styles.offlineFill]}
            pointerEvents="none"
          />
          <HudCorners size={10} inset={-1} color="rgba(77, 184, 255, 0.45)" />
          <View style={styles.offlineHeader}>
            <View style={styles.offlineIcon}>
              <Ionicons name="cloud-upload-outline" size={20} color={colors.info} />
            </View>
            <View style={styles.flex}>
              <HudLabel label="Cola sin conexión" color={colors.info} />
              <Text style={styles.offlineTitle}>
                {pendingCount === 1
                  ? '1 envío guardado sin conexión'
                  : `${pendingCount} envíos guardados sin conexión`}
              </Text>
              <Text style={styles.offlineText}>
                Se enviarán automáticamente en cuanto vuelva la conexión. No necesitas
                volver a tomar la foto.
              </Text>
            </View>
          </View>
          {pendingCheckins[0]?.lastError ? (
            <Text style={styles.offlineError} numberOfLines={2}>
              Último intento: {pendingCheckins[0].lastError}
            </Text>
          ) : null}
          <Button
            label="Reintentar ahora"
            icon="refresh-outline"
            variant="secondary"
            loading={syncingPending}
            onPress={async () => {
              setSyncingPending(true);
              try {
                await syncPending();
              } finally {
                setSyncingPending(false);
              }
            }}
          />
        </View>
      ) : null}

      <Button
        label="Enviar mi ubicación"
        icon="location"
        size="lg"
        onPress={() => router.push('/checkin')}
      />
      <Text style={styles.ctaHint}>
        Se pedirá una selfie y se capturarán tus coordenadas exactas.
      </Text>

      <View style={styles.statsRow}>
        <StatTile
          compact
          label="Envíos hoy"
          value={String(todayCheckins.length)}
          icon="camera-outline"
          tone={colors.primary}
        />
        <StatTile
          compact
          label="Última precisión"
          value={lastCheckin ? formatAccuracy(lastCheckin.accuracyM) : '—'}
          icon="navigate-outline"
          tone={lastAccuracyTone}
        />
        <StatTile
          compact
          label="Pendientes"
          value={String(pending.length)}
          icon="hourglass-outline"
          tone={pending.length > 0 ? colors.warning : colors.cyan}
        />
      </View>

      <View style={styles.section}>
        <SectionHeader
          title="Último envío"
          actionLabel="Ver historial"
          onAction={() => router.push('/historial')}
        />
        {lastCheckin ? (
          <Card style={styles.lastCard}>
            <CheckinRow
              checkin={lastCheckin}
              onPress={() => router.push(`/visita/${lastCheckin.id}`)}
            />
          </Card>
        ) : (
          <Card>
            <EmptyState
              icon="camera-outline"
              title="Aún no tienes envíos"
              message="Cuando envíes tu primera ubicación con foto aparecerá aquí."
            />
          </Card>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  dayCard: {
    gap: spacing.sm,
    marginBottom: spacing.lg,
    position: 'relative',
    overflow: 'hidden',
  },
  dayRail: {
    position: 'absolute',
    left: 0,
    top: 18,
    bottom: 18,
    width: 3,
    borderTopRightRadius: 2,
    borderBottomRightRadius: 2,
  },
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  dayTitle: {
    fontSize: typography.body,
    fontWeight: '800',
    marginTop: 2,
  },
  dayDetail: {
    color: colors.textSoft,
    fontSize: typography.small,
    lineHeight: 19,
  },
  dayStats: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: 'rgba(4, 10, 20, 0.46)',
    borderWidth: 1,
    borderColor: hud.lineSoft,
  },
  dayStat: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  dayStatValue: {
    color: colors.text,
    fontSize: typography.body,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  dayStatLabel: {
    color: colors.muted,
    fontSize: 9.5,
    fontWeight: '700',
    textAlign: 'center',
  },
  dayStatDivider: {
    width: StyleSheet.hairlineWidth,
    alignSelf: 'stretch',
    backgroundColor: hud.hairline,
  },
  dayAlert: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
  },
  dayAlertText: {
    flex: 1,
    color: colors.danger,
    fontSize: typography.tiny,
    lineHeight: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  headerText: {
    flex: 1,
    gap: 1,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 4,
  },
  brandDivider: {
    width: 1,
    height: 10,
    backgroundColor: hud.line,
    marginHorizontal: 1,
  },
  brandSection: {
    color: colors.cyan,
    fontSize: 8.5,
    fontWeight: '900',
    letterSpacing: 1,
  },
  avatarWrap: {
    padding: 3,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: hud.line,
    backgroundColor: colors.surface,
  },
  eyebrow: {
    color: colors.muted,
    fontSize: typography.small,
    fontWeight: '600',
  },
  name: {
    color: colors.text,
    fontSize: 27,
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: 3,
  },
  date: {
    color: colors.faint,
    fontSize: typography.tiny,
    fontWeight: '600',
  },
  hero: {
    gap: spacing.md,
    marginBottom: spacing.lg,
    padding: spacing.xl,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(56, 217, 255, 0.28)',
    position: 'relative',
    overflow: 'hidden',
  },
  heroRingOuter: {
    position: 'absolute',
    top: -96,
    right: -74,
    width: 250,
    height: 250,
    borderRadius: 125,
    borderWidth: 1,
    borderColor: 'rgba(56, 217, 255, 0.14)',
  },
  heroRingInner: {
    position: 'absolute',
    top: -44,
    right: -22,
    width: 146,
    height: 146,
    borderRadius: 73,
    borderWidth: 1,
    borderColor: 'rgba(45, 240, 181, 0.16)',
  },
  heroGlow: {
    position: 'absolute',
    top: -120,
    right: -80,
    width: 300,
    height: 300,
    borderRadius: 150,
    backgroundColor: 'rgba(45, 240, 181, 0.07)',
  },
  heroEyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  siteBlock: {
    gap: 2,
  },
  siteName: {
    color: colors.text,
    fontSize: typography.title,
    fontWeight: '700',
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
  },
  siteAddress: {
    color: colors.muted,
    fontSize: typography.small,
    lineHeight: 18,
  },
  mapWrap: {
    marginTop: 2,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(125, 211, 252, 0.18)',
    backgroundColor: 'rgba(4, 10, 20, 0.45)',
  },
  mapPlaceholder: {
    minHeight: 168,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
  },
  mapPlaceholderRing: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(56, 217, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(56, 217, 255, 0.26)',
    marginBottom: 2,
  },
  mapPlaceholderTitle: {
    color: colors.textSoft,
    fontSize: typography.small,
    fontWeight: '800',
    textAlign: 'center',
  },
  mapPlaceholderText: {
    color: colors.muted,
    fontSize: typography.tiny,
    lineHeight: 16,
    textAlign: 'center',
    maxWidth: 300,
  },
  metricsBox: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: 'rgba(4, 10, 20, 0.5)',
    borderWidth: 1,
    borderColor: hud.lineSoft,
  },
  metricCol: {
    flex: 1,
    gap: 6,
  },
  metricDivider: {
    width: StyleSheet.hairlineWidth,
    backgroundColor: hud.line,
  },
  simNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  simNoteText: {
    color: colors.faint,
    fontSize: typography.tiny,
    flex: 1,
    lineHeight: 15,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.warningSoft,
  },
  noticeText: {
    color: colors.textSoft,
    fontSize: typography.small,
    lineHeight: 18,
  },
  noticeActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  smallButton: {
    minHeight: 36,
    paddingHorizontal: spacing.md,
  },
  pendingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255, 200, 87, 0.42)',
    marginBottom: spacing.lg,
    overflow: 'hidden',
    position: 'relative',
  },
  pendingFill: {
    borderRadius: radius.lg,
  },
  pendingIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 200, 87, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 200, 87, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingTitle: {
    color: colors.warning,
    fontSize: typography.body,
    fontWeight: '800',
    marginTop: 2,
  },
  pendingText: {
    color: colors.textSoft,
    fontSize: typography.tiny,
    lineHeight: 16,
    marginTop: 2,
  },
  pendingDue: {
    color: colors.warning,
    fontSize: typography.tiny,
    fontWeight: '700',
    marginTop: 4,
  },
  ctaHint: {
    color: colors.faint,
    fontSize: typography.tiny,
    textAlign: 'center',
    marginTop: spacing.sm,
    marginBottom: spacing.lg,
  },
  offlineCard: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(77, 184, 255, 0.38)',
    marginBottom: spacing.lg,
    overflow: 'hidden',
    position: 'relative',
  },
  offlineFill: {
    borderRadius: radius.lg,
  },
  offlineHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  offlineIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: 'rgba(77, 184, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(77, 184, 255, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlineTitle: {
    color: colors.info,
    fontSize: typography.body,
    fontWeight: '800',
    marginTop: 2,
  },
  offlineText: {
    color: colors.textSoft,
    fontSize: typography.tiny,
    lineHeight: 16,
    marginTop: 2,
  },
  offlineError: {
    color: colors.faint,
    fontSize: 10,
    lineHeight: 14,
  },
  statsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  section: {
    marginTop: spacing.xxl,
  },
  lastCard: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.lg,
  },
});
