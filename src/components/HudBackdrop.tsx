import { LinearGradient } from 'expo-linear-gradient';
import { memo } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { gradients, hud } from '@/theme';

const COLUMNS = [0.12, 0.31, 0.5, 0.69, 0.88];
const ROWS = [0.11, 0.23, 0.35, 0.47, 0.59, 0.71, 0.83, 0.95];

/**
 * Fondo HUD global: degradado azul medianoche, retícula tenue, halos de
 * telemetría y marcos de esquina. Se coloca detrás del contenido de cualquier
 * pantalla. Memoizado para no recalcular la retícula en cada render.
 */
export const HudBackdrop = memo(function HudBackdrop() {
  const { width, height } = useWindowDimensions();

  return (
    <View pointerEvents="none" style={styles.base}>
      <LinearGradient
        colors={gradients.backdrop}
        locations={[0, 0.5, 1]}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      {/* Halos de ambiente */}
      <View style={[styles.halo, styles.haloMint]} />
      <View style={[styles.halo, styles.haloCyan]} />
      <View style={[styles.halo, styles.haloDeep]} />

      {/* Retícula */}
      {COLUMNS.map((position) => (
        <View
          key={`col-${position}`}
          style={[
            styles.gridLine,
            { left: Math.round(width * position), height: Math.max(height, 900) },
          ]}
        />
      ))}
      {ROWS.map((position) => (
        <View
          key={`row-${position}`}
          style={[
            styles.gridLine,
            { top: Math.round(height * position), width, height: StyleSheet.hairlineWidth },
          ]}
        />
      ))}

      {/* Línea superior de señal y marco */}
      <LinearGradient
        colors={[hud.bracketMint, 'rgba(56, 217, 255, 0.45)', 'rgba(56, 217, 255, 0)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.horizon}
      />
      <View style={styles.cornerTopLeft} />
      <View style={styles.cornerTopRight} />
      <View style={styles.cornerBottomLeft} />
      <View style={styles.cornerBottomRight} />
      <LinearGradient
        colors={['rgba(4, 9, 18, 0)', 'rgba(4, 9, 18, 0.55)']}
        style={styles.bottomFade}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  base: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#060D1A',
  },
  halo: {
    position: 'absolute',
    borderRadius: 999,
  },
  haloMint: {
    top: -220,
    left: -160,
    width: 460,
    height: 460,
    backgroundColor: 'rgba(45, 240, 181, 0.07)',
  },
  haloCyan: {
    bottom: -240,
    right: -180,
    width: 520,
    height: 520,
    backgroundColor: 'rgba(56, 217, 255, 0.06)',
  },
  haloDeep: {
    top: '30%',
    left: '25%',
    width: 360,
    height: 360,
    backgroundColor: 'rgba(77, 184, 255, 0.035)',
  },
  gridLine: {
    position: 'absolute',
    top: 0,
    width: StyleSheet.hairlineWidth,
    backgroundColor: hud.grid,
  },
  horizon: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: 2,
  },
  cornerTopLeft: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 46,
    height: 46,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderColor: hud.line,
  },
  cornerTopRight: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 46,
    height: 46,
    borderTopWidth: 1,
    borderRightWidth: 1,
    borderColor: hud.line,
  },
  cornerBottomLeft: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    width: 46,
    height: 46,
    borderBottomWidth: 1,
    borderLeftWidth: 1,
    borderColor: hud.lineSoft,
  },
  cornerBottomRight: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 46,
    height: 46,
    borderBottomWidth: 1,
    borderRightWidth: 1,
    borderColor: hud.lineSoft,
  },
  bottomFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 140,
  },
});
