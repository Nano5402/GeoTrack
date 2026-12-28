import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import { AdminHeader } from '@/components/AdminHeader';
import { MapPreview } from '@/components/MapPreview';
import { Screen } from '@/components/Screen';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  HudCorners,
  IconButton,
  StatTile,
} from '@/components/ui';
import { useApp } from '@/hooks/useApp';
import { demoFetchLocationPoints, demoTrackingStatuses } from '@/lib/demo';
import { formatRelative, formatTime } from '@/lib/geo';
import {
  cleanRoutePoints,
  computeRouteStats,
  formatDayLabel,
  formatDayLong,
  formatDistance,
  formatDuration,
  localDateKey,
  shiftLocalDay,
  sortRoutePoints,
  startOfLocalDay,
  endOfLocalDay,
  trackingReasonHint,
  trackingStatusLabel,
  trackingStatusTone,
} from '@/lib/routes';
import {
  matchRouteToStreets,
  type StreetMatchedRoute,
} from '@/lib/street-routing';
import {
  fetchRoutePointsRange,
  fetchTrackingStatusesRemote,
  subscribeToRouteChanges,
} from '@/lib/supabase';
import type {
  LocationPoint,
  MapMarker,
  MapPolyline,
  TeamMember,
  TrackingStatus,
} from '@/lib/types';
import { colors, hud, radius, spacing, typography } from '@/theme';

const MAX_DAYS_BACK = 30;
const QUICK_DAY_OFFSETS = [0, 1, 2, 3, 4];

function shortStatusLabel(status: TrackingStatus | null): string {
  if (!status) return 'Sin activar';
  return status.active ? 'Rastreando' : 'Sin rastreo';
}

function adminTrackingHint(status: TrackingStatus | null): string {
  if (!status) {
    return 'El trabajador aún no ha abierto GeoTrack con el rastreo activado.';
  }
  switch (status.reason) {
    case 'active':
      return '';
    case 'no_background_permission':
      return 'Pide al trabajador que abra GeoTrack y elija «Permitir todo el tiempo» en los ajustes de ubicación.';
    case 'no_location_permission':
      return 'Pide al trabajador que conceda el permiso de ubicación en GeoTrack.';
    case 'location_services_off':
      return 'La ubicación del teléfono está desactivada. Debe activarla para reanudar el recorrido.';
    case 'not_tracking':
      return 'Debe abrir GeoTrack y tocar «Activar rastreo» una sola vez.';
    case 'unsupported':
      return 'El dispositivo no permite rastreo en segundo plano.';
    default:
      return status.message ?? 'Revisa los permisos de ubicación del teléfono del trabajador.';
  }
}

