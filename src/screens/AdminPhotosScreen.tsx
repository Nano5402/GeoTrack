import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import { AdminHeader } from '@/components/AdminHeader';
import {
  ExportHistorySheet,
  type ExportEmployee,
} from '@/components/ExportHistorySheet';
import { Screen } from '@/components/Screen';
import { Badge, Button, Card, Chip, EmptyState, Field, HudLabel, StatTile } from '@/components/ui';
import { useApp } from '@/hooks/useApp';
import {
  formatAccuracy,
  formatCoords,
  formatDateTime,
  formatRelative,
} from '@/lib/geo';
import {
  DATE_RANGE_OPTIONS,
  computeCheckinMetrics,
  dateRangeLabel,
  filterByDateRange,
  formatMinutes,
  formatPercent,
  matchesCheckinSearch,
  type DateRangePreset,
} from '@/lib/metrics';
import type { Checkin } from '@/lib/types';
import { colors, radius, spacing, typography } from '@/theme';

type Owner = {
  id: string;
  name: string;
  username: string;
};

type ExportSelection = {
  key: string;
  employee: ExportEmployee | null;
  range: DateRangePreset;
};

export default function AdminPhotosScreen() {
  const { checkins, team, users, refreshing, refresh } = useApp();
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{ employeeId?: string }>();
  const [filterId, setFilterId] = useState<string>('all');
  const [range, setRange] = useState<DateRangePreset>('all');
  const [query, setQuery] = useState('');
  const [exportSelection, setExportSelection] = useState<ExportSelection | null>(
    null,
  );

  const owners = useMemo<Owner[]>(() => {
    const map = new Map<string, Owner>();
    for (const member of team) {
      map.set(member.profile.id, {
        id: member.profile.id,
        name: member.profile.fullName,
        username: member.profile.username,
      });
    }
    for (const user of users) {
      if (user.role === 'employee' && !map.has(user.id)) {
        map.set(user.id, {
          id: user.id,
          name: user.fullName,
          username: user.username,
        });
      }
    }
    for (const checkin of checkins) {
      if (!map.has(checkin.employeeId)) {
        map.set(checkin.employeeId, {
          id: checkin.employeeId,
          name: checkin.employeeName ?? 'Usuario',
          username: '',
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [checkins, team, users]);

  const ownerById = useMemo(
    () => new Map(owners.map((owner) => [owner.id, owner])),
    [owners],
  );

  // Si dos personas comparten nombre, el filtro muestra también su usuario
  // corto para que no se confundan sus fotos.
  const duplicateNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const owner of owners) {
      const key = owner.name.trim().toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return new Set(
      owners
        .filter((owner) => (counts.get(owner.name.trim().toLowerCase()) ?? 0) > 1)
        .map((owner) => owner.id),
    );
  }, [owners]);

  const ownerFilterLabel = (owner: Owner) =>
    duplicateNames.has(owner.id) && owner.username
      ? `${owner.name} · @${owner.username}`
      : owner.name;

  // La notificación push de un envío abre esta pestaña con ?employeeId=… para
  // mostrar directamente las fotos de quien envió su ubicación.
  const deepLinkedEmployeeId =
    typeof params.employeeId === 'string' && params.employeeId
      ? params.employeeId
      : null;
  const activeFilterId = deepLinkedEmployeeId ?? filterId;

  const selectFilter = (nextId: string) => {
    if (deepLinkedEmployeeId) {
      router.setParams({ employeeId: '' });
    }
    setFilterId(nextId);
  };

  const rangeCheckins = useMemo(
    () => filterByDateRange(checkins, range),
    [checkins, range],
  );

  const countsByOwner = useMemo(() => {
    const counts = new Map<string, number>();
    for (const checkin of rangeCheckins) {
      counts.set(checkin.employeeId, (counts.get(checkin.employeeId) ?? 0) + 1);
    }
    return counts;
  }, [rangeCheckins]);

  const scopedCheckins = useMemo(
    () =>
      activeFilterId === 'all'
        ? rangeCheckins
        : rangeCheckins.filter((checkin) => checkin.employeeId === activeFilterId),
    [rangeCheckins, activeFilterId],
  );

  const filtered = useMemo(() => {
    if (!query.trim()) return scopedCheckins;
    return scopedCheckins.filter((checkin) => {
      const owner = ownerById.get(checkin.employeeId);
      return matchesCheckinSearch(checkin, query, {
        employeeName: owner?.name ?? checkin.employeeName,
        username: owner?.username,
      });
    });
  }, [ownerById, query, scopedCheckins]);

  const metrics = useMemo(
    () =>
      computeCheckinMetrics(
        scopedCheckins,
        owners.map((owner) => ({
          id: owner.id,
          name: owner.name,
          username: owner.username,
        })),
      ),
    [owners, scopedCheckins],
  );

  const activityWorkers = useMemo(
    () => metrics.workers.filter((worker) => worker.total > 0).slice(0, 8),
    [metrics.workers],
  );
  const maxWorkerTotal = Math.max(1, ...activityWorkers.map((worker) => worker.total));

  const columns = width >= 1000 ? 3 : 2;
  const innerWidth = Math.min(width, 1100) - spacing.xl * 2;
  const cardWidth = Math.max(
    140,
    (innerWidth - spacing.md * (columns - 1)) / columns,
  );

  const ownerName = (checkin: Checkin) =>
    ownerById.get(checkin.employeeId)?.name ?? checkin.employeeName ?? 'Sin nombre';

  const ownerUsername = (checkin: Checkin): string => {
    const owner = ownerById.get(checkin.employeeId);
    return owner?.username ? `@${owner.username}` : '';
  };

  const selectedOwner =
    activeFilterId === 'all' ? null : ownerById.get(activeFilterId) ?? null;

  const openWorkerExport = (owner: Owner) => {
    setExportSelection({
      key: `worker-${owner.id}-${range}`,
      employee: {
        id: owner.id,
        fullName: owner.name,
        username: owner.username,
      },
      range,
    });
  };

  const openTeamExport = () => {
    setExportSelection({
      key: `team-${range}`,
      employee: null,
      range,
    });
  };

  const hasFilters =
    range !== 'all' ||
    query.trim().length > 0 ||
    activeFilterId !== 'all';

  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <AdminHeader
        title="Panel y fotos"
        subtitle="Indicadores del equipo, filtros por fecha, persona y búsqueda. Toca una foto para ver el detalle o eliminarla. Cada persona guarda sus fotos en su carpeta privada de Storage."
        onRefresh={() => void refresh()}
      />

      {/* Panel de indicadores */}
      <View style={styles.sectionHeader}>
        <HudLabel label="Panel de indicadores" color={colors.cyan} />
        <Text style={styles.sectionMeta}>
          {dateRangeLabel(range)}
          {selectedOwner ? ` · ${selectedOwner.name}` : ' · Todo el equipo'}
        </Text>
      </View>

      <View style={styles.statsRow}>
        <StatTile
          label="Envíos"
          value={String(metrics.total)}
          icon="camera-outline"
          tone={colors.cyan}
          hint={`${metrics.activeWorkers} persona${metrics.activeWorkers === 1 ? '' : 's'} activa${metrics.activeWorkers === 1 ? '' : 's'}`}
        />
        <StatTile
          label="A tiempo"
          value={formatPercent(metrics.onTimeRate)}
          icon="timer-outline"
          tone={
            metrics.onTimeRate === null
              ? colors.cyan
              : metrics.onTimeRate >= 80
                ? colors.primary
                : colors.warning
          }
          hint={`${metrics.onTime} de ${metrics.onTime + metrics.late} solicitud${metrics.onTime + metrics.late === 1 ? '' : 'es'}`}
        />
      </View>

      <View style={styles.statsRow}>
        <StatTile
          label="Respuesta media"
          value={formatMinutes(metrics.avgResponseMinutes)}
          icon="speedometer-outline"
          tone={colors.electric}
          hint={`${metrics.requested} solicitud${metrics.requested === 1 ? '' : 'es'} respondida${metrics.requested === 1 ? '' : 's'}`}
        />
        <StatTile
          label="GPS aproximado"
          value={formatPercent(metrics.approximateRate)}
          icon="locate-outline"
          tone={metrics.approximate > 0 ? colors.warning : colors.primary}
          hint={`${metrics.approximate} de ${metrics.total} envío${metrics.total === 1 ? '' : 's'}`}
        />
      </View>

      <Card style={styles.activityCard}>
        <View style={styles.activityHeader}>
          <View style={styles.activityIcon}>
            <Ionicons name="people-outline" size={17} color={colors.info} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.activityTitle}>Actividad por trabajador</Text>
            <Text style={styles.activitySubtitle}>
              {dateRangeLabel(range)} · ordenado por envíos
            </Text>
          </View>
        </View>

        {activityWorkers.length === 0 ? (
          <Text style={styles.activityEmpty}>
            No hay envíos en este periodo. Cambia el rango de fechas o la persona.
          </Text>
        ) : (
          <View style={styles.activityList}>
            {activityWorkers.map((worker) => (
              <View key={worker.id} style={styles.activityRow}>
                <View style={styles.activityTop}>
                  <Text style={styles.activityName} numberOfLines={1}>
                    {worker.name}
                  </Text>
                  <Text style={styles.activityCount}>
                    {worker.total} envío{worker.total === 1 ? '' : 's'}
                  </Text>
                </View>
                <View style={styles.activityBarTrack}>
                  <View
                    style={[
                      styles.activityBarFill,
                      {
                        width: `${Math.max(
                          6,
                          Math.round((worker.total / maxWorkerTotal) * 100),
                        )}%`,
                      },
                    ]}
                  />
                </View>
                <View style={styles.activityMetaRow}>
                  <Text style={styles.activityMeta}>
                    A tiempo {formatPercent(worker.onTimeRate)}
                  </Text>
                  <Text style={styles.activityMeta}>
                    Resp. {formatMinutes(worker.avgResponseMinutes)}
                  </Text>
                  <Text
                    style={[
                      styles.activityMeta,
                      worker.approximate > 0 && { color: colors.warning },
                    ]}
                  >
                    GPS aprox. {worker.approximate}
                  </Text>
                </View>
              </View>
            ))}
            {metrics.workers.filter((worker) => worker.total > 0).length > 8 ? (
              <Text style={styles.activityEmpty}>
                Y {metrics.workers.filter((worker) => worker.total > 0).length - 8}{' '}
                trabajador
                {metrics.workers.filter((worker) => worker.total > 0).length - 8 === 1
                  ? ''
                  : 'es'}{' '}
                más con envíos.
              </Text>
            ) : null}
          </View>
        )}
      </Card>

      {/* Filtros de fecha y búsqueda */}
      <View style={styles.filterHeader}>
        <Text style={styles.filterLabel}>Rango de fechas</Text>
        <Text style={styles.filterActive}>{dateRangeLabel(range)}</Text>
      </View>
      <View style={styles.chipsWrap}>
        {DATE_RANGE_OPTIONS.map((option) => (
          <Chip
            key={option.id}
            label={option.label}
            active={range === option.id}
            onPress={() => setRange(option.id)}
          />
        ))}
      </View>

      <View style={styles.searchWrap}>
        <Field
          icon="search-outline"
          placeholder="Buscar por trabajador, nota, coordenadas o tipo…"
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

      <View style={styles.filterHeader}>
        <Text style={styles.filterLabel}>Filtrar por persona</Text>
        {selectedOwner ? (
          <Text style={styles.filterActive} numberOfLines={1}>
            {countsByOwner.get(selectedOwner.id) ?? 0} foto
            {(countsByOwner.get(selectedOwner.id) ?? 0) === 1 ? '' : 's'} de{' '}
            {selectedOwner.name}
            {selectedOwner.username ? ` (@${selectedOwner.username})` : ''}
          </Text>
        ) : null}
      </View>

      <View style={styles.chipsWrap}>
        <Chip
          label="Todos"
          count={rangeCheckins.length}
          active={activeFilterId === 'all'}
          onPress={() => selectFilter('all')}
        />
        {owners.map((owner) => (
          <Chip
            key={owner.id}
            label={ownerFilterLabel(owner)}
            count={countsByOwner.get(owner.id) ?? 0}
            active={activeFilterId === owner.id}
            onPress={() => selectFilter(owner.id)}
          />
        ))}
      </View>

      {/* Exportaciones */}
      {selectedOwner ? (
        <Card style={styles.exportCard}>
          <View style={styles.exportInfo}>
            <View style={styles.exportIcon}>
              <Ionicons name="download-outline" size={18} color={colors.primary} />
            </View>
            <View style={styles.exportText}>
              <Text style={styles.exportTitle} numberOfLines={1}>
                Historial de {selectedOwner.name}
              </Text>
              <Text style={styles.exportSubtitle}>
                Exporta sus ubicaciones de {dateRangeLabel(range).toLowerCase()} con fecha,
                hora, coordenadas, solicitudes y plazos en PDF o Excel.
              </Text>
            </View>
          </View>
          <Button
            label="Exportar historial"
            icon="download-outline"
            variant="secondary"
            onPress={() => openWorkerExport(selectedOwner)}
          />
        </Card>
      ) : null}

      <Card style={styles.exportCard}>
        <View style={styles.exportInfo}>
          <View style={[styles.exportIcon, { backgroundColor: colors.infoSoft }]}>
            <Ionicons name="people-outline" size={18} color={colors.info} />
          </View>
          <View style={styles.exportText}>
            <Text style={styles.exportTitle} numberOfLines={1}>
              Exportación global del equipo
            </Text>
            <Text style={styles.exportSubtitle}>
              Incluye a todos los trabajadores en {dateRangeLabel(range).toLowerCase()}.
              También puedes elegir una persona arriba para exportar solo su historial.
            </Text>
          </View>
        </View>
        <Button
          label="Exportar equipo (PDF / Excel)"
          icon="download-outline"
          variant="secondary"
          onPress={openTeamExport}
        />
      </Card>

      {filtered.length === 0 ? (
        <Card style={styles.emptyCard}>
          <EmptyState
            icon={hasFilters ? 'search-outline' : 'images-outline'}
            title={
              activeFilterId === 'all'
                ? hasFilters
                  ? 'Sin resultados'
                  : 'Aún no hay fotos'
                : `Sin fotos de ${selectedOwner?.name ?? 'esta persona'}`
            }
            message={
              activeFilterId === 'all'
                ? hasFilters
                  ? 'No hay envíos que coincidan con la búsqueda o el rango de fechas. Prueba a ampliar el rango o limpiar la búsqueda.'
                  : 'Cuando tu equipo envíe su ubicación con selfie, las fotos aparecerán aquí.'
                : 'No hay envíos de esta persona en el periodo elegido. Cambia el rango de fechas o pídele una verificación con el botón de solicitar foto.'
            }
          />
        </Card>
      ) : (
        <View style={styles.grid}>
          {filtered.map((checkin) => {
            const photo = checkin.photoUrl ?? checkin.photoPath;
            const isRequest = checkin.source === 'request';
            return (
              <Pressable
                key={checkin.id}
                onPress={() => router.push(`/visita/${checkin.id}`)}
                accessibilityRole="button"
                accessibilityLabel={`Ver foto de ${ownerName(checkin)}`}
                style={({ pressed }) => [
                  styles.photoCard,
                  { width: cardWidth },
                  pressed && { opacity: 0.85 },
                ]}
              >
                <View style={styles.photoShell}>
                  {photo ? (
                    <Image
                      source={{ uri: photo }}
                      style={StyleSheet.absoluteFill}
                      contentFit="cover"
                      transition={180}
                    />
                  ) : (
                    <View style={styles.photoPlaceholder}>
                      <Ionicons name="image-outline" size={28} color={colors.faint} />
                    </View>
                  )}
                  <View style={styles.photoBadge}>
                    <Badge
                      label={isRequest ? 'Solicitud' : 'Manual'}
                      tone={isRequest ? 'info' : 'neutral'}
                    />
                  </View>
                </View>

                <View style={styles.photoBody}>
                  <Text style={styles.photoName} numberOfLines={1}>
                    {ownerName(checkin)}
                  </Text>
                  {ownerUsername(checkin) ? (
                    <Text style={styles.photoUser} numberOfLines={1}>
                      {ownerUsername(checkin)}
                    </Text>
                  ) : null}
                  <Text style={styles.photoCoords} numberOfLines={1}>
                    {formatCoords(checkin.latitude, checkin.longitude, 5)}
                  </Text>
                  <View style={styles.photoFooter}>
                    <Text style={styles.photoMeta} numberOfLines={1}>
                      {formatAccuracy(checkin.accuracyM)} ·{' '}
                      {formatRelative(checkin.createdAt)}
                    </Text>
                    <Ionicons
                      name="chevron-forward"
                      size={14}
                      color={colors.faint}
                    />
                  </View>
                  <Text style={styles.photoDate} numberOfLines={1}>
                    {formatDateTime(checkin.createdAt)}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      )}

      <ExportHistorySheet
        key={exportSelection?.key ?? 'closed'}
        visible={Boolean(exportSelection)}
        employee={exportSelection?.employee ?? null}
        dateRange={exportSelection?.range ?? 'all'}
        onClose={() => setExportSelection(null)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: typography.body,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  sectionMeta: {
    flex: 1,
    textAlign: 'right',
    color: colors.muted,
    fontSize: typography.tiny,
    fontWeight: '600',
  },
  statsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  activityCard: {
    gap: spacing.md,
    padding: spacing.md,
    marginTop: spacing.xs,
    marginBottom: spacing.lg,
  },
  activityHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  activityIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.infoSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activityTitle: {
    color: colors.text,
    fontSize: typography.small,
    fontWeight: '700',
  },
  activitySubtitle: {
    color: colors.faint,
    fontSize: 10,
    marginTop: 1,
  },
  activityEmpty: {
    color: colors.muted,
    fontSize: typography.tiny,
    lineHeight: 17,
  },
  activityList: {
    gap: spacing.md,
  },
  activityRow: {
    gap: 4,
  },
  activityTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  activityName: {
    flex: 1,
    color: colors.textSoft,
    fontSize: typography.tiny,
    fontWeight: '700',
  },
  activityCount: {
    color: colors.text,
    fontSize: typography.tiny,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  activityBarTrack: {
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.surfaceHigh,
    overflow: 'hidden',
  },
  activityBarFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: colors.info,
  },
  activityMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  activityMeta: {
    color: colors.muted,
    fontSize: 10,
    fontVariant: ['tabular-nums'],
  },
  filterHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  filterLabel: {
    color: colors.muted,
    fontSize: typography.tiny,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  filterActive: {
    flex: 1,
    textAlign: 'right',
    color: colors.primary,
    fontSize: typography.tiny,
    fontWeight: '600',
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  searchWrap: {
    marginBottom: spacing.md,
  },
  emptyCard: {
    marginTop: spacing.sm,
  },
  exportCard: {
    gap: spacing.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  exportInfo: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  exportIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.full,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exportText: {
    flex: 1,
    gap: 2,
  },
  exportTitle: {
    color: colors.text,
    fontSize: typography.small,
    fontWeight: '700',
  },
  exportSubtitle: {
    color: colors.muted,
    fontSize: typography.tiny,
    lineHeight: 16,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  photoCard: {
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  photoShell: {
    width: '100%',
    aspectRatio: 1,
    backgroundColor: colors.surfaceAlt,
  },
  photoPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    padding: 4,
    borderRadius: radius.full,
    backgroundColor: 'rgba(6, 13, 26, 0.78)',
  },
  photoBody: {
    padding: spacing.md,
    gap: 2,
  },
  photoName: {
    color: colors.text,
    fontSize: typography.small,
    fontWeight: '700',
  },
  photoUser: {
    color: colors.muted,
    fontSize: 10,
  },
  photoCoords: {
    color: colors.textSoft,
    fontSize: 10,
    fontWeight: '600',
    marginTop: 4,
    fontVariant: ['tabular-nums'],
  },
  photoFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    marginTop: 2,
  },
  photoMeta: {
    flex: 1,
    color: colors.muted,
    fontSize: 10,
    fontVariant: ['tabular-nums'],
  },
  photoDate: {
    color: colors.faint,
    fontSize: 10,
    marginTop: 2,
  },
});
