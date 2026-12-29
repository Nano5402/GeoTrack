import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AdminHeader } from '@/components/AdminHeader';
import { HudBackdrop } from '@/components/HudBackdrop';
import { MapPreview } from '@/components/MapPreview';
import {
  RequestVerificationSheet,
  type RequestTarget,
} from '@/components/RequestVerificationSheet';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  Field,
  HudCorners,
  IconButton,
  PhotoThumb,
} from '@/components/ui';
import { useApp } from '@/hooks/useApp';
import { formatAccuracy, formatCoords, formatRelative } from '@/lib/geo';
import {
  trackingReasonHint,
  trackingStatusLabel,
  trackingStatusTone,
} from '@/lib/routes';
import {
  buildTeamAlerts,
  countTeamByFilter,
  filterAndSortTeam,
  getMemberLastSignal,
  isMemberSignalStale,
  isMemberTrackingInactive,
  TEAM_FILTERS,
  type TeamAlert,
  type TeamFilter,
} from '@/lib/team-alerts';
import type { MapMarker, TeamMember } from '@/lib/types';
import { colors, hud, radius, spacing, typography } from '@/theme';

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || 'Sin nombre';
}

function markerColor(member: TeamMember, now: Date): string {
  if (member.pendingRequests > 0) return colors.warning;
  const signal = getMemberLastSignal(member);
  if (!signal) return colors.faint;
  if (isMemberTrackingInactive(member)) return colors.danger;
  if (isMemberSignalStale(member, now)) return colors.warning;
  return colors.primary;
}

function alertIcon(alert: TeamAlert) {
  if (alert.kind === 'stale') return 'cloud-offline-outline' as const;
  if (alert.kind === 'overdue') return 'hourglass-outline' as const;
  return 'navigate-outline' as const;
}

