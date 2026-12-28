import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { ModalSheet } from '@/components/ModalSheet';
import { Button } from '@/components/ui';
import type { UpdatePrompt } from '@/context/update-context';
import { colors, radius, spacing, typography } from '@/theme';

export function AppUpdateSheet({
  prompt,
  currentVersion,
  applying,
  downloadProgress,
  error,
  onDismiss,
  onApply,
}: {
  prompt: UpdatePrompt | null;
  currentVersion: string;
  applying: boolean;
  downloadProgress: number | null;
  error: string | null;
  onDismiss: () => void;
  onApply: () => void;
}) {
  const apk = prompt?.kind === 'apk' ? prompt : null;
  const isApk = apk !== null;
  const downloading = isApk && applying;

  return (
    <ModalSheet
      visible={prompt !== null}
      onClose={onDismiss}
      title="Nueva actualización disponible"
      subtitle={
        isApk
          ? `GeoTrack v${apk?.version} ya está lista para instalar en tu dispositivo.`
          : 'Hay una nueva versión de GeoTrack lista para aplicarse en este dispositivo.'
      }
    >
      <View style={styles.hero}>
        <View style={styles.heroIcon}>
          <Ionicons
            name={isApk ? 'cloud-download-outline' : 'sparkles-outline'}
            size={26}
            color={colors.primary}
          />
        </View>
        <View style={styles.flex}>
          <Text style={styles.heroTitle}>
            {isApk ? `GeoTrack v${apk?.version}` : 'Mejoras de GeoTrack'}
          </Text>
          <Text style={styles.heroSub}>
            {isApk
              ? `Tienes instalada la v${currentVersion}.`
              : 'Se descarga en segundo plano y la app se reinicia sola.'}
          </Text>
        </View>
      </View>

      {apk?.notes ? (
        <View style={styles.notesCard}>
          <Text style={styles.notesTitle}>Qué incluye</Text>
          <Text style={styles.notesText}>{apk.notes}</Text>
        </View>
      ) : null}

      <View style={styles.hintRow}>
        <Ionicons name="information-circle-outline" size={16} color={colors.info} />
        <Text style={styles.hintText}>
          {isApk
            ? 'La app descargará el APK (unos 120 MB) y abrirá el instalador de Android. Pulsa Instalar: tus fotos, solicitudes y sesión se conservan. Si Android lo pide, activa “Instalar apps desconocidas” para GeoTrack.'
            : 'La actualización se instala sin descargar un APK nuevo. La app se reiniciará automáticamente en unos segundos.'}
        </Text>
      </View>

      {downloading && downloadProgress !== null ? (
        <View style={styles.progressBox}>
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${downloadProgress}%` as `${number}%` },
              ]}
            />
          </View>
          <Text style={styles.progressText}>Descargando actualización… {downloadProgress}%</Text>
        </View>
      ) : null}

      {error ? (
        <View style={styles.errorBox}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      <Button
        label={
          downloading
            ? downloadProgress !== null
              ? `Descargando… ${downloadProgress}%`
              : 'Descargando…'
            : isApk
              ? 'Descargar e instalar'
              : 'Actualizar ahora'
        }
        icon={isApk ? 'download-outline' : 'refresh-outline'}
        size="lg"
        loading={applying}
        onPress={onApply}
      />
      <Button
        label="Más tarde"
        variant="secondary"
        size="lg"
        disabled={applying}
        onPress={onDismiss}
      />
    </ModalSheet>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  heroIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  heroTitle: {
    color: colors.text,
    fontSize: typography.body,
    fontWeight: '700',
  },
  heroSub: {
    color: colors.muted,
    fontSize: typography.tiny,
    lineHeight: 16,
    marginTop: 2,
  },
  notesCard: {
    gap: 4,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
  },
  notesTitle: {
    color: colors.muted,
    fontSize: typography.tiny,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  notesText: {
    color: colors.textSoft,
    fontSize: typography.small,
    lineHeight: 18,
  },
  hintRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.infoSoft,
  },
  hintText: {
    flex: 1,
    color: colors.textSoft,
    fontSize: typography.tiny,
    lineHeight: 17,
  },
  progressBox: {
    gap: spacing.sm,
  },
  progressTrack: {
    height: 8,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: radius.full,
    backgroundColor: colors.primary,
  },
  progressText: {
    color: colors.textSoft,
    fontSize: typography.tiny,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.dangerSoft,
  },
  errorText: {
    flex: 1,
    color: colors.danger,
    fontSize: typography.small,
    lineHeight: 18,
  },
});
