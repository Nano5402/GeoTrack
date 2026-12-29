import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import { initials } from '@/lib/geo';
import {
  avatarPalette,
  colors,
  gradients,
  hud,
  radius,
  shadow,
  spacing,
  typography,
} from '@/theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Animación de presión reutilizable: escala suave con muelle. */
function usePressAnimation(scaleTo = 0.97) {
  const [scale] = useState(() => new Animated.Value(1));
  const spring = (toValue: number) => {
    Animated.spring(scale, {
      toValue,
      useNativeDriver: true,
      speed: 42,
      bounciness: 4,
    }).start();
  };
  return {
    scale,
    onPressIn: () => spring(scaleTo),
    onPressOut: () => spring(1),
  };
}

/* ------------------------------- HUD helpers ------------------------------ */

/** Escuadras HUD en las cuatro esquinas del contenedor padre (position: relative). */
export function HudCorners({
  color = hud.bracket,
  size = 14,
  inset = 0,
}: {
  color?: string;
  size?: number;
  inset?: number;
}) {
  const corner = { width: size, height: size, borderColor: color };
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { margin: inset }]}>
      <View style={[styles.hudCorner, corner, { top: 0, left: 0, borderTopWidth: 1.5, borderLeftWidth: 1.5 }]} />
      <View style={[styles.hudCorner, corner, { top: 0, right: 0, borderTopWidth: 1.5, borderRightWidth: 1.5 }]} />
      <View style={[styles.hudCorner, corner, { bottom: 0, left: 0, borderBottomWidth: 1.5, borderLeftWidth: 1.5 }]} />
      <View style={[styles.hudCorner, corner, { bottom: 0, right: 0, borderBottomWidth: 1.5, borderRightWidth: 1.5 }]} />
    </View>
  );
}

/** Micro-etiqueta técnica HUD con barra de acento. */
export function HudLabel({
  label,
  color = colors.primary,
  style,
}: {
  label: string;
  color?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.hudLabel, style]}>
      <View style={[styles.hudLabelBar, { backgroundColor: color, shadowColor: color }]} />
      <Text style={[styles.hudLabelText, { color }]}>{label}</Text>
    </View>
  );
}

/** Pastilla de estado en vivo con punto pulsante (EN VIVO, EN LÍNEA, etc.). */
export function LivePill({
  label = 'EN VIVO',
  tone = 'cyan',
  icon,
}: {
  label?: string;
  tone?: 'mint' | 'cyan' | 'warning' | 'danger';
  icon?: IconName;
}) {
  const color =
    tone === 'mint'
      ? colors.primary
      : tone === 'warning'
        ? colors.warning
        : tone === 'danger'
          ? colors.danger
          : colors.cyan;

  return (
    <View
      style={[
        styles.livePill,
        { backgroundColor: `${color}14`, borderColor: `${color}4A` },
      ]}
    >
      <PulseDot color={color} size={5} />
      {icon ? <Ionicons name={icon} size={10} color={color} /> : null}
      <Text style={[styles.livePillText, { color }]}>{label}</Text>
    </View>
  );
}

/** Medidor de señal GPS (barras ascendentes). */
export function SignalBars({
  strength = 0.8,
  color = colors.primary,
  size = 14,
}: {
  strength?: number;
  color?: string;
  size?: number;
}) {
  const active = Math.max(0, Math.min(1, strength));
  return (
    <View style={[styles.signalBars, { height: size }]}>
      {[0.28, 0.48, 0.68, 0.86, 1].map((level, index) => (
        <View
          key={index}
          style={{
            width: 3,
            height: size * level,
            borderRadius: 1.5,
            backgroundColor: active >= level ? color : 'rgba(125, 211, 252, 0.18)',
          }}
        />
      ))}
    </View>
  );
}

/* --------------------------------- Button -------------------------------- */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  size?: 'md' | 'lg';
  style?: StyleProp<ViewStyle>;
};

const buttonText: Record<ButtonVariant, string> = {
  primary: '#032018',
  secondary: colors.text,
  ghost: colors.textSoft,
  danger: colors.danger,
};

