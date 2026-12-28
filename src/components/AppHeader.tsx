import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';

import { BrandMark, BrandWordmark } from '@/components/BrandMark';
import { colors, hud, radius, spacing, typography } from '@/theme';

/** Cabecera HUD para pantallas de trabajador y vistas generales. */
export function AppHeader({
  title,
  subtitle,
  section = 'CAMPO',
  right,
}: {
  title: string;
  subtitle?: string;
  section?: string;
  right?: React.ReactNode;
}) {
  return (
    <View style={styles.root}>
      <View style={styles.topRow}>
        <View style={styles.brandRow}>
          <BrandMark size={22} />
          <BrandWordmark size={12} />
          <View style={styles.divider} />
          <View style={styles.sectionPill}>
            <View style={styles.sectionDot} />
            <Text style={styles.section}>{section}</Text>
          </View>
        </View>
        {right}
      </View>
      <View style={styles.rule}>
        <LinearGradient
          colors={['rgba(45, 240, 181, 0.9)', 'rgba(56, 217, 255, 0.45)', 'rgba(56, 217, 255, 0)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={styles.ruleAccent}
        />
      </View>
      <Text style={styles.title}>{title}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    marginBottom: spacing.xl,
    gap: spacing.xs,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  divider: {
    width: 1,
    height: 11,
    backgroundColor: hud.line,
    marginHorizontal: 1,
  },
  sectionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: radius.full,
    backgroundColor: 'rgba(56, 217, 255, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(56, 217, 255, 0.25)',
  },
  sectionDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.cyan,
  },
  section: {
    color: colors.cyan,
    fontSize: 8,
    fontWeight: '900',
    letterSpacing: 1,
  },
  rule: {
    height: 1,
    backgroundColor: hud.lineSoft,
    marginTop: 4,
  },
  ruleAccent: {
    width: '100%',
    height: 1,
  },
  title: {
    color: colors.text,
    fontSize: typography.hero,
    fontWeight: '800',
    letterSpacing: -0.8,
    marginTop: spacing.xs,
  },
  subtitle: {
    color: colors.muted,
    fontSize: typography.small,
    lineHeight: 19,
    maxWidth: 720,
  },
});
