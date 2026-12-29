import { Redirect, router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { AppHeader } from '@/components/AppHeader';
import { CheckinRow } from '@/components/CheckinRow';
import { Screen } from '@/components/Screen';
import { Card, Chip, EmptyState, Field, HudLabel } from '@/components/ui';
import { useApp } from '@/hooks/useApp';
import { formatDateHeading } from '@/lib/geo';
import {
  DATE_RANGE_OPTIONS,
  filterByDateRange,
  matchesCheckinSearch,
  type DateRangePreset,
} from '@/lib/metrics';
import type { Checkin } from '@/lib/types';
import { colors, spacing, typography } from '@/theme';

type Filter = 'all' | 'manual' | 'request';

export default function HistoryScreen() {
  const { checkins, profile, refreshing, refresh } = useApp();
  const [filter, setFilter] = useState<Filter>('all');
  const [range, setRange] = useState<DateRangePreset>('all');
  const [query, setQuery] = useState('');

  const base = useMemo(() => {
    const inRange = filterByDateRange(checkins, range);
    if (!query.trim()) return inRange;
    return inRange.filter((checkin) =>
      matchesCheckinSearch(checkin, query, {
        employeeName: profile?.fullName,
        username: profile?.username,
      }),
    );
  }, [checkins, profile?.fullName, profile?.username, query, range]);

  const counts = useMemo(
    () => ({
      all: base.length,
      manual: base.filter((checkin) => checkin.source === 'manual').length,
      request: base.filter((checkin) => checkin.source === 'request').length,
    }),
    [base],
  );

  const sections = useMemo(() => {
    const filtered = base.filter((checkin) => {
      if (filter === 'manual') return checkin.source === 'manual';
      if (filter === 'request') return checkin.source === 'request';
      return true;
    });

    const groups = new Map<string, Checkin[]>();
    for (const checkin of filtered) {
      const key = formatDateHeading(checkin.createdAt);
      const list = groups.get(key) ?? [];
      list.push(checkin);
      groups.set(key, list);
    }

    return Array.from(groups.entries()).map(([title, data]) => ({ title, data }));
  }, [base, filter]);

  const hasActiveFilters = range !== 'all' || query.trim().length > 0 || filter !== 'all';

  if (profile?.role === 'supervisor') return <Redirect href="/" />;

  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <AppHeader
        title="Historial"
        section="REGISTRO"
        subtitle="Todos tus envíos con su ubicación exacta y evidencia fotográfica."
      />

      <View style={styles.searchWrap}>
        <Field
          icon="search-outline"
          placeholder="Buscar por nota, coordenadas o tipo…"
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

      <View style={styles.rangeRow}>
        {DATE_RANGE_OPTIONS.map((option) => (
          <Chip
            key={option.id}
            label={option.label}
            active={range === option.id}
            onPress={() => setRange(option.id)}
          />
        ))}
      </View>

      <View style={styles.filters}>
        <Chip
          label="Todas"
          count={counts.all}
          active={filter === 'all'}
          onPress={() => setFilter('all')}
        />
        <Chip
          label="Manuales"
          count={counts.manual}
          active={filter === 'manual'}
          onPress={() => setFilter('manual')}
        />
        <Chip
          label="Solicitudes"
          count={counts.request}
          active={filter === 'request'}
          onPress={() => setFilter('request')}
        />
      </View>

      {sections.length === 0 ? (
        <Card style={styles.emptyCard}>
          <EmptyState
            icon={hasActiveFilters ? 'search-outline' : 'time-outline'}
            title="Sin envíos que mostrar"
            message={
              hasActiveFilters
                ? 'No hay envíos que coincidan con la búsqueda o el rango de fechas. Prueba con otros filtros.'
                : 'Cuando envíes tu ubicación aparecerá aquí con su foto y coordenadas.'
            }
          />
        </Card>
      ) : (
        sections.map((section) => (
          <View key={section.title} style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <HudLabel label={section.title} color={colors.cyan} />
              <Text style={styles.sectionCount}>
                {section.data.length} envío{section.data.length === 1 ? '' : 's'}
              </Text>
            </View>
            <Card style={styles.sectionCard}>
              {section.data.map((checkin, index) => (
                <View key={checkin.id}>
                  <CheckinRow
                    checkin={checkin}
                    onPress={() => router.push(`/visita/${checkin.id}`)}
                  />
                  {index < section.data.length - 1 ? <View style={styles.divider} /> : null}
                </View>
              ))}
            </Card>
          </View>
        ))
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    marginBottom: spacing.lg,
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
  searchWrap: {
    marginBottom: spacing.sm,
  },
  rangeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  filters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  section: {
    marginBottom: spacing.xl,
    gap: spacing.sm,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginLeft: 2,
  },
  sectionCount: {
    color: colors.faint,
    fontSize: typography.tiny,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  sectionCard: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.lg,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderSoft,
  },
  emptyCard: {
    marginTop: spacing.sm,
  },
});