export function Button({
  label,
  onPress,
  variant = 'primary',
  icon,
  loading = false,
  disabled = false,
  size = 'md',
  style,
}: ButtonProps) {
  const isDisabled = disabled || loading;
  const { scale, onPressIn, onPressOut } = usePressAnimation(0.965);
  const radiusValue = size === 'lg' ? radius.lg : radius.md;

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      style={[
        styles.button,
        size === 'lg' && styles.buttonLg,
        variant === 'primary' && styles.buttonPrimary,
        variant === 'secondary' && styles.buttonSecondary,
        variant === 'ghost' && styles.buttonGhost,
        variant === 'danger' && styles.buttonDanger,
        { opacity: isDisabled ? 0.45 : 1, transform: [{ scale }] },
        style,
      ]}
    >
      {variant === 'primary' ? (
        <LinearGradient
          colors={gradients.mint}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[StyleSheet.absoluteFill, { borderRadius: radiusValue }]}
          pointerEvents="none"
        />
      ) : null}
      {variant === 'primary' ? (
        <LinearGradient
          colors={['rgba(255,255,255,0.28)', 'rgba(255,255,255,0)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={[styles.buttonShine, { borderRadius: radiusValue }]}
          pointerEvents="none"
        />
      ) : null}
      {loading ? (
        <ActivityIndicator color={buttonText[variant]} size="small" />
      ) : (
        <>
          {icon ? (
            <Ionicons name={icon} size={size === 'lg' ? 20 : 18} color={buttonText[variant]} />
          ) : null}
          <Text
            style={[
              styles.buttonLabel,
              size === 'lg' && styles.buttonLabelLg,
              { color: buttonText[variant] },
            ]}
          >
            {label}
          </Text>
        </>
      )}
    </AnimatedPressable>
  );
}

/* ---------------------------------- Card --------------------------------- */

