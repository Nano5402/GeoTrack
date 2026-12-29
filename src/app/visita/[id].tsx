import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ConfirmSheet } from '@/components/ConfirmSheet';
import { HudBackdrop } from '@/components/HudBackdrop';
import { MapPreview } from '@/components/MapPreview';
import { PhotoStamp } from '@/components/PhotoStamp';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  HudCorners,
  IconButton,
  Metric,
} from '@/components/ui';
import { useApp } from '@/hooks/useApp';
import {
  formatAccuracy,
  formatCoords,
  formatDateTime,
  mapsUrl,
} from '@/lib/geo';
import { isApproximateAccuracy } from '@/lib/verification';
import { colors, hud, radius, spacing, typography } from '@/theme';

export default function CheckinDetailScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === 'string' ? params.id : undefined;

  const { booting, checkins, team, users, requests, profile, deleteCheckin } =
    useApp();
  const [deleteOpen, setDeleteOpen] = useState(false);

  if (!booting && !profile) return <Redirect href="/login" />;

  const teamMember = team.find((member) => member.lastCheckin?.id === id);
  const checkin =
    checkins.find((item) => item.id === id) ?? teamMember?.lastCheckin ?? null;
  const isSupervisor = profile?.role === 'supervisor';

  const ownerProfile =
    users.find((user) => user.id === checkin?.employeeId) ??
    team.find((member) => member.profile.id === checkin?.employeeId)?.profile ??
    null;
  const ownerName = ownerProfile?.fullName ?? checkin?.employeeName ?? null;
  const ownerUsername = ownerProfile?.username ?? null;
  const requestInfo =
    checkin?.requestInfo ??
    (checkin?.requestId
      ? requests.find((request) => request.id === checkin.requestId) ?? null
      : null);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  };

  const photo = checkin ? checkin.photoUrl ?? checkin.photoPath : null;

  return (
    <View style={styles.root}>
      <HudBackdrop />
      <View style={[styles.topBar, { paddingTop: insets.top + spacing.sm }]}>
        <IconButton
          icon="arrow-back"
          onPress={goBack}
          accessibilityLabel="Volver"
          background={colors.surfaceAlt}
          tone={colors.text}
          size={38}
        />
        <Text style={styles.topTitle}>Detalle de ubicación</Text>
        <View style={{ width: 38 }} />
      </View>

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + spacing.xxl },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {!checkin ? (
          <Card>
            <EmptyState
              icon="search-outline"
              title="Registro no encontrado"
              message="Puede que el registro ya no esté disponible. Vuelve al historial para ver tus envíos."
            />
            <Button label="Volver" variant="secondary" onPress={goBack} />
          </Card>
        ) : (
          <>
            {photo ? (
              <View style={styles.photoFrame}>
                <Image
                  source={{ uri: photo }}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                  transition={200}
                />
                <HudCorners size={15} inset={10} color={hud.bracketMint} />
                {!checkin.photoWatermarked ? (
                  <PhotoStamp
                    capturedAt={checkin.locationCapturedAt ?? checkin.createdAt}
                    latitude={checkin.latitude}
                    longitude={checkin.longitude}
                    accuracyM={checkin.accuracyM}
                  />
                ) : null}
              </View>
            ) : (
              <View style={styles.photoPlaceholder}>
                <Ionicons name="image-outline" size={34} color={colors.faint} />
                <Text style={styles.photoPlaceholderText}>Sin foto disponible</Text>
              </View>
            )}

            <View style={styles.badges}>
              {isApproximateAccuracy(checkin.accuracyM) ? (
                <Badge
                  label="Ubicación aproximada"
                  tone="warning"
                  icon="alert-circle-outline"
                />
              ) : (
                <Badge
                  label="Ubicación verificada"
                  tone="success"
                  icon="checkmark-circle"
                />
              )}
              <Badge
                label={checkin.source === 'request' ? 'Solicitud' : 'Envío manual'}
                tone={checkin.source === 'request' ? 'info' : 'neutral'}
                icon={checkin.source === 'request' ? 'camera-outline' : 'hand-left-outline'}
              />
              {checkin.locationMocked ? (
                <Badge label="GPS simulado" tone="warning" icon="navigate" />
              ) : null}
            </View>

            <View style={styles.titleBlock}>
              <Text style={styles.coords}>
                {formatCoords(checkin.latitude, checkin.longitude, 5)}
              </Text>
              <Text style={styles.dateTime}>
                {formatDateTime(checkin.createdAt)}
                {ownerName ? ` · ${ownerName}` : ''}
                {ownerUsername ? ` · @${ownerUsername}` : ''}
              </Text>
            </View>

            <Card style={styles.card}>
              <View style={styles.metricsRow}>
                <Metric
                  label="Latitud"
                  value={checkin.latitude.toFixed(5)}
                  tone={colors.primary}
                />
                <Metric label="Longitud" value={checkin.longitude.toFixed(5)} />
                <Metric
                  label="Precisión"
                  value={formatAccuracy(checkin.accuracyM)}
                />
              </View>

              <MapPreview
                location={{
                  latitude: checkin.latitude,
                  longitude: checkin.longitude,
                }}
                label="Ubicación registrada"
                height={200}
              />

              <Pressable
                onPress={() =>
                  void Linking.openURL(mapsUrl(checkin.latitude, checkin.longitude))
                }
                style={({ pressed }) => [styles.mapLink, pressed && { opacity: 0.75 }]}
                accessibilityRole="link"
                accessibilityLabel="Abrir ubicación en Google Maps"
              >
                <Ionicons name="open-outline" size={15} color={colors.info} />
                <Text style={styles.mapLinkText}>Abrir en Google Maps</Text>
              </Pressable>
            </Card>

            {checkin.note ? (
              <Card style={styles.noteCard}>
                <View style={styles.noteHeader}>
                  <Ionicons
                    name="chatbubble-ellipses-outline"
                    size={16}
                    color={colors.info}
                  />
                  <Text style={styles.noteLabel}>Comentario del empleado</Text>
                </View>
                <Text style={styles.noteText}>{checkin.note}</Text>
              </Card>
            ) : null}

            {requestInfo ? (
              <Card style={styles.requestCard}>
                <View style={styles.noteHeader}>
                  <Ionicons name="camera-outline" size={16} color={colors.warning} />
                  <Text style={[styles.noteLabel, { color: colors.warning }]}>
                    Solicitud de verificación respondida
                  </Text>
                </View>
                <Text style={styles.requestNote}>
                  {requestInfo.note?.trim() || 'Verificación de ubicación con foto.'}
                </Text>
                <View style={styles.requestMeta}>
                  <DetailRow
                    icon="person-outline"
                    label="Solicitada por"
                    value={requestInfo.requestedByName ?? 'Administrador'}
                  />
                  <DetailRow
                    icon="time-outline"
                    label="Solicitada"
                    value={formatDateTime(requestInfo.createdAt)}
                  />
                  <DetailRow
                    icon="hourglass-outline"
                    label="Plazo"
                    value={formatDateTime(requestInfo.dueAt)}
                  />
                  <DetailRow
                    icon="checkmark-done-outline"
                    label="Respondida"
                    value={formatDateTime(requestInfo.completedAt ?? checkin.createdAt)}
                  />
                  <DetailRow
                    icon="pricetag-outline"
                    label="Referencia"
                    value={`#${requestInfo.id.slice(0, 8)}`}
                    last
                  />
                </View>
              </Card>
            ) : null}

            <Card style={styles.card}>
              <DetailRow
                icon="navigate-outline"
                label="Coordenadas"
                value={formatCoords(checkin.latitude, checkin.longitude, 6)}
              />
              <DetailRow
                icon="speedometer-outline"
                label="Precisión GPS"
                value={formatAccuracy(checkin.accuracyM)}
              />
              {ownerName ? (
                <DetailRow
                  icon="person-outline"
                  label="Empleado"
                  value={ownerName}
                />
              ) : null}
              {ownerUsername ? (
                <DetailRow
                  icon="at-outline"
                  label="Usuario"
                  value={`@${ownerUsername}`}
                />
              ) : null}
              {checkin.locationCapturedAt ? (
                <DetailRow
                  icon="navigate-circle-outline"
                  label="Ubicación medida"
                  value={formatDateTime(checkin.locationCapturedAt)}
                />
              ) : null}
              <DetailRow
                icon="time-outline"
                label="Registrada"
                value={formatDateTime(checkin.createdAt)}
              />
              <DetailRow
                icon="information-circle-outline"
                label="Origen"
                value={
                  checkin.source === 'request'
                    ? 'Solicitud de verificación'
                    : 'Envío manual'
                }
              />
              <DetailRow
                icon="finger-print-outline"
                label="Registro"
                value={`#${checkin.id.slice(0, 8)}`}
                last
              />
            </Card>

            {isSupervisor ? (
              <Card style={styles.dangerCard}>
                <View style={styles.dangerHeader}>
                  <Ionicons name="trash-outline" size={18} color={colors.danger} />
                  <View style={styles.flex}>
                    <Text style={styles.dangerTitle}>Eliminar envío</Text>
                    <Text style={styles.dangerText}>
                      Borra este registro y su foto del almacenamiento. No se puede
                      deshacer.
                    </Text>
                  </View>
                </View>
                <Button
                  label="Eliminar envío"
                  icon="trash-outline"
                  variant="danger"
                  onPress={() => setDeleteOpen(true)}
                />
              </Card>
            ) : null}
          </>
        )}
      </ScrollView>

      <ConfirmSheet
        visible={deleteOpen && Boolean(checkin) && isSupervisor}
        title="¿Eliminar este envío?"
        message={
          checkin
            ? `Se borrarán la foto, las coordenadas y el registro de ${checkin.employeeName ?? 'esta persona'} del ${formatDateTime(checkin.createdAt)}. Esta acción no se puede deshacer.`
            : ''
        }
        confirmLabel="Eliminar envío"
        onClose={() => setDeleteOpen(false)}
        onConfirm={async () => {
          if (!checkin) return;
          await deleteCheckin(checkin);
          setDeleteOpen(false);
          goBack();
        }}
      />
    </View>
  );
}