export default function AdminMapScreen() {
  const { team, requests, refresh, refreshing } = useApp();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const wide = width >= 900;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<TeamFilter>('all');
  const [query, setQuery] = useState('');
  const [requestTarget, setRequestTarget] = useState<RequestTarget | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fitSignal, setFitSignal] = useState(0);
  const [clockTick, setClockTick] = useState(0);

  useFocusEffect(
    useCallback(() => {
      const timer = setInterval(() => {
        setClockTick((value) => value + 1);
      }, 45_000);
      return () => clearInterval(timer);
    }, []),
  );

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const now = useMemo(() => new Date(), [clockTick, team, requests]);
  const sortedTeam = useMemo(
    () => filterAndSortTeam(team, { filter: 'all', now }),
    [now, team],
  );
  const filteredTeam = useMemo(
    () => filterAndSortTeam(team, { filter, query, now }),
    [filter, now, query, team],
  );
  const counts = useMemo(() => countTeamByFilter(team, now), [now, team]);
  const alerts = useMemo(
    () => buildTeamAlerts(team, requests, now),
    [now, requests, team],
  );
  const inactiveCount = useMemo(
    () => sortedTeam.filter(isMemberTrackingInactive).length,
    [sortedTeam],
  );
  const activeCount = team.length - inactiveCount;

  const located = useMemo(
    () => team.filter((member) => getMemberLastSignal(member)),
    [team],
  );

  const effectiveSelectedId =
    (selectedId && team.some((member) => member.profile.id === selectedId)
      ? selectedId
      : sortedTeam[0]?.profile.id ?? team[0]?.profile.id) ?? null;

  const selectedMember = useMemo(
    () => team.find((member) => member.profile.id === effectiveSelectedId) ?? null,
    [effectiveSelectedId, team],
  );

  const markers = useMemo<MapMarker[]>(
    () =>
      located.map((member) => {
        const signal = getMemberLastSignal(member)!;
        return {
          id: member.profile.id,
          latitude: signal.latitude,
          longitude: signal.longitude,
          label: firstName(member.profile.fullName),
          color: markerColor(member, now),
          selected: member.profile.id === effectiveSelectedId,
        };
      }),
    [effectiveSelectedId, located, now],
  );

  const openRequest = (member: TeamMember) => {
    setRequestTarget({
      id: member.profile.id,
      name: member.profile.fullName,
      pushDevices: member.pushDevices ?? 0,
    });
  };

  const openDetail = (checkinId: string) => {
    router.push(`/visita/${checkinId}`);
  };

  const renderAlert = (alert: TeamAlert) => (
    <Pressable
      key={alert.id}
      onPress={() => {
        if (alert.memberId) setSelectedId(alert.memberId);
      }}
      style={({ pressed }) => [
        styles.alertRow,
        alert.severity === 'danger' && styles.alertRowDanger,
        pressed && { opacity: 0.82 },
      ]}
      accessibilityRole="button"
      accessibilityLabel={`${alert.title}. ${alert.detail}`}
    >
      <View
        style={[
          styles.alertIcon,
          {
            backgroundColor:
              alert.severity === 'danger' ? colors.dangerSoft : colors.warningSoft,
          },
        ]}
      >
        <Ionicons
          name={alertIcon(alert)}
          size={15}
          color={alert.severity === 'danger' ? colors.danger : colors.warning}
        />
      </View>
      <View style={styles.flex}>
        <Text style={styles.alertTitle} numberOfLines={1}>
          {alert.title}
        </Text>
        <Text style={styles.alertDetail} numberOfLines={2}>
          {alert.detail}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={15} color={colors.faint} />
    </Pressable>
  );

  const renderMemberRow = (member: TeamMember) => {
    const active = member.profile.id === effectiveSelectedId;
    const signal = getMemberLastSignal(member);
    const inactive = isMemberTrackingInactive(member);
    return (
      <View
        key={member.profile.id}
        style={[styles.wideRow, active && styles.wideRowActive]}
      >
        <Pressable
          onPress={() => setSelectedId(member.profile.id)}
          style={({ pressed }) => [
            styles.wideRowMain,
            pressed && { opacity: 0.8 },
          ]}
          accessibilityRole="button"
          accessibilityLabel={`Ver a ${member.profile.fullName} en el mapa`}
        >
          <Avatar
            name={member.profile.fullName}
            size={38}
            status={inactive ? 'alert' : signal ? 'online' : 'offline'}
          />
          <View style={styles.flex}>
            <Text style={styles.wideName} numberOfLines={1}>
              {member.profile.fullName}
            </Text>
            <Text
              style={[
                styles.wideMeta,
                inactive && { color: colors.warning },
                !inactive && signal && isMemberSignalStale(member, now) && {
                  color: colors.danger,
                },
              ]}
              numberOfLines={1}
            >
              {inactive ? 'Sin rastreo' : 'Rastreando'} ·{' '}
              {signal
                ? `${formatRelative(signal.capturedAt)} · ${formatAccuracy(signal.accuracyM)}`
                : 'sin señal GPS'}
            </Text>
          </View>
          {member.pendingRequests > 0 ? (
            <Badge label={String(member.pendingRequests)} tone="warning" />
          ) : null}
        </Pressable>
        <Pressable
          onPress={() => openRequest(member)}
          hitSlop={6}
          style={({ pressed }) => [
            styles.rowRequest,
            pressed && { opacity: 0.7 },
          ]}
          accessibilityRole="button"
          accessibilityLabel={`Solicitar foto a ${member.profile.fullName}`}
        >
          <Ionicons name="camera-outline" size={16} color={colors.primary} />
        </Pressable>
        <Ionicons
          name={active ? 'radio-button-on' : 'radio-button-off'}
          size={17}
          color={active ? colors.primary : colors.faint}
        />
      </View>
    );
  };

  const renderSelectedCard = (member: TeamMember) => {
    const signal = getMemberLastSignal(member);
    const last = member.lastCheckin;
    const inactive = isMemberTrackingInactive(member);
    const stale = !inactive && isMemberSignalStale(member, now);
    return (
      <Card style={styles.selectedCard}>
        <HudCorners
          size={12}
          inset={-1}
          color={
            member.trackingStatus?.active
              ? stale
                ? 'rgba(248, 113, 113, 0.42)'
                : 'rgba(45, 240, 181, 0.4)'
              : hud.line
          }
        />
        <View style={styles.selectedTop}>
          <Avatar
            name={member.profile.fullName}
            size={46}
            status={inactive ? 'alert' : signal ? 'online' : 'offline'}
          />
          <View style={styles.flex}>
            <Text style={styles.selectedName} numberOfLines={1}>
              {member.profile.fullName}
            </Text>
            <Text style={styles.selectedUser} numberOfLines={1}>
              @{member.profile.username}
            </Text>
          </View>
          {last ? (
            <Pressable
              onPress={() => openDetail(last.id)}
              accessibilityRole="button"
              accessibilityLabel={`Ver foto de ${member.profile.fullName}`}
            >
              <PhotoThumb uri={last.photoUrl ?? last.photoPath} size={48} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.badgesRow}>
          {signal ? (
            <Badge
              label={`Última señal ${formatRelative(signal.capturedAt)}`}
              tone={stale ? 'danger' : 'success'}
              icon="time-outline"
            />
          ) : (
            <Badge label="Sin señal GPS" tone="neutral" icon="location-outline" />
          )}
          {last ? (
            <Badge
              label={`Última foto ${formatRelative(last.createdAt)}`}
              tone="success"
              icon="camera-outline"
            />
          ) : (
            <Badge label="Sin fotos" tone="neutral" />
          )}
          {member.pendingRequests > 0 ? (
            <Badge
              label={`${member.pendingRequests} pendiente${member.pendingRequests === 1 ? '' : 's'}`}
              tone="warning"
              icon="hourglass-outline"
            />
          ) : null}
          <Badge
            label={
              (member.pushDevices ?? 0) > 0
                ? `Push activo (${member.pushDevices})`
                : 'Sin push'
            }
            tone={(member.pushDevices ?? 0) > 0 ? 'info' : 'neutral'}
            icon={
              (member.pushDevices ?? 0) > 0
                ? 'notifications-outline'
                : 'notifications-off-outline'
            }
          />
          <Badge
            label={trackingStatusLabel(member.trackingStatus)}
            tone={trackingStatusTone(member.trackingStatus)}
            icon={member.trackingStatus?.active ? 'navigate' : 'pause-outline'}
          />
        </View>

        {member.trackingStatus && !member.trackingStatus.active ? (
          <View style={styles.trackingAlert}>
            <Ionicons name="warning-outline" size={15} color={colors.warning} />
            <Text style={styles.trackingAlertText}>
              {trackingReasonHint(member.trackingStatus.reason)}
            </Text>
          </View>
        ) : null}

        {stale ? (
          <View style={styles.trackingAlert}>
            <Ionicons name="cloud-offline-outline" size={15} color={colors.danger} />
            <Text style={styles.trackingAlertText}>
              El rastreo figura activo pero no hay señal reciente. Revisa batería,
              permisos o conectividad del teléfono.
            </Text>
          </View>
        ) : null}

        {signal ? (
          <View style={styles.locationBox}>
            <Ionicons name="location" size={16} color={colors.primary} />
            <View style={styles.flex}>
              <Text style={styles.coords} numberOfLines={1}>
                {formatCoords(signal.latitude, signal.longitude, 5)}
              </Text>
              <Text style={styles.metaText} numberOfLines={1}>
                Precisión {formatAccuracy(signal.accuracyM)} ·{' '}
                {signal.source === 'checkin'
                  ? 'foto de evidencia'
                  : 'punto GPS del recorrido'}{' '}
                · {formatRelative(signal.capturedAt)}
              </Text>
            </View>
          </View>
        ) : (
          <Text style={styles.noLocationText}>
            Esta persona aún no tiene señal GPS ni envíos con foto.
          </Text>
        )}

        <View style={styles.actionsRow}>
          {last ? (
            <Button
              label="Ver detalle"
              variant="secondary"
              icon="eye-outline"
              onPress={() => openDetail(last.id)}
              style={styles.flex}
            />
          ) : null}
          <Button
            label="Solicitar foto"
            icon="camera-outline"
            onPress={() => openRequest(member)}
            style={styles.flex}
          />
        </View>
      </Card>
    );
  };

  const mapBlock = (
    <View style={wide ? styles.mapWrap : styles.mapWrapMobile}>
      <MapPreview
        markers={markers}
        interactive
        selectedMarkerId={effectiveSelectedId}
        focusMarkerId={selectedId}
        fitSignal={fitSignal}
        onMarkerPress={(id) => setSelectedId(id)}
      />
      <HudCorners size={12} inset={5} color={hud.bracket} />
      <View style={styles.mapHudTag} pointerEvents="none">
        <View style={styles.mapHudDot} />
        <Text style={styles.mapHudText}>MAPA TÁCTICO · EN VIVO</Text>
      </View>
      <View style={styles.mapControls} pointerEvents="box-none">
        <IconButton
          icon="scan-outline"
          onPress={() => setFitSignal((value) => value + 1)}
          accessibilityLabel="Centrar mapa en el equipo"
          background="rgba(6, 13, 26, 0.88)"
          tone={colors.textSoft}
          size={38}
        />
      </View>
      {located.length === 0 ? (
        <View style={styles.noPoints} pointerEvents="none">
          <Ionicons name="location-outline" size={16} color={colors.warning} />
          <Text style={styles.noPointsText}>
            Nadie ha enviado ubicación todavía
          </Text>
        </View>
      ) : null}
      {markers.length > 0 ? (
        <View style={styles.mapCount} pointerEvents="none">
          <View style={styles.mapCountDot} />
          <Text style={styles.mapCountText}>
            {markers.length} señal{markers.length === 1 ? '' : 'es'} · última ubicación
          </Text>
        </View>
      ) : null}
    </View>
  );

  const alertsBlock =
    alerts.length > 0 ? (
      <View style={styles.alertsWrap}>
        <View style={styles.alertsHeader}>
          <HudCorners size={9} inset={-1} color="rgba(255, 200, 87, 0.4)" />
          <Ionicons name="notifications-outline" size={14} color={colors.warning} />
          <Text style={styles.alertsTitle}>
            Alertas del equipo · {alerts.length}
          </Text>
          <Text style={styles.alertsHint}>Toca para revisar</Text>
        </View>
        <View style={styles.alertsList}>
          {alerts.slice(0, wide ? 3 : 2).map(renderAlert)}
        </View>
        {alerts.length > (wide ? 3 : 2) ? (
          <Text style={styles.alertsMore}>
            Y {alerts.length - (wide ? 3 : 2)} alerta
            {alerts.length - (wide ? 3 : 2) === 1 ? '' : 's'} más en el panel.
          </Text>
        ) : null}
      </View>
    ) : null;

  const teamList = (
    <>
      {filteredTeam.length === 0 ? (
        <Text style={styles.emptyFilterText}>
          Ningún trabajador coincide con el filtro o la búsqueda.
        </Text>
      ) : (
        filteredTeam.map(renderMemberRow)
      )}
    </>
  );

  return (
    <View style={styles.root}>
      <HudBackdrop />
      <View
        style={[
          styles.headerWrap,
          { paddingTop: insets.top + spacing.sm },
        ]}
      >
        <AdminHeader
          title="Mapa del equipo"
          subtitle={`${activeCount} rastreando · ${inactiveCount} sin rastreo · ${located.length} de ${team.length} con señal. Los inactivos aparecen primero.`}
          onRefresh={() => void refresh()}
        />

        {refreshing ? (
          <View style={styles.refreshRow}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={styles.refreshText}>Actualizando ubicaciones…</Text>
          </View>
        ) : null}

        {notice ? (
          <View style={styles.notice}>
            <Ionicons name="checkmark-circle" size={17} color={colors.primary} />
            <Text style={styles.noticeText}>{notice}</Text>
            <IconButton
              icon="close"
              onPress={() => setNotice(null)}
              accessibilityLabel="Cerrar aviso"
              size={26}
              background="transparent"
              tone={colors.muted}
            />
          </View>
        ) : null}

        {alertsBlock}

        {team.length > 0 ? (
          <>
            <View style={styles.searchRow}>
              <View style={styles.flex}>
                <Field
                  icon="search-outline"
                  placeholder="Buscar trabajador, usuario o teléfono…"
                  value={query}
                  onChangeText={setQuery}
                  autoCorrect={false}
                  autoCapitalize="none"
                  returnKeyType="search"
                  right={
                    query ? (
                      <Pressable
                        onPress={() => setQuery('')}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel="Limpiar búsqueda"
                      >
                        <Ionicons name="close-circle" size={18} color={colors.faint} />
                      </Pressable>
                    ) : undefined
                  }
                />
              </View>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterChips}
            >
              {TEAM_FILTERS.map((item) => (
                <Chip
                  key={item.id}
                  label={
                    item.id === 'stale'
                      ? `Sin señal (${counts.stale})`
                      : item.id === 'pending'
                        ? `Pendientes (${counts.pending})`
                        : item.id === 'inactive'
                          ? `Inactivos (${counts.inactive})`
                          : item.id === 'active'
                            ? `Activos (${counts.active})`
                            : `Todos (${counts.all})`
                  }
                  active={filter === item.id}
                  onPress={() => setFilter(item.id)}
                />
              ))}
            </ScrollView>
          </>
        ) : null}
      </View>

      {team.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Card style={styles.emptyCard}>
            <EmptyState
              icon="people-outline"
              title="Aún no hay trabajadores"
              message="Crea la primera cuenta desde Usuarios para empezar a ver ubicaciones aquí."
            />
            <Button
              label="Ir a Usuarios"
              icon="person-add-outline"
              onPress={() => router.push('/(tabs)/usuarios')}
            />
          </Card>
        </View>
      ) : wide ? (
        <View
          style={[
            styles.body,
            styles.bodyWide,
            { paddingBottom: Math.max(insets.bottom, spacing.md) },
          ]}
        >
          {mapBlock}

          {selectedMember ? (
            <View style={[styles.panel, styles.panelWide]}>
              {renderSelectedCard(selectedMember)}
              <ScrollView
                style={styles.wideList}
                contentContainerStyle={styles.wideListContent}
                showsVerticalScrollIndicator={false}
              >
                {teamList}
              </ScrollView>
            </View>
          ) : null}
        </View>
      ) : (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={[
            styles.bodyMobileScroll,
            { paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.md },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {mapBlock}
          {selectedMember ? (
            <View style={styles.panel}>{renderSelectedCard(selectedMember)}</View>
          ) : null}
          <View style={styles.mobileTeamList}>{teamList}</View>
        </ScrollView>
      )}

      <RequestVerificationSheet
        key={requestTarget?.id ?? 'none'}
        target={requestTarget}
        onClose={() => setRequestTarget(null)}
        onSent={(name, minutes, pushDevices) => {
          setNotice(
            pushDevices > 0
              ? `Solicitud enviada a ${name} y aviso push enviado a ${pushDevices} dispositivo${pushDevices === 1 ? '' : 's'}. Debe responder con una foto en los próximos ${minutes} minutos.`
              : `Solicitud enviada a ${name}. Aún no tiene notificaciones push activas: verá el aviso al abrir GeoTrack. Debe responder con una foto en los próximos ${minutes} minutos.`,
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  flex: {
    flex: 1,
  },
  headerWrap: {
    width: '100%',
    maxWidth: 1100,
    alignSelf: 'center',
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.sm,
  },
  refreshRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: -spacing.xs,
    marginBottom: spacing.sm,
  },
  refreshText: {
    color: colors.muted,
    fontSize: typography.tiny,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingLeft: spacing.md,
    paddingRight: 4,
    paddingVertical: 4,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: 'rgba(45, 240, 181, 0.3)',
    marginBottom: spacing.xs,
  },
  noticeText: {
    flex: 1,
    color: colors.textSoft,
    fontSize: typography.small,
    lineHeight: 18,
  },
  alertsWrap: {
    gap: spacing.xs,
    marginTop: spacing.xs,
    marginBottom: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(24, 18, 8, 0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255, 200, 87, 0.26)',
  },
  alertsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  alertsTitle: {
    color: colors.warning,
    fontSize: typography.tiny,
    fontWeight: '800',
    letterSpacing: 0.2,
    flex: 1,
  },
  alertsHint: {
    color: colors.faint,
    fontSize: 10,
    fontWeight: '600',
  },
  alertsList: {
    gap: 6,
  },
  alertsMore: {
    color: colors.muted,
    fontSize: 10,
    marginTop: 2,
  },
  alertRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255, 200, 87, 0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255, 200, 87, 0.16)',
  },
  alertRowDanger: {
    backgroundColor: 'rgba(248, 113, 113, 0.07)',
    borderColor: 'rgba(248, 113, 113, 0.2)',
  },
  alertIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertTitle: {
    color: colors.text,
    fontSize: typography.tiny,
    fontWeight: '800',
  },
  alertDetail: {
    color: colors.muted,
    fontSize: 10.5,
    lineHeight: 15,
    marginTop: 1,
  },
  searchRow: {
    marginTop: spacing.xs,
    marginBottom: spacing.sm,
  },
  filterChips: {
    gap: spacing.sm,
    paddingBottom: spacing.xs,
  },
  emptyFilterText: {
    color: colors.muted,
    fontSize: typography.small,
    lineHeight: 18,
    padding: spacing.md,
  },
  emptyWrap: {
    flex: 1,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
  },
  emptyCard: {
    gap: spacing.md,
  },
  body: {
    flex: 1,
    width: '100%',
    maxWidth: 1100,
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
  },
  bodyMobileScroll: {
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
  },
  bodyWide: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  mapWrap: {
    flex: 1,
    minHeight: 220,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: hud.line,
    overflow: 'hidden',
  },
  mapWrapMobile: {
    height: 260,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: hud.line,
    overflow: 'hidden',
  },
  mobileTeamList: {
    gap: spacing.sm,
  },
  mapHudTag: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: 'rgba(5, 12, 24, 0.82)',
    borderWidth: 1,
    borderColor: hud.line,
  },
  mapHudDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.primary,
  },
  mapHudText: {
    color: colors.cyan,
    fontSize: 8,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  mapControls: {
    position: 'absolute',
    top: 10,
    right: 10,
    gap: spacing.sm,
  },
  noPoints: {
    position: 'absolute',
    alignSelf: 'center',
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.full,
    backgroundColor: 'rgba(5, 12, 24, 0.88)',
    borderWidth: 1,
    borderColor: 'rgba(255, 200, 87, 0.28)',
  },
  noPointsText: {
    color: colors.warning,
    fontSize: typography.tiny,
    fontWeight: '700',
  },
  mapCount: {
    position: 'absolute',
    left: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: 'rgba(6, 13, 26, 0.85)',
  },
  mapCountDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
  },
  mapCountText: {
    color: colors.textSoft,
    fontSize: 10,
    fontWeight: '700',
  },
  panel: {
    gap: spacing.sm,
  },
  panelWide: {
    width: 370,
    flexShrink: 0,
  },
  selectedCard: {
    gap: spacing.md,
    padding: spacing.md,
  },
  selectedTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  selectedName: {
    color: colors.text,
    fontSize: typography.body,
    fontWeight: '700',
  },
  selectedUser: {
    color: colors.muted,
    fontSize: typography.tiny,
    marginTop: 1,
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  locationBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: 'rgba(4, 10, 20, 0.4)',
    borderWidth: 1,
    borderColor: hud.lineSoft,
  },
  coords: {
    color: colors.text,
    fontSize: typography.small,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  metaText: {
    color: colors.muted,
    fontSize: 10,
    marginTop: 2,
  },
  trackingAlert: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.warningSoft,
    borderWidth: 1,
    borderColor: 'rgba(251, 191, 36, 0.22)',
  },
  trackingAlertText: {
    flex: 1,
    color: colors.textSoft,
    fontSize: typography.tiny,
    lineHeight: 16,
  },
  noLocationText: {
    color: colors.muted,
    fontSize: typography.small,
    lineHeight: 18,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  wideList: {
    flex: 1,
  },
  wideListContent: {
    gap: spacing.sm,
    paddingBottom: spacing.md,
  },
  wideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    paddingRight: spacing.md,
    borderRadius: radius.md,
    backgroundColor: 'rgba(12, 26, 46, 0.88)',
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  wideRowActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  wideRowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  wideName: {
    color: colors.text,
    fontSize: typography.small,
    fontWeight: '700',
  },
  wideMeta: {
    color: colors.muted,
    fontSize: typography.tiny,
    marginTop: 2,
  },
  rowRequest: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(45, 240, 181, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(45, 240, 181, 0.24)',
  },
});