export function Card({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.card, style]}>
      <LinearGradient
        colors={gradients.card}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[StyleSheet.absoluteFill, styles.cardGradient]}
        pointerEvents="none"
      />
      <LinearGradient
        colors={['rgba(255,255,255,0.05)', 'rgba(255,255,255,0)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 0.7 }}
        style={[StyleSheet.absoluteFill, styles.cardGradient]}
        pointerEvents="none"
      />
      <LinearGradient
        colors={['rgba(56, 217, 255, 0)', 'rgba(56, 217, 255, 0.55)', 'rgba(45, 240, 181, 0.4)', 'rgba(45, 240, 181, 0)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.cardAccent}
        pointerEvents="none"
      />
      {children}
    </View>
  );
}

/* --------------------------------- Stat tile ------------------------------ */

/** Tarjeta de métrica HUD con icono, acento de color y valor tabular. */
export function StatTile({
  label,
  value,
  icon,
  tone = colors.primary,
  hint,
  compact = false,
  style,
}: {
  label: string;
  value: string;
  icon?: IconName;
  tone?: string;
  hint?: string;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.statTile, compact && styles.statTileCompact, style]}>
      <LinearGradient
        colors={[`${tone}24`, 'rgba(8, 19, 35, 0.88)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={[StyleSheet.absoluteFill, styles.statTileBg]}
        pointerEvents="none"
      />
      <View pointerEvents="none" style={[styles.statTileRail, { backgroundColor: tone }]} />
      <View style={[styles.statTileTop, compact && styles.statTileTopCompact]}>
        <Text
          style={[styles.statTileLabel, compact && styles.statTileLabelCompact]}
          numberOfLines={compact ? 2 : 1}
        >
          {label}
        </Text>
        {icon ? (
          <View
            style={[
              styles.statTileIcon,
              compact && styles.statTileIconCompact,
              { backgroundColor: `${tone}1F`, borderColor: `${tone}40` },
            ]}
          >
            <Ionicons name={icon} size={compact ? 10 : 12} color={tone} />
          </View>
        ) : null}
      </View>
      <Text
        style={[styles.statTileValue, compact && styles.statTileValueCompact, { color: tone }]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
      {hint ? (
        <Text style={styles.statTileHint} numberOfLines={2}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

/* ---------------------------------- Badge -------------------------------- */

export type BadgeTone = 'success' | 'danger' | 'warning' | 'info' | 'neutral';

const badgeTone: Record<BadgeTone, { bg: string; fg: string }> = {
  success: { bg: colors.primarySoft, fg: colors.primary },
  danger: { bg: colors.dangerSoft, fg: colors.danger },
  warning: { bg: colors.warningSoft, fg: colors.warning },
  info: { bg: colors.infoSoft, fg: colors.info },
  neutral: { bg: 'rgba(148, 163, 184, 0.14)', fg: colors.muted },
};

export function Badge({
  label,
  tone = 'neutral',
  icon,
}: {
  label: string;
  tone?: BadgeTone;
  icon?: IconName;
}) {
  const palette = badgeTone[tone];
  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: palette.bg, borderColor: `${palette.fg}4D` },
      ]}
    >
      {icon ? (
        <Ionicons name={icon} size={11} color={palette.fg} />
      ) : (
        <View style={[styles.badgeDot, { backgroundColor: palette.fg }]} />
      )}
      <Text style={[styles.badgeLabel, { color: palette.fg }]}>{label}</Text>
    </View>
  );
}

/* --------------------------------- Avatar -------------------------------- */

export function Avatar({
  name,
  size = 44,
  status,
}: {
  name: string;
  size?: number;
  status?: 'online' | 'offline' | 'alert';
}) {
  const color =
    avatarPalette[
      Math.abs(
        name.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0),
      ) % avatarPalette.length
    ];
  const dotColor =
    status === 'online' ? colors.primary : status === 'alert' ? colors.warning : colors.faint;

  return (
    <View style={{ width: size, height: size }}>
      <LinearGradient
        colors={[`${color}38`, `${color}14`]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[
          styles.avatar,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            borderColor: `${color}66`,
          },
        ]}
      >
        <Text style={{ color, fontSize: size * 0.36, fontWeight: '800' }}>
          {initials(name)}
        </Text>
      </LinearGradient>
      {status ? (
        <View
          style={[
            styles.avatarDot,
            {
              backgroundColor: dotColor,
              width: size * 0.28,
              height: size * 0.28,
              borderRadius: size * 0.14,
              borderWidth: Math.max(2, size * 0.05),
            },
          ]}
        />
      ) : null}
    </View>
  );
}

/* ---------------------------------- Field -------------------------------- */

type FieldProps = TextInputProps & {
  label?: string;
  hint?: string;
  icon?: IconName;
  right?: ReactNode;
  error?: string | null;
};

export function Field({
  label,
  hint,
  icon,
  right,
  error,
  style,
  onFocus,
  onBlur,
  ...rest
}: FieldProps) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      {label ? (
        <Text style={[styles.fieldLabel, focused && { color: colors.primary }]}>
          {label}
        </Text>
      ) : null}
      <View
        style={[
          styles.inputWrap,
          focused && styles.inputWrapFocused,
          error ? styles.inputWrapError : null,
        ]}
      >
        {icon ? (
          <Ionicons
            name={icon}
            size={18}
            color={focused ? colors.primary : colors.faint}
          />
        ) : null}
        <TextInput
          accessibilityLabel={rest.accessibilityLabel ?? label}
          placeholderTextColor={colors.faint}
          selectionColor={colors.primary}
          style={[styles.input, style]}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          {...rest}
        />
        {right}
      </View>
      {error ? (
        <Text style={styles.fieldError} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      {hint && !error ? <Text style={styles.fieldHint}>{hint}</Text> : null}
    </View>
  );
}

/* --------------------------------- Chips --------------------------------- */

export function Chip({
  label,
  active,
  onPress,
  count,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  count?: number;
}) {
  const { scale, onPressIn, onPressOut } = usePressAnimation(0.95);
  return (
    <AnimatedPressable
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={[
        styles.chip,
        active && styles.chipActive,
        { transform: [{ scale }] },
      ]}
    >
      {active ? (
        <LinearGradient
          colors={gradients.mint}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[StyleSheet.absoluteFill, { borderRadius: radius.full }]}
          pointerEvents="none"
        />
      ) : null}
      <Text style={[styles.chipLabel, active && styles.chipLabelActive]}>{label}</Text>
      {typeof count === 'number' ? (
        <View style={[styles.chipCount, active && styles.chipCountActive]}>
          <Text style={[styles.chipCountText, active && { color: '#032018' }]}>{count}</Text>
        </View>
      ) : null}
    </AnimatedPressable>
  );
}

/* ------------------------------ Section title ----------------------------- */

export function SectionHeader({
  title,
  actionLabel,
  onAction,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionTitleRow}>
        <LinearGradient
          colors={[colors.primary, colors.cyan]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={styles.sectionBar}
        />
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      {actionLabel && onAction ? (
        <Pressable onPress={onAction} hitSlop={8} style={styles.sectionActionRow}>
          <Text style={styles.sectionAction}>{actionLabel}</Text>
          <Ionicons name="chevron-forward" size={13} color={colors.primary} />
        </Pressable>
      ) : null}
    </View>
  );
}

/* -------------------------------- Empty state ----------------------------- */

