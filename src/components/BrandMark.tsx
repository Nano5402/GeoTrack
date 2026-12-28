import { Image } from 'expo-image';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors } from '@/theme';

const MARK_SOURCE = require('../../assets/brand/geotrack-mark.png');

/** Isotipo de GeoTrack (pin luminoso + ruta). */
export function BrandMark({
  size = 40,
  style,
}: {
  size?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[{ width: size, height: size }, style]}>
      <Image
        source={MARK_SOURCE}
        style={{ width: size, height: size }}
        contentFit="contain"
      />
    </View>
  );
}

/** Logotipo textual: GEO en blanco + TRACK en verde menta. */
export function BrandWordmark({
  size = 18,
  style,
}: {
  size?: number;
  style?: StyleProp<import('react-native').TextStyle>;
}) {
  return (
    <Text
      style={[
        styles.wordmark,
        { fontSize: size, letterSpacing: size * 0.075 },
        style,
      ]}
      numberOfLines={1}
    >
      GEO<Text style={{ color: colors.primary }}>TRACK</Text>
    </Text>
  );
}

const styles = StyleSheet.create({
  wordmark: {
    color: colors.text,
    fontWeight: '900',
  },
});
