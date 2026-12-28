import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { AppHeader } from '@/components/AppHeader';
import { Screen } from '@/components/Screen';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  HudCorners,
  HudLabel,
} from '@/components/ui';
import { useApp } from '@/hooks/useApp';
import { formatDateTime, formatDue, formatRelative, isPastDue } from '@/lib/geo';
import type { VerificationRequest } from '@/lib/types';
import { colors, radius, spacing, typography } from '@/theme';

export default function RequestsScreen() {
  const { requests, refreshing, refresh } = useApp();

  const pending = requests.filter(
    (request) => request.status === 'pending' && !isPastDue(request.dueAt),
  );
  const history = requests.filter(
    (request) => request.status !== 'pending' || isPastDue(request.dueAt),
  );

  const respond = (request: VerificationRequest) => {
    router.push({ pathname: '/checkin', params: { requestId: request.id } });
  };

  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <AppHeader
        title="Solicitudes"
        section="CAMPO"
        subtitle="Verificaciones que tu supervisor te ha pedido. Responde con una foto desde tu ubicación."
      />

      {pending.length === 0 ? (
        <Card style={styles.allGood}>
          <View style={styles.allGoodIcon}>
            <Ionicons name="checkmark-circle" size={22} color={colors.primary} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.allGoodTitle}>Todo al día</Text>
            <Text style={styles.allGoodText}>
              No tienes verificaciones pendientes por ahora.
            </Text>
          </View>
        </Card>
      ) : (
        <View style={styles.list}>
          {pending.map((request) => {
            const dueLabel = formatDue(request.dueAt);
            const overdue = dueLabel === 'Vencida';
            return (
              <View key={request.id} style={styles.pendingCard}>
                <LinearGradient
                  colors={['rgba(255, 200, 87, 0.18)', 'rgba(255, 200, 87, 0.03)']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={[StyleSheet.absoluteFill, styles.pendingFill]}
                  pointerEvents="none"
                />
                <HudCorners size={11} inset={-1} color="rgba(255, 200, 87, 0.48)" />
                <View style={styles.pendingTop}>
                  <View style={styles.pendingIcon}>
                    <Ionicons name="camera" size={19} color={colors.warning} />
                  </View>
                  <View style={styles.flex}>
                    <HudLabel label="Verificación solicitada" color={colors.warning} />
                    <Text style={styles.pendingLabel}>Pendiente de respuesta</Text>
                    <Text style={styles.requester}>
                      Solicitada por {request.requestedByName ?? 'tu supervisor'} ·{' '}
                      {formatRelative(request.createdAt)}
                    </Text>
                  </View>
                </View>

                <Text style={styles.note}>
                  {request.note ?? 'Envía una foto de verificación desde donde estés.'}
                </Text>

                <View style={styles.pendingFooter}>
                  <Badge
                    label={dueLabel}
                    tone={overdue ? 'danger' : 'warning'}
                    icon="time-outline"
                  />
                </View>

                <Button
                  label="Responder con foto"
                  icon="camera-outline"
                  onPress={() => respond(request)}
                />
              </View>
            );
          })}
        </View>
      )}

      <View style={styles.section}>
        <HudLabel label="Historial de solicitudes" color={colors.cyan} />
        {history.length === 0 ? (
          <Card>
            <EmptyState
              icon="documents-outline"
              title="Sin solicitudes anteriores"
              message="Aquí verás las verificaciones que ya respondiste o que vencieron."
            />
          </Card>
        ) : (
          <View style={styles.list}>
            {history.map((request) => {
              const completed = request.status === 'completed';
              return (
                <Card key={request.id} style={styles.historyCard}>
                  <View style={styles.historyTop}>
                    <View
                      style={[
                        styles.historyIcon,
                        {
                          backgroundColor: completed
                            ? colors.primarySoft
                            : 'rgba(148, 163, 184, 0.12)',
                        },
                      ]}
                    >
                      <Ionicons
                        name={completed ? 'checkmark' : 'close'}
                        size={17}
                        color={completed ? colors.primary : colors.muted}
                      />
                    </View>
                    <View style={styles.flex}>
                      <Text style={styles.historyTitle} numberOfLines={1}>
                        {request.note ?? 'Verificación de identidad'}
                      </Text>
                      <Text style={styles.historyMeta}>
                        {completed && request.completedAt
                          ? `Respondida · ${formatDateTime(request.completedAt)}`
                          : `Venció · ${formatDateTime(request.dueAt)}`}
                      </Text>
                    </View>
                    <Badge
                      label={completed ? 'Completada' : 'Vencida'}
                      tone={completed ? 'success' : 'neutral'}
                    />
                  </View>
                </Card>
              );
            })}
          </View>
        )}
      </View>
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
  list: {
    gap: spacing.md,
  },
  allGood: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  allGoodIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  allGoodTitle: {
    color: colors.text,
    fontSize: typography.body,
    fontWeight: '700',
  },
  allGoodText: {
    color: colors.muted,
    fontSize: typography.small,
    marginTop: 2,
  },
  pendingCard: {
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255, 200, 87, 0.42)',
    gap: spacing.md,
    overflow: 'hidden',
    position: 'relative',
  },
  pendingFill: {
    borderRadius: radius.lg,
  },
  pendingTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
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
  pendingLabel: {
    color: colors.text,
    fontSize: typography.body,
    fontWeight: '800',
    marginTop: 2,
  },
  requester: {
    color: colors.muted,
    fontSize: typography.tiny,
    marginTop: 2,
  },
  note: {
    color: colors.textSoft,
    fontSize: typography.body,
    lineHeight: 21,
  },
  pendingFooter: {
    flexDirection: 'row',
  },
  section: {
    marginTop: spacing.xxl,
    gap: spacing.md,
  },
  historyCard: {
    padding: spacing.md,
  },
  historyTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  historyIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyTitle: {
    color: colors.text,
    fontSize: typography.small,
    fontWeight: '700',
  },
  historyMeta: {
    color: colors.faint,
    fontSize: typography.tiny,
    marginTop: 2,
  },
});