export function EmptyState({
  icon,
  title,
  message,
}: {
  icon: IconName;
  title: string;
  message: string;
}) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <HudCorners size={9} inset={-5} color={hud.line} />
        <Ionicons name={icon} size={26} color={colors.muted} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyMessage}>{message}</Text>
    </View>
  );
}

/* --------------------------------- Metric -------------------------------- */

export function Metric({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: string;
}) {
  return (
    <View style={styles.metric}>
      <View style={[styles.metricTick, tone ? { backgroundColor: tone } : null]} />
      <Text style={[styles.metricValue, tone ? { color: tone } : null]} numberOfLines={1}>
        {value}
      </Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

/* ------------------------------- Icon button ------------------------------ */

export function IconButton({
  icon,
  onPress,
  tone = colors.text,
  background = colors.surfaceAlt,
  size = 40,
  accessibilityLabel,
}: {
  icon: IconName;
  onPress: () => void;
  tone?: string;
  background?: string;
  size?: number;
  accessibilityLabel: string;
}) {
  const { scale, onPressIn, onPressOut } = usePressAnimation(0.9);
  const transparent = background === 'transparent';
  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      hitSlop={6}
      style={[
        styles.iconButton,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: background,
          borderWidth: transparent ? 0 : 1,
          borderColor: hud.line,
          transform: [{ scale }],
        },
      ]}
    >
      <Ionicons name={icon} size={size * 0.48} color={tone} />
    </AnimatedPressable>
  );
}

/* -------------------------------- Thumbnail ------------------------------- */

export function PhotoThumb({
  uri,
  size = 54,
  radiusValue = radius.md,
}: {
  uri?: string | null;
  size?: number;
  radiusValue?: number;
}) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radiusValue,
        overflow: 'hidden',
        backgroundColor: colors.surfaceAlt,
        borderWidth: 1,
        borderColor: hud.line,
      }}
    >
      {uri ? (
        <Image
          source={{ uri }}
          style={{ width: '100%', height: '100%' }}
          contentFit="cover"
          transition={150}
        />
      ) : (
        <View style={styles.photoPlaceholder}>
          <Ionicons name="image-outline" size={size * 0.38} color={colors.faint} />
        </View>
      )}
    </View>
  );
}

/* -------------------------------- Divider -------------------------------- */

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.divider, style]} />;
}

/* -------------------------------- Pulse dot ------------------------------- */

export function PulseDot({
  color = colors.primary,
  size = 8,
}: {
  color?: string;
  size?: number;
}) {
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: 1600,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [progress]);

  const scale = progress.interpolate({ inputRange: [0, 1], outputRange: [1, 2.8] });
  const opacity = progress.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] });

  return (
    <View
      style={{
        width: size * 2.4,
        height: size * 2.4,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Animated.View
        style={{
          position: 'absolute',
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
          opacity,
          transform: [{ scale }],
        }}
      />
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
          shadowColor: color,
          shadowOpacity: 0.9,
          shadowRadius: 6,
          elevation: 4,
        }}
      />
    </View>
  );
}

/* ----------------------------- Pressable scale ----------------------------- */