function DetailRow({
  icon,
  label,
  value,
  last = false,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  value: string;
  last?: boolean;
}) {
  return (
    <View style={[styles.detailRow, !last && styles.detailRowBorder]}>
      <Ionicons name={icon} size={16} color={colors.faint} />
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue} numberOfLines={1}>
        {value}
      </Text>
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
  topBar: {
    width: '100%',
    maxWidth: 900,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.md,
  },
  topTitle: {
    color: colors.text,
    fontSize: typography.heading,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  content: {
    width: '100%',
    maxWidth: 900,
    alignSelf: 'center',
    paddingHorizontal: spacing.xl,
    gap: spacing.lg,
  },
  photoFrame: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    aspectRatio: 3 / 4,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: hud.line,
    backgroundColor: colors.surfaceAlt,
    position: 'relative',
  },
  photoPlaceholder: {
    height: 220,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  photoPlaceholderText: {
    color: colors.faint,
    fontSize: typography.small,
  },
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  titleBlock: {
    gap: 3,
    marginTop: -spacing.xs,
  },
  coords: {
    color: colors.text,
    fontSize: typography.title,
    fontWeight: '800',
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  dateTime: {
    color: colors.muted,
    fontSize: typography.small,
  },
  card: {
    gap: spacing.md,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  mapLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.infoSoft,
  },
  mapLinkText: {
    color: colors.info,
    fontSize: typography.small,
    fontWeight: '700',
  },
  noteCard: {
    gap: spacing.sm,
    backgroundColor: colors.surface,
  },
  requestCard: {
    gap: spacing.md,
    borderColor: 'rgba(251, 191, 36, 0.32)',
  },
  requestNote: {
    color: colors.textSoft,
    fontSize: typography.small,
    lineHeight: 20,
  },
  requestMeta: {
    gap: 0,
  },
  noteHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  noteLabel: {
    color: colors.info,
    fontSize: typography.tiny,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  noteText: {
    color: colors.textSoft,
    fontSize: typography.body,
    lineHeight: 21,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingBottom: spacing.md,
  },
  detailRowBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSoft,
  },
  detailLabel: {
    color: colors.muted,
    fontSize: typography.small,
    flex: 1,
  },
  detailValue: {
    color: colors.textSoft,
    fontSize: typography.small,
    fontWeight: '600',
    maxWidth: '60%',
    textAlign: 'right',
  },
  dangerCard: {
    gap: spacing.md,
    borderColor: 'rgba(248, 113, 113, 0.32)',
  },
  dangerHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  dangerTitle: {
    color: colors.danger,
    fontSize: typography.small,
    fontWeight: '700',
  },
  dangerText: {
    color: colors.muted,
    fontSize: typography.tiny,
    lineHeight: 16,
    marginTop: 2,
  },
});
