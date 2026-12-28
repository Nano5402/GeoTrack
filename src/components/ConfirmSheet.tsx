import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ModalSheet } from '@/components/ModalSheet';
import { Button } from '@/components/ui';
import { colors, radius, spacing, typography } from '@/theme';

export function ConfirmSheet({
  visible,
  title,
  subtitle,
  message,
  confirmLabel = 'Eliminar',
  cancelLabel = 'Cancelar',
  tone = 'danger',
  onClose,
  onConfirm,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (busy) return;
    setError(null);
    onClose();
  };

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      setBusy(false);
      onClose();
    } catch (confirmError) {
      setError(
        confirmError instanceof Error
          ? confirmError.message
          : 'No se pudo completar la acción. Inténtalo de nuevo.',
      );
      setBusy(false);
    }
  };

  return (
    <ModalSheet visible={visible} onClose={close} title={title} subtitle={subtitle}>
      <View
        style={[
          styles.messageBox,
          tone === 'danger' ? styles.messageDanger : styles.messagePrimary,
        ]}
      >
        <Ionicons
          name={tone === 'danger' ? 'warning-outline' : 'help-circle-outline'}
          size={18}
          color={tone === 'danger' ? colors.danger : colors.primary}
        />
        <Text style={styles.message}>{message}</Text>
      </View>

      {error ? (
        <View style={styles.errorBox}>
          <Ionicons name="alert-circle" size={16} color={colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      <View style={styles.actions}>
        <Button
          label={cancelLabel}
          variant="secondary"
          disabled={busy}
          onPress={close}
          style={styles.flex}
        />
        <Button
          label={confirmLabel}
          variant={tone}
          loading={busy}
          onPress={() => void confirm()}
          style={styles.flex}
        />
      </View>
    </ModalSheet>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  messageBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  messageDanger: {
    backgroundColor: colors.dangerSoft,
    borderColor: 'rgba(248, 113, 113, 0.32)',
  },
  messagePrimary: {
    backgroundColor: colors.primarySoft,
    borderColor: 'rgba(45, 240, 181, 0.3)',
  },
  message: {
    flex: 1,
    color: colors.textSoft,
    fontSize: typography.small,
    lineHeight: 19,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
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
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
});
