import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';

import { BrandMark, BrandWordmark } from '@/components/BrandMark';
import { IconButton, LivePill } from '@/components/ui';
import { colors, hud, spacing, typography } from '@/theme';

export function AdminHeader({
  title,
  subtitle,
  onRefresh,
  right,
}: {
  title: string;
  subtitle?: string;
  onRefresh?: () => void;
  right?: React.ReactNode;
}) {
  return (
    <View style={styles.root}>
      <View style={styles.brandBar}>
        <View style={styles.brandRow}>
          <BrandMark size={26} />
          <BrandWordmark size={13} />
          <View style={styles.brandDivider} />
          <Ionicons name="shield-checkmark" size={12} color={colors.cyan} />
          <Text style={styles.eyebrowText}>PANEL DE CONTROL</Text>
        </View>
        <LivePill label="EN LÍNEA" tone="cyan" />
      </View>

      <View style={styles.rule}>
        <LinearGradient
          colors={[colors.cyan, 'rgba(56, 217, 255, 0.35)', 'rgba(56, 217, 255, 0)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={styles.ruleAccent}
        />
      </View>

      <View style={styles.row}>
        <View style={styles.titleBlock}>
          <Text style={styles.title}>{title}</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
        {right ??
          (onRefresh ? (
            <IconButton
              icon="refresh-outline"
              onPress={onRefresh}
              accessibilityLabel="Actualizar"
              background={colors.surfaceAlt}
              tone={colors.cyan}
              size={42}
            />
          ) : null)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  brandBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  brandDivider: {
    width: 1,
    height: 12,
    backgroundColor: hud.line,
    marginHorizontal: 2,
  },
  eyebrowText: {
    color: colors.cyan,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1,
  },
  rule: {
    height: 1,
    backgroundColor: hud.lineSoft,
    marginTop: 2,
    marginBottom: spacing.xs,
  },
  ruleAccent: {
    width: '100%',
    height: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  titleBlock: {
    flex: 1,
    gap: 4,
  },
  title: {
    color: colors.text,
    fontSize: typography.hero,
    fontWeight: '800',
    letterSpacing: -0.9,
  },
  subtitle: {
    color: colors.muted,
    fontSize: typography.small,
    lineHeight: 19,
    maxWidth: 720,
  },
});
