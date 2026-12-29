import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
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
import { exportDocument } from '@/lib/document-export';
import { formatRelative, formatTime } from '@/lib/geo';
import type { ExportFormat, ExportOutcome } from '@/lib/history-report';
import {
  buildRouteReport,
  buildRouteReportCsv,
  buildRouteReportHtml,
  compareRouteDays,
  computeRouteStops,
  routeReportFilename,
} from '@/lib/route-insights';
import {
  cleanRoutePoints,
  computeRouteStats,
  DAILY_ROUTE_WINDOW_LABEL,
  filterDailyRouteWindow,
  formatDayLabel,
  formatDayLong,
  formatDistance,
  formatDuration,
  isWithinDailyRouteWindow,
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

function exportOutcomeMessage(outcome: ExportOutcome): string {
  if (outcome === 'print') {
    return 'Se abrió la ventana de impresión: elige «Guardar como PDF».';
  }
  if (outcome === 'downloaded') {
    return 'Descarga iniciada en tu navegador.';
  }
  return 'Archivo generado. Elige dónde guardarlo o compartirlo.';
}

const MAX_AUTO_MOUNTED_MAPS = 6;

const WorkerRouteCard = memo(function WorkerRouteCard({
  member,
  points,
  previousPoints,
  day,
  status,
  photoByCheckinId,
  wide,
  generatedBy,
  autoMountMap,
}: {
  member: TeamMember;
  points: LocationPoint[];
  previousPoints: LocationPoint[];
  day: Date;
  status: TrackingStatus | null;
  photoByCheckinId: Map<string, string>;
  wide: boolean;
  generatedBy: string | null;
  autoMountMap: boolean;
}) {
  const allOrdered = useMemo(() => sortRoutePoints(points), [points]);
  // El trayecto y las estadísticas solo cubren el horario diario (07:30–16:45).
  const ordered = useMemo(() => filterDailyRouteWindow(allOrdered), [allOrdered]);
  // Las fotos son evidencia: se muestran como marcadores aunque caigan fuera
  // del horario del recorrido.
  const photoPoints = useMemo(
    () => allOrdered.filter((point) => point.source === 'checkin'),
    [allOrdered],
  );
  const photoCount = photoPoints.length;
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
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [manualMapOpen, setManualMapOpen] = useState(false);
  const mapActive = autoMountMap || manualMapOpen;
  const active = Boolean(status?.active);

  const report = useMemo(
    () =>
      buildRouteReport({
        employee: {
          id: member.profile.id,
          fullName: member.profile.fullName,
          username: member.profile.username,
        },
        day,
        points,
        generatedBy,
      }),
    [day, generatedBy, member.profile.fullName, member.profile.id, member.profile.username, points],
  );

  const previousSummary = useMemo(() => {
    if (previousPoints.length === 0) return null;
    const inWindow = filterDailyRouteWindow(sortRoutePoints(previousPoints));
    const previousCleaned = cleanRoutePoints(inWindow);
    return {
      stats: computeRouteStats(inWindow, { cleaned: previousCleaned }),
      stops: computeRouteStops(inWindow).length,
    };
  }, [previousPoints]);

  const comparison = useMemo(
    () =>
      compareRouteDays(
        report.stats,
        previousSummary?.stats,
        report.stopCount,
        previousSummary?.stops ?? 0,
      ),
    [previousSummary?.stats, previousSummary?.stops, report.stats, report.stopCount],
  );

  const runExport = async (format: ExportFormat) => {
    if (exporting) return;
    setExporting(format);
    setExportNotice(null);
    setExportError(null);
    try {
      const outcome = await exportDocument(
        {
          filename: routeReportFilename(report, format),
          csv: buildRouteReportCsv(report),
          html: buildRouteReportHtml(report),
        },
        format,
      );
      setExportNotice(exportOutcomeMessage(outcome));
    } catch (error) {
      setExportError(
        error instanceof Error
          ? error.message
          : 'No se pudo exportar el recorrido.',
      );
    } finally {
      setExporting(null);
    }
  };

  useEffect(() => {
    if (!mapActive || cleaned.length < 2) return;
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
  }, [cleaned, cleanedKey, mapActive]);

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
    const list: MapMarker[] = [];
    if (cleaned.length > 0) {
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
    }
    for (const point of photoPoints) {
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
  }, [active, cleaned, photoByCheckinId, photoPoints, routePath]);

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

      {allOrdered.length === 0 ? (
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
              ? `Cuando el teléfono envíe la primera lectura GPS dentro del horario (${DAILY_ROUTE_WINDOW_LABEL}) aparecerá aquí automáticamente.`
              : `El recorrido aparecerá cuando el trabajador active el rastreo; se registra de ${DAILY_ROUTE_WINDOW_LABEL} (hora local).`}
          </Text>
        </View>
      ) : !mapActive ? (
        <View style={[styles.mapEmpty, { height: wide ? 240 : 196 }]}>
          <View style={styles.mapEmptyIcon}>
            <Ionicons name="map-outline" size={24} color={colors.cyan} />
          </View>
          <Text style={styles.mapEmptyTitle}>
            {formatDistance(stats.distanceMeters)} · {stats.pointCount} puntos GPS
          </Text>
          <Text style={styles.mapEmptyText}>
            El mapa interactivo está en reposo para ahorrar memoria con equipos grandes.
          </Text>
          <Button
            label="Abrir mapa del recorrido"
            icon="navigate-outline"
            variant="secondary"
            onPress={() => setManualMapOpen(true)}
          />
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
              {cleaned.length === 0
                ? 'FOTOS DEL DÍA'
                : isStationary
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
            {cleaned.length === 0 ? null : isStationary ? (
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
            {photoCount > 0 ? (
              <View style={styles.legendItem}>
                <View style={[styles.legendPhoto, { borderColor: colors.warning }]} />
                <Text style={styles.legendText}>
                  {photoCount} foto{photoCount === 1 ? '' : 's'}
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
                color={photoCount > 0 ? colors.warning : colors.faint}
              />
              <Text style={styles.tripFootText}>
                {photoCount} foto{photoCount === 1 ? '' : 's'}
              </Text>
            </View>
          </View>
        </View>
      ) : null}

      {ordered.length > 0 ? (
        <View style={styles.insightBlock}>
          <Text style={styles.insightHeading}>Comparación con el día anterior</Text>
          {comparison.hasPrevious ? (
            <View style={styles.compareRow}>
              <View style={styles.compareItem}>
                <Text style={styles.compareLabel}>Distancia</Text>
                <Text style={styles.compareValue}>
                  {formatDistance(comparison.previousDistanceMeters)}
                </Text>
                <Text
                  style={[
                    styles.compareDelta,
                    comparison.distanceDeltaMeters >= 0
                      ? { color: colors.primary }
                      : { color: colors.warning },
                  ]}
                >
                  {comparison.distanceDeltaMeters >= 0 ? '+' : '−'}
                  {formatDistance(Math.abs(comparison.distanceDeltaMeters))}
                </Text>
              </View>
              <View style={styles.compareItem}>
                <Text style={styles.compareLabel}>Duración</Text>
                <Text style={styles.compareValue}>
                  {formatDuration(comparison.previousDurationMs)}
                </Text>
                <Text
                  style={[
                    styles.compareDelta,
                    comparison.durationDeltaMs >= 0
                      ? { color: colors.primary }
                      : { color: colors.warning },
                  ]}
                >
                  {comparison.durationDeltaMs >= 0 ? '+' : '−'}
                  {formatDuration(Math.abs(comparison.durationDeltaMs))}
                </Text>
              </View>
              <View style={styles.compareItem}>
                <Text style={styles.compareLabel}>Paradas</Text>
                <Text style={styles.compareValue}>{comparison.previousStopCount}</Text>
                <Text
                  style={[
                    styles.compareDelta,
                    comparison.stopDelta >= 0
                      ? { color: colors.primary }
                      : { color: colors.warning },
                  ]}
                >
                  {comparison.stopDelta >= 0 ? '+' : '−'}
                  {Math.abs(comparison.stopDelta)}
                </Text>
              </View>
              <View style={styles.compareItem}>
                <Text style={styles.compareLabel}>Puntos</Text>
                <Text style={styles.compareValue}>{comparison.previousPointCount}</Text>
                <Text
                  style={[
                    styles.compareDelta,
                    comparison.pointDelta >= 0
                      ? { color: colors.primary }
                      : { color: colors.warning },
                  ]}
                >
                  {comparison.pointDelta >= 0 ? '+' : '−'}
                  {Math.abs(comparison.pointDelta)}
                </Text>
              </View>
            </View>
          ) : (
            <Text style={styles.insightEmpty}>
              Sin recorrido del día anterior dentro del horario para comparar.
            </Text>
          )}
        </View>
      ) : null}

      {ordered.length >= 2 ? (
        <View style={styles.insightBlock}>
          <Text style={styles.insightHeading}>
            Paradas y tiempos · {report.stopCount}
          </Text>
          {report.stops.length === 0 ? (
            <Text style={styles.insightEmpty}>
              Sin paradas de 5 minutos o más dentro del horario.
            </Text>
          ) : (
            report.stops.slice(0, 5).map((stop) => (
              <View key={`${stop.index}-${stop.startedAt}`} style={styles.stopRow}>
                <View style={styles.stopIndex}>
                  <Text style={styles.stopIndexText}>{stop.index}</Text>
                </View>
                <View style={styles.flex}>
                  <Text style={styles.stopTitle}>
                    {formatTime(stop.startedAt)} – {formatTime(stop.endedAt)}
                  </Text>
                  <Text style={styles.stopMeta} numberOfLines={1}>
                    {formatDuration(stop.durationMs)} · {stop.pointCount} lecturas ·{' '}
                    {stop.latitude.toFixed(5)}, {stop.longitude.toFixed(5)}
                  </Text>
                </View>
              </View>
            ))
          )}
          {report.stops.length > 5 ? (
            <Text style={styles.insightEmpty}>
              Y {report.stops.length - 5} parada
              {report.stops.length - 5 === 1 ? '' : 's'} más en la exportación.
            </Text>
          ) : null}
        </View>
      ) : null}

      {report.timeline.length > 0 ? (
        <View style={styles.insightBlock}>
          <Text style={styles.insightHeading}>Línea de tiempo del día</Text>
          {report.timeline.slice(0, 6).map((event) => {
            const content = (
              <>
                <View
                  style={[
                    styles.timelineDot,
                    {
                      backgroundColor:
                        event.kind === 'photo'
                          ? colors.warning
                          : event.kind === 'stop'
                            ? colors.info
                            : event.kind === 'end'
                              ? colors.cyan
                              : colors.primary,
                    },
                  ]}
                />
                <Text style={styles.timelineTime}>{formatTime(event.at)}</Text>
                <View style={styles.flex}>
                  <Text style={styles.timelineTitle}>
                    {event.title}
                    {event.checkinId ? ' · ver foto' : ''}
                  </Text>
                  <Text style={styles.timelineDetail} numberOfLines={2}>
                    {event.detail}
                  </Text>
                </View>
              </>
            );
            return event.checkinId ? (
              <Pressable
                key={event.id}
                onPress={() => router.push(`/visita/${event.checkinId}`)}
                style={({ pressed }) => [
                  styles.timelineRow,
                  pressed && { opacity: 0.75 },
                ]}
                accessibilityRole="button"
                accessibilityLabel={`${event.title}. ${event.detail}`}
              >
                {content}
              </Pressable>
            ) : (
              <View key={event.id} style={styles.timelineRow}>
                {content}
              </View>
            );
          })}
          {report.timeline.length > 6 ? (
            <Text style={styles.insightEmpty}>
              Y {report.timeline.length - 6} evento
              {report.timeline.length - 6 === 1 ? '' : 's'} más en la exportación.
            </Text>
          ) : null}
        </View>
      ) : null}

      {allOrdered.length > 0 || photoPoints.length > 0 ? (
        <View style={styles.exportBlock}>
          <View style={styles.exportTextWrap}>
            <Text style={styles.exportTitle}>Exportar recorrido</Text>
            <Text style={styles.exportMeta}>
              Paradas, tiempos y línea de tiempo en CSV o PDF, sin fotografías.
            </Text>
          </View>
          <View style={styles.exportActions}>
            <Button
              label="CSV"
              icon="document-text-outline"
              variant="secondary"
              loading={exporting === 'csv'}
              disabled={exporting !== null}
              onPress={() => void runExport('csv')}
              style={styles.exportButton}
            />
            <Button
              label="PDF"
              icon="download-outline"
              variant="secondary"
              loading={exporting === 'pdf'}
              disabled={exporting !== null}
              onPress={() => void runExport('pdf')}
              style={styles.exportButton}
            />
          </View>
          {exportNotice ? (
            <Text style={styles.exportNotice}>{exportNotice}</Text>
          ) : null}
          {exportError ? (
            <Text style={styles.exportError}>{exportError}</Text>
          ) : null}
        </View>
      ) : null}

      {status && !active && status.reason === 'no_background_permission' ? (
        <Text style={[styles.workerHint, styles.workerFoot]}>
          {trackingReasonHint('no_background_permission')}
        </Text>
      ) : null}
    </Card>
  );
});

export default function AdminRoutesScreen() {
  const { mode, team, checkins, profile, refresh, refreshing } = useApp();
  const { width } = useWindowDimensions();
  const wide = width >= 900;

  const [dayOffset, setDayOffset] = useState(0);
  const selectedDay = useMemo(() => shiftLocalDay(new Date(), -dayOffset), [dayOffset]);
  const dayKey = localDateKey(selectedDay);
  const fromIso = useMemo(() => startOfLocalDay(selectedDay).toISOString(), [selectedDay]);
  const toIso = useMemo(() => endOfLocalDay(selectedDay).toISOString(), [selectedDay]);
  const previousDay = useMemo(() => shiftLocalDay(selectedDay, -1), [selectedDay]);
  const previousFromIso = useMemo(
    () => startOfLocalDay(previousDay).toISOString(),
    [previousDay],
  );
  const previousToIso = useMemo(
    () => endOfLocalDay(previousDay).toISOString(),
    [previousDay],
  );

  const [points, setPoints] = useState<LocationPoint[]>([]);
  const [previousData, setPreviousData] = useState<{
    dayKey: string;
    points: LocationPoint[];
  } | null>(null);
  const [pointsLoading, setPointsLoading] = useState(true);
  const [pointsError, setPointsError] = useState<string | null>(null);
  const [statuses, setStatuses] = useState<Record<string, TrackingStatus>>({});
  const pointsSeq = useRef(0);
  const statusesSeq = useRef(0);
  const currentDayKeyRef = useRef<string>('');
  const latestCreatedAtRef = useRef<string | null>(null);
  const previousCacheRef = useRef<{ dayKey: string; points: LocationPoint[] } | null>(
    null,
  );

  const loadPoints = useCallback(
    async (options?: { silent?: boolean; incremental?: boolean }) => {
      if (mode !== 'remote' && mode !== 'demo') return;
      const seq = pointsSeq.current + 1;
      pointsSeq.current = seq;
      if (!options?.silent) setPointsLoading(true);
      try {
        const canIncremental =
          Boolean(options?.incremental) &&
          mode === 'remote' &&
          currentDayKeyRef.current === dayKey &&
          Boolean(latestCreatedAtRef.current);

        if (canIncremental && latestCreatedAtRef.current) {
          const delta = await fetchRoutePointsRange(fromIso, toIso, {
            afterCreatedIso: latestCreatedAtRef.current,
          });
          if (pointsSeq.current !== seq) return;
          if (delta.length > 0) {
            let maxCreated = latestCreatedAtRef.current;
            for (const pt of delta) {
              if (!maxCreated || pt.createdAt > maxCreated) maxCreated = pt.createdAt;
            }
            latestCreatedAtRef.current = maxCreated;
            setPoints((prev) => {
              const seen = new Set(prev.map((item) => item.id));
              const additions = delta.filter((item) => !seen.has(item.id));
              return additions.length > 0 ? [...prev, ...additions] : prev;
            });
          }
          setPointsError(null);
          return;
        }

        const fetchRange = (from: string, to: string) =>
          mode === 'demo'
            ? demoFetchLocationPoints(from, to)
            : fetchRoutePointsRange(from, to);

        const next = await fetchRange(fromIso, toIso);
        let previous: LocationPoint[] = [];
        if (previousCacheRef.current?.dayKey === dayKey) {
          previous = previousCacheRef.current.points;
        } else {
          try {
            previous = await fetchRange(previousFromIso, previousToIso);
            previousCacheRef.current = { dayKey, points: previous };
          } catch (previousError) {
            console.warn('No se pudo cargar el recorrido del día anterior:', previousError);
          }
        }
        if (pointsSeq.current !== seq) return;

        let maxCreated: string | null = null;
        for (const pt of next) {
          if (!maxCreated || pt.createdAt > maxCreated) maxCreated = pt.createdAt;
        }
        currentDayKeyRef.current = dayKey;
        latestCreatedAtRef.current = maxCreated;
        setPoints(next);
        setPreviousData({ dayKey, points: previous });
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
    [dayKey, fromIso, mode, previousFromIso, previousToIso, toIso],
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
          void loadPoints({ silent: true, incremental: true });
        }, 1800);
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

  const previousPointsByEmployee = useMemo(() => {
    const map = new Map<string, LocationPoint[]>();
    const prevList = previousData?.dayKey === dayKey ? previousData.points : [];
    for (const point of prevList) {
      const list = map.get(point.employeeId);
      if (list) list.push(point);
      else map.set(point.employeeId, [point]);
    }
    return map;
  }, [dayKey, previousData]);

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

  const routeSummaries = useMemo(
    () =>
      team.map((member) => {
        const memberPoints = pointsByEmployee.get(member.profile.id) ?? [];
        const ordered = filterDailyRouteWindow(sortRoutePoints(memberPoints));
        const cleaned = cleanRoutePoints(ordered);
        const stats = computeRouteStats(ordered, { cleaned });
        const stops = computeRouteStops(ordered).length;
        const photos = memberPoints.filter((point) => point.source === 'checkin').length;
        const status = statuses[member.profile.id] ?? member.trackingStatus ?? null;
        return {
          member,
          status,
          stats,
          stops,
          photos,
          hasRoute: ordered.length > 0,
        };
      }),
    [pointsByEmployee, statuses, team],
  );

  const totalPoints = points.filter((point) =>
    isWithinDailyRouteWindow(point.capturedAt),
  ).length;
  const totalTracked = team.filter((member) =>
    (pointsByEmployee.get(member.profile.id) ?? []).some((point) =>
      isWithinDailyRouteWindow(point.capturedAt),
    ),
  ).length;
  const busy = refreshing || pointsLoading;

  return (
    <Screen refreshing={busy} onRefresh={onRefresh}>
      <AdminHeader
        title="Recorridos"
        subtitle={`Un mapa independiente por trabajador y día. El trayecto se registra solo de ${DAILY_ROUTE_WINDOW_LABEL} (hora local), con distancia, horarios y fotos.`}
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

      {team.length > 0 ? (
        <Card style={styles.teamSummaryCard}>
          <View style={styles.teamSummaryHeader}>
            <View style={styles.flex}>
              <Text style={styles.teamSummaryTitle}>Resumen por trabajador</Text>
              <Text style={styles.teamSummarySubtitle}>
                {formatDayLabel(selectedDay)} · {formatDayLong(selectedDay)} · solo{' '}
                {DAILY_ROUTE_WINDOW_LABEL}
              </Text>
            </View>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.teamSummaryScroll}
          >
            {routeSummaries.map(({ member, status, stats, stops, photos, hasRoute }) => {
              const active = Boolean(status?.active);
              return (
                <View key={member.profile.id} style={styles.teamSummaryRow}>
                  <View style={styles.teamSummaryIdentity}>
                    <Avatar
                      name={member.profile.fullName}
                      size={30}
                      status={active ? 'online' : 'offline'}
                    />
                    <View style={styles.flex}>
                      <Text style={styles.teamSummaryName} numberOfLines={1}>
                        {member.profile.fullName}
                      </Text>
                      <Text style={styles.teamSummaryUser} numberOfLines={1}>
                        {active ? 'Rastreando' : 'Sin rastreo'} · {photos} foto
                        {photos === 1 ? '' : 's'}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.teamSummaryMetrics}>
                    <View style={styles.teamSummaryMetric}>
                      <Text style={styles.teamSummaryValue}>
                        {hasRoute ? formatDistance(stats.distanceMeters) : '—'}
                      </Text>
                      <Text style={styles.teamSummaryLabel}>Distancia</Text>
                    </View>
                    <View style={styles.teamSummaryMetric}>
                      <Text style={styles.teamSummaryValue}>
                        {hasRoute ? formatDuration(stats.durationMs) : '—'}
                      </Text>
                      <Text style={styles.teamSummaryLabel}>Duración</Text>
                    </View>
                    <View style={styles.teamSummaryMetric}>
                      <Text style={styles.teamSummaryValue}>{stops}</Text>
                      <Text style={styles.teamSummaryLabel}>Paradas</Text>
                    </View>
                    <View style={styles.teamSummaryMetric}>
                      <Text style={styles.teamSummaryValue}>{stats.pointCount}</Text>
                      <Text style={styles.teamSummaryLabel}>Puntos</Text>
                    </View>
                  </View>
                </View>
              );
            })}
          </ScrollView>
        </Card>
      ) : null}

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
          {(() => {
            let mountedMaps = 0;
            return team.map((member) => {
              const status = statusFor(member);
              const memberPoints = pointsByEmployee.get(member.profile.id) ?? [];
              const memberPrevPoints =
                previousPointsByEmployee.get(member.profile.id) ?? [];
              const hasPoints = memberPoints.length > 0;
              const autoMountMap = hasPoints && mountedMaps < MAX_AUTO_MOUNTED_MAPS;
              if (autoMountMap) mountedMaps += 1;
              return (
                <View
                  key={member.profile.id}
                  style={wide ? styles.cellWide : undefined}
                >
                  <WorkerRouteCard
                    member={member}
                    points={memberPoints}
                    previousPoints={memberPrevPoints}
                    day={selectedDay}
                    status={status}
                    photoByCheckinId={photoByCheckinId}
                    wide={wide}
                    generatedBy={profile?.fullName ?? null}
                    autoMountMap={autoMountMap}
                  />
                </View>
              );
            });
          })()}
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
  teamSummaryCard: {
    gap: spacing.sm,
    marginBottom: spacing.lg,
    padding: spacing.md,
  },
  teamSummaryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  teamSummaryTitle: {
    color: colors.text,
    fontSize: typography.small,
    fontWeight: '800',
  },
  teamSummarySubtitle: {
    color: colors.muted,
    fontSize: typography.tiny,
    marginTop: 1,
    textTransform: 'capitalize',
  },
  teamSummaryScroll: {
    gap: spacing.sm,
    paddingBottom: 2,
  },
  teamSummaryRow: {
    width: 230,
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: 'rgba(4, 10, 20, 0.46)',
    borderWidth: 1,
    borderColor: hud.lineSoft,
  },
  teamSummaryIdentity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  teamSummaryName: {
    color: colors.text,
    fontSize: typography.tiny,
    fontWeight: '800',
  },
  teamSummaryUser: {
    color: colors.muted,
    fontSize: 10,
    marginTop: 1,
  },
  teamSummaryMetrics: {
    flexDirection: 'row',
    gap: 4,
  },
  teamSummaryMetric: {
    flex: 1,
    alignItems: 'center',
    gap: 1,
  },
  teamSummaryValue: {
    color: colors.text,
    fontSize: 11,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  teamSummaryLabel: {
    color: colors.muted,
    fontSize: 8,
    fontWeight: '700',
    textTransform: 'uppercase',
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
  insightBlock: {
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: hud.hairline,
    backgroundColor: 'rgba(4, 10, 20, 0.32)',
  },
  insightHeading: {
    color: colors.cyan,
    fontSize: 9.5,
    fontWeight: '900',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  insightEmpty: {
    color: colors.muted,
    fontSize: typography.tiny,
    lineHeight: 16,
  },
  compareRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  compareItem: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderRadius: radius.md,
    backgroundColor: 'rgba(8, 19, 35, 0.78)',
    borderWidth: 1,
    borderColor: hud.lineSoft,
  },
  compareLabel: {
    color: colors.muted,
    fontSize: 8.5,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  compareValue: {
    color: colors.text,
    fontSize: typography.small,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  compareDelta: {
    fontSize: 9.5,
    fontWeight: '800',
  },
  stopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  stopIndex: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.infoSoft,
    borderWidth: 1,
    borderColor: 'rgba(77, 184, 255, 0.3)',
  },
  stopIndexText: {
    color: colors.info,
    fontSize: 10.5,
    fontWeight: '900',
  },
  stopTitle: {
    color: colors.text,
    fontSize: typography.tiny,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  stopMeta: {
    color: colors.muted,
    fontSize: 10,
    marginTop: 1,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingVertical: 2,
  },
  timelineDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginTop: 5,
  },
  timelineTime: {
    width: 52,
    color: colors.cyan,
    fontSize: 10.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    marginTop: 1,
  },
  timelineTitle: {
    color: colors.text,
    fontSize: typography.tiny,
    fontWeight: '700',
  },
  timelineDetail: {
    color: colors.muted,
    fontSize: 10,
    lineHeight: 14,
    marginTop: 1,
  },
  exportBlock: {
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: hud.hairline,
    backgroundColor: 'rgba(4, 10, 20, 0.45)',
  },
  exportTextWrap: {
    gap: 2,
  },
  exportTitle: {
    color: colors.textSoft,
    fontSize: typography.tiny,
    fontWeight: '800',
  },
  exportMeta: {
    color: colors.muted,
    fontSize: 10.5,
    lineHeight: 15,
  },
  exportActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  exportButton: {
    flex: 1,
    minHeight: 36,
  },
  exportNotice: {
    color: colors.primary,
    fontSize: 10.5,
    lineHeight: 15,
  },
  exportError: {
    color: colors.danger,
    fontSize: 10.5,
    lineHeight: 15,
  },
});
