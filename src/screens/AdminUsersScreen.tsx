import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AdminHeader } from '@/components/AdminHeader';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import {
  ExportHistorySheet,
  type ExportEmployee,
} from '@/components/ExportHistorySheet';
import {
  RequestVerificationSheet,
  type RequestTarget,
} from '@/components/RequestVerificationSheet';
import { Screen } from '@/components/Screen';
import {
  UserFormSheet,
  type UserFormSaved,
} from '@/components/UserFormSheet';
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
  StatTile,
} from '@/components/ui';
import { useApp } from '@/hooks/useApp';
import { formatAccuracy, formatRelative } from '@/lib/geo';
import type { Profile, TeamMember } from '@/lib/types';
import { colors, radius, spacing, typography } from '@/theme';

type RoleFilter = 'all' | 'employee' | 'supervisor';

type CredentialsNotice = {
  fullName: string;
  username: string;
  password: string;
};

function memberActivity(member: TeamMember | undefined): string {
  if (!member) return 'Sin actividad registrada';
  const last = member.lastCheckin;
  const pushStatus =
    (member.pushDevices ?? 0) > 0
      ? `push activo (${member.pushDevices})`
      : 'sin push';
  if (!last) return `Aún no envía ubicación con foto · ${pushStatus}`;
  const pending =
    member.pendingRequests > 0
      ? ` · ${member.pendingRequests} solicitud${member.pendingRequests === 1 ? '' : 'es'} pendiente${member.pendingRequests === 1 ? '' : 's'}`
      : '';
  return `Último envío ${formatRelative(last.createdAt)} · precisión ${formatAccuracy(last.accuracyM)}${pending} · ${pushStatus}`;
}