/** Envoltorio táctil con microinteracción de escala para tarjetas y filas. */
export function PressableScale({
  onPress,
  children,
  style,
  accessibilityLabel,
  accessibilityRole = 'button',
  disabled = false,
}: {
  onPress: () => void;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityRole?: 'button' | 'link' | 'none';
  disabled?: boolean;
}) {
  const { scale, onPressIn, onPressOut } = usePressAnimation(0.985);
  return (
    <AnimatedPressable
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      disabled={disabled}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      style={[style, { transform: [{ scale }] }]}
    >
      {children}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  hudCorner: {
    position: 'absolute',
  },
  hudLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  hudLabelBar: {
    width: 12,
    height: 2,
    borderRadius: 1,
    shadowOpacity: 0.8,
    shadowRadius: 4,
  },
  hudLabelText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.1,
    textTransform: 'uppercase',
  },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingLeft: 3,
    paddingRight: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  livePillText: {
    fontSize: 8,
    fontWeight: '900',
    letterSpacing: 0.9,
  },
  signalBars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
  },
  button: {
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'transparent',
    paddingHorizontal: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    position: 'relative',
  },
  buttonPrimary: {
    borderColor: 'rgba(255, 255, 255, 0.22)',
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 18,
    elevation: 6,
  },
  buttonSecondary: {
    backgroundColor: 'rgba(16, 32, 54, 0.92)',
    borderColor: colors.border,
  },
  buttonGhost: {
    backgroundColor: 'transparent',
    borderColor: 'transparent',
  },
  buttonDanger: {
    backgroundColor: 'rgba(255, 123, 123, 0.12)',
    borderColor: 'rgba(255, 123, 123, 0.4)',
  },
  buttonShine: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: '48%',
  },
  buttonLg: {
    minHeight: 56,
    borderRadius: radius.lg,
  },
  buttonLabel: {
    fontSize: typography.body,
    fontWeight: '800',
    letterSpacing: 0.25,
  },
  buttonLabelLg: {
    fontSize: 16,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    padding: spacing.lg,
    position: 'relative',
    ...shadow.card,
  },
  cardGradient: {
    borderRadius: radius.lg,
  },
  cardAccent: {
    position: 'absolute',
    top: -1,
    alignSelf: 'center',
    width: 132,
    height: 1.5,
    borderRadius: 1,
  },
  statTile: {
    flex: 1,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    padding: spacing.md,
    gap: 3,
    overflow: 'hidden',
    position: 'relative',
    minHeight: 96,
    ...shadow.card,
  },
  statTileCompact: {
    minHeight: 80,
    padding: spacing.sm,
    paddingHorizontal: 9,
  },
  statTileBg: {
    borderRadius: radius.lg,
  },
  statTileRail: {
    position: 'absolute',
    left: 0,
    top: 18,
    bottom: 18,
    width: 2.5,
    borderTopRightRadius: 2,
    borderBottomRightRadius: 2,
  },
  statTileTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  statTileTopCompact: {
    gap: 4,
  },
  statTileLabel: {
    flex: 1,
    color: colors.muted,
    fontSize: 8.5,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  statTileLabelCompact: {
    fontSize: 7.5,
    lineHeight: 10.5,
    letterSpacing: 0.25,
  },
  statTileIcon: {
    width: 24,
    height: 24,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statTileIconCompact: {
    width: 19,
    height: 19,
    borderRadius: 6,
  },
  statTileValue: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  statTileValueCompact: {
    fontSize: 20,
  },
  statTileHint: {
    color: colors.faint,
    fontSize: 10,
    lineHeight: 13,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.full,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  badgeDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  badgeLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  avatar: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  avatarDot: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    borderColor: colors.surface,
  },
  field: {
    gap: 7,
  },
  fieldLabel: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
  },
  inputWrap: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt,
  },
  inputWrapFocused: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceHigh,
    shadowColor: colors.primary,
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 3,
  },
  inputWrapError: {
    borderColor: colors.danger,
  },
  input: {
    flex: 1,
    color: colors.text,
    fontSize: typography.body,
    paddingVertical: 13,
  },
  fieldError: {
    color: colors.danger,
    fontSize: typography.tiny,
  },
  fieldHint: {
    color: colors.faint,
    fontSize: typography.tiny,
    lineHeight: 15,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  chipActive: {
    borderColor: colors.primary,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 4,
  },
  chipLabel: {
    color: colors.muted,
    fontSize: typography.small,
    fontWeight: '700',
  },
  chipLabelActive: {
    color: '#032018',
    fontWeight: '800',
  },
  chipCount: {
    minWidth: 18,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceHigh,
    alignItems: 'center',
  },
  chipCountActive: {
    backgroundColor: 'rgba(3, 32, 24, 0.18)',
  },
  chipCountText: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: '800',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexShrink: 1,
  },
  sectionBar: {
    width: 3,
    height: 16,
    borderRadius: 2,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: typography.heading,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  sectionActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  sectionAction: {
    color: colors.primary,
    fontSize: typography.small,
    fontWeight: '800',
  },
  empty: {
    alignItems: 'center',
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  emptyIcon: {
    width: 58,
    height: 58,
    borderRadius: 20,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: hud.hairline,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: typography.body,
    fontWeight: '700',
  },
  emptyMessage: {
    color: colors.muted,
    fontSize: typography.small,
    textAlign: 'center',
    lineHeight: 19,
    maxWidth: 280,
  },
  metric: {
    flex: 1,
    gap: 2,
  },
  metricTick: {
    width: 16,
    height: 2,
    borderRadius: 1,
    backgroundColor: hud.line,
    marginBottom: 3,
  },
  metricValue: {
    color: colors.text,
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.2,
    fontVariant: ['tabular-nums'],
  },
  metricLabel: {
    color: colors.muted,
    fontSize: 9,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  iconButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderSoft,
    marginVertical: spacing.lg,
  },
});
