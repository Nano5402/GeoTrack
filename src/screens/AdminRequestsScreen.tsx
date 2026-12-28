import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AdminHeader } from '@/components/AdminHeader';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import {
  RequestVerificationSheet,
  type RequestTarget,
} from '@/components/RequestVerificationSheet';
import { Screen } from '@/components/Screen';
import { Avatar, Badge, Button, Card, Chip, EmptyState, StatTile } from '@/components/ui';
import { useApp } from '@/hooks/useApp';
import { formatDateTime, formatDue, formatRelative } from '@/lib/geo';
import type { Profile, VerificationRequest } from '@/lib/types';
import { colors, radius, spacing, typography } from '@/theme';

type RequestFilter = 'all' | 'pending' | 'completed' | 'expired';

function statusMeta(request: VerificationRequest): {
  label: string;
  tone: 'success' | 'warning' | 'danger' | 'neutral';
  icon: 'hourglass-outline' | 'checkmark-circle-outline' | 'close-circle-outline';
} {
  if (request.status === 'completed') {
    return {
      label: 'Completada',
      tone: 'success',
      icon: 'checkmark-circle-outline',
    };
  }
  if (request.status === 'expired') {
    return { label: 'Vencida', tone: 'neutral', icon: 'close-circle-outline' };
  }
  const due = formatDue(request.dueAt);
  if (due === 'Vencida') {
    return { label: 'Vencida', tone: 'danger', icon: 'hourglass-outline' };
  }
  return { label: due, tone: 'warning', icon: 'hourglass-outline' };
}

