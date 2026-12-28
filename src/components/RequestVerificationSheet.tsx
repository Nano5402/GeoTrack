import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ModalSheet, SheetHint } from '@/components/ModalSheet';
import { Button, Chip, Field } from '@/components/ui';
import { useApp } from '@/hooks/useApp';
import { colors, radius, spacing, typography } from '@/theme';

const DUE_OPTIONS = [15, 30, 60] as const;

export type RequestTarget = {
  id: string;
  name: string;
  /** Dispositivos con notificaciones push registradas (si se conoce). */
  pushDevices?: number;
};

export function RequestVerificationSheet({
  target,
  onClose,
  onSent,
}: {
  target: RequestTarget | null;
  onClose: () => void;
  onSent: (name: string, dueMinutes: number, pushDevices: number) => void;
}) {
  const { requestVerification } = useApp();
  const [note, setNote] = useState('');
  const [dueMinutes, setDueMinutes] = useState<number>(30);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const sendRequest = async () => {
    if (!target || submitting) return;
    setSubmitting(true);
    setFormError(null);
    try {
      await requestVerification({
        employeeId: target.id,
        note: note.trim() || undefined,
        dueMinutes,
      });
      onSent(target.name, dueMinutes, target.pushDevices ?? 0);
      onClose();
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'No se pudo enviar la solicitud.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalSheet
      visible={target !== null}
      onClose={() => {
        if (!submitting) onClose();
      }}
      title="Solicitar verificación"
      subtitle={
        target
          ? `${target.name} recibirá la solicitud en su app y deberá responder con una selfie desde su ubicación actual.`
          : undefined
      }
    >
      <Field
        label="Instrucción (opcional)"
        placeholder="Ej. Confirma que estás en recepción."
        value={note}
        onChangeText={setNote}
        multiline
        maxLength={220}
        style={styles.noteInput}
      />

      <View style={styles.dueBlock}>
        <Text style={styles.dueLabel}>Tiempo para responder</Text>
        <View style={styles.dueOptions}>
          {DUE_OPTIONS.map((option) => (
            <Chip
              key={option}
              label={`${option} min`}
              active={dueMinutes === option}
              onPress={() => setDueMinutes(option)}
            />
          ))}
        </View>
      </View>

      <View
        style={[
          styles.pushStatus,
          {
            backgroundColor:
              (target?.pushDevices ?? 0) > 0 ? colors.primarySoft : colors.warningSoft,
          },
        ]}
      >
        <Ionicons
          name={(target?.pushDevices ?? 0) > 0 ? 'notifications' : 'notifications-off-outline'}
          size={16}
          color={(target?.pushDevices ?? 0) > 0 ? colors.primary : colors.warning}
        />
        <Text
          style={[
            styles.pushStatusText,
            {
              color: (target?.pushDevices ?? 0) > 0 ? colors.textSoft : colors.warning,
            },
          ]}
        >
          {(target?.pushDevices ?? 0) > 0
            ? `Se enviará una notificación push a su teléfono (${target?.pushDevices} dispositivo${target?.pushDevices === 1 ? '' : 's'} activo${target?.pushDevices === 1 ? '' : 's'}).`
            : 'Esta persona aún no tiene notificaciones push activas: verá la solicitud al abrir GeoTrack. Pídele que inicie sesión y acepte las notificaciones.'}
        </Text>
      </View>

      <SheetHint>
        La respuesta quedará guardada con la foto, la hora, las coordenadas exactas y la
        precisión del GPS.
      </SheetHint>

      {formError ? (
        <View style={styles.formError}>
          <Ionicons name="alert-circle" size={16} color={colors.danger} />
          <Text style={styles.formErrorText}>{formError}</Text>
        </View>
      ) : null}

      <Button
        label="Enviar solicitud"
        icon="send-outline"
        size="lg"
        loading={submitting}
        onPress={() => void sendRequest()}
      />
    </ModalSheet>
  );
}

const styles = StyleSheet.create({
  noteInput: {
    minHeight: 82,
    textAlignVertical: 'top',
  },
  dueBlock: {
    gap: spacing.sm,
  },
  dueLabel: {
    color: colors.textSoft,
    fontSize: typography.small,
    fontWeight: '600',
  },
  dueOptions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  pushStatus: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
  },
  pushStatusText: {
    flex: 1,
    fontSize: typography.tiny,
    lineHeight: 17,
    fontWeight: '600',
  },
  formError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.dangerSoft,
  },
  formErrorText: {
    flex: 1,
    color: colors.danger,
    fontSize: typography.small,
  },
});
