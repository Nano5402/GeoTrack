import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Image } from 'expo-image';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ViewShot, { type ViewShotRef } from 'react-native-view-shot';

import { HudBackdrop } from '@/components/HudBackdrop';
import { MapPreview } from '@/components/MapPreview';
import { PhotoStamp } from '@/components/PhotoStamp';
import {
  Badge,
  Button,
  Card,
  Field,
  HudCorners,
  HudLabel,
  IconButton,
  Metric,
} from '@/components/ui';
import { useApp } from '@/hooks/useApp';
import {
  useLocationSnapshot,
  type LocationSnapshot,
} from '@/hooks/useLocationSnapshot';
import { hapticSuccess, hapticTap } from '@/lib/feedback';
import { formatAccuracy, formatCoords, formatTime } from '@/lib/geo';
import { deleteTempCacheFile, optimizeCheckinPhoto } from '@/lib/images';
import { MAX_ACCURACY_M, MAX_CAPTURE_AGE_MS } from '@/lib/verification';
import { colors, hud, radius, spacing, typography } from '@/theme';

type Step = 0 | 1 | 2 | 3;

export default function CheckinScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ requestId?: string }>();
  const requestId =
    typeof params.requestId === 'string' ? params.requestId : undefined;

  const { booting, mode, profile, requests, submitCheckin } = useApp();

  const isDemo = mode === 'demo';
  const request = requests.find((item) => item.id === requestId) ?? null;

  const { snapshot, refresh: refreshLocation } = useLocationSnapshot(isDemo);
  const [permission, requestPermission] = useCameraPermissions();

  const [step, setStep] = useState<Step>(0);
  const [photo, setPhoto] = useState<string | null>(null);
  const [watermarkedPhoto, setWatermarkedPhoto] = useState<string | null>(null);
  const [previewLoaded, setPreviewLoaded] = useState(false);
  const [burning, setBurning] = useState(false);
  const [photoTakenAt, setPhotoTakenAt] = useState<string | null>(null);
  const [queuedOffline, setQueuedOffline] = useState(false);
  const [facing, setFacing] = useState<'front' | 'back'>('front');
  const [note, setNote] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const cameraRef = useRef<CameraView>(null);
  const previewRef = useRef<ViewShotRef>(null);
  const [successScale] = useState(() => new Animated.Value(0.55));
  const [successOpacity] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (step !== 3) return;
    hapticSuccess();
    Animated.parallel([
      Animated.spring(successScale, {
        toValue: 1,
        friction: 5,
        tension: 90,
        useNativeDriver: true,
      }),
      Animated.timing(successOpacity, {
        toValue: 1,
        duration: 220,
        useNativeDriver: true,
      }),
    ]).start();
  }, [step, successOpacity, successScale]);

  const close = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  };

  /**
   * Guarda la foto solo si en ese instante podemos medir una ubicación real.
   * Así la evidencia y la posición quedan ligadas al mismo momento.
   */
  const applyPhotoWithLocation = async (uri: string): Promise<boolean> => {
    const hasFreshReady =
      snapshot.status === 'ready' &&
      !snapshot.approximate &&
      Date.now() - new Date(snapshot.capturedAt).getTime() <= 18_000;
    const fresh = hasFreshReady ? snapshot : await refreshLocation({ quick: true });
    if (fresh.status !== 'ready') {
      deleteTempCacheFile(uri);
      setCaptureError(locationFailureMessage(fresh));
      return false;
    }
    setCaptureError(null);
    setSubmitError(null);
    setPhoto(uri);
    setWatermarkedPhoto(null);
    setPreviewLoaded(false);
    setQueuedOffline(false);
    setPhotoTakenAt(new Date().toISOString());
    return true;
  };

  /**
   * Incrusta el sello de evidencia (hora, coordenadas y precisión) dentro del
   * JPEG capturando la vista compuesta de la foto + sello. Si la captura
   * fallara, se conserva la foto original para no bloquear el envío.
   */
  const burnWatermark = async (): Promise<string> => {
    if (watermarkedPhoto) return watermarkedPhoto;
    if (!photo) return '';
    try {
      const captured = await previewRef.current?.capture();
      if (captured) {
        if (captured !== photo) {
          deleteTempCacheFile(photo);
        }
        setWatermarkedPhoto(captured);
        return captured;
      }
    } catch (error) {
      console.warn('No se pudo incrustar el sello en la foto:', error);
    }
    return photo;
  };

  const continueToReview = async () => {
    if (!photo || burning) return;
    setBurning(true);
    setSubmitError(null);
    try {
      await burnWatermark();
      setStep(2);
    } finally {
      setBurning(false);
    }
  };

  const takePicture = async () => {
    if (!cameraRef.current || capturing) return;
    hapticTap();
    setCapturing(true);
    setCaptureError(null);
    try {
      const result = await cameraRef.current.takePictureAsync({
        quality: 0.8,
        skipProcessing: false,
      });
      if (!result?.uri) throw new Error('La cámara no devolvió una imagen.');
      const optimized = await optimizeCheckinPhoto(result.uri);
      await applyPhotoWithLocation(optimized);
    } catch (error) {
      Alert.alert(
        'No se pudo tomar la foto',
        error instanceof Error ? error.message : 'Inténtalo de nuevo.',
      );
    } finally {
      setCapturing(false);
    }
  };

  const flipCamera = () => {
    if (capturing) return;
    hapticTap();
    setCameraReady(false);
    setFacing((current) => (current === 'front' ? 'back' : 'front'));
  };

  const submit = async () => {
    if (snapshot.status !== 'ready' || !photo || !photoTakenAt) return;

    const ageMs = Date.now() - new Date(photoTakenAt).getTime();
    if (ageMs > MAX_CAPTURE_AGE_MS) {
      setSubmitError(
        'Pasó demasiado tiempo desde que tomaste la foto. Vuelve a tomarla para confirmar tu ubicación actual.',
      );
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await submitCheckin({
        latitude: snapshot.latitude,
        longitude: snapshot.longitude,
        accuracyM: snapshot.accuracyM,
        photoUri: watermarkedPhoto ?? photo,
        photoWatermarked: Boolean(watermarkedPhoto),
        note: note.trim() || undefined,
        source: requestId ? 'request' : 'manual',
        requestId,
        locationCapturedAt: snapshot.capturedAt,
        locationMocked: snapshot.mocked,
      });
      setQueuedOffline(result.queued);
      setStep(3);
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : 'No se pudo guardar el envío.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const titles = [
    {
      title: 'Confirma tu ubicación',
      subtitle: 'Capturamos las coordenadas exactas donde estás ahora mismo.',
    },
    {
      title: 'Toma una foto',
      subtitle:
        'Elige la cámara frontal o gira a la principal. La foto se toma en el momento y queda ligada a tu ubicación.',
    },
    {
      title: 'Revisa y envía',
      subtitle: 'Así quedará registrado tu envío.',
    },
  ];

  const current = titles[Math.min(step, 2)];

  if (!booting && !profile) return <Redirect href="/login" />;
  if (!booting && profile?.role === 'supervisor') return <Redirect href="/(tabs)" />;

  return (
    <View style={styles.root}>
      <HudBackdrop />
      <View style={[styles.topBar, { paddingTop: insets.top + spacing.sm }]}>
        <IconButton
          icon="close"
          onPress={close}
          accessibilityLabel="Cerrar"
          background={colors.surfaceAlt}
          tone={colors.muted}
          size={38}
        />
        <View style={styles.flex}>
          <Text style={styles.topTitle}>Enviar ubicación</Text>
          <Text style={styles.topSubtitle} numberOfLines={1}>
            {snapshot.status === 'ready'
              ? formatCoords(
                  snapshot.latitude,
                  snapshot.longitude,
                  snapshot.approximate ? 3 : 5,
                )
              : 'Captura de ubicación'}
          </Text>
        </View>
        <View style={styles.stepPill}>
          <Text style={styles.stepPillText}>
            {step === 3 ? 'Completado' : `Paso ${step + 1} de 3`}
          </Text>
        </View>
      </View>

      <View style={styles.progressRow}>
        {[0, 1, 2].map((index) => (
          <View
            key={index}
            style={[
              styles.progressSegment,
              {
                backgroundColor:
                  step >= index ? colors.primary : colors.surfaceHigh,
                shadowColor: colors.primary,
                shadowOpacity: step >= index ? 0.65 : 0,
                shadowRadius: 6,
              },
            ]}
          />
        ))}
      </View>

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + spacing.xxl },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {step < 3 ? (
          <View style={styles.stepHeader}>
            <HudLabel
              label={
                step === 0
                  ? 'Paso 01 · Ubicación'
                  : step === 1
                    ? 'Paso 02 · Evidencia fotográfica'
                    : 'Paso 03 · Revisión final'
              }
              color={colors.cyan}
            />
            <Text style={styles.stepTitle}>{current.title}</Text>
            <Text style={styles.stepSubtitle}>{current.subtitle}</Text>
          </View>
        ) : null}

        {request && step < 3 ? (
          <View style={styles.requestBanner}>
            <Ionicons name="camera" size={18} color={colors.warning} />
            <View style={styles.flex}>
              <Text style={styles.requestTitle}>Verificación solicitada</Text>
              <Text style={styles.requestText}>
                {request.note ?? 'Tu supervisor solicita una foto de verificación.'}
              </Text>
            </View>
          </View>
        ) : null}

        {step === 0 ? (
          <>
            <Card style={styles.locationCard}>
              {snapshot.status === 'loading' ? (
                <View style={styles.stateBlock}>
                  <View style={styles.stateIconNeutral}>
                    <ActivityIndicator color={colors.primary} />
                  </View>
                  <Text style={styles.stateTitle}>Obteniendo tu ubicación…</Text>
                  <Text style={styles.stateText}>
                    Esto puede tardar unos segundos si estás dentro de un edificio.
                  </Text>
                </View>
              ) : null}

              {snapshot.status === 'ready' ? (
                <>
                  <View style={styles.stateBlock}>
                    <View
                      style={[
                        styles.stateIcon,
                        {
                          backgroundColor: snapshot.approximate
                            ? colors.warningSoft
                            : colors.primarySoft,
                        },
                      ]}
                    >
                      <Ionicons
                        name={snapshot.approximate ? 'location-outline' : 'location'}
                        size={30}
                        color={snapshot.approximate ? colors.warning : colors.primary}
                      />
                    </View>
                    <Text style={styles.stateTitle}>
                      {snapshot.approximate
                        ? 'Ubicación aproximada'
                        : 'Ubicación lista'}
                    </Text>
                    <Text style={styles.stateText}>
                      {snapshot.approximate
                        ? 'No hay señal GPS precisa en este momento. Enviaremos una ubicación aproximada, redondeada y con su precisión real, para que puedas continuar.'
                        : 'Estas son tus coordenadas exactas. Las mediremos de nuevo justo al tomar la foto.'}
                    </Text>
                  </View>

                  <MapPreview
                    location={{
                      latitude: snapshot.latitude,
                      longitude: snapshot.longitude,
                    }}
                    label="Tu ubicación"
                    height={170}
                  />

                  <View style={styles.metricsRow}>
                    <Metric label="Latitud" value={snapshot.latitude.toFixed(5)} />
                    <Metric label="Longitud" value={snapshot.longitude.toFixed(5)} />
                    <Metric
                      label="Precisión"
                      value={formatAccuracy(snapshot.accuracyM)}
                      tone={snapshot.approximate ? colors.warning : colors.primary}
                    />
                  </View>

                  {snapshot.simulated ? (
                    <View style={styles.inlineNote}>
                      <Ionicons name="flask-outline" size={13} color={colors.info} />
                      <Text style={styles.inlineNoteText}>
                        Ubicación simulada para la demo.
                      </Text>
                    </View>
                  ) : null}

                  <Pressable
                    onPress={() => void refreshLocation()}
                    style={styles.refreshRow}
                  >
                    <Ionicons name="refresh" size={14} color={colors.info} />
                    <Text style={styles.refreshText}>Actualizar ubicación</Text>
                  </Pressable>
                </>
              ) : null}

              {snapshot.status === 'denied' ? (
                <View style={styles.stateBlock}>
                  <View style={[styles.stateIcon, { backgroundColor: colors.warningSoft }]}>
                    <Ionicons name="location-outline" size={30} color={colors.warning} />
                  </View>
                  <Text style={styles.stateTitle}>Ubicación desactivada</Text>
                  <Text style={styles.stateText}>
                    Activa el permiso de ubicación para poder capturar tus coordenadas
                    exactas al tomar la foto.
                  </Text>
                  <View style={styles.noticeActions}>
                    {snapshot.canAskAgain !== false ? (
                      <Button
                        label="Permitir"
                        onPress={() => void requestLocationPermission(refreshLocation)}
                        style={styles.smallButton}
                      />
                    ) : null}
                    <Button
                      label="Abrir ajustes"
                      variant={snapshot.canAskAgain === false ? 'primary' : 'ghost'}
                      onPress={() => void Linking.openSettings()}
                      style={styles.smallButton}
                    />
                  </View>
                </View>
              ) : null}

              {snapshot.status === 'mocked' ? (
                <View style={styles.stateBlock}>
                  <View style={[styles.stateIcon, { backgroundColor: colors.dangerSoft }]}>
                    <Ionicons name="navigate" size={30} color={colors.danger} />
                  </View>
                  <Text style={styles.stateTitle}>Ubicación simulada</Text>
                  <Text style={styles.stateText}>
                    El teléfono reporta una ubicación falsa. Desactiva las apps de GPS
                    simulado o la ubicación simulada del modo desarrollador y vuelve a
                    intentarlo.
                  </Text>
                  <Button
                    label="Reintentar"
                    variant="secondary"
                    onPress={() => void refreshLocation()}
                    style={styles.smallButton}
                  />
                </View>
              ) : null}

              {snapshot.status === 'error' ? (
                <View style={styles.stateBlock}>
                  <View style={[styles.stateIcon, { backgroundColor: colors.warningSoft }]}>
                    <Ionicons name="alert-circle-outline" size={30} color={colors.warning} />
                  </View>
                  <Text style={styles.stateTitle}>No pudimos ubicarte</Text>
                  <Text style={styles.stateText}>{snapshot.message}</Text>
                  <Button
                    label="Reintentar"
                    variant="secondary"
                    onPress={() => void refreshLocation()}
                    style={styles.smallButton}
                  />
                </View>
              ) : null}
            </Card>

            <Button
              label="Continuar"
              icon="arrow-forward"
              size="lg"
              disabled={snapshot.status !== 'ready'}
              onPress={() => setStep(1)}
            />
            {snapshot.status !== 'ready' ? (
              <Text style={styles.footerHint}>
                Necesitamos tu ubicación para continuar.
              </Text>
            ) : (
              <Text style={styles.footerHint}>
                Después tomaremos la foto de verificación.
              </Text>
            )}
          </>
        ) : null}

        {step === 1 ? (
          <>
            {captureError ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={16} color={colors.danger} />
                <View style={styles.flex}>
                  <Text style={styles.errorText}>{captureError}</Text>
                  <Pressable onPress={() => setStep(0)} hitSlop={8}>
                    <Text style={styles.errorAction}>Revisar ubicación</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {!permission ? (
              <Card style={styles.cameraFallback}>
                <ActivityIndicator color={colors.primary} />
                <Text style={styles.stateText}>Preparando la cámara…</Text>
              </Card>
            ) : null}

            {permission && !permission.granted ? (
              <Card style={styles.cameraFallback}>
                <View style={[styles.stateIcon, { backgroundColor: colors.warningSoft }]}>
                  <Ionicons name="camera-outline" size={30} color={colors.warning} />
                </View>
                <Text style={styles.stateTitle}>Cámara no autorizada</Text>
                <Text style={styles.stateText}>
                  Necesitamos la cámara para la selfie de verificación.
                </Text>
                <Button
                  label="Permitir cámara"
                  icon="camera-outline"
                  onPress={() => void requestPermission()}
                  style={styles.smallButtonWide}
                />
                {!permission.canAskAgain ? (
                  <Button
                    label="Abrir ajustes"
                    variant="ghost"
                    onPress={() => void Linking.openSettings()}
                    style={styles.smallButtonWide}
                  />
                ) : null}
              </Card>
            ) : null}

            {permission?.granted && !photo ? (
              <>
                <View style={styles.cameraShell}>
                  <CameraView
                    key={facing}
                    ref={cameraRef}
                    style={StyleSheet.absoluteFill}
                    facing={facing}
                    mirror={facing === 'front'}
                    onCameraReady={() => setCameraReady(true)}
                  />
                  <HudCorners size={16} inset={10} color={hud.bracketMint} />
                  <View pointerEvents="none" style={styles.cameraOverlay}>
                    {snapshot.status === 'ready' ? (
                      <View style={[styles.cameraGps, styles.cameraGpsOk]}>
                        <Ionicons name="location" size={12} color={colors.primary} />
                        <Text style={[styles.cameraGpsText, { color: colors.primary }]}>
                          GPS {snapshot.approximate ? 'aprox. ' : ''}
                          {formatAccuracy(snapshot.accuracyM)} ·{' '}
                          {snapshot.latitude.toFixed(4)}, {snapshot.longitude.toFixed(4)}
                        </Text>
                      </View>
                    ) : null}
                    {facing === 'front' ? <View style={styles.faceFrame} /> : null}
                    <View style={styles.cameraHint}>
                      <Ionicons
                        name={facing === 'front' ? 'person-outline' : 'camera-outline'}
                        size={14}
                        color={colors.white}
                      />
                      <Text style={styles.cameraHintText}>
                        {facing === 'front'
                          ? 'Centra tu rostro y deja ver el entorno'
                          : 'Enfoca el lugar o la evidencia que quieres registrar'}
                      </Text>
                    </View>
                  </View>
                  <Pressable
                    onPress={flipCamera}
                    disabled={capturing}
                    accessibilityRole="button"
                    accessibilityLabel={
                      facing === 'front'
                        ? 'Cambiar a cámara principal'
                        : 'Cambiar a cámara frontal'
                    }
                    style={({ pressed }) => [
                      styles.flipButton,
                      capturing && { opacity: 0.5 },
                      pressed && { opacity: 0.75 },
                    ]}
                  >
                    <Ionicons
                      name="camera-reverse-outline"
                      size={21}
                      color={colors.white}
                    />
                  </Pressable>
                </View>

                <View style={styles.shutterRow}>
                  <Pressable
                    onPress={() => void takePicture()}
                    disabled={!cameraReady || capturing}
                    accessibilityRole="button"
                    accessibilityState={{
                      disabled: !cameraReady || capturing,
                      busy: capturing,
                    }}
                    accessibilityLabel="Tomar foto"
                    style={({ pressed }) => [
                      styles.shutterOuter,
                      {
                        opacity: !cameraReady || capturing ? 0.5 : pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <View style={styles.shutterInner}>
                      {capturing ? (
                        <ActivityIndicator color="#032018" />
                      ) : (
                        <Ionicons name="camera" size={26} color="#032018" />
                      )}
                    </View>
                  </Pressable>
                </View>
                <Text style={styles.footerHint}>
                  Al disparar confirmaremos tu ubicación otra vez y quedará sellada en la
                  foto. La cámara se abre dentro de GeoTrack y no se permite subir imágenes
                  desde la galería.
                </Text>
              </>
            ) : null}

            {photo ? (
              <>
                <ViewShot
                  ref={previewRef}
                  options={{ format: 'jpg', quality: 0.85, result: 'tmpfile' }}
                  style={styles.previewShell}
                >
                  <Image
                    source={{ uri: photo }}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                    transition={150}
                    onLoad={() => setPreviewLoaded(true)}
                    onError={() => setPreviewLoaded(true)}
                  />
                  {snapshot.status === 'ready' && photoTakenAt ? (
                    <PhotoStamp
                      capturedAt={photoTakenAt}
                      latitude={snapshot.latitude}
                      longitude={snapshot.longitude}
                      accuracyM={snapshot.accuracyM}
                    />
                  ) : null}
                </ViewShot>
                {snapshot.status === 'ready' && photoTakenAt ? (
                  <View style={styles.stampedNote}>
                    <Ionicons
                      name="shield-checkmark"
                      size={16}
                      color={colors.primary}
                    />
                    <Text style={styles.stampedNoteText}>
                      {snapshot.approximate
                        ? 'Ubicación aproximada registrada al tomar la foto'
                        : 'Coordenadas confirmadas al tomar la foto'}{' '}
                      · {formatTime(photoTakenAt)} · {formatAccuracy(snapshot.accuracyM)}
                    </Text>
                  </View>
                ) : null}
                <Button
                  label="Repetir foto"
                  icon="refresh-outline"
                  variant="secondary"
                  onPress={() => {
                    deleteTempCacheFile(watermarkedPhoto);
                    deleteTempCacheFile(photo);
                    setPhoto(null);
                    setWatermarkedPhoto(null);
                    setPreviewLoaded(false);
                    setPhotoTakenAt(null);
                    setCameraReady(false);
                    setCaptureError(null);
                  }}
                />
                <View style={styles.footerActions}>
                  <Button
                    label="Atrás"
                    variant="ghost"
                    onPress={() => setStep(0)}
                    style={styles.flex}
                  />
                  <Button
                    label="Continuar"
                    icon="arrow-forward"
                    loading={burning}
                    disabled={burning || !previewLoaded}
                    onPress={() => void continueToReview()}
                    style={styles.flexDouble}
                  />
                </View>
              </>
            ) : null}

            {!photo && permission?.granted ? (
              <View style={styles.footerActions}>
                <Button
                  label="Atrás"
                  variant="ghost"
                  onPress={() => setStep(0)}
                  style={styles.flex}
                />
                <Button
                  label="Continuar"
                  icon="arrow-forward"
                  disabled
                  onPress={() => setStep(2)}
                  style={styles.flexDouble}
                />
              </View>
            ) : null}
          </>
        ) : null}

        {step === 2 ? (
          <>
            {photo ? (
              <View style={styles.reviewPhotoShell}>
                <Image
                  source={{ uri: watermarkedPhoto ?? photo }}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                  transition={150}
                />
                {!watermarkedPhoto && snapshot.status === 'ready' && photoTakenAt ? (
                  <PhotoStamp
                    capturedAt={photoTakenAt}
                    latitude={snapshot.latitude}
                    longitude={snapshot.longitude}
                    accuracyM={snapshot.accuracyM}
                  />
                ) : null}
              </View>
            ) : null}

            <Card style={styles.reviewCard}>
              <View style={styles.reviewHeader}>
                <View
                  style={[styles.stateIconSmall, { backgroundColor: colors.primarySoft }]}
                >
                  <Ionicons name="location" size={20} color={colors.primary} />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.reviewTitle}>
                    {snapshot.status === 'ready' && snapshot.approximate
                      ? 'Ubicación aproximada lista para enviar'
                      : 'Ubicación lista para enviar'}
                  </Text>
                  <Text style={styles.reviewSubtitle} numberOfLines={1}>
                    {snapshot.status === 'ready'
                      ? formatCoords(
                          snapshot.latitude,
                          snapshot.longitude,
                          snapshot.approximate ? 3 : 5,
                        )
                      : '—'}{' '}
                    · {photoTakenAt ? formatTime(photoTakenAt) : '—'}
                  </Text>
                </View>
                <Badge
                  label={
                    snapshot.status === 'ready' && snapshot.approximate
                      ? 'GPS aproximado'
                      : 'GPS verificado'
                  }
                  tone={
                    snapshot.status === 'ready' && snapshot.approximate
                      ? 'warning'
                      : 'success'
                  }
                />
              </View>

              <View style={styles.infoRows}>
                <InfoRow
                  icon="camera-outline"
                  label="Foto tomada"
                  value={photoTakenAt ? formatTime(photoTakenAt) : '—'}
                />
                <InfoRow
                  icon="speedometer-outline"
                  label="Precisión GPS"
                  value={
                    snapshot.status === 'ready'
                      ? formatAccuracy(snapshot.accuracyM)
                      : '—'
                  }
                />
                <InfoRow
                  icon="location-outline"
                  label="Coordenadas"
                  value={
                    snapshot.status === 'ready'
                      ? formatCoords(
                          snapshot.latitude,
                          snapshot.longitude,
                          snapshot.approximate ? 3 : 5,
                        )
                      : '—'
                  }
                />
                <InfoRow
                  icon="time-outline"
                  label="Hora de ubicación"
                  value={
                    snapshot.status === 'ready' ? formatTime(snapshot.capturedAt) : '—'
                  }
                />
                <InfoRow
                  icon="person-outline"
                  label="Empleado"
                  value={profile?.fullName ?? '—'}
                />
              </View>
            </Card>

            <View style={styles.evidenceNote}>
              <Ionicons name="shield-checkmark" size={16} color={colors.primary} />
              <Text style={styles.evidenceNoteText}>
                La ubicación se mide otra vez justo al tomar la foto. Si no hay señal GPS
                precisa (≤ {MAX_ACCURACY_M} m), se envía una ubicación aproximada y
                redondeada con su precisión real para que nunca te quedes sin enviar. El
                servidor rechaza el envío si el GPS está apagado o es simulado.
              </Text>
            </View>

            {request ? (
              <View style={styles.requestBanner}>
                <Ionicons name="camera" size={18} color={colors.warning} />
                <Text style={[styles.requestText, styles.flex]}>
                  Este envío responde a una solicitud de verificación.{' '}
                  {request.note ?? ''}
                </Text>
              </View>
            ) : null}

            <Field
              label="Comentario (opcional)"
              placeholder="Algo que tu supervisor deba saber…"
              value={note}
              onChangeText={setNote}
              multiline
              maxLength={280}
              style={styles.noteInput}
            />

            {submitError ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={16} color={colors.danger} />
                <Text style={styles.errorText}>{submitError}</Text>
              </View>
            ) : null}

            <Button
              label="Enviar ubicación"
              icon="send-outline"
              size="lg"
              loading={submitting}
              disabled={submitting || !photo || snapshot.status !== 'ready'}
              onPress={() => void submit()}
            />

            <View style={styles.footerActions}>
              <Button
                label="Atrás"
                variant="ghost"
                onPress={() => setStep(1)}
                style={styles.flex}
              />
              <Button
                label="Repetir foto"
                variant="secondary"
                icon="refresh-outline"
                onPress={() => {
                  setPhoto(null);
                  setWatermarkedPhoto(null);
                  setPreviewLoaded(false);
                  setPhotoTakenAt(null);
                  setCameraReady(false);
                  setCaptureError(null);
                  setStep(1);
                }}
                style={styles.flex}
              />
            </View>
          </>
        ) : null}

        {step === 3 ? (
          <View style={styles.successBlock}>
            <HudCorners size={14} inset={10} color={hud.bracketMint} />
            <Animated.View
              style={[
                styles.successIcon,
                queuedOffline && { backgroundColor: colors.warning },
                {
                  opacity: successOpacity,
                  transform: [{ scale: successScale }],
                },
              ]}
            >
              <Ionicons
                name={queuedOffline ? 'cloud-offline-outline' : 'checkmark'}
                size={42}
                color={queuedOffline ? '#2A1C04' : '#032018'}
              />
            </Animated.View>
            <Text style={styles.successTitle}>
              {queuedOffline ? 'Guardado sin conexión' : 'Ubicación enviada'}
            </Text>
            <Text style={styles.successText}>
              {profile?.fullName?.split(' ')[0] ?? 'Tu'} ·{' '}
              {photoTakenAt ? formatTime(photoTakenAt) : formatTime(new Date().toISOString())}
              {snapshot.status === 'ready'
                ? `\n${formatCoords(
                    snapshot.latitude,
                    snapshot.longitude,
                    snapshot.approximate ? 3 : 5,
                  )}`
                : ''}
            </Text>

            {snapshot.status === 'ready' ? (
              <Badge
                label={
                  snapshot.approximate
                    ? `Ubicación aproximada · ${formatAccuracy(snapshot.accuracyM)}`
                    : `GPS verificado · ${formatAccuracy(snapshot.accuracyM)}`
                }
                tone={snapshot.approximate ? 'warning' : 'success'}
                icon="location"
              />
            ) : null}

            {requestId && !queuedOffline ? (
              <Text style={styles.successRequest}>
                La solicitud de verificación quedó completada.
              </Text>
            ) : null}

            <Text style={styles.successHint}>
              {queuedOffline
                ? 'No pudimos conectar con el servidor. Tu foto y ubicación quedaron guardadas en el teléfono y se enviarán automáticamente en cuanto vuelva la conexión.'
                : snapshot.status === 'ready' && snapshot.approximate
                  ? 'Tu supervisor ya puede ver la foto, la hora y la ubicación aproximada de tu envío.'
                  : 'Tu supervisor ya puede ver la foto, la hora y las coordenadas exactas de tu ubicación.'}
            </Text>

            <Button
              label="Listo"
              icon="checkmark"
              size="lg"
              onPress={close}
              style={styles.successButton}
            />
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

function InfoRow({
  icon,
  label,
  value,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  value: string;
}) {
  return (
    <View style={styles.infoRow}>
      <Ionicons name={icon} size={16} color={colors.faint} />
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

async function requestLocationPermission(refresh: () => Promise<unknown>) {
  await refresh();
}

function locationFailureMessage(snapshot: LocationSnapshot): string {
  if (snapshot.status === 'denied') {
    return 'Sin permiso de ubicación no podemos confirmar dónde tomaste la foto. Actívalo y vuelve a intentarlo.';
  }
  if (snapshot.status === 'mocked') {
    return 'Detectamos una ubicación simulada. Desactiva el GPS falso y vuelve a tomar la foto.';
  }
  if (snapshot.status === 'error') return snapshot.message;
  return 'No pudimos confirmar tu ubicación al tomar la foto. Revisa tu GPS e inténtalo de nuevo.';
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  flex: {
    flex: 1,
  },
  flexDouble: {
    flex: 2,
  },
  topBar: {
    width: '100%',
    maxWidth: 900,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.md,
  },
  topTitle: {
    color: colors.text,
    fontSize: typography.heading,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  topSubtitle: {
    color: colors.muted,
    fontSize: typography.tiny,
    marginTop: 1,
  },
  stepPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: 'rgba(45, 240, 181, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(45, 240, 181, 0.35)',
  },
  stepPillText: {
    color: colors.primary,
    fontSize: 9.5,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  progressRow: {
    width: '100%',
    maxWidth: 900,
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.lg,
  },
  progressSegment: {
    flex: 1,
    height: 4,
    borderRadius: 2,
  },
  content: {
    width: '100%',
    maxWidth: 900,
    alignSelf: 'center',
    paddingHorizontal: spacing.xl,
    gap: spacing.lg,
  },
  stepHeader: {
    gap: 6,
  },
  stepTitle: {
    color: colors.text,
    fontSize: typography.title,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  stepSubtitle: {
    color: colors.muted,
    fontSize: typography.small,
    lineHeight: 19,
  },
  requestBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.warningSoft,
    borderWidth: 1,
    borderColor: 'rgba(251, 191, 36, 0.3)',
  },
  requestTitle: {
    color: colors.warning,
    fontSize: typography.small,
    fontWeight: '700',
  },
  requestText: {
    color: colors.textSoft,
    fontSize: typography.tiny,
    lineHeight: 16,
    marginTop: 1,
  },
  locationCard: {
    gap: spacing.md,
  },
  stateBlock: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  stateIcon: {
    width: 62,
    height: 62,
    borderRadius: 31,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateIconNeutral: {
    width: 62,
    height: 62,
    borderRadius: 31,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceAlt,
  },
  stateIconSmall: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateTitle: {
    color: colors.text,
    fontSize: typography.heading,
    fontWeight: '700',
    textAlign: 'center',
  },
  stateText: {
    color: colors.muted,
    fontSize: typography.small,
    lineHeight: 19,
    textAlign: 'center',
    maxWidth: 290,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  inlineNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    justifyContent: 'center',
  },
  inlineNoteText: {
    color: colors.faint,
    fontSize: typography.tiny,
  },
  refreshRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  refreshText: {
    color: colors.info,
    fontSize: typography.tiny,
    fontWeight: '600',
  },
  noticeActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  smallButton: {
    minHeight: 36,
    paddingHorizontal: spacing.md,
  },
  smallButtonWide: {
    alignSelf: 'stretch',
  },
  footerHint: {
    color: colors.faint,
    fontSize: typography.tiny,
    textAlign: 'center',
  },
  cameraShell: {
    height: 400,
    borderRadius: radius.xl,
    overflow: 'hidden',
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: 'rgba(56, 217, 255, 0.32)',
    position: 'relative',
  },
  cameraOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraGps: {
    position: 'absolute',
    top: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  cameraGpsOk: {
    backgroundColor: 'rgba(4, 24, 18, 0.82)',
    borderColor: 'rgba(45, 240, 181, 0.45)',
  },
  cameraGpsOut: {
    backgroundColor: 'rgba(32, 8, 12, 0.82)',
    borderColor: 'rgba(248, 113, 113, 0.45)',
  },
  cameraGpsText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  flipButton: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(2, 6, 14, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  faceFrame: {
    width: 190,
    height: 250,
    borderRadius: 110,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.55)',
    borderStyle: 'dashed',
  },
  cameraHint: {
    position: 'absolute',
    bottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.full,
    backgroundColor: 'rgba(2, 6, 14, 0.6)',
  },
  cameraHintText: {
    color: colors.white,
    fontSize: typography.tiny,
    fontWeight: '600',
  },
  shutterRow: {
    alignItems: 'center',
    marginVertical: spacing.sm,
  },
  shutterOuter: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 2,
    borderColor: 'rgba(45, 240, 181, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(45, 240, 181, 0.08)',
    shadowColor: colors.primary,
    shadowOpacity: 0.4,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  shutterInner: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewShell: {
    width: '100%',
    aspectRatio: 3 / 4,
    borderRadius: radius.xl,
    overflow: 'hidden',
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
  },
  stampedNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
  },
  stampedNoteText: {
    flex: 1,
    color: colors.textSoft,
    fontSize: typography.tiny,
    lineHeight: 16,
    fontWeight: '600',
  },
  reviewPhotoShell: {
    height: 280,
    borderRadius: radius.xl,
    overflow: 'hidden',
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
  },
  reviewCard: {
    gap: spacing.md,
  },
  reviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  reviewTitle: {
    color: colors.text,
    fontSize: typography.body,
    fontWeight: '700',
  },
  reviewSubtitle: {
    color: colors.muted,
    fontSize: typography.tiny,
    marginTop: 1,
  },
  infoRows: {
    gap: spacing.sm,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSoft,
  },
  infoLabel: {
    color: colors.muted,
    fontSize: typography.tiny,
    flex: 1,
  },
  infoValue: {
    color: colors.textSoft,
    fontSize: typography.tiny,
    fontWeight: '600',
    maxWidth: '58%',
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  outsideNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.dangerSoft,
  },
  outsideText: {
    flex: 1,
    color: colors.danger,
    fontSize: typography.tiny,
    lineHeight: 17,
  },
  noteInput: {
    minHeight: 78,
    textAlignVertical: 'top',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.dangerSoft,
  },
  errorText: {
    flex: 1,
    color: colors.danger,
    fontSize: typography.small,
    lineHeight: 18,
  },
  errorAction: {
    color: colors.danger,
    fontSize: typography.tiny,
    fontWeight: '800',
    textDecorationLine: 'underline',
    marginTop: spacing.xs,
  },
  evidenceNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
  },
  evidenceNoteText: {
    flex: 1,
    color: colors.textSoft,
    fontSize: typography.tiny,
    lineHeight: 17,
  },
  footerActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
  },
  cameraFallback: {
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xxl,
  },
  successBlock: {
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.md,
    paddingVertical: spacing.xxxl,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.xl,
    backgroundColor: 'rgba(10, 24, 44, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(45, 240, 181, 0.3)',
    position: 'relative',
    overflow: 'hidden',
  },
  successIcon: {
    width: 92,
    height: 92,
    borderRadius: 46,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.primary,
    shadowOpacity: 0.5,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  successTitle: {
    color: colors.text,
    fontSize: typography.hero,
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  successText: {
    color: colors.muted,
    fontSize: typography.small,
    textAlign: 'center',
  },
  successRequest: {
    color: colors.primary,
    fontSize: typography.small,
    fontWeight: '600',
    textAlign: 'center',
  },
  successHint: {
    color: colors.faint,
    fontSize: typography.tiny,
    lineHeight: 17,
    textAlign: 'center',
    maxWidth: 300,
  },
  successButton: {
    alignSelf: 'stretch',
    marginTop: spacing.lg,
  },
});
