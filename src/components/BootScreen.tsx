import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';

import { BrandMark, BrandWordmark } from '@/components/BrandMark';
import { HudBackdrop } from '@/components/HudBackdrop';
import { HudCorners, HudLabel } from '@/components/ui';
import { colors, gradients, hud, radius, spacing } from '@/theme';

/**
 * Pantalla de arranque con identidad GeoTrack: logo, halo pulsante y barra de
 * escaneo. Sustituye al spinner plano mientras se restaura la sesión.
 */
export function BootScreen({ label = 'Sincronizando señal' }: { label?: string }) {
  const [pulse] = useState(() => new Animated.Value(0));
  const [sweep] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1500,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ]),
    );
    const sweepLoop = Animated.loop(
      Animated.timing(sweep, {
        toValue: 1,
        duration: 1350,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      }),
    );
    pulseLoop.start();
    sweepLoop.start();
    return () => {
      pulseLoop.stop();
      sweepLoop.stop();
    };
  }, [pulse, sweep]);

  const ringScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1.75] });
  const ringOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] });
  const sweepX = sweep.interpolate({ inputRange: [0, 1], outputRange: [-84, 84] });

  return (
    <View style={styles.root}>
      <HudBackdrop />
      <View style={styles.center}>
        <View style={styles.logoStage}>
          <Animated.View
            style={[
              styles.ring,
              { opacity: ringOpacity, transform: [{ scale: ringScale }] },
            ]}
          />
          <View style={styles.logoFrame}>
            <HudCorners size={12} inset={-8} color={hud.bracketMint} />
            <BrandMark size={88} />
          </View>
        </View>

        <BrandWordmark size={28} style={styles.wordmark} />
        <HudLabel label="GEOTRACK · CAMPO Y CONTROL" color={colors.cyan} />

        <View style={styles.progressTrack}>
          <Animated.View style={{ transform: [{ translateX: sweepX }] }}>
            <LinearGradient
              colors={['rgba(45,240,181,0)', gradients.mint[1], 'rgba(56,217,255,0)']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.progressBar}
            />
          </Animated.View>
        </View>
        <Text style={styles.label}>{label}…</Text>
      </View>
      <Text style={styles.footer}>GPS · EVIDENCIA · RECORRIDO DIARIO</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  center: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  logoStage: {
    width: 148,
    height: 148,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  ring: {
    position: 'absolute',
    width: 132,
    height: 132,
    borderRadius: 66,
    borderWidth: 1.5,
    borderColor: colors.primary,
  },
  logoFrame: {
    width: 124,
    height: 124,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8, 20, 38, 0.82)',
    borderWidth: 1,
    borderColor: hud.line,
    shadowColor: colors.primary,
    shadowOpacity: 0.35,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 0 },
    elevation: 10,
  },
  wordmark: {
    fontSize: 28,
    marginTop: spacing.xs,
  },
  progressTrack: {
    width: 168,
    height: 3,
    borderRadius: radius.full,
    backgroundColor: 'rgba(125, 211, 252, 0.12)',
    overflow: 'hidden',
    marginTop: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressBar: {
    width: 84,
    height: 3,
    borderRadius: radius.full,
  },
  label: {
    color: colors.muted,
    fontSize: 12,
    letterSpacing: 0.3,
    marginTop: spacing.sm,
  },
  footer: {
    position: 'absolute',
    bottom: 42,
    color: colors.faint,
    fontSize: 8.5,
    fontWeight: '800',
    letterSpacing: 2,
  },
});