function WorkerRouteCard({
  member,
  points,
  status,
  photoByCheckinId,
  wide,
}: {
  member: TeamMember;
  points: LocationPoint[];
  status: TrackingStatus | null;
  photoByCheckinId: Map<string, string>;
  wide: boolean;
}) {
  const ordered = useMemo(() => sortRoutePoints(points), [points]);
  const cleaned = useMemo(() => cleanRoutePoints(ordered), [ordered]);
  const cleanedKey = useMemo(
    () =>
      cleaned
        .map((point) => `${point.latitude.toFixed(5)},${point.longitude.toFixed(5)}`)
        .join('|'),
    [cleaned],
  );
  const [matchedState, setMatchedState] = useState<{
    key: string;
    route: StreetMatchedRoute;
  } | null>(null);
  const [fitSignal, setFitSignal] = useState(0);
  const active = Boolean(status?.active);

  useEffect(() => {
    if (cleaned.length < 2) return;
    let cancelled = false;
    void matchRouteToStreets(cleaned)
      .then((route) => {
        if (!cancelled) {
          setMatchedState({ key: cleanedKey, route });
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [cleaned, cleanedKey]);

  const matched =
    cleaned.length >= 2 && matchedState?.key === cleanedKey
      ? matchedState.route
      : null;

  const routePath = useMemo(
    () =>
      matched && matched.points.length >= 2
        ? matched.points
        : cleaned.map((point) => ({
            latitude: point.latitude,
            longitude: point.longitude,
          })),
    [cleaned, matched],
  );

  const stats = useMemo(
    () =>
      computeRouteStats(ordered, {
        cleaned,
        snappedDistanceMeters: matched?.snapped ? matched.distanceMeters : null,
      }),
    [cleaned, matched, ordered],
  );

  const isStationary = cleaned.length === 1;

  const markers = useMemo<MapMarker[]>(() => {
    if (cleaned.length === 0) return [];
    const list: MapMarker[] = [];
    if (routePath.length > 1) {
      const first = routePath[0];
      const last = routePath[routePath.length - 1];
      list.push({
        id: 'start',
        latitude: first.latitude,
        longitude: first.longitude,
        kind: 'start',
        color: colors.primary,
      });
      list.push({
        id: 'end',
        latitude: last.latitude,
        longitude: last.longitude,
        kind: 'end',
        color: colors.cyan,
        pulse: active,
      });
    } else {
      const only = cleaned[0];
      list.push({
        id: 'only',
        latitude: only.latitude,
        longitude: only.longitude,
        kind: 'start',
        color: colors.primary,
        pulse: active,
      });
    }
    for (const point of ordered) {
      if (point.source !== 'checkin') continue;
      list.push({
        id: point.checkinId ? `checkin:${point.checkinId}` : `pt:${point.id}`,
        latitude: point.latitude,
        longitude: point.longitude,
        label: `Foto ${formatTime(point.capturedAt)}`,
        color: colors.warning,
        kind: 'photo',
        image: point.checkinId ? photoByCheckinId.get(point.checkinId) ?? null : null,
      });
    }
    return list;
  }, [active, cleaned, ordered, photoByCheckinId, routePath]);

  const polylines = useMemo<MapPolyline[]>(() => {
    if (routePath.length < 2) return [];
    return [
      {
        id: `${member.profile.id}-route`,
        points: routePath,
        color: colors.primary,
        weight: 4.5,
        opacity: 0.98,
        casing: true,
        snapped: Boolean(matched?.snapped),
      },
    ];
  }, [matched?.snapped, member.profile.id, routePath]);

  const statusTone = active ? 'success' : trackingStatusTone(status) === 'neutral' ? 'neutral' : 'warning';

  return (
    <Card style={styles.workerCard}>
      <HudCorners
        size={12}
        inset={6}
        color={active ? 'rgba(45, 240, 181, 0.42)' : hud.lineSoft}
      />
      <View style={styles.workerHead}>
        <View style={styles.workerHeader}>
          <Avatar
            name={member.profile.fullName}
            size={42}
            status={active ? 'online' : 'offline'}
          />
          <View style={styles.flex}>
            <Text style={styles.workerName} numberOfLines={1}>
              {member.profile.fullName}
            </Text>
            <Text style={styles.workerUser} numberOfLines={1}>
              @{member.profile.username}
            </Text>
          </View>
          <Badge
            label={shortStatusLabel(status)}
            tone={statusTone}
            icon={active ? 'navigate' : 'pause-outline'}
          />
        </View>

        {!active ? (
          <View style={styles.trackingAlert}>
            <Ionicons
              name={status ? 'alert-circle-outline' : 'information-circle-outline'}
              size={16}
              color={
                trackingStatusTone(status) === 'danger'
                  ? colors.danger
                  : trackingStatusTone(status) === 'neutral'
                    ? colors.muted
                    : colors.warning
              }
            />
            <View style={styles.flex}>
              <Text
                style={[
                  styles.trackingAlertTitle,
                  trackingStatusTone(status) === 'neutral' && { color: colors.muted },
                ]}
              >
                {trackingStatusLabel(status)}
              </Text>
              <Text style={styles.trackingAlertText}>{adminTrackingHint(status)}</Text>
              {status ? (
                <Text style={styles.trackingAlertMeta}>
                  Estado reportado {formatRelative(status.updatedAt)}
                </Text>
              ) : null}
            </View>
          </View>
        ) : null}
      </View>

      {ordered.length === 0 ? (
        <View style={[styles.mapEmpty, { height: wide ? 240 : 190 }]}>
          <View style={styles.mapEmptyIcon}>
            <Ionicons
              name={active ? 'navigate-outline' : 'map-outline'}
              size={26}
              color={active ? colors.primary : colors.faint}
            />
          </View>
          <Text style={styles.mapEmptyTitle}>
            {active
              ? 'Rastreo activo, aún sin puntos'
              : status
                ? 'Sin recorrido en este día'
                : 'Recorrido sin activar'}
          </Text>
          <Text style={styles.mapEmptyText}>
            {active
              ? 'Cuando el teléfono envíe la primera lectura GPS aparecerá aquí automáticamente.'
              : 'El recorrido aparecerá cuando el trabajador active el rastreo en segundo plano y el teléfono registre puntos.'}
          </Text>
        </View>
      ) : (
        <View style={styles.mapFrame}>
          <MapPreview
            height={wide ? 330 : 268}
            markers={markers}
            polylines={polylines}
            interactive
            fitSignal={fitSignal}
            style={styles.mapInner}
            onMarkerPress={(id) => {
              if (id.startsWith('checkin:')) {
                const checkinId = id.slice('checkin:'.length);
                router.push(`/visita/${checkinId}`);
              }
            }}
          />
          <View style={styles.mapTag} pointerEvents="none">
            <View style={styles.mapTagDot} />
            <Text style={styles.mapTagText}>
              {isStationary
                ? 'EN EL MISMO SITIO'
                : active
                  ? 'EN RUTA AHORA'
                  : 'RECORRIDO EN MAPA'}
            </Text>
          </View>
          <View style={styles.mapFitButton}>
            <IconButton
              icon="scan-outline"
              size={36}
              onPress={() => setFitSignal((value) => value + 1)}
              accessibilityLabel="Centrar recorrido en el mapa"
              background="rgba(6, 13, 26, 0.86)"
              tone={colors.cyan}
            />
          </View>
          <View style={styles.mapLegend} pointerEvents="none">
            {isStationary ? (
              <View style={styles.legendItem}>
                <View style={[styles.legendStart, { backgroundColor: colors.primary }]} />
                <Text style={styles.legendText}>En el sitio · sin desplazamiento</Text>
              </View>
            ) : (
              <>
                <View style={styles.legendItem}>
                  <View style={[styles.legendStart, { backgroundColor: colors.primary }]} />
                  <Text style={styles.legendText}>Inicio</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.legendEnd, { backgroundColor: colors.cyan }]} />
                  <Text style={styles.legendText}>Fin</Text>
                </View>
              </>
            )}
            {stats.checkinCount > 0 ? (
              <View style={styles.legendItem}>
                <View style={[styles.legendPhoto, { borderColor: colors.warning }]} />
                <Text style={styles.legendText}>
                  {stats.checkinCount} foto{stats.checkinCount === 1 ? '' : 's'}
                </Text>
              </View>
            ) : null}
          </View>
        </View>
      )}

      {ordered.length > 0 ? (
        <View style={styles.statsBox}>
          <View style={styles.tripRow}>
            <View style={styles.tripCol}>
              <Text style={styles.tripLabel}>Distancia</Text>
              <Text style={styles.tripValue} numberOfLines={1} adjustsFontSizeToFit>
                {formatDistance(stats.distanceMeters)}
              </Text>
            </View>
            <View style={styles.tripDivider} />
            <View style={styles.tripCol}>
              <Text style={styles.tripLabel}>Duración</Text>
              <Text style={styles.tripValue} numberOfLines={1} adjustsFontSizeToFit>
                {formatDuration(stats.durationMs)}
              </Text>
            </View>
            <View style={styles.tripDivider} />
            <View style={styles.tripCol}>
              <Text style={styles.tripLabel}>Puntos GPS</Text>
              <Text style={styles.tripValue} numberOfLines={1} adjustsFontSizeToFit>
                {stats.pointCount}
              </Text>
            </View>
          </View>
          <View style={styles.tripFootRow}>
            <View style={styles.tripFootItem}>
              <Ionicons name="play-circle" size={13} color={colors.primary} />
              <Text style={styles.tripFootText}>
                Inicio {stats.startAt ? formatTime(stats.startAt) : '—'}
              </Text>
            </View>
            <View style={styles.tripFootItem}>
              <Ionicons name="flag" size={13} color={colors.cyan} />
              <Text style={styles.tripFootText}>
                Fin {stats.endAt ? formatTime(stats.endAt) : '—'}
              </Text>
            </View>
            <View style={styles.tripFootItem}>
              <Ionicons
                name="camera-outline"
                size={13}
                color={stats.checkinCount > 0 ? colors.warning : colors.faint}
              />
              <Text style={styles.tripFootText}>
                {stats.checkinCount} foto{stats.checkinCount === 1 ? '' : 's'}
              </Text>
            </View>
          </View>
        </View>
      ) : null}

      {status && !active && status.reason === 'no_background_permission' ? (
        <Text style={[styles.workerHint, styles.workerFoot]}>
          {trackingReasonHint('no_background_permission')}
        </Text>
      ) : null}
    </Card>
  );
}

export default function AdminRoutesScreen() {
  const { mode, team, checkins, refresh, refreshing } = useApp();
  const { width } = useWindowDimensions();
  const wide = width >= 900;

  const [dayOffset, setDayOffset] = useState(0);
  const selectedDay = useMemo(() => shiftLocalDay(new Date(), -dayOffset), [dayOffset]);
  const dayKey = localDateKey(selectedDay);
  const fromIso = useMemo(() => startOfLocalDay(selectedDay).toISOString(), [selectedDay]);
  const toIso = useMemo(() => endOfLocalDay(selectedDay).toISOString(), [selectedDay]);

  const [points, setPoints] = useState<LocationPoint[]>([]);
  const [pointsLoading, setPointsLoading] = useState(true);
  const [pointsError, setPointsError] = useState<string | null>(null);
  const [statuses, setStatuses] = useState<Record<string, TrackingStatus>>({});
  const pointsSeq = useRef(0);
  const statusesSeq = useRef(0);

  const loadPoints = useCallback(
    async (options?: { silent?: boolean }) => {
      if (mode !== 'remote' && mode !== 'demo') return;
      const seq = pointsSeq.current + 1;
      pointsSeq.current = seq;
      if (!options?.silent) setPointsLoading(true);
      try {
        const next =
          mode === 'demo'
            ? await demoFetchLocationPoints(fromIso, toIso)
            : await fetchRoutePointsRange(fromIso, toIso);
        if (pointsSeq.current !== seq) return;
        setPoints(next);
        setPointsError(null);
      } catch (error) {
        if (pointsSeq.current !== seq) return;
        setPointsError(
          error instanceof Error
            ? error.message
            : 'No se pudo cargar el recorrido del día.',
        );
      } finally {
        if (pointsSeq.current === seq) setPointsLoading(false);
      }
    },
    [fromIso, mode, toIso],
  );

  const loadStatuses = useCallback(
    async (options?: { silent?: boolean }) => {
      if (mode !== 'remote' && mode !== 'demo') return;
      const seq = statusesSeq.current + 1;
      statusesSeq.current = seq;
      try {
        const list =
          mode === 'demo'
            ? await demoTrackingStatuses()
            : await fetchTrackingStatusesRemote();
        if (statusesSeq.current !== seq) return;
        const next: Record<string, TrackingStatus> = {};
        for (const item of list) next[item.userId] = item;
        setStatuses(next);
      } catch (error) {
        if (!options?.silent) {
          console.warn('No se pudo cargar el estado del rastreo:', error);
        }
      }
    },
    [mode],
  );

  // Al entrar o volver a la pestaña se refresca el equipo y el estado del
  // rastreo; los puntos del día los carga el efecto siguiente.
  useFocusEffect(
    useCallback(() => {
      void refresh();
      void loadStatuses({ silent: true });
    }, [loadStatuses, refresh]),
  );

  // Carga los puntos del día seleccionado (y los recarga al cambiar de día).
  useEffect(() => {
    const timer = setTimeout(() => {
      void loadPoints();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadPoints]);

  // Tiempo real: nuevos puntos GPS y cambios de estado de rastreo.
  useEffect(() => {
    if (mode !== 'remote') return;
    let pointTimer: ReturnType<typeof setTimeout> | null = null;
    let statusTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeToRouteChanges({
      onPoints: () => {
        if (pointTimer) clearTimeout(pointTimer);
        pointTimer = setTimeout(() => {
          void loadPoints({ silent: true });
        }, 1200);
      },
      onStatuses: () => {
        if (statusTimer) clearTimeout(statusTimer);
        statusTimer = setTimeout(() => {
          void loadStatuses({ silent: true });
        }, 600);
      },
    });
    return () => {
      if (pointTimer) clearTimeout(pointTimer);
      if (statusTimer) clearTimeout(statusTimer);
      unsubscribe();
    };
  }, [loadPoints, loadStatuses, mode]);

  const onRefresh = useCallback(async () => {
    await Promise.all([refresh(), loadStatuses(), loadPoints()]);
  }, [loadPoints, loadStatuses, refresh]);

  const dayChips = useMemo(() => {
    const offsets = [...QUICK_DAY_OFFSETS];
    if (!offsets.includes(dayOffset)) offsets.push(dayOffset);
    return offsets
      .sort((a, b) => a - b)
      .map((offset) => {
        const date = shiftLocalDay(new Date(), -offset);
        const label =
          offset === 0 ? 'Hoy' : offset === 1 ? 'Ayer' : formatDayLabel(date);
        return { offset, label };
      });
  }, [dayOffset]);

  const pointsByEmployee = useMemo(() => {
    const map = new Map<string, LocationPoint[]>();
    for (const point of points) {
      const list = map.get(point.employeeId);
      if (list) list.push(point);
      else map.set(point.employeeId, [point]);
    }
    return map;
  }, [points]);

  // Miniatura de la foto de cada envío para mostrarla como marcador en el mapa.
  const photoByCheckinId = useMemo(() => {
    const map = new Map<string, string>();
    for (const checkin of checkins) {
      const uri = checkin.photoUrl ?? checkin.photoPath ?? '';
      if (/^(https?:|data:|file:|blob:|content:)/i.test(uri)) map.set(checkin.id, uri);
    }
    return map;
  }, [checkins]);

  const statusFor = (member: TeamMember): TrackingStatus | null =>
    statuses[member.profile.id] ?? member.trackingStatus ?? null;

  const activeCount = team.filter(
    (member) => (statuses[member.profile.id] ?? member.trackingStatus)?.active,
  ).length;

  const totalPoints = points.length;
  const totalTracked = team.filter(
    (member) => (pointsByEmployee.get(member.profile.id)?.length ?? 0) > 0,
  ).length;
  const busy = refreshing || pointsLoading;

  return (
    <Screen refreshing={busy} onRefresh={onRefresh}>
      <AdminHeader
        title="Recorridos"
        subtitle="Un mapa independiente por trabajador y día, con la ruta completa registrada en segundo plano, horarios, distancia y fotos."
        onRefresh={() => void onRefresh()}
      />

      <View style={styles.dayNav}>
        <HudCorners size={11} inset={6} color={hud.line} />
        <IconButton
          icon="chevron-back"
          onPress={() =>
            setDayOffset((value) => Math.min(MAX_DAYS_BACK, value + 1))
          }
          accessibilityLabel="Día anterior"
          background={colors.surfaceAlt}
          tone={colors.cyan}
          size={40}
        />
        <View style={styles.dayCenter}>
          <Text style={styles.dayTitle}>{formatDayLabel(selectedDay)}</Text>
          <Text style={styles.daySubtitle}>{formatDayLong(selectedDay)}</Text>
        </View>
        <IconButton
          icon="chevron-forward"
          onPress={() => setDayOffset((value) => Math.max(0, value - 1))}
          accessibilityLabel="Día siguiente"
          background={colors.surfaceAlt}
          tone={dayOffset === 0 ? colors.faint : colors.cyan}
          size={40}
        />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.dayChips}
      >
        {dayChips.map((chip) => (
          <Chip
            key={chip.offset}
            label={chip.label}
            active={dayOffset === chip.offset}
            onPress={() => setDayOffset(chip.offset)}
          />
        ))}
      </ScrollView>

      <View style={[styles.summaryGrid, !wide && styles.summaryGridWrap]}>
        <StatTile
          compact
          label="Trabajadores"
          value={String(team.length)}
          icon="people-outline"
          tone={colors.cyan}
          style={!wide ? styles.summaryTileMobile : undefined}
        />
        <StatTile
          compact
          label="Rastreando"
          value={String(activeCount)}
          icon="radio-outline"
          tone={activeCount > 0 ? colors.primary : colors.faint}
          style={!wide ? styles.summaryTileMobile : undefined}
        />
        <StatTile
          compact
          label="Con recorrido"
          value={String(totalTracked)}
          icon="map-outline"
          tone={colors.electric}
          style={!wide ? styles.summaryTileMobile : undefined}
        />
        <StatTile
          compact
          label="Puntos GPS"
          value={String(totalPoints)}
          icon="git-commit-outline"
          tone={colors.warning}
          style={!wide ? styles.summaryTileMobile : undefined}
        />
      </View>

      {pointsLoading && points.length === 0 ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={styles.loadingText}>Cargando recorridos del día…</Text>
        </View>
      ) : null}

      {pointsError ? (
        <Card style={styles.errorCard}>
          <View style={styles.errorRow}>
            <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
            <Text style={styles.errorText}>{pointsError}</Text>
          </View>
          <Button
            label="Reintentar"
            icon="refresh-outline"
            variant="secondary"
            onPress={() => void loadPoints()}
          />
        </Card>
      ) : null}

      {team.length === 0 ? (
        <Card>
          <EmptyState
            icon="people-outline"
            title="Aún no hay trabajadores"
            message="Crea la primera cuenta desde Usuarios para empezar a registrar recorridos diarios aquí."
          />
          <Button
            label="Ir a Usuarios"
            icon="person-add-outline"
            onPress={() => router.push('/(tabs)/usuarios')}
          />
        </Card>
      ) : (
        <View style={[styles.cards, wide && styles.cardsWide]}>
          {team.map((member) => {
            const status = statusFor(member);
            const memberPoints = pointsByEmployee.get(member.profile.id) ?? [];
            return (
              <View
                key={`${member.profile.id}-${dayKey}`}
                style={wide ? styles.cellWide : undefined}
              >
                <WorkerRouteCard
                  member={member}
                  points={memberPoints}
                  status={status}
                  photoByCheckinId={photoByCheckinId}
                  wide={wide}
                />
              </View>
            );
          })}
        </View>
      )}

    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  dayNav: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.md,
    padding: spacing.sm,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(15, 32, 55, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(56, 217, 255, 0.24)',
    position: 'relative',
  },
  dayCenter: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  dayTitle: {
    color: colors.text,
    fontSize: typography.heading,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  daySubtitle: {
    color: colors.muted,
    fontSize: typography.tiny,
    textTransform: 'capitalize',
  },
  dayChips: {
    gap: spacing.sm,
    paddingBottom: spacing.md,
  },
  summaryGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  summaryGridWrap: {
    flexWrap: 'wrap',
  },
  summaryTileMobile: {
    flexBasis: '47%',
    flexGrow: 1,
    minWidth: 140,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  loadingText: {
    color: colors.muted,
    fontSize: typography.tiny,
  },
  errorCard: {
    gap: spacing.md,
    marginBottom: spacing.lg,
    borderColor: 'rgba(248, 113, 113, 0.35)',
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  errorText: {
    flex: 1,
    color: colors.textSoft,
    fontSize: typography.small,
    lineHeight: 18,
  },
  cards: {
    gap: spacing.lg,
  },
  cardsWide: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
  },
  cellWide: {
    width: '48.9%',
    flexGrow: 1,
    minWidth: 420,
  },
  workerCard: {
    padding: 0,
    gap: 0,
    overflow: 'hidden',
    borderColor: hud.line,
  },
  workerHead: {
    padding: spacing.md,
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  workerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  workerName: {
    color: colors.text,
    fontSize: typography.body,
    fontWeight: '700',
  },
  workerUser: {
    color: colors.muted,
    fontSize: typography.tiny,
    marginTop: 1,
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
  trackingAlertTitle: {
    color: colors.warning,
    fontSize: typography.tiny,
    fontWeight: '800',
    lineHeight: 16,
  },
  trackingAlertText: {
    color: colors.textSoft,
    fontSize: typography.tiny,
    lineHeight: 16,
    marginTop: 2,
  },
  trackingAlertMeta: {
    color: colors.faint,
    fontSize: 10,
    marginTop: 3,
  },
  mapFrame: {
    position: 'relative',
    width: '100%',
    backgroundColor: '#060D1A',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: hud.hairline,
  },
  mapInner: {
    borderRadius: 0,
    borderWidth: 0,
  },
  mapTag: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: 'rgba(6, 13, 26, 0.86)',
    borderWidth: 1,
    borderColor: hud.line,
  },
  mapTagDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
    shadowColor: colors.primary,
    shadowOpacity: 0.9,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 0 },
  },
  mapTagText: {
    color: '#D7E6F7',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  mapFitButton: {
    position: 'absolute',
    top: 10,
    right: 10,
  },
  mapLegend: {
    position: 'absolute',
    left: 10,
    bottom: 26,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: 'rgba(6, 13, 26, 0.86)',
    borderWidth: 1,
    borderColor: hud.line,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendStart: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  legendEnd: {
    width: 9,
    height: 9,
    borderRadius: 3,
  },
  legendPhoto: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
    backgroundColor: 'rgba(255, 200, 87, 0.18)',
  },
  legendText: {
    color: '#C9D8EA',
    fontSize: 10,
    fontWeight: '700',
  },
  mapEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    margin: spacing.lg,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt,
  },
  mapEmptyIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(56, 217, 255, 0.08)',
    borderWidth: 1,
    borderColor: hud.line,
    marginBottom: 2,
  },
  mapEmptyTitle: {
    color: colors.textSoft,
    fontSize: typography.small,
    fontWeight: '700',
    textAlign: 'center',
  },
  mapEmptyText: {
    color: colors.muted,
    fontSize: typography.tiny,
    lineHeight: 16,
    textAlign: 'center',
    maxWidth: 320,
  },
  statsBox: {
    gap: spacing.md,
    paddingVertical: 14,
    paddingHorizontal: spacing.lg,
    backgroundColor: 'rgba(4, 10, 20, 0.5)',
  },
  tripRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  tripCol: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
  },
  tripLabel: {
    color: colors.muted,
    fontSize: 9,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.7,
  },
  tripValue: {
    color: colors.text,
    fontSize: 21,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  tripDivider: {
    width: 1,
    alignSelf: 'stretch',
    backgroundColor: hud.hairline,
    marginVertical: 2,
  },
  tripFootRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: hud.hairline,
  },
  tripFootItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  tripFootText: {
    color: colors.textSoft,
    fontSize: typography.tiny,
    fontWeight: '600',
  },
  workerHint: {
    color: colors.faint,
    fontSize: typography.tiny,
    lineHeight: 16,
  },
  workerFoot: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
});
