import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandMark } from '@/components/BrandMark';
import { HudBackdrop } from '@/components/HudBackdrop';
import { Button, Card, Field, HudCorners, HudLabel, type IconName } from '@/components/ui';
import { useApp } from '@/hooks/useApp';
import { isPreProduction } from '@/lib/env';
import { colors, hud, radius, shadow, spacing, typography } from '@/theme';

const FEATURES: { icon: IconName; title: string; description: string }[] = [
  {
    icon: 'navigate-outline',
    title: 'GPS de precisión',
    description: 'Coordenadas exactas, precisión y hora en cada evidencia.',
  },
  {
    icon: 'camera-outline',
    title: 'Foto verificada en vivo',
    description: 'Cámara integrada con sello de ubicación, sin subir desde galería.',
  },
  {
    icon: 'git-commit-outline',
    title: 'Recorrido diario',
    description:
      'Rastreo en segundo plano de 7:30 a. m. a 4:45 p. m. con un mapa por trabajador y día.',
  },
];

export default function LoginScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const { profile, signIn, enterDemo, actionLoading, isSupabaseConfigured } = useApp();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (profile) return <Redirect href="/(tabs)" />;

  const handleSignIn = async () => {
    setError(null);
    if (!identifier.trim() || !password) {
      setError('Escribe tu usuario y contraseña para continuar.');
      return;
    }
    try {
      await signIn(identifier, password);
    } catch (signInError) {
      setError(
        signInError instanceof Error
          ? signInError.message
          : 'No se pudo iniciar sesión. Inténtalo de nuevo.',
      );
    }
  };

  const handleDemo = async () => {
    setError(null);
    try {
      await enterDemo();
    } catch (demoError) {
      setError(
        demoError instanceof Error
          ? demoError.message
          : 'No se pudo abrir el modo demo.',
      );
    }
  };

  const authCard = (
    <View style={styles.cardShell}>
      <LinearGradient
        colors={['rgba(19, 39, 64, 0.97)', 'rgba(7, 17, 32, 0.99)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[StyleSheet.absoluteFill, styles.cardFill]}
      />
      <LinearGradient
        colors={['rgba(56, 217, 255, 0)', 'rgba(56, 217, 255, 0.65)', 'rgba(45, 240, 181, 0.5)', 'rgba(45, 240, 181, 0)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.cardTopLine}
      />
      <HudCorners size={13} inset={8} color={hud.line} />

      <View style={styles.cardHeader}>
        <View style={styles.cardHeaderText}>
          <HudLabel label="ACCESO SEGURO" color={colors.cyan} />
          <Text style={styles.cardTitle}>Inicia sesión</Text>
          <Text style={styles.cardSubtitle}>
            Usa la cuenta que te proporcionó tu organización.
          </Text>
        </View>
        <View style={styles.lockBadge}>
          <Ionicons name="shield-checkmark-outline" size={20} color={colors.cyan} />
        </View>
      </View>

      <View style={styles.form}>
        <Field
          label="Usuario"
          placeholder="ej. santiago.calvete"
          icon="person-outline"
          value={identifier}
          onChangeText={setIdentifier}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="default"
          autoComplete="username"
          textContentType="username"
          returnKeyType="next"
          hint="Tu usuario corto, sin correo electrónico (puedes escribir ñ y tildes)."
        />
        <Field
          label="Contraseña"
          placeholder="Tu contraseña"
          icon="lock-closed-outline"
          value={password}
          onChangeText={setPassword}
          secureTextEntry={!showPassword}
          autoCapitalize="none"
          autoComplete="password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={handleSignIn}
          right={
            <Pressable
              onPress={() => setShowPassword((current) => !current)}
              hitSlop={10}
              accessibilityRole="button"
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

        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle" size={17} color={colors.danger} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        <Button
          label="Entrar"
          icon="arrow-forward"
          size="lg"
          loading={actionLoading}
          onPress={handleSignIn}
        />
      </View>

      {!isSupabaseConfigured ? (
        <>
          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>o</Text>
            <View style={styles.dividerLine} />
          </View>

          <Button
            label="Explorar demo sin cuenta"
            icon="play-circle-outline"
            variant="secondary"
            size="lg"
            disabled={actionLoading}
            onPress={handleDemo}
          />
        </>
      ) : null}

      {!isSupabaseConfigured ? (
        <View style={styles.configNote}>
          <Ionicons name="information-circle-outline" size={16} color={colors.info} />
          <Text style={styles.configText}>
            Aún no conectas Supabase. El modo demo funciona sin backend; añade tus
            claves en .env.local para usar cuentas reales.
          </Text>
        </View>
      ) : null}

      {isPreProduction ? (
        <View style={[styles.configNote, { backgroundColor: colors.warningSoft }]}>
          <Ionicons name="flask-outline" size={16} color={colors.warning} />
          <Text style={[styles.configText, { color: colors.warning }]}>
            Entorno de pruebas: los datos y las fotos no son de producción.
          </Text>
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={styles.root}>
      <HudBackdrop />
      <View style={styles.glowTop} />
      <View style={styles.glowBottom} />
      <View style={styles.glowCenter} />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.content,
            wide && styles.contentWide,
            {
              paddingTop: insets.top + spacing.xl,
              paddingBottom: insets.bottom + spacing.xxl,
            },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {wide ? (
            <View style={styles.columns}>
              <View style={styles.brandWide}>
                <View style={styles.heroRowWide}>
                  <View style={styles.logoFrameWide}>
                    <View style={styles.logoGlowWide} />
                    <BrandMark size={116} />
                    <HudCorners size={16} inset={-10} color={hud.bracketMint} />
                  </View>
                  <View style={styles.heroText}>
                    <HudLabel label="CONTROL DE RUTAS · CAMPO" />
                    <Text style={styles.titleWide}>
                      Geo<Text style={{ color: colors.primary }}>Track</Text>
                    </Text>
                    <Text style={styles.taglineWide}>
                      Verificación de ubicación y evidencia fotográfica para equipos
                      en campo.
                    </Text>
                  </View>
                </View>

                <View style={styles.telemetryRow}>
                  {['GPS EN VIVO', 'FOTO VERIFICADA', 'RECORRIDO DIARIO'].map((item) => (
                    <View key={item} style={styles.telemetryPill}>
                      <View style={styles.telemetryDot} />
                      <Text style={styles.telemetryText}>{item}</Text>
                    </View>
                  ))}
                </View>

                <Card style={styles.featureCard}>
                  {FEATURES.map((feature, index) => (
                    <View
                      key={feature.title}
                      style={[
                        styles.featureRow,
                        index > 0 && styles.featureRowDivider,
                      ]}
                    >
                      <View style={styles.featureIcon}>
                        <Ionicons name={feature.icon} size={18} color={colors.primary} />
                      </View>
                      <View style={styles.flex}>
                        <Text style={styles.featureTitle}>{feature.title}</Text>
                        <Text style={styles.featureDescription}>
                          {feature.description}
                        </Text>
                      </View>
                    </View>
                  ))}
                </Card>

                <Text style={styles.footerLeft}>
                  Las cuentas las crea tu supervisor. GeoTrack comparte tu ubicación al
                  enviar evidencias y durante el recorrido diario (7:30 a. m. a 4:45 p. m.).
                </Text>
              </View>

              <View style={styles.formPane}>{authCard}</View>
            </View>
          ) : (
            <>
              <View style={styles.brand}>
                <View style={styles.heroRow}>
                  <View style={styles.logoFrame}>
                    <View style={styles.logoGlow} />
                    <BrandMark size={70} />
                    <HudCorners size={12} inset={-7} color={hud.bracketMint} />
                  </View>
                  <View style={styles.heroText}>
                    <HudLabel label="CONTROL DE RUTAS · CAMPO" />
                    <Text style={styles.title}>
                      Geo<Text style={{ color: colors.primary }}>Track</Text>
                    </Text>
                    <Text style={styles.tagline}>
                      Verificación de ubicación y evidencia fotográfica para equipos en
                      campo.
                    </Text>
                  </View>
                </View>

                <View style={styles.telemetryRow}>
                  {['GPS EN VIVO', 'FOTO VERIFICADA', 'RECORRIDO DIARIO'].map((item) => (
                    <View key={item} style={styles.telemetryPill}>
                      <View style={styles.telemetryDot} />
                      <Text style={styles.telemetryText}>{item}</Text>
                    </View>
                  ))}
                </View>
              </View>

              {authCard}

              <Text style={styles.footer}>
                Las cuentas las crea tu supervisor. GeoTrack comparte tu ubicación al
                enviar evidencias y durante el recorrido diario (7:30 a. m. a 4:45 p. m.).
              </Text>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
    overflow: 'hidden',
  },
  flex: {
    flex: 1,
  },
  glowTop: {
    position: 'absolute',
    top: -180,
    right: -140,
    width: 420,
    height: 420,
    borderRadius: 210,
    backgroundColor: 'rgba(45, 240, 181, 0.09)',
  },
  glowBottom: {
    position: 'absolute',
    bottom: -200,
    left: -160,
    width: 460,
    height: 460,
    borderRadius: 230,
    backgroundColor: 'rgba(56, 217, 255, 0.08)',
  },
  glowCenter: {
    position: 'absolute',
    top: '32%',
    left: '38%',
    width: 300,
    height: 300,
    borderRadius: 150,
    backgroundColor: 'rgba(77, 184, 255, 0.035)',
  },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    paddingHorizontal: spacing.xl,
    gap: spacing.xxl,
    justifyContent: 'center',
  },
  contentWide: {
    maxWidth: 1080,
    paddingHorizontal: spacing.xxl,
    gap: 0,
  },
  columns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxxl,
  },
  brand: {
    gap: spacing.lg,
    paddingTop: spacing.md,
  },
  brandWide: {
    flex: 1,
    gap: spacing.xl,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  heroRowWide: {
    gap: spacing.xl,
    alignItems: 'center',
  },
  logoFrame: {
    width: 88,
    height: 88,
    borderRadius: radius.xl,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8, 20, 38, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(56, 217, 255, 0.26)',
  },
  logoFrameWide: {
    width: 168,
    height: 168,
    borderRadius: 46,
    backgroundColor: 'rgba(8, 20, 38, 0.82)',
    borderColor: 'rgba(56, 217, 255, 0.3)',
    ...shadow.floating,
  },
  logoGlow: {
    position: 'absolute',
    width: 108,
    height: 108,
    borderRadius: 54,
    backgroundColor: 'rgba(45, 240, 181, 0.12)',
  },
  logoGlowWide: {
    position: 'absolute',
    width: 190,
    height: 190,
    borderRadius: 95,
    backgroundColor: 'rgba(45, 240, 181, 0.12)',
  },
  heroText: {
    flex: 1,
    gap: 5,
  },
  telemetryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  telemetryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: 'rgba(11, 22, 40, 0.8)',
    borderWidth: 1,
    borderColor: hud.lineSoft,
  },
  telemetryDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.primary,
  },
  telemetryText: {
    color: colors.textSoft,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  title: {
    color: colors.text,
    fontSize: 34,
    fontWeight: '900',
    letterSpacing: -1.1,
  },
  titleWide: {
    color: colors.text,
    fontSize: 54,
    fontWeight: '900',
    letterSpacing: -2,
    lineHeight: 58,
  },
  tagline: {
    color: colors.muted,
    fontSize: typography.small,
    lineHeight: 18,
  },
  taglineWide: {
    color: colors.muted,
    fontSize: 15,
    lineHeight: 22,
    maxWidth: 430,
  },
  featureCard: {
    gap: 0,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.lg,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  featureRowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: hud.hairline,
  },
  featureIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: 'rgba(45, 240, 181, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: -0.1,
  },
  featureDescription: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  formPane: {
    width: 432,
    flexShrink: 0,
  },
  cardShell: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: hud.line,
    padding: spacing.xl,
    gap: spacing.md,
    position: 'relative',
    overflow: 'hidden',
    ...shadow.floating,
  },
  cardFill: {
    borderRadius: radius.xl,
  },
  cardTopLine: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    marginTop: spacing.xs,
  },
  cardHeaderText: {
    flex: 1,
    gap: spacing.xs,
  },
  lockBadge: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(56, 217, 255, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(56, 217, 255, 0.3)',
  },
  cardTitle: {
    color: colors.text,
    fontSize: typography.title,
    fontWeight: '800',
    letterSpacing: -0.5,
    marginTop: 2,
  },
  cardSubtitle: {
    color: colors.muted,
    fontSize: typography.small,
    lineHeight: 19,
  },
  form: {
    gap: spacing.lg,
    marginTop: spacing.xs,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: 'rgba(255, 123, 123, 0.28)',
  },
  errorText: {
    flex: 1,
    color: colors.danger,
    fontSize: typography.small,
    lineHeight: 18,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginVertical: spacing.xs,
  },
  dividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  dividerText: {
    color: colors.faint,
    fontSize: typography.tiny,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  configNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.infoSoft,
  },
  configText: {
    flex: 1,
    color: colors.textSoft,
    fontSize: typography.tiny,
    lineHeight: 16,
  },
  footer: {
    color: colors.faint,
    fontSize: typography.tiny,
    lineHeight: 16,
    textAlign: 'center',
    paddingHorizontal: spacing.lg,
  },
  footerLeft: {
    color: colors.faint,
    fontSize: typography.tiny,
    lineHeight: 17,
    maxWidth: 460,
  },
});
