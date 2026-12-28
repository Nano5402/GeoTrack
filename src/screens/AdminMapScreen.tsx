import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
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
  EmptyState,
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
import type { MapMarker, TeamMember } from '@/lib/types';
import { colors, hud, radius, spacing, typography } from '@/theme';

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || 'Sin nombre';
}

function markerColor(member: TeamMember): string {
  if (member.pendingRequests > 0) return colors.warning;
  if (!member.lastCheckin) return colors.faint;
  const ageMs = Date.now() - new Date(member.lastCheckin.createdAt).getTime();
  return ageMs <= 24 * 60 * 60 * 1000 ? colors.primary : colors.info;
}

export default function AdminMapScreen() {
  const { team, refresh, refreshing } = useApp();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const wide = width >= 900;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [requestTarget, setRequestTarget] = useState<RequestTarget | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fitSignal, setFitSignal] = useState(0);

  const located = useMemo(
    () => team.filter((member) => member.lastCheckin),
    [team],
  );

  const effectiveSelectedId =
    (selectedId && team.some((member) => member.profile.id === selectedId)
      ? selectedId
      : located[0]?.profile.id ?? team[0]?.profile.id) ?? null;

  const selectedMember =
    team.find((member) => member.profile.id === effectiveSelectedId) ?? null;

  const markers: MapMarker[] = useMemo(
    () =>
      located.map((member) => ({
        id: member.profile.id,
        latitude: member.lastCheckin!.latitude,
        longitude: member.lastCheckin!.longitude,
        label: firstName(member.profile.fullName),
        color: markerColor(member),
        selected: member.profile.id === effectiveSelectedId,
      })),
    [effectiveSelectedId, located],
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

  const renderMemberRow = (member: TeamMember) => {
    const active = member.profile.id === effectiveSelectedId;
    const last = member.lastCheckin;
    return (
      <Pressable
        key={member.profile.id}
        onPress={() => setSelectedId(member.profile.id)}
        style={({ pressed }) => [
          styles.wideRow,
          active && styles.wideRowActive,
          pressed && { opacity: 0.8 },
        ]}
        accessibilityRole="button"
        accessibilityLabel={`Ver a ${member.profile.fullName} en el mapa`}
      >
        <Avatar
          name={member.profile.fullName}
          size={38}
          status={last ? 'online' : 'offline'}
        />
        <View style={styles.flex}>
          <Text style={styles.wideName} numberOfLines={1}>
            {member.profile.fullName}
          </Text>
          <Text style={styles.wideMeta} numberOfLines={1}>
            {last
              ? `${formatRelative(last.createdAt)} · ${formatAccuracy(last.accuracyM)}`
              : 'Sin ubicación registrada'}
          </Text>
        </View>
        {member.pendingRequests > 0 ? (
          <Badge label={String(member.pendingRequests)} tone="warning" />
        ) : null}
        <Ionicons
          name={active ? 'radio-button-on' : 'radio-button-off'}
          size={17}
          color={active ? colors.primary : colors.faint}
        />
      </Pressable>
    );
  };

  const renderSelectedCard = (member: TeamMember) => {
    const last = member.lastCheckin;
    return (
      <Card style={styles.selectedCard}>
        <HudCorners
          size={12}
          inset={-1}
          color={
            member.trackingStatus?.active ? 'rgba(45, 240, 181, 0.4)' : hud.line
          }
        />
        <View style={styles.selectedTop}>
          <Avatar
            name={member.profile.fullName}
            size={46}
            status={last ? 'online' : 'offline'}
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
          {last ? (
            <Badge
              label={`Último envío ${formatRelative(last.createdAt)}`}
              tone="success"
              icon="time-outline"
            />
          ) : (
            <Badge label="Sin envíos" tone="neutral" />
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
            icon={
              member.trackingStatus?.active ? 'navigate' : 'pause-outline'
            }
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

        {last ? (
          <View style={styles.locationBox}>
            <Ionicons name="location" size={16} color={colors.primary} />
            <View style={styles.flex}>
              <Text style={styles.coords} numberOfLines={1}>
                {formatCoords(last.latitude, last.longitude, 5)}
              </Text>
              <Text style={styles.metaText} numberOfLines={1}>
                Precisión {formatAccuracy(last.accuracyM)} · Lat/Lng exactos
              </Text>
            </View>
          </View>
        ) : (
          <Text style={styles.noLocationText}>
            Esta persona aún no ha enviado ninguna ubicación con foto.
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
            {located.length} punto{located.length === 1 ? '' : 's'} · última ubicación
          </Text>
        </View>
      ) : null}
    </View>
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
          subtitle={`${located.length} de ${team.length} personas con ubicación · Arrastra el mapa y toca un punto para ver a la persona.`}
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
                {team.map(renderMemberRow)}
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
          <View style={styles.mobileTeamList}>{team.map(renderMemberRow)}</View>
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
  stripContent: {
    gap: spacing.sm,
    paddingRight: spacing.lg,
    paddingVertical: 2,
  },
  memberChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 7,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    maxWidth: 160,
  },
  memberChipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  memberChipText: {
    gap: 1,
    flexShrink: 1,
  },
  memberChipName: {
    color: colors.textSoft,
    fontSize: typography.tiny,
    fontWeight: '700',
  },
  memberChipMeta: {
    color: colors.faint,
    fontSize: 9,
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
    gap: spacing.md,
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
});
