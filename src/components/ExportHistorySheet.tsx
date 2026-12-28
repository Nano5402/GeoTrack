import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { ModalSheet, SheetHint } from '@/components/ModalSheet';
import { Button } from '@/components/ui';
import { useApp } from '@/hooks/useApp';
import {
  buildHistoryReport,
  formatReportDateTime,
  type ExportFormat,
  type ExportOutcome,
  type HistoryReport,
} from '@/lib/history-report';
import {
  dateRangeLabel,
  dateRangeStartIso,
  filterByDateRange,
  type DateRangePreset,
} from '@/lib/metrics';
import { exportHistoryReport } from '@/lib/report-export';
import { fetchEmployeeHistory, fetchTeamHistory } from '@/lib/supabase';
import type { Checkin } from '@/lib/types';
import { colors, radius, spacing, typography } from '@/theme';

export type ExportEmployee = {
  id: string;
  fullName: string;
  username: string;
};

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; report: HistoryReport };

function outcomeMessage(outcome: ExportOutcome): string {
  if (outcome === 'print') {
    return 'Se abrió la ventana de impresión: elige «Guardar como PDF» para conservar el archivo.';
  }
  if (outcome === 'downloaded') {
    return 'Descarga iniciada. Revisa la carpeta de descargas de tu navegador.';
  }
  return 'Archivo generado. Elige dónde guardarlo o con quién compartirlo.';
}

/**
 * Hoja para exportar el historial de ubicaciones en PDF o Excel (CSV):
 * - Con `employee`, exporta todo el historial de ese trabajador.
 * - Con `employee = null`, exporta los envíos de todo el equipo.
 * En ambos casos respeta el rango de fechas elegido (`dateRange`).
 * Carga el historial completo desde Supabase (paginado) o desde el estado
 * local en modo demo.
 *
 * El componente se monta con una `key` por selección, así que cada apertura
 * empieza limpia sin tener que reiniciar el estado dentro del efecto.
 */