export default function AdminUsersScreen() {
  const { profile, users, team, refreshing, refresh, deleteUser } = useApp();
  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<Profile | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Profile | null>(null);
  const [createdNotice, setCreatedNotice] = useState<CredentialsNotice | null>(null);
  const [requestTarget, setRequestTarget] = useState<RequestTarget | null>(null);
  const [exportTarget, setExportTarget] = useState<ExportEmployee | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [query, setQuery] = useState('');

  const teamById = useMemo(
    () => new Map(team.map((member) => [member.profile.id, member])),
    [team],
  );

  const sortedUsers = useMemo(
    () =>
      [...users].sort((a, b) => {
        if (a.role !== b.role) return a.role === 'supervisor' ? -1 : 1;
        return a.fullName.localeCompare(b.fullName);
      }),
    [users],
  );

  const counts = useMemo(
    () => ({
      all: sortedUsers.length,
      employee: sortedUsers.filter((user) => user.role === 'employee').length,
      supervisor: sortedUsers.filter((user) => user.role === 'supervisor').length,
    }),
    [sortedUsers],
  );

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return sortedUsers.filter((user) => {
      if (roleFilter !== 'all' && user.role !== roleFilter) return false;
      if (!term) return true;
      return (
        user.fullName.toLowerCase().includes(term) ||
        user.username.toLowerCase().includes(term)
      );
    });
  }, [query, roleFilter, sortedUsers]);

  const openCreate = () => {
    setEditingUser(null);
    setFormOpen(true);
  };

  const openEdit = (user: Profile) => {
    setEditingUser(user);
    setFormOpen(true);
  };

  const handleSaved = (saved: UserFormSaved) => {
    if (saved.kind === 'created') {
      setCreatedNotice({
        fullName: saved.fullName,
        username: saved.username,
        password: saved.password,
      });
      setRoleFilter('all');
      setQuery('');
      setNotice(null);
      return;
    }
    setCreatedNotice(null);
    setNotice(
      saved.passwordChanged
        ? `${saved.fullName} fue actualizado y su contraseña quedó restablecida.`
        : `${saved.fullName} fue actualizado correctamente.`,
    );
  };

  const openRequest = (user: Profile) => {
    setRequestTarget({
      id: user.id,
      name: user.fullName,
      pushDevices: teamById.get(user.id)?.pushDevices ?? 0,
    });
  };

  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <AdminHeader
        title="Usuarios"
        subtitle="Crea cuentas para tu equipo con usuario y contraseña, edita datos o contraseñas, elimina accesos y pide fotos de verificación."
        onRefresh={() => void refresh()}
        right={
          <Button
            label="Nuevo"
            icon="person-add-outline"
            onPress={openCreate}
          />
        }
      />

      <View style={styles.statsRow}>
        <StatTile
          compact
          label="Usuarios"
          value={String(counts.all)}
          icon="people-outline"
          tone={colors.cyan}
        />
        <StatTile
          compact
          label="Trabajadores"
          value={String(counts.employee)}
          icon="camera-outline"
          tone={colors.primary}
        />
        <StatTile
          compact
          label="Administradores"
          value={String(counts.supervisor)}
          icon="shield-checkmark-outline"
          tone={colors.electric}
        />
      </View>

      {createdNotice ? (
        <View style={styles.createdCard}>
          <HudCorners size={11} inset={-1} color="rgba(45, 240, 181, 0.45)" />
          <View style={styles.createdTop}>
            <View style={styles.createdIcon}>
              <Ionicons name="checkmark" size={18} color="#032018" />
            </View>
            <View style={styles.flex}>
              <Text style={styles.createdTitle}>
                Usuario creado: {createdNotice.fullName}
              </Text>
              <Text style={styles.createdSubtitle}>
                Ya puede iniciar sesión con estas credenciales:
              </Text>
            </View>
            <IconButton
              icon="close"
              onPress={() => setCreatedNotice(null)}
              accessibilityLabel="Cerrar credenciales"
              size={30}
              background="transparent"
              tone={colors.muted}
            />
          </View>

          <View style={styles.credentialsRow}>
            <View style={styles.credentialBox}>
              <Text style={styles.credentialLabel}>Usuario</Text>
              <Text style={styles.credentialValue} selectable>
                {createdNotice.username}
              </Text>
            </View>
            <View style={styles.credentialBox}>
              <Text style={styles.credentialLabel}>Contraseña</Text>
              <Text style={styles.credentialValue} selectable>
                {createdNotice.password}
              </Text>
            </View>
          </View>

          <Text style={styles.createdHint}>
            Copia estos datos ahora: por seguridad la contraseña no se vuelve a mostrar.
          </Text>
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

      <View style={styles.searchWrap}>
        <Field
          placeholder="Buscar por nombre o usuario…"
          icon="search-outline"
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>

      <View style={styles.chipsWrap}>
        <Chip
          label="Todos"
          count={counts.all}
          active={roleFilter === 'all'}
          onPress={() => setRoleFilter('all')}
        />
        <Chip
          label="Trabajadores"
          count={counts.employee}
          active={roleFilter === 'employee'}
          onPress={() => setRoleFilter('employee')}
        />
        <Chip
          label="Administradores"
          count={counts.supervisor}
          active={roleFilter === 'supervisor'}
          onPress={() => setRoleFilter('supervisor')}
        />
      </View>

      {filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={users.length === 0 ? 'people-outline' : 'search-outline'}
            title={
              users.length === 0
                ? 'Aún no hay usuarios registrados'
                : 'Sin resultados'
            }
            message={
              users.length === 0
                ? 'Crea el primer usuario con el botón Nuevo para que tu equipo pueda iniciar sesión.'
                : 'Prueba con otro nombre, usuario o filtro de rol.'
            }
          />
          {users.length === 0 ? (
            <Button
              label="Crear primer usuario"
              icon="person-add-outline"
              onPress={openCreate}
            />
          ) : null}
        </Card>
      ) : (
        <View style={styles.list}>
          {filtered.map((user) => {
            const member = teamById.get(user.id);
            const isSelf = user.id === profile?.id;
            return (
              <Card key={user.id} style={styles.userCard}>
                <View style={styles.userTop}>
                  <Avatar
                    name={user.fullName}
                    size={46}
                    status={
                      user.role === 'employee'
                        ? member?.lastCheckin
                          ? 'online'
                          : 'offline'
                        : undefined
                    }
                  />
                  <View style={styles.flex}>
                    <View style={styles.nameRow}>
                      <Text style={styles.userName} numberOfLines={1}>
                        {user.fullName}
                      </Text>
                      {isSelf ? <Badge label="Tú" tone="success" /> : null}
                    </View>
                    <Text style={styles.username} numberOfLines={1} selectable>
                      @{user.username}
                    </Text>
                  </View>
                  <Badge
                    label={user.role === 'supervisor' ? 'Admin' : 'Trabajador'}
                    tone={user.role === 'supervisor' ? 'info' : 'neutral'}
                    icon={
                      user.role === 'supervisor'
                        ? 'shield-checkmark-outline'
                        : 'camera-outline'
                    }
                  />
                </View>

                <View style={styles.userMetaRow}>
                  <Ionicons
                    name={user.role === 'supervisor' ? 'eye-outline' : 'pulse-outline'}
                    size={14}
                    color={colors.faint}
                  />
                  <Text style={styles.userMeta} numberOfLines={2}>
                    {user.role === 'supervisor'
                      ? 'Acceso al panel: mapa, fotos, solicitudes y usuarios.'
                      : memberActivity(member)}
                  </Text>
                </View>

                <View style={styles.userActions}>
                  {user.role === 'employee' ? (
                    <View style={styles.manageActions}>
                      <Button
                        label="Solicitar foto"
                        icon="camera-outline"
                        variant="secondary"
                        onPress={() => openRequest(user)}
                        style={styles.flex}
                      />
                      <Button
                        label="Exportar historial"
                        icon="download-outline"
                        variant="secondary"
                        onPress={() =>
                          setExportTarget({
                            id: user.id,
                            fullName: user.fullName,
                            username: user.username,
                          })
                        }
                        style={styles.flex}
                      />
                    </View>
                  ) : null}
                  <View style={styles.manageActions}>
                    <Button
                      label="Editar"
                      icon="create-outline"
                      variant="secondary"
                      onPress={() => openEdit(user)}
                      style={styles.flex}
                    />
                    {!isSelf ? (
                      <Button
                        label="Eliminar"
                        icon="trash-outline"
                        variant="danger"
                        onPress={() => setDeleteTarget(user)}
                        style={styles.flex}
                      />
                    ) : null}
                  </View>
                </View>
              </Card>
            );
          })}
        </View>
      )}

      <UserFormSheet
        key={formOpen ? editingUser?.id ?? 'new' : 'closed'}
        visible={formOpen}
        user={editingUser}
        onClose={() => setFormOpen(false)}
        onSaved={handleSaved}
      />

      <ConfirmSheet
        key={deleteTarget?.id ?? 'none'}
        visible={Boolean(deleteTarget)}
        title={deleteTarget ? `¿Eliminar a ${deleteTarget.fullName}?` : 'Eliminar usuario'}
        message={
          deleteTarget
            ? `Se borrarán la cuenta @${deleteTarget.username}, su acceso, sus fotos y todo su historial de envíos y solicitudes. Esta acción no se puede deshacer.`
            : ''
        }
        confirmLabel="Eliminar usuario"
        onClose={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          const target = deleteTarget;
          await deleteUser(target.id);
          setCreatedNotice((current) =>
            current && current.username === target.username ? null : current,
          );
          setNotice(`${target.fullName} fue eliminado junto con su historial.`);
        }}
      />

      <ExportHistorySheet
        key={exportTarget?.id ?? 'closed'}
        visible={Boolean(exportTarget)}
        employee={exportTarget}
        onClose={() => setExportTarget(null)}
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
  createdCard: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(45, 240, 181, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(45, 240, 181, 0.42)',
    marginBottom: spacing.md,
    position: 'relative',
  },
  createdTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  createdIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  createdTitle: {
    color: colors.text,
    fontSize: typography.body,
    fontWeight: '700',
  },
  createdSubtitle: {
    color: colors.textSoft,
    fontSize: typography.tiny,
    marginTop: 2,
  },
  credentialsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  credentialBox: {
    flex: 1,
    gap: 2,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: 'rgba(6, 13, 26, 0.55)',
  },
  credentialLabel: {
    color: colors.faint,
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  credentialValue: {
    color: colors.text,
    fontSize: typography.small,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  createdHint: {
    color: colors.muted,
    fontSize: typography.tiny,
    lineHeight: 16,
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
    marginBottom: spacing.md,
  },
  noticeText: {
    flex: 1,
    color: colors.textSoft,
    fontSize: typography.small,
    lineHeight: 18,
  },
  searchWrap: {
    marginBottom: spacing.sm,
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
  userCard: {
    gap: spacing.md,
    padding: spacing.lg,
  },
  userTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  userName: {
    color: colors.text,
    fontSize: typography.body,
    fontWeight: '700',
    flexShrink: 1,
  },
  username: {
    color: colors.muted,
    fontSize: typography.small,
    marginTop: 1,
  },
  userMetaRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
  },
  userMeta: {
    flex: 1,
    color: colors.muted,
    fontSize: typography.tiny,
    lineHeight: 16,
  },
  userActions: {
    gap: spacing.sm,
  },
  manageActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
});
