import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';

import { formatAccuracy, formatCoords, formatTime } from '@/lib/geo';
import type { Checkin } from '@/lib/types';
import { colors, hud, radius, spacing, typography } from '@/theme';
import { Badge, PhotoThumb, PressableScale } from './ui';

export function CheckinRow({
  checkin,
  onPress,
}: {
  checkin: Checkin;
  onPress: () => void;
}) {
  const photo = checkin.photoUrl ?? checkin.photoPath;
  const approximate = checkin.accuracyM === null || checkin.accuracyM > 50;

  return (
    <PressableScale
      onPress={onPress}
      accessibilityLabel="Ver detalle del envío"
      style={styles.row}
    >
      <View style={styles.photoWrap}>
        <PhotoThumb uri={photo} size={58} radiusValue={16} />
      </View>
      <View style={styles.content}>
        <Text style={styles.coords} numberOfLines={1}>
          {formatCoords(checkin.latitude, checkin.longitude, 5)}
        </Text>
        <Text style={styles.meta}>
          {formatTime(checkin.createdAt)} · Precisión {formatAccuracy(checkin.accuracyM)}
        </Text>
        <View style={styles.badges}>
          {checkin.source === 'request' ? (
            <Badge label="Solicitud" tone="info" icon="camera-outline" />
          ) : (
            <Badge label="Envío manual" tone="neutral" icon="location-outline" />
          )}
          {approximate ? <Badge label="GPS aprox." tone="warning" /> : null}
        </View>
      </View>
      <View style={styles.arrow}>
        <Ionicons name="chevron-forward" size={16} color={colors.cyan} />
      </View>
    </PressableScale>
  );
}

export function CheckinPhoto({ uri, height = 240 }: { uri: string; height?: number }) {
  return (
    <View style={[styles.photo, { height }]}>
      <Image
        source={{ uri }}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        transition={200}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  photoWrap: {
    borderRadius: 17,
    borderWidth: 1,
    borderColor: hud.line,
    padding: 1,
    backgroundColor: 'rgba(6, 15, 30, 0.6)',
  },
  content: {
    flex: 1,
    gap: 4,
  },
  coords: {
    color: colors.text,
    fontSize: typography.body,
    fontWeight: '800',
    letterSpacing: -0.2,
    fontVariant: ['tabular-nums'],
  },
  meta: {
    color: colors.muted,
    fontSize: typography.tiny,
    fontVariant: ['tabular-nums'],
  },
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  arrow: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(56, 217, 255, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(56, 217, 255, 0.24)',
  },
  photo: {
    width: '100%',
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.surfaceAlt,
  },
});