export function ExportHistorySheet({
  visible,
  employee,
  dateRange = 'all',
  onClose,
}: {
  visible: boolean;
  /** null = exportar a todo el equipo. */
  employee: ExportEmployee | null;
  dateRange?: DateRangePreset;
  onClose: () => void;
}) {
  const { mode, checkins, team, users, profile } = useApp();
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });
  const [reloadKey, setReloadKey] = useState(0);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const employeeId = employee?.id ?? null;
  const employeeName = employee?.fullName ?? '';
  const employeeUsername = employee?.username ?? '';
  const generatedBy = profile?.fullName ?? null;
  const isTeam = !employeeId;

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;

    (async () => {
      // Cede al microtask para que las actualizaciones de estado ocurran fuera
      // del cuerpo síncrono del efecto (también en modo demo).
      await Promise.resolve();
      try {
        let source: Checkin[];
        let scope: 'worker' | 'team' = isTeam ? 'team' : 'worker';
        let fullName = employeeName || 'Todo el equipo';
        let username = employeeUsername || 'equipo';
        let workersById: Record<string, { fullName: string; username: string }> = {};

        if (mode === 'demo') {
          const workers: Record<string, { fullName: string; username: string }> = {};
          for (const user of users) {
            workers[user.id] = { fullName: user.fullName, username: user.username };
          }
          for (const member of team) {
            workers[member.profile.id] = {
              fullName: member.profile.fullName,
              username: member.profile.username,
            };
          }
          for (const item of checkins) {
            if (!workers[item.employeeId] && item.employeeName) {
              workers[item.employeeId] = {
                fullName: item.employeeName,
                username: '',
              };
            }
          }
          workersById = workers;
          const inRange = filterByDateRange(checkins, dateRange);
          source = employeeId
            ? inRange.filter((item) => item.employeeId === employeeId)
            : inRange;
          if (employeeId) {
            const meta = workers[employeeId];
            if (meta) {
              fullName = meta.fullName;
              username = meta.username;
            }
          }
        } else if (employeeId) {
          const history = await fetchEmployeeHistory(
            employeeId,
            dateRangeStartIso(dateRange),
          );
          source = history.checkins;
          fullName = history.profile.fullName;
          username = history.profile.username;
          workersById = {
            [employeeId]: { fullName, username },
          };
        } else {
          const history = await fetchTeamHistory(dateRangeStartIso(dateRange));
          source = history.checkins;
          scope = 'team';
          for (const item of history.profiles) {
            workersById[item.id] = {
              fullName: item.fullName,
              username: item.username,
            };
          }
        }
        if (cancelled) return;

        const employeeMeta =
          scope === 'team'
            ? { id: 'team', fullName: 'Todo el equipo', username: 'equipo' }
            : { id: employeeId ?? '', fullName, username };

        setLoad({
          status: 'ready',
          report: buildHistoryReport({
            employee: employeeMeta,
            checkins: source,
            scope,
            workersById,
            rangeLabel: dateRangeLabel(dateRange),
            generatedAt: new Date().toISOString(),
            generatedBy,
          }),
        });
      } catch (error) {
        if (!cancelled) {
          setLoad({
            status: 'error',
            message:
              error instanceof Error
                ? error.message
                : isTeam
                  ? 'No se pudo reunir el historial del equipo.'
                  : 'No se pudo reunir el historial del trabajador.',
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    visible,
    employeeId,
    employeeName,
    employeeUsername,
    dateRange,
    isTeam,
    mode,
    checkins,
    team,
    users,
    generatedBy,
    reloadKey,
  ]);

  const report = load.status === 'ready' ? load.report : null;

  const runExport = async (format: ExportFormat) => {
    if (!report || exporting) return;
    setExporting(format);
    setExportError(null);
    setNotice(null);
    try {
      const outcome = await exportHistoryReport(report, format);
      setNotice(outcomeMessage(outcome));
    } catch (error) {
      setExportError(
        error instanceof Error
          ? error.message
          : 'No se pudo exportar el historial. Inténtalo de nuevo.',
      );
    } finally {
      setExporting(null);
    }
  };

  const retry = () => {
    setLoad({ status: 'loading' });
    setReloadKey((key) => key + 1);
  };

  const close = () => {
    if (exporting) return;
    onClose();
  };

  const summary = report?.summary ?? null;
  const empty = !summary || summary.total === 0;

  return (
    <ModalSheet
      visible={visible}
      onClose={close}
      title={isTeam ? 'Exportar historial del equipo' : 'Exportar historial'}
      subtitle={
        employee
          ? `${employee.fullName} · @${employee.username}`
          : 'Todo el equipo · envíos de todos los trabajadores'
      }
    >
      {load.status === 'loading' ? (
        <View style={styles.stateBox}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.stateText}>
            {isTeam
              ? 'Reuniendo los envíos del equipo…'
              : 'Reuniendo todo el historial del trabajador…'}
          </Text>
        </View>
      ) : load.status === 'error' ? (
        <>
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle" size={18} color={colors.danger} />
            <Text style={styles.errorText}>{load.message}</Text>
          </View>
          <Button
            label="Reintentar"
            icon="refresh-outline"
            variant="secondary"
            onPress={retry}
          />
        </>
      ) : summary && report ? (
        <>
          <View style={styles.statsGroup}>
            <View style={styles.statsRow}>
              <Stat label="Envíos totales" value={summary.total} tone="info" />
              <Stat label="Solicitudes" value={summary.requested} />
              <Stat label="Manuales" value={summary.spontaneous} />
            </View>
            <View style={styles.statsRow}>
              <Stat label="Dentro del plazo" value={summary.withinWindow} tone="ok" />
              <Stat
                label="Fuera del plazo"
                value={summary.outsideWindow}
                tone={summary.outsideWindow > 0 ? 'warn' : undefined}
              />
              <Stat
                label="GPS aproximado"
                value={summary.approximate}
                tone={summary.approximate > 0 ? 'warn' : undefined}
              />
            </View>
          </View>

          <View style={styles.rangeBox}>
            <Ionicons name="calendar-outline" size={15} color={colors.muted} />
            <Text style={styles.rangeText}>
              {dateRangeLabel(dateRange)}
              {isTeam && summary.total > 0
                ? ` · ${summary.workers} trabajador${summary.workers === 1 ? '' : 'es'}`
                : ''}
              {' · '}
              {summary.total === 0
                ? 'Sin envíos registrados'
                : `${formatReportDateTime(summary.firstAt)} → ${formatReportDateTime(summary.lastAt)}`}
            </Text>
          </View>

          {summary.total === 0 ? (
            <View style={styles.emptyBox}>
              <Ionicons name="file-tray-outline" size={18} color={colors.muted} />
              <Text style={styles.stateText}>
                {isTeam
                  ? 'El equipo aún no tiene envíos de ubicación en este periodo.'
                  : 'Este trabajador aún no tiene envíos de ubicación para exportar en este periodo.'}
              </Text>
            </View>
          ) : null}

          <SheetHint>
            El archivo incluye trabajador, coordenadas, fecha y hora, precisión, si la
            ubicación fue solicitada o manual, quién la pidió, el plazo asignado, si
            respondió dentro del plazo y las notas. No incluye las fotografías.
          </SheetHint>

          {notice ? (
            <View style={styles.noticeBox}>
              <Ionicons name="checkmark-circle" size={18} color={colors.primary} />
              <Text style={styles.noticeText}>{notice}</Text>
            </View>
          ) : null}

          {exportError ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle" size={18} color={colors.danger} />
              <Text style={styles.errorText}>{exportError}</Text>
            </View>
          ) : null}

          <View style={styles.actions}>
            <Button
              label="Exportar PDF"
              icon="document-text-outline"
              onPress={() => void runExport('pdf')}
              loading={exporting === 'pdf'}
              disabled={exporting !== null || empty}
            />
            <Button
              label="Exportar Excel (CSV)"
              icon="grid-outline"
              variant="secondary"
              onPress={() => void runExport('csv')}
              loading={exporting === 'csv'}
              disabled={exporting !== null || empty}
            />
          </View>

          <Text style={styles.platformHint}>
            {Platform.OS === 'web'
              ? 'En el navegador el CSV se descarga y el PDF se abre para guardarlo desde el diálogo de impresión.'
              : 'Al exportar se abrirá el menú del sistema para guardar o compartir el archivo.'}
          </Text>
        </>
      ) : null}
    </ModalSheet>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: 'ok' | 'warn' | 'info';
}) {
  return (
    <View style={styles.statCard}>
      <Text
        style={[
          styles.statValue,
          tone === 'ok' && { color: colors.primary },
          tone === 'warn' && { color: colors.warning },
          tone === 'info' && { color: colors.info },
        ]}
      >
        {value}
      </Text>
      <Text style={styles.statLabel} numberOfLines={2}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stateBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
  },
  stateText: {
    flex: 1,
    color: colors.textSoft,
    fontSize: typography.small,
    lineHeight: 19,
  },
  statsGroup: {
    gap: spacing.sm,
  },
  statsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  statCard: {
    flex: 1,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
    gap: 2,
  },
  statValue: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    color: colors.faint,
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    lineHeight: 13,
  },
  rangeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
  },
  rangeText: {
    flex: 1,
    color: colors.textSoft,
    fontSize: typography.tiny,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  emptyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
  },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: 'rgba(45, 240, 181, 0.3)',
  },
  noticeText: {
    flex: 1,
    color: colors.textSoft,
    fontSize: typography.small,
    lineHeight: 19,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.32)',
  },
  errorText: {
    flex: 1,
    color: colors.danger,
    fontSize: typography.small,
    lineHeight: 19,
  },
  actions: {
    gap: spacing.sm,
  },
  platformHint: {
    color: colors.faint,
    fontSize: typography.tiny,
    lineHeight: 16,
  },
});
