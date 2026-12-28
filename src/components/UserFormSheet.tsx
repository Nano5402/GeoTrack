import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ModalSheet, SheetHint } from '@/components/ModalSheet';
import { Button, Field } from '@/components/ui';
import { useApp } from '@/hooks/useApp';
import type { CreateUserInput, Profile, Role, UpdateUserInput } from '@/lib/types';
import { normalizeUsername, usernameError } from '@/lib/username';
import { colors, radius, spacing, typography } from '@/theme';

export type UserFormSaved =
  | {
      kind: 'created';
      fullName: string;
      username: string;
      password: string;
      role: Role;
    }
  | {
      kind: 'updated';
      fullName: string;
      username: string;
      role: Role;
      passwordChanged: boolean;
    };

/**
 * Formulario único para crear o editar usuarios desde el panel admin.
 * En edición la contraseña es opcional: vacía conserva la actual.
 */
export function UserFormSheet({
  visible,
  user,
  onClose,
  onSaved,
}: {
  visible: boolean;
  user?: Profile | null;
  onClose: () => void;
  onSaved: (saved: UserFormSaved) => void;
}) {
  const { profile: actor, createUser, updateUser } = useApp();
  const editing = Boolean(user);
  const isSelf = Boolean(user && actor && user.id === actor.id);

  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [username, setUsername] = useState(user?.username ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<Role>(user?.role ?? 'employee');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const close = () => {
    if (submitting) return;
    onClose();
  };

  const submit = async () => {
    if (submitting) return;
    setFormError(null);

    const cleanName = fullName.trim();
    const cleanUsername = normalizeUsername(username);
    const cleanPassword = password;

    if (!cleanName) {
      setFormError('Escribe el nombre completo de la persona.');
      return;
    }
    const invalidUsername = usernameError(cleanUsername);
    if (invalidUsername) {
      setFormError(invalidUsername);
      return;
    }
    if (!editing || cleanPassword) {
      if (cleanPassword.length < 6) {
        setFormError('La contraseña debe tener al menos 6 caracteres.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (user) {
        const input: UpdateUserInput = {
          id: user.id,
          fullName: cleanName,
          username: cleanUsername,
          role: isSelf ? user.role : role,
          password: cleanPassword ? cleanPassword : undefined,
        };
        const updated = await updateUser(input);
        onSaved({
          kind: 'updated',
          fullName: updated.fullName,
          username: updated.username || cleanUsername,
          role: updated.role,
          passwordChanged: Boolean(cleanPassword),
        });
      } else {
        const input: CreateUserInput = {
          fullName: cleanName,
          username: cleanUsername,
          password: cleanPassword,
          role,
        };
        const created = await createUser(input);
        onSaved({
          kind: 'created',
          fullName: created.fullName,
          username: created.username || cleanUsername,
          password: cleanPassword,
          role: created.role,
        });
      }
      onClose();
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : editing
            ? 'No se pudo actualizar el usuario.'
            : 'No se pudo crear el usuario.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const usernamePreview = normalizeUsername(username) || 'usuario';

  return (
    <ModalSheet
      visible={visible}
      onClose={close}
      title={editing ? 'Editar usuario' : 'Nuevo usuario'}
      subtitle={
        editing
          ? 'Actualiza nombre, usuario, rol o restablece la contraseña de esta cuenta.'
          : 'Crea la cuenta con un usuario corto (sin correo) y una contraseña para acceder a GeoTrack.'
      }
    >
      <Field
        label="Nombre completo"
        placeholder="Ej. Papita Restrepo"
        icon="person-outline"
        value={fullName}
        onChangeText={setFullName}
        autoCapitalize="words"
        returnKeyType="next"
      />

      <Field
        label="Usuario"
        placeholder="Ej. papita.restrepo"
        icon="at-outline"
        value={username}
        onChangeText={(value) => setUsername(value.toLowerCase().replace(/\s+/g, ''))}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="default"
        autoComplete="off"
        returnKeyType="next"
        hint={`Podrá iniciar sesión con: ${usernamePreview} (acepta ñ y tildes)`}
      />

      <Field
        label={editing ? 'Nueva contraseña (opcional)' : 'Contraseña'}
        placeholder={
          editing ? 'Déjala vacía para conservar la actual' : 'Mínimo 6 caracteres'
        }
        icon="lock-closed-outline"
        value={password}
        onChangeText={setPassword}
        secureTextEntry={!showPassword}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        textContentType="password"
        returnKeyType="done"
        onSubmitEditing={() => void submit()}
        right={
          <Pressable
            onPress={() => setShowPassword((current) => !current)}
            hitSlop={10}
            accessibilityLabel={
              showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'
            }
          >
            <Ionicons
              name={showPassword ? 'eye-off-outline' : 'eye-outline'}
              size={19}
              color={colors.faint}
            />
          </Pressable>
        }
      />

      <View style={styles.roleBlock}>
        <Text style={styles.roleLabel}>Rol</Text>
        <View style={styles.roleRow}>
          {(['employee', 'supervisor'] as const).map((option) => {
            const active = role === option;
            const icon =
              option === 'employee' ? 'camera-outline' : 'shield-checkmark-outline';
            const title = option === 'employee' ? 'Trabajador' : 'Administrador';
            const detail =
              option === 'employee'
                ? 'Envía ubicación con foto'
                : 'Ve mapa, fotos y gestiona usuarios';
            return (
              <Pressable
                key={option}
                onPress={() => {
                  if (!isSelf) setRole(option);
                }}
                disabled={isSelf}
                style={({ pressed }) => [
                  styles.roleCard,
                  active && styles.roleCardActive,
                  isSelf && !active && styles.roleCardDisabled,
                  pressed && !isSelf && { opacity: 0.8 },
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected: active, disabled: isSelf }}
              >
                <Ionicons
                  name={icon}
                  size={18}
                  color={active ? colors.primary : colors.muted}
                />
                <Text style={[styles.roleTitle, active && { color: colors.text }]}>
                  {title}
                </Text>
                <Text style={styles.roleDetail}>{detail}</Text>
              </Pressable>
            );
          })}
        </View>
        {isSelf ? (
          <Text style={styles.roleHint}>No puedes cambiar tu propio rol.</Text>
        ) : null}
      </View>

      <SheetHint>
        {editing
          ? 'Si cambias el usuario, la persona deberá iniciar sesión con el nuevo. Si dejas la contraseña vacía, se conserva la actual.'
          : 'Comparte el usuario y la contraseña con la persona. Podrá iniciar sesión en la app Android o desde el navegador en PC.'}
      </SheetHint>

      {formError ? (
        <View style={styles.formError}>
          <Ionicons name="alert-circle" size={16} color={colors.danger} />
          <Text style={styles.formErrorText}>{formError}</Text>
        </View>
      ) : null}

      <Button
        label={editing ? 'Guardar cambios' : 'Crear usuario'}
        icon={editing ? 'save-outline' : 'person-add-outline'}
        size="lg"
        loading={submitting}
        onPress={() => void submit()}
      />
    </ModalSheet>
  );
}

const styles = StyleSheet.create({
  roleBlock: {
    gap: spacing.sm,
  },
  roleLabel: {
    color: colors.textSoft,
    fontSize: typography.small,
    fontWeight: '600',
  },
  roleRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  roleCard: {
    flex: 1,
    gap: 3,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt,
  },
  roleCardActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  roleCardDisabled: {
    opacity: 0.5,
  },
  roleTitle: {
    color: colors.textSoft,
    fontSize: typography.small,
    fontWeight: '700',
    marginTop: 2,
  },
  roleDetail: {
    color: colors.muted,
    fontSize: 10,
    lineHeight: 14,
  },
  roleHint: {
    color: colors.faint,
    fontSize: typography.tiny,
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
    lineHeight: 18,
  },
});
