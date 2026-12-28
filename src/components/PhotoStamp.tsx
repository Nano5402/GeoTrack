import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { formatAccuracy, formatCoords, formatDateTime } from '@/lib/geo';
import { isApproximateAccuracy } from '@/lib/verification';
import { colors, radius, spacing } from '@/theme';

/**
 * Sello de evidencia que se dibuja sobre la foto: fecha/hora, coordenadas
 * exactas y precisión del GPS capturadas al tomar la selfie.
 */
export function PhotoStamp({
  capturedAt,
  latitude,
  longitude,
  accuracyM,
}: {
  capturedAt: string;
  latitude: number;
  longitude: number;
  accuracyM: number | null;
}) {
  const approximate = isApproximateAccuracy(accuracyM);
  const stampColor = approximate ? colors.warning : colors.primary;
  const coordsDecimals =
    approximate && (accuracyM ?? 0) > 500 ? 2 : approximate ? 3 : 5;

  return (
    <View pointerEvents="none" style={styles.stamp}>
      <View style={styles.topRow}>
        <View style={styles.brand}>
          <Ionicons name="navigate" size={13} color={colors.primary} />
          <Text style={styles.brandText}>GEOTRACK · EVIDENCIA</Text>
        </View>
        <View
          style={[
            styles.status,
            {
              backgroundColor: approximate
                ? 'rgba(251, 191, 36, 0.16)'
                : 'rgba(45, 240, 181, 0.16)',
            },
          ]}
        >
          <Ionicons name="location" size={11} color={stampColor} />
          <Text style={[styles.statusText, { color: stampColor }]}>
            {approximate ? 'GPS APROXIMADO' : 'GPS VERIFICADO'}
          </Text>
        </View>
      </View>

      <Text style={styles.coords} numberOfLines={1}>
        {formatCoords(latitude, longitude, coordsDecimals)}
      </Text>
      <View style={styles.bottomRow}>
        <Text style={styles.meta} numberOfLines={1}>
          {formatDateTime(capturedAt)}
        </Text>
        <Text style={styles.meta}>Precisión {formatAccuracy(accuracyM)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stamp: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    gap: 3,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    backgroundColor: 'rgba(4, 10, 20, 0.86)',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255, 255, 255, 0.14)',
    borderBottomLeftRadius: radius.xl,
    borderBottomRightRadius: radius.xl,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: 2,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  brandText: {
    color: colors.primary,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: 'rgba(45, 240, 181, 0.16)',
  },
  statusText: {
    color: colors.primary,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.6,
  },  coords: {
    color: colors.white,
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
    fontVariant: ['tabular-nums'],
  },
  meta: {
    color: 'rgba(226, 232, 240, 0.82)',
    fontSize: 10,
    fontVariant: ['tabular-nums'],
    lineHeight: 14,
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
});