export default function AdminRequestsScreen() {
  const {
    requests,
    users,
    team,
    checkins,
    refreshing,
    refresh,
    cancelRequest,
    deleteRequest,
  } = useApp();
  const [filter, setFilter] = useState<RequestFilter>('all');
  const [requestTarget, setRequestTarget] = useState<RequestTarget | null>(null);
  const [cancelTarget, setCancelTarget] = useState<VerificationRequest | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VerificationRequest | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const profilesById = useMemo(() => {
    const map = new Map<string, Profile>();
    for (const user of users) map.set(user.id, user);
    for (const member of team) map.set(member.profile.id, member.profile);
    return map;
  }, [team, users]);

  const pushDevicesById = useMemo(
    () =>
      new Map(
        team.map((member) => [member.profile.id, member.pushDevices ?? 0]),
      ),
    [team],
  );

  const openRequestFor = (request: VerificationRequest, name: string) => {
    setRequestTarget({
      id: request.employeeId,
      name,
      pushDevices: pushDevicesById.get(request.employeeId) ?? 0,
    });
  };

  const checkinByRequestId = useMemo(() => {
    const map = new Map<string, string>();
    for (const checkin of checkins) {
      if (checkin.requestId && !map.has(checkin.requestId)) {
        map.set(checkin.requestId, checkin.id);
      }
    }
    return map;
  }, [checkins]);

  const counts = useMemo(
    () => ({
      all: requests.length,
      pending: requests.filter((request) => request.status === 'pending').length,
      completed: requests.filter((request) => request.status === 'completed').length,
      expired: requests.filter((request) => request.status === 'expired').length,
    }),
    [requests],
  );

  const filtered = useMemo(
    () =>
      filter === 'all'
        ? requests
        : requests.filter((request) => request.status === filter),
    [filter, requests],
  );

  const employeeName = (request: VerificationRequest) =>
    request.employeeName ??
    profilesById.get(request.employeeId)?.fullName ??
    'Trabajador';

  const employeeUsername = (request: VerificationRequest) => {
    const username = profilesById.get(request.employeeId)?.username;
    return username ? `@${username}` : '';
  };

  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <AdminHeader
        title="Solicitudes"
        subtitle="Verificaciones que has pedido a tu equipo. Puedes crear nuevas, cancelar las pendientes o eliminar solicitudes del historial."
        onRefresh={() => void refresh()}
      />

      <View style={styles.statsRow}>
        <StatTile
          compact
          label="Pendientes"
          value={String(counts.pending)}
          icon="hourglass-outline"
          tone={colors.warning}
        />
        <StatTile
          compact
          label="Completadas"
          value={String(counts.completed)}
          icon="checkmark-done-outline"
          tone={colors.primary}
        />
        <StatTile
          compact
          label="Vencidas"
          value={String(counts.expired)}
          icon="time-outline"
          tone={counts.expired > 0 ? colors.danger : colors.muted}
        />
      </View>

      {notice ? (
        <Pressable
          onPress={() => setNotice(null)}
          style={styles.notice}
          accessibilityRole="button"
          accessibilityLabel="Cerrar aviso"
        >
          <Ionicons name="checkmark-circle" size={17} color={colors.primary} />
          <Text style={styles.noticeText}>{notice}</Text>
          <Ionicons name="close" size={15} color={colors.muted} />
        </Pressable>
      ) : null}

      <View style={styles.chipsWrap}>
        <Chip
          label="Todas"
          count={counts.all}
          active={filter === 'all'}
          onPress={() => setFilter('all')}
        />
        <Chip
          label="Pendientes"
          count={counts.pending}
          active={filter === 'pending'}
          onPress={() => setFilter('pending')}
        />
        <Chip
          label="Completadas"
          count={counts.completed}
          active={filter === 'completed'}
          onPress={() => setFilter('completed')}
        />
        <Chip
          label="Vencidas"
          count={counts.expired}
          active={filter === 'expired'}
          onPress={() => setFilter('expired')}
        />
      </View>

      {filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon="documents-outline"
            title={
              requests.length === 0
                ? 'Aún no has enviado solicitudes'
                : 'Sin solicitudes en este filtro'
            }
            message={
              requests.length === 0
                ? 'Desde el Mapa o Usuarios puedes pedir a una persona que envíe una foto desde su ubicación actual.'
                : 'Cambia el filtro para ver otras solicitudes.'
            }
          />
          {requests.length === 0 ? (
            <Button
              label="Ir al mapa"
              icon="map-outline"
              variant="secondary"
              onPress={() => router.push('/(tabs)')}
            />
          ) : null}
        </Card>
      ) : (
        <View style={styles.list}>
          {filtered.map((request) => {
            const meta = statusMeta(request);
            const name = employeeName(request);
            const username = employeeUsername(request);
            const replyCheckinId = checkinByRequestId.get(request.id);
            const pending = request.status === 'pending';
            return (
              <Card key={request.id} style={styles.requestCard}>
                <View style={styles.topRow}>
                  <Avatar
                    name={name}
                    size={42}
                    status={pending ? 'online' : 'offline'}
                  />
                  <View style={styles.flex}>
                    <Text style={styles.name} numberOfLines={1}>
                      {name}
                    </Text>
                    <Text style={styles.meta} numberOfLines={1}>
                      {username ? `${username} · ` : ''}
                      {formatRelative(request.createdAt)}
                    </Text>
                  </View>
                  <Badge label={meta.label} tone={meta.tone} icon={meta.icon} />
                </View>

                <View style={styles.noteBox}>
                  <Ionicons
                    name="chatbubble-ellipses-outline"
                    size={14}
                    color={colors.info}
                  />
                  <Text style={styles.noteText}>
                    {request.note?.trim() || 'Verificación de ubicación con foto.'}
                  </Text>
                </View>

                <View style={styles.timingRow}>
                  <Ionicons name="time-outline" size={14} color={colors.faint} />
                  <Text style={styles.timingText}>
                    Solicitada {formatDateTime(request.createdAt)}
                    {request.completedAt
                      ? ` · Respondida ${formatDateTime(request.completedAt)}`
                      : ` · Límite ${formatDateTime(request.dueAt)}`}
                  </Text>
                </View>

                {pending && request.remindedAt ? (
                  <View style={styles.reminderRow}>
                    <Ionicons name="alarm-outline" size={14} color={colors.warning} />
                    <Text style={styles.reminderText}>
                      Recordatorio push enviado {formatRelative(request.remindedAt)}.
                    </Text>
                  </View>
                ) : null}

                {pending ? (
                  <View style={styles.pushRow}>
                    <Ionicons
                      name={
                        (pushDevicesById.get(request.employeeId) ?? 0) > 0
                          ? 'notifications-outline'
                          : 'notifications-off-outline'
                      }
                      size={14}
                      color={
                        (pushDevicesById.get(request.employeeId) ?? 0) > 0
                          ? colors.info
                          : colors.faint
                      }
                    />
                    <Text style={styles.pushText} numberOfLines={2}>
                      {(pushDevicesById.get(request.employeeId) ?? 0) > 0
                        ? `Aviso push activo en ${pushDevicesById.get(request.employeeId)} dispositivo${pushDevicesById.get(request.employeeId) === 1 ? '' : 's'} de ${name}.`
                        : `${name} aún no tiene notificaciones push activas; verá la solicitud al abrir GeoTrack.`}
                    </Text>
                  </View>
                ) : null}

                <View style={styles.actionsRow}>
                  {replyCheckinId ? (
                    <Button
                      label="Ver respuesta"
                      icon="eye-outline"
                      variant="secondary"
                      onPress={() => router.push(`/visita/${replyCheckinId}`)}
                      style={styles.flex}
                    />
                  ) : null}
                  <Button
                    label={pending ? 'Recordar de nuevo' : 'Solicitar otra foto'}
                    icon="camera-outline"
                    variant="secondary"
                    onPress={() => openRequestFor(request, name)}
                    style={styles.flex}
                  />
                </View>

                <View style={styles.manageRow}>
                  {pending ? (
                    <Button
                      label="Cancelar"
                      icon="close-circle-outline"
                      variant="secondary"
                      onPress={() => setCancelTarget(request)}
                      style={styles.flex}
                    />
                  ) : null}
                  <Button
                    label="Eliminar"
                    icon="trash-outline"
                    variant="danger"
                    onPress={() => setDeleteTarget(request)}
                    style={styles.flex}
                  />
                </View>
              </Card>
            );
          })}
        </View>
      )}

      <ConfirmSheet
        key={cancelTarget?.id ?? 'cancel-none'}
        visible={Boolean(cancelTarget)}
        title="¿Cancelar solicitud?"
        message={
          cancelTarget
            ? `La solicitud para ${employeeName(cancelTarget)} quedará marcada como vencida y la persona ya no podrá responderla.`
            : ''
        }
        confirmLabel="Cancelar solicitud"
        cancelLabel="Volver"
        tone="primary"
        onClose={() => setCancelTarget(null)}
        onConfirm={async () => {
          if (!cancelTarget) return;
          const target = cancelTarget;
          const name = employeeName(target);
          await cancelRequest(target.id);
          setNotice(`Solicitud para ${name} cancelada.`);
        }}
      />

      <ConfirmSheet
        key={deleteTarget?.id ?? 'delete-none'}
        visible={Boolean(deleteTarget)}
        title="¿Eliminar solicitud?"
        message={
          deleteTarget
            ? `Se borrará del historial la solicitud para ${employeeName(deleteTarget)}. Si ya tenía una foto de respuesta, se conservará en Fotos.`
            : ''
        }
        confirmLabel="Eliminar solicitud"
        onClose={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          const target = deleteTarget;
          const name = employeeName(target);
          await deleteRequest(target.id);
          setNotice(`Solicitud para ${name} eliminada del historial.`);
        }}
      />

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
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  statsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: 'rgba(45, 240, 181, 0.3)',
    marginBottom: spacing.md,
  },
  noticeText: {
    flex: 1,
    color: colors.textSoft,
    fontSize: typography.small,
    lineHeight: 18,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  list: {
    gap: spacing.md,
  },
  requestCard: {
    gap: spacing.md,
    padding: spacing.lg,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  name: {
    color: colors.text,
    fontSize: typography.body,
    fontWeight: '700',
  },
  meta: {
    color: colors.muted,
    fontSize: typography.tiny,
    marginTop: 2,
  },
  noteBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
  },
  noteText: {
    flex: 1,
    color: colors.textSoft,
    fontSize: typography.small,
    lineHeight: 19,
  },
  timingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  timingText: {
    flex: 1,
    color: colors.faint,
    fontSize: typography.tiny,
  },
  reminderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.sm,
    backgroundColor: colors.warningSoft,
  },
  reminderText: {
    flex: 1,
    color: colors.warning,
    fontSize: typography.tiny,
    lineHeight: 15,
  },
  pushRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceAlt,
  },
  pushText: {
    flex: 1,
    color: colors.muted,
    fontSize: typography.tiny,
    lineHeight: 15,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  manageRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSoft,
  },
});
